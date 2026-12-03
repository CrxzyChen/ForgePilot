import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { ProjectManager } from '../studio/project/project-manager.ts';
import { StudioCommandRegistry } from '../studio/workspace/studio-command-registry.ts';
import { StudioChangeSetService } from '../studio/workspace/changesets/index.ts';
import { modelSourceHash } from '../studio/model/model-build.ts';
import { parseMaterialSource } from '../studio/model/material-source.ts';
import { toonBand, validateMaterialToon } from '../studio/model/material-toon.ts';
import { validateMaterialOutline } from '../studio/model/material-outline.ts';
import { validateMaterialEmissive } from '../studio/model/material-emissive.ts';
import { readRgbaCapture } from './fixtures/read-rgba-capture.ts';
const toon = {
  threshold: 0.5,
  softness: 0,
  shadowColor: [0.15, 0.05, 0.35] as [number, number, number],
};
assert.equal(toonBand(0.49, toon), 0);
assert.equal(toonBand(0.5, toon), 1);
assert(Math.abs(toonBand(0.5, { ...toon, softness: 0.2 }) - 0.5) < 1e-12);
for (const bands of [2, 4, 8])
  for (let index = 0; index < bands; index++)
    assert.equal(
      toonBand((index + 0.5) / bands, { ...toon, bands }),
      index / (bands - 1),
    );
for (const bands of [null, 1, 9, 2.5, '4'])
  assert.throws(() => validateMaterialToon({ ...toon, bands }));
for (const invalid of [
  null,
  {},
  { ...toon, threshold: -1 },
  { ...toon, softness: 2 },
  { ...toon, shadowColor: [0, 1] },
  { ...toon, extra: true },
])
  assert.throws(() => validateMaterialToon(invalid));
const outlineMode = process.argv.includes('--outline');
const emissionMode = process.argv.includes('--emission');
for (const value of [
  null,
  [],
  [0, 0],
  [0, 0, 2],
  [-1, 0, 0],
  [0, '1', 0],
  [NaN, 0, 0],
])
  assert.throws(() => validateMaterialEmissive(value));
for (const invalid of [
  null,
  {},
  { width: -1, color: [0, 0, 0] },
  { width: 2, color: [0, 0, 0] },
  { width: 0.1, color: [0, 0] },
  { width: 0.1, color: [0, 0, 0], extra: true },
])
  assert.throws(() => validateMaterialOutline(invalid));
