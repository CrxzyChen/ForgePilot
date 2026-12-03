import assert from 'node:assert/strict';
import { Worker } from 'node:worker_threads';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import { NativeWorkerPool } from '../studio/runtime-host/native-worker-pool.ts';

const create = () =>
  new Worker(
    `const {parentPort}=require('node:worker_threads');
let count=0;parentPort.on('message',value=>{if(value==='crash')throw Error('injected');parentPort.postMessage(++count);});`,
    { eval: true, execArgv: [] },
  );
const request = async (worker: Worker) => {
  const reply = once(worker, 'message');
  worker.postMessage('count');
  return (await reply)[0];
};
const pool = new NativeWorkerPool();
const first = create();
assert.equal(await request(first), 1);
await pool.release('a', first);
assert.equal(pool.residency.idle, 1);
const reused = await pool.take('a');
assert.equal(reused, first);
assert.equal(await request(reused!), 2);
await pool.release('a', reused!);
assert.equal(await pool.take('b'), undefined);
assert.equal(first.threadId, -1);
const second = create(),
  third = create();
await pool.release('b', second);
await pool.release('c', third);
assert.equal(second.threadId, -1);
assert.equal(pool.residency.idle, 1);
const exited = new Promise<void>((resolve) =>
  third.once('exit', () => resolve()),
);
third.postMessage('crash');
const timeout = setTimeout(() => {
  throw Error('Worker crash did not settle');
}, 5000);
await exited;
clearTimeout(timeout);
await delay(0);
assert.equal(pool.residency.idle, 0);
await pool.release('d', create());
await pool.shutdown();
await pool.shutdown();
const late = create();
await pool.release('late', late);
assert.equal(late.threadId, -1);
assert.deepEqual(pool.residency, { idle: 0, retiring: 0 });
console.log(
  'PASS bounded idle worker pool: reuse, key isolation, eviction, crash, shutdown',
);

// A short policy exercises the same timer path without waiting the production 30s.
for (const invalid of [0, -1, NaN, 1.5])
  assert.throws(() => new NativeWorkerPool(invalid));
const timed = new NativeWorkerPool(100);
const active = create();
assert.equal(await request(active), 1);
await timed.release('timed', active);
assert.equal(await timed.take('timed'), active);
await delay(150);
assert.equal(
  await request(active),
  2,
  'Expired idle timer killed active lease',
);
await timed.release('timed', active);
const retired = new Promise<void>((resolve) =>
  active.once('exit', () => resolve()),
);
const guard = setTimeout(() => {
  throw Error('Idle worker did not expire');
}, 5000);
await retired;
clearTimeout(guard);
await timed.shutdown();
assert.deepEqual(timed.residency, { idle: 0, retiring: 0 });
assert.equal(active.threadId, -1);
console.log('PASS idle expiry and active-lease timer cancellation');
