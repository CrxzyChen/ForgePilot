import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { build } from 'esbuild';
import { StudioCommandRegistry } from '../../studio/workspace/studio-command-registry.ts';
import { StudioChangeSetService } from '../../studio/workspace/changesets/index.ts';
import { workspaceFingerprint } from '../../studio/workspace/workspace-fingerprint.ts';
import { envelopeClient } from './r17-envelope-mcp-client.mjs';
import {
  bundledReviewLaunch,
  observeBundledReviewHost,
} from './r17-bundled-review-launch.mjs';
import { hashFile, readJson, runEngineGate } from './evidence.ts';

const contract = 'docs/design/R17-PAGED-PROPOSAL-ADMISSION-CONTRACT-v2.json',
  baseline = process.argv.includes('--baseline');
const fixturePath =
    'artifacts/engine-functional/r17-authoring-fixture-v5/prepared-rWVgmF/fixture.json',
  seed = readJson(fixturePath).presets.find((p) => p.preset === '2d');
for (const [p, h] of Object.entries(seed.sourceHashes))
  assert.equal(hashFile(join(seed.root, p)), h);
const parent = resolve(
  'artifacts/engine-functional/r17-paged-proposal-admission',
);
mkdirSync(parent, { recursive: true });
const out = mkdtempSync(join(parent, 'run-'));
process.env.AIGAME_COMPUTE_SERVICE_DIRECTORY = join(out, 'owned-service');
const launch = bundledReviewLaunch();
const sha = (s) => createHash('sha256').update(s).digest('hex'),
  create = (path, content) => ({
    command: 'project.file.create',
    input: { path, content },
  });
const specs = [
  {
    id: 'two-medium-files-exceed-aggregate-preview',
    before: {},
    operations: [
      create('notes/one.txt', 'a'.repeat(140000)),
      create('notes/two.txt', 'b'.repeat(140000)),
    ],
  },
  {
    id: 'combined-before-and-after-exceed-preview',
    before: { 'notes/changed.txt': 'a'.repeat(133120) },
    operations: [
      {
        command: 'project.file.write',
        input: {
          path: 'notes/changed.txt',
          content: 'b'.repeat(133120),
          baseHash: sha('a'.repeat(133120)),
        },
      },
    ],
  },
  {
    id: 'json-escaped-text-exceeds-preview',
    before: {},
    operations: [create('notes/escaped.txt', '\t'.repeat(140000))],
  },
  {
    id: 'sixteen-small-files-exceed-aggregate-preview',
    before: {},
    operations: Array.from({ length: 16 }, (_, i) =>
      create(`notes/small-${i}.txt`, 'x'.repeat(20480)),
    ),
  },
].map((s) => {
  const root = join(out, s.id);
  cpSync(seed.root, root, { recursive: true });
  mkdirSync(join(root, 'notes'));
  for (const [p, c] of Object.entries(s.before))
    writeFileSync(join(root, p), c);
  return { ...s, root, fingerprint: workspaceFingerprint(root) };
});
const preactor = join(out, 'preactor.json');
writeFileSync(
  preactor,
  JSON.stringify(
    {
      actorsStarted: 0,
      contract,
      fixture: fixturePath,
      projects: specs.map(({ id, root, fingerprint }) => ({
        id,
        root,
        fingerprint,
      })),
      formalAdmission: false,
      qualification: 'NOT_RUN',
    },
    null,
    2,
  ),
);
const artifacts = [],
  observations = [];
