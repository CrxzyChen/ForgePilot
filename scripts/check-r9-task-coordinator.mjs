import assert from 'node:assert/strict';
import { Worker } from 'node:worker_threads';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { TaskCoordinator } from '../studio/tasks/index.ts';

const output = mkdtempSync(resolve('artifacts/r9-task-coordinator-'));
const checks = [];
const request = (overrides = {}) => ({
  projectId: 'project',
  generation: 1,
  attempt: 1,
  requestId: 'query',
  chain: 'model',
  priority: 'batch',
  timeoutMs: 2000,
  ...overrides,
});
const deferred = () => {
  let resolve, reject;
  const promise = new Promise((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
};
const settle = (promise) =>
  promise.then(
    (value) => ({ ok: true, value }),
    (error) => ({ ok: false, error }),
  );
const flush = () => delay(0);
const until = async (predicate) => {
  const deadline = performance.now() + 3000;
  while (!predicate()) {
    assert(performance.now() < deadline, 'Timed out waiting for coordinator');
    await delay(5);
  }
};

const coordinator = new TaskCoordinator();
const owner = coordinator.openOwner();
const peer = coordinator.openOwner();
const gate = deferred(),
  value = deferred();
let cancellations = 0,
  starts = 0;
const first = owner.submit(request(), () => ({
  result: value.promise,
  closed: gate.promise,
  cancel() {
    cancellations++;
  },
}));
const firstResult = settle(first.result);
let firstClosed = false;
void first.closed.then(() => {
  firstClosed = true;
});
const secondGate = deferred();
const second = peer.submit(request({ chain: 'animation' }), () => ({
  result: secondGate.promise,
  closed: secondGate.promise.then(() => {}),
  cancel() {
    secondGate.resolve('stopped');
  },
}));
const secondResult = settle(second.result);
const queued = owner.submit(request(), () => {
  starts++;
  return {
    result: Promise.resolve('third'),
    closed: Promise.resolve(),
    cancel() {},
  };
});
const queuedResult = settle(queued.result);
await flush();
value.resolve('early value');
await flush();
assert.equal(starts, 0);
assert.equal(
  coordinator.snapshot().filter((t) => t.status === 'running').length,
  2,
);
const cancelAt = performance.now();
first.cancel();
assert.equal((await firstResult).error.code, 'TASK_CANCELLED');
assert(performance.now() - cancelAt < 100);
assert.equal(cancellations, 1);
assert.equal(starts, 0);
gate.resolve();
assert.equal(firstClosed, false);
await first.closed;
assert.equal(firstClosed, true);
assert.deepEqual(await queuedResult, { ok: true, value: 'third' });
secondGate.resolve('second');
assert.equal((await secondResult).ok, true);
await until(() => coordinator.snapshot().length === 0);
checks.push(
  'early result cannot release capacity; cancellation acknowledges before actual close; slot reused only after close',
);

let spawned = 0;
const pre = owner.submit(request(), () => {
  spawned++;
  throw Error('must not run');
});
const preResult = settle(pre.result);
pre.cancel();
assert.equal((await preResult).error.code, 'TASK_CANCELLED');
await flush();
assert.equal(spawned, 0);
assert.equal(coordinator.snapshot().length, 0);
checks.push(
  'cancel before start does not create executor and releases reserved slot',
);

const broken = owner.submit(request(), () => {
  throw Error('factory failed before resource creation');
});
assert.match((await settle(broken.result)).error.message, /factory failed/);
const noResult = owner.submit(request(), () => ({
  result: new Promise(() => {}),
  closed: Promise.resolve(),
  cancel() {},
}));
assert.equal(
  (await settle(noResult.result)).error.code,
  'TASK_EXECUTOR_PROTOCOL',
);
await until(() => coordinator.snapshot().length === 0);
checks.push(
  'factory failure and missing result after confirmed close release capacity with errors',
);

let liveWorkers = 0,
  peakWorkers = 0;
function workerExecution() {
  const worker = new Worker('setInterval(()=>{},1000)', { eval: true });
  liveWorkers++;
  peakWorkers = Math.max(peakWorkers, liveWorkers);
  const result = deferred(),
    closed = deferred();
  worker.once('error', result.reject);
  worker.once('exit', () => {
    liveWorkers--;
    result.resolve('late worker result');
    closed.resolve();
  });
  return {
    result: result.promise,
    closed: closed.promise,
    cancel() {
      void worker.terminate();
    },
  };
}
const timed = owner.submit(request({ timeoutMs: 80 }), workerExecution);
assert.equal((await settle(timed.result)).error.code, 'TASK_TIMEOUT');
await until(() => liveWorkers === 0 && coordinator.snapshot().length === 0);
const closing = owner.submit(request(), workerExecution);
const closingResult = settle(closing.result);
await flush();
owner.close();
assert.equal((await closingResult).error.code, 'TASK_CANCELLED');
await until(() => liveWorkers === 0 && coordinator.snapshot().length === 0);
assert.throws(() => owner.submit(request(), workerExecution), {
  code: 'TASK_CLOSED',
});
assert.equal(peakWorkers, 1);
checks.push(
  'real Worker timeout and owner closure terminate resources and reject late results',
);

const unconfirmed = peer.submit(request(), () => ({
  result: Promise.resolve('ignored'),
  closed: Promise.reject(Error('no termination confirmation')),
  cancel() {},
}));
assert.equal(
  (await settle(unconfirmed.result)).error.code,
  'TASK_RELEASE_UNCONFIRMED',
);
await flush();
assert.equal(coordinator.snapshot()[0].status, 'stopping');
const snapshot = coordinator.snapshot();
snapshot[0].status = 'queued';
assert.equal(coordinator.snapshot()[0].status, 'stopping');
coordinator.close();
assert.throws(() => coordinator.openOwner(), { code: 'TASK_CLOSED' });
checks.push(
  'unconfirmed close fails closed and snapshots cannot mutate admission state',
);

const sources = Object.fromEntries(
  [
    'studio/tasks/admission.ts',
    'studio/tasks/coordinator.ts',
    'studio/tasks/index.ts',
    'scripts/check-r9-task-coordinator.mjs',
  ].map((path) => [
    path,
    createHash('sha256').update(readFileSync(path)).digest('hex'),
  ]),
);
writeFileSync(
  join(output, 'result.json'),
  JSON.stringify(
    {
      passed: true,
      acceptanceId: 'P56-01',
      scope:
        'coordinator lifecycle with real Worker; cross-process shared-host transport still pending',
      checks,
      sources,
      command: ['node', 'scripts/check-r9-task-coordinator.mjs'],
      environment: { node: process.version, platform: process.platform },
    },
    null,
    2,
  ),
);
console.log(
  JSON.stringify({ passed: true, checks: checks.length, output }, null, 2),
);
