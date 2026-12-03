import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createAdmissionState, submitAdmission, advanceAdmission, stopAdmission, releaseAdmission, closeAdmissionOwner, invalidateAdmissionGeneration } from '../studio/tasks/admission.ts';

const output = mkdtempSync(resolve('artifacts/r9-task-admission-'));
const checks = [];
const request = (overrides = {}) => ({
  ownerId: 'desktop',
  projectId: 'project-a',
  generation: 1,
  attempt: 1,
  requestId: 'request',
  chain: 'model',
  priority: 'batch',
  timeoutMs: 30000,
  ...overrides,
});
const state = createAdmissionState('budget');
const first = submitAdmission(state, request(), 0);
const second = submitAdmission(
  state,
  request({ ownerId: 'mcp', chain: 'animation' }),
  0,
);
assert.equal(first.events[0].type, 'start');
assert.equal(second.events[0].type, 'start');
for (let i = 0; i < 16; i++)
  assert.equal(
    submitAdmission(
      state,
      request({ ownerId: i % 2 ? 'mcp' : 'desktop', projectId: 'project-b' }),
      0,
    ).events.length,
    0,
  );
assert.throws(() => submitAdmission(state, request(), 0), {
  code: 'TASK_BUSY',
});
assert.equal(state.tasks.length, 18);
checks.push(
  'two active across hosts/chains/projects, sixteen waiting, structured busy',
);
assert.equal(stopAdmission(state, first.id, 'intruder').length, 0);
assert.equal(
  releaseAdmission(state, first.id, 'intruder', 1).acceptResult,
  false,
);
assert.equal(stopAdmission(state, first.id, 'desktop')[0].type, 'stop');
assert.equal(advanceAdmission(state, 1).length, 0);
assert.equal(state.tasks.filter((t) => t.status === 'running').length, 1);
const release = releaseAdmission(state, first.id, 'desktop', 2);
assert.equal(release.acceptResult, false);
assert.equal(release.events.filter((e) => e.type === 'start').length, 1);
assert.equal(releaseAdmission(state, first.id, 'desktop', 3).events.length, 0);
checks.push(
  'cancel retains slot until close, unauthorized and duplicate releases cannot consume capacity',
);

const fair = createAdmissionState('fair');
const blockers = [
  submitAdmission(fair, request(), 0),
  submitAdmission(fair, request(), 0),
];
const batch = submitAdmission(fair, request({ requestId: 'waiting-batch' }), 1);
const interactives = Array.from({ length: 6 }, (_, i) =>
  submitAdmission(
    fair,
    request({ priority: 'interactive', requestId: `preview-${i}` }),
    2 + i,
  ),
);
let active = blockers[0].id;
const started = [];
for (let i = 0; i < 7; i++) {
  const result = releaseAdmission(fair, active, 'desktop', 20 + i);
  assert.equal(result.acceptResult, true);
  const next = result.events.find((e) => e.type === 'start');
  started.push(next.task.id);
  active = next.task.id;
}
assert.deepEqual(started, [
  ...interactives.slice(0, 4).map((t) => t.id),
  batch.id,
  ...interactives.slice(4).map((t) => t.id),
]);
checks.push(
  'four interactive starts maximum ahead of waiting batch; FIFO within class',
);

const ordered = createAdmissionState('ordered');
const tick = (priority) =>
  request({ chain: 'runtime', orderedStream: 'session-1', priority });
const t1 = submitAdmission(ordered, tick('batch'), 0);
const t2 = submitAdmission(ordered, tick('batch'), 1);
const t3 = submitAdmission(ordered, tick('interactive'), 2);
assert.equal(t2.events.length, 0);
assert.equal(t3.events.length, 0);
assert.equal(
  releaseAdmission(ordered, t1.id, 'desktop', 3).events[0].task.id,
  t2.id,
);
assert.equal(
  releaseAdmission(ordered, t2.id, 'desktop', 4).events[0].task.id,
  t3.id,
);
checks.push(
  'session tick order survives priority differences and spare capacity',
);

