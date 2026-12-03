import assert from 'node:assert/strict';
import { createViewportFrameSource } from '../../studio/electron/renderer/viewport-frame-source.ts';
import type { RuntimeRenderSnapshot } from '../../studio/contracts/runtime-session-protocol.ts';
import { runEngineGate } from './evidence.ts';

const freeze = (value: unknown): void => {
  if (value && typeof value === 'object') {
    for (const child of Object.values(value)) freeze(child);
    Object.freeze(value);
  }
};
function frame(): RuntimeRenderSnapshot {
  return { protocolVersion: '3.0.0-preview.1', kind: 'render.snapshot', sessionId: 'session:probe',
    generation: 1, sequence: 0, tick: 0,
    payload: { activeSceneId: 'scene:probe', cameras: [], lights: [], resources: [], drawables: [] },
  } as RuntimeRenderSnapshot;
}
await runEngineGate('R16', 'r16-game-ui-audio/1', 'viewport-frame-source-unit', 'CONTENT_AND_COMMITTED_FRAME_OWNERSHIP', [
  { id: '600-frozen-ticks-notify-frame-without-content-and-unsubscribe', run() {
    const first = frame(); freeze(first.payload);
    const source = createViewportFrameSource(first), other = createViewportFrameSource(first);
    const content = source.getContentSnapshot(); let contents = 0, frames = 0;
    const offContent = source.subscribeContent(() => contents++);
    const offFrame = source.subscribeFrames(() => { frames++; assert.equal(source.getFrame().tick, frames); });
    for (let tick = 1; tick <= 600; tick++) source.publish({ ...first, tick, sequence: tick });
    assert.equal(contents, 0); assert.equal(frames, 600);
    assert.equal(source.getContentSnapshot(), content); assert.equal(other.getFrame().tick, 0);
    offContent(); offFrame(); source.publish(frame());
    assert.equal(contents, 0); assert.equal(frames, 600);
    return { frames, contents, independentOwners: true, unsubscribed: true };
  } },
  { id: 'content-clones-and-all-envelope-lifetimes-invalidate', run() {
    const first = frame(); freeze(first.payload);
    const source = createViewportFrameSource(first); let notifications = 0;
    source.subscribeContent(() => notifications++);
    for (const patch of [
      { payload: structuredClone(first.payload) }, { sessionId: 'session:other' },
      { generation: 2 }, { protocolVersion: 'different' }, { kind: 'different' },
      { correlationId: 'correlation:other' },
    ]) {
      source.publish(first); const previous = source.getContentSnapshot(), count = notifications;
      source.publish({ ...first, ...patch } as RuntimeRenderSnapshot);
      assert.notEqual(source.getContentSnapshot(), previous); assert.equal(notifications, count + 1);
    }
    return { invalidationCases: 6 };
  } },
  { id: 'mutable-same-envelope-and-shallow-frozen-and-accessors-remain-conservative', run() {
    for (const kind of ['mutable', 'shallow', 'accessor']) {
      const first = frame(); let reads = 0;
      if (kind === 'accessor') Object.defineProperty(first.payload, 'extra', {
        enumerable: true, get() { reads++; return 1; },
      });
      if (kind !== 'mutable') Object.freeze(first.payload);
      const source = createViewportFrameSource(first); let notifications = 0;
      source.subscribeContent(() => notifications++);
      for (let i = 0; i < 3; i++) {
        Reflect.set(first, 'tick', i + 1);
        const previous = source.getContentSnapshot(); source.publish(first);
        assert.notEqual(source.getContentSnapshot(), previous);
      }
      assert.equal(notifications, 3); assert.equal(reads, 0);
    }
    return { variants: 3, getterCalls: 0 };
  } },
], ['scripts/engine/check-r16-viewport-frame-source-unit.ts',
  'studio/electron/renderer/viewport-frame-source.ts',
  'studio/resource-validation/native-immutable-data.ts', 'docs/testing/R16-VIEWPORT-FRAME-SOURCE.json']);
