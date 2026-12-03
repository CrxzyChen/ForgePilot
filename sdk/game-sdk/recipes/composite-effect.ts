/** Opt-in Game SDK 2 recipe for an explicitly applied effect-source/1 snapshot.
 * The host validates all burst/PBR/audio data and hashes when applying the source.
 * This copied guest module verifies identity equality, never external files or SHA.
 * Slots are authored per cue: a fire layer cannot borrow a smoke layer's mesh.
 *
 * Time is authoritative Tick only. trigger drains current due cues immediately;
 * advance drains by (dueTick,eventSequence,cueOrder). Late burst starts retain
 * their original Tick; late audio is omitted (no guessed seek or delayed restart).
 * Offsets are world offsets, as in surface-feedback. Intensity scales particles
 * by min(1.6,intensity); authored audio and lights keep their own intensity.
 * Pause by not advancing authoritative time. JSON state can be saved/restored
 * with the same source and bindings. cancel removes only unissued cues; clear
 * stops bound outputs but cannot retract already consumed audio.
 *
 * Validation/planning precedes all SDK calls. SDK errors poison this local state
 * and MUST escape the game callback; only the normal runtime failure/rollback
 * boundary may recover. This is not an external audio-I/O rollback mechanism.
 */
import type { GameContext, Json, SemanticId, WriteRequest } from '@aigame/sdk';

export type EffectVector = { x: number; y: number; z: number };
export type EffectDefinition = {
  version: 'effect-source/1';
  effectId: string;
  name: string;
  ticksPerSecond: 60;
  durationTicks: number;
  layers: {
    id: string;
    delayTicks: number;
    meshResourceId: string;
    offset: EffectVector;
    rotation: EffectVector;
    scale: EffectVector;
    orientToNormal: boolean;
    burst: unknown;
    medium?: unknown;
  }[];
  audio: {
    id: string;
    delayTicks: number;
    clipResourceId: string;
    volume: number;
    referenceDistance: number;
    maximumDistance: number;
  }[];
  lights: {
    id: string;
    delayTicks: number;
    durationTicks: number;
    offset: EffectVector;
    light: { color: string; intensity: number; radius: number };
    intensityCurve: EffectVector;
  }[];
  preview: { sampleTicks: number[] };
};
type Slot = { id: string; cueId: string; object: string };
export type EffectBindings = {
  version: 'effect-bindings/1';
  bindingHash: string;
  bursts: (Slot & { transform: string; burst: string })[];
  voices: (Slot & { emitter: string; voice: string })[];
  lights: (Slot & { transform: string; light: string })[];
};
export type EffectEvent = {
  position: EffectVector;
  normal: EffectVector;
  intensity?: number;
};
type Pending = {
  sequence: number;
  triggerTick: number;
  nextCue: number;
  position: EffectVector;
  normal: EffectVector;
  intensity: number;
};
type ActiveLight = {
  slotId: string;
  cue: number;
  sequence: number;
  startTick: number;
};
export type EffectState = {
  version: 'effect-state/1';
  sourceHash: string;
  bindingHash: string;
  status: 'ready' | 'failed';
  sequence: number;
  emitted: number;
  omitted: number;
  lastTick: number;
  burstTicks: Record<string, number>;
  voiceTicks: Record<string, number>;
  lightTicks: Record<string, number>;
  pending: Pending[];
  activeLights: ActiveLight[];
};
export type EffectExecution = {
  version: 'effect-execution/2';
  clockId: string;
};
export type EffectClock = {
  version: 'effect-clock/1';
  id: string;
  tick: number;
  paused: boolean;
};
export type EffectKind = 'burst' | 'voice' | 'light';
export type EffectEvent2 = EffectEvent & {
  version: 'effect-event/2';
  audioDelays?: { cueId: string; additionalTicks: number }[];
  omitCues?: string[];
};
export type EffectClearPolicy = {
  cancelPending: EffectKind[];
  stopActive: EffectKind[];
};
type CueProgress = {
  cueId: string;
  delayTicks: number;
  status: 'pending' | 'issued' | 'omitted' | 'cancelled';
};
type Pending2 = Omit<Pending, 'nextCue'> & {
  triggerClockTick: number;
  progress: CueProgress[];
};
export type EffectState2 = Omit<EffectState, 'version' | 'pending'> & {
  version: 'effect-state/2';
  clockId: string;
  clock: EffectClock | null;
  lastDrain: { runtimeTick: number; clockTick: number } | null;
  pending: Pending2[];
};
type ExecutionState = EffectState | EffectState2;
type Cue = {
  kind: 'burst' | 'voice' | 'light';
  index: number;
  delay: number;
  order: number;
  id: string;
};
export type PreparedEffect = Readonly<{
  sourceHash: string;
  definition: EffectDefinition;
  binding: EffectBindings;
  cues: readonly Cue[];
}>;
const preparedOwners = new WeakSet<object>();
const SOURCE_BYTES = 256 * 1024,
  STATE_BYTES = 64 * 1024;
const MAX_TICK = 2147483646,
  F32_MIN = 2 ** -126;
