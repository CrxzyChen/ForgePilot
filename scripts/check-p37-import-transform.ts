import assert from 'node:assert/strict';
import { composeModelMatrix } from '../studio/model/model-geometry.ts';
import { decomposeImportedTransform } from '../studio/model/model-import-transform.ts';
import { modelEulerDegreesToQuaternion } from '../studio/model/model-rotation.ts';
let cases = 0;
for (const rotation of [
  [0, 0, 0, 1],
  [1, 0, 0, 0],
  [0, 1, 0, 0],
  [0, 0, 1, 0],
  [0.5, 0.5, 0.5, 0.5],
]) {
  for (const scale of [
    [1, 1, 1],
    [2, 3, 4],
    [-2, 3, 4],
    [-2, -3, 4],
    [0.01, 100, 1],
  ]) {
    const matrix = composeModelMatrix([10, -20, 30], rotation, scale);
    const before = [...matrix];
    const trs = decomposeImportedTransform(matrix);
    const restored = composeModelMatrix(
      trs.translation,
      trs.rotation,
      trs.scale,
    );
    restored.forEach((value, index) =>
      assert.ok(Math.abs(value - matrix[index]) < 1e-8),
    );
    assert.deepEqual(matrix, before);
    cases++;
  }
}
const identity = composeModelMatrix([0, 0, 0], [0, 0, 0, 1], [1, 1, 1]);
for (let index = 0; index < 100; index++) {
  const rotation = modelEulerDegreesToQuaternion([
    (index * 13) % 360,
    (index * 37) % 360,
    (index * 71) % 360,
  ]);
  const matrix = composeModelMatrix([index, -index, index / 3], rotation, [
    (index % 2 ? -1 : 1) * (1 + index / 10),
    0.1 + index / 20,
    2,
  ]);
  const decomposed = decomposeImportedTransform(matrix);
  const restored = composeModelMatrix(
    decomposed.translation,
    decomposed.rotation,
    decomposed.scale,
  );
  restored.forEach((value, axis) =>
    assert.ok(Math.abs(value - matrix[axis]) < 1e-8),
  );
  cases++;
}
const shear = [...identity];
shear[4] = 0.5;
const perspective = [...identity];
perspective[3] = 0.1;
assert.throws(() => decomposeImportedTransform(shear), /shear/i);
assert.throws(() => decomposeImportedTransform(perspective), /affine/i);
assert.throws(
  () => decomposeImportedTransform(identity.map(() => 0)),
  /affine|singular/i,
);
assert.throws(
  () => decomposeImportedTransform([...identity.slice(0, 15), NaN]),
  /finite/i,
);
console.log(
  JSON.stringify({
    gate: 'import-transform-decomposition',
    roundtripCases: cases,
    mirroredScalePreserved: true,
    halfTurnRotations: true,
    inputUnchanged: true,
    shearPerspectiveSingularRejected: true,
    result: 'passed',
  }),
);
