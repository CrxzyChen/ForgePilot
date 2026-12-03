import type {
  ModelGeometryResult,
  ModelMesh,
} from '../studio/contracts/model-geometry.ts';
import assert from 'node:assert/strict';
import {
  boxSelectModelParts,
  toggleModelSelection,
} from '../studio/electron/renderer/model-box-selection.ts';
import { selectedModelGeometry } from '../studio/electron/renderer/model-picking.ts';

const camera = {
  target: [0, 0, 0] as [number, number, number],
  distance: 5,
  yaw: 0,
  pitch: 0,
};
const mesh = (id: string, z: number): ModelMesh => ({
  partId: id + '/instance',
  sourcePartId: id,
  materialId: 'material:test',
  positions: [-1, -1, z, 1, -1, z, 0, 1, z],
  normals: [],
  uvs: [],
  indices: [0, 1, 2],
  bounds: { min: [-1, -1, z], max: [1, 1, z] },
});
const geometry: ModelGeometryResult = {
  modelId: 'model:test',
  generatorVersion: 'forgepilot-static-1',
  materials: [],
  meshes: [
    mesh('part:a', 0),
    mesh('part:b', 1),
    mesh('part:behind', 6),
    mesh('part:far', -100),
  ],
  triangleCount: 4,
  bounds: { min: [-1, -1, -100], max: [1, 1, 6] },
};
const before = JSON.stringify(geometry);
assert.deepEqual(
  boxSelectModelParts(geometry, camera, 200, 200, [95, 95, 105, 105]),
  ['part:a', 'part:b'],
);
assert.deepEqual(
  boxSelectModelParts(geometry, camera, 200, 200, [105, 105, 95, 95]),
  ['part:a', 'part:b'],
);
assert.deepEqual(
  boxSelectModelParts(geometry, camera, 200, 200, [0, 0, 3, 3]),
  [],
);
assert.deepEqual(
  boxSelectModelParts(geometry, camera, 200, 200, [149, 49, 151, 51]),
  [],
);
assert.deepEqual(
  boxSelectModelParts(geometry, camera, 0, 200, [0, 0, 200, 200]),
  [],
);
assert.deepEqual(
  boxSelectModelParts(geometry, camera, 200, 200, [0, 0, NaN, 200]),
  [],
);
assert.deepEqual(
  boxSelectModelParts(
    { ...geometry, meshes: [mesh('part:a', 0), mesh('part:a', 1)] },
    camera,
    200,
    200,
    [0, 0, 200, 200],
  ),
  ['part:a'],
);
const crossing = mesh('part:crossing', 0);
crossing.positions = [-1, -1, 0, 1, -1, 0, 0, 1, 6];
assert.deepEqual(
  boxSelectModelParts(
    { ...geometry, meshes: [crossing] },
    camera,
    200,
    200,
    [0, 0, 200, 200],
  ),
  ['part:crossing'],
);
assert.equal(JSON.stringify(geometry), before);
assert.deepEqual(toggleModelSelection(['part:a'], 'part:b'), [
  'part:a',
  'part:b',
]);
assert.deepEqual(toggleModelSelection(['part:a', 'part:b'], 'part:a'), [
  'part:b',
]);
assert.equal(
  selectedModelGeometry(geometry, ['part:a', 'part:b']).meshes.length,
  2,
);
console.log(
  'PASS crossing rectangle selection: triangles, clipping, occlusion, stable IDs, union focus, no mutation',
);
