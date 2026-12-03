import assert from 'node:assert/strict';
import { createControlVertexDrag } from '../studio/electron/renderer/control-vertex-drag.ts';
import { MODEL_PROJECTION, type ModelCamera } from '../studio/electron/renderer/model-picking.ts';
const camera: ModelCamera = {
  target: [0, 0, 0],
  distance: 5,
  yaw: 0,
  pitch: 0,
};
const matrix = [2, 0, 0, 0, 0, 3, 0, 0, 0, 0, 1, 0, 1, 0, 0, 1];
const drag = createControlVertexDrag(
  camera,
  200,
  200,
  matrix,
  [0, 0, 0],
  [100, 100],
)!;
assert(drag);
const result = drag(120, 90)!;
assert(Math.abs(result[0] - 0.5 / MODEL_PROJECTION) < 1e-12);
assert(Math.abs(result[1] - 0.5 / MODEL_PROJECTION / 3) < 1e-12);
assert.equal(result[2], 0);
assert.deepEqual(drag(100, 100), [0, 0, 0]);
assert.deepEqual(
  drag(120, 90),
  result,
  'moves derive from start, not previous output',
);
matrix[0] = 100;
camera.yaw = 2;
camera.target[0] = 30;
assert.deepEqual(
  drag(120, 90),
  result,
  'captured transform and camera must not drift',
);
assert.equal(drag(NaN, 1), null);
assert.equal(
  createControlVertexDrag(camera, 0, 200, matrix, [0, 0, 0], [100, 100]),
  null,
);
assert.equal(
  createControlVertexDrag(
    camera,
    200,
    200,
    Array(16).fill(0),
    [0, 0, 0],
    [100, 100],
  ),
  null,
);
const front: ModelCamera = { target: [0, 0, 0], distance: 5, yaw: 0, pitch: 0 };
const identity = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
assert.equal(
  createControlVertexDrag(front, 200, 200, identity, [0, 0, 6], [100, 100]),
  null,
);
console.log(
  JSON.stringify({
    gate: 'P42 vertex screen-plane drag',
    result: 'passed',
    integratedViewport: false,
  }),
);
