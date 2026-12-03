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
import { pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';
import { build } from 'esbuild';
import { StudioCommandRegistry } from '../../studio/workspace/studio-command-registry.ts';
import { StudioChangeSetService } from '../../studio/workspace/changesets/index.ts';
import { startChangeSetFileReviewWorker } from '../../studio/workspace/changesets/preview-executor.ts';
import { validateChangeSetFileReview } from '../../studio/electron/renderer/changeset-file-review.ts';
import { workspaceFingerprint } from '../../studio/workspace/workspace-fingerprint.ts';
import { previewScratchNames } from '../r9/scratch-inventory.mjs';
import { runEngineGate, readJson, hashFile } from './evidence.ts';

const parent = resolve(
  'artifacts/engine-functional/r17-workbench-review-controls',
);
mkdirSync(parent, { recursive: true });
const out = mkdtempSync(join(parent, 'run-')),
  root = join(out, 'project'),
  temporary = join(out, 'temporary');
mkdirSync(temporary);
process.env.TMP = process.env.TEMP = process.env.TMPDIR = temporary;
process.env.AIGAME_COMPUTE_SERVICE_DIRECTORY = join(out, 'compute');
const fixture =
  'artifacts/engine-functional/r17-authoring-fixture-v5/prepared-rWVgmF/fixture.json';
const seed = readJson(fixture).presets.find((p) => p.preset === '2d');
for (const [path, hash] of Object.entries(seed.sourceHashes))
  assert.equal(hashFile(join(seed.root, path)), hash);
cpSync(seed.root, root, { recursive: true });
const kernelCliPath = resolve('target/debug/kernelctl.exe'),
  inspectorExecutable = resolve('target/debug/ai-game-player.exe');
const registry = new StudioCommandRegistry({
  projectRoot: root,
  kernelCliPath,
});
const changes = new StudioChangeSetService({
  projectRoot: root,
  kernelCliPath,
  registry,
});
const before = '\ufeffbefore🙂\n' + '原始内容🙂\n'.repeat(40000),
  after = '\ufeffafter🙂\n' + '变更内容🙂\n'.repeat(40000);
const sha = (s) => createHash('sha256').update(s).digest('hex');
writeFileSync(join(root, 'review.txt'), before);
const proposal = await changes.propose({
  summary: 'Complete renderer review controls',
  operations: [
    {
      command: 'project.file.write',
      input: { path: 'review.txt', content: after, baseHash: sha(before) },
    },
  ],
});
const args = {
  id: proposal.id,
  proposalHash: proposal.proposalHash,
  path: 'review.txt',
};
const fingerprint = workspaceFingerprint(root),
  artifacts = [];
const regressions = [
  'scripts/check-changeset-file-review.ts',
  'scripts/check-r9-changeset-preview.mjs',
];
const deps = await build({
  entryPoints: [process.argv[1], ...regressions],
  bundle: true,
  platform: 'node',
  format: 'esm',
  packages: 'external',
  write: false,
  outdir: join(out, 'unused'),
  metafile: true,
  logLevel: 'silent',
});
let complete;
try {
  await runEngineGate(
    'R17',
    'r17-studio-ai-delivery/1',
    'P88-01-workbench-review-controls',
    'CURRENT_WORKER_RENDERER_AND_ORIGINAL_REVIEW_REGRESSIONS',
    [
      {
        id: 'complete-unicode-bom-byte-identity-off-process',
        async run() {
          assert.equal(proposal.files[0].beforeText, null);
          assert.equal(proposal.files[0].afterText, null);
          complete = await registry.readChangeSetFileReview(args);
          assert.deepEqual(
            await validateChangeSetFileReview(
              proposal,
              args.path,
              complete,
              new AbortController().signal,
            ),
            { before, after },
          );
          assert.equal(complete.before.fileHash, sha(before));
          assert.equal(complete.after.fileHash, sha(after));
          assert.equal(workspaceFingerprint(root), fingerprint);
          assert.equal(changes.read(proposal.id).status, 'awaitingApproval');
          assert.equal(changes.read(proposal.id).approval, null);
          return {
            beforeBytes: Buffer.byteLength(before),
            afterBytes: Buffer.byteLength(after),
            exactBom: true,
            sourceUnchanged: true,
            approval: null,
          };
        },
      },
      {
        id: 'stale-path-and-untrusted-input-rejected',
        async run() {
          await assert.rejects(
            registry.readChangeSetFileReview({
              ...args,
              proposalHash: '0'.repeat(64),
            }),
            { code: 'CHANGESET_REVIEW_STALE' },
          );
          await assert.rejects(
            registry.readChangeSetFileReview({
              ...args,
              path: '../not-in-proposal',
            }),
            { code: 'CHANGESET_REVIEW_FILE_NOT_FOUND' },
          );
          for (const extra of [
            { workerUrl: 'arbitrary' },
            { kernelCliPath: 'arbitrary' },
            { reviewProtocol: 'changeset-review/2' },
            { offset: 1 },
            { requestId: 'caller' },
          ])
            await assert.rejects(
              registry.readChangeSetFileReview({ ...args, ...extra }),
              { code: 'CHANGESET_ARGUMENT_INVALID' },
            );
          return { stale: true, unknownPath: true, extraKeys: 5 };
        },
      },
      {
        id: 'corrupt-cache-does-not-fallback-to-current-source',
        async run() {
          const cache = join(
              root,
              '.aigame/local/changes/review-content',
              sha(before),
            ),
            bytes = readFileSync(cache);
          try {
            writeFileSync(cache, 'invalid');
            await assert.rejects(registry.readChangeSetFileReview(args), {
              code: 'CHANGESET_REVIEW_HASH_MISMATCH',
            });
          } finally {
            writeFileSync(cache, bytes);
          }
          assert.equal(
            (await registry.readChangeSetFileReview(args)).before.text,
            before,
          );
          return { rejected: true, recovered: true };
        },
      },
      {
        id: 'actual-worker-inflight-cancel-awaits-close-and-cleans-scratch',
        async run() {
          const scratch = previewScratchNames(tmpdir()),
            abort = new AbortController();
          let observed = false;
          const task = startChangeSetFileReviewWorker(
            {
              kind: 'changeset-file-review',
              requestId: 'cancel-review-control',
              projectRoot: root,
              kernelCliPath,
              inspectorExecutable,
              review: args,
            },
            {
              signal: abort.signal,
              onProgress(phase) {
                assert.equal(phase, 'reading');
                observed = true;
                abort.abort();
              },
            },
          );
          await assert.rejects(task.result, {
            code: 'CHANGESET_PREVIEW_CANCELLED',
          });
          await task.closed;
          assert(observed);
          assert.deepEqual(previewScratchNames(tmpdir()), scratch);
          assert.equal(workspaceFingerprint(root), fingerprint);
          return {
            actualReadingObserved: true,
            closed: true,
            scratchRestored: true,
          };
        },
      },
      {
        id: 'renderer-rejects-partial-stale-corrupt-and-false-empty-evidence',
        async run() {
          assert(complete);
          const mutations = [
            (r) => (r.id = 'wrong'),
            (r) => (r.proposalHash = '0'.repeat(64)),
            (r) => (r.path = 'other'),
            (r) => (r.after.side = 'before'),
            (r) => (r.after.fileHash = '0'.repeat(64)),
            (r) => (r.after.offset = 1),
            (r) => (r.after.nextOffset = 20),
            (r) => r.after.total++,
            (r) => (r.after.text = 'corrupt'),
            (r) => (r.after.exists = false),
            (r) => {
              r.after.text = '';
              r.after.total = 0;
            },
            (r) => (r.before = null),
            (r) => (r.after.text = r.after.text.replace('变', '更')),
          ];
          for (const mutate of mutations) {
            const reply = structuredClone(complete);
            mutate(reply);
            await assert.rejects(
              validateChangeSetFileReview(
                proposal,
                args.path,
                reply,
                new AbortController().signal,
              ),
            );
          }
          const abort = new AbortController();
          abort.abort();
          await assert.rejects(
            validateChangeSetFileReview(
              proposal,
              args.path,
              complete,
              abort.signal,
            ),
            { name: 'AbortError' },
          );
          return { rejectedVariants: mutations.length, aborted: true };
        },
      },
      {
        id: 'true-empty-absent-and-binary-semantics',
        async run() {
          const empty = await changes.propose({
            summary: 'Empty exact file',
            operations: [
              {
                command: 'project.file.create',
                input: { path: 'empty.txt', content: '' },
              },
            ],
          });
          const review = await registry.readChangeSetFileReview({
            id: empty.id,
            proposalHash: empty.proposalHash,
            path: 'empty.txt',
          });
          assert.equal(review.before.exists, false);
          assert.equal(review.before.fileHash, null);
          assert.equal(review.after.exists, true);
          assert.equal(review.after.fileHash, sha(''));
          assert.deepEqual(
            await validateChangeSetFileReview(
              empty,
              'empty.txt',
              review,
              new AbortController().signal,
            ),
            { before: '', after: '' },
          );
          for (const field of ['exists', 'text', 'total']) {
            const bad = structuredClone(review);
            bad.before[field] =
              field === 'exists' ? true : field === 'text' ? '' : 1;
            await assert.rejects(
              validateChangeSetFileReview(
                empty,
                'empty.txt',
                bad,
                new AbortController().signal,
              ),
            );
          }
          const binary = await changes.propose({
            summary: 'Binary cannot be text',
            operations: [
              {
                command: 'project.file.create',
                input: { path: 'binary.txt', content: 'head\u0000tail' },
              },
            ],
          });
          await assert.rejects(
            registry.readChangeSetFileReview({
              id: binary.id,
              proposalHash: binary.proposalHash,
              path: 'binary.txt',
            }),
            { code: 'CHANGESET_REVIEW_BINARY' },
          );
          return {
            trueEmpty: true,
            absenceVariantsRejected: 3,
            binaryUnavailable: true,
          };
        },
      },
      {
        id: 'retired-owner-cannot-start-new-review',
        async run() {
          const retired = new StudioCommandRegistry({
            projectRoot: root,
            kernelCliPath,
          });
          retired.dispose();
          await assert.rejects(retired.readChangeSetFileReview(args), {
            name: 'AbortError',
          });
          return { retirementGuard: true };
        },
      },
      ...regressions.map((script, i) => ({
        id:
          i === 0
            ? 'original-file-review-assertions'
            : 'original-preview-assertions',
        run() {
          let invocation = resolve(script);
          if (i === 1) {
            const currentFixture = join(out, 'current-preview-fixture');
            cpSync(seed.root, currentFixture, { recursive: true });
            writeFileSync(join(currentFixture, 'review.txt'), 'initial');
            const original = readFileSync(script, 'utf8');
            const oldFixture =
              "resolve('artifacts/r9-scheduling-baseline-RwsB74/changeset-project-backup')";
            assert.equal(original.split(oldFixture).length, 2);
            // Only fixture location and relative import resolution change. Every
            // original assertion remains byte-for-byte in this current-SDK run.
            const adapted = original
              .replace(oldFixture, JSON.stringify(currentFixture))
              .replace(
                /from '((?:\.\.\/|\.\/)[^']+)'/g,
                (_match, path) =>
                  `from ${JSON.stringify(pathToFileURL(resolve('scripts', path)).href)}`,
              );
            invocation = join(out, 'original-preview-current-sdk.mjs');
            writeFileSync(invocation, adapted);
            artifacts.push(invocation);
          }
          const child = spawnSync(process.execPath, [invocation], {
            encoding: 'utf8',
            windowsHide: true,
            timeout: 180000,
            maxBuffer: 2 * 1024 * 1024,
          });
          const log = join(out, `original-${i}.json`);
          writeFileSync(
            log,
            JSON.stringify(
              {
                script,
                status: child.status,
                stdout: child.stdout,
                stderr: child.stderr,
                error: String(child.error ?? ''),
              },
              null,
              2,
            ),
          );
          artifacts.push(log);
          assert.equal(child.status, 0, `${child.stdout}\n${child.stderr}`);
          const receipt = JSON.parse(child.stdout);
          assert.equal(receipt.passed, true, child.stdout);
          artifacts.push(join(receipt.output, 'result.json'));
          return {
            originalScript: script,
            assertionsUnmodified: true,
            receipt,
          };
        },
      })),
    ],
    [
      process.argv[1],
      fixture,
      'docs/design/R17-WORKBENCH-FILE-REVIEW-CONTRACT-v2.json',
      ...Object.keys(deps.metafile.inputs),
      kernelCliPath,
      inspectorExecutable,
      process.execPath,
      'package-lock.json',
    ],
    () => artifacts,
  );
} finally {
  registry.dispose();
}
