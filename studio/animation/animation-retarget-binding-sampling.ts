import { sampleAnimationInstance } from './animation-instance-sampling.ts';
import { animationRetargetSkeletons } from './animation-retarget-profile.ts';
import { retargetAnimationPose } from './animation-retarget.ts';
import type { AnimationRetargetResource } from './animation-retarget-binding.ts';
/** Output belongs entirely to the target. Other target skeletons/nodes stay at rest. */
export function sampleAnimationRetargetBinding(
  resource: AnimationRetargetResource,
  tick: number,
) {
  const { binding, source, target, profile } = resource;
  const sampled = sampleAnimationInstance(source, binding.state, tick);
  const { sourceSkeleton, targetSkeleton } = animationRetargetSkeletons(
    source,
    target,
    profile,
  );
  const result = retargetAnimationPose(
    sourceSkeleton,
    targetSkeleton,
    new Map(
      sampled.poses.filter((p) => p.kind === 'bone').map((p) => [p.id, p.pose]),
    ),
    profile.mapping,
  );
  return {
    clipId: sampled.clipId,
    sourceTick: sampled.sourceTick,
    poses: [
      ...target.nodes.map((n) => ({
        id: n.id,
        kind: 'node' as const,
        pose: structuredClone(n.pose),
      })),
      ...target.skeletons.flatMap((s) =>
        s.bones.map((b) => ({
          id: b.id,
          kind: 'bone' as const,
          pose: structuredClone(result.poses.get(b.id) ?? b.pose),
        })),
      ),
    ],
  };
}
