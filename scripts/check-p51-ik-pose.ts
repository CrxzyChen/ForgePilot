import assert from 'node:assert/strict';
import { solveTwoBonePose, type TwoBoneIkConstraint } from '../studio/animation/animation-ik-pose.ts';
import { animationWorldMatrices } from '../studio/engine-math/animation-math.ts';
import type { AnimationPose, AnimationSkeleton } from '../studio/contracts/animation-source.ts';
const pose = (x: number, y = 0, z = 0): AnimationPose => ({
  translation: [x, y, z],
  rotation: [0, 0, 0, 1],
  scale: [1, 1, 1],
});
const skeleton: AnimationSkeleton = {
  id: 'skeleton:ik',
  bones: [
    { id: 'bone:root', parentId: null, pose: pose(0) },
    { id: 'bone:joint', parentId: 'bone:root', pose: pose(1) },
    { id: 'bone:tip', parentId: 'bone:joint', pose: pose(1) },
  ],
};
const constraint: TwoBoneIkConstraint = {
  rootBoneId: 'bone:root',
  jointBoneId: 'bone:joint',
  tipBoneId: 'bone:tip',
  target: [1, 1, 0],
  pole: [0, 1, 0],
  minBend: 0,
  maxBend: Math.PI,
  weight: 1,
};
const before = JSON.stringify(skeleton);
const result = solveTwoBonePose(skeleton, new Map(), constraint);
assert(result.residual < 1e-8);
assert.equal(JSON.stringify(skeleton), before);
for (const bone of skeleton.bones) {
  assert.deepEqual(
    result.poses.get(bone.id)!.translation,
    bone.pose.translation,
  );
  assert.deepEqual(result.poses.get(bone.id)!.scale, bone.pose.scale);
}
assert.deepEqual(
  solveTwoBonePose(
    { ...skeleton, bones: [...skeleton.bones].reverse() },
    new Map(),
    constraint,
  ).actualTip,
  result.actualTip,
);
const zero = solveTwoBonePose(skeleton, new Map(), {
  ...constraint,
  weight: 0,
});
assert.deepEqual(zero.actualTip, [2, 0, 0]);
const half = solveTwoBonePose(skeleton, new Map(), {
  ...constraint,
  weight: 0.5,
});
assert(half.residual > 0 && half.residual < zero.residual);
for (const target of [
  [-1, 0, 0],
  [0, 0, 0],
  [0, 1, 1],
  [5, 0, 0],
] as [number, number, number][]) {
  const r = solveTwoBonePose(skeleton, new Map(), { ...constraint, target });
  assert(Math.hypot(...r.actualTip.map((v, i) => v - r.solved.tip[i])) < 1e-8);
}
const parent = pose(3, -2, 1);
parent.rotation = [0, 0, Math.SQRT1_2, Math.SQRT1_2];
parent.scale = [2, 2, 2];
const nested = structuredClone(skeleton);
nested.bones[0].parentId = 'bone:parent';
nested.bones.push({ id: 'bone:parent', parentId: null, pose: parent });
const rotated = solveTwoBonePose(nested, new Map(), {
  ...constraint,
  target: [1, 0, 1],
  pole: [1, -2, 1],
});
assert(rotated.residual < 1e-8);
const world = animationWorldMatrices(nested.bones, rotated.poses);
const distance = (a: string, b: string) =>
  Math.hypot(
    ...world
      .get(a)!
      .slice(12, 15)
      .map((v, i) => v - world.get(b)![12 + i]),
  );
assert(Math.abs(distance('bone:root', 'bone:joint') - 2) < 1e-8);
assert(Math.abs(distance('bone:joint', 'bone:tip') - 2) < 1e-8);
const nonuniform = structuredClone(nested);
nonuniform.bones.at(-1)!.pose.scale = [2, 1, 2];
assert.throws(
  () => solveTwoBonePose(nonuniform, new Map(), constraint),
  /ANIMATION_IK_SCALE/,
);
assert.throws(
  () =>
    solveTwoBonePose(skeleton, new Map(), {
      ...constraint,
      jointBoneId: 'bone:tip',
    }),
  /ANIMATION_IK_CHAIN/,
);
console.log(
  'PASS IK local poses: targets, parent rotation/scale, chain order, blend, preserved translations and invalid chains',
);
