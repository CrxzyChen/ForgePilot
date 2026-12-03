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
import { envelopeClient } from './r17-envelope-mcp-client.mjs';
import { hashFile, readJson, runEngineGate } from './evidence.ts';
import { workspaceFingerprint } from '../../studio/workspace/workspace-fingerprint.ts';
import { ReviewDeliveryStore } from '../../studio/server/review-delivery-store.ts';
import { sendReviewPage } from '../../studio/server/mcp-change-review.ts';
import { nativeMcpClient } from '../r10/native-mcp-client.ts';

const parent = resolve('artifacts/engine-functional/r17-mcp-complete-review');
mkdirSync(parent, { recursive: true });
const out = mkdtempSync(join(parent, 'run-'));
process.env.AIGAME_COMPUTE_SERVICE_DIRECTORY = join(out, 'owned-service');
const fixturePath =
    'artifacts/engine-functional/r17-authoring-fixture-v5/prepared-rWVgmF/fixture.json',
  seed = readJson(fixturePath).presets.find((p) => p.preset === '2d');
for (const [p, h] of Object.entries(seed.sourceHashes))
  assert.equal(hashFile(join(seed.root, p)), h);
const ids = [
  'actual-complete-review-apply-and-addressed-inverse',
  'omitted-before-after-text-hashes',
  'cross-process-cancel-and-source-conflict',
  'binary-evidence-explicitly-unavailable',
  'failed-manifest-output-retires-session',
];
const projects = ids.map((id) => {
  const root = join(out, id);
  cpSync(seed.root, root, { recursive: true });
  return { id, root };
});
const artifacts = [],
  measurements = [];
