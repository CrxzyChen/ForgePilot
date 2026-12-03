import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { pathToFileURL } from 'node:url';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { ModelBuildJobs } from '../studio/model/model-build-jobs.ts';
import { modelSourceHash } from '../studio/model/model-build.ts';
import { modelBuildWorkerCount } from '../studio/model/model-build-executor.ts';
import { ModelDocumentError } from '../studio/contracts/model-error.ts';
import { stopGoalModelJobs } from '../studio/model/stop-goal-model-jobs.ts';

const root = mkdtempSync(join(tmpdir(), 'forgepilot-model-jobs-'));
mkdirSync(join(root, 'models'));
const path = 'models/shape.model.json';
const recipe = {
  schemaVersion: '1.0.0',
  generatorVersion: 'forgepilot-static-1',
  modelId: 'model:jobs',
  name: 'Jobs',
  units: 'meters',
  coordinateSystem: 'right-handed-y-up',
  parameters: [],
  materials: [
    { id: 'material:default', name: 'Default', baseColor: [1, 1, 1, 1] },
  ],
  parts: [
    {
      id: 'part:shape',
      name: 'Shape',
      parentId: null,
      materialId: 'material:default',
      geometry: { kind: 'box', size: [1, 1, 1] },
      transform: {
        translation: [0, 0, 0],
        rotation: [0, 0, 0, 1],
        scale: [1, 1, 1],
      },
    },
  ],
};
const source = JSON.stringify(recipe);
writeFileSync(join(root, path), source);
const jobs = new ModelBuildJobs(root);
const input = {
  path,
  expectedSourceHash: modelSourceHash(source),
  idempotencyKey: 'first',
};
const first = jobs.start(input);
const completion = {
  completionRunId: `completion-run:${'b'.repeat(24)}`,
  planStepId: `plan-step:${'c'.repeat(24)}`,
};
const ownedInput = { ...input, idempotencyKey: 'goal-owned' };
const owned = jobs.start(ownedInput, completion);
completion.planStepId = `plan-step:${'d'.repeat(24)}`;
assert.equal(
  jobs.get(owned.id).completion?.planStepId,
  `plan-step:${'c'.repeat(24)}`,
);
assert.equal(
  jobs.start(ownedInput, completion).completion?.planStepId,
  `plan-step:${'c'.repeat(24)}`,
  'Idempotent retry preserves original step after current step changes',
);
assert.throws(
  () =>
    jobs.start(ownedInput, {
      ...completion,
      completionRunId: `completion-run:${'e'.repeat(24)}`,
    }),
  (error: unknown) =>
    error instanceof ModelDocumentError &&
    error.diagnostic.code === 'MODEL_JOB_GOAL_CONFLICT',
);
assert.throws(
  () => jobs.start(ownedInput),
  (error: unknown) =>
    error instanceof ModelDocumentError &&
    error.diagnostic.code === 'MODEL_JOB_GOAL_CONFLICT',
);
assert.equal(
  new ModelBuildJobs(root).get(owned.id).completion?.planStepId,
  `plan-step:${'c'.repeat(24)}`,
);
assert.equal(jobs.start(input).id, first.id);
const secondView = new ModelBuildJobs(root);
assert.equal(secondView.get(first.id).status, 'running');
const finished = await secondView.wait(first.id);
await jobs.wait(owned.id);
assert.equal(finished.status, 'succeeded');
assert.equal(finished.attempt, 1);
assert.equal(finished.cacheHit, false);
assert.equal(jobs.artifact(first.id).triangleCount, 12);
assert.equal(jobs.start(input).attempt, 1);
const cached = jobs.start({ ...input, idempotencyKey: 'cache' });
assert.equal((await jobs.wait(cached.id)).cacheHit, true);
const cachePath = join(
  root,
  '.aigame/model-jobs/cache',
  `${cached.cacheKey}.json`,
);
writeFileSync(cachePath, '{broken-cache');
const repair = jobs.start({ ...input, idempotencyKey: 'repair' });
const repaired = await jobs.wait(repair.id);
assert.equal(repaired.status, 'succeeded');
assert.equal(repaired.cacheHit, false);
assert.equal(jobs.artifact(repair.id).artifactHash, finished.artifactHash);
const stale = jobs.start({ ...input, idempotencyKey: 'stale' });
const edited = JSON.stringify({ ...recipe, name: 'New source' });
writeFileSync(join(root, path), edited);
const staleResult = await jobs.wait(stale.id);
assert.equal(staleResult.status, 'failed');
assert.equal(staleResult.diagnostic?.code, 'MODEL_SOURCE_CHANGED');
assert.throws(
  () => jobs.artifact(first.id),
  (error: unknown) =>
    error instanceof ModelDocumentError &&
    error.diagnostic.code === 'MODEL_ARTIFACT_STALE',
);
assert.throws(
  () => jobs.resume(stale.id),
  (error: unknown) =>
    error instanceof ModelDocumentError &&
    error.diagnostic.code === 'MODEL_SOURCE_CONFLICT',
);
assert.throws(
  () => jobs.start({ ...input, expectedSourceHash: modelSourceHash(edited) }),
  (error: unknown) =>
    error instanceof ModelDocumentError &&
    error.diagnostic.code === 'MODEL_JOB_KEY_CONFLICT',
);
writeFileSync(join(root, path), source);
jobs.resume(stale.id);
assert.equal((await jobs.wait(stale.id)).status, 'succeeded');
assert.equal(
  jobs.artifact(first.id).artifactHash,
  finished.artifactHash,
  'prior good artifact survived failed replacement',
);
const cancel = jobs.start({ ...input, idempotencyKey: 'cancel' });
assert.equal(jobs.cancel(cancel.id).status, 'cancelled');
assert.equal((await jobs.wait(cancel.id)).status, 'cancelled');
assert.equal(jobs.get(cancel.id).ownerPid, null);
jobs.resume(cancel.id);
assert.equal((await jobs.wait(cancel.id)).status, 'succeeded');
// An orphan in this process is terminal only after its registered handle is absent.
const jobPath = join(root, '.aigame/model-jobs', `${cancel.id.slice(10)}.json`);
const orphan = JSON.parse(readFileSync(jobPath, 'utf8'));
writeFileSync(
  jobPath,
  JSON.stringify({ ...orphan, status: 'running', ownerPid: process.pid }),
);
assert.equal(new ModelBuildJobs(root).get(cancel.id).status, 'interrupted');
jobs.resume(cancel.id);
assert.equal((await jobs.wait(cancel.id)).status, 'succeeded');
assert.equal(modelBuildWorkerCount(), 0);
const childScript = `import { ModelBuildJobs } from ${JSON.stringify(pathToFileURL(resolve('studio/model/model-build-jobs.ts')).href)}; const input = JSON.parse(process.argv[1]); const service = new ModelBuildJobs(input.root); service.start(input.request); process.exit(0);`;
const crashInput = { ...input, idempotencyKey: 'owner-exit' };
const child = spawnSync(
  process.execPath,
  [
    '--input-type=module',
    '-e',
    childScript,
    JSON.stringify({ root, request: crashInput }),
  ],
  { encoding: 'utf8', windowsHide: true, timeout: 10000 },
);
assert.equal(child.status, 0, child.stderr);
const crashId = `model-job:${modelSourceHash(crashInput.idempotencyKey)}`;
assert.equal(jobs.get(crashId).status, 'interrupted');
jobs.resume(crashId);
assert.equal((await jobs.wait(crashId)).status, 'succeeded');
assert.equal(jobs.get(crashId).attempt, 2);
const savedRecord = readFileSync(jobPath, 'utf8');
writeFileSync(
  jobPath,
  JSON.stringify({ ...JSON.parse(savedRecord), cacheKey: '0'.repeat(64) }),
);
assert.equal(jobs.get(cancel.id).adapterCompatible, false);
for (const action of [
  () => jobs.resume(cancel.id),
  () => jobs.artifact(cancel.id),
])
  assert.throws(
    action,
    (error: unknown) =>
      error instanceof ModelDocumentError &&
      error.diagnostic.code === 'MODEL_JOB_ADAPTER_CHANGED',
  );
