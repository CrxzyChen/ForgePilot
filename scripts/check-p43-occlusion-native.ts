import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { build } from 'vite';
import electron from 'electron';
import { buildModelArtifact } from '../studio/model/model-build.ts';
import { exportModelGlb } from '../studio/model/model-glb.ts';
import { modelObservationViews } from '../studio/model/model-observation-views.ts';
import { captureModelObservation } from '../studio/model/model-observation-capture.ts';
import { modelPng } from './fixtures/model-png.ts';
import { readRgbaCapture } from './fixtures/read-rgba-capture.ts';
const evidence = mkdtempSync(resolve('artifacts/p43-occlusion-native-'));
const source = JSON.stringify({
  schemaVersion: '1.1.0',
  generatorVersion: 'forgepilot-static-2',
  modelId: 'model:ao-test',
  name: 'AO test',
  units: 'meters',
  coordinateSystem: 'right-handed-y-up',
  parameters: [],
  materials: [
    {
      id: 'material:surface',
      name: 'Surface',
      baseColor: [0.6, 0.4, 0.3, 1],
      baseColorTexture: { resourceId: 'image:data' },
    },
  ],
  parts: [
    {
      id: 'part:surface',
      name: 'Surface',
      parentId: null,
      materialId: 'material:surface',
      geometry: { kind: 'box', size: [1.5, 1.5, 0.2] },
      transform: {
        translation: [0, 0, 0],
        rotation: [0, 0, 0, 1],
        scale: [1, 1, 1],
      },
    },
  ],
});
const results = [],
  cases = [];
const lighting = {
  direction: [0, 0, -1] as [number, number, number],
  color: [1, 1, 1] as [number, number, number],
  intensity: 0,
  ambientIntensity: 1,
};
for (const mode of ['diffuse', 'toon', 'pbr', 'emission'])
  for (const [red, strength] of [
    [128, 0],
    [128, 1],
    [0, 1],
    [0, 0.5],
    [255, 1],
  ]) {
    const recipe = JSON.parse(source);
    delete recipe.materials[0].baseColorTexture;
    recipe.materials[0].occlusionTexture = {
      resourceId: 'image:normal',
      strength,
    };
    if (mode === 'toon')
      recipe.materials[0].toon = {
        threshold: 0.5,
        softness: 0.1,
        shadowColor: [0.3, 0.3, 0.3],
      };
    if (mode === 'pbr')
      recipe.materials[0].pbr = { metallic: 0.2, roughness: 0.5 };
    if (mode === 'emission') {
      recipe.materials[0].baseColor = [0, 0, 0, 1];
      recipe.materials[0].emissiveFactor = [0.2, 0.1, 0.05];
    }
    const effective = JSON.stringify(recipe),
      artifact = buildModelArtifact(effective),
      name = `${mode}-${red}-${strength}`;
    const png = modelPng(2, 255, 2, [red, 255, 0]);
    const exported = exportModelGlb(effective, {
      images: new Map([
        ['image:normal', { bytes: png, mimeType: 'image/png' as const }],
      ]),
      inspectorExecutable: resolve('target/debug/ai-game-player.exe'),
    });
    const bytes = Buffer.from(exported.bytes),
      hash = createHash('sha256').update(bytes).digest('hex');
    const exportedJson = JSON.parse(
      bytes.subarray(20, 20 + bytes.readUInt32LE(12)).toString(),
    );
    assert.equal(exportedJson.materials[0].occlusionTexture.strength, strength);
    assert.equal(exportedJson.materials[0].occlusionTexture.texCoord, 0);
    const views = modelObservationViews({
      artifact,
      expectedSourceHash: artifact.sourceHash,
      asset: {
        id: 'mesh:ao',
        kind: 'mesh',
        sourceHash: hash,
        projectPath: 'model.glb',
      },
      views: ['front'],
      viewport: [512, 512],
      lighting,
      focus: { center: [0, 0, 0], radius: (3.5 * Math.sin(Math.PI / 8)) / 1.2 },
    });
    const capture = await captureModelObservation({
      executable: resolve('target/debug/ai-game-player.exe'),
      glb: bytes,
      views,
      verifyCurrent: () => {},
    });
    const path = join(evidence, `${name}-native.png`);
    writeFileSync(path, Buffer.from(capture.images[0].data, 'base64'));
    writeFileSync(join(evidence, `${name}.glb`), bytes);
    const frame = readRgbaCapture(path),
      rgb = Array.from(
        frame.pixels.subarray((256 * 512 + 256) * 4, (256 * 512 + 256) * 4 + 3),
      );
    const ao = 1 - strength + (strength * red) / 255;
    [0.6, 0.4, 0.3].forEach((base, c) => {
      const linear =
          mode === 'emission'
            ? [0.2, 0.1, 0.05][c]
            : base * ao * (mode === 'pbr' ? 0.8 : 1),
        expected =
          255 *
          (linear <= 0.0031308
            ? linear * 12.92
            : 1.055 * linear ** (1 / 2.4) - 0.055);
      assert(
        Math.abs(rgb[c] - expected) < 2,
        JSON.stringify({ mode, red, strength, rgb, expected, c }),
      );
    });
    results.push({ mode, red, strength, rgb, hash });
    const geometry = artifact.geometry;
    cases.push({
      name,
      geometry,
      distance: 3.5,
      lighting,
      images: { 'image:normal': png.toString('base64') },
      scene: true,
      sceneNormal: [red, 255, 0, 255],
      sceneOptions: { lighting },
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
  { windowsHide: true, encoding: 'utf8', timeout: 60000 },
);
assert.equal(run.status, 0, run.stderr || run.stdout);
const comparisons = [];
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
  JSON.stringify(
    {
      result: 'passed',
      results,
      comparisons,
      scope:
        'recipe/export/native GLB and WebGL geometry; not publication or strict reimport',
    },
    null,
    2,
  ),
);
console.log(
  JSON.stringify({
    result: 'passed',
    evidence,
    cases: cases.length,
    comparisons,
  }),
);