function fail(code: string): never {
  throw Error('COMPOSITE_EFFECT_' + code);
}
function object(v: unknown): asserts v is Record<string, unknown> {
  if (
    !v ||
    typeof v !== 'object' ||
    Array.isArray(v) ||
    ![Object.prototype, null].includes(Object.getPrototypeOf(v))
  )
    fail('DATA_INVALID');
}
function keys(v: unknown, expected: string[]) {
  object(v);
  if (
    Object.keys(v).some((k) => !expected.includes(k)) ||
    expected.some((k) => !(k in v))
  )
    fail('DATA_INVALID');
}
function integer(v: unknown, min: number, max: number): asserts v is number {
  if (typeof v !== 'number' || !Number.isSafeInteger(v) || v < min || v > max)
    fail('NUMBER_INVALID');
}
function finite(v: unknown, min: number, max: number): asserts v is number {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < min || v > max)
    fail('NUMBER_INVALID');
}
function id(v: unknown): asserts v is string {
  if (
    typeof v !== 'string' ||
    v.length > 160 ||
    !/^[a-z][a-z0-9_-]*:[a-z0-9][a-z0-9_./-]*$/.test(v)
  )
    fail('ID_INVALID');
}
function hash(v: unknown): asserts v is string {
  if (typeof v !== 'string' || !/^[a-f0-9]{64}$/.test(v)) fail('HASH_INVALID');
}
function vector(
  v: unknown,
  min: number,
  max: number,
): asserts v is EffectVector {
  keys(v, ['x', 'y', 'z']);
  const a = v as EffectVector;
  for (const n of [a.x, a.y, a.z]) finite(n, min, max);
}
function list(v: unknown, max: number): asserts v is unknown[] {
  if (!Array.isArray(v) || v.length > max) fail('BUDGET');
}
// Charge and validate JSON before cloning; do not silently remove undefined,
// nonfinite numbers, holes, accessors, cycles, functions or unexpected prototypes.
function jsonCopy<T>(value: T, limit: number): T {
  let bytes = 0,
    nodes = 0;
  const active = new Set<object>();
  function charge(s: string) {
    for (const c of s) {
      const n = c.codePointAt(0)!;
      bytes += n < 128 ? 1 : n < 2048 ? 2 : n < 65536 ? 3 : 4;
    }
    if (bytes > limit) fail('BUDGET');
  }
  function visit(v: unknown, depth: number) {
    if (++nodes > 16384 || depth > 32) fail('BUDGET');
    if (v === null || typeof v === 'boolean') {
      charge(String(v));
      return;
    }
    if (typeof v === 'string') {
      charge(JSON.stringify(v));
      return;
    }
    if (typeof v === 'number') {
      finite(v, -Number.MAX_VALUE, Number.MAX_VALUE);
      charge(String(v));
      return;
    }
    if (!v || typeof v !== 'object' || active.has(v)) fail('DATA_INVALID');
    active.add(v);
    charge('[]');
    if (Array.isArray(v)) {
      if (Object.keys(v).length !== v.length) fail('DATA_INVALID');
      for (let i = 0; i < v.length; i++) {
        if (!Object.hasOwn(v, i)) fail('DATA_INVALID');
        visit(v[i], depth + 1);
        charge(',');
      }
    } else {
      object(v);
      for (const k of Object.keys(v)) {
        const d = Object.getOwnPropertyDescriptor(v, k)!;
        if (!('value' in d)) fail('DATA_INVALID');
        charge(JSON.stringify(k) + ':,');
        visit(d.value, depth + 1);
      }
    }
    active.delete(v);
  }
  visit(value, 0);
  return JSON.parse(JSON.stringify(value)) as T;
}
function freeze<T>(v: T): T {
  if (v && typeof v === 'object') {
    for (const child of Object.values(v)) freeze(child);
    Object.freeze(v);
  }
  return v;
}

/** Host apply must have verified the complete source and preconfigured each
 * cue's burst/mesh/medium, emitter distance/volume, and point-light color/radius. */
