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
import { tmpdir } from 'node:os';
import { build } from 'esbuild';
import { StudioCommandRegistry } from '../../studio/workspace/studio-command-registry.ts';
import { StudioChangeSetService } from '../../studio/workspace/changesets/index.ts';
import { startChangeSetResourceBytesWorker } from '../../studio/workspace/changesets/preview-executor.ts';
import { validateChangeSetResourceReview } from '../../studio/electron/renderer/changeset-resource-review.ts';
import { workspaceFingerprint } from '../../studio/workspace/workspace-fingerprint.ts';
import { previewScratchNames } from '../r9/scratch-inventory.mjs';
import { readJson, runEngineGate } from './evidence.ts';

const fixturePath = process.argv[2];
assert(fixturePath, 'Pass an owned UI fixture config');
const fixture = readJson(fixturePath),
  parent = resolve(
    'artifacts/engine-functional/r17-workbench-resource-controls',
  );
mkdirSync(parent, { recursive: true });
const out = mkdtempSync(join(parent, 'run-')),
  root = join(out, 'project'),
  temporary = join(out, 'temporary');
mkdirSync(temporary);
cpSync(fixture.root, root, { recursive: true });
process.env.TMP = process.env.TEMP = process.env.TMPDIR = temporary;
process.env.AIGAME_COMPUTE_SERVICE_DIRECTORY = join(out, 'compute');
const kernelCliPath = join(fixture.appRoot, 'target/debug/kernelctl.exe'),
  player = join(fixture.appRoot, 'target/debug/ai-game-player.exe');
const registry = new StudioCommandRegistry({
  projectRoot: root,
  kernelCliPath,
  playerExecutablePath: player,
});
const changes = new StudioChangeSetService({
  projectRoot: root,
  kernelCliPath,
  registry,
});
const fingerprint = workspaceFingerprint(root),
  sha = (bytes) => createHash('sha256').update(bytes).digest('hex');
const states = fixture.prepared.map((p) => {
  const c = changes.read(p.id);
  return {
    id: c.id,
    proposalHash: c.proposalHash,
    status: c.status,
    approval: c.approval,
  };
});
const args = (p) => ({ id: p.id, proposalHash: p.proposalHash, path: p.path });
const image = fixture.prepared[0],
  imageChange = changes.read(image.id);