const material = {
  schemaVersion: '1.0.0',
  materialId: 'material:toon',
  name: 'Toon',
  baseColor: [0.8, 0.6, 0.4, 1],
  toon: { ...toon, bands: 4 },
  ...(outlineMode ? { outline: { width: 0.05, color: [0.9, 0.01, 0.2] } } : {}),
  ...(emissionMode ? { emissiveFactor: [0.2, 0.4, 0.1] } : {}),
};
assert.deepEqual(
  parseMaterialSource(JSON.stringify(material)).toon,
  material.toon,
);
const evidence = mkdtempSync(resolve('artifacts/p44-toon-'));
mkdirSync(join(evidence, 'projects'));
const manager = new ProjectManager({
  templateRoot: resolve('templates'),
  storageDirectory: join(evidence, 'settings'),
  engineVersion: '0.4.0-preview.1',
});
const { root } = manager.createProject({
  parentDirectory: join(evidence, 'projects'),
  directoryName: 'toon',
  name: 'Toon shading',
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
  const path = 'models/toon.model.json',
    materialPath = 'assets/materials/toon.material.json';
  registry.execute('material.create', {
    path: materialPath,
    expectedSourceHash: null,
    expectedManifestHash: modelSourceHash(
      readFileSync(join(root, 'assets/asset-manifest.json'), 'utf8'),
    ),
    material,
  });
  registry.execute('model.create', {
    path,
    expectedSourceHash: null,
    recipe: {
      schemaVersion: '1.1.0',
      generatorVersion: 'forgepilot-static-2',
      modelId: 'model:toon',
      name: 'Toon sphere',
      units: 'meters',
      coordinateSystem: 'right-handed-y-up',
      parameters: [],
      materials: [
        {
          id: 'material:slot',
          name: 'Slot',
          baseColor: [1, 1, 1, 1],
          sourceMaterialId: 'material:toon',
        },
      ],
      parts: [
        {
          id: 'part:sphere',
          name: 'Sphere',
          parentId: null,
          materialId: 'material:slot',
          geometry: { kind: 'sphere', radius: 1, segments: 64, rings: 32 },
          transform: {
            translation: [0, 0, 0],
            rotation: [0, 0, 0, 1],
            scale: [1, 1, 1],
          },
        },
      ],
    },
  });
  const source = readFileSync(join(root, path), 'utf8');
  const observe = async (label: string) => {
    const result = await registry.executeAsync('model.observe', {
      path,
      expectedSourceHash: modelSourceHash(source),
      views: ['front'],
      lighting: { direction: [0, 0, -1], color: [1, 1, 1], intensity: 0.78 },
    });
    const data = result.data as { images: Array<{ data: string }> };
    writeFileSync(
      join(evidence, `${label}.png`),
      Buffer.from(data.images[0].data, 'base64'),
    );
    return readRgbaCapture(join(evidence, `${label}.png`));
  };
  const hard = await observe('hard');
  const query = registry.execute('material.query', { path: materialPath })
    .data as { sourceHash: string; manifestHash: string };
  const change = await changes.propose({
    summary: emissionMode
      ? 'Disable emission'
      : outlineMode
        ? 'Disable outline'
        : 'Soften Toon transition',
    operations: [
      {
        command: 'material.edit',
        input: {
          path: materialPath,
          expectedSourceHash: query.sourceHash,
          expectedManifestHash: query.manifestHash,
          material: {
            ...material,
            ...(emissionMode
              ? { emissiveFactor: [0, 0, 0] }
              : outlineMode
                ? { outline: { ...material.outline!, width: 0 } }
                : { toon: { ...material.toon, softness: 0.6 } }),
          },
        },
      },
    ],
  });
  changes.approve(change.id);
  changes.apply(change.id);
  const soft = await observe('soft');
  let changed = 0;
  for (let i = 0; i < hard.pixels.length; i += 4)
    if (Math.abs(hard.pixels[i] - soft.pixels[i]) > 5) changed++;
  assert(
    changed > 1000,
    `Expected a visible transition change, got ${changed}`,
  );
  changes.rollback(change.id);
  const restored = await observe('restored');
  assert.deepEqual(restored.pixels, hard.pixels);
  assert.equal(readFileSync(join(root, path), 'utf8'), source);
  const parameterEvidence: Array<{
    parameter: string;
    changedPixels: number;
    rgbDelta: number[];
    rollbackPixelsExact: boolean;
  }> = [];
  if (!outlineMode && !emissionMode) {
    for (const [parameter, settings] of [
      ['bands-two', { ...material.toon, bands: 2 }],
      ['bands-eight', { ...material.toon, bands: 8 }],
      ['local-direction', { ...material.toon, lightDirection: [-1, 0, 0] }],
      ['threshold', { ...material.toon, threshold: 0.8 }],
      ['shadow-color', { ...material.toon, shadowColor: [0.15, 0.8, 0.35] }],
    ] as const) {
      const current = registry.execute('material.query', { path: materialPath })
        .data as { sourceHash: string; manifestHash: string };
      const edit = await changes.propose({
        summary: `Verify rendered Toon parameter: ${parameter}`,
        operations: [
          {
            command: 'material.edit',
            input: {
              path: materialPath,
              expectedSourceHash: current.sourceHash,
              expectedManifestHash: current.manifestHash,
              material: { ...material, toon: settings },
            },
          },
        ],
      });
      changes.approve(edit.id);
      changes.apply(edit.id);
      const image = await observe(parameter);
      let changedPixels = 0;
      const rgbDelta = [0, 0, 0];
      for (let pixel = 0; pixel < hard.pixels.length; pixel += 4) {
        let largestDelta = 0;
        for (let channel = 0; channel < 3; channel++) {
          const delta =
            image.pixels[pixel + channel] - hard.pixels[pixel + channel];
          if (parameter === 'shadow-color' && channel !== 1)
            assert.equal(
              delta,
              0,
              'Green-only shadow edit changed another channel',
            );
          rgbDelta[channel] += delta;
          largestDelta = Math.max(largestDelta, Math.abs(delta));
        }
        if (largestDelta > 5) changedPixels++;
      }
      assert(
        changedPixels > 1000,
        `${parameter} did not visibly affect GPU output: ${changedPixels}`,
      );
      if (parameter === 'threshold')
        assert(
          rgbDelta.every((delta) => delta < -10000),
          'Raising threshold must darken this fixed-light surface',
        );
      if (parameter === 'shadow-color') {
        assert(
          rgbDelta[1] > 10000,
          'Green shadow multiplier must increase rendered green',
        );
        assert.equal(rgbDelta[0], 0, 'Green-only edit must preserve red');
        assert.equal(rgbDelta[2], 0, 'Green-only edit must preserve blue');
      }
      changes.rollback(edit.id);
      const reverted = await observe(`${parameter}-restored`);
      assert.deepEqual(reverted.pixels, hard.pixels, `${parameter} rollback`);
      assert.equal(readFileSync(join(root, path), 'utf8'), source);
      assert.deepEqual(
        registry.execute('material.query', { path: materialPath }).data,
        current,
      );
      parameterEvidence.push({
        parameter,
        changedPixels,
        rgbDelta,
        rollbackPixelsExact: true,
      });
    }
  }
  writeFileSync(
    join(evidence, 'result.json'),
    JSON.stringify({
      result: 'passed',
      root,
      changed,
      rollbackPixelsExact: true,
      parameterEvidence,
    }),
  );
  console.log(JSON.stringify({ result: 'passed', evidence, root, changed }));
} finally {
  registry.dispose();
  manager.closeProject();
}