export function prepareEffect(
  sourceHash: string,
  definition: EffectDefinition,
  binding: EffectBindings,
): PreparedEffect {
  hash(sourceHash);
  const d = jsonCopy(definition, SOURCE_BYTES),
    b = jsonCopy(binding, STATE_BYTES);
  keys(d, [
    'version',
    'effectId',
    'name',
    'ticksPerSecond',
    'durationTicks',
    'layers',
    'audio',
    'lights',
    'preview',
  ]);
  if (d.version !== 'effect-source/1' || d.ticksPerSecond !== 60)
    fail('VERSION');
  id(d.effectId);
  if (typeof d.name !== 'string' || !d.name.trim() || d.name.length > 256)
    fail('DATA_INVALID');
  integer(d.durationTicks, 1, 4200);
  list(d.layers, 16);
  list(d.audio, 16);
  list(d.lights, 4);
  if (!d.layers.length) fail('CUE_MISSING');
  keys(d.preview, ['sampleTicks']);
  list(d.preview.sampleTicks, 4);
  if (!d.preview.sampleTicks.length) fail('DATA_INVALID');
  let sample = -1;
  for (const t of d.preview.sampleTicks) {
    integer(t, 0, d.durationTicks);
    if (t <= sample) fail('DATA_INVALID');
    sample = t;
  }
  const cues: Cue[] = [],
    ids = new Set<string>();
  function cue(
    kind: Cue['kind'],
    item: { id: string; delayTicks: number },
    index: number,
  ) {
    id(item.id);
    integer(item.delayTicks, 0, Math.min(600, d.durationTicks));
    if (ids.has(item.id)) fail('CUE_DUPLICATE');
    ids.add(item.id);
    cues.push({
      kind,
      index,
      delay: item.delayTicks,
      id: item.id,
      order: cues.length,
    });
  }
  d.layers.forEach((l, i) => {
    const expected = [
      'id',
      'delayTicks',
      'meshResourceId',
      'offset',
      'rotation',
      'scale',
      'orientToNormal',
      'burst',
    ];
    if (Object.hasOwn(l, 'medium')) expected.push('medium');
    keys(l, expected);
    cue('burst', l, i);
    id(l.meshResourceId);
    vector(l.offset, -1e6, 1e6);
    vector(l.rotation, -360000, 360000);
    vector(l.scale, F32_MIN, 1e6);
    if (typeof l.orientToNormal !== 'boolean') fail('DATA_INVALID');
    object(l.burst);
    if (
      !['native-burst3d/4', 'native-burst3d/5', 'native-burst3d/6'].includes(
        String(l.burst.version),
      ) ||
      l.burst.startTick !== -1 ||
      l.burst.seed !== 0 ||
      l.burst.delayTicks !== 0 ||
      l.burst.worldSpace !== false ||
      l.burst.detachOnTrigger !== true
    )
      fail('BURST_TEMPLATE');
    vector(l.burst.origin, 0, 0);
    integer(l.burst.durationTicks, 1, 4200);
    if (l.delayTicks + l.burst.durationTicks > d.durationTicks)
      fail('DURATION');
  });
  d.audio.forEach((a, i) => {
    keys(a, [
      'id',
      'delayTicks',
      'clipResourceId',
      'volume',
      'referenceDistance',
      'maximumDistance',
    ]);
    cue('voice', a, i);
    id(a.clipResourceId);
    finite(a.volume, 0, 1);
    finite(a.referenceDistance, Number.MIN_VALUE, 1e9);
    finite(a.maximumDistance, a.referenceDistance, 1e9);
    if (
      a.maximumDistance <= a.referenceDistance ||
      a.delayTicks >= d.durationTicks
    )
      fail('DATA_INVALID');
  });
  d.lights.forEach((l, i) => {
    keys(l, [
      'id',
      'delayTicks',
      'durationTicks',
      'offset',
      'light',
      'intensityCurve',
    ]);
    cue('light', l, i);
    integer(l.durationTicks, 1, 4200);
    if (l.delayTicks + l.durationTicks > d.durationTicks) fail('DURATION');
    vector(l.offset, -1e6, 1e6);
    vector(l.intensityCurve, 0, 1);
    if (l.intensityCurve.z !== 0) fail('LIGHT_CURVE');
    keys(l.light, ['color', 'intensity', 'radius']);
    if (!/^#[a-fA-F0-9]{6}(?:[fF]{2})?$/.test(l.light.color))
      fail('DATA_INVALID');
    finite(l.light.intensity, 0, 16);
    finite(l.light.radius, F32_MIN, 100);
  });
  if (!cues.length) fail('CUE_MISSING');
  keys(b, ['version', 'bindingHash', 'bursts', 'voices', 'lights']);
  if (b.version !== 'effect-bindings/1') fail('VERSION');
  hash(b.bindingHash);
  list(b.bursts, 16);
  list(b.voices, 16);
  list(b.lights, 4);
  const slotIds = new Set<string>(),
    objects = new Set<string>(),
    components = new Set<string>(),
    voices = new Set<string>();
  function slots(rows: Slot[], kind: Cue['kind'], fields: string[]) {
    for (const s of rows) {
      keys(s, ['id', 'cueId', 'object', ...fields]);
      id(s.id);
      id(s.cueId);
      id(s.object);
      if (slotIds.has(s.id) || objects.has(s.object)) fail('BINDING_CONFLICT');
      slotIds.add(s.id);
      objects.add(s.object);
      if (!cues.some((c) => c.id === s.cueId && c.kind === kind))
        fail('BINDING_CUE');
      for (const field of fields) {
        const value = (s as unknown as Record<string, unknown>)[field];
        id(value);
        const set = field === 'voice' ? voices : components;
        if (set.has(value) || components.has(value) || voices.has(value))
          fail('BINDING_CONFLICT');
        set.add(value);
      }
    }
    for (const c of cues)
      if (c.kind === kind && !rows.some((s) => s.cueId === c.id))
        fail('BINDING_MISSING');
  }
  slots(b.bursts, 'burst', ['transform', 'burst']);
  slots(b.voices, 'voice', ['emitter', 'voice']);
  slots(b.lights, 'light', ['transform', 'light']);
  cues.sort((a, z) => a.delay - z.delay || a.order - z.order);
  const result = freeze({ sourceHash, definition: d, binding: b, cues });
  preparedOwners.add(result);
  return result;
}
function prepared(p: PreparedEffect) {
  if (!p || !preparedOwners.has(p)) fail('PREPARED_REQUIRED');
}
export function effectState(p: PreparedEffect): EffectState;
export function effectState(
  p: PreparedEffect,
  execution: EffectExecution,
): EffectState2;
export function effectState(
  p: PreparedEffect,
  execution?: EffectExecution,
): ExecutionState {
  prepared(p);
  const base: EffectState = {
    version: 'effect-state/1',
    sourceHash: p.sourceHash,
    bindingHash: p.binding.bindingHash,
    status: 'ready',
    sequence: 0,
    emitted: 0,
    omitted: 0,
    lastTick: -1,
    burstTicks: {},
    voiceTicks: {},
    lightTicks: {},
    pending: [],
    activeLights: [],
  };
  if (execution === undefined) return base;
  const selected = jsonCopy(execution, 2048);
  keys(selected, ['version', 'clockId']);
  if (selected.version !== 'effect-execution/2') fail('EXECUTION_VERSION');
  id(selected.clockId);
  return {
    ...base,
    version: 'effect-state/2',
    pending: [],
    clockId: selected.clockId,
    clock: null,
    lastDrain: null,
  };
}
function event(
  e: EffectEvent,
): Omit<Pending, 'sequence' | 'triggerTick' | 'nextCue'> {
  object(e);
  const expected = ['position', 'normal'];
  if (Object.hasOwn(e, 'intensity')) expected.push('intensity');
  keys(e, expected);
  vector(e.position, -1e6, 1e6);
  vector(e.normal, -1e6, 1e6);
  const length = Math.hypot(e.normal.x, e.normal.y, e.normal.z);
  if (length < 1e-8) fail('DIRECTION_INVALID');
  const intensity = e.intensity ?? 1;
  finite(intensity, F32_MIN, 1e6);
  return {
    position: { ...e.position },
    normal: {
      x: e.normal.x / length,
      y: e.normal.y / length,
      z: e.normal.z / length,
    },
    intensity,
  };
}
function clockValue(value: unknown): asserts value is EffectClock {
  keys(value, ['version', 'id', 'tick', 'paused']);
  const clock = value as EffectClock;
  if (clock.version !== 'effect-clock/1') fail('CLOCK_VERSION');
  id(clock.id);
  integer(clock.tick, 0, MAX_TICK);
  if (typeof clock.paused !== 'boolean') fail('CLOCK_INVALID');
}
function clockSpan(
  earlyRuntime: number,
  earlyClock: number,
  lateRuntime: number,
  lateClock: number,
) {
  if (
    lateClock < earlyClock ||
    lateClock - earlyClock > lateRuntime - earlyRuntime
  )
    fail('STATE_CLOCK_INVALID');
}
function validateClock(c: GameContext, n: EffectState2, input?: EffectClock) {
  id(n.clockId);
  const clock = jsonCopy(input, 2048);
  clockValue(clock);
  if (clock.id !== n.clockId) fail('CLOCK_STALE');
  if (n.clock === null) {
    if (n.lastTick !== -1 || n.lastDrain !== null) fail('STATE_INVALID');
  } else {
    clockValue(n.clock);
    if (n.clock.id !== n.clockId || n.lastTick === -1) fail('STATE_INVALID');
    const elapsed = clock.tick - n.clock.tick;
    if (elapsed < 0) fail('CLOCK_REWIND');
    if (elapsed > c.tick - n.lastTick || (clock.paused && elapsed !== 0))
      fail('CLOCK_ADVANCE');
  }
  if (n.lastDrain !== null) {
    keys(n.lastDrain, ['runtimeTick', 'clockTick']);
    integer(n.lastDrain.runtimeTick, 0, n.lastTick);
    integer(n.lastDrain.clockTick, 0, n.clock!.tick);
    clockSpan(
      n.lastDrain.runtimeTick,
      n.lastDrain.clockTick,
      n.lastTick,
      n.clock!.tick,
    );
  }
}
function eventHorizon(q: Pending2, p: PreparedEffect): number {
  return (
    p.definition.durationTicks +
    Math.max(0, ...q.progress.map((v, i) => v.delayTicks - p.cues[i].delay))
  );
}
function validateProgress(q: Pending2, n: EffectState2, p: PreparedEffect) {
  integer(q.triggerClockTick, 0, n.clock!.tick);
  clockSpan(q.triggerTick, q.triggerClockTick, n.lastTick, n.clock!.tick);
  if (n.lastDrain) {
    const a = n.lastDrain;
    if (a.runtimeTick <= q.triggerTick)
      clockSpan(a.runtimeTick, a.clockTick, q.triggerTick, q.triggerClockTick);
    else
      clockSpan(q.triggerTick, q.triggerClockTick, a.runtimeTick, a.clockTick);
  }
  list(q.progress, p.cues.length);
  if (q.progress.length !== p.cues.length) fail('STATE_INVALID');
  for (let i = 0; i < q.progress.length; i++) {
    const v = q.progress[i],
      cue = p.cues[i];
    keys(v, ['cueId', 'delayTicks', 'status']);
    if (
      v.cueId !== cue.id ||
      !['pending', 'issued', 'omitted', 'cancelled'].includes(v.status)
    )
      fail('STATE_INVALID');
    integer(v.delayTicks, cue.delay, cue.kind === 'voice' ? 600 : cue.delay);
    if (
      v.status === 'issued' &&
      q.triggerClockTick + v.delayTicks > n.clock!.tick
    )
      fail('STATE_INVALID');
  }
  const horizon = eventHorizon(q, p);
  integer(horizon, p.definition.durationTicks, 4200);
  integer(q.triggerClockTick, 0, MAX_TICK - horizon - 1);
  integer(q.triggerTick, 0, MAX_TICK - horizon - 1);
  if (!q.progress.some((v) => v.status === 'pending')) fail('STATE_INVALID');
}
function progressFor(input: EffectEvent2, p: PreparedEffect) {
  const e = jsonCopy(input, 16 * 1024);
  object(e);
  const expected = ['version', 'position', 'normal'];
  for (const field of ['intensity', 'audioDelays', 'omitCues'])
    if (Object.hasOwn(e, field)) expected.push(field);
  keys(e, expected);
  if (e.version !== 'effect-event/2') fail('EVENT_VERSION');
  const value = event({
    position: e.position,
    normal: e.normal,
    ...(Object.hasOwn(e, 'intensity') ? { intensity: e.intensity } : {}),
  });
  const delays = new Map<string, number>();
  if (e.audioDelays !== undefined) {
    list(e.audioDelays, 16);
    for (const a of e.audioDelays) {
      keys(a, ['cueId', 'additionalTicks']);
      const cue = p.cues.find((v) => v.id === a.cueId && v.kind === 'voice');
      if (!cue || delays.has(a.cueId)) fail('EVENT_CUE');
      integer(a.additionalTicks, 0, 600 - cue.delay);
      delays.set(a.cueId, a.additionalTicks);
    }
  }
  const omitted = new Set<string>();
  if (e.omitCues !== undefined) {
    list(e.omitCues, 36);
    for (const cue of e.omitCues) {
      if (!p.cues.some((v) => v.id === cue) || omitted.has(cue))
        fail('EVENT_CUE');
      omitted.add(cue);
    }
  }
  const progress: CueProgress[] = p.cues.map((cue) => ({
    cueId: cue.id,
    delayTicks: cue.delay + (delays.get(cue.id) ?? 0),
    status: omitted.has(cue.id) ? 'omitted' : 'pending',
  }));
  const horizon = p.definition.durationTicks + Math.max(0, ...delays.values());
  integer(horizon, 1, 4200);
  return { value, progress, horizon, omitted: omitted.size };
}
function observeClock(c: GameContext, n: ExecutionState, clock?: EffectClock) {
  n.lastTick = c.tick;
  if (n.version === 'effect-state/2') n.clock = { ...clock! };
}
function validateState(
  c: GameContext,
  s: ExecutionState,
  p: PreparedEffect,
  clock?: EffectClock,
): ExecutionState {
  prepared(p);
  integer(c.tick, 0, MAX_TICK);
  const n = jsonCopy(s, STATE_BYTES);
  // State publication must not discover an immutable/accessor property only
  // after issuing SDK writes. Saved JSON is plain owned mutable data.
  if (
    Object.keys(s).some(
      (k) => Object.getOwnPropertyDescriptor(s, k)?.writable !== true,
    )
  )
    fail('STATE_IMMUTABLE');
  const stateKeys = [
    'version',
    'sourceHash',
    'bindingHash',
    'status',
    'sequence',
    'emitted',
    'omitted',
    'lastTick',
    'burstTicks',
    'voiceTicks',
    'lightTicks',
    'pending',
    'activeLights',
  ];
  if (n.version === 'effect-state/2')
    stateKeys.push('clockId', 'clock', 'lastDrain');
  else if (n.version !== 'effect-state/1') fail('STATE_VERSION');
  keys(n, stateKeys);
  if (n.version === 'effect-state/1' && clock !== undefined)
    fail('STATE_VERSION');
  if (n.sourceHash !== p.sourceHash || n.bindingHash !== p.binding.bindingHash)
    fail('STATE_STALE');
  if (n.status !== 'ready') fail('STATE_FAILED');
  for (const count of [n.sequence, n.emitted, n.omitted])
    integer(count, 0, Number.MAX_SAFE_INTEGER);
  integer(n.lastTick, -1, MAX_TICK);
  if (n.lastTick > c.tick) fail('TICK_REWIND');
  if (n.lastTick === -1 && (n.sequence || n.emitted || n.omitted))
    fail('STATE_INVALID');
  if (n.version === 'effect-state/2') validateClock(c, n, clock);
  function ticks(map: Record<string, number>, rows: Slot[]) {
    object(map);
    if (Object.keys(map).length > rows.length) fail('STATE_INVALID');
    for (const [key, tick] of Object.entries(map)) {
      if (!rows.some((r) => r.id === key)) fail('STATE_INVALID');
      integer(tick, 0, n.lastTick);
    }
  }
  ticks(n.burstTicks, p.binding.bursts);
  ticks(n.voiceTicks, p.binding.voices);
  ticks(n.lightTicks, p.binding.lights);
  list(n.pending, 64);
  list(n.activeLights, 4);
  let previous = 0,
    previousTick = -1,
    previousClock = -1;
  for (const q of n.pending) {
    const pendingKeys = [
      'sequence',
      'triggerTick',
      'position',
      'normal',
      'intensity',
    ];
    pendingKeys.push(
      ...(n.version === 'effect-state/2'
        ? ['triggerClockTick', 'progress']
        : ['nextCue']),
    );
    keys(q, pendingKeys);
    integer(q.sequence, previous + 1, n.sequence);
    previous = q.sequence;
    integer(
      q.triggerTick,
      0,
      Math.min(n.lastTick, MAX_TICK - p.definition.durationTicks - 1),
    );
    if (q.triggerTick < previousTick) fail('STATE_INVALID');
    if (n.version === 'effect-state/2') {
      validateProgress(q as Pending2, n, p);
      if (previousTick >= 0)
        clockSpan(
          previousTick,
          previousClock,
          q.triggerTick,
          (q as Pending2).triggerClockTick,
        );
      previousClock = (q as Pending2).triggerClockTick;
    } else integer((q as Pending).nextCue, 0, p.cues.length - 1);
    previousTick = q.triggerTick;
    event({ position: q.position, normal: q.normal, intensity: q.intensity });
    if (Math.abs(Math.hypot(q.normal.x, q.normal.y, q.normal.z) - 1) > 1e-6)
      fail('STATE_INVALID');
    if (
      n.version === 'effect-state/1' &&
      (q as Pending).nextCue > 0 &&
      q.triggerTick + p.cues[(q as Pending).nextCue - 1].delay > n.lastTick
    )
      fail('STATE_INVALID');
  }
  const active = new Set<string>();
  for (const l of n.activeLights) {
    keys(l, ['slotId', 'cue', 'sequence', 'startTick']);
    integer(l.cue, 0, p.cues.length - 1);
    integer(l.sequence, 1, n.sequence);
    integer(l.startTick, 0, Math.min(n.lastTick, MAX_TICK));
    const cue = p.cues[l.cue];
    if (
      cue.kind !== 'light' ||
      active.has(l.slotId) ||
      !p.binding.lights.some((s) => s.id === l.slotId && s.cueId === cue.id) ||
      !Object.hasOwn(n.lightTicks, l.slotId)
    )
      fail('STATE_INVALID');
    active.add(l.slotId);
  }
  if (p.definition.audio.length && typeof c.controlAudio !== 'function')
    fail('AUDIO_UNAVAILABLE');
  return n;
}
const vadd = (a: EffectVector, b: EffectVector): EffectVector => ({
  x: a.x + b.x,
  y: a.y + b.y,
  z: a.z + b.z,
});
function rotation(
  authored: EffectVector,
  normal: EffectVector,
  orient: boolean,
): EffectVector {
  if (!orient) return { ...authored };
  // Rnormal * (Rz * Ry * Rx); extract the same native Euler order.
  const x = (authored.x * Math.PI) / 180,
    y = (authored.y * Math.PI) / 180,
    z = (authored.z * Math.PI) / 180;
  const sx = Math.sin(x),
    cx = Math.cos(x),
    sy = Math.sin(y),
    cy = Math.cos(y),
    sz = Math.sin(z),
    cz = Math.cos(z);
  const a = [
    [cz * cy, cz * sy * sx - sz * cx, cz * sy * cx + sz * sx],
    [sz * cy, sz * sy * sx + cz * cx, sz * sy * cx - cz * sx],
    [-sy, cy * sx, cy * cx],
  ];
  const nx = Math.asin(Math.max(-1, Math.min(1, normal.z))),
    nz = -Math.atan2(normal.x, normal.y);
  const snx = Math.sin(nx),
    cnx = Math.cos(nx),
    snz = Math.sin(nz),
    cnz = Math.cos(nz);
  const b = [
    [cnz, -snz * cnx, snz * snx],
    [snz, cnz * cnx, -cnz * snx],
    [0, snx, cnx],
  ];
  const m = b.map((row) =>
    a[0].map((_, col) =>
      row.reduce((sum, value, k) => sum + value * a[k][col], 0),
    ),
  );
  const ry = Math.asin(Math.max(-1, Math.min(1, -m[2][0]))),
    regular = Math.abs(Math.cos(ry)) > 1e-7;
  return {
    x: ((regular ? Math.atan2(m[2][1], m[2][2]) : 0) * 180) / Math.PI,
    y: (ry * 180) / Math.PI,
    z:
      ((regular
        ? Math.atan2(m[1][0], m[0][0])
        : Math.atan2(-m[0][1], m[1][1])) *
        180) /
      Math.PI,
  };
}
type AudioCommand = Parameters<NonNullable<GameContext['controlAudio']>>[0];
type Plan = {
  state: ExecutionState;
  writes: WriteRequest[];
  audio: AudioCommand[];
};
function write(
  plan: Plan,
  slot: Slot,
  component: string,
  pointer: string,
  value: unknown,
) {
  plan.writes.push({
    object: slot.object as SemanticId,
    component: component as SemanticId,
    pointer,
    value: value as Json,
  });
}
function oldest<T extends Slot>(
  rows: T[],
  cueId: string,
  ticks: Record<string, number>,
  tick: number,
): T | undefined {
  let result: T | undefined,
    min = Infinity;
  for (const row of rows) {
    const last = ticks[row.id] ?? -1;
    if (row.cueId === cueId && last !== tick && last < min) {
      result = row;
      min = last;
    }
  }
  return result;
}
function curve(v: EffectVector, phase: number) {
  return phase < 0.5
    ? v.x + (v.y - v.x) * phase * 2
    : v.y + (v.z - v.y) * (phase - 0.5) * 2;
}
function dueRuntimeTick(
  c: GameContext,
  n: EffectState2,
  q: Pending2,
  due: number,
  clock: EffectClock,
): number {
  if (due === clock.tick) return c.tick;
  const anchor =
    n.lastDrain && n.lastDrain.runtimeTick > q.triggerTick
      ? n.lastDrain
      : { runtimeTick: q.triggerTick, clockTick: q.triggerClockTick };
  if (
    due < anchor.clockTick ||
    clock.tick - anchor.clockTick !== c.tick - anchor.runtimeTick
  )
    fail('CLOCK_MAPPING_AMBIGUOUS');
  const runtime = c.tick - (clock.tick - due);
  integer(runtime, 0, MAX_TICK - 1);
  return runtime;
}
function drain(
  c: GameContext,
  n: ExecutionState,
  p: PreparedEffect,
  clock?: EffectClock,
): Plan {
  const plan: Plan = { state: n, writes: [], audio: [] };
  const due: { q: Pending | Pending2; cue: number; tick: number }[] = [];
  const now = n.version === 'effect-state/2' ? clock!.tick : c.tick;
  if (n.version === 'effect-state/1') {
    for (const q of n.pending)
      for (let i = q.nextCue; i < p.cues.length; i++) {
        const tick = q.triggerTick + p.cues[i].delay;
        if (tick > now) break;
        due.push({ q, cue: i, tick });
      }
  } else if (!clock!.paused) {
    for (const q of n.pending)
      q.progress.forEach((v, i) => {
        const tick = q.triggerClockTick + v.delayTicks;
        if (v.status === 'pending' && tick <= now)
          due.push({ q, cue: i, tick });
      });
  }
  due.sort(
    (a, b) =>
      a.tick - b.tick ||
      a.q.sequence - b.q.sequence ||
      p.cues[a.cue].order - p.cues[b.cue].order,
  );
  for (const entry of due) {
    const { q } = entry,
      cue = p.cues[entry.cue];
    const q2 = q as Pending2;
    if (n.version === 'effect-state/1') (q as Pending).nextCue++;
    else q2.progress[entry.cue].status = 'omitted';
    const expiry =
      n.version === 'effect-state/1'
        ? q.triggerTick + p.definition.durationTicks
        : q2.triggerClockTick + eventHorizon(q2, p);
    if (
      now >= expiry ||
      (n.version === 'effect-state/2' &&
        ((cue.kind === 'burst' &&
          now >=
            entry.tick +
              (
                p.definition.layers[cue.index].burst as {
                  durationTicks: number;
                }
              ).durationTicks) ||
          (cue.kind === 'light' &&
            now >= entry.tick + p.definition.lights[cue.index].durationTicks)))
    ) {
      n.omitted++;
      continue;
    }
    // A voice is emitted only exactly on its semantic due Tick. Its SDK
    // delivery still occurs on the real callback Tick, never a forged context.
    if (cue.kind === 'voice' && entry.tick !== now) {
      n.omitted++;
      continue;
    }
    const tick =
      n.version === 'effect-state/1'
        ? entry.tick
        : cue.kind === 'voice'
          ? c.tick
          : dueRuntimeTick(c, n, q2, entry.tick, clock!);
    if (cue.kind === 'burst') {
      const l = p.definition.layers[cue.index],
        slot = oldest(p.binding.bursts, cue.id, n.burstTicks, c.tick);
      if (!slot) {
        n.omitted++;
        continue;
      }
      n.burstTicks[slot.id] = c.tick;
      const position = vadd(
        vadd(q.position, {
          x: q.normal.x * 0.035,
          y: q.normal.y * 0.035,
          z: q.normal.z * 0.035,
        }),
        l.offset,
      );
      const factor = Math.min(1.6, q.intensity),
        scale = {
          x: l.scale.x * factor,
          y: l.scale.y * factor,
          z: l.scale.z * factor,
        };
      write(plan, slot, slot.transform, '', {
        position,
        rotation: rotation(l.rotation, q.normal, l.orientToNormal),
        scale,
      });
      write(
        plan,
        slot,
        slot.burst,
        '/seed',
        (Math.imul(q.triggerTick, 1664525) +
          Math.imul(q.sequence, 1013904223) +
          cue.order) >>>
          0,
      );
      write(plan, slot, slot.burst, '/startTick', tick + 1);
      n.emitted++;
    } else if (cue.kind === 'voice') {
      const a = p.definition.audio[cue.index],
        slot = oldest(p.binding.voices, cue.id, n.voiceTicks, c.tick);
      if (!slot) {
        n.omitted++;
        continue;
      }
      n.voiceTicks[slot.id] = c.tick;
      write(plan, slot, slot.emitter, '/position', q.position);
      plan.audio.push({
        voice: slot.voice as SemanticId,
        control: {
          op: 'play',
          clip: a.clipResourceId as SemanticId,
          looping: false,
        },
      });
      n.emitted++;
    } else {
      const l = p.definition.lights[cue.index],
        slot = oldest(p.binding.lights, cue.id, n.lightTicks, c.tick);
      if (!slot || c.tick >= tick + l.durationTicks) {
        n.omitted++;
        continue;
      }
      n.lightTicks[slot.id] = c.tick;
      write(
        plan,
        slot,
        slot.transform,
        '/position',
        vadd(q.position, l.offset),
      );
      n.activeLights = n.activeLights.filter((a) => a.slotId !== slot.id);
      n.activeLights.push({
        slotId: slot.id,
        cue: entry.cue,
        sequence: q.sequence,
        startTick: tick,
      });
      n.emitted++;
    }
    if (n.version === 'effect-state/2')
      q2.progress[entry.cue].status = 'issued';
  }
  if (n.version === 'effect-state/1')
    n.pending = n.pending.filter((q) => q.nextCue < p.cues.length);
  else
    n.pending = n.pending.filter((q) =>
      q.progress.some((v) => v.status === 'pending'),
    );
  for (const a of n.activeLights) {
    const l = p.definition.lights[p.cues[a.cue].index],
      slot = p.binding.lights.find((s) => s.id === a.slotId)!;
    const age = c.tick - a.startTick;
    write(
      plan,
      slot,
      slot.light,
      '/intensity',
      age >= l.durationTicks
        ? 0
        : l.light.intensity * curve(l.intensityCurve, age / l.durationTicks),
    );
  }
  n.activeLights = n.activeLights.filter(
    (a) =>
      c.tick <
      a.startTick + p.definition.lights[p.cues[a.cue].index].durationTicks,
  );
  observeClock(c, n, clock);
  if (n.version === 'effect-state/2')
    n.lastDrain = { runtimeTick: c.tick, clockTick: clock!.tick };
  return plan;
}
function apply(
  c: GameContext,
  s: ExecutionState,
  p: PreparedEffect,
  plan: Plan,
) {
  // Validate the entire next state and finite JSON plan before the first write.
  validateState(
    c,
    plan.state,
    p,
    plan.state.version === 'effect-state/2' ? plan.state.clock! : undefined,
  );
  if (plan.writes.length > 256 || plan.audio.length > 256) fail('BUDGET');
  jsonCopy(plan.writes, 64 * 1024);
  jsonCopy(plan.audio, 64 * 1024);
  if (plan.writes.length && typeof c.writeBatch !== 'function')
    fail('WRITE_BATCH_UNAVAILABLE');
  if (plan.audio.length && typeof c.controlAudio !== 'function')
    fail('AUDIO_UNAVAILABLE');
  try {
    if (plan.writes.length) c.writeBatch(plan.writes);
    for (const command of plan.audio) c.controlAudio!(command);
  } catch (error) {
    s.status = 'failed';
    throw error;
  }
  Object.assign(s, plan.state);
}
export function triggerEffect(
  c: GameContext,
  s: EffectState,
  p: PreparedEffect,
  input: EffectEvent,
): number | null;
export function triggerEffect(
  c: GameContext,
  s: EffectState2,
  p: PreparedEffect,
  input: EffectEvent2,
  clock: EffectClock,
): number | null;
export function triggerEffect(
  c: GameContext,
  s: ExecutionState,
  p: PreparedEffect,
  input: EffectEvent | EffectEvent2,
  clock?: EffectClock,
): number | null {
  if (s.version === 'effect-state/2') {
    const { state, sequence } = enqueuePlan(
      c,
      s,
      p,
      input as EffectEvent2,
      clock!,
    );
    // Capacity admission still happens before dispatch. A rejected new event
    // must not strand already-due cues in this immediate-dispatch entry point.
    apply(c, s, p, drain(c, state, p, clock));
    return sequence;
  }
  const n = validateState(c, s, p, clock) as EffectState,
    e = event(input);
  if (c.tick > MAX_TICK - p.definition.durationTicks - 1) fail('TICK_RANGE');
  integer(n.sequence + 1, 1, Number.MAX_SAFE_INTEGER);
  const sequence = ++n.sequence;
  if (n.pending.length === 64) {
    n.omitted += p.cues.length;
    n.lastTick = c.tick;
    apply(c, s, p, { state: n, writes: [], audio: [] });
    return null;
  }
  n.pending.push({ sequence, triggerTick: c.tick, nextCue: 0, ...e });
  apply(c, s, p, drain(c, n, p));
  return sequence;
}
function enqueuePlan(
  c: GameContext,
  s: EffectState2,
  p: PreparedEffect,
  input: EffectEvent2,
  clock: EffectClock,
): { state: EffectState2; sequence: number | null } {
  if (s.version !== 'effect-state/2') fail('STATE_VERSION');
  const n = validateState(c, s, p, clock) as EffectState2;
  const e = progressFor(input, p);
  if (
    c.tick > MAX_TICK - e.horizon - 1 ||
    clock.tick > MAX_TICK - e.horizon - 1
  )
    fail('TICK_RANGE');
  integer(n.sequence + 1, 1, Number.MAX_SAFE_INTEGER);
  const sequence = ++n.sequence;
  observeClock(c, n, clock);
  if (n.pending.length === 64) {
    n.omitted += p.cues.length;
    return { state: n, sequence: null };
  }
  n.omitted += e.omitted;
  if (e.progress.some((v) => v.status === 'pending'))
    n.pending.push({
      sequence,
      triggerTick: c.tick,
      triggerClockTick: clock.tick,
      progress: e.progress,
      ...e.value,
    });
  return { state: n, sequence };
}
/** Capture without dispatch. Admission can precede draining existing due work. */
export function enqueueEffect(
  c: GameContext,
  s: EffectState2,
  p: PreparedEffect,
  input: EffectEvent2,
  clock: EffectClock,
): number | null {
  const { state, sequence } = enqueuePlan(c, s, p, input, clock);
  apply(c, s, p, { state, writes: [], audio: [] });
  return sequence;
}
export function advanceEffect(
  c: GameContext,
  s: EffectState,
  p: PreparedEffect,
): void;
export function advanceEffect(
  c: GameContext,
  s: EffectState2,
  p: PreparedEffect,
  clock: EffectClock,
): void;
export function advanceEffect(
  c: GameContext,
  s: ExecutionState,
  p: PreparedEffect,
  clock?: EffectClock,
): void {
  const n = validateState(c, s, p, clock);
  apply(c, s, p, drain(c, n, p, clock));
}
/** Cancel only cues not yet issued; already active light/burst/audio continues. */
export function cancelEffect(
  c: GameContext,
  s: EffectState,
  p: PreparedEffect,
  sequence: number,
): boolean;
export function cancelEffect(
  c: GameContext,
  s: EffectState2,
  p: PreparedEffect,
  sequence: number,
  clock: EffectClock,
): boolean;
export function cancelEffect(
  c: GameContext,
  s: ExecutionState,
  p: PreparedEffect,
  sequence: number,
  clock?: EffectClock,
): boolean {
  const n = validateState(c, s, p, clock);
  integer(sequence, 1, n.sequence);
  const count = n.pending.length;
  if (n.version === 'effect-state/1')
    n.pending = n.pending.filter((q) => q.sequence !== sequence);
  else n.pending = n.pending.filter((q) => q.sequence !== sequence);
  observeClock(c, n, clock);
  apply(c, s, p, { state: n, writes: [], audio: [] });
  return n.pending.length !== count;
}
export function clearEffect(
  c: GameContext,
  s: EffectState,
  p: PreparedEffect,
): void;
export function clearEffect(
  c: GameContext,
  s: EffectState2,
  p: PreparedEffect,
  clock: EffectClock,
  policy?: EffectClearPolicy,
): void;
export function clearEffect(
  c: GameContext,
  s: ExecutionState,
  p: PreparedEffect,
  clock?: EffectClock,
  policy?: EffectClearPolicy,
): void {
  const n = validateState(c, s, p, clock),
    plan: Plan = { state: n, writes: [], audio: [] };
  if (n.version === 'effect-state/1' && policy !== undefined)
    fail('STATE_VERSION');
  const selection = clearPolicy(policy);
  if (selection.stopActive.includes('burst'))
    for (const slot of p.binding.bursts)
      write(plan, slot, slot.burst, '/startTick', -1);
  if (selection.stopActive.includes('light')) {
    for (const slot of p.binding.lights)
      write(plan, slot, slot.light, '/intensity', 0);
    n.activeLights = [];
  }
  if (selection.stopActive.includes('voice'))
    for (const slot of p.binding.voices)
      plan.audio.push({
        voice: slot.voice as SemanticId,
        control: { op: 'stop' },
      });
  if (n.version === 'effect-state/1') n.pending = [];
  else {
    for (const q of n.pending)
      q.progress.forEach((v, i) => {
        if (
          v.status === 'pending' &&
          selection.cancelPending.includes(p.cues[i].kind)
        )
          v.status = 'cancelled';
      });
    n.pending = n.pending.filter((q) =>
      q.progress.some((v) => v.status === 'pending'),
    );
  }
  observeClock(c, n, clock);
  // Keep per-Tick exclusivity even across clear + trigger in the same callback.
  apply(c, s, p, plan);
}
function clearPolicy(input?: EffectClearPolicy): EffectClearPolicy {
  const all: EffectKind[] = ['burst', 'voice', 'light'];
  if (input === undefined) return { cancelPending: all, stopActive: all };
  const value = jsonCopy(input, 1024);
  keys(value, ['cancelPending', 'stopActive']);
  for (const kinds of [value.cancelPending, value.stopActive]) {
    list(kinds, 3);
    if (
      new Set(kinds).size !== kinds.length ||
      kinds.some((k) => !all.includes(k))
    )
      fail('CLEAR_POLICY');
  }
  return value;
}
/** Bounded semantic query; does not drain, sample a new anchor or publish state. */
export function pendingEffectCues(
  c: GameContext,
  s: EffectState2,
  p: PreparedEffect,
  clock: EffectClock,
  kind: EffectKind,
): number {
  if (s.version !== 'effect-state/2') fail('STATE_VERSION');
  if (!['burst', 'voice', 'light'].includes(kind)) fail('CUE_KIND');
  const n = validateState(c, s, p, clock) as EffectState2;
  return n.pending.reduce(
    (sum, q) =>
      sum +
      q.progress.reduce(
        (count, v, i) =>
          count + (v.status === 'pending' && p.cues[i].kind === kind ? 1 : 0),
        0,
      ),
    0,
  );
}
