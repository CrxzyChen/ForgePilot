import { evidenceRun } from './test-support/run-storage.mjs';
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { ProjectManager } from '../studio/project/project-manager.ts';
import { StudioCommandRegistry } from '../studio/workspace/studio-command-registry.ts';
import { StudioChangeSetService } from '../studio/workspace/changesets/index.ts';
import { modelSourceHash } from '../studio/model/model-build.ts';
import { MaterialAuthoringService } from '../studio/model/material-authoring-service.ts';
import { callImportMcp } from './fixtures/check-import-mcp-preview.ts';
import { buildModelGeometry } from '../studio/model/model-geometry.ts';
import { loadProjectMaterialDependencies } from '../studio/model/project-material-dependencies.ts';
const evidence = evidenceRun('p43-material-authoring');
mkdirSync(join(evidence, 'projects'));
const manager = new ProjectManager({
  templateRoot: resolve('templates'),
  storageDirectory: join(evidence, 'settings'),
  engineVersion: '0.4.0-preview.1',
});
const { root } = manager.createProject({
  parentDirectory: join(evidence, 'projects'),
  directoryName: 'material',
  name: 'Material authoring',
  preset: 'empty-3d',
  initializeGit: false,
});
const kernelCliPath = resolve('target/debug/kernelctl.exe'),
  registry = new StudioCommandRegistry({ projectRoot: root, kernelCliPath }),
  changes = new StudioChangeSetService({
    projectRoot: root,
    kernelCliPath,
    registry,
  }),
  service = new MaterialAuthoringService(root);
