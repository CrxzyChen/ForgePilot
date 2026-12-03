/** Optional Game SDK 2 value recipe. Consume committed motion, never input intent.
 * The caller owns movement, effectState, ordered SDK calls and persistence.
 * Keys below are normalized JSON identities, not cryptographic hashes computed
 * by the guest. Effect hashes must come from the explicitly applied effect.
 */
export type FootstepVector = { x: number; y: number; z: number };
export type FootstepTransform = { object: string; component: string };
export type FootstepDefinition = {
  version: 'footsteps/1';
  body: string;
  transform: FootstepTransform;
  effectSourceHash: string;
  effectBindingHash: string;
  distancePerStep: number;
  maxDistancePerTick: number;
  continuityTolerance: number;
  /** Nonnegative distance below the actor center. */
  footHeight: number;
  sideOffset: number;
};
export type FootstepSample = {
  tick: number;
  body: string;
  transform: FootstepTransform;
  position: FootstepVector;
  /** Project these four fields from readCharacterMovement; omit collisions. */
  movement: {
    snapshotTick: number;
    translation: [number, number, number];
    grounded: boolean;
    slidingDownSlope: boolean;
  } | null;
};
export type FootstepState = {
  version: 'footstep-state/1';
  definitionKey: string;
  lastTick: number | null;
  lastPosition: FootstepVector | null;
  lastSampleKey: string | null;
  wasGrounded: boolean;
  distanceRemainder: number;
  stepSequence: number;
};
export type FootstepEvent = {
  sequence: number;
  tick: number;
  side: 'left' | 'right';
  position: FootstepVector;
  normal: FootstepVector;
};
export type FootstepReason =
  | 'initial'
  | 'duplicate'
  | 'rewind'
  | 'gap'
  | 'missing'
  | 'airborne'
  | 'sliding'
  | 'regrounded'
  | 'oversized'
  | 'discontinuous'
  | 'idle'
  | 'accumulating'
  | 'step';
export type PreparedFootsteps = Readonly<{
  definition: FootstepDefinition;
  definitionKey: string;
}>;

