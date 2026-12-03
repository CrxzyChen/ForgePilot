import type { ModelMesh } from '../studio/contracts/model-geometry.ts';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { performance } from 'node:perf_hooks';
import {
  buildModelArtifact,
  modelSourceHash,
} from '../studio/model/model-build.ts';
import { buildModelGeometry } from '../studio/model/model-geometry.ts';
import {
  type Geometry,
  type ModelRecipe,
} from '../studio/model/model-types.ts';
import { ModelDocumentError } from '../studio/contracts/model-error.ts';

function fixture(geometry: Geometry): ModelRecipe {
  return {
    schemaVersion: '1.0.0',
    generatorVersion: 'forgepilot-static-1',
    modelId: 'model:geometry-fixture',
    name: 'Geometry fixture',
    units: 'meters',
    coordinateSystem: 'right-handed-y-up',
    parameters: [],
    materials: [{ id: 'material:test', name: 'Test', baseColor: [1, 1, 1, 1] }],
    parts: [
      {
        id: 'part:shape',
        name: 'Shape',
        materialId: 'material:test',
        parentId: null,
        geometry,
        transform: {
          translation: [0, 0, 0],
          rotation: [0, 0, 0, 1],
          scale: [1, 1, 1],
        },
      },
    ],
  };
}
const build = (r: ModelRecipe) => buildModelGeometry(JSON.stringify(r));
const hash = (value: unknown) =>
  createHash('sha256').update(JSON.stringify(value)).digest('hex');
