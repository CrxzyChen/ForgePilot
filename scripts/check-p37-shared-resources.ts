import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { ProjectManager } from '../studio/project/project-manager.ts';
import { StudioCommandRegistry } from '../studio/workspace/studio-command-registry.ts';
import { StudioChangeSetService } from '../studio/workspace/changesets/index.ts';
import { ModelResourceService } from '../studio/model/model-resource-service.ts';
import { projectSceneToRenderSnapshot } from '../studio/presentation/runtime-projection.ts';
import type { SceneDocument } from '../studio/contracts/scene-documents.ts';
import type { ModelRecipe } from '../studio/model/model-types.ts';
import { parseModelRecipe } from '../studio/model/model-recipe.ts';
import { StudioGameBuildService } from '../studio/workspace/studio-game-build-service.ts';
import { readRgbaCapture } from './fixtures/read-rgba-capture.ts';
import { captureReleaseSource, assertReleaseSourceUnchanged } from './release-source-provenance.mjs';

const sourceCapture = captureReleaseSource(resolve('.'));
const gpu = process.argv.includes('--gpu');
const scratch = mkdtempSync(
  gpu
    ? resolve('artifacts/r6-shared-native-')
    : join(tmpdir(), 'forgepilot-shared-model-'),
);
mkdirSync(join(scratch, 'projects'));
const manager = new ProjectManager({
  templateRoot: resolve('templates'),
  storageDirectory: join(scratch, 'settings'),
  engineVersion: '0.4.0-preview.1',
});
const project = manager.createProject({
  parentDirectory: join(scratch, 'projects'),
  directoryName: 'game',
  name: 'Shared model test',
  preset: 'empty-3d',
  initializeGit: false,
});
const registry = new StudioCommandRegistry({
  projectRoot: project.root,
  kernelCliPath: resolve('target/debug/kernelctl.exe'),
});
const changes = new StudioChangeSetService({
  projectRoot: project.root,
  kernelCliPath: resolve('target/debug/kernelctl.exe'),
  registry,
});
const resources = new ModelResourceService(project.root);
const read = (path: string) => readFileSync(join(project.root, path));
const hash = (bytes: Buffer) =>
  createHash('sha256').update(bytes).digest('hex');
const scenePath: string = JSON.parse(read('project.aigame.json').toString())
  .entry.scene;
const scene = (): SceneDocument => JSON.parse(read(scenePath).toString());
const assets = () =>
  JSON.parse(read('assets/asset-manifest.json').toString()).assets;