const owners = new WeakSet<object>();
const MAX_TICK = 2147483646;
const MAX_KEY = 2048;
const MAX_STATE = 8192;
const IDLE_DISTANCE = 0.0001;
function fail(code: string): never {
  throw Error('FOOTSTEPS_' + code);
}
function keys(value: unknown, names: readonly string[]) {
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    ![Object.prototype, null].includes(Object.getPrototypeOf(value))
  )
    fail('DATA_INVALID');
  const own = Reflect.ownKeys(value);
  if (
    own.length !== names.length ||
    own.some((k) => typeof k !== 'string' || !names.includes(k))
  )
    fail('DATA_INVALID');
  for (const name of names) {
    const d = Object.getOwnPropertyDescriptor(value, name);
    if (!d || !('value' in d) || !d.enumerable) fail('DATA_INVALID');
  }
}
function finite(value: unknown, low: number, high: number): number {
  if (
    typeof value !== 'number' ||
    !Number.isFinite(value) ||
    value < low ||
    value > high
  )
    fail('NUMBER_INVALID');
  return value === 0 ? 0 : value;
}
function integer(value: unknown, low = 0, high = MAX_TICK): number {
  const n = finite(value, low, high);
  if (!Number.isSafeInteger(n)) fail('NUMBER_INVALID');
  return n;
}
function semantic(value: unknown): string {
  if (
    typeof value !== 'string' ||
    value.length > 160 ||
    !/^[a-z][a-z0-9_-]*:[a-z0-9][a-z0-9_./-]*$/.test(value)
  )
    fail('IDENTITY_INVALID');
  return value;
}
function digest(value: unknown): string {
  if (typeof value !== 'string' || !/^[a-f0-9]{64}$/.test(value))
    fail('IDENTITY_INVALID');
  return value;
}
function boolean(value: unknown): boolean {
  if (typeof value !== 'boolean') fail('DATA_INVALID');
  return value;
}
function vector(value: FootstepVector): FootstepVector {
  keys(value, ['x', 'y', 'z']);
  return {
    x: finite(value.x, -1e6, 1e6),
    y: finite(value.y, -1e6, 1e6),
    z: finite(value.z, -1e6, 1e6),
  };
}
function transform(value: FootstepTransform): FootstepTransform {
  keys(value, ['object', 'component']);
  return {
    object: semantic(value.object),
    component: semantic(value.component),
  };
}
function key(value: unknown, limit = MAX_KEY): string {
  // Every accepted value contains ASCII IDs, finite numbers and fixed fields.
  // Thus string length also bounds UTF-8 bytes, without a host TextEncoder.
  const text = JSON.stringify(value);
  if (text.length > limit) fail('BUDGET');
  return text;
}
function prepared(value: PreparedFootsteps) {
  if (!value || !owners.has(value)) fail('PREPARED_REQUIRED');
}
export function prepareFootsteps(value: FootstepDefinition): PreparedFootsteps {
  keys(value, [
    'version',
    'body',
    'transform',
    'effectSourceHash',
    'effectBindingHash',
    'distancePerStep',
    'maxDistancePerTick',
    'continuityTolerance',
    'footHeight',
    'sideOffset',
  ]);
  if (value.version !== 'footsteps/1') fail('VERSION');
  const distancePerStep = finite(value.distancePerStep, 0.05, 4);
  const maxDistancePerTick = finite(
    value.maxDistancePerTick,
    IDLE_DISTANCE,
    distancePerStep,
  );
  const continuityTolerance = finite(
    value.continuityTolerance,
    0,
    Math.min(0.01, maxDistancePerTick / 4),
  );
  const definition: FootstepDefinition = {
    version: 'footsteps/1',
    body: semantic(value.body),
    transform: transform(value.transform),
    effectSourceHash: digest(value.effectSourceHash),
    effectBindingHash: digest(value.effectBindingHash),
    distancePerStep,
    maxDistancePerTick,
    continuityTolerance,
    footHeight: finite(value.footHeight, 0, 4),
    sideOffset: finite(value.sideOffset, 0, 1),
  };
  const definitionKey = key(definition);
  Object.freeze(definition.transform);
  Object.freeze(definition);
  const result = Object.freeze({ definition, definitionKey });
  owners.add(result);
  return result;
}
export function footstepState(p: PreparedFootsteps): FootstepState {
  prepared(p);
  return {
    version: 'footstep-state/1',
    definitionKey: p.definitionKey,
    lastTick: null,
    lastPosition: null,
    lastSampleKey: null,
    wasGrounded: false,
    distanceRemainder: 0,
    stepSequence: 0,
  };
}
function sample(p: PreparedFootsteps, value: FootstepSample): FootstepSample {
  keys(value, ['tick', 'body', 'transform', 'position', 'movement']);
  const t = transform(value.transform);
  if (
    value.body !== p.definition.body ||
    t.object !== p.definition.transform.object ||
    t.component !== p.definition.transform.component
  )
    fail('SAMPLE_IDENTITY');
  const result: FootstepSample = {
    tick: integer(value.tick),
    body: p.definition.body,
    transform: t,
    position: vector(value.position),
    movement: null,
  };
  if (value.movement !== null) {
    const m = value.movement;
    keys(m, ['snapshotTick', 'translation', 'grounded', 'slidingDownSlope']);
    if (integer(m.snapshotTick) !== result.tick) fail('SNAPSHOT_TICK');
    if (
      !Array.isArray(m.translation) ||
      m.translation.length !== 3 ||
      Reflect.ownKeys(m.translation).length !== 4 ||
      Object.keys(m.translation).join(',') !== '0,1,2'
    )
      fail('DATA_INVALID');
    result.movement = {
      snapshotTick: result.tick,
      translation: [
        finite(m.translation[0], -1e6, 1e6),
        finite(m.translation[1], -1e6, 1e6),
        finite(m.translation[2], -1e6, 1e6),
      ],
      grounded: boolean(m.grounded),
      slidingDownSlope: boolean(m.slidingDownSlope),
    };
  }
  return result;
}
const grounded = (s: FootstepSample) =>
  !!s.movement?.grounded && !s.movement.slidingDownSlope;
