import { evidenceRun, temporaryFixture } from './test-support/run-storage.mjs';
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { build } from 'vite';
import electron from 'electron';
import { ProjectManager } from '../studio/project/project-manager.ts';
import { StudioCommandRegistry } from '../studio/workspace/studio-command-registry.ts';
import { StudioChangeSetService } from '../studio/workspace/changesets/index.ts';
import { buildModelArtifact, modelSourceHash } from '../studio/model/model-build.ts';
import { exportModelGlb } from '../studio/model/model-glb.ts';
import { modelObservationViews } from '../studio/model/model-observation-views.ts';
import { modelPng } from './fixtures/model-png.ts';
import { readRgbaCapture } from './fixtures/read-rgba-capture.ts';
const evidence = evidenceRun('p44-emission-texture');
const compiled = temporaryFixture('p44-emission-texture');
mkdirSync(join(evidence, 'projects'));
const manager = new ProjectManager({
  templateRoot: resolve('templates'),
  storageDirectory: join(evidence, 'settings'),
  engineVersion: '0.4.0-preview.1',
});
const { root } = manager.createProject({
  parentDirectory: join(evidence, 'projects'),
  directoryName: 'emission',
  name: 'Emission texture',
  preset: 'empty-3d',
  initializeGit: false,
});
const player = resolve('target/debug/ai-game-player.exe'),
  kernelCliPath = resolve('target/debug/kernelctl.exe');
const registry = new StudioCommandRegistry({
    projectRoot: root,
    kernelCliPath,
    playerExecutablePath: player,
  }),
  changes = new StudioChangeSetService({
    projectRoot: root,
    kernelCliPath,
    registry,
  });
