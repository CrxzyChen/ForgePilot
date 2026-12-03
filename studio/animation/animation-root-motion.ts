import type { AnimationRootMotionTarget } from '../contracts/animation-bindings.ts';
export { constrainRootMotionTranslation } from './animation-root-motion-collision.js';
export { consumeAnimationRetargetRootMotion } from './animation-retarget-root-motion.ts';
export {
  consumeAnimationLayerRootMotion,
  rebaseAnimationLayerRootMotion,
} from './animation-layer-root-motion.ts';
import type { AnimationSource, AnimationQuaternion } from '../contracts/animation-source.ts';
import type { AnimationVector3 } from '../contracts/animation-bindings.ts';
import type { AnimationInstance } from '../contracts/animation-bindings.ts';
import { animationInstancePosition } from './animation-instance-sampling.ts';
import { sampleAnimationSourceTick } from './animation-sampler.ts';
import { sampleAnimationInstance } from './animation-instance-sampling.ts';
import type { AnimationCrossfade } from '../contracts/animation-bindings.ts';
import { sampleAnimationCrossfade } from './animation-crossfade.ts';
import { interpolateAnimationRotation } from './animation-sampler.ts';
import type { AnimationMachineState } from '../contracts/animation-bindings.ts';
import { sampleAnimationMachine } from './animation-state-machine.ts';
/** Rigid delta in the animated root's initial local frame. Scale stays in the pose. */
export type AnimationRootMotionDelta = {
  translation: AnimationVector3;
  rotation: AnimationQuaternion;
};
const identity = (): AnimationRootMotionDelta => ({
  translation: [0, 0, 0],
  rotation: [0, 0, 0, 1],
});
/** Blend motion velocities in actor coordinates, not absolute root positions.
 * Each fixed interval uses its midpoint fade weight; large requests replay the
 * same intervals so partitioning and checkpoint restore cannot change motion.
 * This primitive does not advance a machine or extract its rendered pose. */
export function sampleAnimationCrossfadeRootMotion(
  source: AnimationSource,
  transition: AnimationCrossfade,
  target: AnimationRootMotionTarget,
  fromTick: number,
  toTick: number,
): AnimationRootMotionDelta {
  if (
    !Number.isSafeInteger(fromTick) ||
    !Number.isSafeInteger(toTick) ||
    fromTick < transition.startTick ||
    toTick < fromTick ||
    toTick - fromTick > 4096
  )
    throw new RangeError(
      'Root crossfade requires ordered fixed ticks within the 4096 interval budget.',
    );
  // Use the accepted fade's source, clock, version and time validation.
  sampleAnimationCrossfade(source, transition, fromTick);
  sampleAnimationCrossfade(source, transition, toTick);
  const delta = (state: AnimationInstance, from: number, to: number) =>
    consumeAnimationRootMotion(source, state, target, identity(), from, to)
      .actorDelta;
  delta(transition.from, fromTick, fromTick);
  delta(transition.to, fromTick, fromTick);
  let result = identity();
  for (let tick = fromTick; tick < toTick; tick++) {
    const weight =
      transition.durationTicks === 0
        ? 1
        : Math.min(
            1,
            (tick + 0.5 - transition.startTick) / transition.durationTicks,
          );
    const a = weight < 1 ? delta(transition.from, tick, tick + 1) : identity();
    const b = delta(transition.to, tick, tick + 1);
    result = composeAnimationRootMotion(result, {
      translation: a.translation.map(
        (v, i) => v + (b.translation[i] - v) * weight,
      ) as AnimationVector3,
      rotation: interpolateAnimationRotation(a.rotation, b.rotation, weight),
    });
  }
  return result;
}
/** Consume a checkpoint's next fixed interval before machine transition selection.
 * A zero interval samples the current checkpoint for rendering. The extracted
 * root uses the source rest frame across all clips, avoiding origin-offset pops.
 * Authoring enable/disable must separately rebase the actor to this rest frame. */
