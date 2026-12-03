import assert from 'node:assert/strict';
import { TransientPreviewQueue } from '../studio/model/transient-preview-queue.ts';

const started: number[] = [],
  accepted: number[] = [],
  failures: unknown[] = [];
const jobs: {
  resolve: (n: number) => void;
  reject: (e: unknown) => void;
  signal: AbortSignal;
}[] = [];
const flush = async () => {
  for (let i = 0; i < 8; i++) await Promise.resolve();
};
const queue = new TransientPreviewQueue<number, number>(
  (input, signal) => {
    started.push(input);
    return new Promise((resolve, reject) =>
      jobs.push({ resolve, reject, signal }),
    );
  },
  (output) => accepted.push(output),
  (error) => failures.push(error),
);
queue.request(1);
await flush();
for (let i = 2; i <= 1000; i++) queue.request(i);
assert.deepEqual(started, [1]);
jobs[0].resolve(1);
await flush();
assert.deepEqual(started, [1, 1000]);
assert.deepEqual(accepted, []);
jobs[1].resolve(1000);
await flush();
assert.deepEqual(accepted, [1000]);
queue.request(1001);
await flush();
queue.cancel();
assert(jobs[2].signal.aborted);
queue.request(1002);
await flush();
assert.equal(
  started.length,
  3,
  'Cancellation cannot overlap an unsettled runner',
);
jobs[2].reject(new Error('old result'));
await flush();
assert.deepEqual(failures, []);
assert.equal(started.at(-1), 1002);
jobs[3].reject(new Error('current failure'));
await flush();
assert.equal(failures.length, 1);
queue.request(1003);
await flush();
queue.dispose();
queue.request(1004);
jobs[4].resolve(1003);
await flush();
assert.deepEqual(accepted, [1000]);
assert.equal(started.at(-1), 1003);
const frames: number[] = [];
let finish: (n: number) => void = () => {};
const live = new TransientPreviewQueue<number, number>(
  () =>
    new Promise((resolve) => {
      finish = resolve;
    }),
  (n) => frames.push(n),
  () => assert.fail('Unexpected error'),
  true,
);
live.request(1);
await flush();
live.request(2);
finish(1);
await flush();
assert.deepEqual(
  frames,
  [1],
  'Continuous input must not starve surface drawing',
);
live.cancel();
finish(2);
await flush();
assert.deepEqual(
  frames,
  [1],
  'Cancelled intermediate output must never render',
);
live.dispose();
console.log(
  'P42 transient queue: coalescing, single-flight, continuous feedback, cancellation, stale errors and disposal passed',
);
