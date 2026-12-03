import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { build } from 'vite';
import electron from 'electron';
import { buildModelArtifact } from '../studio/model/model-build.ts';
import { exportModelGlb } from '../studio/model/model-glb.ts';
import { modelObservationViews } from '../studio/model/model-observation-views.ts';
import { captureModelObservation } from '../studio/model/model-observation-capture.ts';
import { readRgbaCapture } from './fixtures/read-rgba-capture.ts';
import { DEFAULT_MODEL_LIGHTING } from '../studio/model/model-observation-lighting.ts';
const evidence = mkdtempSync(resolve('artifacts/p44-lighting-'));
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
const cases = [];
for (const name of [
  'diffuse',
  'toon',
  'colored',
  'four',
  'eight',
  'direction-left',
  'direction-right',
  'outline',
  'direction-outline',
  'emission',
  'emission-dark',
  'emission-bright',
]) {
  const source = JSON.stringify({
    schemaVersion: '1.1.0',
    generatorVersion: 'forgepilot-static-2',
    modelId: 'model:light-test',
    name: 'Lighting',
    units: 'meters',
    coordinateSystem: 'right-handed-y-up',
    parameters: [],
    materials: [
      {
        id: 'material:surface',
        name: 'Surface',
        baseColor: [0.6, 0.4, 0.3, 1],
        ...(name === 'diffuse'
          ? {}
          : {
              toon: {
                threshold: 0.5,
                softness: name === 'four' || name === 'eight' ? 0 : 0.2,
                shadowColor: [0.3, 0.15, 0.4],
                ...(name === 'direction-left'
                  ? { lightDirection: [-1, 0, 0] }
                  : name === 'direction-right'
                    ? { lightDirection: [1, 0, 0] }
                    : name === 'direction-outline'
                      ? { lightDirection: [-1, 0, 0] }
                      : {}),
                ...(name === 'four'
                  ? { bands: 4 }
                  : name === 'eight'
                    ? { bands: 8 }
                    : {}),
              },
            }),
      },
    ],
    parts: [
      {
        id: 'part:sphere',
        name: 'Sphere',
        parentId: null,
        materialId: 'material:surface',
        geometry: { kind: 'sphere', radius: 1, segments: 64, rings: 32 },
        transform: {
          translation: [0, 0, 0],
          rotation: [0, 0, 0, 1],
          scale: [1, 1, 1],
        },
      },
    ],
  });
  const withOutline = JSON.parse(source);
  if (name === 'outline' || name === 'direction-outline')
    withOutline.materials[0].outline = { width: 0.05, color: [0.9, 0.01, 0.2] };
  if (name.startsWith('emission'))
    withOutline.materials[0].emissiveFactor = [0.2, 0.4, 0.1];
  if (name.startsWith('emission-'))
    withOutline.materials[0].baseColor = [0, 0, 0, 1];
  const effectiveSource =
    name === 'outline' ||
    name === 'direction-outline' ||
    name.startsWith('emission')
      ? JSON.stringify(withOutline)
      : source;
  const artifact = buildModelArtifact(effectiveSource),
    glb = exportModelGlb(effectiveSource);
  const lighting =
    name === 'colored'
      ? {
          direction: [0.2, -0.5, -0.8] as [number, number, number],
          color: [0.4, 0.7, 1] as [number, number, number],
          intensity: 0.6,
        }
      : name.startsWith('emission-')
        ? {
            direction: [1, 0, 0] as [number, number, number],
            color: [1, 0, 0] as [number, number, number],
            intensity: name === 'emission-dark' ? 0 : 8,
          }
        : undefined;
  const views = modelObservationViews({
    artifact,
    expectedSourceHash: artifact.sourceHash,
    asset: {
      id: 'mesh:light',
      kind: 'mesh',
      sourceHash: glb.sha256,
      projectPath: 'model.glb',
    },
    viewport: [512, 512],
    views: ['front'],
    lighting,
  });
  const native = await captureModelObservation({
    executable: resolve('target/debug/ai-game-player.exe'),
    glb: glb.bytes,
    views,
    verifyCurrent: () => {},
  });
  writeFileSync(
    join(evidence, `${name}-native.png`),
    Buffer.from(native.images[0].data, 'base64'),
  );
  cases.push({
    name,
    geometry: artifact.geometry,
    distance: views[0].camera.transform3d.position[2],
    lighting,
    scene: true,
    sceneOptions: {
      distance: views[0].camera.transform3d.position[2],
      lighting: lighting ?? DEFAULT_MODEL_LIGHTING,
    },
  });
}
writeFileSync(join(evidence, 'cases.json'), JSON.stringify(cases));
const result = spawnSync(
  electron as unknown as string,
  [resolve('scripts/fixtures/model-lighting-electron.mjs'), evidence],
  { windowsHide: true, encoding: 'utf8', timeout: 45000 },
);
assert.equal(
  result.status,
  0,
  result.stderr || result.stdout || String(result.error),
);
const comparisons = [];
for (const { name } of cases) {
  for (const consumer of ['editor', 'scene']) {
    const a = readRgbaCapture(join(evidence, `${name}-native.png`)),
      b = readRgbaCapture(join(evidence, `${name}-${consumer}.png`));
    let total = 0,
      count = 0,
      bad = 0;
    for (let y = 156; y < 356; y++)
      for (let x = 156; x < 356; x++) {
        if (Math.hypot(x - 256, y - 256) > 95) continue;
        const i = (y * 512 + x) * 4;
        for (let c = 0; c < 3; c++) {
          const error = Math.abs(a.pixels[i + c] - b.pixels[i + c]);
          total += error;
          count++;
          if (error > 3) bad++;
        }
      }
    const meanError = total / count,
      badRatio = bad / count;
    assert(
      meanError < 1.5 && badRatio < 0.02,
      JSON.stringify({ name, consumer, meanError, badRatio }),
    );
    comparisons.push({ name, consumer, meanError, badRatio, samples: count });
    if (name === 'outline' || name === 'direction-outline') {
      const stroke = (pixels: Uint8Array) => {
        let count = 0;
        for (let i = 0; i < pixels.length; i += 4)
          if (
            pixels[i] > 180 &&
            pixels[i + 1] < 70 &&
            pixels[i + 2] > 80 &&
            pixels[i + 2] < 160
          )
            count++;
        return count;
      };
      const nativeStroke = stroke(a.pixels),
        editorStroke = stroke(b.pixels);
      assert(
        nativeStroke > 500 &&
          Math.abs(nativeStroke - editorStroke) / nativeStroke < 0.25,
        JSON.stringify({ nativeStroke, editorStroke }),
      );
      const pinholes = (pixels: Uint8Array) => {
        const is = (i: number) =>
          pixels[i] > 180 &&
          pixels[i + 1] < 70 &&
          pixels[i + 2] > 80 &&
          pixels[i + 2] < 160;
        let holes = 0;
        for (let y = 1; y < 511; y++)
          for (let x = 1; x < 511; x++) {
            const i = (y * 512 + x) * 4;
            if (!is(i) && is(i - 4) && is(i + 4)) holes++;
          }
        return holes;
      };
      const nativePinholes = pinholes(a.pixels),
        editorPinholes = pinholes(b.pixels);
      assert.equal(nativePinholes, 0, 'Native outline has one-pixel seam gaps');
      assert.equal(editorPinholes, 0, 'Editor outline has one-pixel seam gaps');
      writeFileSync(
        join(evidence, `${name}-pixels-${consumer}.json`),
        JSON.stringify({
          nativeStroke,
          editorStroke,
          nativePinholes,
          editorPinholes,
        }),
      );
    }
  }
}
for (const consumer of ['native', 'editor', 'scene'])
  assert.deepEqual(
    readRgbaCapture(join(evidence, `emission-dark-${consumer}.png`)).pixels,
    readRgbaCapture(join(evidence, `emission-bright-${consumer}.png`)).pixels,
    'Pure emission must not depend on direct light',
  );
const directionEffects = [];
for (const consumer of ['native', 'editor', 'scene']) {
  const a = readRgbaCapture(
    join(evidence, `direction-left-${consumer}.png`),
  ).pixels;
  const b = readRgbaCapture(
    join(evidence, `direction-right-${consumer}.png`),
  ).pixels;
  let leftDelta = 0,
    rightDelta = 0;
  for (let y = 196; y < 316; y++)
    for (let x = 176; x < 336; x++) {
      const i = (y * 512 + x) * 4;
      if (x < 256) leftDelta += a[i] - b[i];
      else rightDelta += a[i] - b[i];
    }
  assert(
    leftDelta > 10000 && rightDelta < -10000,
    `${consumer}: local direction must swap illuminated side, ${leftDelta}/${rightDelta}`,
  );
  directionEffects.push({ consumer, leftDelta, rightDelta });
}
writeFileSync(
  join(evidence, 'result.json'),
  JSON.stringify(
    {
      result: 'passed',
      pureEmissionLightIndependent: true,
      comparisons,
      directionEffects,
    },
    null,
    2,
  ),
);
console.log(JSON.stringify({ result: 'passed', evidence, comparisons }));
