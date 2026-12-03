import assert from 'node:assert/strict';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { build } from 'esbuild';
import { StudioCommandRegistry } from '../../studio/workspace/studio-command-registry.ts';
import { StudioChangeSetService } from '../../studio/workspace/changesets/index.ts';
import { workspaceFingerprint } from '../../studio/workspace/workspace-fingerprint.ts';
import { envelopeClient } from './r17-envelope-mcp-client.mjs';
import { hashFile, readJson, runEngineGate } from './evidence.ts';

const fixturePath =
    'artifacts/engine-functional/r17-authoring-fixture-v5/prepared-rWVgmF/fixture.json',
  seed = readJson(fixturePath).presets.find((p) => p.preset === '2d');
for (const [p, h] of Object.entries(seed.sourceHashes))
  assert.equal(hashFile(join(seed.root, p)), h);
const parent = resolve(
  'artifacts/engine-functional/r17-paged-admission-controls',
);
mkdirSync(parent, { recursive: true });
const out = mkdtempSync(join(parent, 'run-'));
process.env.AIGAME_COMPUTE_SERVICE_DIRECTORY = join(out, 'owned-service');
const ids = [
  'protocol-selection-and-mcp-input-boundary',
  'durable-version-and-approval-hash',
  'v2-original-operation-input-file-budgets',
  'multi-file-conflict-preserves-entire-source',
  'failed-candidate-is-not-partial-transaction',
  'omitted-text-rematerializes-with-stored-version',
];
const projects = ids.map((id) => {
  const root = join(out, id);
  cpSync(seed.root, root, { recursive: true });
  return { id, root };
});
const artifacts = [];
const create = (path, content) => ({
    command: 'project.file.create',
    input: { path, content },
  }),
  proposal = (operations, version = true) => ({
    summary: 'Paged admission control',
    operations,
    ...(version ? { reviewProtocol: 'changeset-review/2' } : {}),
  });
