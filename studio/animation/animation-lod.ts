import type { AnimationSource, AnimationPose } from '../contracts/animation-source.ts';
import type { AnimationInstance } from '../contracts/animation-bindings.ts';
import { sampleAnimationInstance } from './animation-instance-sampling.ts';
import { animationWorldMatrices } from '../engine-math/animation-math.ts';

export type AnimationLodPolicy = {
  schemaVersion: '1.0.0';
  id: string;
  levels: { id: string; minimumDistance: number; sampleEveryTicks: number }[];
};
export const ANIMATION_LOD_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['schemaVersion', 'id', 'levels'],
  properties: {
    schemaVersion: { const: '1.0.0' },
    id: {
      type: 'string',
      pattern: '^animation-lod:[a-z0-9][a-z0-9_./-]*$',
      maxLength: 160,
    },
    levels: {
      type: 'array',
      minItems: 1,
      maxItems: 16,
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['id', 'minimumDistance', 'sampleEveryTicks'],
        properties: {
          id: {
            type: 'string',
            pattern: '^lod-level:[a-z0-9][a-z0-9_./-]*$',
            maxLength: 160,
          },
          minimumDistance: { type: 'number', minimum: 0, maximum: 1e9 },
          sampleEveryTicks: { type: 'integer', minimum: 1, maximum: 120 },
        },
      },
    },
  },
} as const;

/** Policy shape is admitted by the public schema; semantic order is shared with render clients. */
export function selectAnimationLod(
  policy: AnimationLodPolicy,
  distance: number,
) {
  if (!Number.isFinite(distance) || distance < 0 || distance > 1e9)
    throw new Error('ANIMATION_LOD_DISTANCE: out of range');
  if (
    policy.schemaVersion !== '1.0.0' ||
    policy.id.length > 160 ||
    !/^animation-lod:[a-z0-9][a-z0-9_./-]*$/.test(policy.id) ||
    policy.levels.length < 1 ||
    policy.levels.length > 16 ||
    policy.levels[0].minimumDistance !== 0 ||
    policy.levels[0].sampleEveryTicks !== 1
  )
    throw new Error(
      'ANIMATION_LOD_POLICY: first level must start at zero with full-rate sampling',
    );
  const ids = new Set<string>();
  for (let i = 0; i < policy.levels.length; i++) {
    const l = policy.levels[i],
      previous = policy.levels[i - 1];
    if (
      ids.has(l.id) ||
      l.id.length > 160 ||
      !/^lod-level:[a-z0-9][a-z0-9_./-]*$/.test(l.id) ||
      !Number.isFinite(l.minimumDistance) ||
      l.minimumDistance < 0 ||
      l.minimumDistance > 1e9 ||
      !Number.isSafeInteger(l.sampleEveryTicks) ||
      l.sampleEveryTicks < 1 ||
      l.sampleEveryTicks > 120 ||
      (previous &&
        (l.minimumDistance <= previous.minimumDistance ||
          l.sampleEveryTicks < previous.sampleEveryTicks))
    )
      throw new Error(
        'ANIMATION_LOD_POLICY: duplicate IDs, invalid or nonmonotonic levels',
      );
    ids.add(l.id);
  }
  return { ...policy.levels.findLast((l) => distance >= l.minimumDistance)! };
}

/** Cheap presentation schedule; does not sample any poses or mutate playback. */
export function animationLodSchedule(
  state: AnimationInstance,
  tick: number,
  policy: AnimationLodPolicy,
  distance: number,
) {
  const level = selectAnimationLod(policy, distance);
  if (!Number.isSafeInteger(tick) || tick < state.anchorTick)
    throw new Error('ANIMATION_LOD_TICK: invalid tick or precedes anchor');
  const sampledTick =
    state.playing && state.speed.numerator !== 0
      ? state.anchorTick +
        Math.floor((tick - state.anchorTick) / level.sampleEveryTicks) *
          level.sampleEveryTicks
      : tick;
  return {
    policyId: policy.id,
    level,
    simulationTick: tick,
    sampledSimulationTick: sampledTick,
    heldTicks: tick - sampledTick,
  };
}

/** Read-only diagnostics; authoritative playback, events and root motion retain tick. */
export function sampleAnimationLod(
  source: AnimationSource,
  state: AnimationInstance,
  tick: number,
  policy: AnimationLodPolicy,
  distance: number,
) {
  const schedule = animationLodSchedule(state, tick, policy, distance),
    sampledTick = schedule.sampledSimulationTick;
  const exact = sampleAnimationInstance(source, state, tick);
  const sample =
    sampledTick === tick
      ? structuredClone(exact)
      : sampleAnimationInstance(source, state, sampledTick);
  const before = new Map(exact.poses.map((p) => [p.id, p.pose])),
    after = new Map(sample.poses.map((p) => [p.id, p.pose]));
  const maxima = {
    translation: { error: 0, targetId: null as string | null },
    rotationRadians: { error: 0, targetId: null as string | null },
    scale: { error: 0, targetId: null as string | null },
    worldOrigin: { error: 0, targetId: null as string | null },
  };
  const record = (
    field: keyof typeof maxima,
    error: number,
    targetId: string,
  ) => {
    if (error > maxima[field].error) maxima[field] = { error, targetId };
  };
  for (const [id, a] of before) {
    const b = after.get(id)!;
    for (const p of ['translation', 'scale'] as const)
      record(p, Math.hypot(...a[p].map((v, i) => v - b[p][i])), id);
    const na = Math.hypot(...a.rotation),
      nb = Math.hypot(...b.rotation),
      sign =
        a.rotation.reduce((n, v, i) => n + v * b.rotation[i], 0) < 0 ? -1 : 1;
    record(
      'rotationRadians',
      4 *
        Math.asin(
          Math.min(
            1,
            Math.hypot(
              ...a.rotation.map((v, i) => v / na - (sign * b.rotation[i]) / nb),
            ) / 2,
          ),
        ),
      id,
    );
  }
  for (const nodes of [source.nodes, ...source.skeletons.map((s) => s.bones)]) {
    const world = (poses: Map<string, AnimationPose>) =>
      animationWorldMatrices(nodes, poses);
    const a = world(before),
      b = world(after);
    for (const [id, m] of a)
      record(
        'worldOrigin',
        Math.hypot(
          m[12] - b.get(id)![12],
          m[13] - b.get(id)![13],
          m[14] - b.get(id)![14],
        ),
        id,
      );
  }
  return {
    ...schedule,
    exactSourceTick: exact.sourceTick,
    sample,
    errorReport: maxima,
    scope:
      'Measured pose/world-origin error at this tick, not a whole-clip or deformed-mesh bound. Visual hold only; does not advance or throttle gameplay events/root motion.',
  };
}
