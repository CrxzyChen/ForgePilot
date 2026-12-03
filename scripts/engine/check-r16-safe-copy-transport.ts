import assert from 'node:assert/strict';
import { createSafePayloadReceiver, createSafePayloadSender } from './r16-safe-copy-transport.ts';
import { runEngineGate } from './evidence.ts';

const frozen = <T>(value: T): T => {
  if (value && typeof value === 'object') { for (const item of Object.values(value)) frozen(item); Object.freeze(value); }
  return value;
};
const fixture = () => ({ tick: 1, status: 'running', renderSnapshot: { payload: frozen({ drawables: [{ id: 'draw:1' }] }) },
  nativeAudioSnapshot: { payload: frozen({ voices: [{ id: 'voice:1', state: { volume: 0.5 } }] }) } });
const channel = () => {
  const sender = createSafePayloadSender(), receiver = createSafePayloadReceiver();
  return { sender, receiver, deliver<T>(value: T) {
    const encoded = sender.encode(value), result = receiver.decode(structuredClone(encoded));
    assert.deepEqual(result, structuredClone(value));
    return { mode: encoded.mode, wire: encoded, value: result as T };
  } };
};
await runEngineGate('R16', 'r16-safe-cached-copy-plan/1', 'safe-copy-transport', 'EXPERIMENTAL_TRANSPORT_GRAPH_CONTROLS_NOT_ELECTRON_OR_RSS', [
  { id: 'compact-reuse-independent-output-and-subscribers', run() {
    const c = channel(), other = channel(), input = fixture();
    const first = c.deliver(input), second = c.deliver({ ...input, tick: 2 }), sibling = other.deliver(input);
    assert.equal(first.mode, 'compact'); assert.equal(second.mode, 'compact');
    assert.ok(second.wire.mode === 'compact');
    assert.deepEqual(second.wire.updates, { renderSnapshot: { reuse: true }, nativeAudioSnapshot: { reuse: true } });
    (first.value.nativeAudioSnapshot.payload.voices[0]!.state as { volume: number }).volume = 99;
    const third = c.deliver({ ...input, tick: 3 });
    assert.equal(second.value.nativeAudioSnapshot.payload.voices[0]!.state.volume, 0.5);
    assert.equal(sibling.value.nativeAudioSnapshot.payload.voices[0]!.state.volume, 0.5);
    assert.notEqual(second.value.nativeAudioSnapshot.payload, third.value.nativeAudioSnapshot.payload);
    assert.notEqual(second.value.nativeAudioSnapshot.payload.voices[0], third.value.nativeAudioSnapshot.payload.voices[0]);
    c.sender.reset(); c.receiver.reset();
    assert.equal(c.deliver(input).mode, 'compact');
    return { deliveries: 5, exactValues: true, nestedMutationIsolated: true };
  } },
  { id: 'cross-header-cache-alias-falls-back-with-identity', run() {
    const c = channel(), f = fixture(); c.deliver(f);
    const input = { ...f, watch: f.nativeAudioSnapshot.payload.voices[0]!.state };
    const output = c.deliver(input); assert.equal(output.mode, 'full');
    assert.equal(output.value.watch, output.value.nativeAudioSnapshot.payload.voices[0]!.state);
    const after = c.deliver(f); assert.equal(after.mode, 'compact');
    assert.ok(after.wire.mode === 'compact');
    assert.ok(Object.hasOwn(after.wire.updates!, 'nativeAudioSnapshot'));
    assert.ok(Object.hasOwn((after.wire.updates!.nativeAudioSnapshot as object), 'replace'));
    return { fallback: true, crossBoundaryAliasPreserved: true, restartReplaces: true };
  } },
  { id: 'new-render-shares-old-audio-and-both-replaced-aliases', run() {
    const c = channel(), f = fixture(); c.deliver(f);
    const leaf = f.nativeAudioSnapshot.payload.voices[0]!.state;
    const input = { ...f, renderSnapshot: { payload: frozen({ shared: leaf }) } };
    const output = c.deliver(input); assert.equal(output.mode, 'full');
    assert.equal(output.value.renderSnapshot.payload.shared, output.value.nativeAudioSnapshot.payload.voices[0]!.state);
    const shared = frozen({ x: 1 });
    const both = { ...f, renderSnapshot: { payload: frozen({ shared }) }, nativeAudioSnapshot: { payload: frozen({ shared }) } };
    const result = c.deliver(both); assert.equal(result.mode, 'full');
    assert.equal(result.value.renderSnapshot.payload.shared, result.value.nativeAudioSnapshot.payload.shared);
    return { oldNewAlias: true, bothNewAlias: true };
  } },
  { id: 'header-cycle-and-shared-snapshot-use-native-copy', run() {
    const c = channel(), f = fixture();
    const input = { ...f, other: f.renderSnapshot }, output = c.deliver(input);
    assert.equal(output.mode, 'full'); assert.equal(output.value.other, output.value.renderSnapshot);
    const cycle: typeof f & { self?: object } = f; cycle.self = cycle;
    const result = c.deliver(cycle); assert.equal(result.mode, 'full'); assert.equal(result.value.self, result.value);
    return { snapshotAlias: true, headerCycle: true };
  } },
  { id: 'getter-fallback-does-not-invoke-during-proof', run() {
    for (const target of ['header', 'payload']) {
      const c = channel(), f = fixture(); let calls = 0;
      const accessor = Object.defineProperty({}, 'read', { enumerable: true, get() { calls++; return 7; } });
      const input = target === 'header' ? { ...f, accessor } : { ...f, renderSnapshot: { payload: Object.freeze(accessor) } };
      const wire = c.sender.encode(input); assert.equal(wire.mode, 'full'); assert.equal(calls, 0);
      c.receiver.decode(structuredClone(wire)); assert.equal(calls, 1);
    }
    return { accessorCases: 2, proofGetterCalls: 0, originalNativeCalls: 1 };
  } },
  { id: 'exotic-header-alias-and-mutable-payload-fallback', run() {
    const c = channel(), f = fixture();
    const input = { ...f, map: new Map([['payload', f.nativeAudioSnapshot.payload]]), date: new Date(0), typed: new Uint8Array([1, 2]) };
    const output = c.deliver(input); assert.equal(output.mode, 'full');
    assert.equal(output.value.map.get('payload'), output.value.nativeAudioSnapshot.payload);
    const mutable = structuredClone(f); assert.equal(c.deliver(mutable).mode, 'full');
    mutable.nativeAudioSnapshot.payload.voices[0]!.state.volume = 0.25;
    assert.equal(c.deliver(mutable).value.nativeAudioSnapshot.payload.voices[0]!.state.volume, 0.25);
    return { nativeExoticTypes: 3, mapAlias: true, mutableUpdatesObserved: true };
  } },
  { id: 'malformed-compact-never-installs-partial-state', run() {
    const c = channel(), f = fixture(); c.deliver(f);
    const reuse = c.sender.encode(f);
    assert.ok(reuse.mode === 'compact');
    const variants = [null, {}, { mode: 'other' }, { ...reuse, updates: { other: {} } },
      { ...reuse, updates: { renderSnapshot: { reuse: false } } }, { ...reuse, updates: { renderSnapshot: { replace: null } } },
      { ...reuse, runtime: { ...reuse.runtime, renderSnapshot: { payload: {} } } }];
    for (const wire of variants) {
      assert.throws(() => c.receiver.decode(structuredClone(wire)), /FULL_STATE_RELAY_PAYLOAD/);
      assert.deepEqual(c.receiver.decode(structuredClone(reuse)), structuredClone(f));
    }
    c.receiver.reset(); assert.throws(() => c.receiver.decode(structuredClone(reuse)), /FULL_STATE_RELAY_PAYLOAD/);
    return { malformed: variants.length, recoveryAfterEach: true, reuseAfterResetRejected: true };
  } },
], ['scripts/engine/check-r16-safe-copy-transport.ts', 'scripts/engine/r16-safe-copy-transport.ts', 'scripts/engine/r16-cached-copy-plan.ts', 'scripts/engine/evidence.ts', 'docs/testing/R16-SAFE-CACHED-COPY-PLAN.json']);
