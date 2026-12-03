import assert from 'node:assert/strict';
import { copyFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { CompletionRunService } from '../studio/workspace/completion-run-service.ts';
import { captureMcpCompletionLink } from '../studio/workspace/mcp-completion-context.ts';
import { createMcpThreadBinding, bindMcpThread } from '../studio/workspace/mcp-thread-binding.ts';

const root = mkdtempSync(join(tmpdir(), 'p38-completion-isolation-'));
copyFileSync(
  resolve('fixtures/authoring/collect-room-3d/project.aigame.json'),
  join(root, 'project.aigame.json'),
);
let runs = new CompletionRunService({ projectRoot: root });
const create = (threadId: string, createdAt = 1_788_540_000) =>
  runs.syncGoal({
    threadId,
    objective: 'Build the model belonging to this goal only.',
    status: 'active',
    createdAt,
    updatedAt: 1_788_540_001,
    authority: {
      providerApprovalMode: 'per-call',
      candidateSelectionMode: 'human-required',
      changeSetApprovalMode: 'human-required',
      budgetCurrency: 'CNY',
      budgetLimit: 0,
    },
    plan: [{ step: 'Build current model', status: 'inProgress' }],
  });
const first = create('thread-isolation-first');
const second = create('thread-isolation-second');
for (const kind of ['builds', 'tests', 'runtimeSessions'] as const) {
  const own = `${kind.toLowerCase()}:first`;
  const foreign = `${kind.toLowerCase()}:second`;
  runs.link(first.runId, kind, own);
  runs.link(second.runId, kind, foreign);
  const result = runs.reconcile(first.runId, {
    [kind]: [{ id: foreign, status: 'failed' }],
  });
  assert.equal(
    result.status,
    'running',
    `${kind}: foreign work must not block this goal`,
  );
  assert.equal(result.planSteps[0]?.waitReason, undefined);
  assert.equal(
    result.planSteps[0]?.evidenceIds?.includes(foreign) ?? false,
    false,
  );
  assert.equal(result.links[kind].includes(foreign), false);
  const waiting = runs.reconcile(first.runId, {
    [kind]: [
      { id: foreign, status: 'failed' },
      { id: own, status: 'failed' },
    ],
  });
  assert.equal(waiting.status, 'waiting');
  assert.equal(waiting.planSteps[0]?.evidenceIds?.at(-1), own);
  runs = new CompletionRunService({ projectRoot: root });
  const recovered = runs.reconcile(first.runId, {
    [kind]: [
      { id: own, status: 'succeeded' },
      { id: foreign, status: 'failed' },
    ],
  });
  assert.equal(recovered.status, 'running');
  assert.equal(recovered.planSteps[0]?.waitReason, undefined);
}
// A delayed result must keep its original Goal and Plan even after replacement.
const binding = createMcpThreadBinding(root);
bindMcpThread(root, binding, 'thread-delayed-package');
const unowned = captureMcpCompletionLink(root, runs, binding);
const original = create('thread-delayed-package');
const linkOriginal = captureMcpCompletionLink(root, runs, binding);
let release!: () => void;
const barrier = new Promise<void>((resolve) => {
  release = resolve;
});
const pending = (async () => {
  await barrier;
  linkOriginal('packages', 'package:delayed');
})();
runs.stop(original.runId);
const replacement = create('thread-delayed-package', 1_788_540_010);
assert.notEqual(original.runId, replacement.runId);
release();
await pending;
unowned('packages', 'package:unowned');
const recorded = runs.list().find((run) => run.runId === original.runId)!;
assert.equal(recorded.status, 'stopped');
assert(recorded.links.packages.includes('package:delayed'));
assert.equal(
  recorded.externalStepIds?.['packages/package:delayed'],
  original.activePlanStepId,
);
assert.deepEqual(
  runs.list().find((run) => run.runId === replacement.runId)!.links.packages,
  [],
);
assert(
  runs.list().every((run) => !run.links.packages.includes('package:unowned')),
);
runs.beginStopping(replacement.runId);
assert.throws(() => captureMcpCompletionLink(root, runs, binding), /正在停止/);
const shared = runs.syncGoal({
  threadId: 'thread-shared-runtime',
  objective: 'Observe one runtime in two steps',
  status: 'active',
  createdAt: 1_788_540_020,
  updatedAt: 1_788_540_021,
  authority: {
    providerApprovalMode: 'per-call',
    candidateSelectionMode: 'human-required',
    changeSetApprovalMode: 'human-required',
    budgetCurrency: 'CNY',
    budgetLimit: 0,
  },
  plan: [
    { step: 'Create runtime', status: 'completed' },
    { step: 'Inspect runtime', status: 'inProgress' },
  ],
});
const owner = shared.planSteps[0].id,
  observer = shared.planSteps[1].id;
runs.link(shared.runId, 'runtimeSessions', 'session:shared', owner);
const referenced = runs.link(
  shared.runId,
  'runtimeSessions',
  'session:shared',
  observer,
);
assert.equal(
  referenced.externalStepIds?.['runtimeSessions/session:shared'],
  owner,
);
assert(referenced.planSteps[1].evidenceIds?.includes('session:shared'));
assert.equal(
  runs.link(shared.runId, 'runtimeSessions', 'session:shared', observer)
    .checkpoint.sequence,
  referenced.checkpoint.sequence,
);
runs.link(shared.runId, 'observations', 'observation:second-step', observer);
runs.link(shared.runId, 'builds', 'build:owned', owner);
assert.throws(
  () => runs.link(shared.runId, 'builds', 'build:owned', observer),
  { code: 'COMPLETION_STEP_CONFLICT' },
);
assert.throws(
  () =>
    runs.link(
      shared.runId,
      'runtimeSessions',
      'session:shared',
      'plan-step:missing',
    ),
  { code: 'COMPLETION_STEP_NOT_FOUND' },
);
const persisted = new CompletionRunService({ projectRoot: root }).read(
  shared.runId,
);
assert.equal(
  persisted.externalStepIds?.['observations/observation:second-step'],
  observer,
);
assert(persisted.planSteps[1].evidenceIds?.includes('session:shared'));
console.log(
  JSON.stringify({
    gate: 'P38 completion external work isolation',
    delayedResultKeepsOriginalGoalAndPlan: true,
    root,
    result: 'passed',
  }),
);
