import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { build } from 'vite';
import electron from 'electron';
import { readGlbContainer } from '../studio/model/model-glb-container.ts';
import { buildModelArtifact } from '../studio/model/model-build.ts';
import { modelObservationViews } from '../studio/model/model-observation-views.ts';
import { captureModelObservation } from '../studio/model/model-observation-capture.ts';
import { modelPng } from './fixtures/model-png.ts';
import { readRgbaCapture } from './fixtures/read-rgba-capture.ts';
const evidence = mkdtempSync(resolve('artifacts/p44-pbr-texture-')),
  source = readFileSync(
    resolve('artifacts/p44-pbr-native-4YGcKq/metal-polished.model.json'),
    'utf8',
  ),
  artifact = buildModelArtifact(source);
const container = readGlbContainer(
  readFileSync(resolve('artifacts/p44-pbr-native-4YGcKq/metal-polished.glb')),
);
const results = new Map<string, Uint8Array>();
const cases = [];
type TextureFixture = {
  materials: {
    pbrMetallicRoughness: {
      metallicFactor: number;
      roughnessFactor: number;
      metallicRoughnessTexture?: { index: number; texCoord: number };
    };
  }[];
  bufferViews: { buffer: number; byteOffset: number; byteLength: number }[];
  buffers: { byteLength: number }[];
  images?: { bufferView: number; mimeType: string }[];
  samplers?: {
    minFilter: number;
    magFilter: number;
    wrapS: number;
    wrapT: number;
  }[];
  textures?: { source: number; sampler: number }[];
};
for (const [name, metal, rough, rgba] of [
  ['scalar', 64 / 255, 128 / 255, null],
  ['mapped', 1, 1, [0, 128, 64, 0]],
  ['unused', 1, 1, [255, 128, 64, 255]],
  ['zero-scalar', 0, 0, null],
  ['zero-mapped', 0, 0, [13, 128, 64, 255]],
  ['pattern', 1, 1, [0, 128, 64, 255]],
] as const) {
  const doc = structuredClone(container.document) as unknown as TextureFixture;
  let bin = Buffer.from(container.binary!);
  const image =
    name === 'pattern'
      ? modelPng(
          64,
          255,
          64,
          [0, 0, 0],
          (x, y) => [
            x * 4,
            y < 21 ? 64 : y < 47 ? 192 : 128,
            x < 19 ? 0 : x < 43 ? 255 : 64,
          ],
          (x, y) => ((x + y) % 2 ? 0 : 255),
        )
      : rgba
        ? modelPng(1, rgba[3], 1, [rgba[0], rgba[1], rgba[2]])
        : null;
  cases.push({
    name,
    geometry: artifact.geometry,
    distance: 3.5,
    lighting: { direction: [-0.6, -0.4, -1], color: [1, 1, 1], intensity: 1 },
    pbr: { 'material:surface': { metallic: metal, roughness: rough } },
    images: image ? { 'image:pbr': image.toString('base64') } : {},
    pbrMaps: image ? { 'material:surface': { resourceId: 'image:pbr' } } : {},
  });
  doc.materials[0].pbrMetallicRoughness.metallicFactor = metal;
  doc.materials[0].pbrMetallicRoughness.roughnessFactor = rough;
  if (image) {
    const png = image;
    const view = doc.bufferViews.length;
    doc.bufferViews.push({
      buffer: 0,
      byteOffset: bin.length,
      byteLength: png.length,
    });
    bin = Buffer.concat([bin, png, Buffer.alloc((4 - (png.length % 4)) % 4)]);
    doc.buffers[0].byteLength = bin.length;
    doc.images = [{ bufferView: view, mimeType: 'image/png' }];
    doc.samplers = [
      { minFilter: 9728, magFilter: 9728, wrapS: 10497, wrapT: 10497 },
    ];
    doc.textures = [{ source: 0, sampler: 0 }];
    doc.materials[0].pbrMetallicRoughness.metallicRoughnessTexture = {
      index: 0,
      texCoord: 0,
    };
  }
  const json = Buffer.from(JSON.stringify(doc)),
    padded = Buffer.alloc(Math.ceil(json.length / 4) * 4, 32);
  json.copy(padded);
  const bytes = Buffer.alloc(28 + padded.length + bin.length);
  bytes.writeUInt32LE(0x46546c67, 0);
  bytes.writeUInt32LE(2, 4);
  bytes.writeUInt32LE(bytes.length, 8);
  bytes.writeUInt32LE(padded.length, 12);
  bytes.writeUInt32LE(0x4e4f534a, 16);
  padded.copy(bytes, 20);
  bytes.writeUInt32LE(bin.length, 20 + padded.length);
  bytes.writeUInt32LE(0x004e4942, 24 + padded.length);
  bin.copy(bytes, 28 + padded.length);
  const views = modelObservationViews({
    artifact,
    expectedSourceHash: artifact.sourceHash,
    asset: {
      id: 'mesh:pbr',
      kind: 'mesh',
      sourceHash: createHash('sha256').update(bytes).digest('hex'),
      projectPath: 'model.glb',
    },
    viewport: [512, 512],
    views: ['front'],
    lighting: { direction: [-0.6, -0.4, -1], color: [1, 1, 1], intensity: 1 },
  });
  views[0].camera.transform3d.position = [0, 0, 3.5];
  const capture = await captureModelObservation({
    executable: resolve('target/debug/ai-game-player.exe'),
    glb: bytes,
    views,
    verifyCurrent: () => {},
  });
  const path = join(evidence, `${name}.png`);
  writeFileSync(path, Buffer.from(capture.images[0].data, 'base64'));
  writeFileSync(join(evidence, `${name}.glb`), bytes);
  results.set(name, readRgbaCapture(path).pixels);
}
assert.deepEqual(
  results.get('mapped'),
  results.get('unused'),
  'R and A must not affect metallic/roughness',
);
assert.deepEqual(
  results.get('zero-scalar'),
  results.get('zero-mapped'),
  'Zero factors must override texture',
);
const a = results.get('mapped')!,
  b = results.get('scalar')!;
