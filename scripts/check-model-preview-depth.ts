import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { build } from 'vite';
import electron from 'electron';
import type {
  ModelGeometryResult,
  ModelMesh,
  Vector3,
} from '../studio/contracts/model-geometry.ts';
import {
  modelCameraDepthRange,
  pickModelPart,
  type ModelCamera,
} from '../studio/electron/renderer/model-picking.ts';
import { boxSelectModelParts } from '../studio/electron/renderer/model-box-selection.ts';
import { pickControlFace } from '../studio/electron/renderer/control-face-picking.ts';
import { pickControlCage } from '../studio/electron/renderer/control-mesh-picking.ts';
import { parseAnimationSource } from '../studio/resource-validation/animation-source.ts';
import { prepareAnimationPlaybackSource } from '../studio/animation/animation-playback-source.ts';
import { animationPreviewGpu } from '../studio/animation/animation-preview-gpu.ts';

function geometry(
  distance: number,
  planes: { id: string; depth: number }[],
): ModelGeometryResult {
  const meshes: ModelMesh[] = planes.map(({ id, depth }) => {
    const extent = depth * 0.25,
      z = distance - depth;
    return {
      partId: `part:${id}`,
      sourcePartId: `part:${id}`,
      materialId: `material:${id}`,
      positions: [
        -extent,
        -extent,
        z,
        extent,
        -extent,
        z,
        extent,
        extent,
        z,
        -extent,
        extent,
        z,
      ],
      normals: [0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1],
      uvs: [0, 0, 1, 0, 1, 1, 0, 1],
      indices: [0, 1, 2, 0, 2, 3],
      sourceVertexIds: [0, 1, 2, 3].map((i) => `vertex:${id}-${i}`),
      bounds: { min: [-extent, -extent, z], max: [extent, extent, z] },
    };
  });
  return {
    modelId: 'model:depth-fixture',
    generatorVersion: 'forgepilot-static-1',
    meshes,
    triangleCount: meshes.length * 2,
    materials: planes.map(({ id }) => ({
      id: `material:${id}`,
      name: id,
      baseColor: [0, 0, 0, 1],
      emissiveFactor: id === 'back' ? [1, 0, 1] : [0, 1, 0],
    })),
    bounds: {
      min: [0, 1, 2].map((a) =>
        Math.min(...meshes.map((m) => m.bounds.min[a])),
      ) as Vector3,
      max: [0, 1, 2].map((a) =>
        Math.max(...meshes.map((m) => m.bounds.max[a])),
      ) as Vector3,
    },
  };
}
const camera = (distance: number): ModelCamera => ({
  target: [0, 0, 0],
  distance,
  yaw: 0,
  pitch: 0,
});
const cpu: object[] = [];
for (const distance of [0.001, 0.025, 0.25, 5, 250, 10_000_000]) {
  const view = camera(distance),
    clip = modelCameraDepthRange(view);
  assert.equal(
    clip.far,
    distance * 10,
    'far range must not grow with near-plane precision',
  );
  assert.ok(Math.abs(clip.scale - clip.offset / clip.near + 1) < 1e-12);
  assert.ok(Math.abs(clip.scale - clip.offset / clip.far - 1) < 1e-12);
  for (const [label, depth, visible] of [
    ['before-near', clip.near * 0.99, false],
    ['after-near', clip.near * 1.01, true],
    ['before-far', clip.far * 0.99, true],
    ['after-far', clip.far * 1.01, false],
  ] as const) {
    const mesh = geometry(distance, [{ id: 'front', depth }]),
      m = mesh.meshes[0];
    assert.equal(
      pickModelPart(mesh, view, 128, 128, 256, 256),
      visible ? 'part:front' : null,
    );
    assert.deepEqual(
      boxSelectModelParts(mesh, view, 256, 256, [120, 120, 136, 136]),
      visible ? ['part:front'] : [],
    );
    const points = m.indices
      .slice(0, 3)
      .map((i) => m.positions.slice(i * 3, i * 3 + 3) as Vector3) as [
      Vector3,
      Vector3,
      Vector3,
    ];
    assert.equal(
      pickControlFace(
        [
          {
            faceId: 'face:front',
            vertexIds: ['vertex:a', 'vertex:b', 'vertex:c'],
            positions: points,
            normal: [0, 0, 1],
          },
        ],
        view,
        128,
        128,
        256,
        256,
      ),
      visible ? 'face:front' : null,
    );
    const cage = {
      schemaVersion: '1.0.0' as const,
      vertices: [
        { id: 'vertex:center', position: [0, 0, distance - depth] as Vector3 },
      ],
      edges: [],
      faces: [],
    };
    assert.equal(
      pickControlCage(cage, view, 128, 128, 256, 256, 'vertex', 6)?.id ?? null,
      visible ? 'vertex:center' : null,
    );
    cpu.push({ distance, label, depth, visible });
  }
}
for (const distance of [0, -1, NaN, Infinity])
  assert.throws(
    () => modelCameraDepthRange(camera(distance)),
    /MODEL_CAMERA_DEPTH_INVALID/,
  );

