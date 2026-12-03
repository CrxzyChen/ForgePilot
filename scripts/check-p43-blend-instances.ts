import { evidenceRun } from './test-support/run-storage.mjs';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { build } from 'vite';
import electron from 'electron';
import { buildModelArtifact } from '../studio/model/model-build.ts';
import { exportModelGlb } from '../studio/model/model-glb.ts';
import { modelObservationViews } from '../studio/model/model-observation-views.ts';
import { readRgbaCapture } from './fixtures/read-rgba-capture.ts';
import type { RuntimeRenderSnapshot, RuntimeAssetReference } from '../studio/contracts/runtime-session-protocol.ts';

const evidence = evidenceRun('p43-blend-instances');
const player = resolve('target/debug/ai-game-player.exe');
const definitions = [
  { name: 'green', color: [0, 1, 0, 1] },
  { name: 'blue', color: [0, 0, 1, 0.5] },
  { name: 'red', color: [1, 0, 0, 0.5] },
];
const assets: RuntimeAssetReference[] = [],
  resources = [];
let template: RuntimeRenderSnapshot | undefined;
for (const item of definitions) {
  const source = JSON.stringify({
    schemaVersion: '1.1.0',
    generatorVersion: 'forgepilot-static-2',
    modelId: `model:${item.name}`,
    name: item.name,
    units: 'meters',
    coordinateSystem: 'right-handed-y-up',
    parameters: [],
    materials: [
      {
        id: `material:${item.name}`,
        name: item.name,
        baseColor: item.color,
        ...(item.name === 'green' ? {} : { alphaMode: 'BLEND' }),
      },
    ],
    parts: [
      {
        id: `part:${item.name}`,
        name: item.name,
        parentId: null,
        materialId: `material:${item.name}`,
        geometry: { kind: 'box', size: [1.5, 1.5, 0.04] },
        transform: {
          translation: [0, 0, 0],
          rotation: [0, 0, 0, 1],
          scale: [1, 1, 1],
        },
      },
    ],
  });
  const artifact = buildModelArtifact(source),
    bytes = exportModelGlb(source, {
      images: new Map(),
      inspectorExecutable: player,
    }).bytes;
  const hash = createHash('sha256').update(bytes).digest('hex'),
    id = `mesh:${item.name}` as const,
    path = `${item.name}.glb`;
  writeFileSync(join(evidence, path), bytes);
  const asset: RuntimeAssetReference = {
    id,
    kind: 'mesh',
    sourceHash: hash,
    projectPath: path,
  };
  assets.push(asset);
  resources.push({
    key: `${id}@${hash}`,
    resourceId: id,
    expectedArtifactHash: hash,
    status: 'ready',
    data: {
      kind: 'resource-preview',
      requestId: id,
      resourceId: id,
      artifactHash: hash,
      path,
      preview: {
        draw: {
          geometry: artifact.geometry,
          textures: [],
          materialSettings: [
            { id: `material:${item.name}`, doubleSided: false },
          ],
          mirroredParts: [],
        },
        images: [],
      },
    },
  });
  template ??= modelObservationViews({
    artifact,
    expectedSourceHash: artifact.sourceHash,
    asset,
    views: ['front'],
    viewport: [512, 512],
    lighting: {
      direction: [0, 0, -1],
      color: [1, 1, 1],
      intensity: 0,
      ambientIntensity: 1,
    },
    focus: { center: [0, 0, 0], radius: (3.5 * Math.sin(Math.PI / 8)) / 1.2 },
  })[0].snapshot;
}
const rows: Array<{
  name: string;
  snapshot: RuntimeRenderSnapshot;
  linear: number[];
}> = [];
for (const [name, yaw, greenZ, reverse, mirror] of [
  ['front', 0, -0.6, false, false],
  ['front-reversed', 0, -0.6, true, false],
  ['back-occluded', Math.PI, -0.6, false, false],
  ['back-overlap', Math.PI, 0.6, false, false],
  ['back-reversed', Math.PI, 0.6, true, false],
  ['back-mirrored', Math.PI, 0.6, true, true],
  ['front-restored', 0, -0.6, false, false],
] as const) {
  const base = template!.payload.drawables[0];
  const drawables = assets.map((asset, i) => ({
    ...base,
    id: `draw:${definitions[i].name}` as const,
    objectId: `object:${definitions[i].name}` as const,
    asset,
    transform3d: {
      position: [0, 0, [greenZ, -0.2, 0.2][i]] as const,
      rotation: [0, 0, 0, 1] as const,
      scale: [mirror ? -1 : 1, 1, 1] as const,
    },
  }));
  if (reverse) drawables.reverse();
  const snapshot: RuntimeRenderSnapshot = {
    ...template!,
    sequence: rows.length + 1,
    payload: {
      ...template!.payload,
      resources: assets,
      drawables,
      cameras: [
        {
          ...template!.payload.cameras[0],
          transform3d: {
            position: [3.5 * Math.sin(yaw), 0, 3.5 * Math.cos(yaw)],
            rotation: [0, Math.sin(yaw / 2), 0, Math.cos(yaw / 2)],
            scale: [1, 1, 1],
          },
        },
      ],
    },
  };
  rows.push({
    name,
    snapshot,
    linear:
      name === 'back-occluded'
        ? [0, 1, 0]
        : yaw === 0
          ? [0.5, 0.25, 0.25]
          : [0.25, 0.25, 0.5],
  });
  writeFileSync(join(evidence, `${name}.json`), JSON.stringify(snapshot));
  const run = spawnSync(
    player,
    [
      '--render-snapshot',
      join(evidence, `${name}.json`),
      '--asset-root',
      evidence,
      '--output',
      join(evidence, `${name}-native.png`),
      '--width',
      '512',
      '--height',
      '512',
    ],
    { windowsHide: true, encoding: 'utf8', timeout: 30000 },
  );
  assert.equal(run.status, 0, run.stderr || run.stdout);
}
await build({
  configFile: false,
  publicDir: false,
  logLevel: 'error',
  build: {
    outDir: evidence,
    emptyOutDir: false,
    lib: {
      entry: resolve('scripts/fixtures/blend-instance-renderer.ts'),
      formats: ['iife'],
      name: 'BlendInstances',
      fileName: () => 'renderer.js',
    },
  },
});
writeFileSync(
  join(evidence, 'input.json'),
  JSON.stringify({ rows, resources }),
);
const run = spawnSync(
  electron as unknown as string,
  [resolve('scripts/fixtures/blend-instance-electron.mjs'), evidence],
  { windowsHide: true, encoding: 'utf8', timeout: 60000 },
);
assert.equal(run.status, 0, run.stderr || run.stdout);
const results = [];
for (const row of rows) {
  const samples: Record<string, number[]> = {};
  for (const consumer of ['native', 'scene']) {
    const frame = readRgbaCapture(
      join(evidence, `${row.name}-${consumer}.png`),
    );
    const rgb = Array.from(
      frame.pixels.subarray((256 * 512 + 256) * 4, (256 * 512 + 256) * 4 + 3),
    );
    samples[consumer] = rgb;
    row.linear.forEach((value, i) => {
      const expected =
        255 *
        (value <= 0.0031308
          ? 12.92 * value
          : 1.055 * value ** (1 / 2.4) - 0.055);
      assert(
        Math.abs(rgb[i] - expected) < 3,
        JSON.stringify({ name: row.name, consumer, rgb, expected, i }),
      );
    });
  }
  results.push({
    name: row.name,
    native: samples.native,
    scene: samples.scene,
  });
}
assert.deepEqual(
  results[0].scene,
  results.at(-1)!.scene,
  'Returning to original camera must restore the original image center',
);
writeFileSync(
  join(evidence, 'result.json'),
  JSON.stringify(
    {
      result: 'passed',
      separateResources: 3,
      singleWebGlSession: true,
      resourceWorker: false,
      results,
    },
    null,
    2,
  ),
);
console.log(JSON.stringify({ result: 'passed', evidence, results }));
