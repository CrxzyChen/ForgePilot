import assert from 'node:assert/strict';
import { animationPreviewFraming } from '../studio/electron/renderer/animation-preview-framing.ts';
const cases = [
  { min: [-1, 0, -0.2], max: [1, 2, 0.2] },
  { min: [9990, -5000, 800], max: [10010, -4980, 820] },
  { min: [-10000, -1, -1], max: [10000, 1, 1] },
  { min: [0, 0, 0], max: [0, 0, 0] },
  { min: [0, 0, 0], max: [1e-6, 2e-6, 1e-6] },
];
let count = 0;
for (const bounds of cases)
  for (const aspect of [0.2, 0.5, 1, 2, 4]) {
    const frame = animationPreviewFraming(bounds, aspect),
      tan = Math.tan(frame.verticalFovRadians / 2);
    for (let corner = 0; corner < 8; corner++) {
      const p = bounds.min.map(
        (v, c) => (corner & (1 << c) ? bounds.max[c] : v) + frame.offset[c],
      );
      const depth = frame.position[2] - p[2];
      assert(
        depth > frame.near && depth < frame.far,
        'Geometry clipped by camera depth',
      );
      assert(
        Math.abs(p[0] / (depth * tan * aspect)) <= 1 / 1.2 + 1e-9,
        'Horizontal edge outside framing margin',
      );
      assert(
        Math.abs(p[1] / (depth * tan)) <= 1 / 1.2 + 1e-9,
        'Vertical edge outside framing margin',
      );
      count++;
    }
  }
for (const aspect of [0, -1, NaN, Infinity])
  assert.throws(() => animationPreviewFraming(cases[0], aspect));
for (const bounds of [
  { min: [0, 0], max: [1, 1, 1] },
  { min: [2, 0, 0], max: [1, 1, 1] },
  { min: [0, 0, 0], max: [1, Infinity, 1] },
])
  assert.throws(() => animationPreviewFraming(bounds, 1));
console.log(
  `PASS animation preview framing: ${count} frustum corners, offset/wide/tiny/point assets, five aspect ratios and invalid inputs`,
);
