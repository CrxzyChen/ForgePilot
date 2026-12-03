import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { ProjectManager } from '../studio/project/project-manager.ts';
import { CompletionRunService, type CompletionRun } from '../studio/workspace/completion-run-service.ts';
import { ModelBuildJobs } from '../studio/model/model-build-jobs.ts';
import { modelSourceHash } from '../studio/model/model-build.ts';
import { StudioCommandRegistry } from '../studio/workspace/studio-command-registry.ts';
import { createMcpThreadBinding, bindMcpThread } from '../studio/workspace/mcp-thread-binding.ts';
import { callImportMcp } from './fixtures/check-import-mcp-preview.ts';

const scratch = mkdtempSync(join(tmpdir(), 'p38-model-goal-mcp-'));
mkdirSync(join(scratch, 'projects'));
const manager = new ProjectManager({
  templateRoot: resolve('templates'),
  storageDirectory: join(scratch, 'settings'),
  engineVersion: '0.4.0-preview.1',
});
const { root } = manager.createProject({
  parentDirectory: join(scratch, 'projects'),
  directoryName: 'game',
  name: 'Model Goal MCP verification',
  preset: 'empty-3d',
  initializeGit: false,
});
const options = { bundled: process.argv.includes('--bundled') };
const call = <T>(name: string, input: Record<string, unknown>) =>
  callImportMcp<T>(root, name, input, options);