const sha = (s) => createHash('sha256').update(s).digest('hex');
function client(root, label) {
  const transcript = join(out, `${label}.jsonl`);
  writeFileSync(transcript, '');
  artifacts.push(transcript);
  const raw = envelopeClient(root, transcript);
  return {
    async call(name, args, expectedCode, requestId) {
      const reply = await raw.call(name, args, requestId);
      assert(reply.bytes <= 262144, `${name}: ${reply.bytes}`);
      measurements.push({ label, name, bytes: reply.bytes });
      const value = reply.result.structuredContent;
      assert.equal(
        Boolean(reply.result.isError),
        Boolean(expectedCode),
        JSON.stringify(value),
      );
      if (expectedCode) assert.equal(value.code, expectedCode);
      return value;
    },
    close: () => raw.close(),
  };
}
const create = (content) => ({
  summary: 'Neutral complete review',
  operations: [
    {
      command: 'project.file.create',
      input: { path: 'notes/review.txt', content },
    },
  ],
});
async function readAll(c, proposal, { firstOnly = false } = {}) {
  let manifest = await c.call('change.read', { id: proposal.id });
  const automatic = manifest.version === 'changeset-review/2';
  if (!automatic)
    manifest = await c.call('change.review_open', {
      id: proposal.id,
      proposalHash: proposal.proposalHash,
    });
  assert.equal(manifest.version, 'changeset-review/2');
  assert.equal(manifest.approvalGranted, false);
  const m = manifest.delivery;
  let json = '';
  const indices = firstOnly
    ? [0]
    : Array.from({ length: m.pageCount }, (_, i) => i);
  for (const index of indices) {
    const page = await c.call('change.review_page', {
      id: proposal.id,
      proposalHash: proposal.proposalHash,
      session: m.session,
      index,
    });
    assert.equal(page.offset, json.length);
    assert.equal(page.fragmentHash, sha(page.jsonFragment));
    assert.equal(page.snapshotHash, m.snapshotHash);
    json += page.jsonFragment;
  }
  if (!firstOnly) {
    assert.equal(sha(json), m.snapshotHash);
    assert.equal(Buffer.byteLength(json), m.utf8Bytes);
    return { m, snapshot: JSON.parse(json), automatic };
  }
  return { m };
}
const proof = async (c, p, m) => {
  const r = await c.call('change.review_complete', {
    id: p.id,
    proposalHash: p.proposalHash,
    session: m.session,
    snapshotHash: m.snapshotHash,
  });
  assert.equal(r.approvalGranted, false);
  return { reviewReceipt: r.receipt, reviewSnapshotHash: r.snapshotHash };
};
const cases = projects.map((p) => ({
  id: p.id,
  async run() {
    const original = workspaceFingerprint(p.root),
      c = client(p.root, p.id);
    let foreign;
    try {
      if (p.id === 'actual-complete-review-apply-and-addressed-inverse') {
        const content = 'a'.repeat(120000),
          change = await c.call('change.propose', create(content));
        await c.call(
          'change.apply',
          { id: change.id, proposalHash: change.proposalHash },
          'CHANGESET_REVIEW_REQUIRED',
        );
        const partial = await readAll(c, change, { firstOnly: true });
        assert(partial.m.pageCount > 1);
        await c.call(
          'change.review_complete',
          {
            id: change.id,
            proposalHash: change.proposalHash,
            session: partial.m.session,
            snapshotHash: partial.m.snapshotHash,
          },
          'REVIEW_DELIVERY_INCOMPLETE',
        );
        await c.call('change.review_cancel', { session: partial.m.session });
        const { m, snapshot, automatic } = await readAll(c, change);
        assert.equal(automatic, true);
        assert.equal(snapshot.change.approval, null);
        assert.equal(snapshot.change.operations[0].input.content, content);
        assert.equal(snapshot.change.files[0].afterText, content);
        assert.deepEqual(snapshot.omittedText, []);
        await c.call(
          'change.review_complete',
          {
            id: change.id,
            proposalHash: change.proposalHash,
            session: m.session,
            snapshotHash: '0'.repeat(64),
          },
          'REVIEW_DELIVERY_HASH',
        );
        assert.equal(workspaceFingerprint(p.root), original);
        const review = await proof(c, change, m),
          applied = await c.call('change.apply', {
            id: change.id,
            proposalHash: change.proposalHash,
            ...review,
          });
        assert.equal(applied.status, 'applied');
        assert.equal(
          readFileSync(join(p.root, 'notes/review.txt'), 'utf8'),
          content,
        );
        const inverse = await c.call('change.propose_rollback', {
          id: applied.id,
          expectedProposalHash: applied.proposalHash,
          summary: 'Restore exact owned file',
        });
        const reviewBack = await readAll(c, inverse),
          backProof = await proof(c, inverse, reviewBack.m);
        assert.equal(
          (
            await c.call('change.apply', {
              id: inverse.id,
              proposalHash: inverse.proposalHash,
              ...backProof,
            })
          ).status,
          'applied',
        );
        assert.equal(workspaceFingerprint(p.root), original);
        const audit = readFileSync(join(p.root, '.aigame/audit.jsonl'), 'utf8')
          .trim()
          .split('\n')
          .map(JSON.parse);
        assert(
          audit.some(
            (e) =>
              e.action === 'changeset.apply-validation' &&
              e.errorCode === 'CHANGESET_REVIEW_REQUIRED',
          ),
        );
        assert(
          audit.some(
            (e) =>
              e.action === 'changeset.policy-approve' &&
              e.approvalAuthority?.kind === 'codex',
          ),
        );
        return {
          pages: m.pageCount,
          reviewedBeforeApply: true,
          apply: true,
          addressedInverse: true,
          restored: true,
          audit: true,
        };
      }
      if (p.id === 'omitted-before-after-text-hashes') {
        const before = '原文😀'.repeat(60000),
          after = before + '\nnew',
          path = 'notes/large.txt';
        mkdirSync(join(p.root, 'notes'), { recursive: true });
        writeFileSync(join(p.root, path), before);
        const fingerprint = workspaceFingerprint(p.root),
          change = await c.call('change.propose', {
            summary: 'Full omitted text',
            operations: [
              {
                command: 'project.file.write',
                input: { path, content: after, baseHash: sha(before) },
              },
            ],
          });
        const { m, snapshot } = await readAll(c, change);
        assert.equal(snapshot.change.files[0].beforeText, null);
        assert.equal(snapshot.change.files[0].afterText, null);
        assert.equal(snapshot.omittedText.length, 2);
        for (const item of snapshot.omittedText) {
          assert.equal(item.text, item.side === 'before' ? before : after);
          assert.equal(item.fileHash, sha(item.text));
        }
        const review = await proof(c, change, m);
        assert.equal(
          (
            await c.call('change.apply', {
              id: change.id,
              proposalHash: change.proposalHash,
              ...review,
            })
          ).status,
          'applied',
        );
        assert.equal(readFileSync(join(p.root, path), 'utf8'), after);
        const inverse = await c.call('change.propose_rollback', {
            id: change.id,
            expectedProposalHash: change.proposalHash,
            summary: 'Restore omitted text',
          }),
          back = await readAll(c, inverse),
          backProof = await proof(c, inverse, back.m);
        await c.call('change.apply', {
          id: inverse.id,
          proposalHash: inverse.proposalHash,
          ...backProof,
        });
        assert.equal(workspaceFingerprint(p.root), fingerprint);
        return {
          pages: m.pageCount,
          omittedSides: 2,
          hashes: true,
          restored: true,
        };
      }
      if (p.id === 'cross-process-cancel-and-source-conflict') {
        const change = await c.call(
            'change.propose',
            create('x'.repeat(120000)),
          ),
          first = await readAll(c, change),
          review = await proof(c, change, first.m);
        foreign = client(p.root, `${p.id}-foreign`);
        await foreign.call(
          'change.apply',
          { id: change.id, proposalHash: change.proposalHash, ...review },
          'REVIEW_DELIVERY_RECEIPT',
        );
        await c.call('change.review_cancel', { session: first.m.session });
        await c.call(
          'change.apply',
          { id: change.id, proposalHash: change.proposalHash, ...review },
          'REVIEW_DELIVERY_RECEIPT',
        );
        assert.equal(workspaceFingerprint(p.root), original);
        const next = await readAll(c, change),
          fresh = await proof(c, change, next.m);
        writeFileSync(join(p.root, 'external.txt'), 'external change');
        const external = workspaceFingerprint(p.root);
        await c.call(
          'change.apply',
          { id: change.id, proposalHash: change.proposalHash, ...fresh },
          'CHANGESET_BASE_CHANGED',
        );
        assert.equal(workspaceFingerprint(p.root), external);
        return {
          foreignRejected: true,
          canceledRejected: true,
          externalEditPreserved: true,
        };
      }
      if (p.id === 'failed-manifest-output-retires-session') {
        const change = await c.call(
          'change.propose',
          create('x'.repeat(120000)),
        );
        for (let i = 0; i < 9; i++)
          await assert.rejects(
            () =>
              c.call(
                'change.read',
                { id: change.id },
                undefined,
                'i'.repeat(262144),
              ),
            /Review request identity exceeds the response budget/,
          );
        const manifest = await c.call('change.read', { id: change.id });
        assert.equal(manifest.version, 'changeset-review/2');
        await c.call('change.review_cancel', {
          session: manifest.delivery.session,
        });
        assert.equal(workspaceFingerprint(p.root), original);
        return {
          failedOutputs: 9,
          liveCapacityRecovered: true,
          sourceUnchanged: true,
        };
      }
      const change = await c.call(
        'change.propose',
        create('\0'.repeat(300000)),
      );
      await c.call('change.read', { id: change.id }, 'CHANGESET_REVIEW_BINARY');
      await c.call(
        'change.apply',
        { id: change.id, proposalHash: change.proposalHash },
        'CHANGESET_REVIEW_REQUIRED',
      );
      assert.equal(workspaceFingerprint(p.root), original);
      return { binaryQualification: 'NOT_IMPLEMENTED', failClosed: true };
    } finally {
      if (foreign) await foreign.close();
      await c.close();
    }
  },
}));
cases.push({
  id: 'output-commit-and-cancellation-ledger',
  async run() {
    const store = new ReviewDeliveryStore(),
      binding = {
        id: 'changeset:output',
        proposalHash: 'a'.repeat(64),
        baseFingerprint: 'b'.repeat(64),
      };
    try {
      const m = store.open('owner', binding, '"content"'),
        prepared = store.preparePage('owner', m.session, binding, 0, 1);
      assert.throws(
        () => store.complete('owner', m.session, binding, m.snapshotHash),
        { code: 'REVIEW_DELIVERY_INCOMPLETE' },
      );
      await assert.rejects(
        () =>
          sendReviewPage(
            {
              write(_s, _e, callback) {
                callback(Error('broken pipe'));
                return false;
              },
            },
            1,
            prepared,
          ),
        /broken pipe/,
      );
      assert.throws(
        () => store.complete('owner', m.session, binding, m.snapshotHash),
        { code: 'REVIEW_DELIVERY_INCOMPLETE' },
      );
      const controller = new AbortController();
      assert.equal(
        await sendReviewPage(
          {
            write(_s, _e, callback) {
              controller.abort();
              callback();
              return true;
            },
          },
          1,
          prepared,
          controller.signal,
        ),
        false,
      );
      assert.throws(
        () => store.complete('owner', m.session, binding, m.snapshotHash),
        { code: 'REVIEW_DELIVERY_INCOMPLETE' },
      );
      let bytes = 0;
      assert.equal(
        await sendReviewPage(
          {
            write(s, _e, callback) {
              bytes = Buffer.byteLength(s);
              callback();
              return true;
            },
          },
          1,
          prepared,
        ),
        true,
      );
      assert(bytes <= 262144);
      store.complete('owner', m.session, binding, m.snapshotHash);
      return {
        failedWriteNotDelivered: true,
        canceledOutputNotDelivered: true,
        successfulWriteCommits: true,
      };
    } finally {
      store.dispose();
    }
  },
});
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
cases.push({
  id: 'public-review-tools-and-native-apply-schema',
  async run() {
    const client = nativeMcpClient(projects[0].root);
    try {
      const { tools } = await client.listTools();
      for (const name of [
        'change.review_open',
        'change.review_page',
        'change.review_complete',
        'change.review_cancel',
      ]) {
        const tool = tools.find((t) => t.name === name);
        assert(tool, name);
        assert.equal(tool.annotations.readOnlyHint, true);
        assert.equal(tool.inputSchema.additionalProperties, false);
      }
      const apply = tools.find((t) => t.name === 'change.apply');
      assert.equal(apply.annotations.destructiveHint, true);
      assert.equal(apply.annotations.readOnlyHint, false);
      assert(apply.inputSchema.properties.reviewReceipt);
      assert(apply.inputSchema.properties.reviewSnapshotHash);
      assert.deepEqual(apply.inputSchema.required, ['id', 'proposalHash']);
      return { reviewTools: 4, nativeApplyAuthorityPreserved: true };
    } finally {
      await client.close();
    }
  },
});
await runEngineGate(
  'R17',
  'r17-studio-ai-delivery/1',
  'P88-01-mcp-complete-review-v2',
  'ACTUAL_MCP_TEXT_REVIEW_AND_AUTHORIZED_APPLY_NOT_FULL_CAPACITY_QUALIFICATION',
  cases,
  [
    process.argv[1],
    'docs/design/R17-MCP-COMPLETE-REVIEW-CONTRACT-v2.json',
    fixturePath,
    process.execPath,
    'package-lock.json',
    ...Object.keys(deps.metafile.inputs),
    ...projects.flatMap((p) =>
      Object.keys(seed.sourceHashes).map((f) => join(p.root, f)),
    ),
  ],
  () => {
    const p = join(out, 'wire-measurements.json');
    writeFileSync(
      p,
      JSON.stringify({ measurements, qualification: 'NOT_RUN' }, null, 2),
    );
    return [p, ...artifacts];
  },
);