const expired = createAdmissionState('expired');
submitAdmission(expired, request(), 0);
submitAdmission(expired, request(), 0);
const short = submitAdmission(expired, request({ timeoutMs: 50 }), 0);
const waiting = submitAdmission(expired, request(), 0);
assert(
  advanceAdmission(expired, 50).some(
    (e) =>
      e.type === 'removed' && e.task.id === short.id && e.reason === 'timeout',
  ),
);
assert(
  advanceAdmission(expired, 10000).some(
    (e) =>
      e.type === 'removed' &&
      e.task.id === waiting.id &&
      e.reason === 'queue-timeout',
  ),
);
assert.equal(
  advanceAdmission(expired, 30000).filter((e) => e.type === 'stop').length,
  2,
);
assert.equal(expired.tasks.length, 2);
checks.push(
  'end-to-end deadline includes waiting; queue deadline separate; timed-out workers retain capacity',
);

const closed = createAdmissionState('closed');
const old = submitAdmission(closed, request(), 0);
submitAdmission(closed, request(), 0);
submitAdmission(closed, request(), 0);
assert.equal(closeAdmissionOwner(closed, 'desktop').length, 3);
assert.equal(closed.tasks.length, 2);
assert.equal(
  releaseAdmission(closed, old.id, 'desktop', 1).acceptResult,
  false,
);
const newer = submitAdmission(
  closed,
  request({ generation: 2, attempt: 2 }),
  2,
);
assert.notEqual(old.id, newer.id);
assert.equal(
  releaseAdmission(closed, old.id, 'desktop', 3).acceptResult,
  false,
);
checks.push(
  'owner closure removes queued work, stops active work and fences old completion',
);
for (const patch of [
  { attempt: 0 },
  { generation: -1 },
  { timeoutMs: Infinity },
  { chain: 'runtime' },
  { orderedStream: 'invalid-for-model' },
  { priority: 'unknown' },
  { ownerId: '' },
])
  assert.throws(() => submitAdmission(closed, request(patch), 3), {
    code: 'TASK_INPUT',
  });
checks.push('invalid identity, timeout, priority and stream rejected');
const switched = createAdmissionState('switch');
const desktopTask = submitAdmission(switched, request(), 0);
const mcpTask = submitAdmission(switched, request({ ownerId: 'mcp' }), 0);
const newerTask = submitAdmission(switched, request({ generation: 2 }), 0);
const switchEvents = invalidateAdmissionGeneration(switched, {
  ownerId: 'desktop',
  projectId: 'project-a',
  generation: 1,
});
assert.deepEqual(
  switchEvents.map((event) => event.task.id),
  [desktopTask.id],
);
assert.equal(
  switched.tasks.find((task) => task.id === mcpTask.id).status,
  'running',
);
assert.equal(
  releaseAdmission(switched, desktopTask.id, 'desktop', 1).events[0].task.id,
  newerTask.id,
);
checks.push(
  'generation invalidation preserves other hosts and newer project work',
);
const neighbours = createAdmissionState('neighbours');
submitAdmission(neighbours, request(), 0);
submitAdmission(neighbours, request(), 0);
for (let i = 0; i < 16; i++)
  submitAdmission(neighbours, request({ timeoutMs: 100 }), 0);
assert.equal(
  advanceAdmission(neighbours, 100).filter((event) => event.type === 'removed')
    .length,
  16,
);
assert.equal(neighbours.tasks.length, 2);
checks.push('expiring adjacent queued tasks never skips an entry');
const sources = Object.fromEntries(
  ['studio/tasks/admission.ts', 'scripts/check-r9-task-admission.mjs'].map(
    (path) => [
      path,
      createHash('sha256').update(readFileSync(path)).digest('hex'),
    ],
  ),
);
writeFileSync(
  join(output, 'result.json'),
  JSON.stringify(
    {
      passed: true,
      acceptanceId: 'P56-01',
      scope: 'admission policy only; not cross-process executor integration',
      checks,
      sources,
      command: ['node', 'scripts/check-r9-task-admission.mjs'],
      environment: { node: process.version, platform: process.platform },
    },
    null,
    2,
  ),
);
console.log(
  JSON.stringify({ passed: true, checks: checks.length, output }, null, 2),
);
