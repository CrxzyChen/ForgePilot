import assert from 'node:assert/strict';
import { projectClippedBounds, projectClippedBoxEdges } from '../studio/electron/renderer/project-clipped-bounds.ts';
const box = (depths: number[], x = 0.01) =>
  [-x, x].flatMap((a) =>
    [-x, x].flatMap((b) =>
      depths.map((d) => [a, b, (10.1 / 9.9) * d - 2 / 9.9, d]),
    ),
  );
const result = projectClippedBounds(box([-1, 1]), 100, 100)!;
for (const [key, expected] of Object.entries({
  left: 45,
  right: 55,
  top: 45,
  bottom: 55,
}))
  assert(Math.abs(result[key as keyof typeof result] - expected) < 1e-8);
assert.equal(projectClippedBounds(box([0.01, 0.05]), 100, 100), null);
assert.equal(projectClippedBounds(box([11, 12]), 100, 100), null);
assert.equal(projectClippedBounds(box([-3, -1]), 100, 100), null);
const ortho = [-0.5, 0.5].flatMap((x) =>
  [-0.5, 0.5].flatMap((y) => [-2, 2].map((z) => [x, y, z, 1])),
);
assert.deepEqual(projectClippedBounds(ortho, 100, 100), {
  left: 25,
  top: 25,
  right: 75,
  bottom: 75,
});
assert.equal(
  projectClippedBounds(
    ortho.map((p) => [p[0] + 10, p[1], p[2], p[3]]),
    100,
    100,
  ),
  null,
);
assert.equal(
  projectClippedBounds(
    ortho.map((p) => [NaN, ...p.slice(1)]),
    100,
    100,
  ),
  null,
);
assert.equal(projectClippedBounds(ortho, 0, 100), null);
console.log(
  'PASS clipped AABB: analytic near intersection, behind camera, near/far rejection, orthographic depth crossing, offscreen and invalid input',
);

const visible = [-0.5, 0.5].flatMap((x) =>
  [-0.5, 0.5].flatMap((y) => [-0.5, 0.5].map((z) => [x, y, z, 1])),
);
assert.equal(projectClippedBoxEdges(visible, 100, 100).length, 12);
assert.deepEqual(projectClippedBoxEdges(box([-3, -1]), 100, 100), []);
for (const edge of projectClippedBoxEdges(box([-1, 1]), 100, 100))
  for (const p of edge) assert(p.every(Number.isFinite));
console.log(
  'PASS projected box twelve edges, behind-camera rejection and near-plane finite endpoints',
);
