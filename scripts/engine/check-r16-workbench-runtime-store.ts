import assert from 'node:assert/strict';
import { createWorkbenchRuntimeStore } from '../../studio/electron/renderer/workbench-runtime-store.ts';
import { WorkbenchLegacyAudio } from '../../studio/electron/renderer/workbench-legacy-audio.ts';
import type { RuntimeSessionSummary } from '../../studio/workspace/workspace-types.ts';
import { runEngineGate } from './evidence.ts';

const initial: RuntimeSessionSummary = {
  backend: 'game-runtime', sessionId: 'session:runtime-boundary', generation: 1,
  sequence: 0, tick: 0, seed: 16, stateHash: null, durationMs: null, status: 'running',
};

await runEngineGate('R16', 'r16-game-ui-audio/1', 'workbench-runtime-store', 'CONSTRUCTION', [
  { id: 'ordered-live-updates-isolated-from-shell-and-stale-command-snapshot', run() {
    const store = createWorkbenchRuntimeStore(initial), ticks: number[] = [];
    let shellChanges = 0;
    const shell = store.getLifecycle();
    const off = store.subscribe(() => ticks.push(store.getSnapshot().tick));
    const offShell = store.subscribeLifecycle(() => shellChanges++);
    for (let tick = 1; tick <= 600; tick++) {
      const next = { ...initial, tick, sequence: tick,
        watches: [{ tick, path: 'state.counter', value: tick }],
        timeline: [{ tick, kind: 'event:emit' }], diagnostics: [{ code: 'TICK',
          severity: 'info' as const, tick, message: String(tick), phase: 'fixed',
          systemId: null, objectId: null, moduleId: null, file: 'scripts/main.ts', line: 1, column: 1 }],
      };
      assert(store.publish(next));
      assert.equal(store.getSnapshot(), next);
      assert.equal(store.getLifecycle(), shell);
    }
    const current = store.getSnapshot();
    assert.equal(store.publish({ ...initial, sequence: 590, tick: 590 }), false);
    assert.equal(store.getSnapshot(), current);
    assert.deepEqual(ticks, Array.from({ length: 600 }, (_, index) => index + 1));
    assert.equal(shellChanges, 0);
    // A command at the current sequence can carry a newly captured observation.
    const command = { ...current, pausedAt: { reason: 'manual' } };
    assert(store.publish(command)); assert.equal(store.getSnapshot(), command);
    off(); offShell(); store.publish({ ...command, sequence: 601, tick: 601 });
    assert.equal(ticks.length, 601);
    return { ticks: 600, coldNotifications: shellChanges, staleCommandRejected: true, sameSequenceCommandAccepted: true, unsubscribe: true };
  } },
  { id: 'lifecycle-restart-generation-and-failed-session-remain-visible', run() {
    const store = createWorkbenchRuntimeStore(initial), statuses: string[] = [];
    store.subscribeLifecycle(() => statuses.push(store.getLifecycle().status));
    store.publish({ ...initial, sequence: 1, status: 'paused' });
    store.publish({ ...initial, sequence: 2, status: 'running' });
    store.publish({ ...initial, generation: 2, sequence: 0, status: 'running' });
    assert.equal(store.getLifecycle().generation, 2);
    store.publish({ ...initial, generation: 2, sequence: 1, status: 'failed' });
    assert.equal(store.getSnapshot().status, 'failed');
    store.publish({ ...initial, sessionId: 'session:next', generation: 1, sequence: 0, status: 'stopped' });
    assert.equal(store.getLifecycle().sessionId, 'session:next');
    assert.deepEqual(statuses, ['paused', 'running', 'running', 'failed', 'stopped']);
    return { statuses, identityAndFailureVisible: true };
  } },
  { id: 'legacy-audio-deferred-source-dedup-bus-actions-and-stop-retained', async run() {
    const previous = globalThis.Audio;
    const elements: FakeAudio[] = [];
    class FakeAudio {
      loop = false; volume = 1; plays = 0; pauses = 0;
      readonly src: string;
      constructor(src: string) { this.src = src; elements.push(this); }
      addEventListener() {}
      async play() { this.plays++; }
      pause() { this.pauses++; }
    }
    globalThis.Audio = FakeAudio as unknown as typeof Audio;
    const audio = new WorkbenchLegacyAudio(), errors: string[] = [];
    type AudioEvent = NonNullable<RuntimeSessionSummary['audioEvents']>[number];
    const event = (eventId: string, action: AudioEvent['payload']['action'], extra: Partial<AudioEvent['payload']> = {}): AudioEvent => ({
      protocolVersion: '3.0.0-preview.1', kind: 'audio.event', sessionId: 'session:runtime-boundary',
      generation: 1, sequence: 1, tick: 1, payload: {
        eventId: `event:${eventId}`, action, instanceId: 'voice:test', busId: 'audio:bus/master', ...extra,
      },
    });
    const play = event('play', 'play', { clip: { id: 'audio:tone', kind: 'audio', sourceHash: 'a'.repeat(64), projectPath: 'tone.wav' }, volume: 0.5, loop: true });
    const update = (audioEvents: RuntimeSessionSummary['audioEvents'], sources: Record<string, string> = {}) =>
      audio.update({ audioEvents, status: 'running' }, sources, message => errors.push(message));
    try {
      audio.setBuses([{ id: 'audio:bus/master', volume: 0.8, muted: false }]);
      update([play]); assert.equal(elements.length, 0);
      update([play], { 'tone.wav': 'data:audio/wav;base64,AA==' });
      update([play], { 'tone.wav': 'data:audio/wav;base64,AA==' });
      assert.equal(elements.length, 1); assert.equal(elements[0]!.plays, 1);
      assert.equal(elements[0]!.volume, 0.4); assert(elements[0]!.loop);
      update([event('mute', 'set-muted', { muted: true })]); assert.equal(elements[0]!.volume, 0);
      update([event('volume', 'set-volume', { volume: 0.2 }), event('unmute', 'set-muted', { muted: false })]);
      assert.equal(elements[0]!.volume, 0.1);
      update([event('pause', 'pause'), event('resume', 'resume')]);
      assert.equal(elements[0]!.pauses, 1); assert.equal(elements[0]!.plays, 2);
      update([event('stop', 'stop')]); assert.equal(elements[0]!.pauses, 2);
      audio.update({ audioEvents: [], status: 'stopped' }, {}, message => errors.push(message));
      update([play], { 'tone.wav': 'data:audio/wav;base64,AA==' });
      assert.equal(elements.length, 2);
      audio.update({ audioEvents: [], status: 'stopped' }, {}, message => errors.push(message));
      assert.equal(elements[1]!.pauses, 1); await Promise.resolve(); assert.deepEqual(errors, []);
      return { delayedSource: true, deduplicatedPlay: true, busActions: true, pauseResumeStop: true, stoppedClearsDedup: true, physicalAudio: 'NOT_RUN' };
    } finally { globalThis.Audio = previous; }
  } },
], [
  'scripts/engine/check-r16-workbench-runtime-store.ts',
  'studio/electron/renderer/workbench-runtime-store.ts',
  'studio/electron/renderer/workbench-legacy-audio.ts',
  'studio/electron/renderer/WorkbenchRuntimeView.tsx',
  'studio/electron/renderer/WorkbenchRuntimeEffects.tsx',
  'studio/electron/renderer/Workbench.tsx',
]);
