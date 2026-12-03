import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';
import { build } from 'vite';
import electron from 'electron';
import { ProjectManager } from '../studio/project/project-manager.ts';
import { StudioCommandRegistry } from '../studio/workspace/studio-command-registry.ts';
import { StudioChangeSetService } from '../studio/workspace/changesets/index.ts';
import { ModelImportService } from '../studio/model/model-import-service.ts';
import {
  startImportedPreview,
  startSelectedImportInspection,
} from '../studio/model/model-import-preview-executor.ts';
import { prepareModelObservation } from '../studio/model/model-observation-prepare.ts';
import { captureModelObservation } from '../studio/model/model-observation-capture.ts';
import { readGlbContainer } from '../studio/model/model-glb-container.ts';
import { planGltfImport } from '../studio/model/model-gltf-import-plan.ts';
import { normalizeObjSource } from '../studio/model/model-obj-normalize.ts';
import { callImportMcp } from './fixtures/check-import-mcp-preview.ts';
import { readRgbaCapture } from './fixtures/read-rgba-capture.ts';

assert(
  process.argv[2],
  'Supply an existing local GLB; this check never generates assets.',
);
const source = resolve(process.argv[2]);
const original = readFileSync(source);
const hash = (value: string | Uint8Array) =>
  createHash('sha256').update(value).digest('hex');