export function consumeAnimationMachineRootMotion(
  source: AnimationSource,
  state: AnimationMachineState,
  target: AnimationRootMotionTarget,
  actor: AnimationRootMotionDelta,
  toTick: number,
) {
  if (
    !Number.isSafeInteger(state.tick) ||
    state.tick < 0 ||
    !Number.isSafeInteger(toTick) ||
    (toTick !== state.tick && toTick !== state.tick + 1)
  )
    throw new RangeError(
      'Machine root motion requires its checkpoint or next fixed tick.',
    );
  const actorDelta = state.transition
    ? sampleAnimationCrossfadeRootMotion(
        source,
        state.transition.blend,
        target,
        state.tick,
        toTick,
      )
    : consumeAnimationRootMotion(
        source,
        state.playback,
        target,
        identity(),
        state.tick,
        toTick,
      ).actorDelta;
  const poses = sampleAnimationMachine(source, { ...state, tick: toTick });
  const rest = (
    target.kind === 'node'
      ? source.nodes
      : source.skeletons.flatMap((s) => s.bones)
  ).find((node) => node.id === target.id)!;
  const root = poses.find((p) => p.id === target.id && p.kind === target.kind)!;
  root.pose = {
    ...root.pose,
    translation: [...rest.pose.translation],
    rotation: [...rest.pose.rotation],
  };
  return {
    actor: composeAnimationRootMotion(actor, actorDelta),
    actorDelta,
    sample: { poses },
  };
}
function quaternion(q: number[]): AnimationQuaternion {
  const length = Math.hypot(...q);
  if (!Number.isFinite(length) || length < 1e-12)
    throw new RangeError('Invalid root motion rotation.');
  return q.map((v) => v / length) as AnimationQuaternion;
}
function rotate(q: AnimationQuaternion, v: AnimationVector3): AnimationVector3 {
  const [x, y, z, w] = q,
    [a, b, c] = v;
  const tx = 2 * (y * c - z * b),
    ty = 2 * (z * a - x * c),
    tz = 2 * (x * b - y * a);
  return [
    a + w * tx + y * tz - z * ty,
    b + w * ty + z * tx - x * tz,
    c + w * tz + x * ty - y * tx,
  ];
}
/** Composition order is a then b in a's local frame. */
export function composeAnimationRootMotion(
  a: AnimationRootMotionDelta,
  b: AnimationRootMotionDelta,
): AnimationRootMotionDelta {
  const aq = quaternion(a.rotation),
    bq = quaternion(b.rotation);
  const [x, y, z, w] = aq,
    [u, v, s, t] = bq;
  const offset = rotate(aq, b.translation);
  const translation = a.translation.map(
    (value, i) => value + offset[i],
  ) as AnimationVector3;
  if (!translation.every(Number.isFinite))
    throw new RangeError('Root motion translation overflow.');
  return {
    translation,
    rotation: quaternion([
      w * u + x * t + y * s - z * v,
      w * v - x * s + y * t + z * u,
      w * s + x * v - y * u + z * t,
      w * t - x * u - y * v - z * s,
    ]),
  };
}
export function inverseAnimationRootMotion(
  value: AnimationRootMotionDelta,
): AnimationRootMotionDelta {
  const [x, y, z, w] = quaternion(value.rotation);
  const rotation: AnimationQuaternion = [-x, -y, -z, w];
  return {
    rotation,
    translation: rotate(
      rotation,
      value.translation.map((v) => -v) as AnimationVector3,
    ),
  };
}
const inverse = inverseAnimationRootMotion;

/** Consume one admitted continuous interval on a rigid actor transform and
 * extract motion from a fresh local pose sample. The origin conjugation is
 * essential for roots with a nonzero initial translation/rotation. Callers must
 * persist the actor transform and consume each simulation interval only once.
 * Collision resolution and non-rigid actor transforms belong to the caller. */
export function consumeAnimationRootMotion(
  source: AnimationSource,
  state: AnimationInstance,
  target: AnimationRootMotionTarget,
  actor: AnimationRootMotionDelta,
  fromTick: number,
  toTick: number,
) {
  const rootDelta = sampleAnimationRootMotion(
    source,
    state,
    target,
    fromTick,
    toTick,
  );
  const initial = sampleAnimationSourceTick(
    source,
    state.clipId,
    0,
    false,
  ).poses.find((p) => p.id === target.id && p.kind === target.kind)!.pose;
  const origin: AnimationRootMotionDelta = {
    translation: initial.translation,
    rotation: initial.rotation,
  };
  const actorDelta = composeAnimationRootMotion(
    composeAnimationRootMotion(origin, rootDelta),
    inverse(origin),
  );
  const sample = sampleAnimationInstance(source, state, toTick);
  const extracted = sample.poses.find(
    (p) => p.id === target.id && p.kind === target.kind,
  )!;
  extracted.pose = {
    ...extracted.pose,
    translation: [...initial.translation],
    rotation: [...initial.rotation],
  };
  return {
    actor: composeAnimationRootMotion(actor, actorDelta),
    actorDelta,
    sample,
  };
}
function power(value: AnimationRootMotionDelta, count: number) {
  if (!Number.isSafeInteger(count) || count < 0)
    throw new RangeError('Root motion cycle precision.');
  let result = identity();
  while (count > 0) {
    if (count % 2 === 1) result = composeAnimationRootMotion(result, value);
    count = Math.floor(count / 2);
    if (count > 0) value = composeAnimationRootMotion(value, value);
  }
  return result;
}

/** Rebase the actor when extraction is switched at a saved playback pose.
 * Uses the visible wrapped pose, not accumulated historical loop displacement. */
export function rebaseAnimationRootMotion(
  source: AnimationSource,
  state: AnimationInstance,
  target: AnimationRootMotionTarget,
  actor: AnimationRootMotionDelta,
  tick: number,
  enabled: boolean,
): AnimationRootMotionDelta {
  sampleAnimationRootMotion(source, state, target, tick, tick);
  const initial = sampleAnimationSourceTick(
    source,
    state.clipId,
    0,
    false,
  ).poses.find((p) => p.id === target.id && p.kind === target.kind)!.pose;
  const current = sampleAnimationInstance(source, state, tick).poses.find(
    (p) => p.id === target.id && p.kind === target.kind,
  )!.pose;
  const delta = enabled
    ? composeAnimationRootMotion(current, inverse(initial))
    : composeAnimationRootMotion(initial, inverse(current));
  return composeAnimationRootMotion(actor, delta);
}
/** Toggle extraction at a saved machine checkpoint without changing world pose.
 * Machine roots use the common source rest frame, including during fades. */
