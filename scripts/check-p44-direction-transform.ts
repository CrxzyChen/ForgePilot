import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { build } from 'vite';
import electron from 'electron';
import { buildModelArtifact } from '../studio/model/model-build.ts';
import { exportModelGlb } from '../studio/model/model-glb.ts';
import { modelObservationViews } from '../studio/model/model-observation-views.ts';
import { captureModelObservation } from '../studio/model/model-observation-capture.ts';
import { readRgbaCapture } from './fixtures/read-rgba-capture.ts';
const evidence = mkdtempSync(resolve('artifacts/p44-direction-transform-'));
const source = JSON.stringify({
  schemaVersion: '1.1.0',
  generatorVersion: 'forgepilot-static-2',
  modelId: 'model:direction',
  name: 'Local direction test',
  units: 'meters',
  coordinateSystem: 'right-handed-y-up',
  parameters: [],
  materials: [
    {
      id: 'material:direction',
      name: 'Direction',
      baseColor: [0.6, 0.4, 0.3, 1],
      toon: {
        threshold: 0.5,
        softness: 0.2,
        shadowColor: [0.2, 0.1, 0.3],
        lightDirection: [-1, 0, 0],
      },
    },
  ],
  parts: [
    {
      id: 'part:sphere',
      name: 'Sphere',
      parentId: null,
      materialId: 'material:direction',
      geometry: { kind: 'sphere', radius: 1, segments: 64, rings: 32 },
      transform: {
        translation: [0, 0, 0],
        rotation: [0, 0, 0, 1],
        scale: [1, 1, 1],
      },
    },
  ],
});
const artifact = buildModelArtifact(source),
  glb = exportModelGlb(source);
const lighting = {
  direction: [0, -1, -1] as [number, number, number],
  color: [1, 1, 1] as [number, number, number],
  intensity: 1,
};
const cases = [];
for (const [name, angle, scale] of [
  ['identity', 0, [1, 1, 1]],
  ['rotate-half', Math.PI, [1, 1, 1]],
  ['rotate-quarter', Math.PI / 2, [1, 1, 1]],
  ['nonuniform', 0, [0.8, 1.2, 1.4]],
  ['mirror', 0, [-1, 1, 1]],
  ['rotate-scale', Math.PI / 3, [0.8, 1.1, 1.3]],
] as const) {
  const objectTransform = {
    position: [0, 0, 0] as [number, number, number],
    rotation: [0, Math.sin(angle / 2), 0, Math.cos(angle / 2)] as [
      number,
      number,
      number,
      number,
    ],
    scale: [...scale] as [number, number, number],
  };
  const views = modelObservationViews({
    artifact,
    expectedSourceHash: artifact.sourceHash,
    asset: {
      id: 'mesh:direction',
      kind: 'mesh',
      sourceHash: glb.sha256,
      projectPath: 'model.glb',
    },
    viewport: [512, 512],
    views: ['front'],
    lighting,
  });
  views[0].camera.transform3d.position = [0, 0, 4];
  views[0].snapshot = {
    ...views[0].snapshot,
    payload: {
      ...views[0].snapshot.payload,
      cameras: [views[0].camera],
      drawables: views[0].snapshot.payload.drawables.map((drawable) => ({
        ...drawable,
        transform3d: objectTransform,
      })),
    },
  };
  const capture = await captureModelObservation({
    executable: resolve('target/debug/ai-game-player.exe'),
    glb: glb.bytes,
    views,
    verifyCurrent: () => {},
  });
  writeFileSync(
    join(evidence, `${name}-native.png`),
    Buffer.from(capture.images[0].data, 'base64'),
  );
  cases.push({
    name,
    geometry: artifact.geometry,
    distance: 4,
    lighting,
    scene: true,
    sceneOptions: { distance: 4, lighting, objectTransform },
  });
}
await build({
  configFile: false,
  publicDir: false,
  logLevel: 'error',
  build: {
    outDir: evidence,
    emptyOutDir: false,
    minify: false,
    lib: {
      entry: resolve('scripts/fixtures/model-lighting-renderer.ts'),
      formats: ['iife'],
      name: 'LightingFixture',
      fileName: () => 'renderer.js',
    },
  },
});
writeFileSync(join(evidence, 'cases.json'), JSON.stringify(cases));
const run = spawnSync(
  electron as unknown as string,
  [resolve('scripts/fixtures/model-lighting-electron.mjs'), evidence],
  { windowsHide: true, encoding: 'utf8', timeout: 45000 },
);
assert.equal(run.status, 0, run.stderr || run.stdout);
const comparisons = [];
for (const { name } of cases) {
  const a = readRgbaCapture(join(evidence, `${name}-native.png`)).pixels,
    b = readRgbaCapture(join(evidence, `${name}-scene.png`)).pixels;
  let error = 0,
    bad = 0,
    count = 0,
    left = 0,
    right = 0;
  for (let y = 196; y < 316; y++)
    for (let x = 150; x < 362; x++) {
      const i = (y * 512 + x) * 4;
      for (let c = 0; c < 3; c++) {
        const delta = Math.abs(a[i + c] - b[i + c]);
        error += delta;
        if (delta > 3) bad++;
        count++;
      }
      if (x < 256) left += a[i];
      else right += a[i];
    }
  const meanError = error / count,
    badRatio = bad / count;
  assert(
    meanError < 1.5 && badRatio < 0.02,
    JSON.stringify({ name, meanError, badRatio }),
  );
  if (name === 'identity')
    assert(left > right + 10000, 'Local left light should illuminate left');
  if (name === 'rotate-half' || name === 'mirror')
    assert(right > left + 10000, `${name}: direction did not follow object`);
  comparisons.push({ name, meanError, badRatio, left, right });
}
writeFileSync(
  join(evidence, 'result.json'),
  JSON.stringify(
    {
      result: 'passed',
      comparisons,
      scope:
        'native versus production scene renderer; editor root-space behavior covered separately',
    },
    null,
    2,
  ),
);
console.log(JSON.stringify({ result: 'passed', evidence, comparisons }));
