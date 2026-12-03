import assert from 'node:assert/strict';
import test from 'node:test';
import { validSceneObserverCamera, type SceneObserverCamera } from '../../contracts/scene-render-preview.ts';
import { viewportCameraFromProjection } from './viewport-camera.ts';

const camera: SceneObserverCamera = {
  id: 'test:camera', space: '3d', primary: true,
  worldMatrix: [2, 0, 0, 0, 0.5, 1, 0, 0, 0, 0, -1, 0, 7, 3, 9, 1],
  near: 0.2, far: 80, verticalFovRadians: 1.1,
};

void test('native observer preserves affine camera basis and authored origin', () => {
  assert.equal(validSceneObserverCamera(camera), true);
  const original = structuredClone(camera);
  const projected = viewportCameraFromProjection(camera, 960, 540);
  assert.deepEqual(projected.cameraTransform.position, [7, 3, 9]);
  assert.equal(projected.affineCamera?.mirrored, true);
  const m = camera.worldMatrix!;
  for (let column = 0; column < 4; column++) for (let row = 0; row < 4; row++) {
    let value = 0;
    for (let k = 0; k < 4; k++) value += projected.view[k * 4 + row] * m[column * 4 + k];
    assert.ok(Math.abs(value - Number(column === row)) < 1e-6);
  }
  const moved = viewportCameraFromProjection(camera, 960, 540, {yaw: 0, pitch: 0, distance: 2, panX: 1, panY: -2});
  assert.deepEqual(moved.cameraTransform.position, [15, 4, 18]);
  assert.deepEqual(camera, original, 'Observation does not mutate the authored camera.');
});

void test('observer admits an explicit default and rejects absent, invalid or excessive camera data', () => {
  assert.equal(validSceneObserverCamera(null), true);
  for (const bad of [undefined, {}, {...camera, space: '2d'}, {...camera, primary: 1},
    {...camera, worldMatrix: Array(16).fill(0)}, {...camera, near: 2, far: 1},
    {...camera, far: Infinity}, {...camera, near: null}, {...camera, far: null}, {...camera, verticalFovRadians: Math.PI},
    {...camera, orthographicHeight: 0}, {...camera, id: 'x'.repeat(4097)},
    {...camera, injectedSnapshot: {}}, {...camera, worldMatrix: undefined},
    {...camera, worldMatrix: undefined, transform3d: {position: [0, 0, 0], rotation: [0, 0, 0, 0], scale: [1, 1, 1]}},
  ]) assert.equal(validSceneObserverCamera(bad), false);
});
