import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { build } from 'vite';
import electron from 'electron';
import { buildModelArtifact } from '../studio/model/model-build.ts';
import { exportModelGlb } from '../studio/model/model-glb.ts';
import { modelObservationViews } from '../studio/model/model-observation-views.ts';
import { captureModelObservation } from '../studio/model/model-observation-capture.ts';
import { readRgbaCapture } from './fixtures/read-rgba-capture.ts';
import { modelPng } from './fixtures/model-png.ts';
import { shadowSmoothCage } from './fixtures/shadow-smooth-cage.ts';
import { startModelResourcePreview } from '../studio/model/model-import-preview-executor.ts';
import { pathToFileURL } from 'node:url';
const evidence = mkdtempSync(resolve('artifacts/p44-shadow-native-'));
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
const curved = process.argv.includes('--curved');
const scene = process.argv.includes('--scene');
const maskPng = modelPng(32, 255, 32, [255, 255, 255], undefined, (_x, y) =>
  y < 16 ? 0 : 255,
);
for (const name of curved
  ? [
      'off',
      'on',
      'mask-off',
      'mask-on',
      'solo-off',
      'solo-on',
      'oblique-off',
      'oblique-on',
    ]
  : [
      'off',
      'on',
      'emission-off',
      'emission-on',
      'mask-off',
      'mask-on',
      'oblique-off',
      'oblique-on',
      'mask-oblique-off',
      'mask-oblique-on',
    ]) {
  const emission = name.startsWith('emission');
  const source = JSON.stringify({
    schemaVersion: '1.1.0',
    generatorVersion: 'forgepilot-static-2',
    modelId: 'model:shadow-parity',
    name: 'Shadow parity',
    units: 'meters',
    coordinateSystem: 'right-handed-y-up',
    parameters: [],
    materials: [
      {
        id: 'material:surface',
        name: 'Surface',
        baseColor: [0.7, 0.6, 0.5, 1],
        ...(emission ? { emissiveFactor: [0.1, 0.05, 0.02] } : {}),
      },
    ],
    parts: [
      {
        id: 'part:receiver',
        name: 'Receiver',
        parentId: null,
        materialId: 'material:surface',
        geometry: { kind: 'box', size: [2.5, 2.5, 0.1] },
        transform: {
          translation: [0, 0, -0.2],
          rotation: [0, 0, 0, 1],
          scale: [1, 1, 1],
        },
      },
      {
        id: 'part:caster',
        name: 'Caster',
        parentId: null,
        materialId: 'material:surface',
        geometry: { kind: 'box', size: [0.4, 0.8, 0.2] },
        transform: {
          translation: [-0.4, 0, 0.6],
          rotation: [0, 0, 0, 1],
          scale: [1, 1, 1],
        },
      },
    ],
  });
  const masked = name.startsWith('mask');
  const recipe = JSON.parse(source);
  if (curved) {
    recipe.parts[0].geometry = {
      kind: 'controlMesh',
      mesh: shadowSmoothCage(),
      subdivision: 3,
      shading: 'smooth',
    };
    recipe.parts[0].transform.translation = [0, 0, -0.5];
    recipe.parts[1].transform.translation = [-0.4, 0, 0.8];
  }
  if (name.startsWith('solo')) recipe.parts = recipe.parts.slice(0, 1);
  if (masked) {
    recipe.materials.push({
      id: 'material:cutout',
      name: 'Cutout',
      baseColor: [0.7, 0.6, 0.5, 1],
      alphaMode: 'MASK',
      alphaCutoff: 0.5,
      doubleSided: true,
      baseColorTexture: { resourceId: 'image:mask' },
    });
    recipe.parts[1].materialId = 'material:cutout';
  }
  const effective = JSON.stringify(recipe),
    artifact = buildModelArtifact(effective),
    glb = exportModelGlb(
      effective,
      masked
        ? {
            images: new Map([
              [
                'image:mask',
                { bytes: maskPng, mimeType: 'image/png' as const },
              ],
            ]),
            inspectorExecutable: resolve('target/debug/ai-game-player.exe'),
          }
        : undefined,
    );
  if (curved) {
    const receiver = artifact.geometry.meshes.find(
      (mesh) => mesh.partId === 'part:receiver',
    );
    assert(receiver, 'Receiver must retain its semantic part ID');
    assert(
      receiver.indices.length / 3 >= 768,
      'Curved fixture must use production subdivision',
    );
    let smoothTriangles = 0;
    for (let i = 0; i < receiver.indices.length; i += 3) {
      const a = receiver.indices[i] * 3,
        b = receiver.indices[i + 1] * 3;
      if (
        Math.hypot(
          ...[0, 1, 2].map(
            (c) => receiver.normals[a + c] - receiver.normals[b + c],
          ),
        ) > 1e-4
      )
        smoothTriangles++;
    }
    assert(
      smoothTriangles > receiver.indices.length / 6,
      'Flat normals cannot establish smooth-character shadow coverage',
    );
  }
  const lighting = {
    direction: [1, 0, -1] as [number, number, number],
    color: [1, 1, 1] as [number, number, number],
    intensity: emission ? 0 : 1,
    ...(name.endsWith('on')
      ? {
          shadow: {
            version: 1 as const,
            center: [0, 0, 0] as [number, number, number],
            radius: 2,
            resolution: 512 as const,
            bias: 0.002,
          },
        }
      : {}),
  };
  const oblique = name.includes('oblique');
  const views = modelObservationViews({
    artifact,
    expectedSourceHash: artifact.sourceHash,
    asset: {
      id: 'mesh:shadow',
      kind: 'mesh',
      sourceHash: glb.sha256,
      projectPath: 'model.glb',
    },
    viewport: [512, 512],
    views: [oblique ? 'perspective' : 'front'],
    lighting,
    focus: { center: [0, 0, 0], radius: (3.5 * Math.sin(Math.PI / 8)) / 1.2 },
  });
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
  // Editor orbit pitch is elevation; observation quaternion pitch uses the opposite sign.
  // Derive from the authoritative camera position rather than copying Euler labels.
  const position = views[0].camera.transform3d.position,
    distance = Math.hypot(...position);
  let sceneData;
  if (scene) {
    const project = join(evidence, name + '-project');
    mkdirSync(join(project, 'assets'), { recursive: true });
    writeFileSync(join(project, 'assets/model.glb'), glb.bytes);
    writeFileSync(
      join(project, 'assets/asset-manifest.json'),
      JSON.stringify({
        assets: [
          {
            id: 'mesh:normal-test',
            kind: 'mesh',
            status: 'ready',
            sha256: glb.sha256,
            path: 'assets/model.glb',
          },
        ],
      }),
    );
    const data = await startModelResourcePreview(
      {
        kind: 'resource-preview',
        projectRoot: project,
        resourceId: 'mesh:normal-test',
        expectedArtifactHash: glb.sha256,
        requestId: `shadow-${name}`,
        inspectorExecutable: resolve('target/debug/ai-game-player.exe'),
      },
      {
        workerUrl: pathToFileURL(
          resolve('dist/electron/import-preview-worker/worker.js'),
        ),
      },
    ).result;
    sceneData = {
      ...data,
      preview: {
        ...data.preview,
        images: data.preview.images.map((image) => ({
          ...image,
          bytes: Array.from(image.bytes),
        })),
      },
    };
  }
  cases.push({
    name,
    geometry: artifact.geometry,
    distance,
    lighting,
    images: masked ? { 'image:mask': maskPng.toString('base64') } : {},
    yaw: Math.atan2(position[0], position[2]),
    pitch: Math.asin(position[1] / distance),
    scene,
    sceneData,
    sceneOptions: {
      lighting,
      shadow: lighting.shadow,
      camera: views[0].snapshot.payload.cameras[0],
    },
  });
}
writeFileSync(join(evidence, 'cases.json'), JSON.stringify(cases));
const result = spawnSync(
  electron as unknown as string,
  [resolve('scripts/fixtures/model-lighting-electron.mjs'), evidence],
  { windowsHide: true, encoding: 'utf8', timeout: 45000 },
);
assert.equal(result.status, 0, result.stderr || result.stdout);
const comparisons = [];
for (const { name } of cases)
  for (const consumer of scene ? ['editor', 'scene'] : ['editor']) {
    const a = readRgbaCapture(join(evidence, `${name}-native.png`)),
      b = readRgbaCapture(join(evidence, `${name}-${consumer}.png`)),
      editor = readRgbaCapture(join(evidence, `${name}-editor.png`));
    let total = 0,
      bad = 0,
      count = 0,
      coverageMismatch = 0,
      coverage = 0;
    for (let y = 60; y < 452; y++)
      for (let x = 60; x < 452; x++) {
        const i = (y * 512 + x) * 4,
          editorCovered =
            consumer === 'editor'
              ? b.pixels[i + 3] > 127
              : [0, 1, 2].some(
                  (c) => Math.abs(b.pixels[i + c] - b.pixels[c]) > 3,
                ),
          nativeCovered = [0, 1, 2].some(
            (c) => Math.abs(a.pixels[i + c] - a.pixels[c]) > 3,
          );
        if (editorCovered || nativeCovered) coverage++;
        if (editorCovered !== nativeCovered) coverageMismatch++;
        // Transparent editor background is intentionally different from Player clear color.
        // Compare fully covered fragments; keep a separate silhouette coverage assertion.
        if (editor.pixels[i + 3] < 254) continue;
        for (let c = 0; c < 3; c++) {
          const delta = Math.abs(a.pixels[i + c] - b.pixels[i + c]);
          total += delta;
          count++;
          if (delta > 3) bad++;
        }
      }
    const row = {
      name,
      consumer,
      meanError: total / count,
      badRatio: bad / count,
      coverageMismatch: coverageMismatch / coverage,
      samples: count,
    };
    assert(
      count > 10000 &&
        row.meanError < 1.5 &&
        row.badRatio < 0.02 &&
        row.coverageMismatch < 0.01,
      JSON.stringify(row),
    );
    comparisons.push(row);
  }
