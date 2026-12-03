import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseAnimationSource } from '../studio/resource-validation/animation-source.ts';
import { sampleAnimationRootTrajectory } from '../studio/animation/animation-root-trajectory.ts';
const base = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const source = parseAnimationSource(
  readFileSync(join(base.root, base.sourcePath), 'utf8'),
);
const root = source.skeletons[0].bones.find((b) => b.parentId === null)!;
const clip = source.clips[0];
clip.tracks = clip.tracks.filter(
  (t) => t.target.id !== root.id || t.path !== 'translation',
);
clip.tracks.push({
  id: 'track:trajectory-test',
  target: { kind: 'bone', id: root.id },
  path: 'translation',
  interpolation: 'LINEAR',
  keys: [
    { id: 'key:start', tick: 0, value: [1, 2, 3] },
    { id: 'key:end', tick: clip.durationTicks, value: [5, 6, 7] },
  ],
});
const target = { kind: 'bone' as const, id: root.id };
const points = sampleAnimationRootTrajectory(source, clip.id, target, 64);
assert.equal(points.length, 65);
assert.deepEqual(points[32].position, [3, 4, 5]);
assert.deepEqual(points[64].position, [5, 6, 7]);
assert.deepEqual(
  sampleAnimationRootTrajectory(source, clip.id, target, 64),
  points,
);
clip.tracks.at(-1)!.interpolation = 'STEP';
assert.deepEqual(
  sampleAnimationRootTrajectory(source, clip.id, target)[32].position,
  [1, 2, 3],
);
clip.tracks.pop();
assert.deepEqual(
  sampleAnimationRootTrajectory(source, clip.id, target)[32].position,
  root.pose.translation,
);
for (const count of [0, 257, 1.5, NaN])
  assert.throws(() =>
    sampleAnimationRootTrajectory(source, clip.id, target, count),
  );
assert.throws(() =>
  sampleAnimationRootTrajectory(source, 'clip:missing', target),
);
const child = source.skeletons[0].bones.find((b) => b.parentId !== null)!;
assert.throws(() =>
  sampleAnimationRootTrajectory(source, clip.id, {
    kind: 'bone',
    id: child.id,
  }),
);
console.log(
  'PASS root trajectory interpolation, endpoints, static roots, deterministic replay and bounded invalid inputs',
);
