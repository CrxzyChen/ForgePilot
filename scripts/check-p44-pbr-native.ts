import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { build } from 'vite';
import electron from 'electron';
import { buildModelArtifact } from '../studio/model/model-build.ts';
import { exportModelGlb } from '../studio/model/model-glb.ts';
import { readGlbContainer } from '../studio/model/model-glb-container.ts';
import { modelObservationViews } from '../studio/model/model-observation-views.ts';
import { captureModelObservation } from '../studio/model/model-observation-capture.ts';
import { readRgbaCapture } from './fixtures/read-rgba-capture.ts';
import { parseMaterialSource, resolveMaterialSources } from '../studio/model/material-source.ts';
import { parseModelRecipe } from '../studio/model/model-recipe.ts';
import { planGltfImport } from '../studio/model/model-gltf-import-plan.ts';
import { buildImportedGeometry } from '../studio/model/model-import-geometry.ts';
const evidence = mkdtempSync(resolve('artifacts/p44-pbr-native-'));
const source = JSON.stringify({
  schemaVersion: '1.1.0',
  generatorVersion: 'forgepilot-static-2',
  modelId: 'model:pbr',
  name: 'PBR fixture',
  units: 'meters',
  coordinateSystem: 'right-handed-y-up',
  parameters: [],
  materials: [
    { id: 'material:surface', name: 'Surface', baseColor: [0.7, 0.35, 0.1, 1] },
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
const container = readGlbContainer(exportModelGlb(source).bytes),
  cases = [];
const editorCases = [];
for (const [name, metal, rough] of [
  ['legacy', -1, 1],
  ['dielectric', 0, 0.3],
  ['metal-polished', 1, 0.2],
  ['metal-rough', 1, 0.8],
  ['metal-zero', 1, 0],
] as const) {
  const authored = JSON.parse(source);
  if (metal >= 0)
    authored.materials[0].pbr = { metallic: metal, roughness: rough };
  const authoredSource = JSON.stringify(authored),
    authoredArtifact = buildModelArtifact(authoredSource),
    authoredGlb = exportModelGlb(authoredSource);
  const doc = structuredClone(container.document) as {
    materials: {
      extras?: Record<string, unknown>;
      pbrMetallicRoughness: { metallicFactor: number; roughnessFactor: number };
    }[];
  };
  if (metal >= 0) {
    doc.materials[0].extras = {
      ...doc.materials[0].extras,
      forgepilotPbr: { version: 1 },
    };
    doc.materials[0].pbrMetallicRoughness.metallicFactor = metal;
    doc.materials[0].pbrMetallicRoughness.roughnessFactor = rough;
  }
  writeFileSync(join(evidence, `${name}.glb`), authoredGlb.bytes);
  writeFileSync(join(evidence, `${name}.model.json`), authoredSource);
  const imported = planGltfImport({
    importId: 'import:pbr',
    sourcePath: 'model.glb',
    files: new Map([['model.glb', authoredGlb.bytes]]),
    inspectorExecutable: resolve('target/debug/ai-game-player.exe'),
  });
  assert(imported.document);
  const importedDraw = buildImportedGeometry(
    'model:import-pbr',
    imported.document,
  );
  assert.deepEqual(
    importedDraw.geometry.materials[0].pbr,
    authoredArtifact.geometry.materials[0].pbr,
    'Import must retain PBR factors',
  );
  const views = modelObservationViews({
    artifact: authoredArtifact,
    expectedSourceHash: authoredArtifact.sourceHash,
    asset: {
      id: 'mesh:pbr',
      kind: 'mesh',
      sourceHash: createHash('sha256').update(authoredGlb.bytes).digest('hex'),
      projectPath: 'model.glb',
    },
    viewport: [512, 512],
    views: ['front'],
    lighting: { direction: [-0.6, -0.4, -1], color: [1, 1, 1], intensity: 1 },
  });
  views[0].camera.transform3d.position = [0, 0, 3.5];
  const captured = await captureModelObservation({
      executable: resolve('target/debug/ai-game-player.exe'),
      glb: authoredGlb.bytes,
      views,
      verifyCurrent: () => {},
    }),
    path = join(evidence, `${name}.png`);
  writeFileSync(path, Buffer.from(captured.images[0].data, 'base64'));
  const pixels = readRgbaCapture(path).pixels;
  assert.deepEqual(
    readGlbContainer(authoredGlb.bytes).document.materials,
    doc.materials,
    'Authoring export must match native material input',
  );
  editorCases.push({
    name,
    geometry: authoredArtifact.geometry,
    distance: 3.5,
    lighting: { direction: [-0.6, -0.4, -1], color: [1, 1, 1], intensity: 1 },
    scene: true,
  });
  let bright = 0,
    total = 0,
    max = 0;
  for (let y = 110; y < 400; y++)
    for (let x = 110; x < 400; x++) {
      const red = pixels[(y * 512 + x) * 4];
      max = Math.max(max, red);
      total += red;
      if (red > 230) bright++;
    }
  cases.push({ name, bright, max, total });
}
const polished = cases.find((c) => c.name === 'metal-polished')!,
  rough = cases.find((c) => c.name === 'metal-rough')!,
  dielectric = cases.find((c) => c.name === 'dielectric')!;
assert(
  polished.bright > 50 && rough.bright < polished.bright / 2,
  JSON.stringify(cases),
);
assert(polished.max > rough.max + 30, JSON.stringify(cases));
assert(dielectric.total > rough.total * 1.2, JSON.stringify(cases));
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
writeFileSync(join(evidence, 'cases.json'), JSON.stringify(editorCases));
const run = spawnSync(
  electron as unknown as string,
  [resolve('scripts/fixtures/model-lighting-electron.mjs'), evidence],
  { windowsHide: true, encoding: 'utf8', timeout: 45000 },
);
assert.equal(run.status, 0, run.stderr || run.stdout || String(run.error));
const comparisons = [];
for (const { name } of cases)
  for (const consumer of ['editor', 'scene']) {
    const a = readRgbaCapture(join(evidence, `${name}.png`)).pixels,
      b = readRgbaCapture(join(evidence, `${name}-${consumer}.png`)).pixels;
    let total = 0,
      count = 0,
      bad = 0;
    for (let y = 156; y < 356; y++)
      for (let x = 156; x < 356; x++) {
        if (Math.hypot(x - 256, y - 256) > 95) continue;
        const i = (y * 512 + x) * 4;
        for (let c = 0; c < 3; c++) {
          const error = Math.abs(a[i + c] - b[i + c]);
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
    comparisons.push({ name, consumer, meanError, badRatio });
  }
const material = {
  schemaVersion: '1.0.0',
  materialId: 'material:shared',
  name: 'Metal',
  baseColor: [0.7, 0.35, 0.1, 1],
  pbr: { metallic: 1, roughness: 0.2 },
};
parseMaterialSource(JSON.stringify(material));
for (const pbr of [
  { metallic: -1, roughness: 0.2 },
  { metallic: 1, roughness: 2 },
  { metallic: 1 },
  { metallic: 1, roughness: 0, unexpected: 1 },
])
  assert.throws(() =>
    parseMaterialSource(JSON.stringify({ ...material, pbr })),
  );
assert.throws(() =>
  parseMaterialSource(
    JSON.stringify({
      ...material,
      toon: { threshold: 0.5, softness: 0, shadowColor: [0, 0, 0] },
    }),
  ),
);
const shared = JSON.parse(source);
shared.materials[0].sourceMaterialId = 'material:shared';
assert.deepEqual(
  resolveMaterialSources(
    parseModelRecipe(JSON.stringify(shared)),
    new Map([['material:shared', JSON.stringify(material)]]),
  ).materials[0].pbr,
  material.pbr,
);
writeFileSync(
  join(evidence, 'result.json'),
  JSON.stringify(
    {
      result: 'passed',
      cases,
      comparisons,
      sourceFactorAuthoring: true,
      importFactorsRetained: true,
      materialControls: false,
      visualAcceptance: false,
    },
    null,
    2,
  ),
);
console.log(JSON.stringify({ result: 'passed', evidence, cases, comparisons }));
