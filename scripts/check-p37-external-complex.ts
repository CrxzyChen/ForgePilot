import assert from 'node:assert/strict';
import { lanternFixtures } from './fixtures/p37-external-lantern.ts';
import { modelPng } from './fixtures/model-png.ts';
import { createHash } from 'node:crypto';
import {
  readFileSync,
  mkdtempSync,
  mkdirSync,
  cpSync,
  renameSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve, join, basename } from 'node:path';
import { collectSelectedModelSource } from '../studio/model/model-source-selection.ts';
import { planGltfImport } from '../studio/model/model-gltf-import-plan.ts';
import { exportImportedModelGlb } from '../studio/model/model-glb.ts';
import { readGlbContainer } from '../studio/model/model-glb-container.ts';
import { ProjectManager } from '../studio/project/project-manager.ts';
import { StudioCommandRegistry } from '../studio/workspace/studio-command-registry.ts';
import { StudioChangeSetService } from '../studio/workspace/changesets/index.ts';
import { ModelImportService } from '../studio/model/model-import-service.ts';
import { ModelResourceService } from '../studio/model/model-resource-service.ts';
import { StudioGameBuildService } from '../studio/workspace/studio-game-build-service.ts';
import { spawnSync } from 'node:child_process';
import { readRgbaCapture } from './fixtures/read-rgba-capture.ts';
import { startStagedImportInspection, startImportedPreview } from '../studio/model/model-import-preview-executor.ts';

const format =
  process.argv.find((arg) => arg.startsWith('--format='))?.slice(9) ?? 'obj';
assert.ok(
  format === 'obj' || format === 'glb' || format === 'gltf',
  'Expected --format=obj|glb|gltf',
);
const fixture = lanternFixtures[format];
const root = resolve(fixture.directory);
const expected = fixture.hashes;
for (const [name, hash] of Object.entries(expected))
  assert.equal(
    createHash('sha256')
      .update(readFileSync(join(root, name)))
      .digest('hex'),
    hash,
  );