export function rebaseAnimationMachineRootMotion(
  source: AnimationSource,
  state: AnimationMachineState,
  target: AnimationRootMotionTarget,
  actor: AnimationRootMotionDelta,
  enabled: boolean,
): AnimationRootMotionDelta {
  const extracted = consumeAnimationMachineRootMotion(
    source,
    state,
    target,
    identity(),
    state.tick,
  ).sample.poses.find(
    (p) => p.id === target.id && p.kind === target.kind,
  )!.pose;
  const current = sampleAnimationMachine(source, state).find(
    (p) => p.id === target.id && p.kind === target.kind,
  )!.pose;
  return composeAnimationRootMotion(
    actor,
    enabled
      ? composeAnimationRootMotion(current, inverse(extracted))
      : composeAnimationRootMotion(extracted, inverse(current)),
  );
}
/** Continuous clip interval; controls split intervals at their anchor. Looping
 * composes the full cycle transform, so turning clips follow a curved path.
 * No mutable accumulator is needed for save/restore. Consumers apply this once
 * to the actor and remove the extracted local root motion from the render pose.
 * Input source and playback must be admitted by their normal schema parsers. */
export function sampleAnimationRootMotion(
  source: AnimationSource,
  state: AnimationInstance,
  target: AnimationRootMotionTarget,
  fromTick: number,
  toTick: number,
): AnimationRootMotionDelta {
  if (
    !Number.isSafeInteger(fromTick) ||
    !Number.isSafeInteger(toTick) ||
    toTick < fromTick
  )
    throw new RangeError('Invalid root motion interval.');
  if (state.animationId !== source.animationId)
    throw new RangeError('Root motion source mismatch.');
  const candidates =
    target.kind === 'node'
      ? source.nodes
      : target.kind === 'bone'
        ? source.skeletons.flatMap((s) => s.bones)
        : [];
  const roots = candidates.filter((n) => n.id === target.id);
  if (roots.length !== 1 || roots[0].parentId !== null)
    throw new RangeError(
      'Root motion target must identify one hierarchy root.',
    );
  const clip = source.clips.find((c) => c.id === state.clipId);
  if (!clip) throw new RangeError('Root motion clip missing.');
  const pose = (tick: number): AnimationRootMotionDelta => {
    const value = sampleAnimationSourceTick(
      source,
      clip.id,
      tick,
      false,
    ).poses.find((p) => p.id === target.id && p.kind === target.kind)!.pose;
    if (value.scale.some((v) => Math.abs(v - 1) > 1e-9))
      throw new RangeError('Root motion requires unit root scale.');
    return {
      translation: value.translation,
      rotation: quaternion(value.rotation),
    };
  };
  // Reject animated root scale even when interval endpoints happen to be unit.
  if (
    roots[0].pose.scale.some((v) => Math.abs(v - 1) > 1e-9) ||
    clip.tracks.some(
      (t) =>
        t.target.id === target.id &&
        t.target.kind === target.kind &&
        t.path === 'scale',
    )
  )
    throw new RangeError('Root motion requires an unscaled root.');
  return sampleRootMotionInterval(
    source,
    state,
    clip.durationTicks,
    pose,
    fromTick,
    toTick,
  );
}

/** Shared continuous-loop integration for admitted ordinary or retargeted poses.
 * The caller validates its hierarchy and scale policy; poses use source clip ticks. */
export function sampleRootMotionInterval(
  source: AnimationSource,
  state: AnimationInstance,
  durationTicks: number,
  pose: (sourceTick: number) => AnimationRootMotionDelta,
  fromTick: number,
  toTick: number,
): AnimationRootMotionDelta {
  if (
    !Number.isSafeInteger(fromTick) ||
    !Number.isSafeInteger(toTick) ||
    toTick < fromTick ||
    !Number.isFinite(durationTicks) ||
    durationTicks < 0
  )
    throw new RangeError('Invalid root motion interval.');
  const origin = inverse(pose(0));
  const cycle = composeAnimationRootMotion(origin, pose(durationTicks));
  const accumulated = (tick: number) => {
    const position = animationInstancePosition(source, state, tick);
    if (position < 0) throw new RangeError('Negative root motion position.');
    const looping = state.loop && durationTicks > 0;
    const cycles = looping ? Math.floor(position / durationTicks) : 0;
    const local = looping
      ? position % durationTicks
      : Math.min(position, durationTicks);
    return composeAnimationRootMotion(
      power(cycle, cycles),
      composeAnimationRootMotion(origin, pose(local)),
    );
  };
  return composeAnimationRootMotion(
    inverse(accumulated(fromTick)),
    accumulated(toTick),
  );
}
