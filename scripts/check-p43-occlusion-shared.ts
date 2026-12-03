import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { StudioCommandRegistry } from '../studio/workspace/studio-command-registry.ts';
import { StudioChangeSetService } from '../studio/workspace/changesets/index.ts';
import { ModelResourceService } from '../studio/model/model-resource-service.ts';
import { modelSourceHash } from '../studio/model/model-build.ts';
import { callImportMcp } from './fixtures/check-import-mcp-preview.ts';
const evidence = mkdtempSync(resolve('artifacts/p43-occlusion-shared-')),
  root = join(evidence, 'project');
cpSync(resolve('artifacts/p43-normal-authoring-XJ8fqT/projects/normal'), root, {
  recursive: true,
  filter: (p) => !['.git', '.aigame', 'out'].includes(p.split(/[\\/]/).at(-1)!),
});
const player = resolve('target/debug/ai-game-player.exe'),
  kernelCliPath = resolve('target/debug/kernelctl.exe'),
  registry = new StudioCommandRegistry({
    projectRoot: root,
    kernelCliPath,
    playerExecutablePath: player,
  }),
  changes = new StudioChangeSetService({
    projectRoot: root,
    kernelCliPath,
    registry,
  }),
  resources = new ModelResourceService(root, player);
const commit = async (command: string, input: Record<string, unknown>) => {
  const c = await changes.propose({
    summary: 'Shared AO acceptance',
    operations: [{ command, input }],
  });
  changes.approve(c.id);
  changes.apply(c.id);
  return c;
};
try {
  const path = 'assets/materials/ao.material.json',
    material = {
      schemaVersion: '1.0.0',
      materialId: 'material:shared-ao',
      name: 'Shared AO',
      baseColor: [0.6, 0.4, 0.3, 1],
      occlusionTexture: { resourceId: 'image:normal', strength: 1 },
    };
  await commit('material.create', {
    path,
    material,
    expectedSourceHash: null,
    expectedManifestHash: modelSourceHash(
      readFileSync(join(root, 'assets/asset-manifest.json'), 'utf8'),
    ),
  });
  const models = ['one', 'two'].map((name) => ({
    path: `models/ao-${name}.model.json`,
    resourceId: `mesh:ao-${name}`,
  }));
  for (const model of models) {
    const recipe = {
      schemaVersion: '1.1.0',
      generatorVersion: 'forgepilot-static-2',
      modelId: model.resourceId.replace('mesh:', 'model:'),
      name: 'AO shared consumer',
      units: 'meters',
      coordinateSystem: 'right-handed-y-up',
      parameters: [],
      materials: [
        {
          id: 'material:slot',
          name: 'Slot',
          baseColor: [1, 1, 1, 1],
          sourceMaterialId: material.materialId,
        },
      ],
      parts: [
        {
          id: 'part:surface',
          name: 'Surface',
          parentId: null,
          materialId: 'material:slot',
          geometry: { kind: 'box', size: [1.5, 1.5, 0.2] },
          transform: {
            translation: [0, 0, 0],
            rotation: [0, 0, 0, 1],
            scale: [1, 1, 1],
          },
        },
      ],
    };
    await commit('model.create', {
      path: model.path,
      expectedSourceHash: null,
      recipe,
    });
    const q = resources.query(model);
    assert(q.canPublish);
    await commit('model.resource.publish', {
      ...model,
      expectedSourceHash: q.sourceHash,
      expectedManifestHash: q.manifestHash,
      expectedArtifactHash: q.artifactHash,
    });
    assert.equal(resources.query(model).status, 'ready');
  }
  const before = readFileSync(join(root, path)),
    query = registry.execute('material.query', { path }).data as {
      sourceHash: string;
      manifestHash: string;
    };
  const editInput = {
    path,
    material: {
      ...material,
      occlusionTexture: { ...material.occlusionTexture, strength: 0 },
    },
    expectedSourceHash: query.sourceHash,
    expectedManifestHash: query.manifestHash,
  };
  callImportMcp(
    root,
    'model.preview',
    { command: 'material.edit', input: editInput },
    { bundled: true },
  );
  assert.deepEqual(readFileSync(join(root, path)), before);
  const edit = await changes.propose({
    summary: 'Shared AO zero',
    operations: [{ command: 'material.edit', input: editInput }],
  });
  assert.deepEqual(readFileSync(join(root, path)), before);
  assert.throws(() => changes.apply(edit.id));
  changes.approve(edit.id);
  changes.apply(edit.id);
  for (const model of models)
    assert.equal(
      resources.query(model).status,
      'stale',
      'Each shared consumer must become stale',
    );
  changes.rollback(edit.id);
  assert.deepEqual(readFileSync(join(root, path)), before);
  for (const model of models)
    assert.equal(resources.query(model).status, 'ready');
  const manifest = JSON.parse(
      readFileSync(join(root, 'assets/asset-manifest.json'), 'utf8'),
    ),
    image = manifest.assets.find(
      (a: { id: string }) => a.id === 'image:normal',
    );
  const imagePath = join(root, image.path),
    bytes = readFileSync(imagePath);
  writeFileSync(imagePath, Buffer.from('changed image bytes'));
  try {
    for (const model of models)
      assert.notEqual(
        resources.query(model).status,
        'ready',
        'Changed AO bytes silently remained ready',
      );
  } finally {
    writeFileSync(imagePath, bytes);
  }
  for (const model of models)
    assert.equal(resources.query(model).status, 'ready');
  writeFileSync(
    join(evidence, 'result.json'),
    JSON.stringify(
      {
        result: 'passed',
        sharedConsumers: 2,
        publication: true,
        bundledMcpPreview: true,
        approvalAndExactRollback: true,
        materialEditInvalidates: true,
        imageBytesGuard: true,
      },
      null,
      2,
    ),
  );
  console.log(JSON.stringify({ result: 'passed', evidence }));
} finally {
  registry.dispose();
}
