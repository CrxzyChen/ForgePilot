import type { Vector3 } from '../studio/contracts/model-geometry.ts';
import assert from 'node:assert/strict';
import {
  modelEulerDegreesToQuaternion as toQuaternion,
  modelQuaternionToEulerDegrees as toDegrees,
} from '../studio/model/model-rotation.ts';

const equivalent = (a: number[], b: number[]) =>
  assert(
    Math.abs(
      Math.abs(a.reduce((sum, value, index) => sum + value * b[index], 0)) - 1,
    ) < 1e-9,
  );
assert.deepEqual(toQuaternion([0, 0, 0]), [0, 0, 0, 1]);
equivalent(toQuaternion([0, 90, 0]), [0, Math.SQRT1_2, 0, Math.SQRT1_2]);
equivalent(toQuaternion([90, 0, 0]), [Math.SQRT1_2, 0, 0, Math.SQRT1_2]);
equivalent(toQuaternion([0, 0, 90]), [0, 0, Math.SQRT1_2, Math.SQRT1_2]);
let cases = 0;
for (const x of [-179, -90, -13, 0, 45, 120, 180])
  for (const y of [-120, -90, -89.999, 0, 23, 89.999, 90, 120])
    for (const z of [-180, -30, 0, 70, 180]) {
      const q = toQuaternion([x, y, z]);
      const original = [...q];
      equivalent(q, toQuaternion(toDegrees(q)));
      equivalent(
        q,
        toQuaternion(toDegrees(q.map((value) => -value) as typeof q)),
      );
      assert.deepEqual(q, original);
      cases++;
    }
equivalent(
  toQuaternion([360 + 40, -720 + 20, 1080 - 30]),
  toQuaternion([40, 20, -30]),
);
for (const value of [NaN, Infinity, -Infinity])
  assert.throws(() => toQuaternion([value, 0, 0]));
assert.throws(() => toDegrees([0, 0, 0, 0]));
assert.throws(() => toDegrees([0, 0, 0, 2]));
assert.throws(() => toQuaternion([0, 0] as unknown as Vector3));
console.log(
  `P36 intrinsic XYZ degree/quaternion conversion: ${cases} orientations, gimbal lock, equivalent signs, normalization and invalid values passed.`,
);