writeFileSync(jobPath, savedRecord);
const lockUrl = pathToFileURL(
  resolve('studio/workspace/workspace-write-lock.ts'),
).href;
for (const changeSource of [false, true]) {
  const saving = jobs.start({
    ...input,
    idempotencyKey: `persistence-contention-${changeSource}`,
  });
  const ready = join(root, `writer-ready-${changeSource}`);
  const script = `import {withWorkspaceWriteLock} from ${JSON.stringify(lockUrl)}; import {writeFileSync} from 'node:fs'; withWorkspaceWriteLock(${JSON.stringify(root)},()=>{writeFileSync(${JSON.stringify(ready)},'ready'); Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,600); ${changeSource ? `writeFileSync(${JSON.stringify(join(root, path))},${JSON.stringify(edited)});` : ''}});`;
  const owner = spawn(process.execPath, ['--input-type=module', '-e', script], {
    windowsHide: true,
  });
  const exited = once(owner, 'exit');
  const readyDeadline = Date.now() + 5000;
  // Do not yield this thread until the other process owns the mutex: the
  // cached completion callback must encounter real cross-process contention.
  while (!existsSync(ready) && Date.now() < readyDeadline)
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 5);
  assert(existsSync(ready), 'Competing writer did not acquire the mutex');
  let timerTicks = 0;
  const timer = setInterval(() => timerTicks++, 10);
  let saved;
  try {
    saved = await jobs.wait(saving.id);
  } finally {
    clearInterval(timer);
  }
  assert.equal((await exited)[0], 0);
  assert(
    timerTicks > 5,
    'Persistence retries must leave the event loop responsive',
  );
  assert.equal(saved.status, changeSource ? 'failed' : 'succeeded');
  assert.equal(saved.attempt, 1, 'Saving must not restart geometry generation');
  if (changeSource)
    assert.equal(saved.diagnostic?.code, 'MODEL_SOURCE_CHANGED');
  else assert.equal(saved.cacheHit, true);
  writeFileSync(join(root, path), source);
  assert.equal(jobs.artifact(first.id).artifactHash, finished.artifactHash);
}
// Cache hits still retain local publication state; the lifecycle bound is 2 + 16.
const occupied = Array.from({ length: 18 }, (_, index) => index + 1).map(
  (index) => jobs.start({ ...input, idempotencyKey: `capacity-${index}` }),
);
assert.throws(
  () => jobs.start({ ...input, idempotencyKey: 'capacity-overflow' }),
  (error: unknown) =>
    error instanceof ModelDocumentError &&
    error.diagnostic.code === 'MODEL_JOB_BUSY',
);
await Promise.all(occupied.map((job) => jobs.wait(job.id)));
assert.equal(modelBuildWorkerCount(), 0);
// A different process owns the task. Hold its event loop so cancellation and
// premature resume are tested before the owner can acknowledge worker exit.
const remoteReady = join(root, 'remote-ready.json');
const remoteRelease = join(root, 'remote-release');
const remoteScript = `
import { ModelBuildJobs } from ${JSON.stringify(pathToFileURL(resolve('studio/model/model-build-jobs.ts')).href)};
import { existsSync, writeFileSync } from 'node:fs';
const input = JSON.parse(process.argv[1]);
const jobs = new ModelBuildJobs(input.root);
const first = jobs.start({...input.request, idempotencyKey:'remote-cancel'});
const other = jobs.start({...input.request, idempotencyKey:'remote-unrelated'});
writeFileSync(input.ready, JSON.stringify({first:first.id, other:other.id}));
const deadline = Date.now()+10000;
while(!existsSync(input.release) && Date.now()<deadline)
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,10);
await jobs.wait(first.id); await jobs.wait(other.id);
`;
const remote = spawn(
  process.execPath,
  [
    '--input-type=module',
    '-e',
    remoteScript,
    JSON.stringify({
      root,
      request: input,
      ready: remoteReady,
      release: remoteRelease,
    }),
  ],
  { windowsHide: true, stdio: 'pipe' },
);
let remoteError = '';
remote.stderr.on('data', (data) => {
  remoteError += String(data);
});
const remoteExit = once(remote, 'exit');
try {
  const deadline = Date.now() + 10000;
  while (!existsSync(remoteReady) && Date.now() < deadline)
    await new Promise((resolve) => setTimeout(resolve, 10));
  assert(existsSync(remoteReady), remoteError || 'Remote owner did not start');
  const ids = JSON.parse(readFileSync(remoteReady, 'utf8'));
  const cancelled = jobs.cancel(ids.first);
  assert.equal(cancelled.status, 'cancelled');
  assert.equal(cancelled.ownerPid, remote.pid);
  assert.throws(
    () => jobs.resume(ids.first),
    (error: unknown) =>
      error instanceof ModelDocumentError &&
      error.diagnostic.code === 'MODEL_JOB_STILL_STOPPING',
  );
  assert.equal(jobs.get(ids.other).status, 'running');
  writeFileSync(remoteRelease, 'release');
  assert.equal((await remoteExit)[0], 0, remoteError);
  assert.equal(jobs.get(ids.first).status, 'cancelled');
  assert.equal(jobs.get(ids.first).ownerPid, null);
  assert.equal(jobs.get(ids.other).status, 'succeeded');
  jobs.resume(ids.first);
  assert.equal((await jobs.wait(ids.first)).status, 'succeeded');
  assert.equal(jobs.get(ids.first).attempt, 2);
} finally {
  writeFileSync(remoteRelease, 'release');
  await remoteExit;
}
const stopTarget = jobs.start(
  { ...input, idempotencyKey: 'stop-goal-target' },
  completion,
);
const stopOther = jobs.start(
  { ...input, idempotencyKey: 'stop-goal-other' },
  { ...completion, completionRunId: `completion-run:${'e'.repeat(24)}` },
);
const stoppedJobs = await stopGoalModelJobs(root, completion.completionRunId);
assert.equal(jobs.get(stopTarget.id).status, 'cancelled');
assert.equal(jobs.get(stopTarget.id).ownerPid, null);
assert(
  stoppedJobs.every(
    (job) => job.completion?.completionRunId === completion.completionRunId,
  ),
);
assert.equal((await jobs.wait(stopOther.id)).status, 'succeeded');
console.log(
  JSON.stringify({
    gate: 'P35 durable model jobs',
    stableIdempotency: true,
    instanceReopen: true,
    cacheHit: true,
    corruptCacheRebuilt: true,
    changedSourceRejected: true,
    previousArtifactPreserved: true,
    cancelResume: true,
    orphanHandleReconciled: true,
    activeWorkers: 0,
    exitedOwnerRecoveryValidated: true,
    persistenceContentionRetriedWithoutRebuild: true,
    sourceRecheckedAfterContention: true,
    waitingTaskCapacityBounded: true,
    incompatibleAdapterCannotResume: true,
    remoteOwnerCancellation: true,
    remoteResumeWaitsForWorkerExit: true,
    unrelatedRemoteJobPreserved: true,
    result: 'passed',
  }),
);
