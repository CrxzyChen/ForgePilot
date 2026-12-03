import type { sampleAnimationSourceTick } from './animation-sampler.ts';
import type { AnimationPose } from '../contracts/animation-source.ts';

/** Parsed fixed numeric channels only; every returned vector is detached. */
export function copyAnimationPose(pose: AnimationPose): AnimationPose {
  return {translation:[...pose.translation],rotation:[...pose.rotation],scale:[...pose.scale]};
}

/** Copy the fixed pose schema without generic structured-clone serialization. */
export function copyAnimationSample(
  sample: ReturnType<typeof sampleAnimationSourceTick>,
): ReturnType<typeof sampleAnimationSourceTick> {
  return {
    clipId: sample.clipId,
    sourceTick: sample.sourceTick,
    poses: sample.poses.map((entry) => ({
      id: entry.id,
      kind: entry.kind,
      pose: copyAnimationPose(entry.pose),
    })),
  };
}