const cases = specs.map((s) => ({
  id: s.id,
  async run() {
    const registry = new StudioCommandRegistry({
        projectRoot: s.root,
        kernelCliPath: resolve('target/debug/kernelctl.exe'),
      }),
      service = new StudioChangeSetService({
        projectRoot: s.root,
        kernelCliPath: resolve('target/debug/kernelctl.exe'),
        registry,
        defaultReviewProtocol: 'changeset-review/2',
      });
    const input = { summary: s.id, operations: s.operations },
      versioned = { ...input, reviewProtocol: 'changeset-review/2' };
    const observation = { id: s.id, outcomes: [] };
    observations.push(observation);
    let direct, shared;
    try {
      for (const entry of ['direct', 'shared'])
        try {
          const value =
            entry === 'direct'
              ? service.prepareProposal(input)
              : await registry.prepareChangeSetProposal(versioned);
          if (entry === 'direct') direct = value;
          else shared = value;
          observation.outcomes.push({
            entry,
            status: 'ACCEPTED',
            diffBytes: Buffer.byteLength(JSON.stringify(value.files)),
          });
        } catch (e) {
          observation.outcomes.push({
            entry,
            status: 'REJECTED',
            code: e.code,
            message: e.message,
          });
        }
      assert.equal(workspaceFingerprint(s.root), s.fingerprint);
      const transcript = join(out, `${s.id}.jsonl`);
      writeFileSync(transcript, '');
      artifacts.push(transcript);
      const client = envelopeClient(s.root, transcript, launch?.host);
      let maxWire = 0,
        pages = 0;
      const call = async (name, args, code) => {
        const r = await client.call(name, args);
        maxWire = Math.max(maxWire, r.bytes);
        assert(r.bytes <= 262144);
        const v = r.result.structuredContent;
        assert.equal(
          Boolean(r.result.isError),
          Boolean(code),
          JSON.stringify(v),
        );
        if (code) assert.equal(v.code, code);
        return v;
      };
      const review = async (change) => {
        let m = await call('change.read', { id: change.id });
        if (m.version !== 'changeset-review/2')
          m = await call('change.review_open', {
            id: change.id,
            proposalHash: change.proposalHash,
          });
        let json = '';
        const d = m.delivery;
        for (let index = 0; index < d.pageCount; index++) {
          const p = await call('change.review_page', {
            id: change.id,
            proposalHash: change.proposalHash,
            session: d.session,
            index,
          });
          assert.equal(p.offset, json.length);
          json += p.jsonFragment;
          pages++;
        }
        assert.equal(sha(json), d.snapshotHash);
        const done = await call('change.review_complete', {
          id: change.id,
          proposalHash: change.proposalHash,
          session: d.session,
          snapshotHash: d.snapshotHash,
        });
        return {
          snapshot: JSON.parse(json),
          proof: {
            reviewReceipt: done.receipt,
            reviewSnapshotHash: done.snapshotHash,
          },
        };
      };
      try {
        const raw = await client.call('change.propose', input);
        const change = raw.result.structuredContent;
        observation.outcomes.push({
          entry: 'mcp',
          status: raw.result.isError ? 'REJECTED' : 'ACCEPTED',
          code: change.code,
        });
        if (!raw.result.isError) {
          observeBundledReviewHost(launch, out, artifacts);
          assert.equal(change.reviewProtocol, 'changeset-review/2');
          assert(direct && shared);
          assert.deepEqual(direct.files, shared.files);
          assert.equal(direct.reviewProtocol, 'changeset-review/2');
          assert.equal(shared.reviewProtocol, 'changeset-review/2');
          assert(Buffer.byteLength(JSON.stringify(direct.files)) > 262144);
          await call(
            'change.apply',
            { id: change.id, proposalHash: change.proposalHash },
            'CHANGESET_REVIEW_REQUIRED',
          );
          const all = await review(change);
          assert.deepEqual(all.snapshot.change.files, direct.files);
          assert.equal(all.snapshot.change.approval, null);
          const applied = await call('change.apply', {
            id: change.id,
            proposalHash: change.proposalHash,
            ...all.proof,
          });
          assert.equal(applied.status, 'applied');
          assert(applied.transactionId);
          for (const op of s.operations)
            assert.equal(
              readFileSync(join(s.root, op.input.path), 'utf8'),
              op.input.content,
            );
          const back = await call('change.propose_rollback', {
              id: change.id,
              expectedProposalHash: change.proposalHash,
              summary: 'Restore whole atomic proposal',
            }),
            backReview = await review(back);
          await call('change.apply', {
            id: back.id,
            proposalHash: back.proposalHash,
            ...backReview.proof,
          });
          assert.equal(workspaceFingerprint(s.root), s.fingerprint);
          observation.appliedTransaction = applied.transactionId;
          observation.restored = true;
          observation.pages = pages;
          observation.maxWire = maxWire;
        }
        assert.deepEqual(
          observation.outcomes.map((o) => o.status),
          ['ACCEPTED', 'ACCEPTED', 'ACCEPTED'],
        );
        return { ...observation, atomicFiles: s.operations.length };
      } finally {
        await client.close();
      }
    } finally {
      registry.dispose();
    }
  },
}));
const deps = await build({
  entryPoints: [
    process.argv[1],
    'studio/server/engine-mcp-server.ts',
    'studio/workspace/compute-service-host.ts',
  ],
  bundle: true,
  platform: 'node',
  format: 'esm',
  packages: 'external',
  write: false,
  outdir: join(out, 'unused'),
  metafile: true,
  logLevel: 'silent',
});
await runEngineGate(
  'R17',
  'r17-studio-ai-delivery/1',
  launch
    ? 'P88-01-bundled-paged-admission-v2'
    : 'P88-01-paged-proposal-admission-v2',
  baseline
    ? 'BASELINE'
    : launch
      ? 'ACTUAL_BUNDLED_MCP_DIRECT_SHARED_ATOMIC_REVIEW_PARITY'
      : 'VERSIONED_DIRECT_SHARED_AND_ACTUAL_MCP_ATOMIC_REVIEW',
  cases,
  [
    process.argv[1],
    contract,
    'scripts/engine/observe-r17-bundled-review.ps1',
    ...(launch
      ? [
          launch.path,
          ...Object.keys(launch.hashes),
          ...Object.keys(launch.sources),
        ]
      : []),
    fixturePath,
    preactor,
    process.execPath,
    'package-lock.json',
    ...Object.keys(deps.metafile.inputs),
    ...specs.flatMap((s) =>
      [...Object.keys(seed.sourceHashes), ...Object.keys(s.before)].map((p) =>
        join(s.root, p),
      ),
    ),
  ],
  () => {
    const p = join(out, 'observations.json');
    writeFileSync(
      p,
      JSON.stringify(
        { observations, qualification: 'NOT_RUN', formalAdmission: false },
        null,
        2,
      ),
    );
    return [p, ...artifacts];
  },
);
