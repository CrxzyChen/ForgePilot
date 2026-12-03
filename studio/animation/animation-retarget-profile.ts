import type { AnimationSource } from '../contracts/animation-source.ts';
import { sampleAnimationClip } from './animation-sampler.ts';
import { retargetAnimationPose, type AnimationRetargetMapping } from './animation-retarget.ts';

/** Portable semantic references. Resource paths and revision hashes belong to the
 * command/binding envelope, so moving a resource does not rewrite this profile. */
export type AnimationRetargetProfile = {
  schemaVersion: '1.0.0';
  id: string;
  sourceAnimationId: string;
  targetAnimationId: string;
  sourceSkeletonId: string;
  targetSkeletonId: string;
  mapping: AnimationRetargetMapping[];
};

export function animationRetargetSkeletons(
  source: AnimationSource,
  target: AnimationSource,
  profile: AnimationRetargetProfile,
) {
  if (
    source.animationId !== profile.sourceAnimationId ||
    target.animationId !== profile.targetAnimationId
  )
    throw Error('ANIMATION_RETARGET_IDENTITY');
  const sourceSkeleton = source.skeletons.find(
    (s) => s.id === profile.sourceSkeletonId,
  );
  const targetSkeleton = target.skeletons.find(
    (s) => s.id === profile.targetSkeletonId,
  );
  if (!sourceSkeleton || !targetSkeleton)
    throw Error('ANIMATION_RETARGET_SKELETON');
  return { sourceSkeleton, targetSkeleton };
}

/** Exact source sampling followed by retargeting; no key resampling or lossy bake.
 * Returns only the selected target skeleton, with unmapped bones in local rest.
 * Inputs must have passed their resource parsers. */
export function sampleRetargetedAnimationClip(
  source: AnimationSource,
  target: AnimationSource,
  profile: AnimationRetargetProfile,
  clipId: string,
  simulationTick: number,
  simulationTicksPerSecond: number,
  loop = false,
) {
  const { sourceSkeleton, targetSkeleton } = animationRetargetSkeletons(
    source,
    target,
    profile,
  );
  const sample = sampleAnimationClip(
    source,
    clipId,
    simulationTick,
    simulationTicksPerSecond,
    loop,
  );
  const result = retargetAnimationPose(
    sourceSkeleton,
    targetSkeleton,
    new Map(
      sample.poses.filter((p) => p.kind === 'bone').map((p) => [p.id, p.pose]),
    ),
    profile.mapping,
  );
  return {
    profileId: profile.id,
    sourceClipId: clipId,
    sourceTick: sample.sourceTick,
    targetSkeletonId: targetSkeleton.id,
    mapped: result.mapped,
    unmappedTargetBones: result.unmappedTargetBones,
    poses: [...result.poses].map(([id, pose]) => ({
      id,
      kind: 'bone' as const,
      pose,
    })),
  };
}
