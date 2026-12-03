import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { build } from 'vite';
import electron from 'electron';
import { buildModelArtifact } from '../studio/model/model-build.ts';
import { exportModelGlb } from '../studio/model/model-glb.ts';
import { modelObservationLighting } from '../studio/model/model-observation-lighting.ts';
import { modelObservationViews } from '../studio/model/model-observation-views.ts';
import { captureModelObservation } from '../studio/model/model-observation-capture.ts';
import { readRgbaCapture } from './fixtures/read-rgba-capture.ts';
const base = {
  direction: [0, 0, -1] as [number, number, number],
  color: [1, 1, 1] as [number, number, number],
  intensity: 0,
};
for (const invalid of [-1, 1.01, NaN, Infinity, null, '0'])
  assert.throws(() =>
    modelObservationLighting({ ...base, ambientIntensity: invalid }),
  );
assert.equal(modelObservationLighting(base)?.ambientIntensity, undefined);
assert.equal(
  modelObservationLighting({ ...base, ambientIntensity: 0 })?.ambientIntensity,
  0,
);
const evidence = mkdtempSync(resolve('artifacts/p44-ambient-'));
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
const cases = [];
const displayMode = process.argv.includes('--display');
const kinds = displayMode
  ? ['display-toe', 'display-mid', 'display-white', 'display-clip']
  : ['diffuse', 'toon', 'pbr', 'emission'];
for (const kind of kinds)
  for (const fill of displayMode ? [0, 1] : [undefined, 0, 0.22, 1]) {
    const name = `${kind}-${fill ?? 'default'}`;
    const material = {
      id: 'material:surface',
      name: 'Surface',
      baseColor: kind === 'emission' ? [0, 0, 0, 1] : [0.6, 0.4, 0.3, 1],
      ...(kind === 'toon'
        ? {
            toon: {
              threshold: 0.5,
              softness: 0.1,
              shadowColor: [0.3, 0.3, 0.3],
            },
          }
        : {}),
      ...(kind === 'pbr' ? { pbr: { metallic: 0.2, roughness: 0.5 } } : {}),
      ...(kind === 'emission' ? { emissiveFactor: [0.2, 0.1, 0.05] } : {}),
    };
    if (displayMode) {
      const rgb =
        kind === 'display-toe'
          ? [0.001, 0.0031308, 0.01]
          : kind === 'display-mid'
            ? [0.18, 0.5, 0.8]
            : kind === 'display-white'
              ? [1, 1, 1]
              : [0.8, 0.8, 0.8];
      material.baseColor = [...rgb, 1];
      if (kind === 'display-clip') material.emissiveFactor = [0.8, 0.8, 0.8];
    }
    const source = JSON.stringify({
      schemaVersion: '1.1.0',
      generatorVersion: 'forgepilot-static-2',
      modelId: 'model:ambient',
      name: 'Ambient',
      units: 'meters',
      coordinateSystem: 'right-handed-y-up',
      parameters: [],
      materials: [material],
      parts: [
        {
          id: 'part:surface',
          name: 'Surface',
          parentId: null,
          materialId: material.id,
          geometry: { kind: 'box', size: [1.5, 1.5, 0.2] },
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
      ...base,
      ...(fill !== undefined ? { ambientIntensity: fill } : {}),
    };
    const views = modelObservationViews({
      artifact,
      expectedSourceHash: artifact.sourceHash,
      asset: {
        id: 'mesh:ambient',
        kind: 'mesh',
        sourceHash: glb.sha256,
        projectPath: 'model.glb',
      },
      viewport: [512, 512],
      views: ['front'],
      lighting,
      focus: { center: [0, 0, 0], radius: (3.5 * Math.sin(Math.PI / 8)) / 1.2 },
    });
    assert.equal(views[0].snapshot.payload.lights[0].ambientIntensity, fill);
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
      distance: 3.5,
      lighting,
      scene: true,
      sceneOptions: { lighting },
      expectedLinear: displayMode
        ? material.baseColor
            .slice(0, 3)
            .map(
              (v, i) =>
                v * (fill ?? 0.22) + (material.emissiveFactor?.[i] ?? 0),
            )
        : undefined,
    });
  }
writeFileSync(join(evidence, 'cases.json'), JSON.stringify(cases));
const run = spawnSync(
  electron as unknown as string,
  [resolve('scripts/fixtures/model-lighting-electron.mjs'), evidence],
  { windowsHide: true, encoding: 'utf8', timeout: 60000 },
);
assert.equal(run.status, 0, run.stderr || run.stdout);
const pixel = (name: string, consumer: string) => {
  const frame = readRgbaCapture(join(evidence, `${name}-${consumer}.png`));
  return Array.from(
    frame.pixels.subarray((256 * 512 + 256) * 4, (256 * 512 + 256) * 4 + 3),
  );
};
for (const kind of displayMode ? [] : kinds)
  for (const consumer of ['native', 'editor', 'scene']) {
    assert.deepEqual(
      pixel(`${kind}-default`, consumer),
      pixel(`${kind}-0.22`, consumer),
      'Absent ambient must preserve legacy default',
    );
    if (kind === 'emission')
      assert.deepEqual(
        pixel(`${kind}-0`, consumer),
        pixel(`${kind}-1`, consumer),
        'Ambient must not modify emission',
      );
    else {
      assert.deepEqual(
        pixel(`${kind}-0`, consumer),
        [0, 0, 0],
        'No light and no ambient must be black',
      );
      assert(
        pixel(`${kind}-1`, consumer)[0] >
          pixel(`${kind}-0.22`, consumer)[0] + 20,
      );
    }
  }
const comparisons = [];
const displaySamples = [];
for (const { name, expectedLinear } of cases) {
  if (!expectedLinear) continue;
  const expected = expectedLinear.map((value) => {
    const v = Math.min(1, Math.max(0, value));
    return Math.round(
      255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055),
    );
  });
  for (const consumer of ['native', 'editor', 'scene']) {
    const actual = pixel(name, consumer);
    actual.forEach((value, channel) =>
      assert(
        Math.abs(value - expected[channel]) <= 1,
        JSON.stringify({ name, consumer, actual, expected }),
      ),
    );
    displaySamples.push({ name, consumer, expectedLinear, expected, actual });
  }
}
for (const { name } of cases)
  for (const consumer of ['editor', 'scene']) {
    const a = readRgbaCapture(join(evidence, `${name}-native.png`)),
      b = readRgbaCapture(join(evidence, `${name}-${consumer}.png`));
    let total = 0,
      count = 0;
    for (let y = 200; y < 312; y++)
      for (let x = 200; x < 312; x++)
        for (let c = 0; c < 3; c++) {
          const i = (y * 512 + x) * 4 + c;
          total += Math.abs(a.pixels[i] - b.pixels[i]);
          count++;
        }
    const error = total / count;
    assert(error < 1.5, JSON.stringify({ name, consumer, error }));
    comparisons.push({ name, consumer, error });
  }
writeFileSync(
  join(evidence, 'result.json'),
  JSON.stringify({ result: 'passed', comparisons, displaySamples }, null, 2),
);
console.log(
  JSON.stringify({
    result: 'passed',
    evidence,
    cases: cases.length,
    comparisons,
  }),
);
