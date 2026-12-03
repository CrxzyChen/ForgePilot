import assert from 'node:assert/strict';
import {
  cpSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { previewScratchNames } from './r9/scratch-inventory.mjs';
import { createHash } from 'node:crypto';
import { mock } from 'node:test';
import { StudioCommandRegistry } from '../studio/workspace/studio-command-registry.ts';
import { StudioChangeSetService } from '../studio/workspace/changesets/index.ts';
import { startChangeSetPreview } from '../studio/workspace/changesets/preview-task.ts';
import { workspaceFingerprint, workspaceFingerprintAsync } from '../studio/workspace/workspace-fingerprint.ts';

const output = mkdtempSync(resolve('artifacts/r9-changeset-preview-'));
const temporaryRoot = join(output, 'temporary');
mkdirSync(temporaryRoot);
process.env.TMP = process.env.TEMP = process.env.TMPDIR = temporaryRoot;
process.env.AIGAME_COMPUTE_SERVICE_DIRECTORY = join(output, 'private-service');
const projectRoot = join(output, 'project');
cpSync(
  resolve('artifacts/r9-scheduling-baseline-RwsB74/changeset-project-backup'),
  projectRoot,
  { recursive: true },
);
const kernelCliPath = resolve('target/debug/kernelctl.exe');
const registry = new StudioCommandRegistry({ projectRoot, kernelCliPath });
const changes = new StudioChangeSetService({
  projectRoot,
  kernelCliPath,
  registry,
});
const proposal = {
  summary: 'R9 shared ordinary proposal',
  operations: [
    {
      command: 'project.file.write',
      input: {
        path: 'review.txt',
        content: 'candidate',
        baseHash: createHash('sha256').update('initial').digest('hex'),
      },
    },
  ],
};
const source = readFileSync(join(projectRoot, 'review.txt'), 'utf8');
const before = workspaceFingerprint(projectRoot);
try {
  assert.equal(await workspaceFingerprintAsync(projectRoot), before);
  const expected = changes.prepareProposal(proposal);
  const actual = await changes.propose(proposal);
  assert.equal(actual.proposalHash, expected.proposalHash);
  assert.deepEqual(actual.files, expected.files);
  assert.equal(actual.status, 'awaitingApproval');
  assert.equal(actual.approval, null);
  assert.equal(workspaceFingerprint(projectRoot), before);
  assert.equal(readFileSync(join(projectRoot, 'review.txt'), 'utf8'), source);
  await assert.rejects(
    changes.propose({
      summary: 'reject read operation',
      operations: [{ command: 'project.refresh' }],
    }),
    { code: 'CHANGESET_COMMAND_NOT_MUTATING' },
  );

  const scratch = () => previewScratchNames(tmpdir());
  const initialScratch = scratch();
  const abort = new AbortController();
  let observedBuild = false;
  const task = startChangeSetPreview(
    {
      kind: 'changeset-preview',
      requestId: 'cancel-ordinary-proposal',
      projectRoot,
      kernelCliPath,
      inspectorExecutable: resolve('target/debug/ai-game-player.exe'),
      proposal,
    },
    {
      signal: abort.signal,
      onProgress() {
        observedBuild = true;
        abort.abort();
      },
    },
  );
  await assert.rejects(task.result, { code: 'CHANGESET_PREVIEW_CANCELLED' });
  await task.closed;
  assert.equal(observedBuild, true);
  assert.deepEqual(scratch(), initialScratch);
  assert.equal(workspaceFingerprint(projectRoot), before);

  const count = changes.list().length;
  const stale = mock.method(registry, 'prepareChangeSetProposal', async () => {
    writeFileSync(join(projectRoot, 'review.txt'), 'human edit');
    return expected;
  });
  try {
    await assert.rejects(changes.propose(proposal), {
      code: 'CHANGESET_BASE_CHANGED',
    });
  } finally {
    stale.mock.restore();
  }
  assert.equal(
    changes.list().length,
    count,
    'stale candidate must not be persisted',
  );
  assert.equal(
    readFileSync(join(projectRoot, 'review.txt'), 'utf8'),
    'human edit',
  );
  const cancelled = new AbortController();
  cancelled.abort();
  await assert.rejects(
    workspaceFingerprintAsync(projectRoot, cancelled.signal),
    { name: 'AbortError' },
  );
  const paths = [
    'studio/workspace/changesets/index.ts',
    'studio/workspace/changesets/preview-task.ts',
    'studio/workspace/workspace-fingerprint.ts',
    'studio/workspace/studio-command-registry.ts',
    'studio/model/model-import-preview-executor.ts',
    'studio/workspace/changesets/preview-worker.ts',
    'studio/workspace/changesets/preview-protocol.ts',
    'studio/workspace/changesets/preview-executor.ts',
    'studio/runtime-host/adapters/preview-process.ts',
    'studio/workspace/compute-service.ts',
    'studio/server/engine-mcp-server.ts',
    'scripts/check-r9-changeset-preview.mjs',
  ];
  writeFileSync(
    join(output, 'result.json'),
    JSON.stringify(
      {
        passed: true,
        acceptanceId: 'P56-03',
        scope:
          'ordinary proposal on frozen 128 x 65536-byte fixture through shared service; remaining synchronous callers and four-chain load gate pending',
        checks: [
          'same fingerprint protocol',
          'same proposal hash and diff',
          'no approval/application',
          'domain error projection',
          'cancel during preparation',
          'scratch cleanup before release',
          'stale proposal not persisted',
          'aborted fingerprint read',
        ],
        sources: Object.fromEntries(
          paths.map((path) => [
            path,
            createHash('sha256').update(readFileSync(path)).digest('hex'),
          ]),
        ),
      },
      null,
      2,
    ),
  );
  console.log(JSON.stringify({ passed: true, output }, null, 2));
} finally {
  registry.dispose();
}
