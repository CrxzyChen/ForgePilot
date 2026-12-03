import type {
  ModelGeometryResult,
  ModelMesh,
} from '../studio/contracts/model-geometry.ts';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { build } from 'vite';
import electron from 'electron';
import { ALL_MATERIAL_TEXTURE_CHANNELS } from '../studio/model/material-textures.ts';
import { prepareModelTangents } from '../studio/model/model-tangent-frame.ts';
import { readRgbaCapture } from './fixtures/read-rgba-capture.ts';
import { normalAuthoredGlb } from './fixtures/normal-authored-glb.ts';

const evidence = mkdtempSync(resolve('artifacts/p43-normal-preview-'));
const positions: number[] = [],
  normals: number[] = [],
  uvs: number[] = [],
  indices: number[] = [];
for (let y = 0; y <= 16; y++)
  for (let x = 0; x <= 16; x++) {
    const angle = (x / 16 - 0.5) * 1.6;
    positions.push(Math.sin(angle), y / 8 - 1, Math.cos(angle) - 1);
    normals.push(Math.sin(angle), 0, Math.cos(angle));
    uvs.push(x / 16, 1 - y / 16);
  }
for (let y = 0; y < 16; y++)
  for (let x = 0; x < 16; x++) {
    const a = y * 17 + x,
      b = a + 1,
      c = a + 17,
      d = c + 1;
    indices.push(a, b, c, b, d, c);
  }
function geometry(mirror = false): ModelGeometryResult {
  const result = prepareModelTangents({
    positions,
    normals,
    uvs: uvs.map((v, i) => (mirror && i % 2 === 0 ? -v : v)),
    indices,
  });
  const mesh: ModelMesh = {
    partId: 'part:curved',
    sourcePartId: 'part:curved',
    materialId: 'material:clay',
    positions: [...result.positions],
    normals: [...result.normals],
    uvs: [...result.uvs],
    tangents: [...result.tangents],
    indices: Array.from({ length: result.positions.length / 3 }, (_, i) => i),
    bounds: { min: [-1, -1, -1], max: [1, 1, 1] },
  };
  return {
    modelId: 'model:normal-test',
    generatorVersion: 'fixture',
    meshes: [mesh],
    materials: [
      { id: 'material:clay', name: 'Clay', baseColor: [0.5, 0.5, 0.5, 1] },
    ],
    triangleCount: indices.length / 3,
    bounds: mesh.bounds,
  };
}
const patterned = process.argv.includes('--pattern');
const normal = patterned
    ? Array.from({ length: 64 * 64 }, (_, i) => {
        const x = i % 64,
          y = Math.floor(i / 64);
        return [
          x < 24 ? 230 : 26,
          y < 40 ? 204 : 51,
          204,
          (x + y) % 2 ? 0 : 255,
        ];
      }).flat()
    : [230, 128, 204, 255],
  base = geometry();
const cases: {
  name: string;
  geometry: ModelGeometryResult;
  normal: number[];
  scale: number | null;
  reflect?: boolean;
  reset?: boolean;
  imageAliases?: string[];
}[] = [
  { name: 'base', geometry: base, normal, scale: null },
  { name: 'zero', geometry: base, normal, scale: 0 },
  { name: 'normal', geometry: base, normal, scale: 1 },
  { name: 'mirrored', geometry: geometry(true), normal, scale: 1 },
  { name: 'neutral', geometry: base, normal: [128, 128, 255, 255], scale: 1 },
  { name: 'reflected', geometry: base, normal, scale: 1, reflect: true },
  { name: 'reset', geometry: base, normal, scale: 1, reset: true },
];
// The same image must have independent sRGB and linear GPU uploads. Compare
// shared identity with identical bytes under separate channel identities.
for (const shared of [true, false]) {
  const combined = structuredClone(base);
  Object.assign(combined.materials[0], {
    pbr: { metallic: 0.5, roughness: 0.5 },
    emissiveFactor: [0.1, 0.2, 0.3],
  });
  const imageAliases: string[] = [];
  for (const channel of ALL_MATERIAL_TEXTURE_CHANNELS) {
    const resourceId = shared
      ? 'image:normal'
      : `image:${channel.toLowerCase()}`;
    imageAliases.push(resourceId);
    Object.assign(combined.materials[0], {
      [channel]: {
        resourceId,
        ...(channel === 'normalTexture' ? { scale: 0.5 } : {}),
        ...(channel === 'occlusionTexture' ? { strength: 0.6 } : {}),
      },
    });
  }
  cases.push({
    name: shared ? 'channels-shared' : 'channels-distinct',
    geometry: combined,
    normal,
    scale: null,
    imageAliases,
  });
}
for (const rotate of [false, true]) {
  const name = rotate ? 'authored-rotated' : 'authored',
    decoded = normalAuthoredGlb(base, rotate);
  writeFileSync(join(evidence, `${name}.glb`), decoded.bytes);
  cases.push({ name, geometry: decoded.geometry, normal, scale: 1 });
}
await build({
  configFile: false,
  publicDir: false,
  logLevel: 'error',
  build: {
    outDir: evidence,
    emptyOutDir: false,
    lib: {
      entry: resolve('scripts/fixtures/normal-preview-renderer.ts'),
      formats: ['iife'],
      name: 'NormalPreview',
      fileName: () => 'renderer.js',
    },
  },
});
writeFileSync(join(evidence, 'cases.json'), JSON.stringify(cases));
const run = spawnSync(
  electron as unknown as string,
  [resolve('scripts/fixtures/normal-preview-electron.mjs'), evidence],
  { windowsHide: true, encoding: 'utf8', timeout: 45000 },
);
assert.equal(run.status, 0, run.stderr || run.stdout || String(run.error));
const lifecycle = JSON.parse(
  readFileSync(join(evidence, 'lifecycle.json'), 'utf8'),
);
assert.deepEqual(lifecycle, {
  rejected: 3,
  failedUpdatesPreserved: true,
  deformationRefreshExact: true,
});
const pixels = (name: string) =>
  readRgbaCapture(join(evidence, `${name}.png`)).pixels;
