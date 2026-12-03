import assert from 'node:assert/strict';
import { stopCapturedCodexGoal } from '../studio/electron/codex-goal-stop.ts';

let activeThread = 'thread:original';
let release!: () => void;
const interrupted = new Promise<void>((resolve) => {
  release = resolve;
});
const requests: string[] = [];
const pending = stopCapturedCodexGoal({
  threadId: activeThread,
  turnId: 'turn:original',
  interrupt: async (threadId, turnId) => {
    requests.push(`interrupt/${threadId}/${turnId}`);
    await interrupted;
  },
  assertConnection: () => {},
  pause: async (threadId) => {
    requests.push(`pause/${threadId}`);
    return threadId;
  },
});
activeThread = 'thread:new';
release();
assert.equal(await pending, 'thread:original');
assert.deepEqual(requests, [
  'interrupt/thread:original/turn:original',
  'pause/thread:original',
]);
assert.equal(activeThread, 'thread:new');
await assert.rejects(
  stopCapturedCodexGoal({
    threadId: 'thread:old',
    turnId: null,
    interrupt: async () => {},
    assertConnection: () => {
      throw new Error('connection changed');
    },
    pause: async () => {
      assert.fail('Must not pause a replacement connection');
    },
  }),
  /connection changed/,
);
let pauses = 0;
await stopCapturedCodexGoal({
  threadId: 'thread:old',
  turnId: 'turn:done',
  interrupt: async () => {
    throw new Error('no active turn to interrupt');
  },
  assertConnection: () => {},
  pause: async () => {
    pauses++;
  },
});
assert.equal(pauses, 1);
await assert.rejects(
  stopCapturedCodexGoal({
    threadId: 'thread:old',
    turnId: 'turn:failed',
    interrupt: async () => {
      throw new Error('transport failed');
    },
    assertConnection: () => {},
    pause: async () => {
      assert.fail('Transport failure must not become success');
    },
  }),
  /transport failed/,
);
console.log(
  'PASS captured Goal stop: switched thread, replaced connection, completed turn, interruption failure',
);
