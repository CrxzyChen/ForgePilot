import { evidenceRun } from './test-support/run-storage.mjs';
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { ProjectManager } from '../studio/project/project-manager.ts';
import { StudioCommandRegistry } from '../studio/workspace/studio-command-registry.ts';
import { StudioChangeSetService } from '../studio/workspace/changesets/index.ts';
import { modelSourceHash } from '../studio/model/model-build.ts';
import { modelPng } from './fixtures/model-png.ts';
import { readRgbaCapture } from './fixtures/read-rgba-capture.ts';
import type { ModelRecipe } from '../studio/model/model-types.ts';
const evidence = evidenceRun('p43-alpha-texture');
mkdirSync(join(evidence, 'projects'));
const manager = new ProjectManager({
  templateRoot: resolve('templates'),
  storageDirectory: join(evidence, 'settings'),
  engineVersion: '0.4.0-preview.1',
});
const { root } = manager.createProject({
  parentDirectory: join(evidence, 'projects'),
  directoryName: 'mask',
  name: 'Mask depth test',
  preset: 'empty-3d',
  initializeGit: false,
});
const kernelCliPath = resolve('target/debug/kernelctl.exe'),
  registry = new StudioCommandRegistry({
    projectRoot: root,
    kernelCliPath,
    playerExecutablePath: resolve('target/debug/ai-game-player.exe'),
  }),
  changes = new StudioChangeSetService({
    projectRoot: root,
    kernelCliPath,
    registry,
  });
try {
  const manifestPath = join(root, 'assets/asset-manifest.json'),
    manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  const png = modelPng(64, 255, 64, [255, 255, 255], undefined, (x, y) =>
    (Math.floor(x / 16) + Math.floor(y / 16)) % 2 ? 0 : 255,
  );
  mkdirSync(join(root, 'assets/textures'), { recursive: true });
  writeFileSync(join(root, 'assets/textures/cutout.png'), png);
  manifest.assets.push({
    id: 'image:cutout',
    kind: 'image',
    status: 'ready',
    path: 'assets/textures/cutout.png',
    mime: 'image/png',
    bytes: png.length,
    sha256: createHash('sha256').update(png).digest('hex'),
  });
  writeFileSync(manifestPath, JSON.stringify(manifest));
  const material = {
    schemaVersion: '1.0.0',
    materialId: 'material:mask',
    name: 'Mask',
    baseColor: [1, 0, 0, 1],
    baseColorTexture: { resourceId: 'image:cutout' },
    doubleSided: true,
    alphaMode: 'MASK',
    alphaCutoff: 0.5,
  };
  registry.execute('material.create', {
    path: 'assets/materials/mask.material.json',
    expectedSourceHash: null,
    expectedManifestHash: modelSourceHash(readFileSync(manifestPath, 'utf8')),
    material,
  });
  const recipe: ModelRecipe = {
    schemaVersion: '1.1.0',
    generatorVersion: 'forgepilot-static-2',
    modelId: 'model:mask-depth',
    name: 'Mask depth',
    units: 'meters',
    coordinateSystem: 'right-handed-y-up',
    parameters: [],
    materials: [
      {
        id: 'material:front',
        name: 'Front',
        baseColor: [1, 0, 0, 1],
        sourceMaterialId: 'material:mask',
      },
      {
        id: 'material:back',
        name: 'Back',
        baseColor: [0, 0, 1, 1],
        doubleSided: true,
      },
    ],
    parts: ['front', 'back'].map((name, index) => ({
      id: `part:${name}`,
      name,
      parentId: null,
      materialId: `material:${name}`,
      geometry: { kind: 'plane', size: [2, 2] },
      transform: {
        translation: [0, 0, index === 0 ? 0.1 : 0],
        rotation: [Math.SQRT1_2, 0, 0, Math.SQRT1_2],
        scale: [1, 1, 1],
      },
    })),
  };
  const path = 'models/mask.model.json';
  registry.execute('model.create', { path, expectedSourceHash: null, recipe });
  const observe = async (label: string) => {
    const response = await registry.executeAsync('model.observe', {
      path,
      expectedSourceHash: modelSourceHash(
        readFileSync(join(root, path), 'utf8'),
      ),
    });
    const images = (response.data as { images: Array<{ data: string }> })
      .images;
    images.forEach((image, index) =>
      writeFileSync(
        join(evidence, `${label}-${index}.png`),
        Buffer.from(image.data, 'base64'),
      ),
    );
    const capture = readRgbaCapture(join(evidence, `${label}-0.png`));
    let red = 0,
      blue = 0;
    for (let i = 0; i < capture.pixels.length; i += 4) {
      const [r, g, b] = capture.pixels.subarray(i, i + 3);
      if (r > 60 && r > g * 2 && r > b * 2) red++;
      if (b > 60 && b > g * 2 && b > r * 2) blue++;
    }
    return { red, blue, pixels: capture.pixels };
  };
  const cutout = await observe('cutout');
  assert(
    cutout.red > 1000 && cutout.blue > 1000,
    JSON.stringify({ red: cutout.red, blue: cutout.blue }),
  );
  const queried = registry.execute('material.query', {
    path: 'assets/materials/mask.material.json',
  }).data as { sourceHash: string; manifestHash: string };
  const change = await changes.propose({
    summary: 'Show all alpha texels',
    operations: [
      {
        command: 'material.edit',
        input: {
          path: 'assets/materials/mask.material.json',
          material: { ...material, alphaCutoff: 0 },
          expectedSourceHash: queried.sourceHash,
          expectedManifestHash: queried.manifestHash,
        },
      },
    ],
  });
  changes.approve(change.id);
  changes.apply(change.id);
  const solid = await observe('solid');
  assert(
    solid.red > cutout.red * 1.5 && solid.blue < cutout.blue * 0.05,
    JSON.stringify({
      cutout: { red: cutout.red, blue: cutout.blue },
      solid: { red: solid.red, blue: solid.blue },
    }),
  );
  changes.rollback(change.id);
  const restored = await observe('restored');
  assert.deepEqual(restored.pixels, cutout.pixels);
  console.log(
    JSON.stringify({
      gate: 'P43 texture alpha depth',
      result: 'passed',
      evidence,
      transparentTexelsRevealRearGeometry: true,
      solidTexelsOccludeRearGeometry: true,
      thresholdZeroKeepsZeroAlpha: true,
      rollbackPixelsExact: true,
    }),
  );
} finally {
  registry.dispose();
  manager.closeProject();
}