try {
  const path = 'assets/materials/cloth.material.json',
    manifestPath = join(root, 'assets/asset-manifest.json'),
    originalManifest = readFileSync(manifestPath, 'utf8');
  const material = {
    schemaVersion: '1.0.0',
    materialId: 'material:cloth',
    name: 'Cloth',
    baseColor: [0.2, 0.4, 0.8, 1],
  };
  const input = {
    path,
    material,
    expectedSourceHash: null,
    expectedManifestHash: modelSourceHash(originalManifest),
  };
  for (const bundled of [
    false,
    ...(process.argv.includes('--bundled') ? [true] : []),
  ]) {
    const preview = callImportMcp<{
      files: { after: Array<{ path: string }> };
    }>(
      root,
      'model.preview',
      { command: 'material.create', input },
      { bundled },
    );
    assert.equal(preview.files.after.length, 2);
  }
  assert.equal(readFileSync(manifestPath, 'utf8'), originalManifest);
  const create = await changes.propose({
    summary: 'Create shared cloth',
    operations: [{ command: 'material.create', input }],
  });
  changes.approve(create.id);
  changes.apply(create.id);
  const created = service.query({ path });
  assert.equal(created.material.materialId, material.materialId);
  const queried = callImportMcp<{ sourceHash: string }>(
    root,
    'material.query',
    { path },
  );
  assert.equal(queried.sourceHash, created.sourceHash);
  assert.throws(() => service.mutate('material.create', input));
  const copyPath = 'assets/materials/cloth-independent.material.json';
  const copy = await changes.propose({
    summary: 'Create independent material identity',
    operations: [
      {
        command: 'material.create',
        input: {
          path: copyPath,
          material: { ...material, materialId: 'material:cloth-independent' },
          expectedSourceHash: null,
          expectedManifestHash: service.query({ path }).manifestHash,
        },
      },
    ],
  });
  changes.approve(copy.id);
  changes.apply(copy.id);
  const copySource = service.query({ path: copyPath }).source;
  const consumers: {
    path: string;
    original: string;
    bound: string;
    changeId: string;
    slotId: string;
  }[] = [];
  for (const name of ['first', 'second', 'independent']) {
    const modelPath = `models/${name}.model.json`;
    const slot = {
      id: `material:slot-${name}`,
      name: 'Legacy slot',
      baseColor: material.baseColor,
    };
    registry.execute('model.create', {
      path: modelPath,
      expectedSourceHash: null,
      recipe: {
        schemaVersion: '1.0.0',
        generatorVersion: 'forgepilot-static-1',
        modelId: `model:${name}`,
        name,
        units: 'meters',
        coordinateSystem: 'right-handed-y-up',
        parameters: [],
        materials: [slot],
        parts: [
          {
            id: 'part:box',
            name: 'Box',
            parentId: null,
            materialId: slot.id,
            geometry: { kind: 'box', size: [1, 1, 1] },
            transform: {
              translation: [0, 0, 0],
              rotation: [0, 0, 0, 1],
              scale: [1, 1, 1],
            },
          },
        ],
      },
    });
    const original = readFileSync(join(root, modelPath), 'utf8');
    const binding = {
      kind: 'material.set',
      material: {
        ...slot,
        sourceMaterialId:
          name === 'independent'
            ? 'material:cloth-independent'
            : material.materialId,
      },
    };
    const modelInput: {
      path: string;
      expectedSourceHash: string;
      operations: unknown[];
    } = {
      path: modelPath,
      expectedSourceHash: modelSourceHash(original),
      operations: [binding],
    };
    await assert.rejects(
      async () =>
        await changes.propose({
          summary: 'Reject implicit migration',
          operations: [{ command: 'model.edit', input: modelInput }],
        }),
    );
    assert.equal(readFileSync(join(root, modelPath), 'utf8'), original);
    modelInput.operations.unshift({
      kind: 'model.upgrade',
      schemaVersion: '1.1.0',
    });
    if (name === 'first')
      for (const bundled of [
        false,
        ...(process.argv.includes('--bundled') ? [true] : []),
      ]) {
        callImportMcp(
          root,
          'model.preview',
          { command: 'model.edit', input: modelInput },
          { bundled },
        );
        assert.equal(readFileSync(join(root, modelPath), 'utf8'), original);
      }
    const migration = await changes.propose({
      summary: 'Explicitly migrate and bind stable slot',
      operations: [{ command: 'model.edit', input: modelInput }],
    });
    changes.approve(migration.id);
    changes.apply(migration.id);
    const bound = readFileSync(join(root, modelPath), 'utf8');
    assert.equal(JSON.parse(bound).schemaVersion, '1.1.0');
    assert.equal(JSON.parse(bound).materials[0].id, slot.id);
    assert.equal(JSON.parse(bound).parts[0].materialId, slot.id);
    consumers.push({
      path: modelPath,
      original,
      bound,
      changeId: migration.id,
      slotId: slot.id,
    });
  }
  const pbr = process.argv.includes('--pbr')
    ? { metallic: 1, roughness: 0.2 }
    : undefined;
  const editInput = {
    path,
    material: {
      ...material,
      baseColor: [0.9, 0.2, 0.1, 1],
      ...(pbr ? { pbr } : {}),
    },
    expectedSourceHash: created.sourceHash,
    expectedManifestHash: service.query({ path }).manifestHash,
  };
  if (pbr)
    for (const bundled of [
      false,
      ...(process.argv.includes('--bundled') ? [true] : []),
    ]) {
      callImportMcp(
        root,
        'model.preview',
        { command: 'material.edit', input: editInput },
        { bundled },
      );
      assert.equal(service.query({ path }).source, created.source);
    }
  const edit = await changes.propose({
    summary: 'Recolor shared cloth',
    operations: [{ command: 'material.edit', input: editInput }],
  });
  changes.approve(edit.id);
  changes.apply(edit.id);
  assert.deepEqual(
    service.query({ path }).material.baseColor,
    [0.9, 0.2, 0.1, 1],
  );
  assert.throws(() => service.mutate('material.edit', editInput));
  if (pbr) assert.deepEqual(service.query({ path }).material.pbr, pbr);
  for (const consumer of consumers) {
    assert.equal(
      readFileSync(join(root, consumer.path), 'utf8'),
      consumer.bound,
    );
    const recipe = JSON.parse(consumer.bound);
    const dependencies = loadProjectMaterialDependencies(root, [recipe]);
    const geometry = buildModelGeometry(consumer.bound, {
      materialSources: dependencies.sources,
    });
    assert.equal(geometry.materials[0].id, consumer.slotId);
    assert.deepEqual(
      geometry.materials[0].baseColor,
      consumer.path.includes('independent')
        ? material.baseColor
        : [0.9, 0.2, 0.1, 1],
    );
  }
  assert.equal(service.query({ path: copyPath }).source, copySource);
  changes.rollback(edit.id);
  assert.equal(service.query({ path }).source, created.source);
  const beforeTextEdit = service.query({ path });
  const materialText = JSON.stringify({
    ...material,
    name: 'P43SharedFabricMarker',
    baseColor: [1, 0, 0, 1],
  });
  const textEdit = await changes.propose({
    summary: 'Update a shared material through ordinary source editing',
    operations: [
      {
        command: 'project.file.write',
        input: {
          path,
          content: materialText,
          baseHash: beforeTextEdit.sourceHash,
        },
      },
    ],
  });
  assert.deepEqual(
    changes
      .read(textEdit.id)
      .files.map((file) => file.path)
      .sort(),
    ['assets/asset-manifest.json', path],
  );
  changes.approve(textEdit.id);
  changes.apply(textEdit.id);
  assert.equal(service.query({ path }).source, materialText);
  registry.execute('model.build', { path: consumers[0]!.path });
  registry.execute('project.replace', {
    query: 'P43SharedFabricMarker',
    replacement: 'P43RenamedFabric',
  });
  assert.equal(service.query({ path }).material.name, 'P43RenamedFabric');
  registry.execute('model.build', { path: consumers[0]!.path });
  registry.execute('history.undo', {});
  assert.equal(service.query({ path }).source, materialText);
  changes.rollback(textEdit.id);
  assert.deepEqual(service.query({ path }), beforeTextEdit);
  assert.throws(
    () =>
      registry.applyApprovedFiles(
        'Historical material edit without its registration',
        [{ path, content: Buffer.from(materialText) }],
        { [path]: beforeTextEdit.sourceHash },
      ),
    /registration does not match/,
  );
  assert.throws(() =>
    service.mutate('material.edit', {
      ...editInput,
      material: { ...material, materialId: 'material:wrong' },
    }),
  );
  assert.throws(() =>
    service.mutate('material.create', {
      ...input,
      path: 'assets/materials/../escape.material.json',
    }),
  );
  for (const consumer of [...consumers].reverse()) {
    changes.rollback(consumer.changeId);
    assert.equal(
      readFileSync(join(root, consumer.path), 'utf8'),
      consumer.original,
    );
  }
  changes.rollback(copy.id);
  changes.rollback(create.id);
  assert.equal(readFileSync(manifestPath, 'utf8'), originalManifest);
  const result = {
    gate: 'P43 material authoring',
    result: 'passed',
    evidence,
    preview: true,
    createEditRollback: true,
    staleInputsRejected: true,
    sharedConsumers: 2,
    independentCopyUnaffected: true,
    explicitMigrationAndExactRollback: true,
    stableSlotsPreserved: true,
    copilotAuthored: false,
  };
  writeFileSync(join(evidence, 'result.json'), JSON.stringify(result, null, 2));
  console.log(JSON.stringify(result));
} finally {
  registry.dispose();
  manager.closeProject();
}
