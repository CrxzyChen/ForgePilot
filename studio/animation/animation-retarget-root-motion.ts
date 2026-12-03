import type { AnimationRetargetResource } from './animation-retarget-binding.ts';
import { sampleAnimationRetargetBinding } from './animation-retarget-binding-sampling.ts';
import { animationRetargetSkeletons } from './animation-retarget-profile.ts';
import { composeAnimationRootMotion, inverseAnimationRootMotion, sampleRootMotionInterval, type AnimationRootMotionDelta } from './animation-root-motion.ts';
import { type AnimationRootMotionTarget } from '../contracts/animation-bindings.ts';

/** Extract the final target root, so body proportion and rest-frame differences
 * affect both actor displacement and removal of motion from the skinned pose. */
export function consumeAnimationRetargetRootMotion(
  resource: AnimationRetargetResource,
  root: AnimationRootMotionTarget,
  actor: AnimationRootMotionDelta,
  fromTick: number,
  toTick: number,
) {
  const { source, target, profile, binding } = resource;
  const { targetSkeleton } = animationRetargetSkeletons(
    source,
    target,
    profile,
  );
  const bone = targetSkeleton.bones.find((b) => b.id === root.id);
  if (root.kind !== 'bone' || !bone || bone.parentId !== null)
    throw new RangeError(
      'Retarget root motion requires the target skeleton root.',
    );
  if (!profile.mapping.some((m) => m.targetBoneId === bone.id))
    throw new RangeError('Retarget root motion requires a mapped root.');
  if (bone.pose.scale.some((v) => Math.abs(v - 1) > 1e-9))
    throw new RangeError(
      'Retarget root motion requires unit target root scale.',
    );
  const clip = source.clips.find((c) => c.id === binding.state.clipId);
  if (!clip) throw new RangeError('Retarget root motion clip missing.');
  const at = (positionTick: number) => {
    const sample = sampleAnimationRetargetBinding(
      {
        ...resource,
        binding: {
          ...binding,
          state: {
            ...binding.state,
            anchorTick: 0,
            positionTick,
            playing: false,
            loop: false,
          },
        },
      },
      0,
    );
    return sample.poses.find((p) => p.kind === 'bone' && p.id === bone.id)!
      .pose;
  };
  const rootDelta = sampleRootMotionInterval(
    source,
    binding.state,
    clip.durationTicks,
    at,
    fromTick,
    toTick,
  );
  const initial = at(0);
  const actorDelta = composeAnimationRootMotion(
    composeAnimationRootMotion(initial, rootDelta),
    inverseAnimationRootMotion(initial),
  );
  const sample = sampleAnimationRetargetBinding(resource, toTick);
  const extracted = sample.poses.find(
    (p) => p.kind === 'bone' && p.id === bone.id,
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

/** Toggle extraction at the visible wrapped pose, without replaying prior loops. */
export function rebaseAnimationRetargetRootMotion(
  resource: AnimationRetargetResource,
  root: AnimationRootMotionTarget,
  actor: AnimationRootMotionDelta,
  tick: number,
  enabled: boolean,
): AnimationRootMotionDelta {
  const extracted = consumeAnimationRetargetRootMotion(
    resource,
    root,
    actor,
    tick,
    tick,
  ).sample.poses.find((p) => p.kind === root.kind && p.id === root.id)!.pose;
  const current = sampleAnimationRetargetBinding(resource, tick).poses.find(
    (p) => p.kind === root.kind && p.id === root.id,
  )!.pose;
  return composeAnimationRootMotion(
    actor,
    enabled
      ? composeAnimationRootMotion(
          current,
          inverseAnimationRootMotion(extracted),
        )
      : composeAnimationRootMotion(
          extracted,
          inverseAnimationRootMotion(current),
        ),
  );
}
