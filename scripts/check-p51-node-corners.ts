import assert from 'node:assert/strict';
import { transformAnimationNodeCorners } from '../studio/animation/animation-node-corners.ts';
import type { AnimationMatrix } from '../studio/contracts/animation-bindings.ts';
const input = new Uint8Array(128),
  view = new DataView(input.buffer);
const write = (offset: number, v: number[]) =>
  v.forEach((x, i) => view.setFloat32(offset + 4 * i, x, true));
write(0, [1, 2, 3, 1]);
write(16, [0, 0, 1, 0]);
write(32, [1, 0, 0, 1]);
write(48, [0, 0, 1, 0]);
const before = input.slice();
const matrix: AnimationMatrix = [
  -2, 0, 0, 0, 0, 3, 0, 0, 0, 0, 4, 0, 5, 6, 7, 1,
];
assert.deepEqual(
  [...transformAnimationNodeCorners(input, matrix)].map(v => v === 0 ? 0 : v),
  [3, 12, 19, 1, 0, 0, 1, 1, -1, 0, 0, -1, 0, 0, 1, 0],
);
assert.deepEqual(input, before);
write(16, [Math.SQRT1_2, Math.SQRT1_2, 0, 0]);
write(32, [Math.SQRT1_2, -Math.SQRT1_2, 0, 1]);
const result = transformAnimationNodeCorners(input, matrix);
const expected = [-3 / Math.sqrt(13), 2 / Math.sqrt(13), 0];
expected.forEach((v, i) => assert.ok(Math.abs(result[4 + i] - v) < 1e-6));
assert.ok(Math.abs(result[8] + 2 / Math.sqrt(13)) < 1e-6);
assert.ok(Math.abs(result[9] + 3 / Math.sqrt(13)) < 1e-6);
assert.equal(result[11], -1);
const singular = [...matrix] as AnimationMatrix;
singular[0] = 0;
assert.throws(() => transformAnimationNodeCorners(input, singular));
assert.throws(
  () => transformAnimationNodeCorners(new Uint8Array(129), matrix),
  /BUDGET/,
);
write(32, [1, 0, 0, 0]);
assert.throws(() => transformAnimationNodeCorners(input, matrix), /TANGENT/);
console.log(
  'PASS node corner positions, inverse-transpose normals, orthogonal tangents, reflection handedness, immutable input and invalid cases',
);