let imageReview;
const deps = await build({
  entryPoints: [
    process.argv[1],
    'studio/workspace/changesets/preview-worker.ts',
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
try {
  await runEngineGate(
    'R17',
    'r17-studio-ai-delivery/1',
    'P88-01-workbench-resource-controls',
    'EXACT_BYTES_NATIVE_DECODE_RENDERER_VALIDATION_AND_LIFETIME',
    [
      ...fixture.prepared.map((p) => ({
        id: `actual-native-${p.name}`,
        async run() {
          const review = await registry.readChangeSetResourceReview(args(p));
          await validateChangeSetResourceReview(
            changes.read(p.id),
            p.path,
            review,
            new AbortController().signal,
          );
          assert.equal(sha(review[p.side].bytes), p.hash);
          assert.equal(review[p.side].bytes.length, p.size);
          assert.equal(
            review[p.side === 'before' ? 'after' : 'before'].bytes,
            null,
          );
          assert.equal(
            review[p.side].inspection.kind,
            p.kind === 'image'
              ? 'model-image'
              : p.kind === 'audio'
                ? 'audio'
                : 'static-glb',
          );
          if (p === image) imageReview = review;
          return {
            hash: p.hash,
            bytes: p.size,
            side: p.side,
            inspection: review[p.side].inspection,
          };
        },
      })),
      {
        id: 'invalid-stale-and-untrusted-arguments',
        async run() {
          for (const extra of [
            { executable: player },
            { offset: 0 },
            { kind: 'arbitrary' },
            { side: 'before' },
            { projectRoot: root },
          ])
            await assert.rejects(
              registry.readChangeSetResourceReview({
                ...args(image),
                ...extra,
              }),
              { code: 'CHANGESET_ARGUMENT_INVALID' },
            );
          await assert.rejects(
            registry.readChangeSetResourceReview({
              ...args(image),
              proposalHash: '0'.repeat(64),
            }),
            { code: 'CHANGESET_REVIEW_STALE' },
          );
          await assert.rejects(
            registry.readChangeSetResourceReview({
              ...args(image),
              path: 'not-in-proposal.png',
            }),
            { code: 'CHANGESET_REVIEW_FILE_NOT_FOUND' },
          );
          await assert.rejects(
            registry.readChangeSetResourceReview({
              ...args(image),
              path: 'arbitrary.bin',
            }),
            { code: 'CHANGESET_REVIEW_BINARY' },
          );
          return {
            extraKeys: 5,
            stale: true,
            unknownPath: true,
            unsupported: true,
          };
        },
      },
      {
        id: 'corrupt-snapshot-rejected-and-recoverable',
        async run() {
          const pending = fixture.prepared[1];
          const cache = join(
              root,
              '.aigame/local/changes/review-content',
              pending.hash,
            ),
            original = readFileSync(cache);
          try {
            writeFileSync(cache, 'corrupt');
            await assert.rejects(
              registry.readChangeSetResourceReview(args(pending)),
              { code: 'CHANGESET_REVIEW_HASH_MISMATCH' },
            );
          } finally {
            writeFileSync(cache, original);
          }
          assert.equal(
            sha(
              (await registry.readChangeSetResourceReview(args(pending))).after
                .bytes,
            ),
            pending.hash,
          );
          return { corruptionRejected: true, restored: true };
        },
      },
      {
        id: 'renderer-rejects-stale-corrupt-absent-and-invalid-media-evidence',
        async run() {
          assert(imageReview);
          const mutations = [
            (r) => (r.id = 'wrong'),
            (r) => (r.proposalHash = '0'.repeat(64)),
            (r) => (r.path = 'wrong.png'),
            (r) => (r.mime = 'audio/wav'),
            (r) => (r.after.fileHash = '0'.repeat(64)),
            (r) => (r.after.side = 'before'),
            (r) => (r.after.bytes[0] ^= 1),
            (r) => (r.after.bytes = null),
            (r) => (r.after.inspection.sha256 = '0'.repeat(64)),
            (r) => (r.after.inspection.width = 0),
            (r) => r.after.inspection.decodedBytes++,
            (r) => (r.before.bytes = new Uint8Array()),
            (r) => (r.before.inspection = r.after.inspection),
          ];
          for (const change of mutations) {
            const mutated = structuredClone(imageReview);
            change(mutated);
            await assert.rejects(
              validateChangeSetResourceReview(
                imageChange,
                image.path,
                mutated,
                new AbortController().signal,
              ),
            );
          }
          const abort = new AbortController();
          abort.abort();
          await assert.rejects(
            validateChangeSetResourceReview(
              imageChange,
              image.path,
              imageReview,
              abort.signal,
            ),
            { name: 'AbortError' },
          );
          return { rejectedVariants: mutations.length, preabort: true };
        },
      },
      {
        id: 'actual-byte-worker-cancellation-awaits-cleanup',
        async run() {
          const before = previewScratchNames(tmpdir()),
            abort = new AbortController();
          let reading = false;
          const task = startChangeSetResourceBytesWorker(
            {
              kind: 'changeset-resource-bytes',
              requestId: 'resource-cancel-control',
              projectRoot: root,
              kernelCliPath,
              inspectorExecutable: player,
              review: args(image),
            },
            {
              signal: abort.signal,
              onProgress(phase) {
                assert.equal(phase, 'reading');
                reading = true;
                abort.abort();
              },
            },
          );
          await assert.rejects(task.result, {
            code: 'CHANGESET_PREVIEW_CANCELLED',
          });
          await task.closed;
          assert(reading);
          assert.deepEqual(previewScratchNames(tmpdir()), before);
          const retired = new StudioCommandRegistry({
            projectRoot: root,
            kernelCliPath,
            playerExecutablePath: player,
          });
          retired.dispose();
          await assert.rejects(
            retired.readChangeSetResourceReview(args(image)),
            { name: 'AbortError' },
          );
          return {
            actualReading: true,
            closed: true,
            scratchRestored: true,
            retiredOwnerRejected: true,
          };
        },
      },
      {
        id: 'source-and-approval-unchanged-by-review',
        run() {
          assert.equal(workspaceFingerprint(root), fingerprint);
          assert.deepEqual(
            fixture.prepared.map((p) => {
              const c = changes.read(p.id);
              return {
                id: c.id,
                proposalHash: c.proposalHash,
                status: c.status,
                approval: c.approval,
              };
            }),
            states,
          );
          return { sourceUnchanged: true, approvalUnchanged: true };
        },
      },
    ],
    [
      process.argv[1],
      fixturePath,
      'docs/design/R17-WORKBENCH-RESOURCE-REVIEW-CONTRACT-v2.json',
      kernelCliPath,
      player,
      process.execPath,
      'package-lock.json',
      ...Object.keys(deps.metafile.inputs),
    ],
    () => [],
  );
} finally {
  registry.dispose();
}