function state(p: PreparedFootsteps, value: FootstepState): FootstepState {
  keys(value, [
    'version',
    'definitionKey',
    'lastTick',
    'lastPosition',
    'lastSampleKey',
    'wasGrounded',
    'distanceRemainder',
    'stepSequence',
  ]);
  if (value.version !== 'footstep-state/1') fail('STATE_VERSION');
  if (value.definitionKey !== p.definitionKey) fail('STATE_IDENTITY');
  const result: FootstepState = {
    version: 'footstep-state/1',
    definitionKey: p.definitionKey,
    lastTick: value.lastTick === null ? null : integer(value.lastTick),
    lastPosition:
      value.lastPosition === null ? null : vector(value.lastPosition),
    lastSampleKey: value.lastSampleKey,
    wasGrounded: boolean(value.wasGrounded),
    distanceRemainder: finite(
      value.distanceRemainder,
      0,
      p.definition.distancePerStep,
    ),
    stepSequence: integer(value.stepSequence),
  };
  if (result.distanceRemainder >= p.definition.distancePerStep)
    fail('STATE_INVALID');
  if (result.lastTick === null) {
    if (
      result.lastPosition !== null ||
      result.lastSampleKey !== null ||
      result.wasGrounded ||
      result.distanceRemainder ||
      result.stepSequence
    )
      fail('STATE_INVALID');
  } else {
    if (
      result.lastPosition === null ||
      typeof result.lastSampleKey !== 'string' ||
      result.lastSampleKey.length > MAX_KEY
    )
      fail('STATE_INVALID');
    let previous: FootstepSample;
    try {
      previous = sample(p, JSON.parse(result.lastSampleKey));
    } catch {
      fail('STATE_INVALID');
    }
    if (
      key(previous) !== result.lastSampleKey ||
      previous.tick !== result.lastTick ||
      key(previous.position) !== key(result.lastPosition) ||
      grounded(previous) !== result.wasGrounded ||
      (!result.wasGrounded && result.distanceRemainder !== 0)
    )
      fail('STATE_INVALID');
    if (
      previous.movement &&
      Math.hypot(
        previous.movement.translation[0],
        previous.movement.translation[2],
      ) <= IDLE_DISTANCE &&
      result.distanceRemainder !== 0
    )
      fail('STATE_INVALID');
  }
  key(result, MAX_STATE);
  return result;
}
export function advanceFootsteps(
  p: PreparedFootsteps,
  previous: FootstepState,
  value: FootstepSample,
): {
  state: FootstepState;
  event: FootstepEvent | null;
  reason: FootstepReason;
} {
  prepared(p);
  const old = state(p, previous),
    current = sample(p, value),
    sampleKey = key(current);
  if (old.lastTick === current.tick) {
    if (old.lastSampleKey !== sampleKey) fail('DUPLICATE_CHANGED');
    return { state: old, event: null, reason: 'duplicate' };
  }
  const next: FootstepState = {
    ...old,
    lastTick: current.tick,
    lastPosition: { ...current.position },
    lastSampleKey: sampleKey,
    wasGrounded: grounded(current),
    distanceRemainder: 0,
  };
  const done = (reason: FootstepReason, event: FootstepEvent | null = null) => {
    key(next, MAX_STATE);
    return { state: next, event, reason };
  };
  if (old.lastTick === null) return done('initial');
  if (current.tick < old.lastTick) return done('rewind');
  if (current.tick !== old.lastTick + 1) return done('gap');
  const m = current.movement;
  if (!m) return done('missing');
  if (!m.grounded) return done('airborne');
  if (m.slidingDownSlope) return done('sliding');
  if (!old.wasGrounded) return done('regrounded');
  const delta = [
    current.position.x - old.lastPosition!.x,
    current.position.y - old.lastPosition!.y,
    current.position.z - old.lastPosition!.z,
  ];
  const d = p.definition;
  // Account only for finite-coordinate subtraction/norm roundoff, independently
  // of the authored tolerance. For example 1.00001-.75001 can exceed .25 by an
  // ulp. The corrected translation itself must still fit its own numeric bound.
  const positionRoundoff =
    8 *
    Number.EPSILON *
    Math.max(
      1,
      Math.abs(current.position.x),
      Math.abs(current.position.y),
      Math.abs(current.position.z),
      Math.abs(old.lastPosition!.x),
      Math.abs(old.lastPosition!.y),
      Math.abs(old.lastPosition!.z),
    );
  const movementDistance = Math.hypot(...m.translation);
  const movementRoundoff =
    4 * Number.EPSILON * Math.max(d.maxDistancePerTick, movementDistance);
  // Upper bounds are checked before continuity tolerance; tolerance cannot hide teleportation.
  if (
    Math.hypot(...delta) > d.maxDistancePerTick + positionRoundoff ||
    movementDistance > d.maxDistancePerTick + movementRoundoff
  )
    return done('oversized');
  if (
    Math.hypot(...delta.map((v, i) => v - m.translation[i])) >
    d.continuityTolerance + positionRoundoff
  )
    return done('discontinuous');
  const correctedDistance = Math.hypot(m.translation[0], m.translation[2]);
  const positionDistance = Math.hypot(delta[0], delta[2]);
  if (correctedDistance <= IDLE_DISTANCE || positionDistance <= IDLE_DISTANCE)
    return done('idle');
  // Both observations must support travel. Only subtraction/norm machine
  // roundoff may normalize the position distance, never authored tolerance.
  const normalizedPositionDistance =
    Math.abs(positionDistance - correctedDistance) <= positionRoundoff
      ? correctedDistance
      : positionDistance;
  const distance = Math.min(correctedDistance, normalizedPositionDistance);
  const total =
    old.distanceRemainder + Math.min(distance, d.maxDistancePerTick);
  if (total < d.distancePerStep) {
    next.distanceRemainder = total;
    return done('accumulating');
  }
  if (old.stepSequence === MAX_TICK) fail('SEQUENCE_LIMIT');
  next.stepSequence++;
  // At most one crossing. Modulo keeps the residual below stride even if the
  // final floating-point addition rounds its strict <2*stride bound upward.
  next.distanceRemainder = (total - d.distancePerStep) % d.distancePerStep;
  const side = next.stepSequence % 2 ? 'left' : 'right';
  const sign = side === 'left' ? -1 : 1;
  // Right is direction cross world-up; no skeleton/socket or contact claim.
  const position = vector({
    x:
      current.position.x -
      (sign * d.sideOffset * m.translation[2]) / correctedDistance,
    y: current.position.y - d.footHeight,
    z:
      current.position.z +
      (sign * d.sideOffset * m.translation[0]) / correctedDistance,
  });
  return done('step', {
    sequence: next.stepSequence,
    tick: current.tick,
    side,
    position,
    normal: { x: 0, y: 1, z: 0 },
  });
}