const source = collectSelectedModelSource(join(root, fixture.entry));
assert.equal(source.dependencies.length, fixture.dependencies);
const input = {
  importId: `import:external-${format}-lantern`,
  sourcePath: source.sourcePath,
  files: source.files,
  inspectorExecutable: resolve('target/debug/ai-game-player.exe'),
  objSettings:
    format === 'obj' ? { metersPerUnit: 1, upAxis: 'Y' as const } : undefined,
};
assert.equal(planGltfImport(input).document, null);
const converted = planGltfImport({
  ...input,
  materialPolicy: 'base-color-only',
});
assert.ok(converted.document);
assert.equal(converted.document.meshes.length, 3);
assert.equal(converted.report.triangleCount, 5394);
assert.equal(converted.imageSources.length, fixture.images);
assert.equal(converted.report.compatibility, 'converted_with_warnings');
assert.deepEqual(converted.report.blockingLimitations, []);
assert.deepEqual(
  planGltfImport({ ...input, materialPolicy: 'base-color-only' }),
  converted,
);
const scratch = mkdtempSync(join(tmpdir(), `forgepilot-external-${format}-`));
mkdirSync(join(scratch, 'projects'));
const project = new ProjectManager({
  templateRoot: resolve('templates'),
  storageDirectory: join(scratch, 'settings'),
  engineVersion: '0.4.0-preview.1',
}).createProject({
  parentDirectory: join(scratch, 'projects'),
  directoryName: 'game',
  name: `External ${format.toUpperCase()} lifecycle`,
  preset: 'empty-3d',
  initializeGit: false,
});
const external = join(scratch, 'external');
cpSync(root, external, { recursive: true });
const inspectorExecutable = resolve('target/debug/ai-game-player.exe');
const selected = await startStagedImportInspection({
  kind: 'staged-inspect',
  projectRoot: project.root,
  inspectorExecutable,
  selectedFile: join(external, fixture.entry),
  requestId: `external-${format}`,
  importId: input.importId,
  modelId: 'model:lantern',
  resourceId: 'asset:lantern',
  objSettings: input.objSettings,
  materialPolicy: 'base-color-only',
}).result;
assert.equal(selected.status, 'preview');
assert.ok(selected.sourceRef);
assert.equal(selected.preview?.draw.geometry.meshes.length, 3);
assert.equal(selected.preview?.images.length, 1);
// Remove the selected path without deleting any fixture: subsequent work must use snapshots.
renameSync(external, join(scratch, 'external-offline'));
const registry = new StudioCommandRegistry({
  projectRoot: project.root,
  kernelCliPath: resolve('target/debug/kernelctl.exe'),
});
const changes = new StudioChangeSetService({
  projectRoot: project.root,
  kernelCliPath: resolve('target/debug/kernelctl.exe'),
  registry,
});
const proposal = await changes.propose({
  summary: `Import externally produced Lantern ${format.toUpperCase()}`,
  operations: [
    {
      command: 'model.import.create',
      input: {
        importId: input.importId,
        modelId: 'model:lantern',
        resourceId: 'asset:lantern',
        sourceRef: selected.sourceRef,
        ...selected.report.settings,
        expectedSnapshotHash: selected.report.snapshotHash,
        expectedSettingsHash: selected.report.settingsHash,
        license: 'CC0-1.0',
      },
    },
  ],
});
changes.approve(proposal.id);
changes.apply(proposal.id);
let reopened = new ModelImportService(project.root, inspectorExecutable).query({
  importId: input.importId,
});
assert.equal(reopened.document.meshes.length, 3);
assert.equal(reopened.report.snapshotHash, converted.report.snapshotHash);
let preview = await startImportedPreview({
  projectRoot: project.root,
  importId: input.importId,
  expectedDescriptorHash: reopened.descriptorHash,
  inspectorExecutable,
}).result;
assert.deepEqual(preview.draw, selected.preview!.draw);
assert.deepEqual(preview.images, selected.preview!.images);
const beforeParametric = structuredClone(reopened);
let parametricChangeId: string | null = null;
if (process.argv.includes('--parametric')) {
  const geometry = {
    kind: 'box',
    size: [{ parameter: 'parameter:width' }, 1, 1],
  };
  const change = await changes.propose({
    summary: 'Attach and resize a local parametric part on an external model',
    operations: [
      {
        command: 'model.import.edit',
        input: {
          importId: input.importId,
          expectedDescriptorHash: reopened.descriptorHash,
          operations: [
            {
              kind: 'node.add-parametric',
              id: 'part:local-fixture',
              value: {
                name: 'Local block',
                parentId: null,
                materialId: reopened.document.materials[0].id,
                geometry,
                parameters: [{ id: 'parameter:width', value: 2 }],
              },
            },
            {
              kind: 'node.geometry',
              id: 'part:local-fixture',
              value: {
                geometry,
                parameters: [{ id: 'parameter:width', value: 4 }],
              },
            },
          ],
        },
      },
    ],
  });
  changes.approve(change.id);
  changes.apply(change.id);
  parametricChangeId = change.id;
  reopened = new ModelImportService(project.root, inspectorExecutable).query({
    importId: input.importId,
  });
  assert.equal(
    reopened.document.nodes.find((node) => node.id === 'part:local-fixture')!
      .localParametric!.parameters[0].value,
    4,
  );
  assert.deepEqual(
    reopened.document.meshes.filter(
      (mesh) => mesh.nodeId !== 'part:local-fixture',
    ),
    beforeParametric.document.meshes,
  );
  preview = await startImportedPreview({
    projectRoot: project.root,
    importId: input.importId,
    expectedDescriptorHash: reopened.descriptorHash,
    inspectorExecutable,
  }).result;
  assert.equal(preview.draw.geometry.triangleCount, 5406);
  assert.equal(preview.draw.geometry.meshes.length, 4);
}
const expectedTriangles = parametricChangeId ? 5406 : 5394;
const expectedMeshes = parametricChangeId ? 4 : 3;
const beforeTexture = structuredClone(reopened);
let textureChangeId: string | null = null;
let replacementHash: string | null = null;
if (process.argv.includes('--texture')) {
  const material = reopened.document.materials.find(
    (material) => material.baseColorTexture,
  );
  assert.ok(material);
  const pixels = modelPng(2, 255, 2, [0, 0, 255]);
  replacementHash = createHash('sha256').update(pixels).digest('hex');
  const manifestPath = join(project.root, 'assets/asset-manifest.json');
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  const imagePath = 'assets/replacement.png';
  const asset = {
    id: 'asset:replacement',
    path: imagePath,
    kind: 'image',
    status: 'ready',
    mime: 'image/png',
    bytes: pixels.length,
    sha256: replacementHash,
    license: 'test-generated',
  };
  manifest.assets.push(asset);
  writeFileSync(join(project.root, imagePath), pixels);
  writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n');
  const textureChange = await changes.propose({
    summary: 'Replace external model texture using a project snapshot',
    operations: [
      {
        command: 'model.import.edit',
        input: {
          importId: input.importId,
          expectedDescriptorHash: reopened.descriptorHash,
          operations: [
            {
              kind: 'material.texture',
              id: material.id,
              value: { resourceId: asset.id, sha256: replacementHash },
            },
          ],
        },
      },
    ],
  });
  changes.approve(textureChange.id);
  changes.apply(textureChange.id);
  textureChangeId = textureChange.id;
  // Advancing the original project image must not retarget the owned blue snapshot.
  const newerPixels = modelPng(2, 255, 2, [255, 0, 255]);
  asset.sha256 = createHash('sha256').update(newerPixels).digest('hex');
  asset.bytes = newerPixels.length;
  writeFileSync(join(project.root, imagePath), newerPixels);
  writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n');
  reopened = new ModelImportService(project.root, inspectorExecutable).query({
    importId: input.importId,
  });
  assert.equal(
    reopened.document.materials.find((entry) => entry.id === material.id)!
      .baseColorTexture!.imageHash,
    replacementHash,
  );
  assert.deepEqual(reopened.document.meshes, beforeTexture.document.meshes);
  preview = await startImportedPreview({
    projectRoot: project.root,
    importId: input.importId,
    expectedDescriptorHash: reopened.descriptorHash,
    inspectorExecutable,
  }).result;
  assert.ok(preview.images.some((image) => image.sha256 === replacementHash));
  assert.ok(!preview.images.some((image) => image.sha256 === asset.sha256));
}
const privateSource = new ModelImportService(
  project.root,
  inspectorExecutable,
).previewData({
  importId: input.importId,
  expectedDescriptorHash: reopened.descriptorHash,
});
const exportInput = {
  modelId: 'model:lantern',
  name: 'Lantern',
  sourceHash: reopened.descriptorHash,
  document: privateSource.document,
  images: new Map<
    string,
    { bytes: Buffer; mimeType: 'image/png' | 'image/jpeg' }
  >(
    privateSource.imageSources.map((image) => {
      assert.ok(
        image.mimeType === 'image/png' || image.mimeType === 'image/jpeg',
      );
      return [
        image.sha256,
        { bytes: Buffer.from(image.bytes), mimeType: image.mimeType },
      ];
    }),
  ),
  inspectorExecutable,
};
const exported = exportImportedModelGlb(exportInput);
const publicationService = new ModelImportService(
  project.root,
  inspectorExecutable,
);
const publication = publicationService.preparePublication({
  importId: input.importId,
  expectedDescriptorHash: reopened.descriptorHash,
});
assert.equal(publication.license, 'CC0-1.0');
assert.equal(
  publication.guards.length,
  fixture.dependencies + 3 + (textureChangeId ? 1 : 0),
);
assert.equal(
  new Set(publication.guards.map((guard) => guard.path)).size,
  fixture.dependencies + 3 + (textureChangeId ? 1 : 0),
);
for (const guard of publication.guards)
  assert.deepEqual(
    Buffer.from(guard.content, 'base64'),
    readFileSync(join(project.root, guard.path)),
  );
