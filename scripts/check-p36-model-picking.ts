import type {
  ModelGeometryResult,
  ModelMesh,
} from '../studio/contracts/model-geometry.ts';
import assert from 'node:assert/strict';
import { buildModelGeometry } from '../studio/model/model-geometry.ts';
import {
  pickModelPart,
  selectedModelGeometry,
  type ModelCamera,
  MODEL_PROJECTION,
} from '../studio/electron/renderer/model-picking.ts';

const camera: ModelCamera = {
  target: [0, 0, 0],
  distance: 5,
  yaw: 0,
  pitch: 0,
};
const mesh = (id: string, z: number): ModelMesh => ({
  partId: `${id}:instance`,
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
  meshes: [mesh('part:back', -1), mesh('part:front', 1)],
  triangleCount: 2,
  bounds: { min: [-1, -1, -1], max: [1, 1, 1] },
};
const original = JSON.stringify(geometry);
assert.equal(pickModelPart(geometry, camera, 100, 100, 200, 200), 'part:front');
// AABB contains the point, actual triangle does not.
assert.equal(pickModelPart(geometry, camera, 150, 50, 200, 200), null);
assert.equal(pickModelPart(geometry, camera, 1, 1, 200, 200), null);
assert.equal(pickModelPart(geometry, camera, 100, 100, 0, 200), null);
assert.equal(pickModelPart(geometry, camera, NaN, 100, 200, 200), null);
assert.equal(pickModelPart(geometry, camera, -1, 100, 200, 200), null);
assert.equal(pickModelPart(geometry, camera, 150, 150, 300, 300), 'part:front');
assert.equal(JSON.stringify(geometry), original);
const inside = {
  ...geometry,
  meshes: [
    {
      ...mesh('part:inside', 4),
      bounds: {
        min: [-1, -1, 3] as [number, number, number],
        max: [1, 1, 6] as [number, number, number],
      },
    },
  ],
};
assert.equal(pickModelPart(inside, camera, 100, 100, 200, 200), 'part:inside');
assert.equal(
  pickModelPart(
    geometry,
    { ...camera, target: [-1, -1, 0] },
    100,
    100,
    200,
    200,
  ),
  'part:front',
);
assert.equal(
  pickModelPart(geometry, { ...camera, target: [3, 0, 0] }, 100, 100, 200, 200),
  null,
);
const reversed = structuredClone(geometry);
reversed.meshes.forEach((m) => m.indices.reverse());
assert.equal(pickModelPart(reversed, camera, 100, 100, 200, 200), 'part:front');
for (const z of [6, 4.99999, -100]) {
  assert.equal(
    pickModelPart(
      { ...geometry, meshes: [mesh('part:clipped', z)] },
      camera,
      100,
      100,
      200,
      200,
    ),
    null,
  );
}
const selected = selectedModelGeometry(geometry, 'part:front');
assert.deepEqual(selected.bounds, { min: [-1, -1, 1], max: [1, 1, 1] });
assert.equal(selectedModelGeometry(geometry, null), geometry);
assert.equal(selectedModelGeometry(geometry, 'part:missing'), geometry);
const grouped = selectedModelGeometry(
  { ...geometry, meshes: [mesh('part:array', -1), mesh('part:array', 2)] },
  'part:array',
);
assert.deepEqual(grouped.bounds, { min: [-1, -1, -1], max: [1, 1, 2] });
console.log(
  'P36 triangle picking: nearest, two-sided, empty space, clipping, DPI, semantic IDs and immutable selection passed.',
);

const large = buildModelGeometry(
  JSON.stringify({
    schemaVersion: '1.0.0',
    generatorVersion: 'forgepilot-static-1',
    modelId: 'model:pick-benchmark',
    name: 'Pick benchmark',
    units: 'meters',
    coordinateSystem: 'right-handed-y-up',
    parameters: [],
    materials: Array.from({ length: 16 }, (_, i) => ({
      id: `material:s${i}`,
      name: `Slot ${i}`,
      baseColor: [0.5, 0.5, 0.5, 1],
    })),
    parts: Array.from({ length: 250 }, (_, i) => ({
      id: `part:s${i}`,
      name: `Sphere ${i}`,
      parentId: null,
      materialId: `material:s${i % 16}`,
      geometry: { kind: 'sphere', radius: 0.1, segments: 20, rings: 11 },
      transform: {
        translation: [(i % 25) * 0.3, Math.floor(i / 25) * 0.3, 0],
        rotation: [0, 0, 0, 1],
        scale: [1, 1, 1],
      },
    })),
  }),
);
assert.equal(large.triangleCount, 100000);
// Conservatively loose bounds disable spatial rejection, retaining the exact
// same triangle/occlusion reference path for comparison with tight bounds.
const loose = {
  ...large,
  meshes: large.meshes.map((mesh) => ({
    ...mesh,
    bounds: {
      min: [-1e6, -1e6, -1e6] as [number, number, number],
      max: [1e6, 1e6, 1e6] as [number, number, number],
    },
  })),
};
const largeCamera: ModelCamera = {
  target: [3.6, 1.35, 0],
  distance: 8,
  yaw: 0,
  pitch: 0,
};
const samples: number[] = [];
const referenceSamples: number[] = [];
for (let i = 0; i < 80; i++) {
  const index = (i * 37) % 250;
  const x = 300 + (((index % 25) * 0.3 - 3.6) * MODEL_PROJECTION * 200) / 8;
  const y =
    200 - ((Math.floor(index / 25) * 0.3 - 1.35) * MODEL_PROJECTION * 200) / 8;
  let started = performance.now();
  const selected = pickModelPart(large, largeCamera, x, y, 600, 400);
  samples.push(performance.now() - started);
  started = performance.now();
  const reference = pickModelPart(loose, largeCamera, x, y, 600, 400);
  referenceSamples.push(performance.now() - started);
  assert.equal(selected, `part:s${index}`);
  assert.equal(selected, reference);
}
for (const [x, y] of [
  [1, 1],
  [599, 399],
  [300, 1],
])
  assert.equal(
    pickModelPart(large, largeCamera, x, y, 600, 400),
    pickModelPart(loose, largeCamera, x, y, 600, 400),
  );
const p95 = (values: number[]) =>
  values.sort((a, b) => a - b)[Math.ceil(values.length * 0.95) - 1];
const p95Ms = p95(samples);
assert(p95Ms < 100, `Picking exceeded interaction feedback budget: ${p95Ms}ms`);
console.log(
  JSON.stringify({
    gate: 'P36 picking broad phase',
    parts: 250,
    triangles: large.triangleCount,
    samples: samples.length,
    p95Ms,
    looseBoundsReferenceP95Ms: p95(referenceSamples),
    exactSemanticHits: true,
    endToEndViewportValidated: false,
    result: 'passed',
  }),
);
for (const yaw of [-0.7, 0.8]) {
  for (let i = 0; i < 20; i++) {
    const angled = { ...largeCamera, yaw, pitch: 0.25 };
    const x = 150 + i * 15,
      y = 170 + (i % 4) * 20;
    assert.equal(
      pickModelPart(large, angled, x, y, 600, 400),
      pickModelPart(loose, angled, x, y, 600, 400),
    );
  }
}