const evidence = mkdtempSync(resolve('artifacts/gltf-standard-pbr-import-'));
mkdirSync(join(evidence, 'projects'));
const manager = new ProjectManager({
  templateRoot: resolve('templates'),
  storageDirectory: join(evidence, 'settings'),
  engineVersion: '0.4.0-preview.1',
});
const { root } = manager.createProject({
  parentDirectory: join(evidence, 'projects'),
  directoryName: 'game',
  name: 'Standard PBR import verification',
  preset: 'empty-3d',
  initializeGit: false,
});
mkdirSync(join(root, 'incoming'));
writeFileSync(join(root, 'incoming/model.glb'), original);
const player = resolve('target/debug/ai-game-player.exe');
const kernel = resolve('target/debug/kernelctl.exe');
const registry = new StudioCommandRegistry({
  projectRoot: root,
  kernelCliPath: kernel,
  playerExecutablePath: player,
});
const changes = new StudioChangeSetService({
  projectRoot: root,
  kernelCliPath: kernel,
  registry,
});
const service = new ModelImportService(root, player);
const workerOptions = {
  workerUrl: pathToFileURL(
    resolve(
      process.argv[3] ??
        'artifacts/gltf-standard-pbr-build/electron/import-preview-worker/worker.js',
    ),
  ),
};
const commit = async (command: string, input: Record<string, unknown>) => {
  const c = await changes.propose({
    summary: 'Verify standard PBR import in isolated project',
    operations: [{ command, input }],
  });
  changes.approve(c.id);
  changes.apply(c.id);
  return c;
};
try {
  const args = {
    importId: 'import:standard-pbr',
    modelId: 'model:standard-pbr',
    resourceId: 'mesh:standard-pbr',
    sourcePath: 'incoming/model.glb',
    files: ['incoming/model.glb'],
    license: 'local-verification-only',
  };
  const inspected = service.inspectionData(args);
  assert.equal(inspected.status, 'preview');
  assert(inspected.document);
  assert.deepEqual(inspected.report.blockingLimitations, []);
  const channels = [
    'baseColorTexture',
    'normalTexture',
    'metallicRoughnessTexture',
  ] as const;
  for (const channel of channels)
    assert(inspected.document.materials[0][channel], channel);
  assert.equal(inspected.imageSources.length, 3);
  const mcp = callImportMcp<{ status: string }>(
    root,
    'model.import.inspect',
    args,
    { maxOutputBytes: 64 * 1024 * 1024 },
  );
  assert.equal(mcp.status, 'preview');
  const selected = await startSelectedImportInspection(
    {
      kind: 'selected-inspect',
      selectedFile: source,
      inspectorExecutable: player,
      requestId: 'standard-pbr-select',
      importId: args.importId,
      modelId: args.modelId,
      resourceId: args.resourceId,
    },
    workerOptions,
  ).result;
  assert.equal(selected.status, 'preview');
  // Separate source selections have path-bound IDs; compare material fidelity.
  assert.deepEqual(
    selected.materials[0].pbr,
    inspected.document.materials[0].pbr,
  );
  for (const channel of channels)
    assert.deepEqual(
      selected.materials[0][channel],
      inspected.document.materials[0][channel],
    );
  await commit('model.import.create', {
    ...args,
    expectedSnapshotHash: inspected.report.snapshotHash,
  });
  const current = service.query({ importId: args.importId });
  const descriptorBefore = readFileSync(join(root, current.descriptorPath));
  assert.equal(
    JSON.parse(descriptorBefore.toString()).importerVersion,
    'forgepilot-gltf/2',
  );
  const reopened = new ModelImportService(root, player).query({
    importId: args.importId,
  });
  assert.deepEqual(reopened.document, current.document);
  assert.throws(() =>
    service.edit({
      importId: args.importId,
      expectedDescriptorHash: '0'.repeat(64),
      operations: [],
    }),
  );
  const edit = await commit('model.import.edit', {
    importId: args.importId,
    expectedDescriptorHash: current.descriptorHash,
    operations: [
      {
        kind: 'material.pbr',
        id: current.document.materials[0].id,
        value: { metallic: 0.7, roughness: 0.4 },
      },
    ],
  });
  const edited = service.query({ importId: args.importId });
  const reArgs = { ...args, expectedDescriptorHash: edited.descriptorHash };
  const re = service.reimport(reArgs, true);
  const reimport = await commit('model.import.reimport', {
    ...reArgs,
    expectedSnapshotHash: re.data.report.snapshotHash,
  });
  const retained = service.query({ importId: args.importId });
  assert.deepEqual(retained.document.materials[0].pbr, {
    metallic: 0.7,
    roughness: 0.4,
  });
  for (const channel of channels)
    assert.deepEqual(
      retained.document.materials[0][channel],
      current.document.materials[0][channel],
    );
  changes.rollback(reimport.id);
  changes.rollback(edit.id);
  assert.deepEqual(
    readFileSync(join(root, current.descriptorPath)),
    descriptorBefore,
  );
  const preview = await startImportedPreview(
    {
      projectRoot: root,
      importId: args.importId,
      expectedDescriptorHash: current.descriptorHash,
      inspectorExecutable: player,
    },
    workerOptions,
  ).result;
  assert.deepEqual(preview.materials, current.document.materials);
  assert.equal(preview.images.length, 3);
  assert(preview.draw.geometry.meshes[0].tangents?.length);
  const prepared = prepareModelObservation({
    kind: 'observation-prepare',
    projectRoot: root,
    inspectorExecutable: player,
    requestId: 'standard-pbr-observe',
    path: current.descriptorPath,
    expectedSourceHash: current.descriptorHash,
    views: ['front', 'perspective'],
  });
  writeFileSync(join(evidence, 'imported.glb'), prepared.glb);
  const roundtrip = planGltfImport({
    importId: args.importId,
    sourcePath: 'model.glb',
    files: new Map([['model.glb', prepared.glb]]),
    inspectorExecutable: player,
  });
  assert(roundtrip.document);
  for (const channel of channels)
    assert.deepEqual(
      roundtrip.document.materials[0][channel],
      current.document.materials[0][channel],
    );
  assert.deepEqual(
    roundtrip.document.materials[0].pbr,
    current.document.materials[0].pbr,
  );
  const native = await captureModelObservation({
    executable: player,
    glb: prepared.glb,
    views: prepared.views,
    verifyCurrent: () =>
      assert.equal(hash(readFileSync(source)), hash(original)),
  });
  for (const [index, image] of native.images.entries())
    writeFileSync(
      join(evidence, `native-${index}.png`),
      Buffer.from(image.data, 'base64'),
    );
  await build({
    configFile: false,
    publicDir: false,
    logLevel: 'error',
    build: {
      outDir: evidence,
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
  const images = Object.fromEntries(
    preview.draw.textures.map((t) => [
      t.resourceId,
      Buffer.from(
        preview.images.find((image) => image.sha256 === t.imageHash)!.bytes,
      ).toString('base64'),
    ]),
  );
  writeFileSync(
    join(evidence, 'cases.json'),
    JSON.stringify([
      {
        name: 'imported',
        geometry: preview.draw.geometry,
        distance: 1.7,
        yaw: 0.6,
        pitch: 0.3,
        images,
      },
    ]),
  );
  const rendered = spawnSync(
    electron as unknown as string,
    [resolve('scripts/fixtures/model-lighting-electron.mjs'), evidence],
    { windowsHide: true, encoding: 'utf8', timeout: 45000 },
  );
  assert.equal(
    rendered.status,
    0,
    rendered.stderr || rendered.stdout || String(rendered.error),
  );
  for (const name of ['native-0.png', 'native-1.png', 'imported-editor.png']) {
    const { pixels } = readRgbaCapture(join(evidence, name));
    const colors = new Set<number>();
    for (let i = 0; i < pixels.length; i += 4)
      colors.add((pixels[i] << 16) | (pixels[i + 1] << 8) | pixels[i + 2]);
    assert(colors.size > 100, `${name} must contain rendered model detail`);
  }
  // Construct an immutable historical /1 descriptor using its original planner.
  const encode = (text: string) => Buffer.from(text);
  const obj = normalizeObjSource(
    'old.obj',
    new Map([
      [
        'old.obj',
        encode('v 0 0 0\nv 1 0 0\nv 0 1 0\nvn 0 0 1\nf 1//1 2//1 3//1'),
      ],
    ]),
    { metersPerUnit: 1, upAxis: 'Y', missingNormals: 'reject' },
  );
  (obj.document.buffers as { uri?: string }[])[0].uri = 'old.bin';
  writeFileSync(join(root, 'incoming/old.gltf'), JSON.stringify(obj.document));
  writeFileSync(join(root, 'incoming/old.bin'), obj.buffers[0]);
  const oldArgs = {
    ...args,
    importId: 'import:legacy',
    modelId: 'model:legacy',
    resourceId: 'mesh:legacy',
    sourcePath: 'incoming/old.gltf',
    files: ['incoming/old.gltf', 'incoming/old.bin'],
  };
  const oldInspection = service.inspect(oldArgs);
  await commit('model.import.create', {
    ...oldArgs,
    expectedSnapshotHash: oldInspection.report.snapshotHash,
  });
  const oldQuery = service.query({ importId: oldArgs.importId });
  const oldDescriptor = JSON.parse(
    readFileSync(join(root, oldQuery.descriptorPath), 'utf8'),
  );
  const oldPlan = planGltfImport({
    importId: oldArgs.importId,
    sourcePath: oldArgs.sourcePath,
    files: new Map(
      oldArgs.files.map((path) => [path, readFileSync(join(root, path))]),
    ),
    inspectorExecutable: player,
    standardPbr: false,
  });
  assert(oldPlan.document);
  const oldMapping = JSON.stringify(oldPlan.identity.mapping);
  oldDescriptor.importerVersion = 'forgepilot-gltf/1';
  oldDescriptor.mappingHash = hash(oldMapping);
  oldDescriptor.compatibilityReport = oldPlan.report;
  writeFileSync(join(root, oldDescriptor.mappingPath), oldMapping);
  writeFileSync(
    join(root, oldQuery.descriptorPath),
    JSON.stringify(oldDescriptor),
  );
  const oldReopened = new ModelImportService(root, player).query({
    importId: oldArgs.importId,
  });
  assert.equal(oldReopened.document.materials[0].pbr, undefined);
  assert.deepEqual(oldReopened.document, oldPlan.document);
  const migrationArgs = {
    ...oldArgs,
    expectedDescriptorHash: oldReopened.descriptorHash,
  };
  const migrationPreview = service.reimport(migrationArgs, true);
  const migrated = await commit('model.import.reimport', {
    ...migrationArgs,
    expectedSnapshotHash: migrationPreview.data.report.snapshotHash,
  });
  assert(
    service.query({ importId: oldArgs.importId }).document.materials[0].pbr,
  );
  changes.rollback(migrated.id);
  assert.equal(
    service.query({ importId: oldArgs.importId }).document.materials[0].pbr,
    undefined,
  );
  assert.deepEqual(readFileSync(source), original);
  assert.deepEqual(readFileSync(join(root, 'incoming/model.glb')), original);
  const result = {
    result: 'passed',
    sourceHash: hash(original),
    evidence,
    projectRoot: root,
    strictAdmission: true,
    bundledSelectionAndPreview: true,
    mcpAdmission: true,
    images: preview.images.map(({ sha256, width, height }) => ({
      sha256,
      width,
      height,
    })),
    triangles: preview.draw.geometry.triangleCount,
    material: current.document.materials[0],
    reopen: true,
    editReimportRollback: true,
    legacyReopenMigrationRollback: true,
    exportRoundtrip: true,
    nativeViews: native.images.length,
    studioPreview: true,
    originalUnchanged: true,
    sourceMaterials: readGlbContainer(original).document.materials,
  };
  writeFileSync(join(evidence, 'result.json'), JSON.stringify(result, null, 2));
  console.log(
    JSON.stringify({
      result: result.result,
      evidence,
      sourceHash: result.sourceHash,
    }),
  );
} finally {
  registry.dispose();
}