const original = pixels('base');
assert.deepEqual(
  pixels('channels-shared'),
  pixels('channels-distinct'),
  'Color/data map aliasing changed the simultaneous material output',
);
assert(
  pixels('channels-shared').some((v, i) => Math.abs(v - original[i]) > 10),
  'Combined material must visibly differ from the untextured baseline',
);
assert.deepEqual(pixels('zero'), original);
assert.deepEqual(
  pixels('reset'),
  original,
  'Removing a normal map must clear renderer state',
);
const reflected = pixels('reflected');
assert(
  original.some((v, i) => i % 4 === 3 && v === 255),
  'Fixture must contain opaque geometry',
);
for (let i = 3; i < original.length; i += 4)
  assert.equal(
    reflected[i],
    original[i],
    'Reflection must preserve the visible curved silhouette',
  );
const changed = pixels('normal'),
  mirrored = pixels('mirrored'),
  neutral = pixels('neutral');
let changes = 0,
  mirrorChanges = 0,
  neutralError = 0,
  samples = 0;
assert.deepEqual(
  pixels('authored'),
  changed,
  'GLB authored tangent decode must preserve rendering exactly',
);
const rotated = pixels('authored-rotated');
let authoredDirectionChanges = 0;
for (let i = 0; i < changed.length; i += 4) {
  assert.equal(rotated[i + 3], changed[i + 3]);
  if (changed[i + 3] === 255 && Math.abs(rotated[i] - changed[i]) > 5)
    authoredDirectionChanges++;
}
assert(
  authoredDirectionChanges > 1000,
  'Authored direction must not be regenerated or ignored',
);
for (let i = 0; i < original.length; i += 4) {
  assert.equal(
    changed[i + 3],
    original[i + 3],
    'Normal mapping changes silhouette',
  );
  if (original[i + 3] === 255) {
    samples++;
    neutralError += Math.abs(neutral[i] - original[i]);
    if (Math.abs(changed[i] - original[i]) > 5) changes++;
    if (Math.abs(changed[i] - mirrored[i]) > 5) mirrorChanges++;
  }
}
assert(
  changes > 1000 && mirrorChanges > 1000 && neutralError / samples < 2,
  JSON.stringify({
    changes,
    mirrorChanges,
    neutralError: neutralError / samples,
  }),
);
if (patterned) {
  // Fixed camera/light and asymmetric UV0 quadrants: +T and -B face this light.
  // These spatial order assertions detect image flips, not just consumer agreement.
  const sample = (x: number, y: number) => changed[(y * 512 + x) * 4];
  const tl = sample(180, 180),
    tr = sample(280, 180),
    bl = sample(180, 350),
    br = sample(280, 350);
  assert(
    tl > tr + 30 && bl > br + 30 && tl > bl + 15 && tr > br + 15,
    JSON.stringify({ tl, tr, bl, br }),
  );
}
const report = {
  result: 'passed',
  evidence,
  changedPixels: changes,
  mirrorChangedPixels: mirrorChanges,
  authoredGlbExact: true,
  authoredDirectionChanges,
  neutralMeanError: neutralError / samples,
  strengthZeroExact: true,
  normalRemovalExact: true,
  reflectedSilhouettePreserved: true,
  silhouetteUnchanged: true,
  sourceAuthoringEnabled: false,
  threeConsumerParity: false,
  sharedColorDataGpuIdentityExact: true,
};
writeFileSync(join(evidence, 'result.json'), JSON.stringify(report, null, 2));
console.log(JSON.stringify(report));
