import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { build } from 'vite';
import electron from 'electron';
import { modelObservationViews } from '../studio/model/model-observation-views.ts';
import { ProjectManager } from '../studio/project/project-manager.ts';
import { StudioCommandRegistry } from '../studio/workspace/studio-command-registry.ts';
import { StudioChangeSetService } from '../studio/workspace/changesets/index.ts';
import { buildModelArtifact, modelSourceHash } from '../studio/model/model-build.ts';
import { exportModelGlb } from '../studio/model/model-glb.ts';
import { readGlbContainer } from '../studio/model/model-glb-container.ts';
import { parseMaterialSource } from '../studio/model/material-source.ts';
import { parseModelRecipe } from '../studio/model/model-recipe.ts';
import { modelPng } from './fixtures/model-png.ts';
import { readRgbaCapture } from './fixtures/read-rgba-capture.ts';
import { DEFAULT_MODEL_LIGHTING } from '../studio/model/model-observation-lighting.ts';
const toonDirection = process.argv.includes('--toon-direction');
const evidence = mkdtempSync(resolve('artifacts/p43-normal-authoring-'));
mkdirSync(join(evidence, 'projects'));
const manager = new ProjectManager({
  templateRoot: resolve('templates'),
  storageDirectory: join(evidence, 'settings'),
  engineVersion: '0.4.0-preview.1',
});
const { root } = manager.createProject({
  parentDirectory: join(evidence, 'projects'),
  directoryName: 'normal',
  name: 'Normal authoring',
  preset: 'empty-3d',
  initializeGit: false,
});
const kernelCliPath = resolve('target/debug/kernelctl.exe');
const registry = new StudioCommandRegistry({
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
  const bytes = modelPng(1, 255, 1, [230, 128, 204]),
    imagePath = 'assets/normal.png';
  writeFileSync(join(root, imagePath), bytes);
  manifest.assets.push({
    id: 'image:normal',
    path: imagePath,
    kind: 'image',
    status: 'ready',
    mime: 'image/png',
    bytes: bytes.length,
    sha256: createHash('sha256').update(bytes).digest('hex'),
  });
  writeFileSync(manifestPath, JSON.stringify(manifest));
  const material = {
      schemaVersion: '1.0.0' as const,
      materialId: 'material:normal',
      name: 'Normal surface',
      baseColor: [0.5, 0.5, 0.5, 1],
      normalTexture: { resourceId: 'image:normal', scale: 1 },
      ...(toonDirection
        ? {
            toon: {
              threshold: 0.5,
              softness: 0.1,
              shadowColor: [0.2, 0.1, 0.3],
              lightDirection: [1, 0, 0],
            },
          }
        : {}),
    },
    materialPath = 'assets/materials/normal.material.json';
  for (const scale of [-1, 4.1, NaN, '1'])
    assert.throws(() =>
      parseMaterialSource(
        JSON.stringify({
          ...material,
          normalTexture: { resourceId: 'image:normal', scale },
        }),
      ),
    );
  registry.execute('material.create', {
    path: materialPath,
    expectedSourceHash: null,
    expectedManifestHash: modelSourceHash(readFileSync(manifestPath, 'utf8')),
    material,
  });
  const path = 'models/normal.model.json',
    recipe = {
      schemaVersion: '1.1.0',
      generatorVersion: 'forgepilot-static-2',
      modelId: 'model:normal',
      name: 'Normal plane',
      units: 'meters',
      coordinateSystem: 'right-handed-y-up',
      parameters: [],
      materials: [
        {
          id: 'material:slot',
          name: 'Normal',
          baseColor: [0.5, 0.5, 0.5, 1],
          sourceMaterialId: material.materialId,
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
    };
  registry.execute('model.create', { path, expectedSourceHash: null, recipe });
  const source = readFileSync(join(root, path), 'utf8'),
    sources = new Map([
      [material.materialId, readFileSync(join(root, materialPath), 'utf8')],
    ]);
  const artifact = buildModelArtifact(source, { materialSources: sources });
  assert(artifact.geometry.meshes[0].tangents);
  assert(artifact.adapterTuple.adapter.includes('mikktspace'));
  const inline = {
    ...recipe,
    materials: [
      {
        id: 'material:slot',
        name: 'Normal',
        baseColor: [0.5, 0.5, 0.5, 1],
        normalTexture: { resourceId: 'image:normal', scale: 1 },
      },
    ],
  };
  parseModelRecipe(JSON.stringify(inline));
  assert.throws(() =>
    parseModelRecipe(
      JSON.stringify({
        ...inline,
        schemaVersion: '1.0.0',
        generatorVersion: 'forgepilot-static-1',
      }),
    ),
  );
  const glb = exportModelGlb(
    source,
    {
      images: new Map([
        ['image:normal', { bytes, mimeType: 'image/png' as const }],
      ]),
      inspectorExecutable: resolve('target/debug/ai-game-player.exe'),
    },
    sources,
  );
  writeFileSync(join(evidence, 'normal.glb'), glb.bytes);
  const doc = readGlbContainer(glb.bytes).document;
  assert.equal(
    (doc.materials as { normalTexture: { scale: number } }[])[0].normalTexture
      .scale,
    1,
  );
  assert.notEqual(
    (doc.meshes as { primitives: { attributes: { TANGENT?: number } }[] }[])[0]
      .primitives[0].attributes.TANGENT,
    undefined,
  );
  const observe = async (name: string) => {
    const result = await registry.executeAsync('model.observe', {
      path,
      expectedSourceHash: modelSourceHash(source),
      views: ['front'],
    });
    const capture = join(evidence, `${name}.png`);
    writeFileSync(
      capture,
      Buffer.from(
        (result.data as { images: { data: string }[] }).images[0].data,
        'base64',
      ),
    );
    return readRgbaCapture(capture).pixels;
  };
  const before = await observe('normal');
  const q = registry.execute('material.query', { path: materialPath }).data as {
    sourceHash: string;
    manifestHash: string;
  };
  const views = modelObservationViews({
    artifact,
    expectedSourceHash: artifact.sourceHash,
    asset: {
      id: 'mesh:normal',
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
  writeFileSync(
    join(evidence, 'cases.json'),
    JSON.stringify([
      {
        name: 'normal',
        geometry: artifact.geometry,
        distance: views[0].camera.transform3d.position[2],
        images: { 'image:normal': bytes.toString('base64') },
        scene: true,
        sceneNormal: [230, 128, 204, 255],
        sceneOptions: {
          distance: views[0].camera.transform3d.position[2],
          lighting: DEFAULT_MODEL_LIGHTING,
        },
      },
    ]),
  );
  const rendered = spawnSync(
    electron as unknown as string,
    [resolve('scripts/fixtures/model-lighting-electron.mjs'), evidence],
    { windowsHide: true, encoding: 'utf8', timeout: 45000 },
  );
  assert.equal(rendered.status, 0, rendered.stderr || String(rendered.error));
  const editor = readRgbaCapture(join(evidence, 'normal-editor.png')).pixels;
  let error = 0,
    count = 0;
  for (let y = 180; y < 330; y++)
    for (let x = 180; x < 330; x++) {
      const i = (y * 512 + x) * 4;
      for (let c = 0; c < 3; c++) {
        error += Math.abs(before[i + c] - editor[i + c]);
        count++;
      }
    }
  assert(
    error / count < 1.5,
    `Source-authored normal preview differs from Player: ${error / count}`,
  );
  const scene = readRgbaCapture(join(evidence, 'normal-scene.png')).pixels;
  let sceneError = 0;
  for (let y = 180; y < 330; y++)
    for (let x = 180; x < 330; x++)
      for (let c = 0; c < 3; c++) {
        const i = (y * 512 + x) * 4 + c;
        sceneError += Math.abs(before[i] - scene[i]);
      }
  assert(
    sceneError / count < 1.5,
    `Scene normal preview differs from Player: ${sceneError / count}`,
  );
  const proposal = await changes.propose({
    summary: 'Normal strength zero',
    operations: [
      {
        command: 'material.edit',
        input: {
          path: materialPath,
          expectedSourceHash: q.sourceHash,
          expectedManifestHash: q.manifestHash,
          material: {
            ...material,
            normalTexture: { resourceId: 'image:normal', scale: 0 },
          },
        },
      },
    ],
  });
  changes.approve(proposal.id);
  changes.apply(proposal.id);
  const off = await observe('zero');
  assert.notDeepEqual(off, before);
  let changedPixels = 0;
  for (let i = 0; i < off.length; i += 4)
    if (Math.abs(off[i] - before[i]) > 5) changedPixels++;
  assert(
    changedPixels > 1000,
    `Normal strength must visibly change shading: ${changedPixels}`,
  );
  changes.rollback(proposal.id);
  assert.deepEqual(await observe('restored'), before);
  assert.equal(readFileSync(join(root, path), 'utf8'), source);
  writeFileSync(
    join(evidence, 'result.json'),
    JSON.stringify(
      {
        result: 'passed',
        automaticTangents: true,
        standardGlb: true,
        nativeObservation: true,
        exactRollback: true,
        sourceUnchanged: true,
        toonLocalDirection: toonDirection,
        sceneMeanError: sceneError / count,
        editorMeanError: error / count,
        changedPixels,
      },
      null,
      2,
    ),
  );
  console.log(JSON.stringify({ result: 'passed', evidence }));
} finally {
  registry.dispose();
  manager.closeProject();
}
