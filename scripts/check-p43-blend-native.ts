import { evidenceRun, temporaryFixture } from './test-support/run-storage.mjs';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { createHash } from 'node:crypto';
import { buildModelArtifact } from '../studio/model/model-build.ts';
import { exportModelGlb } from '../studio/model/model-glb.ts';
import { modelObservationViews } from '../studio/model/model-observation-views.ts';
import { captureModelObservation } from '../studio/model/model-observation-capture.ts';
import { readRgbaCapture } from './fixtures/read-rgba-capture.ts';
import { modelPng } from './fixtures/model-png.ts';
import { build } from 'vite';
import { spawnSync } from 'node:child_process';
import electron from 'electron';
import { planGltfImport } from '../studio/model/model-gltf-import-plan.ts';
import { buildImportedGeometry } from '../studio/model/model-import-geometry.ts';
import { exportImportedModelGlb } from '../studio/model/model-glb.ts';
import { applyImportOverrides } from '../studio/model/model-import-overrides.ts';

// Public recipe/export and strict import, plus synthetic renderer comparisons.
const evidence = evidenceRun('p43-blend-native'),
  results = [],
  cases = [];
for (const [name, reverse, frontAlpha, swap] of [
  ['ordered', false, 0.5, false],
  ['reverse', true, 0.5, false],
  ['zero', true, 0, false],
  ['swapped-depth', true, 0.5, true],
  ['texture-alpha', true, 0.5, false],
  ['opaque-front', true, 0.5, false],
  ['mirrored', true, 0.5, false],
  ['double-sided', true, 0.5, false],
  ['mirrored-double-sided', true, 0.5, false],
  ['back-opaque', true, 0.5, false],
  ['back-overlap', true, 0.5, false],
  ['back-double-sided', true, 0.5, false],
] as const) {
  const ids = ['back', 'middle', 'front'],
    colors = [
      [0, 1, 0, 1],
      [0, 0, 1, 1],
      [1, 0, 0, 1],
    ];
  const source = JSON.stringify({
    schemaVersion: '1.1.0',
    generatorVersion: 'forgepilot-static-2',
    modelId: 'model:blend-test',
    name: 'Blend test',
    units: 'meters',
    coordinateSystem: 'right-handed-y-up',
    parameters: [],
    materials: ids.map((id, i) => ({
      id: `material:${id}`,
      name: id,
      baseColor: colors[i],
    })),
    parts: ids.map((id, i) => ({
      id: `part:${id}`,
      name: id,
      parentId: null,
      materialId: `material:${id}`,
      geometry: { kind: 'box', size: [1.5, 1.5, 0.04] },
      transform: {
        translation: [0, 0, [-0.6, swap ? 0.2 : -0.2, swap ? -0.2 : 0.2][i]],
        rotation: [0, 0, 0, 1],
        scale: [1, 1, 1],
      },
    })),
  });
  const recipe = JSON.parse(source);
  if (name === 'texture-alpha')
    recipe.materials[2].baseColorTexture = { resourceId: 'image:alpha' };
  if (name === 'opaque-front') recipe.parts[0].transform.translation[2] = 0.6;
  for (const material of recipe.materials)
    if (material.name !== 'back') {
      material.alphaMode = 'BLEND';
      material.baseColor[3] = material.name === 'front' ? frontAlpha : 0.5;
    }
  const doubleSided = name.includes('double-sided');
  const backView = name.startsWith('back-');
  if (backView && name !== 'back-opaque')
    recipe.parts[0].transform.translation[2] = 0.6;
  if (doubleSided)
    for (const material of recipe.materials) material.doubleSided = true;
  const effective = JSON.stringify(recipe),
    artifact = buildModelArtifact(effective),
    exported = Buffer.from(
      exportModelGlb(effective, {
        images: new Map([
          [
            'image:alpha',
            {
              bytes: modelPng(2, 128, 2, [255, 255, 255]),
              mimeType: 'image/png' as const,
            },
          ],
        ]),
        inspectorExecutable: resolve('target/debug/ai-game-player.exe'),
      }).bytes,
    );
  const jsonSize = exported.readUInt32LE(12),
    json = JSON.parse(exported.subarray(20, 20 + jsonSize).toString()),
    binary = exported.subarray(28 + jsonSize);
  assert.equal(
    json.materials.filter((m: { alphaMode: string }) => m.alphaMode === 'BLEND')
      .length,
    2,
    'Actual exporter must retain BLEND',
  );
  // Recipe transforms require positive scale. Mirroring is an external GLB
  // import case, not a claim that recipes accept negative scale.
  if (name.includes('mirrored'))
    for (const node of json.nodes) node.scale = [-1, 1, 1];
  if (reverse) json.scenes[0].nodes.reverse();
  const raw = Buffer.from(JSON.stringify(json)),
    padded = Buffer.alloc(Math.ceil(raw.length / 4) * 4, 0x20);
  raw.copy(padded);
  const bytes = Buffer.alloc(28 + padded.length + binary.length);
  bytes.writeUInt32LE(0x46546c67, 0);
  bytes.writeUInt32LE(2, 4);
  bytes.writeUInt32LE(bytes.length, 8);
  bytes.writeUInt32LE(padded.length, 12);
  bytes.writeUInt32LE(0x4e4f534a, 16);
  padded.copy(bytes, 20);
  bytes.writeUInt32LE(binary.length, 20 + padded.length);
  bytes.writeUInt32LE(0x004e4942, 24 + padded.length);
  binary.copy(bytes, 28 + padded.length);
  const plan = (data: Buffer) =>
    planGltfImport({
      importId: 'import:blend',
      sourcePath: 'model.glb',
      files: new Map([['model.glb', data]]),
      inspectorExecutable: resolve('target/debug/ai-game-player.exe'),
      materialPolicy: 'strict',
    });
  const imported = plan(bytes);
  assert.equal(imported.report.compatibility, 'supported');
  assert(imported.document);
  const draw = buildImportedGeometry('model:roundtrip', imported.document);
  assert.equal(
    draw.geometry.materials.filter((m) => m.alphaMode === 'BLEND').length,
    2,
  );
  const id = imported.document.materials.find(
    (m) => m.alphaMode === 'BLEND',
  )!.id;
  const mask = applyImportOverrides(imported.document, [
    {
      kind: 'material.alpha',
      id,
      value: { alphaMode: 'MASK', alphaCutoff: 0 },
    },
  ]);
  assert.equal(mask.materials.find((m) => m.id === id)!.alphaCutoff, 0);
  const blend = applyImportOverrides(mask, [
    { kind: 'material.alpha', id, value: { alphaMode: 'BLEND' } },
    { kind: 'material.color', id, value: [0.2, 0.3, 0.4, 0] },
  ]);
  assert.equal(blend.materials.find((m) => m.id === id)!.baseColor[3], 0);
  assert.equal(
    blend.materials.find((m) => m.id === id)!.alphaCutoff,
    undefined,
  );
  assert.equal(
    imported.document.materials.find((m) => m.id === id)!.alphaMode,
    'BLEND',
  );
  assert.throws(() =>
    applyImportOverrides(imported.document, [
      {
        kind: 'material.alpha',
        id,
        value: { alphaMode: 'BLEND', alphaCutoff: 0.5 },
      },
    ]),
  );
  const png = modelPng(2, 128, 2, [255, 255, 255]),
    images = new Map(
      imported.imageSources.map((image) => {
        assert.equal(
          image.sha256,
          createHash('sha256').update(png).digest('hex'),
        );
        return [
          image.sha256,
          { bytes: png, mimeType: 'image/png' as const },
        ] as const;
      }),
    );
  const roundtrip = exportImportedModelGlb({
    modelId: 'model:roundtrip',
    name: 'Roundtrip',
    sourceHash: '0'.repeat(64),
    document: imported.document,
    images,
    inspectorExecutable: resolve('target/debug/ai-game-player.exe'),
  });
  const byName = (a: (string | number)[], b: (string | number)[]) =>
    String(a[0]).localeCompare(String(b[0]), 'en');
  const restored = plan(roundtrip.bytes);
  assert.equal(restored.report.compatibility, 'supported');
  assert.deepEqual(
    restored
      .document!.materials.map((m) => [m.name, m.alphaMode, m.baseColor[3]])
      .sort(byName),
    imported.document.materials
      .map((m) => [m.name, m.alphaMode, m.baseColor[3]])
      .sort(byName),
  );
  const views = modelObservationViews({
    artifact,
    expectedSourceHash: artifact.sourceHash,
    asset: {
      id: 'mesh:blend',
      kind: 'mesh',
      sourceHash: createHash('sha256').update(bytes).digest('hex'),
      projectPath: 'model.glb',
    },
    views: [backView ? 'back' : 'front'],
    viewport: [512, 512],
    lighting: {
      direction: [0, 0, -1],
      color: [1, 1, 1],
      intensity: 0,
      ambientIntensity: 1,
    },
    focus: { center: [0, 0, 0], radius: (3.5 * Math.sin(Math.PI / 8)) / 1.2 },
  });
  const captured = await captureModelObservation({
      executable: resolve('target/debug/ai-game-player.exe'),
      glb: bytes,
      views,
      verifyCurrent: () => {},
    }),
    file = join(evidence, `${name}.png`);
  writeFileSync(file, Buffer.from(captured.images[0].data, 'base64'));
  writeFileSync(join(evidence, `${name}.glb`), bytes);
  const frame = readRgbaCapture(file),
    rgb = Array.from(
      frame.pixels.subarray((256 * 512 + 256) * 4, (256 * 512 + 256) * 4 + 3),
    );
  const factor = frontAlpha * (name === 'texture-alpha' ? 128 / 255 : 1);
  // A closed double-sided box contributes front AND back surfaces. Preserve
  // that behavior explicitly instead of treating double-sided as a no-op.
  const a = doubleSided ? 1 - (1 - factor) ** 2 : factor,
    middle = doubleSided ? 0.75 : 0.5;
  const linear =
    name === 'opaque-front' || name === 'back-opaque'
      ? [0, 1, 0]
      : swap || backView
        ? [a * (1 - middle), (1 - a) * (1 - middle), middle]
        : [a, (1 - a) * (1 - middle), (1 - a) * middle];
  linear.forEach((value, i) => {
    const expected =
      255 *
      (value <= 0.0031308 ? value * 12.92 : 1.055 * value ** (1 / 2.4) - 0.055);
    assert(
      Math.abs(rgb[i] - expected) < 2,
      JSON.stringify({ name, rgb, expected, i }),
    );
  });
  results.push({ name, rgb });
  const geometry = structuredClone(
    name.includes('mirrored') ? draw.geometry : artifact.geometry,
  );
  if (reverse) geometry.meshes.reverse();
  const lighting = {
    direction: [0, 0, -1],
    color: [1, 1, 1],
    intensity: 0,
    ambientIntensity: 1,
  };
  cases.push({
    name,
    geometry,
    distance: 3.5,
    yaw: backView ? Math.PI : 0,
    lighting,
    images: {
      'image:alpha': modelPng(2, 128, 2, [255, 255, 255]).toString('base64'),
    },
    scene: true,
    sceneNormal: [255, 255, 255, 128],
    sceneOptions: { lighting },
  });
}
assert.deepEqual(
  results[0].rgb,
  results[1].rgb,
  'Node order must not alter blending',
);
if (process.argv.includes('--webgl')) {
  await build({
    configFile: false,
    publicDir: false,
    logLevel: 'error',
    build: {
      outDir: compiled,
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
    [resolve('scripts/fixtures/model-lighting-electron.mjs'), evidence, compiled],
    { windowsHide: true, encoding: 'utf8', timeout: 60000 },
  );
  assert.equal(run.status, 0, run.stderr || run.stdout);
  for (const result of results)
    for (const consumer of ['editor', 'scene']) {
      const frame = readRgbaCapture(
          join(evidence, `${result.name}-${consumer}.png`),
        ),
        rgb = Array.from(
          frame.pixels.subarray(
            (256 * 512 + 256) * 4,
            (256 * 512 + 256) * 4 + 3,
          ),
        );
      rgb.forEach((v, i) =>
        assert(
          Math.abs(v - result.rgb[i]) < 3,
          JSON.stringify({
            name: result.name,
            native: result.rgb,
            consumer,
            rgb,
          }),
        ),
      );
    }
  const transparent = readRgbaCapture(
      join(evidence, 'texture-alpha-editor.png'),
    ),
    pixel = Array.from(
      transparent.pixels.subarray(
        (256 * 512 + 120) * 4,
        (256 * 512 + 120) * 4 + 4,
      ),
    );
  assert(
    pixel[0] >= 253 &&
      pixel[1] <= 1 &&
      pixel[2] <= 1 &&
      Math.abs(pixel[3] - 64) <= 1,
    JSON.stringify({ premultipliedCanvasPng: pixel }),
  );
}
writeFileSync(
  join(evidence, 'result.json'),
  JSON.stringify(
    {
      result: 'passed',
      scope: process.argv.includes('--webgl')
        ? 'recipe/export/strict import/roundtrip/native/editor/scene'
        : 'recipe/export/strict import/roundtrip/native',
      results,
      publicSource: true,
      ui: false,
    },
    null,
    2,
  ),
);
console.log(JSON.stringify({ result: 'passed', evidence, results }));
