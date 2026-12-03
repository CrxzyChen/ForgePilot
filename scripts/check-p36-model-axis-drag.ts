import type { Vector3 } from '../studio/contracts/model-geometry.ts';
import assert from 'node:assert/strict';
import { createModelAxisDrag } from '../studio/electron/renderer/model-axis-drag.ts';
import {
  MODEL_PROJECTION,
  modelCameraBasis,
  type ModelCamera,
} from '../studio/electron/renderer/model-picking.ts';

function project(
  point: Vector3,
  camera: ModelCamera,
  width: number,
  height: number,
): [number, number] {
  const { eye, right, up, back } = modelCameraBasis(camera);
  const relative = point.map((value, i) => value - eye[i]);
  const dot = (vector: Vector3) =>
    relative.reduce((sum, value, i) => sum + value * vector[i], 0);
  const depth = -dot(back);
  assert(depth > 0);
  return [
    width / 2 + (dot(right) * MODEL_PROJECTION * height) / 2 / depth,
    height / 2 - (dot(up) * MODEL_PROJECTION * height) / 2 / depth,
  ];
}
let cases = 0;
for (const yaw of [-0.8, 0.3, 1.2])
  for (const pitch of [-0.6, 0.2])
    for (const [width, height] of [
      [400, 300],
      [800, 600],
      [960, 640],
    ])
      for (const axis of [
        [2, 0.3, -0.2],
        [0.2, 0.5, 0.1],
        [-0.3, 0.2, 1.2],
      ] as Vector3[]) {
        const camera: ModelCamera = {
          target: [0, 0, 0],
          distance: 15,
          yaw,
          pitch,
        };
        const origin: Vector3 = [0.3, -0.2, 0.1];
        const point = (amount: number) =>
          origin.map((value, i) => value + axis[i] * amount) as Vector3;
        const start = project(point(0.5), camera, width, height);
        const drag = createModelAxisDrag(
          camera,
          width,
          height,
          origin,
          axis,
          start,
        );
        assert(drag);
        for (const amount of [-2, 0, 0.5, 1.7, 3]) {
          const result = drag(...project(point(amount), camera, width, height));
          assert(
            result !== null && Math.abs(result - (amount - 0.5)) < 1e-9,
            `${yaw}/${pitch}/${amount}: ${result}`,
          );
          cases++;
        }
        // Capture camera and vectors at pointer-down, not live mutable editor state.
        const end = project(point(2), camera, width, height);
        camera.distance = 30;
        origin[0] = 100;
        axis[0] = 100;
        assert(Math.abs(drag(...end)! - 1.5) < 1e-9);
      }
const camera: ModelCamera = {
  target: [0, 0, 0],
  distance: 5,
  yaw: 0,
  pitch: 0,
};
assert.equal(
  createModelAxisDrag(camera, 400, 300, [0, 0, 0], [0, 0, 1], [200, 150]),
  null,
);
assert.equal(
  createModelAxisDrag(camera, 400, 300, [0, 0, 0], [0, 0, 0], [200, 150]),
  null,
);
assert.equal(
  createModelAxisDrag(camera, 0, 300, [0, 0, 0], [1, 0, 0], [200, 150]),
  null,
);
assert.equal(
  createModelAxisDrag(camera, 400, 300, [NaN, 0, 0], [1, 0, 0], [200, 150]),
  null,
);
const drag = createModelAxisDrag(
  camera,
  400,
  300,
  [0, 0, 0],
  [1, 0, 0],
  [200, 150],
)!;
assert.equal(drag(NaN, 150), null);
assert(drag(600, 150)! > 0, 'Captured pointer may leave the viewport.');
console.log(
  JSON.stringify({
    gate: 'P36 perspective axis drag',
    cases,
    perspectiveAndParentScale: true,
    viewportScale: true,
    gestureSnapshot: true,
    parallelAndInvalidRejected: true,
    result: 'passed',
  }),
);