const shadowEffects = [];
for (const consumer of scene
  ? ['native', 'editor', 'scene']
  : ['native', 'editor']) {
  const off = readRgbaCapture(join(evidence, `off-${consumer}.png`)).pixels,
    on = readRgbaCapture(join(evidence, `on-${consumer}.png`)).pixels;
  let dark = 0;
  for (let i = 0; i < off.length; i += 4) if (off[i] - on[i] > 20) dark++;
  assert(dark > 1000, `${consumer} failed to cast shadow`);
  const maskOff = readRgbaCapture(
      join(evidence, `mask-off-${consumer}.png`),
    ).pixels,
    maskOn = readRgbaCapture(join(evidence, `mask-on-${consumer}.png`)).pixels;
  let maskDark = 0;
  for (let i = 0; i < maskOff.length; i += 4)
    if (maskOff[i] - maskOn[i] > 20) maskDark++;
  assert(
    maskDark > 300 && maskDark < dark * 0.85,
    `${consumer} mask shadow did not preserve transparency: ${maskDark}/${dark}`,
  );
  let acne: number | null = null;
  if (curved) {
    const soloOff = readRgbaCapture(
        join(evidence, `solo-off-${consumer}.png`),
      ).pixels,
      soloOn = readRgbaCapture(
        join(evidence, `solo-on-${consumer}.png`),
      ).pixels;
    acne = 0;
    for (let i = 0; i < soloOff.length; i += 4)
      if (soloOff[i] - soloOn[i] > 10) acne++;
    assert(acne < 50, `${consumer} curved self-shadow acne: ${acne}`);
  } else
    assert.deepEqual(
      readRgbaCapture(join(evidence, `emission-off-${consumer}.png`)).pixels,
      readRgbaCapture(join(evidence, `emission-on-${consumer}.png`)).pixels,
    );
  shadowEffects.push({
    consumer,
    opaqueShadowPixels: dark,
    maskedShadowPixels: maskDark,
    selfShadowAcnePixels: acne,
  });
}
writeFileSync(
  join(evidence, 'result.json'),
  JSON.stringify(
    { result: 'passed', curved, scene, comparisons, shadowEffects },
    null,
    2,
  ),
);
console.log(
  JSON.stringify({
    result: 'passed',
    curved,
    evidence,
    comparisons,
    shadowEffects,
  }),
);
