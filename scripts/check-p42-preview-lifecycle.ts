import assert from 'node:assert/strict';
import { mock } from 'node:test';
import { createControlSurfacePreview } from '../studio/electron/renderer/control-surface-preview.ts';

// Transport-only fixture. Geometry generation and actual GPU rendering have
// separate checks; synthetic payloads here exercise settlement and lifetime.
const workers: FakeWorker[] = [];
let failSend = true;
class FakeWorker {
  onmessage: ((event: { data: Record<string, unknown> }) => void) | null = null;
  onerror: ((event: { message: string }) => void) | null = null;
  terminated = false;
  sent: unknown[] = [];
  constructor() {
    workers.push(this);
  }
  postMessage(message: unknown) {
    if (failSend) {
      failSend = false;
      throw new Error('send rejected');
    }
    this.sent.push(message);
  }
  terminate() {
    this.terminated = true;
  }
  complete(sequence: number) {
    this.onmessage?.({ data: { geometry: { sequence } } });
  }
}
const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'Worker');
Object.defineProperty(globalThis, 'Worker', {
  configurable: true,
  value: FakeWorker,
});
mock.timers.enable({ apis: ['setTimeout'] });
const accepted: unknown[] = [],
  errors: string[] = [];
const flush = async () => {
  for (let i = 0; i < 12; i++) await Promise.resolve();
};
const preview = createControlSurfacePreview(
  'unchanged-source',
  (g) => accepted.push(g),
  (error) => errors.push(String(error)),
);
const request = (sequence: number) => preview.request([{ sequence }]);
try {
  request(1);
  await flush();
  assert.match(errors[0], /send rejected/);
  assert(
    workers[0].terminated,
    'Failed postMessage must retire its worker immediately',
  );
  assert.equal(workers[0].onmessage, null);
  mock.timers.tick(2000);
  request(2);
  await flush();
  const replacement = workers.at(-1)!;
  assert.notEqual(replacement, workers[0]);
  mock.timers.tick(1001);
  await flush();
  assert(
    !replacement.terminated,
    'Old timeout cannot terminate a replacement request',
  );
  replacement.complete(2);
  await flush();
  assert.deepEqual(accepted, [{ sequence: 2 }]);
  assert.equal(errors.length, 1);

  request(3);
  await flush();
  for (let sequence = 4; sequence <= 1000; sequence++) request(sequence);
  assert.equal(
    replacement.sent.length,
    2,
    'One active request, not one worker per pointer sample',
  );
  replacement.complete(3);
  await flush();
  assert.equal(replacement.sent.length, 3);
  assert.deepEqual(
    (replacement.sent[2] as { operations: unknown }).operations,
    [{ sequence: 1000 }],
  );
  const lateMessage = replacement.onmessage!,
    lateError = replacement.onerror!;
  preview.cancel();
  await flush();
  assert(replacement.terminated);
  request(1001);
  await flush();
  const fresh = workers.at(-1)!;
  lateMessage({ data: { geometry: { sequence: 1000 } } });
  lateError({ message: 'old worker failure' });
  await flush();
  assert(!fresh.terminated);
  assert.deepEqual(accepted, [{ sequence: 2 }, { sequence: 3 }]);
  assert.equal(
    errors.length,
    1,
    'Cancelled failures must not surface as current failures',
  );
  mock.timers.tick(3000);
  await flush();
  assert(fresh.terminated);
  assert.match(errors.at(-1)!, /超时/);
  request(1002);
  await flush();
  workers.at(-1)!.onerror?.({ message: 'current crash' });
  await flush();
  assert(workers.at(-1)!.terminated);
  assert.match(errors.at(-1)!, /current crash/);
  request(1003);
  await flush();
  workers.at(-1)!.complete(1003);
  await flush();
  assert.deepEqual(accepted.at(-1), { sequence: 1003 });
  request(1004);
  await flush();
  const last = workers.at(-1)!,
    afterDispose = last.onmessage!;
  preview.dispose();
  preview.request([{ sequence: 1005 }]);
  afterDispose({ data: { geometry: { sequence: 1004 } } });
  await flush();
  assert(last.terminated);
  assert.equal(workers.at(-1), last);
  assert.deepEqual(accepted.at(-1), { sequence: 1003 });
  console.log(
    JSON.stringify({
      result: 'passed',
      scope: 'control surface worker transport',
      sendFailureCleanup: true,
      timeoutRecovery: true,
      crashRecovery: true,
      coalescing: true,
      cancelledResultsIgnored: true,
      disposedResultsIgnored: true,
      nativeGpu: false,
    }),
  );
} finally {
  preview.dispose();
  await flush();
  mock.timers.reset();
  if (descriptor) Object.defineProperty(globalThis, 'Worker', descriptor);
  else Reflect.deleteProperty(globalThis, 'Worker');
}