let error = 0,
  count = 0;
for (let y = 156; y < 356; y++)
  for (let x = 156; x < 356; x++) {
    if (Math.hypot(x - 256, y - 256) > 95) continue;
    for (let c = 0; c < 3; c++) {
      error += Math.abs(a[(y * 512 + x) * 4 + c] - b[(y * 512 + x) * 4 + c]);
      count++;
    }
  }
assert(
  error / count < 0.2,
  `Linear GB differs from equivalent factors: ${error / count}`,
);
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
assert.equal(run.status, 0, run.stderr || run.stdout || String(run.error));
const comparisons = [];
for (const { name } of cases) {
  const native = results.get(name)!,
    editor = readRgbaCapture(join(evidence, `${name}-editor.png`)).pixels;
  let total = 0,
    n = 0,
    bad = 0;
  for (let y = 156; y < 356; y++)
    for (let x = 156; x < 356; x++) {
      if (Math.hypot(x - 256, y - 256) > 95) continue;
      for (let c = 0; c < 3; c++) {
        const delta = Math.abs(
          native[(y * 512 + x) * 4 + c] - editor[(y * 512 + x) * 4 + c],
        );
        total += delta;
        n++;
        if (delta > 3) bad++;
      }
    }
  const item = { name, meanError: total / n, badRatio: bad / n };
  assert(item.meanError < 1.5 && item.badRatio < 0.02, JSON.stringify(item));
  comparisons.push(item);
}
assert.deepEqual(
  readRgbaCapture(join(evidence, 'mapped-editor.png')).pixels,
  readRgbaCapture(join(evidence, 'unused-editor.png')).pixels,
);
assert.deepEqual(
  readRgbaCapture(join(evidence, 'zero-scalar-editor.png')).pixels,
  readRgbaCapture(join(evidence, 'zero-mapped-editor.png')).pixels,
);
writeFileSync(
  join(evidence, 'result.json'),
  JSON.stringify(
    {
      result: 'passed',
      meanError: error / count,
      comparisons,
      linearGbVerified: true,
      unusedRaIgnored: true,
      zeroFactorsWin: true,
      sceneTested: false,
      publicTextureAuthoring: false,
    },
    null,
    2,
  ),
);
console.log(
  JSON.stringify({
    result: 'passed',
    evidence,
    meanError: error / count,
    comparisons,
  }),
);