const options = (root, registry) => ({
  projectRoot: root,
  kernelCliPath: resolve('target/debug/kernelctl.exe'),
  registry,
});
const cases = projects.map((p) => ({
  id: p.id,
  async run() {
    const registry = new StudioCommandRegistry({
        projectRoot: p.root,
        kernelCliPath: resolve('target/debug/kernelctl.exe'),
      }),
      legacy = new StudioChangeSetService(options(p.root, registry)),
      v2 = new StudioChangeSetService({
        ...options(p.root, registry),
        defaultReviewProtocol: 'changeset-review/2',
      }),
      before = workspaceFingerprint(p.root);
    try {
      if (p.id === 'protocol-selection-and-mcp-input-boundary') {
        for (const value of [
          null,
          false,
          {},
          'changeset-review/1',
          'changeset-review/3',
        ]) {
          assert.throws(
            () =>
              new StudioChangeSetService({
                ...options(p.root, registry),
                defaultReviewProtocol: value,
              }),
            { code: 'CHANGESET_REVIEW_PROTOCOL_UNSUPPORTED' },
          );
          const input = {
            ...proposal([create('notes/small.txt', 'small')]),
            reviewProtocol: value,
          };
          assert.throws(() => v2.prepareProposal(input), {
            code: 'CHANGESET_REVIEW_PROTOCOL_UNSUPPORTED',
          });
          await assert.rejects(() => registry.prepareChangeSetProposal(input), {
            code: 'CHANGESET_REVIEW_PROTOCOL_UNSUPPORTED',
          });
        }
        const trace = join(out, `${p.id}.jsonl`);
        writeFileSync(trace, '');
        artifacts.push(trace);
        const client = envelopeClient(p.root, trace);
        try {
          const r = await client.call(
            'change.propose',
            proposal([create('notes/small.txt', 'small')]),
          );
          assert.equal(r.result.isError, true);
          assert.equal(
            r.result.structuredContent.code,
            'CHANGESET_ARGUMENT_INVALID',
          );
        } finally {
          await client.close();
        }
        assert.equal(workspaceFingerprint(p.root), before);
        return { unknownVersions: 5, mcpCannotChooseProtocol: true };
      }
      if (p.id === 'durable-version-and-approval-hash') {
        const input = proposal(
            [create('notes/identity.txt', 'identity')],
            false,
          ),
          old = legacy.prepareProposal(input),
          modern = v2.prepareProposal(input);
        assert.equal(old.reviewProtocol, undefined);
        assert.equal(modern.reviewProtocol, 'changeset-review/2');
        assert.notEqual(old.proposalHash, modern.proposalHash);
        assert.deepEqual(old.files, modern.files);
        const persisted = await v2.propose(input);
        assert.equal(
          legacy.read(persisted.id).reviewProtocol,
          'changeset-review/2',
        );
        legacy.approve(persisted.id);
        const path = join(
            p.root,
            '.aigame/local/changes',
            persisted.id.replace(':', '_') + '.json',
          ),
          saved = readFileSync(path),
          record = JSON.parse(saved);
        delete record.reviewProtocol;
        writeFileSync(path, JSON.stringify(record));
        assert.throws(() => legacy.apply(persisted.id), {
          code: 'CHANGESET_APPROVAL_HASH_MISMATCH',
        });
        assert.equal(workspaceFingerprint(p.root), before);
        writeFileSync(path, saved);
        assert.equal(legacy.apply(persisted.id).status, 'applied');
        assert.equal(
          readFileSync(join(p.root, 'notes/identity.txt'), 'utf8'),
          'identity',
        );
        const inverse = await legacy.proposeRollback({
          id: persisted.id,
          expectedProposalHash: persisted.proposalHash,
          summary: 'Legacy host exact inverse',
        });
        assert.equal(inverse.reviewProtocol, undefined);
        legacy.approve(inverse.id);
        legacy.apply(inverse.id);
        assert.equal(workspaceFingerprint(p.root), before);
        return {
          proposalVersionBound: true,
          storedVersionUsedByLegacyHost: true,
          approvalVersionTamperRejected: true,
          legacyInverseRestored: true,
        };
      }
      if (p.id === 'v2-original-operation-input-file-budgets') {
        mkdirSync(join(p.root, 'notes'));
        for (let i = 0; i < 17; i++)
          writeFileSync(
            join(p.root, 'notes', `${i}.txt`),
            'V2_UNIQUE_FILE_CAPACITY_SENTINEL',
          );
        const fp = workspaceFingerprint(p.root);
        const tests = [
          [
            proposal(
              Array.from({ length: 17 }, (_, i) =>
                create(`notes/new-${i}.txt`, 'x'),
              ),
            ),
            'CHANGESET_OPERATION_BUDGET_EXCEEDED',
          ],
          [
            proposal([
              create('notes/oversized.txt', 'x'.repeat(4 * 1024 * 1024)),
            ]),
            'CHANGESET_INPUT_BUDGET_EXCEEDED',
          ],
          [
            proposal([
              {
                command: 'project.replace',
                input: {
                  query: 'V2_UNIQUE_FILE_CAPACITY_SENTINEL',
                  replacement: 'updated',
                },
              },
            ]),
            'CHANGESET_FILE_BUDGET_EXCEEDED',
          ],
        ];
        for (const [input, code] of tests) {
          assert.throws(() => v2.prepareProposal(input), { code });
          await assert.rejects(() => registry.prepareChangeSetProposal(input), {
            code,
          });
          assert.equal(workspaceFingerprint(p.root), fp);
        }
        assert.deepEqual(
          readdirSync(join(p.root, '.aigame/local/changes')),
          [],
        );
        return {
          directAndSharedRejections: 6,
          sourceUnchanged: true,
          noPersistedProposal: true,
        };
      }
      if (p.id === 'multi-file-conflict-preserves-entire-source') {
        const change = await v2.propose(
          proposal([
            create('notes/one.txt', 'a'.repeat(140000)),
            create('notes/two.txt', 'b'.repeat(140000)),
          ]),
        );
        v2.approve(change.id);
        mkdirSync(join(p.root, 'notes'));
        writeFileSync(join(p.root, 'notes/one.txt'), 'external');
        const fp = workspaceFingerprint(p.root);
        assert.throws(() => v2.apply(change.id), {
          code: 'CHANGESET_BASE_CHANGED',
        });
        assert.equal(workspaceFingerprint(p.root), fp);
        assert(!existsSync(join(p.root, 'notes/two.txt')));
        assert.equal(
          readFileSync(join(p.root, 'notes/one.txt'), 'utf8'),
          'external',
        );
        return {
          wholeTransactionRejected: true,
          otherFileNotWritten: true,
          externalContentPreserved: true,
        };
      }
      if (p.id === 'failed-candidate-is-not-partial-transaction') {
        const input = proposal([
          create('notes/repeat.txt', 'a'.repeat(140000)),
          create('notes/repeat.txt', 'b'.repeat(140000)),
        ]);
        assert.throws(() => v2.prepareProposal(input));
        await assert.rejects(() => registry.prepareChangeSetProposal(input));
        assert.equal(workspaceFingerprint(p.root), before);
        assert(!existsSync(join(p.root, 'notes/repeat.txt')));
        return { directAndSharedFailed: true, noPartialSource: true };
      }
      const content = 'long text\n'.repeat(60000),
        change = await v2.propose(
          proposal([
            create('notes/large.txt', content),
            create('notes/one.txt', 'a'.repeat(140000)),
            create('notes/two.txt', 'b'.repeat(140000)),
          ]),
        );
      assert(Buffer.byteLength(JSON.stringify(change.files)) > 262144);
      assert.equal(
        change.files.find((f) => f.path === 'notes/large.txt').afterText,
        null,
      );
      const full = legacy.readCompleteReviewFile({
        id: change.id,
        proposalHash: change.proposalHash,
        path: 'notes/large.txt',
        side: 'after',
      });
      assert.equal(full.text, content);
      assert.equal(full.nextOffset, null);
      assert.equal(workspaceFingerprint(p.root), before);
      return {
        storedVersionRematerialization: true,
        fullTextBytes: Buffer.byteLength(content),
        sourceUnchanged: true,
      };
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
  'P88-01-paged-admission-controls',
  'VERSIONED_ADMISSION_INTEGRITY_AND_ATOMICITY',
  cases,
  [
    process.argv[1],
    'docs/design/R17-PAGED-PROPOSAL-ADMISSION-CONTRACT-v2.json',
    fixturePath,
    process.execPath,
    'package-lock.json',
    ...Object.keys(deps.metafile.inputs),
    ...projects.flatMap((p) =>
      Object.keys(seed.sourceHashes).map((f) => join(p.root, f)),
    ),
  ],
  () => artifacts,
);
