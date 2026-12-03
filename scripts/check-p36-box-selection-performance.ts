import assert from 'node:assert/strict';
import { buildModelGeometry } from '../studio/model/model-geometry.ts';
import { boxSelectModelParts } from '../studio/electron/renderer/model-box-selection.ts';
import { MODEL_PROJECTION } from '../studio/electron/renderer/model-picking.ts';
const geometry = buildModelGeometry(
  JSON.stringify({
    schemaVersion: '1.0.0',
    generatorVersion: 'forgepilot-static-1',
    modelId: 'model:box-performance',
    name: 'Box performance',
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
assert.equal(geometry.triangleCount, 100000);
const camera = {
  target: [3.6, 1.35, 0] as [number, number, number],
  distance: 8,
  yaw: 0,
  pitch: 0,
};
const loose = {
  ...geometry,
  meshes: geometry.meshes.map((mesh) => ({
    ...mesh,
    bounds: {
      min: [-1e6, -1e6, -1e6] as [number, number, number],
      max: [1e6, 1e6, 1e6] as [number, number, number],
    },
  })),
};
const samples: number[] = [];
const references: number[] = [];
for (let i = 0; i < 30; i++) {
  const index = (i * 37) % 250;
  const x = 300 + (((index % 25) * 0.3 - 3.6) * MODEL_PROJECTION * 200) / 8;
  const y =
    200 - ((Math.floor(index / 25) * 0.3 - 1.35) * MODEL_PROJECTION * 200) / 8;
  const rectangle: [number, number, number, number] =
    i % 3 === 0 ? [0, 0, 10, 10] : [x - 1, y - 1, x + 1, y + 1];
  const started = performance.now();
  const result = boxSelectModelParts(geometry, camera, 600, 400, rectangle);
  samples.push(performance.now() - started);
  const referenceStarted = performance.now();
  const reference = boxSelectModelParts(loose, camera, 600, 400, rectangle);
  references.push(performance.now() - referenceStarted);
  assert.deepEqual(result, reference);
  assert.deepEqual(result, i % 3 === 0 ? [] : [`part:s${index}`]);
}
for (const yaw of [-0.8, 0.7])
  for (let i = 0; i < 12; i++) {
    const rectangle: [number, number, number, number] = [
      i * 30,
      50,
      i * 30 + 35,
      350,
    ];
    const view = { ...camera, yaw, pitch: 0.2 };
    assert.deepEqual(
      boxSelectModelParts(geometry, view, 600, 400, rectangle),
      boxSelectModelParts(loose, view, 600, 400, rectangle),
    );
  }
assert.equal(
  boxSelectModelParts(geometry, camera, 600, 400, [0, 0, 600, 400]).length,
  250,
);
const p95 = (values: number[]) =>
  values.sort((a, b) => a - b)[Math.ceil(values.length * 0.95) - 1];
const p95Ms = p95(samples);
console.log(
  JSON.stringify({
    gate: 'P36 box-selection CPU',
    parts: 250,
    triangles: 100000,
    samples: 30,
    p95Ms,
    referenceP95Ms: p95(references),
    exactReferenceAgreement: true,
    nativeInputLatencyValidated: false,
  }),
);
assert(p95Ms < 100, `Box selection exceeds 100ms CPU budget: ${p95Ms}`);
