import assert from 'node:assert/strict';
import { axisModelCamera, modelPreviewDimensions, type ModelBoundsEntry } from '../studio/electron/renderer/model-viewport-metadata.ts';
const entries: ModelBoundsEntry[] = [
  { sourcePartId: 'part:a', bounds: { min: [0, 0, 0], max: [2, 1, 0.5] } },
  { sourcePartId: 'part:a', bounds: { min: [3, 0, 0], max: [5, 1, 0.5] } },
  { sourcePartId: 'part:b', bounds: { min: [-2, -1, -1], max: [0, 0, 0] } },
];
assert.deepEqual(modelPreviewDimensions(entries, ['part:a']), {
  scope: '选中部件',
  size: [5, 1, 0.5],
});
assert.deepEqual(modelPreviewDimensions(entries, ['part:a', 'part:b']), {
  scope: '选中部件',
  size: [7, 2, 1.5],
});
assert.deepEqual(modelPreviewDimensions(entries, []), {
  scope: '整个模型',
  size: [7, 2, 1.5],
});
assert.equal(modelPreviewDimensions([], []), null);
const camera = {
  target: [2, 3, 4] as [number, number, number],
  distance: 7,
  yaw: 0.3,
  pitch: 0.2,
};
for (const axis of ['x', 'y', 'z'] as const) {
  const result = axisModelCamera(camera, axis);
  assert.deepEqual(result.target, camera.target);
  assert.notEqual(result.target, camera.target);
  assert.equal(result.distance, 7);
  assert.equal(result.yaw, axis === 'x' ? Math.PI / 2 : 0);
  assert.equal(result.pitch, axis === 'y' ? Math.PI / 2 : 0);
}
assert.equal(camera.yaw, 0.3);
console.log(
  'PASS preview dimensions: selected union, arrays, empty; axis view preserves focus and source independence',
);