// A neutral moving two-layer sheet uses the real admitted animation packet and GPU skinning.
function animationFor(model: ModelGeometryResult, distance: number) {
  const identity = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  const sourceText = JSON.stringify({
    schemaVersion: '1.0.0',
    animationId: 'animation:depth-fixture',
    ticksPerSecond: 60,
    nodes: [],
    skeletons: [
      {
        id: 'skeleton:sheet',
        bones: [
          {
            id: 'bone:sheet',
            parentId: null,
            pose: {
              translation: [0, 0, 0],
              rotation: [0, 0, 0, 1],
              scale: [1, 1, 1],
            },
          },
        ],
      },
    ],
    skins: model.meshes.map((mesh) => ({
      id: `skin:${mesh.sourcePartId.slice(5)}`,
      skeletonId: 'skeleton:sheet',
      meshResourceId: model.modelId,
      meshPartId: mesh.sourcePartId,
      bindMatrix: identity,
      bindings: [{ boneId: 'bone:sheet', inverseBindMatrix: identity }],
      vertices: mesh.sourceVertexIds!.map((vertexId) => ({
        vertexId,
        influences: [{ boneId: 'bone:sheet', weight: 1 }],
      })),
    })),
    clips: [
      {
        id: 'clip:approach',
        durationTicks: 60,
        tracks: [
          {
            id: 'track:approach',
            target: { kind: 'bone', id: 'bone:sheet' },
            path: 'translation',
            interpolation: 'LINEAR',
            keys: [
              { id: 'key:start', tick: 0, value: [0, 0, 0] },
              { id: 'key:end', tick: 60, value: [0, 0, distance * 0.1] },
            ],
          },
        ],
      },
    ],
  });
  const source = parseAnimationSource(sourceText);
  return {
    source: prepareAnimationPlaybackSource(
      source,
      createHash('sha256').update(sourceText).digest('hex'),
    ),
    meshResourceId: model.modelId,
    bounds: model.bounds!,
    clips: [{ id: 'clip:approach', name: 'Approach' }],
    parts: model.meshes.map((mesh) => {
      const bindingId = `skin:${mesh.sourcePartId.slice(5)}`;
      const { packet } = animationPreviewGpu(
        source,
        bindingId,
        model.modelId,
        mesh,
      );
      return {
        partId: mesh.partId,
        sourcePartId: mesh.sourcePartId,
        kind: 'skin' as const,
        bindingId,
        boneIds: packet.boneIds,
        vertexBytes: [...packet.vertexBytes],
        vertexCount: mesh.indices.length,
      };
    }),
  };
}
const cases = [];
for (const distance of [0.0025, 0.25, 25]) {
  for (const reverse of [false, true]) {
    const planes = [
      { id: 'back', depth: distance * 1.0004 },
      { id: 'front', depth: distance },
    ];
    if (reverse) planes.reverse();
    const model = geometry(distance, planes);
    for (const tick of [null, 0, 30, 60])
      cases.push({
        name: `thin-${distance}-${reverse ? 'front-first' : 'back-first'}-${tick === null ? 'static' : `skin-${tick}`}`,
        geometry: model,
        camera: camera(distance),
        ...(tick === null
          ? {}
          : { animation: animationFor(model, distance), tick }),
        expectedGreen: true,
      });
  }
}
for (const distance of [0.025, 0.25, 2.5]) {
  const view = camera(distance),
    { near, far } = modelCameraDepthRange(view);
  for (const [label, depth, expectedGreen] of [
    ['near-out', near * 0.99, false],
    ['near-in', near * 1.01, true],
    ['far-in', far * 0.99, true],
    ['far-out', far * 1.01, false],
  ] as const)
    cases.push({
      name: `clip-${distance}-${label}`,
      geometry: geometry(distance, [{ id: 'front', depth }]),
      camera: view,
      expectedGreen,
    });
}
const evidence = mkdtempSync(resolve('artifacts/model-preview-depth-'));
writeFileSync(join(evidence, 'cases.json'), JSON.stringify(cases));
await build({
  configFile: false,
  publicDir: false,
  logLevel: 'error',
  build: {
    outDir: evidence,
    emptyOutDir: false,
    lib: {
      entry: resolve('scripts/fixtures/model-depth-renderer.ts'),
      formats: ['iife'],
      name: 'DepthFixture',
      fileName: () => 'renderer.js',
    },
  },
});
const result = spawnSync(
  electron as unknown as string,
  [resolve('scripts/fixtures/model-depth-electron.mjs'), evidence],
  {
    windowsHide: true,
    encoding: 'utf8',
    timeout: 60000,
    env: { ...process.env, ELECTRON_RUN_AS_NODE: undefined },
  },
);
assert.equal(
  result.status,
  0,
  result.stderr || result.stdout || String(result.error),
);
const gpu = JSON.parse(
  readFileSync(join(evidence, 'gpu-results.json'), 'utf8'),
) as {
  name: string;
  green: number;
  magenta: number;
  sampledPixels: number;
  depthBits: number;
  fittedBoundsVisible: boolean;
}[];
assert.equal(gpu.length, cases.length);
for (const [index, row] of gpu.entries()) {
  assert.equal(row.name, cases[index].name);
  assert.equal(
    row.fittedBoundsVisible,
    true,
    `${row.name}: initial/reset framing clips the fitted bounds`,
  );
  assert.equal(row.magenta, 0, `${row.name}: hidden back sheet leaked`);
  assert.equal(
    row.green,
    cases[index].expectedGreen ? row.sampledPixels : 0,
    `${row.name}: shared depth clipping mismatch`,
  );
}
writeFileSync(
  join(evidence, 'report.json'),
  JSON.stringify(
    {
      status: 'PASS',
      cpuCases: cpu,
      gpuCases: gpu,
      scope:
        'Neutral layers; static and admitted GPU skin playback; zoom clipping and all four CPU selection paths. No active Studio or project modification.',
    },
    null,
    2,
  ),
);
console.log(
  JSON.stringify({
    status: 'PASS',
    cpuCases: cpu.length,
    gpuCases: gpu.length,
    evidence,
  }),
);
