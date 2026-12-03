import assert from 'node:assert/strict';
import { createWorkbenchRuntimeStore } from '../../studio/electron/renderer/workbench-runtime-store.ts';
import { NativeStudioInputAudit } from '../../studio/runtime-host/native-studio-input-audit.ts';
import { runEngineGate } from '../engine/evidence.ts';

await runEngineGate('N08', 'engine-product-development/1', 'store-presentation-task', 'DEFAULT_CLOCK_COALESCING_AND_BOUNDARIES_NOT_PERFORMANCE', [
  { id: 'default-clock-coalesces-burst-without-a-second-raf-and-revokes-stale-tasks', run() {
    const original = Object.getOwnPropertyDescriptor(globalThis, 'window');
    const tasks = new Map(), order = [], audit = new NativeStudioInputAudit();
    let serial = 0, scheduled = 0;
    Object.defineProperty(globalThis, 'window', { configurable: true, value: {
      requestAnimationFrame: () => assert.fail('Store must leave RAF ownership to viewport'),
      setTimeout: (callback, delay) => { assert.equal(delay, 0); scheduled++; tasks.set(++serial, callback); return serial; },
      clearTimeout: id => tasks.delete(id),
    } });
    try {
      const initial = { backend: 'game-runtime', sessionId: 'session:task', generation: 1,
        status: 'running', sequence: 0, tick: 0, seed: 1, stateHash: null, durationMs: null, nativeInput: audit.summary() };
      const store = createWorkbenchRuntimeStore(initial);
      store.subscribe(() => order.push(['reliable', store.getSnapshot().tick]));
      const off = store.subscribePresentation(() => order.push(['presentation', store.getPresentationSnapshot().tick]));
      for (let tick = 1; tick <= 600; tick++) store.publish({ ...initial, tick, sequence: tick });
      assert.equal(scheduled, 1); assert.equal(tasks.size, 1);
      assert.deepEqual(order, Array.from({ length: 600 }, (_, i) => ['reliable', i + 1]));
      const callback = tasks.values().next().value; tasks.clear(); callback();
      assert.deepEqual(order.at(-1), ['presentation', 600]);
      store.publish({ ...initial, tick: 601, sequence: 601 });
      const stale = tasks.values().next().value;
      const id = audit.accept(601, 'input:move', 1, 'automation'); audit.submit([id], 601); audit.apply([id], 601);
      store.publish({ ...initial, tick: 602, sequence: 602, nativeInput: audit.summary() });
      assert.equal(tasks.size, 0); assert.deepEqual(order.slice(-2), [['reliable', 602], ['presentation', 602]]);
      const count = order.length; stale(); assert.equal(order.length, count);
      store.publish({ ...store.getSnapshot(), tick: 603, sequence: 603 });
      const beforePause = tasks.values().next().value;
      store.publish({ ...store.getSnapshot(), sequence: 604, status: 'paused' });
      assert.equal(tasks.size, 0); beforePause(); assert.equal(store.getPresentationSnapshot().status, 'paused');
      store.publish({ ...store.getSnapshot(), tick: 604, sequence: 605 });
      const beforeUnsubscribe = tasks.values().next().value; off();
      assert.equal(tasks.size, 0); const finalCount = order.length; beforeUnsubscribe(); assert.equal(order.length, finalCount);
      assert.equal(store.getPresentationSnapshot(), store.getSnapshot());
      return { reliableBurst: 600, burstTasks: 1, storeRafs: 0, inputImmediate: true, staleCallbacksRejected: 3 };
    } finally {
      if (original) Object.defineProperty(globalThis, 'window', original); else delete globalThis.window;
    }
  } },
], [import.meta.filename, 'studio/electron/renderer/workbench-runtime-store.ts', 'docs/development/contracts/N08-STORE-PRESENTATION-TASK.json']);
