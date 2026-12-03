import assert from 'node:assert/strict';
import { retargetAnimationPose } from '../studio/animation/animation-retarget.ts';
import { animationWorldMatrices } from '../studio/engine-math/animation-math.ts';
import type { AnimationPose, AnimationSkeleton } from '../studio/contracts/animation-source.ts';
const pose = (x = 0, y = 0, z = 0): AnimationPose => ({
  translation: [x, y, z],
  rotation: [0, 0, 0, 1],
  scale: [1, 1, 1],
});
const source: AnimationSkeleton = {
  id: 'skeleton:source',
  bones: [
    { id: 'bone:root', parentId: null, pose: pose() },
    { id: 'bone:arm', parentId: 'bone:root', pose: pose(0, 1, 0) },
    { id: 'bone:tip', parentId: 'bone:arm', pose: pose(0, 1, 0) },
  ],
};
const target: AnimationSkeleton = {
  id: 'skeleton:tall',
  bones: [
    { id: 'bone:hips', parentId: null, pose: pose() },
    { id: 'bone:upper', parentId: 'bone:hips', pose: pose(0, 2, 0) },
    { id: 'bone:hand', parentId: 'bone:upper', pose: pose(0, 3, 0) },
    { id: 'bone:attachment', parentId: 'bone:hand', pose: pose(0, 0.2, 0) },
  ],
};
const mapping = source.bones.map((b, i) => ({
  sourceBoneId: b.id,
  targetBoneId: target.bones[i].id,
  translationScale: i === 0 ? 2 : 0,
}));
const before = JSON.stringify({ source, target, mapping });
const rest = retargetAnimationPose(source, target, new Map(), mapping);
for (const b of target.bones) assert.deepEqual(rest.poses.get(b.id), b.pose);
assert.deepEqual(rest.unmappedTargetBones, ['bone:attachment']);
const sampled = new Map(
  source.bones.map((b) => [b.id, structuredClone(b.pose)]),
);
sampled.get('bone:root')!.translation = [1, 0, 0];
sampled.get('bone:arm')!.rotation = [0, 0, Math.SQRT1_2, Math.SQRT1_2];
const result = retargetAnimationPose(source, target, sampled, mapping),
  world = animationWorldMatrices(target.bones, result.poses);
const close = (a: number[], b: number[]) =>
  a.forEach((v, i) =>
    assert(Math.abs(v - b[i]) < 1e-8, `${a.join(',')} != ${b.join(',')}`),
  );
close(world.get('bone:hips')!.slice(12, 15), [2, 0, 0]);
close(world.get('bone:upper')!.slice(12, 15), [2, 2, 0]);
close(world.get('bone:hand')!.slice(12, 15), [-1, 2, 0]);
close(world.get('bone:attachment')!.slice(12, 15), [-1.2, 2, 0]);
const rotated = structuredClone(target);
rotated.bones[0].pose.rotation = [0, Math.SQRT1_2, 0, Math.SQRT1_2];
const aligned = retargetAnimationPose(source, rotated, new Map(), mapping);
for (const b of rotated.bones)
  close(aligned.poses.get(b.id)!.rotation, b.pose.rotation);
const rotatedMotion = retargetAnimationPose(source, rotated, sampled, mapping);
close(
  animationWorldMatrices(rotated.bones, rotatedMotion.poses)
    .get('bone:hand')!
    .slice(12, 15),
  [-1, 2, 0],
);
const scaledSource = structuredClone(source);
scaledSource.bones[0].pose.scale = [2, 2, 2];
scaledSource.bones[0].pose.rotation = [0, 0, Math.SQRT1_2, Math.SQRT1_2];
const translated = new Map([['bone:arm', { ...pose(1, 1, 0) }]]);
const withDisplacement = retargetAnimationPose(
  scaledSource,
  target,
  translated,
  mapping.map((m) => ({ ...m, translationScale: 1 })),
);
close(withDisplacement.poses.get('bone:upper')!.translation, [0, 4, 0]);
assert.deepEqual(
  retargetAnimationPose(
    { ...source, bones: [...source.bones].reverse() },
    { ...target, bones: [...target.bones].reverse() },
    sampled,
    [...mapping].reverse(),
  ),
  result,
);
assert.deepEqual(
  retargetAnimationPose(
    JSON.parse(JSON.stringify(source)),
    JSON.parse(JSON.stringify(target)),
    new Map(JSON.parse(JSON.stringify([...sampled]))),
    JSON.parse(JSON.stringify(mapping)),
  ),
  result,
);
assert.equal(JSON.stringify({ source, target, mapping }), before);
assert.throws(
  () =>
    retargetAnimationPose(source, target, sampled, [...mapping, mapping[0]]),
  /MAPPING/,
);
assert.throws(
  () =>
    retargetAnimationPose(source, target, sampled, [
      { ...mapping[0], targetBoneId: 'bone:missing' },
    ]),
  /MAPPING/,
);
const bad = structuredClone(target);
bad.bones[0].parentId = bad.bones[2].id;
assert.throws(
  () => retargetAnimationPose(source, bad, sampled, mapping),
  /cycle/,
);
bad.bones[0].parentId = null;
bad.bones[0].pose.scale = [1, 2, 1];
assert.throws(
  () => retargetAnimationPose(source, bad, sampled, mapping),
  /SCALE/,
);
const scaled = new Map(sampled);
scaled.set('bone:arm', { ...sampled.get('bone:arm')!, scale: [2, 2, 2] });
assert.throws(
  () => retargetAnimationPose(source, target, scaled, mapping),
  /ANIMATED_SCALE/,
);
console.log(
  'PASS retarget pose: target proportions, world-rest axes, root distance scaling, unmapped children, stable order, replay and rejection',
);