const apply = async (command: string, input: Record<string, unknown>) => {
  const proposal = await changes.propose({
    summary: command,
    operations: [{ command, input }],
  });
  changes.approve(proposal.id);
  changes.apply(proposal.id);
  return proposal.id;
};
const recipe: ModelRecipe = {
  schemaVersion: '1.0.0',
  generatorVersion: 'forgepilot-static-1',
  modelId: 'model:shared',
  name: 'Shared granary',
  units: 'meters',
  coordinateSystem: 'right-handed-y-up',
  parameters: [],
  materials: [{ id: 'material:wall', name: 'Wall', baseColor: [0, 0, 1, 1] }],
  parts: [
    {
      id: 'part:body',
      name: 'Body',
      parentId: null,
      materialId: 'material:wall',
      geometry: { kind: 'box', size: [2, 3, 4] },
      transform: {
        translation: [0, 0, 0],
        rotation: [0, 0, 0, 1],
        scale: [1, 1, 1],
      },
    },
  ],
};
const publish = async (path: string, resourceId: string) => {
  const current = resources.query({ path, resourceId });
  const impact = registry.execute('model.resource.references', { resourceId })
    .data as { revision: string; complete: boolean };
  assert(impact.complete);
  return await apply('model.resource.publish', {
    path,
    resourceId,
    expectedSourceHash: hash(read(path)),
    expectedManifestHash: hash(read('assets/asset-manifest.json')),
    expectedArtifactHash: current.artifactHash,
    expectedReferenceRevision: impact.revision,
  });
};
try {
  const behaviorPath = 'scripts/behaviors/model-marker.ts';
  await apply('project.file.create', {
    path: behaviorPath,
    content:
      "import { defineBehavior } from '@aigame/sdk';\nexport default defineBehavior({});\n",
  });
  const runtimePath = 'scripts/runtime.json',
    runtimeBefore = read(runtimePath);
  const runtime = JSON.parse(runtimeBefore.toString());
  runtime.modules.push({
    id: 'test:model-marker',
    kind: 'behavior',
    source: behaviorPath,
  });
  await apply('project.file.write', {
    path: runtimePath,
    baseHash: hash(runtimeBefore),
    content: JSON.stringify(runtime, null, 2) + '\n',
  });
  await apply('model.create', {
    path: 'models/shared.model.json',
    expectedSourceHash: null,
    recipe,
  });
  const duplicateInput = {
    sourcePath: 'models/shared.model.json',
    path: 'models/independent.model.json',
    expectedSourceHash: hash(read('models/shared.model.json')),
    modelId: 'model:independent',
    name: 'Independent granary',
  };
  assert.throws(
    () =>
      registry.execute('model.preview', {
        command: 'model.duplicate',
        input: { ...duplicateInput, expectedSourceHash: '0'.repeat(64) },
      }),
    /changed/,
  );
  assert.throws(
    () =>
      registry.execute('model.preview', {
        command: 'model.duplicate',
        input: { ...duplicateInput, modelId: recipe.modelId },
      }),
    /different model/,
  );
  const duplication = await apply('model.duplicate', duplicateInput);
  const copied = read('models/independent.model.json');
  const origin = {
    kind: 'independent-copy',
    modelId: recipe.modelId,
    path: duplicateInput.sourcePath,
    sourceHash: duplicateInput.expectedSourceHash,
  };
  assert.deepEqual(parseModelRecipe(copied.toString()).origin, origin);
  changes.rollback(duplication);
  assert.equal(existsSync(join(project.root, duplicateInput.path)), false);
  await apply('model.duplicate', duplicateInput);
  assert.deepEqual(read(duplicateInput.path), copied);
  for (const patch of [
    { kind: 'linked-copy' },
    { modelId: duplicateInput.modelId },
    { sourceHash: 'wrong' },
    { path: '../outside.model.json' },
    { path: '/absolute.model.json' },
    { path: 'C:/outside.model.json' },
    { path: 'models\\outside.model.json' },
    { path: 'models//a.model.json' },
    { path: 'models/./a.model.json' },
    { path: 'models/../a.model.json' },
    { path: 'models/a\u0000.model.json' },
    { unexpected: true },
  ])
    assert.throws(() =>
      parseModelRecipe(
        JSON.stringify({
          ...JSON.parse(copied.toString()),
          origin: { ...origin, ...patch },
        }),
      ),
    );
  const secondCopy = await apply('model.duplicate', {
    ...duplicateInput,
    sourcePath: duplicateInput.path,
    path: 'models/third.model.json',
    modelId: 'model:third',
    expectedSourceHash: hash(copied),
    name: 'Third granary',
  });
  assert.deepEqual(
    parseModelRecipe(read('models/third.model.json').toString()).origin,
    {
      ...origin,
      modelId: duplicateInput.modelId,
      path: duplicateInput.path,
      sourceHash: hash(copied),
    },
  );
  changes.rollback(secondCopy);
  await publish('models/shared.model.json', 'asset:shared');
  await publish('models/independent.model.json', 'asset:independent');
  const independentQuery = resources.query({
    path: duplicateInput.path,
    resourceId: 'asset:independent',
  });
  assert.deepEqual(independentQuery.sourceOrigin, origin);
  assert.deepEqual(
    JSON.parse(read(independentQuery.metadata!.provenance).toString()).origin,
    origin,
  );
  // The ancestor may move or disappear; provenance is historical, not a dependency.
  const ancestor = join(project.root, duplicateInput.sourcePath);
  renameSync(ancestor, `${ancestor}.test-backup`);
  try {
    assert.equal(
      resources.query({
        path: duplicateInput.path,
        resourceId: 'asset:independent',
      }).status,
      'ready',
    );
    const detachedPreview = await changes.propose({
      summary: 'Verify independent publication without ancestor',
      operations: [
        {
          command: 'model.resource.publish',
          input: {
            path: duplicateInput.path,
            resourceId: 'asset:independent',
            expectedSourceHash: independentQuery.sourceHash,
            expectedManifestHash: independentQuery.manifestHash,
            expectedArtifactHash: independentQuery.artifactHash,
          },
        },
      ],
    });
    assert(detachedPreview.id);
  } finally {
    renameSync(`${ancestor}.test-backup`, ancestor);
  }
  const oldImpact = registry.execute('model.resource.references', {
    resourceId: 'asset:shared',
  }).data as { revision: string };
  for (const [id, mesh] of [
    ['test:first', 'asset:shared'],
    ['test:second', 'asset:shared'],
    ['test:independent', 'asset:independent'],
  ]) {
    await apply('scene.object.create', { scene: scenePath, id, name: id });
    await apply('scene.component.add', {
      scene: scenePath,
      objectId: id,
      type: 'render:mesh3d',
      data: {},
    });
    await apply('scene.component.add', {
      scene: scenePath,
      objectId: id,
      type: 'physics:collider3d',
      data: { size: { x: 2, y: 3, z: 4 }, isTrigger: true },
    });
    await apply('scene.component.add', {
      scene: scenePath,
      objectId: id,
      type: 'core:script',
      data: { path: behaviorPath, enabled: true },
    });
    const component = scene()
      .objects.find((object) => object.id === id)!
      .components.find((item) => item.type === 'render:mesh3d')!;
    const path =
      mesh === 'asset:shared'
        ? 'models/shared.model.json'
        : 'models/independent.model.json';
    const resource = resources.query({ path, resourceId: mesh });
    const binding = {
      path,
      resourceId: mesh,
      scene: scenePath,
      objectId: id,
      componentId: component.id,
      expectedSceneHash: hash(read(scenePath)),
      expectedSourceHash: resource.sourceHash,
      expectedManifestHash: resource.manifestHash,
      expectedArtifactHash: resource.artifactHash,
    };
    await assert.rejects(
      async () =>
        await apply('model.resource.bind', {
          ...binding,
          expectedSceneHash: '0'.repeat(64),
        }),
      /changed/,
    );
    if (id === 'test:first') {
      for (const key of [
        'expectedSourceHash',
        'expectedManifestHash',
        'expectedArtifactHash',
      ])
        await assert.rejects(
          async () =>
            await apply('model.resource.bind', {
              ...binding,
              [key]: '0'.repeat(64),
            }),
          /changed/,
        );
      await assert.rejects(
        async () =>
          await apply('model.resource.bind', {
            ...binding,
            resourceId: 'asset:missing',
          }),
        /ready/,
      );
      await assert.rejects(
        async () =>
          await apply('model.resource.bind', {
            ...binding,
            componentId: 'test:missing',
          }),
        /render:mesh3d/,
      );
      await assert.rejects(
        async () =>
          await apply('model.resource.bind', {
            ...binding,
            scene: '../outside.json',
          }),
        /路径不安全/,
      );
    }
    const beforeBinding = read(scenePath);
    const bound = await apply('model.resource.bind', binding);
    const expectedScene = JSON.parse(beforeBinding.toString()) as SceneDocument;
    expectedScene.objects
      .find((object) => object.id === id)!
      .components.find((item) => item.id === component.id)!.data.mesh = mesh;
    assert.deepEqual(
      scene(),
      expectedScene,
      'Binding only changes the selected mesh field, preserving manual colliders and other components.',
    );
    assert.equal(
      scene()
        .objects.find((object) => object.id === id)!
        .components.find((item) => item.id === component.id)!.data.mesh,
      mesh,
    );
    changes.rollback(bound);
    assert.deepEqual(read(scenePath), beforeBinding);
    await apply('model.resource.bind', binding);
  }
  await apply('prefab.create', {
    scene: scenePath,
    objectId: 'test:first',
    path: 'prefabs/granary.prefab.json',
    name: 'Granary',
  });
  await apply('prefab.instantiate', {
    scene: scenePath,
    path: 'prefabs/granary.prefab.json',
  });
  const originalScene = read(scenePath),
    originalPrefab = read('prefabs/granary.prefab.json');
  const references = registry.execute('model.resource.references', {
    resourceId: 'asset:shared',
  }).data as {
    complete: boolean;
    references: Array<{
      documentPath: string;
      objectId: string;
      componentId: string;
      resourceId: string;
    }>;
  };
  assert.equal(references.complete, true);
  assert.equal(references.references.length, 4);
  assert.equal(
    references.references.filter((item) => item.documentPath === scenePath)
      .length,
    3,
  );
  assert.equal(
    references.references.filter(
      (item) => item.documentPath === 'prefabs/granary.prefab.json',
    ).length,
    1,
  );
  assert(
    references.references.every(
      (item) =>
        item.resourceId === 'asset:shared' && item.objectId && item.componentId,
    ),
  );
  const independentSource = read('models/independent.model.json');
  const readyShared = resources.query({
    path: 'models/shared.model.json',
    resourceId: 'asset:shared',
  });
  await assert.rejects(
    async () =>
      await apply('model.resource.publish', {
        path: 'models/shared.model.json',
        resourceId: 'asset:shared',
        expectedSourceHash: readyShared.sourceHash,
        expectedManifestHash: readyShared.manifestHash,
        expectedArtifactHash: readyShared.artifactHash,
        expectedReferenceRevision: oldImpact.revision,
      }),
    /References changed/,
  );
  assert.deepEqual(read(scenePath), originalScene);
  const beforeAssets = assets();
  const independentAsset = beforeAssets.find(
    (a: { id: string }) => a.id === 'asset:independent',
  );
  const independentBytes = read(independentAsset.path);
  const projectSnapshot = () =>
    projectSceneToRenderSnapshot({
      scene: scene(),
      assets: assets(),
    }).payload.drawables.filter((item) => item.primitive === 'mesh3d');
  const before = projectSnapshot();
  assert.equal(
    before.filter((item) => item.asset?.id === 'asset:shared').length,
    3,
  );
  assert.equal(
    before.filter((item) => item.asset?.id === 'asset:independent').length,
    1,
  );
  const edit = await apply('model.edit', {
    path: 'models/shared.model.json',
    expectedSourceHash: hash(read('models/shared.model.json')),
    operations: [
      {
        kind: 'part.update',
        partId: 'part:body',
        patch: { geometry: { kind: 'box', size: [4, 3, 4] } },
      },
    ],
  });
  assert.equal(
    resources.query({
      path: 'models/shared.model.json',
      resourceId: 'asset:shared',
    }).status,
    'stale',
  );
  const target = scene().objects.find((object) => object.id === 'test:first')!;
  const stale = resources.query({
    path: 'models/shared.model.json',
    resourceId: 'asset:shared',
  });
  await assert.rejects(
    async () =>
      await apply('model.resource.bind', {
        path: 'models/shared.model.json',
        resourceId: 'asset:shared',
        scene: scenePath,
        objectId: target.id,
        componentId: target.components.find(
          (item) => item.type === 'render:mesh3d',
        )!.id,
        expectedSceneHash: hash(read(scenePath)),
        expectedSourceHash: stale.sourceHash,
        expectedManifestHash: stale.manifestHash,
        expectedArtifactHash: stale.artifactHash,
      }),
    /ready/,
  );
  assert.deepEqual(read(scenePath), originalScene);
  const publication = await publish('models/shared.model.json', 'asset:shared');
  const after = projectSnapshot();
  for (const old of before) {
    const next = after.find((item) => item.id === old.id)!;
    assert(next);
    assert.equal(next.asset?.id, old.asset?.id);
    if (old.asset?.id === 'asset:shared')
      assert.notEqual(next.asset?.sourceHash, old.asset.sourceHash);
    else assert.deepEqual(next, old);
  }
  assert.deepEqual(read(scenePath), originalScene);
  assert.deepEqual(read('prefabs/granary.prefab.json'), originalPrefab);
  assert.deepEqual(read('models/independent.model.json'), independentSource);
  assert.deepEqual(read(independentAsset.path), independentBytes);
  changes.rollback(publication);
  changes.rollback(edit);
  assert.deepEqual(projectSnapshot(), before);
  assert.deepEqual(assets(), beforeAssets);
  // A non-startup scene must be addressed explicitly, never silently edit the entry scene.
  const secondaryPath = 'scenes/secondary.scene.json';
  await apply('scene.create', {
    path: secondaryPath,
    name: 'Secondary',
    space: '3d',
  });
  await apply('scene.object.create', {
    scene: secondaryPath,
    id: 'test:secondary',
    name: 'Secondary object',
  });
  await apply('scene.component.add', {
    scene: secondaryPath,
    objectId: 'test:secondary',
    type: 'render:mesh3d',
    data: {},
  });
  const secondaryBefore = read(secondaryPath);
  const secondary = JSON.parse(secondaryBefore.toString()) as SceneDocument;
  const ready = resources.query({
    path: 'models/shared.model.json',
    resourceId: 'asset:shared',
  });
  const secondaryBind = await apply('model.resource.bind', {
    path: 'models/shared.model.json',
    resourceId: 'asset:shared',
    scene: secondaryPath,
    objectId: 'test:secondary',
    componentId: secondary.objects[0].components.find(
      (item) => item.type === 'render:mesh3d',
    )!.id,
    expectedSceneHash: hash(secondaryBefore),
    expectedSourceHash: ready.sourceHash,
    expectedManifestHash: ready.manifestHash,
    expectedArtifactHash: ready.artifactHash,
  });
  assert.equal(
    (
      JSON.parse(read(secondaryPath).toString()) as SceneDocument
    ).objects[0].components.find((item) => item.type === 'render:mesh3d')!.data
      .mesh,
    'asset:shared',
  );
  assert.deepEqual(read(scenePath), originalScene);
  changes.rollback(secondaryBind);
  assert.deepEqual(read(secondaryPath), secondaryBefore);
  let nativeEvidence: unknown = null;
  if (gpu) {
    const objects = scene().objects.filter((object) =>
      object.components.some((component) => component.type === 'render:mesh3d'),
    );
    assert.equal(objects.length, 4);
    for (const [index, object] of objects.entries())
      await apply('scene.component.update', {
        scene: scenePath,
        objectId: object.id,
        componentId: object.components.find(
          (component) => component.type === 'core:transform3d',
        )!.id,
        data: {
          position: { x: (index - 1.5) * 3, y: 0, z: 0 },
          rotation: { x: 0, y: 0, z: 0 },
          scale: { x: 1, y: 1, z: 1 },
        },
      });
    await apply('scene.object.create', {
      scene: scenePath,
      id: 'test:camera',
      name: 'Native comparison camera',
    });
    const camera = scene().objects.find(
      (object) => object.id === 'test:camera',
    )!;
    await apply('scene.component.update', {
      scene: scenePath,
      objectId: camera.id,
      componentId: camera.components.find(
        (component) => component.type === 'core:transform3d',
      )!.id,
      data: {
        position: { x: 0, y: 4, z: 22 },
        rotation: { x: -10, y: 0, z: 0 },
        scale: { x: 1, y: 1, z: 1 },
      },
    });
    await apply('scene.component.add', {
      scene: scenePath,
      objectId: camera.id,
      type: 'render:camera3d',
      data: { primary: true, fieldOfView: 58 },
    });
    const buildService = new StudioGameBuildService({
      projectRoot: project.root,
      runtimeExecutablePath: resolve('target/debug/ai-game-player.exe'),
      worldRuntimePath: resolve('target/debug/game-runtime.exe'),
      engineVersion: '0.4.0-preview.1',
    });
    const capture = async (name: string) => {
      const built = await buildService.build('development');
      assert(
        built.reachability.scripts.includes(behaviorPath),
        'Model publication must preserve the attached script in the exported game.',
      );
      const executable = join(built.outputDirectory, built.executable),
        packagePath = join(built.outputDirectory, 'game/player-package.json');
      const verified = spawnSync(
        executable,
        ['--package', packagePath, '--verify'],
        { encoding: 'utf8', windowsHide: true, timeout: 45000 },
      );
      assert.equal(verified.status, 0, verified.stderr || verified.stdout);
      assert.equal(JSON.parse(verified.stdout).validatedMeshCount, 2);
      const path = join(scratch, `${name}.png`);
      const run = spawnSync(
        executable,
        ['--package', packagePath, '--smoke', '3', '--smoke-capture', path],
        { encoding: 'utf8', windowsHide: true, timeout: 45000 },
      );
      assert.equal(run.status, 0, run.stderr || run.stdout);
      const report = JSON.parse(run.stdout);
      assert.equal(report.renderer, 'wgpu-surface');
      assert.equal(report.capturedGpuFrame, true);
      const frame = readRgbaCapture(path),
        runs: { color: string; start: number; end: number; pixels: number }[] =
          [];
      for (let x = 0; x < frame.width; x++) {
        let red = 0,
          blue = 0,
          green = 0;
        for (let y = 0; y < frame.height; y++) {
          const i = (y * frame.width + x) * 4,
            r = frame.pixels[i],
            g = frame.pixels[i + 1],
            b = frame.pixels[i + 2];
          if (r > 70 && g < 20 && b < 20) red++;
          if (b > 70 && r < 20 && g < 20) blue++;
          if (g > 70 && r < 20 && b < 20) green++;
        }
        const pixels = Math.max(red, blue, green),
          color =
            green > Math.max(red, blue) ? 'green' : red > blue ? 'red' : 'blue';
        if (pixels < 4) continue;
        const previous = runs.at(-1);
        if (previous && previous.color === color && previous.end === x - 1) {
          previous.end = x;
          previous.pixels += pixels;
        } else runs.push({ color, start: x, end: x, pixels });
      }
      assert.equal(runs.length, 4, JSON.stringify(runs));
      return { path, sha256: hash(readFileSync(path)), runs };
    };
    const beforeGpu = await capture('before');
    assert.deepEqual(
      beforeGpu.runs.map((run) => run.color),
      ['blue', 'blue', 'blue', 'blue'],
    );
    const beforeScene = read(scenePath),
      beforePrefab = read('prefabs/granary.prefab.json');
    const colorEdit = await apply('model.edit', {
      path: 'models/shared.model.json',
      expectedSourceHash: hash(read('models/shared.model.json')),
      operations: [
        {
          kind: 'material.set',
          material: {
            id: 'material:wall',
            name: 'Shared red',
            baseColor: [1, 0, 0, 1],
          },
        },
      ],
    });
    const colorPublish = await publish(
      'models/shared.model.json',
      'asset:shared',
    );
    const afterGpu = await capture('after');
    const expected = objects.map((object) =>
      object.components.find((component) => component.type === 'render:mesh3d')!
        .data.mesh === 'asset:shared'
        ? 'red'
        : 'blue',
    );
    assert.equal(expected.filter((color) => color === 'red').length, 3);
    assert.deepEqual(
      afterGpu.runs.map((run) => run.color),
      expected,
    );
    const privateIndex = expected.indexOf('blue');
    assert.deepEqual(afterGpu.runs[privateIndex], beforeGpu.runs[privateIndex]);
    assert.deepEqual(read(scenePath), beforeScene);
    assert.deepEqual(read('prefabs/granary.prefab.json'), beforePrefab);
    assert.deepEqual(read(independentAsset.path), independentBytes);
    const sharedArtifact = assets().find(
      (asset: { id: string }) => asset.id === 'asset:shared',
    ).path;
    const sharedBytes = read(sharedArtifact);
    const privateEdit = await apply('model.edit', {
      path: 'models/independent.model.json',
      expectedSourceHash: hash(read('models/independent.model.json')),
      operations: [
        {
          kind: 'material.set',
          material: {
            id: 'material:wall',
            name: 'Private green',
            baseColor: [0, 1, 0, 1],
          },
        },
      ],
    });
    const privatePublish = await publish(
      'models/independent.model.json',
      'asset:independent',
    );
    const privateGpu = await capture('private-after');
    assert.deepEqual(
      privateGpu.runs.map((run) => run.color),
      expected.map((color) => (color === 'blue' ? 'green' : color)),
    );
    for (let index = 0; index < objects.length; index++)
      if (index !== privateIndex)
        assert.deepEqual(privateGpu.runs[index], afterGpu.runs[index]);
    assert.deepEqual(read(sharedArtifact), sharedBytes);
    assert.deepEqual(read(scenePath), beforeScene);
    assert.deepEqual(read('prefabs/granary.prefab.json'), beforePrefab);
    changes.rollback(privatePublish);
    changes.rollback(privateEdit);
    changes.rollback(colorPublish);
    changes.rollback(colorEdit);
    const rolledBackGpu = await capture('rollback');
    assert.deepEqual(rolledBackGpu.runs, beforeGpu.runs);
    nativeEvidence = {
      beforeGpu,
      afterGpu,
      privateGpu,
      rolledBackGpu,
      expected,
      independentAcceptance: false,
      inputHashes: {
        scene: hash(beforeScene),
        prefab: hash(beforePrefab),
        independentArtifact: hash(independentBytes),
      },
    };
  }
  const mcpEnabled = process.argv.includes('--mcp');
  if (mcpEnabled) {
    const server = process.argv.includes('--bundled')
      ? resolve('dist/electron/engine-mcp/server.js')
      : resolve('studio/server/engine-mcp-server.ts');
    const call = (
      name: string,
      args: Record<string, unknown>,
      error = false,
    ) => {
      const run = spawnSync(
        process.execPath,
        [server, '--project', project.root],
        {
          encoding: 'utf8',
          windowsHide: true,
          timeout: 20000,
          maxBuffer: 4 * 1024 * 1024,
          env: {
            ...process.env,
            AIGAME_STUDIO_KERNEL_CLI: resolve('target/debug/kernelctl.exe'),
          },
          input:
            JSON.stringify({
              jsonrpc: '2.0',
              id: 1,
              method: 'tools/call',
              params: { name, arguments: args },
            }) + '\n',
        },
      );
      assert.equal(run.status, 0, run.stderr);
      const reply = JSON.parse(run.stdout.trim());
      assert.equal(reply.id, 1);
      assert.equal(reply.result.isError, error, JSON.stringify(reply));
      return reply.result.structuredContent;
    };
    const propose = (command: string, input: Record<string, unknown>) =>
      call('change.propose', {
        summary: `MCP ${command}`,
        operations: [{ command, input }],
      }).id as string;
    const commit = (id: string) => {
      changes.approve(id);
      call('change.apply', { id });
    };
    const sourcePath = 'models/shared.model.json',
      path = 'models/mcp-copy.model.json',
      resourceId = 'asset:mcp-copy';
    const original = read(sourcePath),
      originalScene = read(scenePath);
    const source = call('model.query', { path: sourcePath });
    const duplicate = {
      sourcePath,
      path,
      expectedSourceHash: source.sourceHash,
      modelId: 'model:mcp-copy',
      name: 'MCP independent copy',
    };
    call('model.preview', { command: 'model.duplicate', input: duplicate });
    assert.equal(existsSync(join(project.root, path)), false);
    const duplication = propose('model.duplicate', duplicate);
    call('change.apply', { id: duplication }, true);
    assert.equal(existsSync(join(project.root, path)), false);
    commit(duplication);
    assert.deepEqual(read(sourcePath), original);
    assert.deepEqual(call('model.query', { path }).recipe.origin, {
      kind: 'independent-copy',
      modelId: source.recipe.modelId,
      path: sourcePath,
      sourceHash: source.sourceHash,
    });
    let q = call('model.resource.query', { path, resourceId });
    const references = call('model.resource.references', { resourceId });
    assert.equal(references.complete, true);
    const publication = propose('model.resource.publish', {
      path,
      resourceId,
      expectedSourceHash: q.sourceHash,
      expectedManifestHash: q.manifestHash,
      expectedArtifactHash: q.artifactHash,
      expectedReferenceRevision: references.revision,
    });
    assert.equal(
      call('model.resource.query', { path, resourceId }).status,
      'unpublished',
    );
    commit(publication);
    q = call('model.resource.query', { path, resourceId });
    assert.equal(q.status, 'ready');
    const target = scene().objects.find(
      (object) => object.id === 'test:first',
    )!;
    const binding = propose('model.resource.bind', {
      path,
      resourceId,
      scene: scenePath,
      objectId: target.id,
      componentId: target.components.find(
        (component) => component.type === 'render:mesh3d',
      )!.id,
      expectedSceneHash: hash(originalScene),
      expectedSourceHash: q.sourceHash,
      expectedManifestHash: q.manifestHash,
      expectedArtifactHash: q.artifactHash,
    });
    assert.deepEqual(read(scenePath), originalScene);
    commit(binding);
    const expectedScene = JSON.parse(originalScene.toString()) as SceneDocument;
    expectedScene.objects
      .find((object) => object.id === target.id)!
      .components.find(
        (component) => component.type === 'render:mesh3d',
      )!.data.mesh = resourceId;
    assert.deepEqual(scene(), expectedScene);
    changes.rollback(binding);
    changes.rollback(publication);
    changes.rollback(duplication);
    assert.deepEqual(read(scenePath), originalScene);
    assert.deepEqual(read(sourcePath), original);
    assert.equal(existsSync(join(project.root, path)), false);
  }
  assertReleaseSourceUnchanged(
    sourceCapture,
    captureReleaseSource(resolve('.')),
  );
  console.log(
    JSON.stringify({
      gate: 'p37-shared-resource-projection',
      source: sourceCapture.source,
      sharedSceneInstances: 2,
      sharedPrefabInstances: 1,
      independentResource: true,
      persistedCopyOrigin: true,
      independentOfAncestorFile: true,
      semanticBinding: true,
      nonStartupSceneBinding: true,
      staleAndHashConflictsRejected: true,
      sceneAndPrefabBytesPreserved: true,
      exactRollback: true,
      actualPlayerRendering: gpu,
      nativeEvidence,
      realMcpCopyPublishBind: mcpEnabled,
      result: 'passed',
    }),
  );
} finally {
  registry.dispose();
}
