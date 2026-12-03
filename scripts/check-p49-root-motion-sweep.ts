import assert from 'node:assert/strict';
import { sweepRootMotionBox } from '../studio/animation/animation-root-motion-sweep.js';
const wall = { id: 'collider:wall', center: [3, 0, 0], half: [0.05, 10, 10] };
const half = [0.5, 0.5, 0.5],
  start = [0, 0, 0];
const near = (a: number, b: number) =>
  assert(Math.abs(a - b) < 1e-10, `${a} != ${b}`);
const straight = sweepRootMotionBox(start, half, [100, 0, 0], [wall]);
near(straight.position[0], 2.45);
assert.deepEqual(straight.hits, [{ colliderId: wall.id, normal: [-1, 0, 0] }]);
const slide = sweepRootMotionBox(start, half, [10, 3, 0], [wall]);
near(slide.position[0], 2.45);
near(slide.position[1], 3);
const ceiling = {
  id: 'collider:ceiling',
  center: [0, 3, 0],
  half: [10, 0.05, 10],
};
const corner = sweepRootMotionBox(start, half, [10, 10, 0], [wall, ceiling]);
assert.deepEqual(
  corner,
  sweepRootMotionBox(start, half, [10, 10, 0], [ceiling, wall]),
);
near(corner.position[0], 2.45);
near(corner.position[1], 2.45);
assert.equal(corner.hits.length, 2);
const away = sweepRootMotionBox([2.45, 0, 0], half, [-5, 0, 0], [wall]);
near(away.position[0], -2.55);
assert.equal(away.hits.length, 0);
const tangent = sweepRootMotionBox([2.45, 0, 0], half, [0, 4, 0], [wall]);
near(tangent.position[1], 4);
assert.deepEqual(
  sweepRootMotionBox(start, half, [0, 0, 0], [wall]).position,
  start,
);
assert.throws(
  () => sweepRootMotionBox([3, 0, 0], half, [0, 0, 0], [wall]),
  /INITIAL_OVERLAP/,
);
assert.throws(
  () => sweepRootMotionBox(start, half, [1, 0, 0], [wall, wall]),
  /OBSTACLE/,
);
assert.throws(() => sweepRootMotionBox(start, half, [NaN, 0, 0], []), /INPUT/);
assert.throws(
  () => sweepRootMotionBox(start, half, [1, 0, 0], Array(1025).fill(wall)),
  /INPUT/,
);
let stepped = [...start];
for (let tick = 0; tick < 100; tick++)
  stepped = sweepRootMotionBox(stepped, half, [1, 0, 0], [wall]).position;
stepped.forEach((v, i) => near(v, straight.position[i]));
const restored = sweepRootMotionBox(
  JSON.parse(JSON.stringify(straight.position)),
  half,
  [100, 0, 0],
  [wall],
);
assert.deepEqual(restored.position, straight.position);
const original = JSON.stringify({ wall, start, half });
sweepRootMotionBox(start, half, [5, 0, 0], [wall]);
assert.equal(JSON.stringify({ wall, start, half }), original);
console.log(
  'PASS root-motion swept boxes: thin-wall tunneling, sliding, corner ties, touching, overlap and budgets',
);
