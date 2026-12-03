import assert from 'node:assert/strict';
import { minimalFixture } from './fixtures/p37-external-minimal.ts';
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  renameSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { resolve, join, basename } from 'node:path';
import { ModelResourceService } from '../studio/model/model-resource-service.ts';
import { StudioGameBuildService } from '../studio/workspace/studio-game-build-service.ts';
import { ProjectManager } from '../studio/project/project-manager.ts';
import { StudioCommandRegistry } from '../studio/workspace/studio-command-registry.ts';
import { StudioChangeSetService } from '../studio/workspace/changesets/index.ts';
import { ModelImportService } from '../studio/model/model-import-service.ts';
import { startStagedImportInspection, startImportedPreview } from '../studio/model/model-import-preview-executor.ts';

const fixtureRoot = resolve(minimalFixture.directory);
const expectedFiles = minimalFixture.hashes;
for (const [path, digest] of Object.entries(expectedFiles))
  assert.equal(
    createHash('sha256')
      .update(readFileSync(join(fixtureRoot, path)))
      .digest('hex'),
    digest,
    path,
  );
const scratch = mkdtempSync(join(tmpdir(), 'forgepilot-minimal-formats-'));
mkdirSync(join(scratch, 'projects'));
const manager = new ProjectManager({
  templateRoot: resolve('templates'),
  storageDirectory: join(scratch, 'settings'),
  engineVersion: '0.4.0-preview.1',
});
const inspectorExecutable = resolve('target/debug/ai-game-player.exe');
for (const [format, file] of [
  ['glb', 'minimal.glb'],
  ['gltf', 'gltf/model.gltf'],
  ['obj', 'minimal.obj'],
]) {
  const project = manager.createProject({
    parentDirectory: join(scratch, 'projects'),
    directoryName: format,
    name: `External ${format}`,
    preset: 'empty-3d',
    initializeGit: false,
  });
  const external = join(scratch, `${format}-input`);
  cpSync(
    resolve('artifacts/p37-fixture-generation/minimal-box-trimesh-5.1.0'),
    external,
    { recursive: true },
  );
  const importId = `import:${format}`;
  const selected = await startStagedImportInspection({
    kind: 'staged-inspect',
    projectRoot: project.root,
    inspectorExecutable,
    selectedFile: join(external, file),
    requestId: format,
    importId,
    modelId: `model:${format}`,
    resourceId: `asset:${format}`,
    missingNormals: 'generate-flat',
    materialPolicy: 'base-color-only',
    ...(format === 'obj'
      ? { objSettings: { metersPerUnit: 1, upAxis: 'Y' as const } }
      : {}),
  }).result;
  assert.equal(selected.status, 'preview');
  assert.ok(selected.sourceRef);
  assert.equal(selected.report.triangleCount, 12);
  assert.deepEqual(selected.preview!.draw.geometry.bounds, {
    min: [-0.5, -1, -1.5],
    max: [0.5, 1, 1.5],
  });
  renameSync(external, `${external}-offline`);
  const registry = new StudioCommandRegistry({
    projectRoot: project.root,
    kernelCliPath: resolve('target/debug/kernelctl.exe'),
  });
  const changes = new StudioChangeSetService({
    projectRoot: project.root,
    kernelCliPath: resolve('target/debug/kernelctl.exe'),
    registry,
  });
  const proposed = await changes.propose({
    summary: `Import third-party ${format} box`,
    operations: [
      {
        command: 'model.import.create',
        input: {
          importId,
          modelId: `model:${format}`,
          resourceId: `asset:${format}`,
          sourceRef: selected.sourceRef,
          ...selected.report.settings,
          expectedSnapshotHash: selected.report.snapshotHash,
          expectedSettingsHash: selected.report.settingsHash,
          license: 'CC0-1.0',
        },
      },
    ],
  });
  changes.approve(proposed.id);
  changes.apply(proposed.id);
  const reopened = new ModelImportService(
    project.root,
    inspectorExecutable,
  ).query({ importId });
  const preview = await startImportedPreview({
    projectRoot: project.root,
    inspectorExecutable,
    importId,
    expectedDescriptorHash: reopened.descriptorHash,
  }).result;
  assert.deepEqual(preview.draw, selected.preview!.draw);
  assert.deepEqual(preview.images, []);
  const commit = async (command: string, input: Record<string, unknown>) => {
    const proposal = await changes.propose({
      summary: command,
      operations: [{ command, input }],
    });
    changes.approve(proposal.id);
    changes.apply(proposal.id);
    return proposal.id;
  };
  if (process.argv.includes('--structure')) {
    const roots = reopened.document.nodes.filter(
      (node) => node.parentId === null,
    );
    assert.equal(roots.length, 1);
    const originalDescriptor = readFileSync(
      join(project.root, reopened.descriptorPath),
    );
    const ids = reopened.document.nodes.map((node, index) => ({
      sourceId: node.id,
      id: `part:copy-${index}`,
    }));
    const copiedRoot = ids.find((pair) => pair.sourceId === roots[0].id)!.id;
    const operations = [
      {
        kind: 'node.duplicate',
        id: roots[0].id,
        value: { name: 'Portable copy', ids },
      },
      {
        kind: 'node.transform',
        id: copiedRoot,
        translation: [3, 0, 0],
        rotation: [0, 0, 0, 1],
        scale: [1, 1, 1],
      },
      {
        kind: 'node.group',
        id: 'part:local-group',
        value: { name: 'Local group', children: [roots[0].id, copiedRoot] },
      },
      { kind: 'node.delete', id: roots[0].id },
    ];
    const input = {
      importId,
      expectedDescriptorHash: reopened.descriptorHash,
      operations,
    };
    const first = await commit('model.import.edit', input);
    changes.rollback(first);
    assert.deepEqual(
      readFileSync(join(project.root, reopened.descriptorPath)),
      originalDescriptor,
    );
    await commit('model.import.edit', input);
    const imports = new ModelImportService(project.root, inspectorExecutable);
    const edited = imports.query({ importId });
    assert.equal(edited.report.snapshotHash, reopened.report.snapshotHash);
    assert(!edited.document.nodes.some((node) => node.id === roots[0].id));
    const draw = await startImportedPreview({
      projectRoot: project.root,
      inspectorExecutable,
      importId,
      expectedDescriptorHash: edited.descriptorHash,
    }).result;
    assert.deepEqual(draw.draw.geometry.bounds, {
      min: [2.5, -1, -1.5],
      max: [3.5, 1, 1.5],
    });
    assert.equal(draw.draw.geometry.triangleCount, 12);
    // Mutate only the temporary external fixture copy, preserving its geometry.
    // This exercises a real source revision, not an empty ChangeSet.
    const revisionPath = join(`${external}-offline`, file);
    const priorSource = readFileSync(revisionPath);
    let nextSource: Buffer;
    if (format === 'glb') {
      const jsonLength = priorSource.readUInt32LE(12);
      nextSource = Buffer.concat([
        priorSource.subarray(0, 20 + jsonLength),
        Buffer.alloc(4, 0x20),
        priorSource.subarray(20 + jsonLength),
      ]);
      nextSource.writeUInt32LE(nextSource.length, 8);
      nextSource.writeUInt32LE(jsonLength + 4, 12);
    } else nextSource = Buffer.concat([priorSource, Buffer.from('\n')]);
    writeFileSync(revisionPath, nextSource);
    const revision = await startStagedImportInspection({
      kind: 'staged-inspect',
      projectRoot: project.root,
      inspectorExecutable,
      selectedFile: revisionPath,
      requestId: `${format}-revision`,
      importId,
      modelId: `model:${format}`,
      resourceId: `asset:${format}`,
      ...selected.report.settings,
    }).result;
    assert.equal(revision.status, 'preview');
    assert.notEqual(revision.report.snapshotHash, selected.report.snapshotHash);
    const reimportInput = {
      importId,
      sourceRef: revision.sourceRef,
      expectedDescriptorHash: edited.descriptorHash,
      expectedSnapshotHash: revision.report.snapshotHash,
      expectedSettingsHash: revision.report.settingsHash,
    };
    const planned = imports.reimport(reimportInput, true);
    assert.equal(planned.data.status, 'ready-to-reimport');
    await commit('model.import.reimport', {
      ...reimportInput,
      expectedSettingsHash: planned.data.report.settingsHash,
    });
    assert.deepEqual(imports.query({ importId }).document, edited.document);
    const settingsRevision = imports.query({ importId });
    const noOp = await changes.propose({
      summary: 'Unchanged import revision',
      operations: [
        {
          command: 'model.import.reimport',
          input: {
            ...reimportInput,
            expectedDescriptorHash: settingsRevision.descriptorHash,
          },
        },
      ],
    });
    assert.equal(noOp.files.length, 0);
    assert.throws(() => changes.apply(noOp.id), /审批/);
    changes.approve(noOp.id);
    const unchangedBytes = readFileSync(
      join(project.root, reopened.descriptorPath),
    );
    assert.equal(changes.apply(noOp.id).status, 'applied');
    assert.deepEqual(
      readFileSync(join(project.root, reopened.descriptorPath)),
      unchangedBytes,
    );
    assert.equal(changes.rollback(noOp.id).status, 'rolledBack');
    assert.deepEqual(
      readFileSync(join(project.root, reopened.descriptorPath)),
      unchangedBytes,
    );
    const settingsInput = {
      ...reimportInput,
      expectedDescriptorHash: settingsRevision.descriptorHash,
      materialPolicy: 'strict',
    };
    const settingsPreview = imports.reimport(settingsInput, true);
    if (settingsPreview.data.status === 'ready-to-reimport') {
      await commit('model.import.reimport', {
        ...settingsInput,
        expectedSettingsHash: settingsPreview.data.report.settingsHash,
      });
    } else {
      assert.equal(settingsPreview.data.report.compatibility, 'blocked');
      assert(settingsPreview.data.report.blockingLimitations.length > 0);
      assert.equal(
        imports.query({ importId }).descriptorHash,
        settingsRevision.descriptorHash,
      );
    }
    const settingsReopened = imports.query({ importId });
    assert.deepEqual(settingsReopened.document.nodes, edited.document.nodes);
    assert.equal(
      settingsReopened.report.snapshotHash,
      settingsRevision.report.snapshotHash,
    );
    if (settingsPreview.data.status === 'ready-to-reimport')
      assert.notEqual(
        settingsReopened.report.settingsHash,
        settingsRevision.report.settingsHash,
      );
    console.log(
      JSON.stringify({
        format,
        gate: 'import-structure',
        duplicate: true,
        group: true,
        delete: true,
        exactRollback: true,
        localIdsSurviveReimport: true,
        settingsOnlyReimport: settingsPreview.data.status,
        unchangedReimportApprovalAndUndo: true,
        bounds: draw.draw.geometry.bounds,
        result: 'passed',
      }),
    );
  }
  const resources = new ModelResourceService(project.root, inspectorExecutable);
  const resourceInput = {
    path: reopened.descriptorPath,
    resourceId: `asset:${format}`,
  };
  const before = resources.query(resourceInput);
  const asynchronous = await registry.executeAsync(
    'model.resource.query',
    resourceInput,
  );
  assert.deepEqual(asynchronous.data, before);
  assert.equal(asynchronous.changed, false);
  assert.equal(before.status, 'unpublished');
  await commit('model.resource.publish', {
    ...resourceInput,
    expectedSourceHash: before.sourceHash,
    expectedManifestHash: before.manifestHash,
    expectedArtifactHash: before.artifactHash,
  });
  const published = resources.query(resourceInput);
  assert.equal(published.status, 'ready');
  const scene = JSON.parse(
    readFileSync(join(project.root, 'project.aigame.json'), 'utf8'),
  ).entry.scene;
  await commit('scene.object.create', {
    scene,
    id: 'test:box',
    name: 'External Box',
  });
  await commit('scene.component.add', {
    scene,
    objectId: 'test:box',
    type: 'render:mesh3d',
    data: {},
  });
  const sceneBytes = readFileSync(join(project.root, scene));
  const component = JSON.parse(sceneBytes.toString())
    .objects.find((row: { id: string }) => row.id === 'test:box')
    .components.find((row: { type: string }) => row.type === 'render:mesh3d');
  await commit('model.resource.bind', {
    ...resourceInput,
    scene,
    objectId: 'test:box',
    componentId: component.id,
    expectedSceneHash: createHash('sha256').update(sceneBytes).digest('hex'),
    expectedSourceHash: published.sourceHash,
    expectedManifestHash: published.manifestHash,
    expectedArtifactHash: published.artifactHash,
  });
  const build = new StudioGameBuildService({
    projectRoot: project.root,
    runtimeExecutablePath: inspectorExecutable,
    worldRuntimePath: resolve('target/debug/game-runtime.exe'),
    engineVersion: '0.4.0-preview.1',
  });
  for (const profile of ['development', 'release'] as const) {
    const report = await build.build(profile);
    assert.equal(
      createHash('sha256').update(readFileSync(report.zipPath)).digest('hex'),
      report.zipSha256,
    );
    const destination = join(scratch, `${format}-${profile}-unpacked`);
    const unpack = spawnSync(
      'powershell.exe',
      [
        '-NoProfile',
        '-NonInteractive',
        '-Command',
        'Expand-Archive -LiteralPath $env:FORGEPILOT_TEST_ZIP -DestinationPath $env:FORGEPILOT_TEST_DESTINATION',
      ],
      {
        encoding: 'utf8',
        windowsHide: true,
        timeout: 120000,
        env: {
          ...process.env,
          FORGEPILOT_TEST_ZIP: report.zipPath,
          FORGEPILOT_TEST_DESTINATION: destination,
        },
      },
    );
    assert.equal(unpack.status, 0, unpack.stderr || unpack.stdout);
    const portable = join(destination, basename(report.outputDirectory));
    const packagePath = join(portable, 'game/player-package.json');
    const verification = spawnSync(
      join(portable, report.executable),
      ['--package', packagePath, '--verify'],
      {
        cwd: portable,
        encoding: 'utf8',
        windowsHide: true,
        timeout: 45000,
      },
    );
    assert.equal(
      verification.status,
      0,
      verification.stderr || verification.stdout,
    );
    assert.equal(JSON.parse(verification.stdout).validatedMeshCount, 1);
    assert.deepEqual(
      readFileSync(packagePath),
      readFileSync(join(report.outputDirectory, 'game/player-package.json')),
    );
    console.log(
      JSON.stringify({
        format,
        profile,
        gate: 'minimal-extracted-package',
        zipSha256: report.zipSha256,
        result: 'passed',
      }),
    );
  }
  console.log(
    JSON.stringify({
      format,
      projectRoot: project.root,
      sourceOffline: true,
      reopenGeometryParity: true,
      boundsVerified: true,
      triangles: 12,
      result: 'passed',
    }),
  );
  manager.closeProject();
}