try {
  const manifestPath = join(root, 'assets/asset-manifest.json'),
    manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  const png = modelPng(64, 0, 64, [0, 0, 0], (x) =>
    x < 32 ? [128, 0, 0] : [0, 255, 0],
  );
  const images = new Map([
    ['image:emission', { bytes: png, mimeType: 'image/png' as const }],
    [
      'image:base',
      {
        bytes: modelPng(64, 255, 64, [0, 0, 255]),
        mimeType: 'image/png' as const,
      },
    ],
  ]);
  mkdirSync(join(root, 'assets/textures'), { recursive: true });
  for (const [id, image] of images) {
    const path = `assets/textures/${id.split(':')[1]}.png`;
    writeFileSync(join(root, path), image.bytes);
    manifest.assets.push({
      id,
      path,
      kind: 'image',
      status: 'ready',
      mime: image.mimeType,
      bytes: image.bytes.length,
      sha256: createHash('sha256').update(image.bytes).digest('hex'),
    });
  }
  writeFileSync(manifestPath, JSON.stringify(manifest));
  const material = {
    schemaVersion: '1.0.0',
    materialId: 'material:toon',
    name: 'Emission',
    baseColor: [0, 0, 0, 1],
    baseColorTexture: { resourceId: 'image:base' },
    emissiveFactor: [1, 1, 1],
    emissiveTexture: { resourceId: 'image:emission' },
    doubleSided: true,
  };
  const materialPath = 'assets/materials/toon.material.json';
  registry.execute('material.create', {
    path: materialPath,
    expectedSourceHash: null,
    expectedManifestHash: modelSourceHash(readFileSync(manifestPath, 'utf8')),
    material,
  });
  const path = 'models/toon.model.json';
  registry.execute('model.create', {
    path,
    expectedSourceHash: null,
    recipe: {
      schemaVersion: '1.1.0',
      generatorVersion: 'forgepilot-static-2',
      modelId: 'model:emission',
      name: 'Emission plane',
      units: 'meters',
      coordinateSystem: 'right-handed-y-up',
      parameters: [],
      materials: [
        {
          id: 'material:slot',
          name: 'Emission',
          baseColor: [0, 0, 0, 1],
          sourceMaterialId: 'material:toon',
        },
      ],
      parts: [
        {
          id: 'part:plane',
          name: 'Plane',
          parentId: null,
          materialId: 'material:slot',
          geometry: { kind: 'plane', size: [2, 2] },
          transform: {
            translation: [0, 0, 0],
            rotation: [Math.SQRT1_2, 0, 0, Math.SQRT1_2],
            scale: [1, 1, 1],
          },
        },
      ],
    },
  });
  const source = readFileSync(join(root, path), 'utf8'),
    sources = new Map([
      [material.materialId, readFileSync(join(root, materialPath), 'utf8')],
    ]);
  const observe = async (label: string) => {
    const result = await registry.executeAsync('model.observe', {
      path,
      expectedSourceHash: modelSourceHash(source),
      views: ['front'],
    });
    writeFileSync(
      join(evidence, `${label}.png`),
      Buffer.from(
        (result.data as { images: { data: string }[] }).images[0].data,
        'base64',
      ),
    );
    return readRgbaCapture(join(evidence, `${label}.png`));
  };
  const original = await observe('texture-native');
  const colors = (pixels: Uint8Array) => {
    let red = 0,
      green = 0;
    for (let i = 0; i < pixels.length; i += 4) {
      if (
        Math.abs(pixels[i] - 128) <= 2 &&
        pixels[i + 1] < 3 &&
        pixels[i + 2] < 3
      )
        red++;
      if (pixels[i] < 3 && pixels[i + 1] > 250 && pixels[i + 2] < 3) green++;
    }
    return { red, green };
  };
  const native = colors(original.pixels);
  assert(native.red > 1000 && native.green > 1000, JSON.stringify(native));
  const q = registry.execute('material.query', { path: materialPath }).data as {
    sourceHash: string;
    manifestHash: string;
  };
  const c = await changes.propose({
    summary: 'Disable emission texture factor',
    operations: [
      {
        command: 'material.edit',
        input: {
          path: materialPath,
          expectedSourceHash: q.sourceHash,
          expectedManifestHash: q.manifestHash,
          material: { ...material, emissiveFactor: [0, 0, 0] },
        },
      },
    ],
  });
  changes.approve(c.id);
  changes.apply(c.id);
  const off = colors((await observe('off')).pixels);
  assert.equal(off.red + off.green, 0);
  changes.rollback(c.id);
  assert.deepEqual((await observe('restored')).pixels, original.pixels);
  const artifact = buildModelArtifact(source, { materialSources: sources }),
    glb = exportModelGlb(
      source,
      { images, inspectorExecutable: player },
      sources,
    );
  const views = modelObservationViews({
    artifact,
    expectedSourceHash: artifact.sourceHash,
    asset: {
      id: 'mesh:emission',
      kind: 'mesh',
      sourceHash: glb.sha256,
      projectPath: 'model.glb',
    },
    viewport: [512, 512],
    views: ['front'],
  });
  await build({
    configFile: false,
    publicDir: false,
    logLevel: 'error',
    build: {
      outDir: compiled,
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
  writeFileSync(
    join(evidence, 'cases.json'),
    JSON.stringify([
      {
        name: 'texture',
        geometry: artifact.geometry,
        distance: views[0].camera.transform3d.position[2],
        images: Object.fromEntries(
          [...images].map(([id, image]) => [
            id,
            image.bytes.toString('base64'),
          ]),
        ),
      },
    ]),
  );
  const run = spawnSync(
    electron as unknown as string,
    [resolve('scripts/fixtures/model-lighting-electron.mjs'), evidence, compiled],
    { windowsHide: true, encoding: 'utf8', timeout: 45000 },
  );
  assert.equal(run.status, 0, run.stderr || run.stdout || String(run.error));
  const editor = colors(
    readRgbaCapture(join(evidence, 'texture-editor.png')).pixels,
  );
  assert(editor.red > 1000 && editor.green > 1000, JSON.stringify(editor));
  assert(
    Math.abs(editor.red - native.red) / native.red < 0.1 &&
      Math.abs(editor.green - native.green) / native.green < 0.1,
  );
  const result = {
    result: 'passed',
    evidence,
    root,
    native,
    editor,
    emissionAlphaIgnored: true,
    srgbMidtone: true,
    independentTextures: true,
    exactRollback: true,
  };
  writeFileSync(join(evidence, 'result.json'), JSON.stringify(result, null, 2));
  console.log(JSON.stringify(result));
} finally {
  registry.dispose();
  manager.closeProject();
}
