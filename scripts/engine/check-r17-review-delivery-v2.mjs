import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { cpSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { mock } from 'node:test';
import { build } from 'esbuild';
import {
  ReviewDeliveryStore,
  REVIEW_DELIVERY_LIMITS as limits,
} from '../../studio/server/review-delivery-store.ts';
import { mcpResponseBytes } from '../../studio/server/mcp-review-page.ts';
import { StudioCommandRegistry } from '../../studio/workspace/studio-command-registry.ts';
import { StudioChangeSetService } from '../../studio/workspace/changesets/index.ts';
import { workspaceFingerprint } from '../../studio/workspace/workspace-fingerprint.ts';
import { hashFile, readJson, runEngineGate } from './evidence.ts';

const contract = 'docs/design/R17-REVIEW-DELIVERY-CONTRACT-v2.json';
const parent = resolve('artifacts/engine-functional/r17-review-delivery');
mkdirSync(parent, { recursive: true });
const out = mkdtempSync(join(parent, 'run-'));
process.env.AIGAME_COMPUTE_SERVICE_DIRECTORY = join(out, 'owned-service');
const fixturePath =
    'artifacts/engine-functional/r17-authoring-fixture-v5/prepared-rWVgmF/fixture.json',
  seed = readJson(fixturePath).presets.find((p) => p.preset === '2d');
for (const [p, h] of Object.entries(seed.sourceHashes))
  assert.equal(hashFile(join(seed.root, p)), h);
const root = join(out, 'project');
cpSync(seed.root, root, { recursive: true });
const fingerprint = workspaceFingerprint(root);
const deps = await build({
  entryPoints: [process.argv[1], 'studio/workspace/compute-service-host.ts'],
  bundle: true,
  platform: 'node',
  format: 'esm',
  packages: 'external',
  write: false,
  outdir: join(out, 'unused'),
  metafile: true,
  logLevel: 'silent',
});
const binding = {
  id: 'changeset:neutral',
  proposalHash: 'a'.repeat(64),
  baseFingerprint: 'b'.repeat(64),
};
const zero = { sessions: 0, receipts: 0, utf8Bytes: 0, utf16Bytes: 0 };
const sha = (s) => createHash('sha256').update(s).digest('hex');
const snapshot = JSON.stringify({
  text: '😀中\u0001\t"\\'.repeat(10000),
  empty: null,
  boolean: true,
});
const consumeAll = (store, manifest, owner = 'owner', current = binding) => {
  for (let i = 0; i < manifest.pageCount; i++)
    store.page(owner, manifest.session, current, i, i);
  return store.complete(
    owner,
    manifest.session,
    current,
    manifest.snapshotHash,
  );
};
const cases = [
  {
    id: 'actual-changeset-snapshot-reconstruction-no-approval',
    async run() {
      const registry = new StudioCommandRegistry({
        projectRoot: root,
        kernelCliPath: resolve('target/debug/kernelctl.exe'),
      });
      const store = new ReviewDeliveryStore();
      try {
        const changes = new StudioChangeSetService({
          projectRoot: root,
          kernelCliPath: resolve('target/debug/kernelctl.exe'),
          registry,
        });
        const change = await changes.propose({
          summary: 'Complete immutable snapshot',
          operations: [
            {
              command: 'project.file.create',
              input: { path: 'notes/review.txt', content: 'a'.repeat(120000) },
            },
          ],
        });
        const json = JSON.stringify(change),
          manifest = store.open('host:project', change, json);
        let joined = '',
          maximum = 0;
        assert(manifest.pageCount > 1);
        assert.equal(manifest.utf8Bytes, Buffer.byteLength(json));
        for (let i = 0; i < manifest.pageCount; i++) {
          const reply = store.page(
              'host:project',
              manifest.session,
              change,
              i,
              `request:页${i}`,
            ),
            page = reply.structuredContent;
          assert.equal(page.index, i);
          assert.equal(page.offset, joined.length);
          assert.equal(page.fragmentHash, sha(page.jsonFragment));
          assert.equal(page.snapshotHash, manifest.snapshotHash);
          assert.equal(page.proposalHash, change.proposalHash);
          assert.equal(reply.content[0].text, JSON.stringify(page));
          maximum = Math.max(
            maximum,
            mcpResponseBytes(`request:页${i}`, reply),
          );
          joined += page.jsonFragment;
        }
        assert(maximum <= 262144);
        assert.equal(sha(joined), manifest.snapshotHash);
        assert.deepEqual(JSON.parse(joined), change);
        const complete = store.complete(
          'host:project',
          manifest.session,
          change,
          manifest.snapshotHash,
        );
        store.consume(
          'host:project',
          complete.receipt,
          change,
          manifest.snapshotHash,
        );
        assert.deepEqual(store.retention, zero);
        assert.equal(changes.read(change.id).approval, null);
        assert.equal(workspaceFingerprint(root), fingerprint);
        return {
          pages: manifest.pageCount,
          maximumWireBytes: maximum,
          snapshotBytes: manifest.utf8Bytes,
          approval: null,
          sourceUnchanged: true,
          scope:
            'Internal actual-domain snapshot delivery; public MCP integration NOT_RUN',
        };
      } finally {
        store.dispose();
        registry.dispose();
      }
    },
  },
  {
    id: 'unicode-escape-reconstruction-and-immutable-manifest',
    run() {
      const store = new ReviewDeliveryStore();
      try {
        const manifest = store.open('owner', binding, snapshot),
          saved = structuredClone(manifest);
        manifest.proposalHash = 'tampered';
        let joined = '';
        for (let i = 0; i < saved.pageCount; i++) {
          const r = store.page(
              'owner',
              saved.session,
              binding,
              i,
              `id:"\\${i}`,
            ),
            p = r.structuredContent;
          assert(mcpResponseBytes(`id:"\\${i}`, r) <= 262144);
          assert.equal(p.proposalHash, binding.proposalHash);
          const last = p.jsonFragment.charCodeAt(p.jsonFragment.length - 1);
          assert(!(last >= 0xd800 && last <= 0xdbff));
          joined += p.jsonFragment;
        }
        assert.equal(joined, snapshot);
        assert.deepEqual(JSON.parse(joined), JSON.parse(snapshot));
        return { pages: saved.pageCount, exactHash: sha(joined) };
      } finally {
        store.dispose();
      }
    },
  },
  {
    id: 'missing-page-duplicate-and-out-of-order-completion',
    run() {
      const store = new ReviewDeliveryStore();
      try {
        const m = store.open('owner', binding, snapshot);
        assert(m.pageCount > 2);
        for (let i = m.pageCount - 1; i >= 0; i--)
          if (i !== 1) store.page('owner', m.session, binding, i, i);
        store.page('owner', m.session, binding, 0, 0);
        assert.throws(
          () => store.complete('owner', m.session, binding, m.snapshotHash),
          { code: 'REVIEW_DELIVERY_INCOMPLETE' },
        );
        store.page('owner', m.session, binding, 1, 1);
        const a = store.complete('owner', m.session, binding, m.snapshotHash),
          b = store.complete('owner', m.session, binding, m.snapshotHash);
        assert.equal(a.receipt, b.receipt);
        store.consume('owner', a.receipt, binding, m.snapshotHash);
        assert.throws(
          () => store.consume('owner', a.receipt, binding, m.snapshotHash),
          { code: 'REVIEW_DELIVERY_RECEIPT' },
        );
        assert.deepEqual(store.retention, zero);
        return {
          missingRejected: true,
          duplicatesDoNotCount: true,
          outOfOrderAllowed: true,
          oneShot: true,
        };
      } finally {
        store.dispose();
      }
    },
  },
  {
    id: 'cross-owner-stale-binding-and-snapshot-mismatch',
    run() {
      const store = new ReviewDeliveryStore();
      try {
        const m = store.open('owner', binding, snapshot);
        assert.throws(() => store.page('foreign', m.session, binding, 0, 0), {
          code: 'REVIEW_DELIVERY_UNKNOWN',
        });
        assert.throws(() => store.cancel('foreign', m.session), {
          code: 'REVIEW_DELIVERY_UNKNOWN',
        });
        assert.equal(store.retention.sessions, 1);
        const receipt = consumeAll(store, m);
        assert.throws(
          () => store.complete('owner', m.session, binding, '0'.repeat(64)),
          { code: 'REVIEW_DELIVERY_HASH' },
        );
        assert.throws(
          () =>
            store.consume('foreign', receipt.receipt, binding, m.snapshotHash),
          { code: 'REVIEW_DELIVERY_UNKNOWN' },
        );
        assert.throws(
          () =>
            store.consume('owner', receipt.receipt, binding, '0'.repeat(64)),
          { code: 'REVIEW_DELIVERY_HASH' },
        );
        assert.throws(
          () =>
            store.page(
              'owner',
              m.session,
              { ...binding, baseFingerprint: 'c'.repeat(64) },
              0,
              0,
            ),
          { code: 'REVIEW_DELIVERY_STALE' },
        );
        assert.deepEqual(store.retention, zero);
        assert.throws(
          () =>
            store.consume('owner', receipt.receipt, binding, m.snapshotHash),
          { code: 'REVIEW_DELIVERY_RECEIPT' },
        );
        return { foreignCannotRetire: true, staleRetiresReceipt: true };
      } finally {
        store.dispose();
      }
    },
  },
  {
    id: 'failed-projection-abort-and-invalid-page-do-not-deliver',
    run() {
      const store = new ReviewDeliveryStore();
      try {
        const m = store.open('owner', binding, '"small"');
        assert.throws(
          () => store.page('owner', m.session, binding, 0, 'i'.repeat(262144)),
          { code: 'REVIEW_DELIVERY_ENVELOPE' },
        );
        assert.throws(
          () =>
            store.page('owner', m.session, binding, 0, 0, AbortSignal.abort()),
          { name: 'AbortError' },
        );
        for (const index of [-1, 1, 0.5, NaN])
          assert.throws(
            () => store.page('owner', m.session, binding, index, 0),
            { code: 'REVIEW_DELIVERY_PAGE' },
          );
        assert.throws(
          () => store.complete('owner', m.session, binding, m.snapshotHash),
          { code: 'REVIEW_DELIVERY_INCOMPLETE' },
        );
        consumeAll(store, m);
        return {
          projectionFailureNotDelivered: true,
          abortNotDelivered: true,
          invalidPages: 4,
        };
      } finally {
        store.dispose();
      }
    },
  },
  {
    id: 'cancel-abort-disposal-and-expiry-reclaim-all-state',
    run() {
      mock.timers.enable({ apis: ['setTimeout'] });
      const store = new ReviewDeliveryStore();
      try {
        const a = store.open('owner', binding, snapshot);
        const receipt = consumeAll(store, a);
        store.cancel('owner', a.session);
        assert.deepEqual(store.retention, zero);
        assert.throws(
          () =>
            store.consume('owner', receipt.receipt, binding, a.snapshotHash),
          { code: 'REVIEW_DELIVERY_RECEIPT' },
        );
        const controller = new AbortController();
        store.open('owner', binding, snapshot, { signal: controller.signal });
        controller.abort();
        assert.deepEqual(store.retention, zero);
        assert.throws(
          () =>
            store.open('owner', binding, snapshot, {
              signal: AbortSignal.abort(),
            }),
          { name: 'AbortError' },
        );
        assert.deepEqual(store.retention, zero);
        const b = store.open('owner', binding, snapshot);
        consumeAll(store, b);
        mock.timers.tick(limits.ttlMs - 1);
        assert.equal(store.retention.sessions, 1);
        store.page('owner', b.session, binding, 0, 0);
        mock.timers.tick(1);
        assert.deepEqual(store.retention, zero);
        assert.throws(() => store.page('owner', b.session, binding, 0, 0), {
          code: 'REVIEW_DELIVERY_UNKNOWN',
        });
        store.open('owner', binding, snapshot);
        store.dispose();
        assert.deepEqual(store.retention, zero);
        assert.throws(() => store.open('owner', binding, snapshot), {
          code: 'REVIEW_DELIVERY_CLOSED',
        });
        return {
          cancel: true,
          hostAbort: true,
          preAbort: true,
          expiryTimer: true,
          readDoesNotExtendTtl: true,
          dispose: true,
        };
      } finally {
        store.dispose();
        mock.timers.reset();
      }
    },
  },
  {
    id: 'session-capacity-rejection-and-reuse',
    run() {
      const store = new ReviewDeliveryStore();
      try {
        const opened = Array.from({ length: limits.liveSessions }, () =>
          store.open('owner', binding, '"x"'),
        );
        assert.throws(() => store.open('owner', binding, '"x"'), {
          code: 'REVIEW_DELIVERY_CAPACITY',
        });
        assert.equal(store.retention.sessions, 8);
        store.cancel('owner', opened[0].session);
        store.open('owner', binding, '"x"');
        assert.equal(store.retention.sessions, 8);
        return { limit: 8, noEviction: true, reused: true };
      } finally {
        store.dispose();
        assert.deepEqual(store.retention, zero);
      }
    },
  },
  {
    id: 'actual-utf16-retention-boundary-and-reclamation',
    run() {
      const store = new ReviewDeliveryStore();
      try {
        const json = '"' + 'a'.repeat(limits.retainedUtf16Bytes / 2 - 2) + '"';
        assert.throws(() => store.open('owner', binding, json + ' '), {
          code: 'REVIEW_DELIVERY_CAPACITY',
        });
        assert.deepEqual(store.retention, zero);
        const m = store.open('owner', binding, json);
        assert.equal(store.retention.utf16Bytes, limits.retainedUtf16Bytes);
        assert.throws(() => store.open('owner', binding, '0'), {
          code: 'REVIEW_DELIVERY_CAPACITY',
        });
        store.cancel('owner', m.session);
        assert.deepEqual(store.retention, zero);
        store.open('owner', binding, '0');
        return {
          exactUtf16Bytes: limits.retainedUtf16Bytes,
          oneUnitOverRejected: true,
          aggregateOverRejected: true,
          reused: true,
        };
      } finally {
        store.dispose();
      }
    },
  },
  {
    id: 'actual-utf8-retention-boundary-and-reclamation',
    run() {
      const store = new ReviewDeliveryStore();
      try {
        const available = limits.retainedUtf8Bytes - 2,
          json =
            '"' +
            '中'.repeat(Math.floor(available / 3)) +
            'x'.repeat(available % 3) +
            '"';
        assert.equal(Buffer.byteLength(json), limits.retainedUtf8Bytes);
        assert(json.length * 2 < limits.retainedUtf16Bytes);
        assert.throws(() => store.open('owner', binding, json + ' '), {
          code: 'REVIEW_DELIVERY_CAPACITY',
        });
        assert.deepEqual(store.retention, zero);
        const m = store.open('owner', binding, json);
        assert.equal(store.retention.utf8Bytes, limits.retainedUtf8Bytes);
        assert.throws(() => store.open('owner', binding, '0'), {
          code: 'REVIEW_DELIVERY_CAPACITY',
        });
        store.cancel('owner', m.session);
        assert.deepEqual(store.retention, zero);
        store.open('owner', binding, '0');
        return {
          exactUtf8Bytes: limits.retainedUtf8Bytes,
          oneByteOverRejected: true,
          aggregateOverRejected: true,
          reused: true,
        };
      } finally {
        store.dispose();
      }
    },
  },
];
const receipt = await runEngineGate(
  'R17',
  'r17-studio-ai-delivery/1',
  'P88-01-review-delivery-v2',
  'INTERNAL_DELIVERY_LEDGER_NOT_PUBLIC_REVIEW_OR_APPROVAL',
  cases,
  [
    process.argv[1],
    contract,
    fixturePath,
    process.execPath,
    'package-lock.json',
    ...Object.keys(deps.metafile.inputs),
    ...Object.keys(seed.sourceHashes).map((p) => join(root, p)),
  ],
);
writeFileSync(
  join(out, 'selected-result.json'),
  JSON.stringify(
    {
      result: join(receipt.output, 'result.json'),
      formalAdmission: false,
      qualification: 'NOT_RUN',
    },
    null,
    2,
  ),
);