const concave: Geometry = {
  kind: 'extrusion',
  depth: 2,
  outline: [
    [0, 0],
    [2, 0],
    [2, 1],
    [1, 1],
    [1, 2],
    [0, 2],
  ],
};
if (process.argv.includes('--hash-child')) {
  console.log(hash(build(fixture(concave))));
} else {
  function close(actual: number, expected: number) {
    assert.ok(Math.abs(actual - expected) < 1e-8, `${actual} != ${expected}`);
  }
  function volume(mesh: ModelMesh) {
    let sum = 0;
    const p = mesh.positions;
    for (let i = 0; i < p.length; i += 9) {
      sum +=
        p[i] * (p[i + 4] * p[i + 8] - p[i + 5] * p[i + 7]) +
        p[i + 1] * (p[i + 5] * p[i + 6] - p[i + 3] * p[i + 8]) +
        p[i + 2] * (p[i + 3] * p[i + 7] - p[i + 4] * p[i + 6]);
    }
    return sum / 6;
  }
  function valid(mesh: ModelMesh) {
    assert.equal(mesh.positions.length, mesh.normals.length);
    assert.equal(mesh.uvs.length, mesh.indices.length * 2);
    assert.equal(mesh.positions.length, mesh.indices.length * 3);
    assert.ok(mesh.positions.every(Number.isFinite));
    assert.ok(mesh.uvs.every(Number.isFinite));
    for (let i = 0; i < mesh.normals.length; i += 3)
      close(Math.hypot(...mesh.normals.slice(i, i + 3)), 1);
    mesh.indices.forEach((i) =>
      assert.ok(Number.isInteger(i) && i >= 0 && i < mesh.positions.length / 3),
    );
  }
  const cases: [Geometry, number, number | null][] = [
    [{ kind: 'box', size: [2, 3, 4] }, 12, 24],
    [{ kind: 'plane', size: [2, 4] }, 2, null],
    [{ kind: 'sphere', radius: 1, segments: 24, rings: 12 }, 528, null],
    [
      { kind: 'cylinder', radius: 1, height: 2, segments: 24 },
      96,
      24 * Math.sin((2 * Math.PI) / 24),
    ],
    [concave, 20, 6],
    [{ ...concave, outline: [...concave.outline].reverse() }, 20, 6],
  ];
  for (const [geometry, triangles, expectedVolume] of cases) {
    const result = build(fixture(geometry));
    assert.equal(result.triangleCount, triangles);
    valid(result.meshes[0]);
    if (expectedVolume !== null)
      close(volume(result.meshes[0]), expectedVolume);
    if (geometry.kind === 'sphere')
      assert.ok(
        volume(result.meshes[0]) > 4 && volume(result.meshes[0]) < 4.19,
      );
    if (geometry.kind === 'plane')
      for (let i = 1; i < result.meshes[0].normals.length; i += 3)
        close(result.meshes[0].normals[i], 1);
  }
  const parent = fixture({ kind: 'box', size: [1, 1, 1] });
  parent.parts[0].transform.rotation = [0, 0, Math.SQRT1_2, Math.SQRT1_2];
  parent.parts[0].transform.scale = [2, 1, 1];
  parent.parts.push({
    ...structuredClone(parent.parts[0]),
    id: 'part:child',
    parentId: 'part:shape',
    transform: {
      translation: [1, 0, 0],
      rotation: [0, 0, 0, 1],
      scale: [1, 1, 1],
    },
    array: { instanceIds: ['part:child-copy'], step: [1, 0, 0] },
  });
  const transformed = build(parent);
  const child = transformed.meshes.find((p) => p.partId === 'part:child')!,
    copy = transformed.meshes.find((p) => p.partId === 'part:child-copy')!;
  close(child.bounds.min[0], -0.5);
  close(child.bounds.max[0], 0.5);
  close(child.bounds.min[1], 1);
  close(child.bounds.max[1], 3);
  close(copy.bounds.min[1], 3);
  close(copy.bounds.max[1], 5);
  close(volume(child), 2);
  valid(child);
  assert.equal(copy.sourcePartId, 'part:child');
  assert.equal(
    hash(build({ ...parent, parts: [...parent.parts].reverse() })),
    hash(transformed),
    'part list order must not alter the built geometry',
  );
  const desk = fixture({
    kind: 'box',
    size: [{ parameter: 'parameter:width' }, 0.1, 1],
  });
  desk.parameters = [{ id: 'parameter:width', value: 2 }];
  for (let i = 0; i < 3; i++)
    desk.parts.push({
      ...structuredClone(desk.parts[0]),
      id: `part:drawer-${i}`,
      geometry: { kind: 'box', size: [0.4, 0.2, 0.5] },
      transform: {
        translation: [i * 0.5 - 0.5, -0.2, 0],
        rotation: [0, 0, 0, 1],
        scale: [1, 1, 1],
      },
    });
  const before = build(desk);
  desk.parameters[0].value = 3;
  const after = build(desk);
  for (let i = 0; i < 3; i++)
    assert.deepEqual(
      before.meshes.find((m) => m.partId === `part:drawer-${i}`),
      after.meshes.find((m) => m.partId === `part:drawer-${i}`),
    );
  close(
    after.meshes.find((m) => m.partId === 'part:shape')!.bounds.max[0],
    1.5,
  );
  let rejected = 0;
  const rejects = (code: string, action: () => unknown) => {
    assert.throws(
      action,
      (e: unknown) =>
        e instanceof ModelDocumentError && e.diagnostic.code === code,
    );
    rejected++;
  };
  rejects('MODEL_OUTLINE_INTERSECTION', () =>
    build(
      fixture({
        kind: 'extrusion',
        depth: 1,
        outline: [
          [0, 0],
          [1, 1],
          [0, 1],
          [1, 0],
        ],
      }),
    ),
  );
  rejects('MODEL_OUTLINE_DEGENERATE', () =>
    build(
      fixture({
        kind: 'extrusion',
        depth: 1,
        outline: [
          [0, 0],
          [1, 0],
          [1, 0],
          [0, 1],
        ],
      }),
    ),
  );
  rejects('MODEL_TRIANGLE_BUDGET', () =>
    buildModelGeometry(JSON.stringify(desk), { triangleBudget: 1 }),
  );
  rejects('MODEL_BUILD_CANCELLED', () =>
    buildModelGeometry(JSON.stringify(desk), { shouldCancel: () => true }),
  );
  let calls = 0;
  rejects('MODEL_BUILD_CANCELLED', () =>
    buildModelGeometry(
      JSON.stringify(
        fixture({ kind: 'sphere', radius: 1, segments: 128, rings: 128 }),
      ),
      { shouldCancel: () => ++calls > 3 },
    ),
  );
  const large = fixture({
    kind: 'sphere',
    radius: 1,
    segments: 128,
    rings: 128,
  });
  large.parts[0].array = {
    instanceIds: ['part:a', 'part:b', 'part:c'],
    step: [3, 0, 0],
  };
  rejects('MODEL_TRIANGLE_BUDGET', () => build(large));
  const worldOverflow = fixture({ kind: 'box', size: [2, 2, 2] });
  worldOverflow.parts[0].transform.translation = [1000000, 0, 0];
  rejects('MODEL_WORLD_BOUNDS', () => build(worldOverflow));
  const expectedHash = hash(build(fixture(concave)));
  const artifactSource = JSON.stringify(fixture(concave));
  const artifact = buildModelArtifact(artifactSource);
  assert.equal(artifact.sourceHash, modelSourceHash(artifactSource));
  assert.equal(
    artifact.artifactHash,
    buildModelArtifact(artifactSource).artifactHash,
  );
  const whitespaceOnly = buildModelArtifact(`${artifactSource}\n`);
  assert.notEqual(artifact.sourceHash, whitespaceOnly.sourceHash);
  assert.equal(artifact.artifactHash, whitespaceOnly.artifactHash);
  assert.equal(artifact.partCount, 1);
  assert.equal(artifact.triangleCount, 20);
  assert.equal(artifact.materialCount, 1);
  const recolored = fixture(concave);
  recolored.materials[0].baseColor[0] = 0.2;
  assert.notEqual(
    buildModelArtifact(JSON.stringify(recolored)).artifactHash,
    artifact.artifactHash,
    'material edits must invalidate artifacts',
  );
  for (let i = 0; i < 20; i++)
    assert.equal(hash(build(fixture(concave))), expectedHash);
  for (let i = 0; i < 3; i++) {
    const childProcess = spawnSync(
      process.execPath,
      [fileURLToPath(import.meta.url), '--hash-child'],
      { encoding: 'utf8', windowsHide: true },
    );
    assert.equal(childProcess.status, 0, childProcess.stderr);
    assert.equal(childProcess.stdout.trim(), expectedHash);
  }
  const benchmark = fixture({
    kind: 'sphere',
    radius: 0.1,
    segments: 20,
    rings: 11,
  });
  benchmark.materials = Array.from({ length: 16 }, (_, i) => ({
    id: `material:slot-${i}`,
    name: `Slot ${i}`,
    baseColor: [i / 16, 0.5, 1, 1],
  }));
  const shape = benchmark.parts[0];
  benchmark.parts = Array.from({ length: 250 }, (_, i) => ({
    ...structuredClone(shape),
    id: `part:sphere-${i}`,
    materialId: benchmark.materials[i % 16].id,
    transform: {
      ...structuredClone(shape.transform),
      translation: [i * 0.3, 0, 0],
    },
  }));
  const samples: number[] = [];
  for (let i = 0; i < 20; i++) {
    const started = performance.now(),
      measured = build(benchmark);
    samples.push(performance.now() - started);
    assert.equal(measured.meshes.length, 250);
    assert.equal(measured.triangleCount, 100000);
    assert.equal(new Set(measured.meshes.map((m) => m.materialId)).size, 16);
  }
  samples.sort((a, b) => a - b);
  const p95Ms = samples[Math.ceil(samples.length * 0.95) - 1];
  assert.ok(p95Ms < 5000, `benchmark P95 ${p95Ms}ms`);
  console.log(
    JSON.stringify({
      gate: 'P35 geometry adapter',
      geometries: 5,
      negativeCases: rejected,
      repeatBuilds: 20,
      childProcesses: 3,
      meshHash: expectedHash,
      benchmark: {
        parts: 250,
        triangles: 100000,
        materials: 16,
        samples: samples.length,
        p95Ms: Math.round(p95Ms),
      },
      transactionAndResourceIntegrationValidated: false,
      result: 'passed',
    }),
  );
}
