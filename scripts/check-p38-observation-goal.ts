import assert from 'node:assert/strict';
import { copyFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { CompletionRunService } from '../studio/workspace/completion-run-service.ts';
import { completionWaitLabels } from '../studio/electron/renderer/copilot-plan-presentation.ts';
import { ModelDocumentError } from '../studio/contracts/model-error.ts';
import { listModelObservations, runOwnedModelObservation, stopGoalModelObservations } from '../studio/model/model-observation-jobs.ts';

const root = mkdtempSync(join(tmpdir(), 'p38-observation-goal-'));
copyFileSync(
  resolve('fixtures/authoring/collect-room-3d/project.aigame.json'),
  join(root, 'project.aigame.json'),
);
const runs = new CompletionRunService({ projectRoot: root });
const create = (threadId: string) =>
  runs.syncGoal({
    threadId,
    objective: 'Observe this model',
    status: 'active',
    createdAt: 1_788_540_000,
    updatedAt: 1_788_540_001,
    authority: {
      providerApprovalMode: 'per-call',
      candidateSelectionMode: 'human-required',
      changeSetApprovalMode: 'human-required',
      budgetCurrency: 'CNY',
      budgetLimit: 0,
    },
    plan: [{ step: 'Observe', status: 'inProgress' }],
  });
const first = create('observation-first');
const second = create('observation-second');
let current = {
  completionRunId: first.runId,
  planStepId: first.activePlanStepId,
};
let release!: () => void;
let aborted!: () => void;
const cancelled = new Promise<void>((resolve) => {
  aborted = resolve;
});
const work = runOwnedModelObservation(
  root,
  () => current,
  async (signal) => {
    await new Promise<void>((resolve) => {
      release = resolve;
      signal.addEventListener('abort', aborted, { once: true });
    });
    signal.throwIfAborted();
  },
);
const rejected = assert.rejects(work);
const original = listModelObservations(root)[0]!;
current = {
  completionRunId: second.runId,
  planStepId: second.activePlanStepId,
};
assert.equal(
  await runOwnedModelObservation(
    root,
    () => current,
    async () => 'other-result',
  ),
  'other-result',
);
runs.beginStopping(first.runId);
let stopped = false;
const stop = stopGoalModelObservations(root, first.runId).then(() => {
  stopped = true;
});
await cancelled;
assert.equal(
  stopped,
  false,
  'must wait for actual worker close, not just abort request',
);
assert.notEqual(
  listModelObservations(root).find((job) => job.id === original.id)?.ownerPid,
  null,
);
release();
await rejected;
await stop;
const jobs = listModelObservations(root);
assert.equal(jobs.find((job) => job.id === original.id)?.status, 'cancelled');
assert.equal(
  jobs.find((job) => job.completion.completionRunId === second.runId)?.status,
  'succeeded',
);
assert.ok(runs.read(first.runId).links.observations.includes(original.id));
assert.equal(
  runs.read(first.runId).externalStepIds?.[`observations/${original.id}`],
  first.activePlanStepId,
);
assert.ok(!runs.read(second.runId).links.observations.includes(original.id));
const count = jobs.length;
await assert.rejects(
  runOwnedModelObservation(
    root,
    () => ({
      completionRunId: first.runId,
      planStepId: first.activePlanStepId,
    }),
    async () => assert.fail('stopping goal must not launch'),
  ),
  { code: 'COMPLETION_RUN_STOPPING' },
);
assert.equal(listModelObservations(root).length, count);
assert.equal(completionWaitLabels.observation, '等待模型观察');
const recovery = create('observation-recovery');
const recoveredJob = {
  id: 'model-observation:recovery-fixture',
  status: 'interrupted',
  completion: {
    completionRunId: recovery.runId,
    planStepId: recovery.activePlanStepId,
  },
};
const reopened = new CompletionRunService({ projectRoot: root });
const waiting = reopened.reconcile(recovery.runId, {
  observationJobs: [...jobs, recoveredJob],
});
assert.equal(waiting.status, 'waiting');
assert.deepEqual(waiting.links.observations, [recoveredJob.id]);
assert.equal(waiting.planSteps[0]?.waitReason, 'observation');
assert.equal(
  waiting.externalStepIds?.[`observations/${recoveredJob.id}`],
  recovery.activePlanStepId,
);
const resumed = reopened.reconcile(recovery.runId, {
  observationJobs: [{ ...recoveredJob, status: 'succeeded' }],
});
assert.equal(resumed.status, 'running');
assert.equal(resumed.planSteps[0]?.waitReason, undefined);
const retryGoal = create('observation-retry');
const retryContext = () => ({
  completionRunId: retryGoal.runId,
  planStepId: retryGoal.activePlanStepId,
});
const request = {
  path: 'models/retry.model.json',
  expectedSourceHash: 'a'.repeat(64),
  lighting: {
    direction: [0, -1, 0] as [number, number, number],
    color: [1, 1, 1] as [number, number, number],
    intensity: 1,
    shadow: {
      version: 1 as const,
      center: [0, 0, 0] as [number, number, number],
      radius: 2,
      resolution: 512 as const,
      bias: 0.002,
    },
  },
};
const diagnostic = new ModelDocumentError(
  'MODEL_TEST_GEOMETRY',
  'parts/part:body',
  'Geometry fixture failure.',
);
const diagnosticGoal = create('observation-diagnostic');
await assert.rejects(
  runOwnedModelObservation(
    root,
    () => ({
      completionRunId: diagnosticGoal.runId,
      planStepId: diagnosticGoal.activePlanStepId,
    }),
    async () => {
      throw diagnostic;
    },
    undefined,
    { request },
  ),
  (error: unknown) => {
    assert.deepEqual(
      (error as { details: { diagnostic: unknown } }).details.diagnostic,
      diagnostic.diagnostic,
    );
    return true;
  },
);
let retryId = '';
await assert.rejects(
  runOwnedModelObservation(
    root,
    retryContext,
    async (_signal, id) => {
      retryId = id!;
      throw new Error('fixture observation failed');
    },
    undefined,
    { request },
  ),
  (error: unknown) => {
    assert.equal(
      (error as { details: { observationId: string } }).details.observationId,
      retryId,
    );
    return true;
  },
);
assert.equal(
  runs.reconcile(retryGoal.runId, {
    observationJobs: listModelObservations(root),
  }).status,
  'waiting',
);
await assert.rejects(
  runOwnedModelObservation(
    root,
    retryContext,
    async () => assert.fail('wrong path must not launch'),
    undefined,
    {
      retryObservationId: retryId,
      request: { ...request, path: 'models/other.model.json' },
    },
  ),
);
await assert.rejects(
  runOwnedModelObservation(
    root,
    retryContext,
    async () => assert.fail('changed views must not launch'),
    undefined,
    { retryObservationId: retryId, request: { ...request, views: ['back'] } },
  ),
);
await assert.rejects(
  runOwnedModelObservation(
    root,
    retryContext,
    async () => assert.fail('changed focus must not launch'),
    undefined,
    {
      retryObservationId: retryId,
      request: { ...request, focus: { center: [0, 1, 0], radius: 0.1 } },
    },
  ),
);
await assert.rejects(
  runOwnedModelObservation(
    root,
    retryContext,
    async () => assert.fail('changed lighting must not launch'),
    undefined,
    {
      retryObservationId: retryId,
      request: {
        ...request,
        lighting: { direction: [0, -1, 0], color: [1, 1, 1], intensity: 1 },
      },
    },
  ),
);
await assert.rejects(
  runOwnedModelObservation(
    root,
    retryContext,
    async () => assert.fail('changed bias must not launch'),
    undefined,
    {
      retryObservationId: retryId,
      request: {
        ...request,
        lighting: {
          ...request.lighting,
          shadow: { ...request.lighting.shadow, bias: 0.003 },
        },
      },
    },
  ),
);
const jobCount = listModelObservations(root).length;
await assert.rejects(
  runOwnedModelObservation(
    root,
    retryContext,
    async () => assert.fail('changed diagnostic must not launch'),
    undefined,
    {
      retryObservationId: retryId,
      request: { ...request, diagnostic: 'uv-checker' },
    },
  ),
);
await assert.rejects(
  runOwnedModelObservation(
    root,
    retryContext,
    async () => assert.fail('invalid shadow must not launch'),
    undefined,
    {
      request: {
        ...request,
        lighting: {
          ...request.lighting,
          shadow: { ...request.lighting.shadow, radius: 0 },
        },
      },
    },
  ),
);
assert.equal(
  listModelObservations(root).length,
  jobCount,
  'Invalid shadow persisted an unreadable job',
);
const output = await runOwnedModelObservation(
  root,
  retryContext,
  async (_signal, id) => id,
  undefined,
  {
    retryObservationId: retryId,
    request: { ...request, expectedSourceHash: 'b'.repeat(64) },
  },
);
assert.equal(output, retryId);
const retried = listModelObservations(root).find((job) => job.id === retryId)!;
assert.deepEqual(
  retried.request?.lighting,
  request.lighting,
  'Shadow settings lost during job persistence/retry',
);
assert.equal(retried.attempt, 2);
assert.equal(retried.history?.[0]?.status, 'failed');
assert.equal(retried.history?.[0]?.sourceHash, request.expectedSourceHash);
assert.equal(
  runs.reconcile(retryGoal.runId, {
    observationJobs: listModelObservations(root),
  }).status,
  'running',
);
const previewGoal = create('preview-settings-retry');
const previewContext = () => ({
  completionRunId: previewGoal.runId,
  planStepId: previewGoal.activePlanStepId,
});
const previewRequest = {
  path: 'models/preview.model.json',
  expectedSourceHash: 'a'.repeat(64),
  previewSettingsHash: 'c'.repeat(64),
};
let previewId: string | undefined;
await assert.rejects(
  runOwnedModelObservation(
    root,
    previewContext,
    async (_signal, id) => {
      previewId = id;
      throw new Error('preview fixture failure');
    },
    undefined,
    { request: previewRequest },
  ),
);
assert(previewId);
assert.equal(
  listModelObservations(root).find((job) => job.id === previewId)?.request
    ?.previewSettingsHash,
  previewRequest.previewSettingsHash,
);
await assert.rejects(
  runOwnedModelObservation(
    root,
    previewContext,
    async () => assert.fail('Changed preview must not launch'),
    undefined,
    {
      retryObservationId: previewId,
      request: { ...previewRequest, previewSettingsHash: 'd'.repeat(64) },
    },
  ),
);
assert.equal(
  await runOwnedModelObservation(
    root,
    previewContext,
    async (_signal, id) => id,
    undefined,
    { retryObservationId: previewId, request: previewRequest },
  ),
  previewId,
);
console.log(
  JSON.stringify({
    gate: 'P38 observation Goal ownership and cancellation acknowledgement',
    root,
    providerCalls: 0,
    result: 'passed',
  }),
);