const path = 'models/goal.model.json';
mkdirSync(join(root, 'models'), { recursive: true });
const source = JSON.stringify({
  schemaVersion: '1.0.0',
  generatorVersion: 'forgepilot-static-1',
  modelId: 'model:goal',
  name: 'Goal fixture',
  units: 'meters',
  coordinateSystem: 'right-handed-y-up',
  parameters: [],
  materials: [
    { id: 'material:default', name: 'Default', baseColor: [1, 1, 1, 1] },
  ],
  parts: [
    {
      id: 'part:body',
      name: 'Body',
      parentId: null,
      materialId: 'material:default',
      geometry: { kind: 'box', size: [1, 2, 3] },
      transform: {
        translation: [0, 0, 0],
        rotation: [0, 0, 0, 1],
        scale: [1, 1, 1],
      },
    },
  ],
});
writeFileSync(join(root, path), source);
const runs = new CompletionRunService({ projectRoot: root });
const input = {
  threadId: 'thread-model-goal',
  objective: 'Build then inspect model.',
  status: 'active',
  createdAt: 1788540000,
  updatedAt: 1788540001,
  authority: {
    providerApprovalMode: 'per-call' as const,
    candidateSelectionMode: 'human-required' as const,
    changeSetApprovalMode: 'human-required' as const,
    budgetCurrency: 'CNY',
    budgetLimit: 0,
  },
};
const run = runs.syncGoal({
  ...input,
  plan: [
    { step: 'Build', status: 'inProgress' },
    { step: 'Inspect', status: 'pending' },
  ],
});
const request = {
  path,
  expectedSourceHash: modelSourceHash(source),
  idempotencyKey: 'mcp-owned-build',
};
type Summary = ReturnType<ModelBuildJobs['get']>;
const started = call<Summary>('model.build.start', request);
assert.deepEqual(started.completion, {
  completionRunId: run.runId,
  planStepId: run.activePlanStepId,
});
runs.syncGoal({
  ...input,
  updatedAt: input.updatedAt + 1,
  plan: [
    { step: 'Build', status: 'completed' },
    { step: 'Inspect', status: 'inProgress' },
  ],
});
const retry = call<Summary>('model.build.start', request);
assert.equal(retry.id, started.id);
assert.deepEqual(retry.completion, started.completion);
const current = call<CompletionRun>('completion.run_current', {});
assert(current.links.builds.includes(started.id));
assert.equal(
  current.externalStepIds?.[`builds/${started.id}`],
  run.activePlanStepId,
);
assert.equal(
  current.planSteps[1]!.evidenceIds?.includes(started.id) ?? false,
  false,
);
assert.throws(
  () =>
    call('model.build.start', {
      ...request,
      completion: { completionRunId: run.runId, planStepId: null },
    }),
  /MODEL_JOB_ARGUMENT/,
);
const jobs = new ModelBuildJobs(root);
const cancelled = jobs.start(
  { ...request, idempotencyKey: 'cancelled-owned' },
  started.completion,
);
jobs.cancel(cancelled.id);
await jobs.wait(cancelled.id);
runs.stop(run.runId);
const other = runs.syncGoal({
  ...input,
  threadId: 'thread-other-goal',
  plan: [{ step: 'Other model', status: 'inProgress' }],
});
assert.throws(
  () => call('model.build.start', request),
  /MODEL_JOB_GOAL_CONFLICT/,
);
assert.throws(
  () => call('model.build.resume', { id: cancelled.id }),
  /MODEL_JOB_GOAL_CONFLICT/,
);
assert.equal(jobs.get(cancelled.id).status, 'cancelled');
assert.equal(jobs.get(cancelled.id).attempt, 1);
const otherCurrent = call<CompletionRun>('completion.run_current', {});
assert.equal(otherCurrent.runId, other.runId);
assert(!otherCurrent.links.builds.includes(started.id));
let contextReads = 0;
const guarded = new StudioCommandRegistry({
  projectRoot: root,
  kernelCliPath: resolve('target/debug/kernelctl.exe'),
  getModelCompletionContext: () => {
    contextReads++;
    if (contextReads === 1) {
      const captured = runs.context();
      runs.beginStopping(other.runId);
      return captured;
    }
    return runs.context();
  },
});
const beforeJobs = new ModelBuildJobs(root).list().map((job) => job.id);
assert.throws(
  () =>
    guarded.execute('model.build.start', {
      ...request,
      idempotencyKey: 'stale-before-write',
    }),
  /正在停止/,
);
assert.equal(contextReads, 2);
assert.throws(
  () => guarded.execute('model.build.resume', { id: cancelled.id }),
  /正在停止/,
);
assert.equal(jobs.get(cancelled.id).attempt, 1);
assert.deepEqual(
  new ModelBuildJobs(root).list().map((job) => job.id),
  beforeJobs,
  'Stale submission must not create a task',
);
guarded.dispose();
runs.stop(other.runId);
const concurrent = ['alpha', 'beta'].map((name) => {
  const threadId = `thread-${name}`;
  const value = runs.syncGoal({
    ...input,
    threadId,
    plan: [{ step: `Build ${name}`, status: 'inProgress' }],
  });
  const binding = createMcpThreadBinding(root);
  bindMcpThread(root, binding, threadId);
  return { value, binding };
});
assert.throws(
  () => call('completion.run_current', {}),
  /MCP_THREAD_BINDING_REQUIRED/,
);
for (const { value, binding } of concurrent) {
  const boundOptions = { ...options, threadBinding: binding };
  const bound = callImportMcp<Summary>(
    root,
    'model.build.start',
    { ...request, idempotencyKey: `bound-${binding}` },
    boundOptions,
  );
  assert.equal(bound.completion?.completionRunId, value.runId);
  assert.equal(bound.completion?.planStepId, value.activePlanStepId);
  const viewed = callImportMcp<CompletionRun>(
    root,
    'completion.run_current',
    {},
    boundOptions,
  );
  assert.equal(viewed.runId, value.runId);
  assert(viewed.links.builds.includes(bound.id));
}
manager.closeProject();
console.log(
  JSON.stringify({
    gate: 'P38 actual MCP model Goal ownership',
    root,
    bundled: options.bundled,
    capturedOriginalStep: true,
    retryPreservesOwnership: true,
    restoredLinks: true,
    injectedOwnershipRejected: true,
    crossGoalReuseRejected: true,
    concurrentBoundThreadsIsolated: true,
    ambiguousUnboundContextRejected: true,
    staleSubmissionAndResumeRejected: true,
    providerCalls: 0,
    result: 'passed',
  }),
);