assert.equal(publication.output.sourceHash, reopened.descriptorHash);
assert.equal(publication.output.triangleCount, expectedTriangles);
assert.throws(
  () =>
    publicationService.preparePublication({
      importId: input.importId,
      expectedDescriptorHash: '0'.repeat(64),
    }),
  /changed/i,
);
assert.deepEqual(
  publicationService.preparePublication({
    importId: input.importId,
    expectedDescriptorHash: reopened.descriptorHash,
  }),
  publication,
);
assert.deepEqual(exportImportedModelGlb(exportInput), exported);
const exportedPlan = planGltfImport({
  importId: 'import:derived-output',
  sourcePath: 'lantern.glb',
  files: new Map([['lantern.glb', exported.bytes]]),
  inspectorExecutable,
});
assert.ok(exportedPlan.document);
assert.equal(exportedPlan.report.triangleCount, expectedTriangles);
assert.equal(exportedPlan.document.meshes.length, expectedMeshes);
assert.deepEqual(
  exportedPlan.imageSources.map((image) => image.sha256).sort(),
  preview.images.map((image) => image.sha256).sort(),
);
assert.deepEqual(exportedPlan.report.blockingLimitations, []);
assert.throws(
  () => exportImportedModelGlb({ ...exportInput, images: new Map() }),
  /texture/i,
);
const materialDocument = structuredClone(privateSource.document);
for (const material of materialDocument.materials) {
  material.doubleSided = true;
  if (material.baseColorTexture)
    material.baseColorTexture.sampler = {
      wrapS: 33071,
      wrapT: 33648,
      minFilter: 9728,
      magFilter: 9729,
    };
}
const materialOutput = readGlbContainer(
  exportImportedModelGlb({ ...exportInput, document: materialDocument }).bytes,
).document;
assert.deepEqual(materialOutput.samplers, [
  { wrapS: 33071, wrapT: 33648, minFilter: 9728, magFilter: 9729 },
]);
assert.ok(
  (materialOutput.materials as { doubleSided: boolean }[]).every(
    (material) => material.doubleSided,
  ),
);
const target = reopened.document.nodes.find((node) => node.parentId === null);
const projectManifest = JSON.parse(
  readFileSync(join(project.root, 'project.aigame.json'), 'utf8'),
);
const scenePath = projectManifest.entry.scene as string;
const commit = async (command: string, input: Record<string, unknown>) => {
  const proposed = await changes.propose({
    summary: command,
    operations: [{ command, input }],
  });
  changes.approve(proposed.id);
  changes.apply(proposed.id);
};
await commit('scene.object.create', {
  scene: scenePath,
  id: 'test:lantern',
  name: 'Lantern',
});
await commit('scene.component.add', {
  scene: scenePath,
  objectId: 'test:lantern',
  type: 'render:mesh3d',
  data: {},
});
const bounds = selected.preview!.draw.geometry.bounds!;
const center = bounds.min.map((value, axis) => (value + bounds.max[axis]) / 2);
const diameter = Math.max(
  ...bounds.max.map((value, axis) => value - bounds.min[axis]),
);
await commit('scene.object.create', {
  scene: scenePath,
  id: 'test:camera',
  name: 'External asset camera',
});
const camera = JSON.parse(
  readFileSync(join(project.root, scenePath), 'utf8'),
).objects.find((row: { id: string }) => row.id === 'test:camera');
await commit('scene.component.update', {
  scene: scenePath,
  objectId: camera.id,
  componentId: camera.components.find(
    (row: { type: string }) => row.type === 'core:transform3d',
  ).id,
  data: {
    position: { x: center[0], y: center[1], z: bounds.max[2] + diameter * 1.8 },
    rotation: { x: 0, y: 0, z: 0 },
    scale: { x: 1, y: 1, z: 1 },
  },
});
await commit('scene.component.add', {
  scene: scenePath,
  objectId: camera.id,
  type: 'render:camera3d',
  data: { primary: true, fieldOfView: 45 },
});
const gpuCaptures: string[] = [];
const resources = new ModelResourceService(project.root, inspectorExecutable);
const resourceInput = {
  path: reopened.descriptorPath,
  resourceId: 'asset:lantern',
};
const beforePublication = resources.query(resourceInput);
assert.equal(beforePublication.status, 'unpublished');
const publishArgs = {
  ...resourceInput,
  expectedSourceHash: beforePublication.sourceHash,
  expectedManifestHash: beforePublication.manifestHash,
  expectedArtifactHash: beforePublication.artifactHash,
};
const publishProposal = await changes.propose({
  summary: 'Publish imported Lantern resource',
  operations: [{ command: 'model.resource.publish', input: publishArgs }],
});
assert.equal(resources.query(resourceInput).status, 'unpublished');
changes.approve(publishProposal.id);
changes.apply(publishProposal.id);
const published = resources.query(resourceInput);
assert.equal(published.status, 'ready');
assert.equal(published.artifactHash, publication.output.sha256);
assert.equal(
  JSON.parse(
    readFileSync(join(project.root, published.metadata!.provenance), 'utf8'),
  ).license,
  'CC0-1.0',
);
assert.throws(() => resources.publish(publishArgs), /conflict/i);
const sceneBytes = readFileSync(join(project.root, scenePath));
const object = JSON.parse(sceneBytes.toString()).objects.find(
  (row: { id: string }) => row.id === 'test:lantern',
);
const mesh = object.components.find(
  (row: { type: string }) => row.type === 'render:mesh3d',
);
await commit('model.resource.bind', {
  ...resourceInput,
  scene: scenePath,
  objectId: object.id,
  componentId: mesh.id,
  expectedSceneHash: createHash('sha256').update(sceneBytes).digest('hex'),
  expectedSourceHash: published.sourceHash,
  expectedManifestHash: published.manifestHash,
  expectedArtifactHash: published.artifactHash,
});
assert.equal(
  JSON.parse(readFileSync(join(project.root, scenePath), 'utf8'))
    .objects.find((row: { id: string }) => row.id === object.id)
    .components.find((row: { id: string }) => row.id === mesh.id).data.mesh,
  resourceInput.resourceId,
);
const build = new StudioGameBuildService({
  projectRoot: project.root,
  runtimeExecutablePath: inspectorExecutable,
  worldRuntimePath: resolve('target/debug/game-runtime.exe'),
  engineVersion: '0.4.0-preview.1',
});
const packages: Array<{
  profile: 'development' | 'release';
  packagePath: string;
  bytes: Buffer;
}> = [];
for (const profile of ['development', 'release'] as const) {
  const report = await build.build(profile);
  const packagePath = join(report.outputDirectory, 'game/player-package.json');
  const verify = spawnSync(
    join(report.outputDirectory, report.executable),
    ['--package', packagePath, '--verify'],
    { encoding: 'utf8', windowsHide: true, timeout: 45000 },
  );
  assert.equal(verify.status, 0, verify.stderr || verify.stdout);
  assert.equal(JSON.parse(verify.stdout).validatedMeshCount, 1);
  assert.equal(
    createHash('sha256').update(readFileSync(report.zipPath)).digest('hex'),
    report.zipSha256,
  );
  const unpackRoot = join(scratch, `unpacked-${profile}`);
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
        FORGEPILOT_TEST_DESTINATION: unpackRoot,
      },
    },
  );
  assert.equal(unpack.status, 0, unpack.stderr || unpack.stdout);
  const portableRoot = join(unpackRoot, basename(report.outputDirectory));
  const portablePackage = join(portableRoot, 'game/player-package.json');
  assert.deepEqual(readFileSync(portablePackage), readFileSync(packagePath));
  const portable = spawnSync(
    join(portableRoot, report.executable),
    ['--package', portablePackage, '--verify'],
    { cwd: portableRoot, encoding: 'utf8', windowsHide: true, timeout: 45000 },
  );
  assert.equal(portable.status, 0, portable.stderr || portable.stdout);
  assert.equal(JSON.parse(portable.stdout).validatedMeshCount, 1);
  if (process.argv.includes('--gpu')) {
    const capturePath = join(scratch, `${profile}-external-lantern.png`);
    const smoke = spawnSync(
      join(portableRoot, report.executable),
      [
        '--package',
        portablePackage,
        '--smoke',
        '3',
        '--smoke-capture',
        capturePath,
      ],
      {
        cwd: portableRoot,
        encoding: 'utf8',
        windowsHide: true,
        timeout: 45000,
      },
    );
    assert.equal(smoke.status, 0, smoke.stderr || smoke.stdout);
    const runtime = JSON.parse(smoke.stdout);
    assert.equal(runtime.renderer, 'wgpu-surface');
    assert.equal(runtime.capturedGpuFrame, true);
    const frame = readRgbaCapture(capturePath);
    const colors = new Map<string, number>();
    for (let offset = 0; offset < frame.pixels.length; offset += 4) {
      const key = `${frame.pixels[offset]},${frame.pixels[offset + 1]},${frame.pixels[offset + 2]}`;
      colors.set(key, (colors.get(key) ?? 0) + 1);
    }
    assert.ok(
      colors.size > 100,
      'Expected visible textured geometry, not a flat frame.',
    );
    assert.ok(
      frame.width * frame.height - Math.max(...colors.values()) > 1000,
      'Expected a visible model silhouette.',
    );
    gpuCaptures.push(capturePath);
  }
  packages.push({ profile, packagePath, bytes: readFileSync(packagePath) });
}
assert.ok(target);
const edit = await changes.propose({
  summary: 'Rename imported root through the shared overlay command',
  operations: [
    {
      command: 'model.import.edit',
      input: {
        importId: input.importId,
        expectedDescriptorHash: reopened.descriptorHash,
        operations: [
          { kind: 'node.rename', id: target.id, value: 'Lantern edited root' },
        ],
      },
    },
  ],
});
changes.approve(edit.id);
changes.apply(edit.id);
const edited = new ModelImportService(project.root, inspectorExecutable).query({
  importId: input.importId,
});
assert.equal(
  edited.document.nodes.find((node) => node.id === target.id)?.name,
  'Lantern edited root',
);
assert.equal(edited.report.snapshotHash, reopened.report.snapshotHash);
assert.equal(resources.query(resourceInput).status, 'stale');
for (const previous of packages) {
  await assert.rejects(
    () => build.build(previous.profile),
    (error: unknown) =>
      typeof error === 'object' &&
      error !== null &&
      'code' in error &&
      error.code === 'BUILD_MODEL_RESOURCE_NOT_READY',
  );
  assert.deepEqual(readFileSync(previous.packagePath), previous.bytes);
}
assert.deepEqual(edited.document.meshes, reopened.document.meshes);
registry.execute('history.undo', {});
assert.deepEqual(resources.query(resourceInput), published);
assert.deepEqual(
  new ModelImportService(project.root, inspectorExecutable).query({
    importId: input.importId,
  }),
  reopened,
);
registry.execute('history.undo', {});
assert.deepEqual(readFileSync(join(project.root, scenePath)), sceneBytes);
registry.execute('history.undo', {});
assert.deepEqual(resources.query(resourceInput), beforePublication);
if (textureChangeId) {
  changes.rollback(textureChangeId);
  assert.deepEqual(
    new ModelImportService(project.root, inspectorExecutable).query({
      importId: input.importId,
    }),
    beforeTexture,
  );
}
if (parametricChangeId) {
  changes.rollback(parametricChangeId);
  assert.deepEqual(
    new ModelImportService(project.root, inspectorExecutable).query({
      importId: input.importId,
    }),
    beforeParametric,
  );
}
console.log(
  JSON.stringify({
    gate: `Pinned third-party derived ${format.toUpperCase()} compatibility`,
    result: 'passed',
    sourceHash: converted.report.sourceHash,
    snapshotHash: converted.report.snapshotHash,
    meshes: expectedMeshes,
    triangles: expectedTriangles,
    localParametricCreationResizeAndUndo: !!parametricChangeId,
    images: preview.images.length,
    replacementTextureSha256: replacementHash,
    textureSnapshotSurvivesSourceImageRevision: !!textureChangeId,
    upstream: 'Khronos Lantern CC0',
    producer: 'Trimesh 5.1.0',
    projectRoot: project.root,
    isolatedPreview: true,
    sourceOfflineImport: true,
    reopenedGeometryAndTextureParity: true,
    sharedOverlayEditAndExactUndo: true,
    deterministicSelfContainedGlb: true,
    exportSamplerAndDoubleSidedPreserved: true,
    completePublicationSourceGuards: true,
    sharedResourcePublicationAndStaleDetection: true,
    publicationExactUndo: true,
    sharedSceneBinding: true,
    bothProfilesNativePackageVerification: true,
    bothProfilesExtractedZipVerification: true,
    nativeGpuCaptures: gpuCaptures,
    staleBuildRejectedPreviousPackagePreserved: true,
    exclusions: [
      'derived fixture, not an original upstream export',
      'GPU visual acceptance',
    ],
  }),
);
