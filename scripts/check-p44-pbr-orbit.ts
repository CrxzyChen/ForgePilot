import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { build } from 'vite';
import electron from 'electron';
import { buildModelArtifact } from '../studio/model/model-build.ts';
import { exportModelGlb } from '../studio/model/model-glb.ts';
import { modelObservationViews } from '../studio/model/model-observation-views.ts';
import { captureModelObservation } from '../studio/model/model-observation-capture.ts';
import { readRgbaCapture } from './fixtures/read-rgba-capture.ts';
const evidence = mkdtempSync(resolve('artifacts/p44-pbr-orbit-'));
const source = readFileSync(
    resolve('artifacts/p44-pbr-native-4YGcKq/metal-polished.model.json'),
    'utf8',
  ),
  artifact = buildModelArtifact(source),
  glb = exportModelGlb(source);
const lighting = {
  direction: [-0.6, -0.4, -1] as [number, number, number],
  color: [1, 1, 1] as [number, number, number],
  intensity: 1,
};
const cases = [];
for (const [name, yaw] of [
  ['front', 0],
  ['right', 0.5],
  ['left', -0.5],
] as const) {
  const views = modelObservationViews({
    artifact,
    expectedSourceHash: artifact.sourceHash,
    asset: {
      id: 'mesh:pbr',
      kind: 'mesh',
      sourceHash: createHash('sha256').update(glb.bytes).digest('hex'),
      projectPath: 'model.glb',
    },
    viewport: [512, 512],
    views: ['front'],
    lighting,
  });
  views[0].camera.transform3d.position = [
    3.5 * Math.sin(yaw),
    0,
    3.5 * Math.cos(yaw),
  ];
  views[0].camera.transform3d.rotation = [
    0,
    Math.sin(yaw / 2),
    0,
    Math.cos(yaw / 2),
  ];
  const capture = await captureModelObservation({
    executable: resolve('target/debug/ai-game-player.exe'),
    glb: glb.bytes,
    views,
    verifyCurrent: () => {},
  });
  writeFileSync(
    join(evidence, `${name}.png`),
    Buffer.from(capture.images[0].data, 'base64'),
  );
  cases.push({
    name,
    yaw,
    geometry: artifact.geometry,
    distance: 3.5,
    lighting,
    scene: true,
  });
}
await build({
  configFile: false,
  publicDir: false,
  logLevel: 'error',
  build: {
    outDir: evidence,
    emptyOutDir: false,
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
const comparisons = [],
  centers = [];
for (const { name } of cases) {
  const a = readRgbaCapture(join(evidence, `${name}.png`)).pixels;
  let weight = 0,
    weightedX = 0;
  for (let y = 156; y < 356; y++)
    for (let x = 156; x < 356; x++) {
      const red = a[(y * 512 + x) * 4];
      if (red > 230) {
        weight++;
        weightedX += x;
      }
    }
  assert(weight > 20, 'Expected visible specular highlight');
  centers.push({ name, x: weightedX / weight });
  for (const consumer of ['editor', 'scene']) {
    const b = readRgbaCapture(join(evidence, `${name}-${consumer}.png`)).pixels;
    let error = 0,
      n = 0,
      bad = 0;
    for (let y = 156; y < 356; y++)
      for (let x = 156; x < 356; x++) {
        if (Math.hypot(x - 256, y - 256) > 95) continue;
        for (let c = 0; c < 3; c++) {
          const delta = Math.abs(
            a[(y * 512 + x) * 4 + c] - b[(y * 512 + x) * 4 + c],
          );
          error += delta;
          n++;
          if (delta > 3) bad++;
        }
      }
    const row = { name, consumer, meanError: error / n, badRatio: bad / n };
    assert(row.meanError < 1.5 && row.badRatio < 0.02, JSON.stringify(row));
    comparisons.push(row);
  }
}
assert(
  Math.max(...centers.map((c) => c.x)) - Math.min(...centers.map((c) => c.x)) >
    20,
  'Highlight must move with view',
);
writeFileSync(
  join(evidence, 'result.json'),
  JSON.stringify(
    {
      result: 'passed',
      comparisons,
      centers,
      singleSampleDiagnostic: process.env.FORGEPILOT_TEST_SINGLE_SAMPLE === '1',
      discreteCameraViews: true,
      interactiveDragTested: false,
    },
    null,
    2,
  ),
);
console.log(
  JSON.stringify({
    result: 'passed',
    evidence,
    comparisons,
    centers,
    singleSampleDiagnostic: process.env.FORGEPILOT_TEST_SINGLE_SAMPLE === '1',
  }),
);
