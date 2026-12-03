import { solveTwoBonePose, type TwoBoneIkConstraint } from './animation-ik-pose.ts';
import { AnimationSourceError, type AnimationPose, type AnimationSource } from '../contracts/animation-source.ts';
export type AnimationConstraint = TwoBoneIkConstraint & {
  id: string;
  kind: 'two-bone-ik';
  skeletonId: string;
  enabled: boolean;
};
export type AnimationConstraintSet = {
  schemaVersion: '1.0.0';
  id: string;
  animationId: string;
  constraints: AnimationConstraint[];
};
/** Authored array order is execution order. Later constraints observe earlier local poses. */
export function applyAnimationConstraints(
  source: AnimationSource,
  sampled: ReadonlyMap<string, AnimationPose>,
  set: AnimationConstraintSet,
) {
  if (
    set.animationId !== source.animationId ||
    set.schemaVersion !== '1.0.0' ||
    set.constraints.length > 128
  )
    throw new AnimationSourceError([
      {
        code: 'ANIMATION_CONSTRAINT',
        path: '/',
        message: 'Constraint source, version or budget mismatch.',
      },
    ]);
  let poses = new Map(
    [...sampled].map(([id, pose]) => [id, structuredClone(pose)]),
  );
  const reports: {
    id: string;
    residual: number;
    actualTip: [number, number, number];
    clamped: boolean;
    planeFallback: boolean;
  }[] = [];
  for (const [index, constraint] of set.constraints.entries()) {
    if (!constraint.enabled) continue;
    try {
      const skeleton = source.skeletons.find(
        (s) => s.id === constraint.skeletonId,
      );
      if (!skeleton) throw Error('Unknown skeleton');
      const result = solveTwoBonePose(skeleton, poses, constraint);
      poses = result.poses;
      reports.push({
        id: constraint.id,
        residual: result.residual,
        actualTip: result.actualTip,
        clamped: result.solved.clamped,
        planeFallback: result.solved.planeFallback,
      });
    } catch (error) {
      throw new AnimationSourceError([
        {
          code: 'ANIMATION_CONSTRAINT',
          path: `/constraints/${index}`,
          message: String(error),
        },
      ]);
    }
  }
  return { poses, reports };
}
