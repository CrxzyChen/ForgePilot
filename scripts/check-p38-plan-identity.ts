import assert from 'node:assert/strict';
import { copyFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { CompletionRunService } from '../studio/workspace/completion-run-service.ts';
import { matchCompletionPlanSteps } from '../studio/workspace/completion-plan-identity.ts';

const root = mkdtempSync(join(tmpdir(), 'p38-plan-identity-'));
copyFileSync(
  resolve('fixtures/authoring/collect-room-3d/project.aigame.json'),
  join(root, 'project.aigame.json'),
);
let runs = new CompletionRunService({ projectRoot: root });
const input = {
  threadId: 'thread-plan-identity',
  objective: 'Build and observe models.',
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
const sync = (titles: string[]) =>
  runs.syncGoal({
    ...input,
    plan: titles.map((step, index) => ({
      step,
      status: index === 0 ? 'inProgress' : 'pending',
    })),
  });
const original = sync(['Granary', 'Wall']);
const jobId = `model-job:${'a'.repeat(64)}`;
runs.link(original.runId, 'builds', jobId, original.activePlanStepId);
runs.reconcile(original.runId, { builds: [{ id: jobId, status: 'running' }] });
const reordered = sync(['Wall', 'Granary']);
assert.equal(reordered.planSteps[1]!.id, original.planSteps[0]!.id);
assert.deepEqual(reordered.planSteps[1]!.evidenceIds, [jobId]);
assert.equal(reordered.planSteps[0]!.evidenceIds, undefined);
const afterLateProgress = runs.reconcile(original.runId, {
  builds: [{ id: jobId, status: 'running' }],
});
assert.equal(
  afterLateProgress.planSteps[0]!.evidenceIds,
  undefined,
  'Late progress must not attach to the new current step',
);
assert.deepEqual(afterLateProgress.planSteps[1]!.evidenceIds, [jobId]);
assert.throws(
  () => runs.link(original.runId, 'builds', jobId, reordered.activePlanStepId),
  /重新归属/,
);
const noStep = 'build:without-step';
runs.link(original.runId, 'builds', noStep, null);
const withoutStep = runs.reconcile(original.runId, {
  builds: [{ id: noStep, status: 'running' }],
});
assert.equal(
  withoutStep.planSteps[0]!.evidenceIds,
  undefined,
  'Explicitly unowned work must not attach to the current step',
);
assert.deepEqual(reordered.planSteps[1]!.dependsOn, [
  reordered.planSteps[0]!.id,
]);
runs = new CompletionRunService({ projectRoot: root });
const inserted = sync(['Observe', 'Wall', 'Granary']);
assert.equal(inserted.planSteps[2]!.id, original.planSteps[0]!.id);
assert.equal(inserted.planSteps[0]!.evidenceIds, undefined);
const renamed = sync(['Observe', 'Wall', 'Storage']);
assert.notEqual(renamed.planSteps[2]!.id, original.planSteps[0]!.id);
assert.equal(renamed.planSteps[2]!.evidenceIds, undefined);
const restored = sync(['Observe', 'Wall', 'Granary']);
assert.notEqual(restored.planSteps[2]!.id, original.planSteps[0]!.id);
assert.equal(restored.planSteps[2]!.evidenceIds, undefined);
const duplicates = [
  { title: 'Inspect', id: 'first' },
  { title: 'Inspect', id: 'second' },
];
assert.deepEqual(
  matchCompletionPlanSteps(duplicates, ['Inspect', 'Inspect']),
  duplicates,
);
assert.deepEqual(
  matchCompletionPlanSteps(duplicates, ['Observe', 'Inspect', 'Inspect']),
  [undefined, undefined, undefined],
);
assert.deepEqual(
  matchCompletionPlanSteps([{ title: 'Inspect' }], ['Inspect', 'Inspect']),
  [undefined, undefined],
);
assert.equal(
  runs.read(original.runId).links.builds.includes(jobId),
  true,
  'Run history remains linked even when a step is removed',
);
const restoredJob = `model-job:${'f'.repeat(64)}`;
const foreignJob = `model-job:${'e'.repeat(64)}`;
for (const status of ['running', 'cancelled', 'interrupted']) {
  const recovered = runs.reconcile(original.runId, {
    modelJobs: [
      {
        id: restoredJob,
        status,
        completion: {
          completionRunId: original.runId,
          planStepId: original.planSteps[0]!.id,
        },
      },
      {
        id: foreignJob,
        status: 'running',
        completion: {
          completionRunId: `completion-run:${'e'.repeat(24)}`,
          planStepId: null,
        },
      },
    ],
  });
  assert(recovered.links.builds.includes(restoredJob));
  assert(!recovered.links.builds.includes(foreignJob));
  assert.equal(
    recovered.status,
    'waiting',
    'Cancelled/interrupted models must not imply successful completion',
  );
  assert.equal(
    recovered.planSteps[0]!.evidenceIds?.includes(restoredJob) ?? false,
    false,
    'Removed original step does not transfer evidence',
  );
}
const done = runs.reconcile(original.runId, {
  modelJobs: [
    {
      id: restoredJob,
      status: 'succeeded',
      completion: {
        completionRunId: original.runId,
        planStepId: original.planSteps[0]!.id,
      },
    },
  ],
});
assert.equal(done.status, 'running');
assert.equal(
  done.externalStepIds?.[`builds/${restoredJob}`],
  original.planSteps[0]!.id,
);
runs.beginStopping(original.runId);
assert.throws(() => runs.context(), /正在停止/);
assert.equal(runs.reconcile(original.runId, {}).status, 'stopping');
assert.equal(sync(['Observe', 'Wall', 'Granary']).status, 'stopping');
assert.equal(runs.stop(original.runId).status, 'stopped');
console.log(
  JSON.stringify({
    gate: 'P38 semantic plan identity',
    root,
    reordered: true,
    inserted: true,
    renamedWithoutEvidenceTransfer: true,
    noDeletedIdentityResurrection: true,
    ambiguousTitlesNotGuessed: true,
    result: 'passed',
  }),
);
