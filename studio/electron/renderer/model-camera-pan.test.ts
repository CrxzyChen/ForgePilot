import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  MODEL_PROJECTION,
  modelCameraBasis,
  panModelCamera,
  type ModelCamera,
} from './model-picking.ts';

function screen(camera: ModelCamera, point: number[], height: number) {
  const { eye, right, up, back } = modelCameraBasis(camera);
  const relative = point.map((value, index) => value - eye[index]);
  const dot = (basis: number[]) =>
    basis.reduce((value, entry, index) => value + entry * relative[index], 0);
  const depth = -dot(back);
  return [
    (dot(right) * MODEL_PROJECTION * height) / (2 * depth),
    (-dot(up) * MODEL_PROJECTION * height) / (2 * depth),
  ];
}

void test('screen-space pan follows all four directions at arbitrary orbit and zoom', () => {
  for (const yaw of [0, Math.PI / 3, -Math.PI / 2]) {
    for (const pitch of [-1.2, 0, 1.2]) {
      for (const distance of [0.1, 5, 200]) {
        for (const [dx, dy] of [
          [40, 0],
          [-40, 0],
          [0, 40],
          [0, -40],
          [23, -17],
        ]) {
          const camera: ModelCamera = {
            target: [2, 3, -4],
            distance,
            yaw,
            pitch,
          };
          const original = structuredClone(camera);
          const before = screen(camera, camera.target, 300);
          const result = panModelCamera(camera, dx, dy, 300);
          const after = screen(result, camera.target, 300);
          assert.ok(Math.abs(after[0] - before[0] - dx) < 1e-8);
          assert.ok(Math.abs(after[1] - before[1] - dy) < 1e-8);
          assert.deepEqual(
            camera,
            original,
            'panning must not mutate source camera',
          );
          assert.equal(result.distance, distance);
          assert.equal(result.yaw, yaw);
          assert.equal(result.pitch, pitch);
        }
      }
    }
  }
});

void test('panning uses logical viewport height and reverses without changing perspective', () => {
  const camera: ModelCamera = {
    target: [0, 1, 0],
    yaw: 0.8,
    pitch: 0.3,
    distance: 4,
  };
  const small = panModelCamera(camera, 40, -20, 300);
  const large = panModelCamera(camera, 80, -40, 600);
  assert.deepEqual(small, large);
  const restored = panModelCamera(small, -40, 20, 300);
  restored.target.forEach((value, index) =>
    assert.ok(Math.abs(value - camera.target[index]) < 1e-12),
  );
});
