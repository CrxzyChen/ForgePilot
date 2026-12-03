import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { ProjectManager } from '../studio/project/project-manager.ts';
import { StudioCommandRegistry } from '../studio/workspace/studio-command-registry.ts';
import { StudioChangeSetService } from '../studio/workspace/changesets/index.ts';
import { exportModelGlb } from '../studio/model/model-glb.ts';
import { readGlbContainer } from '../studio/model/model-glb-container.ts';
import { ModelImportService } from '../studio/model/model-import-service.ts';
import { ModelResourceService } from '../studio/model/model-resource-service.ts';
import { ModelInputStore } from '../studio/model/model-input-store.ts';
import { startImportedPreview, startImportedReimport, startImportedInspection, startSelectedImportInspection, startStagedImportInspection, importedPreviewProcessCount } from '../studio/model/model-import-preview-executor.ts';
import { pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';
import { modelPng } from './fixtures/model-png.ts';
import { planGltfImport } from '../studio/model/model-gltf-import-plan.ts';
import { checkImportDuplicate } from './fixtures/check-import-duplicate.ts';

const scratch = mkdtempSync(join(tmpdir(), 'forgepilot-import-'));
mkdirSync(join(scratch, 'projects'));
const manager = new ProjectManager({
  templateRoot: resolve('templates'),
  storageDirectory: join(scratch, 'settings'),
  engineVersion: '0.4.0-preview.1',
});
const project = manager.createProject({
  parentDirectory: join(scratch, 'projects'),
  directoryName: 'game',
  name: 'Import transaction test',
  preset: 'empty-3d',
  initializeGit: false,
});
const kernel = resolve('target/debug/kernelctl.exe');
const registry = new StudioCommandRegistry({
  projectRoot: project.root,
  kernelCliPath: kernel,
});
const changes = new StudioChangeSetService({
  projectRoot: project.root,
  kernelCliPath: kernel,
  registry,
});
const service = new ModelImportService(
  project.root,
  resolve('target/debug/ai-game-player.exe'),
);
const pixels = modelPng(3, 255);
const bytes = exportModelGlb(
  JSON.stringify({
    schemaVersion: '1.0.0',
    generatorVersion: 'forgepilot-static-1',
    modelId: 'model:fixture',
    name: 'Fixture',
    units: 'meters',
    coordinateSystem: 'right-handed-y-up',
    parameters: [],
    materials: [
      {
        id: 'material:red',
        name: 'Red',
        baseColor: [1, 0, 0, 1],
        baseColorTexture: { resourceId: 'texture:test' },
      },
    ],
    parts: [
      {
        id: 'part:box',
        name: 'Box',
        parentId: null,
        materialId: 'material:red',
        geometry: { kind: 'box', size: [1, 2, 3] },
        transform: {
          translation: [0, 0, 0],
          rotation: [0, 0, 0, 1],
          scale: [1, 1, 1],
        },
      },
    ],
  }),
  {
    images: new Map([
      ['texture:test', { bytes: pixels, mimeType: 'image/png' }],
    ]),
    inspectorExecutable: resolve('target/debug/ai-game-player.exe'),
  },
).bytes;
mkdirSync(join(project.root, 'incoming'));
const original = join(project.root, 'incoming/box.glb');
writeFileSync(original, bytes);
const args = {
  importId: 'import:box',
  modelId: 'model:box',
  resourceId: 'asset:box',
  sourcePath: 'incoming/box.glb',
  files: ['incoming/box.glb'],
  license: 'test-generated',
};
try {
  const inspected = service.inspect(args);
  assert.equal(inspected.status, 'preview');
  assert.deepEqual(
    registry.execute('model.import.inspect', args).data,
    inspected,
  );
  const inspectionOptions = process.argv.includes('--bundled')
    ? {
        workerUrl: pathToFileURL(
          resolve('dist/electron/import-preview-worker/worker.js'),
        ),
      }
    : {};
  const inspectionInput = {
    kind: 'inspect' as const,
    requestId: 'test-inspection',
    source: args,
    projectRoot: project.root,
    inspectorExecutable: resolve('target/debug/ai-game-player.exe'),
  };
  const filesBeforeInspection = readdirSync(project.root, { recursive: true });
  const inspectionPhases: string[] = [];
  let inspectionResponsive = false;
  setImmediate(() => {
    inspectionResponsive = true;
  });
  const isolatedInspection = await startImportedInspection(inspectionInput, {
    ...inspectionOptions,
    onProgress: (phase) => inspectionPhases.push(phase),
  }).result;
  assert(inspectionResponsive);
  assert.deepEqual(inspectionPhases, ['reading', 'building']);
  assert.deepEqual(isolatedInspection.report, inspected.report);
  assert.equal(isolatedInspection.status, 'preview');
  assert(isolatedInspection.preview);
  assert.equal(isolatedInspection.preview.draw.geometry.meshes.length, 1);
  assert.deepEqual(
    Buffer.from(isolatedInspection.preview.images[0].bytes),
    pixels,
  );
  assert(!('imageSources' in isolatedInspection));
  assert(!('document' in isolatedInspection));
  assert.deepEqual(
    await registry.inspectImportedModel('test-inspection', args),
    isolatedInspection,
  );
  assert.deepEqual(
    readdirSync(project.root, { recursive: true }),
    filesBeforeInspection,
  );
  assert.deepEqual(readFileSync(original), bytes);
  const externalSelection = join(scratch, 'external.glb');
  writeFileSync(externalSelection, bytes);
  const selectedInput = {
    kind: 'selected-inspect' as const,
    selectedFile: externalSelection,
    inspectorExecutable: inspectionInput.inspectorExecutable,
    requestId: 'selected-source',
    importId: args.importId,
    modelId: args.modelId,
    resourceId: args.resourceId,
  };
  const selectionPhases: string[] = [];
  const selectedInspection = await startSelectedImportInspection(
    selectedInput,
    {
      ...inspectionOptions,
      onProgress: (phase) => selectionPhases.push(phase),
    },
  ).result;
  assert.deepEqual(selectionPhases, ['reading', 'building']);
  assert.equal(selectedInspection.status, 'preview');
  assert.equal(
    selectedInspection.report.sourceHash,
    inspected.report.sourceHash,
  );
  assert(selectedInspection.preview);
  assert.deepEqual(
    selectedInspection.preview.images,
    isolatedInspection.preview.images,
  );
  assert.deepEqual(
    selectedInspection.preview.draw.textures,
    isolatedInspection.preview.draw.textures,
  );
  assert.deepEqual(
    selectedInspection.preview.draw.geometry.bounds,
    isolatedInspection.preview.draw.geometry.bounds,
  );
  assert.deepEqual(
    selectedInspection.preview.draw.geometry.meshes.map(
      ({ positions, normals, uvs, indices }) => ({
        positions,
        normals,
        uvs,
        indices,
      }),
    ),
    isolatedInspection.preview.draw.geometry.meshes.map(
      ({ positions, normals, uvs, indices }) => ({
        positions,
        normals,
        uvs,
        indices,
      }),
    ),
  );
  // Initial IDs include the logical snapshot revision, so renamed source paths are distinct imports.
  // Repeating the same selected snapshot must preserve all semantic IDs and payloads exactly.
  assert.deepEqual(
    await startSelectedImportInspection(selectedInput, inspectionOptions)
      .result,
    selectedInspection,
  );
  assert.equal(selectedInspection.sourceSnapshot.files.length, 1);
  assert.equal(selectedInspection.sourceSnapshot.sourcePath, 'external.glb');
  assert.deepEqual(
    Buffer.from(selectedInspection.sourceSnapshot.files[0].content),
    bytes,
  );
  assert.equal(
    selectedInspection.sourceSnapshot.files[0].sha256,
    inspected.report.sourceHash,
  );
  assert(!JSON.stringify(selectedInspection.report).includes(scratch));
  assert.deepEqual(
    readdirSync(project.root, { recursive: true }),
    filesBeforeInspection,
  );
  assert.deepEqual(readFileSync(externalSelection), bytes);
  const cancelledSelection = startSelectedImportInspection(
    selectedInput,
    inspectionOptions,
  );
  cancelledSelection.cancel();
  await assert.rejects(cancelledSelection.result, /cancelled/);
  const store = new ModelInputStore(project.root);
  const stagedSource = store.put(selectedInspection.sourceSnapshot);
  const stagedWorker = await startStagedImportInspection(
    {
      ...selectedInput,
      kind: 'staged-inspect',
      projectRoot: project.root,
    },
    inspectionOptions,
  ).result;
  assert.equal(stagedWorker.sourceRef, stagedSource.sourceRef);
  assert.deepEqual(stagedWorker.preview, selectedInspection.preview);
  assert.deepEqual(stagedWorker.report, selectedInspection.report);
  assert(!('sourceSnapshot' in stagedWorker));
  assert(!JSON.stringify(stagedWorker).includes(scratch));
  assert.deepEqual(
    await registry.inspectSelectedModel(
      selectedInput.requestId,
      externalSelection,
      {
        importId: args.importId,
        modelId: args.modelId,
        resourceId: args.resourceId,
      },
    ),
    stagedWorker,
  );
  const cancelledStage = new AbortController();
  cancelledStage.abort();
  await assert.rejects(
    startStagedImportInspection(
      {
        ...selectedInput,
        kind: 'staged-inspect',
        projectRoot: project.root,
      },
      { ...inspectionOptions, signal: cancelledStage.signal },
    ).result,
    /cancelled/i,
  );
  unlinkSync(externalSelection);
  const stagedArgs = {
    importId: args.importId,
    modelId: args.modelId,
    resourceId: args.resourceId,
    sourceRef: stagedSource.sourceRef,
    expectedSnapshotHash: stagedSource.snapshotHash,
    license: args.license,
  };
  assert.deepEqual(
    service.inspect(stagedArgs).report,
    selectedInspection.report,
  );
  assert.throws(
    () => service.inspect({ ...stagedArgs, sourcePath: args.sourcePath }),
    /either/,
  );
  const stagedDescriptorPath = service.create(stagedArgs).data.descriptorPath;
  const stagedProposal = await changes.propose({
    summary: 'Import immutable selected source',
    operations: [{ command: 'model.import.create', input: stagedArgs }],
  });
  assert(!existsSync(join(project.root, stagedDescriptorPath)));
  const stagedPayload = join(
    project.root,
    '.aigame/local/model-inputs',
    stagedSource.snapshotHash,
    'payload/external.glb',
  );
  writeFileSync(stagedPayload, Buffer.from('corrupted cache'));
  assert.throws(() => changes.approve(stagedProposal.id));
  assert(!existsSync(join(project.root, stagedDescriptorPath)));
  writeFileSync(stagedPayload, bytes);
  const stagedRetry = await changes.propose({
    summary: 'Retry selected source',
    operations: [{ command: 'model.import.create', input: stagedArgs }],
  });
  changes.approve(stagedRetry.id);
  // Approval captures exact file bytes. Later cache damage must not alter the approved result.
  writeFileSync(stagedPayload, Buffer.from('cache damaged after approval'));
  changes.apply(stagedRetry.id);
  const fromStage = service.query({ importId: args.importId });
  assert.equal(
    fromStage.report.snapshotHash,
    selectedInspection.report.snapshotHash,
  );
  assert.deepEqual(fromStage.document.nodes, selectedInspection.nodes);
  assert.deepEqual(fromStage.document.materials, selectedInspection.materials);
  assert.deepEqual(
    readFileSync(
      join(
        project.root,
        JSON.parse(
          readFileSync(join(project.root, stagedDescriptorPath), 'utf8'),
        ).sources[0].projectPath,
      ),
    ),
    bytes,
  );
  assert(!existsSync(join(project.root, 'external.glb')));
  changes.rollback(stagedRetry.id);
  assert(!existsSync(join(project.root, stagedDescriptorPath)));
  writeFileSync(stagedPayload, bytes);
  assert.deepEqual(
    store.get(stagedSource.sourceRef).files.get('external.glb'),
    bytes,
  );
  const cancelledInspection = startImportedInspection(
    inspectionInput,
    inspectionOptions,
  );
  cancelledInspection.cancel();
  await assert.rejects(cancelledInspection.result, /cancelled/);
  await assert.rejects(
    startImportedInspection(inspectionInput, {
      ...inspectionOptions,
      timeoutMs: 1,
    }).result,
    /time budget/,
  );
  await assert.rejects(
    startImportedInspection(
      {
        ...inspectionInput,
        source: {
          ...args,
          sourcePath: '../outside.glb',
          files: ['../outside.glb'],
        },
      },
      inspectionOptions,
    ).result,
    /path|dependency/i,
  );
  // A recognized but unsupported material produces a report, not a misleading preview.
  const unsupported = readGlbContainer(bytes);
  const unsupportedDoc = unsupported.document as {
    buffers: { byteLength: number; uri?: string }[];
    materials: { alphaMode?: string }[];
  };
  unsupportedDoc.buffers[0].uri = 'unsupported.bin';
  unsupportedDoc.materials[0].alphaMode = 'BLEND';
  writeFileSync(
    join(project.root, 'incoming/unsupported.gltf'),
    JSON.stringify(unsupportedDoc),
  );
  writeFileSync(
    join(project.root, 'incoming/unsupported.bin'),
    unsupported.binary!.slice(0, unsupportedDoc.buffers[0].byteLength),
  );
  const blockedInspection = await startImportedInspection(
    {
      ...inspectionInput,
      source: {
        ...args,
        sourcePath: 'incoming/unsupported.gltf',
        files: ['incoming/unsupported.gltf', 'incoming/unsupported.bin'],
      },
    },
    inspectionOptions,
  ).result;
  assert.equal(blockedInspection.status, 'blocked');
  assert.equal(blockedInspection.preview, null);
  assert(blockedInspection.report.limitations.length > 0);
  assert.equal(importedPreviewProcessCount(), 0);
  const createArgs = {
    ...args,
    expectedSnapshotHash: inspected.report.snapshotHash,
  };
  assert.throws(
    () =>
      service.create({ ...createArgs, expectedSnapshotHash: '0'.repeat(64) }),
    /changed/,
  );
  const plan = service.create(createArgs);
  const descriptorPath = plan.data.descriptorPath;
  assert(!existsSync(join(project.root, descriptorPath)));
  const proposal = await changes.propose({
    summary: 'Import static model source',
    operations: [{ command: 'model.import.create', input: createArgs }],
  });
  assert(
    !existsSync(join(project.root, descriptorPath)),
    'Proposal must not modify project source.',
  );
  assert.throws(() => changes.apply(proposal.id), /审批|approval|批准/i);
  changes.approve(proposal.id);
  writeFileSync(original, Buffer.concat([bytes, Buffer.from([0])]));
  assert.throws(
    () => changes.apply(proposal.id),
    /变化|冲突|changed|conflict/i,
  );
  assert(
    !existsSync(join(project.root, descriptorPath)),
    'Conflict cannot partially import.',
  );
  writeFileSync(original, bytes);
  const second = await changes.propose({
    summary: 'Import retry',
    operations: [{ command: 'model.import.create', input: createArgs }],
  });
  changes.approve(second.id);
  changes.apply(second.id);
  const ready = service.query({ importId: args.importId });
  assert.equal(ready.status, 'imported-unpublished');
  assert.equal(ready.document.meshes.length, 1);
  assert(!('imageSources' in ready));
  assert(!('imageSources' in inspected));
  const previewInput = {
    projectRoot: project.root,
    importId: args.importId,
    expectedDescriptorHash: ready.descriptorHash,
    inspectorExecutable: resolve('target/debug/ai-game-player.exe'),
  };
  const previewOptions = process.argv.includes('--bundled')
    ? {
        workerUrl: pathToFileURL(
          resolve('dist/electron/import-preview-worker/worker.js'),
        ),
      }
    : {};
  const phases: string[] = [];
  let eventLoopResponsive = false;
  setImmediate(() => {
    eventLoopResponsive = true;
  });
  const processPreview = await startImportedPreview(previewInput, {
    ...previewOptions,
    onProgress: (phase) => phases.push(phase),
  }).result;
  assert(eventLoopResponsive);
  assert.deepEqual(phases, ['reading', 'building']);
  assert.equal(processPreview.draw.geometry.meshes.length, 1);
  assert.equal(processPreview.images.length, 1);
  const image = processPreview.images[0];
  assert.equal(image.sha256, createHash('sha256').update(pixels).digest('hex'));
  assert.deepEqual(Buffer.from(image.bytes), pixels);
  assert.equal(image.mimeType, 'image/png');
  assert.equal(image.decodedBytes, image.width * image.height * 4);
  assert.equal(image.hasTransparency, false);
  assert.equal(processPreview.draw.textures[0].imageHash, image.sha256);
  assert(!('dependencyPath' in image));
  assert(!('adapterImageIndex' in image));
  assert.deepEqual(
    await registry.readImportedModelPreview(
      args.importId,
      ready.descriptorHash,
    ),
    processPreview,
  );
  assert.equal(importedPreviewProcessCount(), 0);
  await assert.rejects(
    startImportedPreview(
      { ...previewInput, expectedDescriptorHash: '0'.repeat(64) },
      previewOptions,
    ).result,
    /changed/,
  );
  const aborted = new AbortController();
  aborted.abort();
  await assert.rejects(
    startImportedPreview(previewInput, {
      ...previewOptions,
      signal: aborted.signal,
    }).result,
    /cancelled/,
  );
  const cancelled = startImportedPreview(previewInput, previewOptions);
  cancelled.cancel();
  await assert.rejects(cancelled.result, /cancelled/);
  await assert.rejects(
    startImportedPreview(previewInput, { ...previewOptions, timeoutMs: 1 })
      .result,
    /time budget/,
  );
  const firstWorker = startImportedPreview(previewInput, previewOptions),
    secondWorker = startImportedInspection(inspectionInput, inspectionOptions);
  await assert.rejects(
    startImportedPreview(previewInput, previewOptions).result,
    /Two preview/,
  );
  firstWorker.cancel();
  secondWorker.cancel();
  await Promise.allSettled([firstWorker.result, secondWorker.result]);
  assert.equal(importedPreviewProcessCount(), 0);
  assert.deepEqual(
    registry.execute('model.import.query', { importId: args.importId }).data,
    ready,
  );
  assert.throws(() => service.create(createArgs), /already exists|occupied/);
  registry.execute('history.undo', {});
  assert(!existsSync(join(project.root, descriptorPath)));
  assert.deepEqual(readFileSync(original), bytes);
  registry.execute('history.redo', {});
  assert.deepEqual(service.query({ importId: args.importId }), ready);
  const overlayPixels = modelPng(2, 255);
  assert.ok(
    existsSync(
      join(project.root, '.agents/skills/edit-imported-model/SKILL.md'),
    ),
    'New 3D projects must initialize the imported-model editing skill.',
  );
  const localPartArgs = {
    importId: args.importId,
    expectedDescriptorHash: ready.descriptorHash,
    operations: [
      {
        kind: 'node.add-parametric',
        id: 'part:local-block',
        value: {
          name: 'Local block',
          parentId: ready.document.nodes[0].id,
          materialId: ready.document.materials[0].id,
          geometry: {
            kind: 'box',
            size: [{ parameter: 'parameter:width' }, 1, 1],
          },
          parameters: [{ id: 'parameter:width', value: 2 }],
        },
      },
    ],
  };
  const localPartChange = await changes.propose({
    summary: 'Attach a local parametric block to an imported model',
    operations: [{ command: 'model.import.edit', input: localPartArgs }],
  });
  assert.deepEqual(
    service.query({ importId: args.importId }),
    ready,
    'Local part proposal must not write.',
  );
  changes.approve(localPartChange.id);
  changes.apply(localPartChange.id);
  const localPartModel = service.query({ importId: args.importId });
  assert.equal(
    localPartModel.document.meshes.length,
    ready.document.meshes.length + 1,
  );
  assert.equal(
    localPartModel.document.nodes.find(
      (node) => node.id === 'part:local-block',
    )!.localParametric!.parameters[0].value,
    2,
  );
  const localPartPreview = await startImportedPreview(
    {
      projectRoot: project.root,
      importId: args.importId,
      expectedDescriptorHash: localPartModel.descriptorHash,
      inspectorExecutable: resolve('target/debug/ai-game-player.exe'),
    },
    previewOptions,
  ).result;
  assert.equal(
    localPartPreview.draw.geometry.meshes.length,
    localPartModel.document.meshes.length,
  );
  const localResizeChange = await changes.propose({
    summary: 'Resize a local block through its parameter source',
    operations: [
      {
        command: 'model.import.edit',
        input: {
          ...localPartArgs,
          expectedDescriptorHash: localPartModel.descriptorHash,
          operations: [
            {
              kind: 'node.geometry',
              id: 'part:local-block',
              value: {
                geometry: localPartArgs.operations[0].value.geometry,
                parameters: [{ id: 'parameter:width', value: 4 }],
              },
            },
          ],
        },
      },
    ],
  });
  changes.approve(localResizeChange.id);
  changes.apply(localResizeChange.id);
  assert.equal(
    service
      .query({ importId: args.importId })
      .document.nodes.find((node) => node.id === 'part:local-block')!
      .localParametric!.parameters[0].value,
    4,
  );
  const localResized = service.query({ importId: args.importId });
  // A deleted external parent must not silently detach or retarget local work.
  // Keep a valid nonempty scene with a different part, so this exercises
  // identity reconciliation rather than the empty-scene format rejection.
  const removedParentBytes = exportModelGlb(
    JSON.stringify({
      schemaVersion: '1.0.0',
      generatorVersion: 'forgepilot-static-1',
      modelId: 'model:replacement',
      name: 'Replacement',
      units: 'meters',
      coordinateSystem: 'right-handed-y-up',
      parameters: [],
      materials: [
        {
          id: 'material:red',
          name: 'Red',
          baseColor: [1, 0, 0, 1],
          baseColorTexture: { resourceId: 'texture:test' },
        },
      ],
      parts: [
        {
          id: 'part:replacement',
          name: 'Replacement plane',
          parentId: null,
          materialId: 'material:red',
          geometry: { kind: 'plane', size: [3, 4] },
          transform: {
            translation: [0, 0, 0],
            rotation: [0, 0, 0, 1],
            scale: [1, 1, 1],
          },
        },
      ],
    }),
    {
      images: new Map([
        ['texture:test', { bytes: pixels, mimeType: 'image/png' }],
      ]),
      inspectorExecutable: resolve('target/debug/ai-game-player.exe'),
    },
  ).bytes;
  writeFileSync(
    join(project.root, 'incoming/removed-parent.glb'),
    removedParentBytes,
  );
  const removedParentInput = {
    importId: args.importId,
    sourcePath: 'incoming/removed-parent.glb',
    files: ['incoming/removed-parent.glb'],
    expectedDescriptorHash: localResized.descriptorHash,
  };
  const removedParentPreview = service.reimport(removedParentInput, true);
  assert.equal(removedParentPreview.data.status, 'conflict');
  const removedParentWorker = await startImportedReimport(
    {
      kind: 'reimport',
      requestId: 'removed-parent-reimport',
      projectRoot: project.root,
      inspectorExecutable: inspectionInput.inspectorExecutable,
      source: removedParentInput,
    },
    inspectionOptions,
  ).result;
  assert.equal(removedParentWorker.preview, null);
  assert.deepEqual(
    removedParentWorker.identity.conflicts,
    removedParentPreview.data.identity.conflicts,
  );
  assert.ok(
    removedParentPreview.data.identity.conflicts.some(
      (conflict) =>
        conflict.code === 'EDITED_IDENTITY_REMOVED' &&
        conflict.previousIds.includes(
          localPartArgs.operations[0].value.parentId,
        ),
    ),
  );
  await assert.rejects(
    async () =>
      await changes.propose({
        summary: 'Refuse unresolved local-parent deletion',
        operations: [
          {
            command: 'model.import.reimport',
            input: {
              ...removedParentInput,
              expectedSnapshotHash:
                removedParentPreview.data.report.snapshotHash,
            },
          },
        ],
      }),
    /conflict/i,
  );
  assert.deepEqual(service.query({ importId: args.importId }), localResized);
  const localReimportBytes = Buffer.from(bytes);
  const localNameOffset = localReimportBytes.indexOf(Buffer.from('Fixture'));
  assert.ok(localNameOffset >= 0);
  localReimportBytes.set(Buffer.from('Revised'), localNameOffset);
  writeFileSync(
    join(project.root, 'incoming/local-revised.glb'),
    localReimportBytes,
  );
  const localReimportInput = {
    importId: args.importId,
    sourcePath: 'incoming/local-revised.glb',
    files: ['incoming/local-revised.glb'],
    expectedDescriptorHash: localResized.descriptorHash,
  };
  const localReimportPreview = service.reimport(localReimportInput, true);
  assert.equal(localReimportPreview.data.status, 'ready-to-reimport');
  const reimportWorkerInput = {
    kind: 'reimport' as const,
    requestId: 'local-reimport-worker',
    projectRoot: project.root,
    inspectorExecutable: inspectionInput.inspectorExecutable,
    source: localReimportInput,
  };
  let reimportResponsive = false;
  setImmediate(() => {
    reimportResponsive = true;
  });
  const reimportPhases: string[] = [];
  const reimportWorker = await startImportedReimport(reimportWorkerInput, {
    ...inspectionOptions,
    onProgress: (phase) => reimportPhases.push(phase),
  }).result;
  assert(reimportResponsive);
  assert.deepEqual(reimportPhases, ['reading', 'building']);
  assert.deepEqual(
    reimportWorker.nodes,
    localReimportPreview.data.document!.nodes,
  );
  assert.deepEqual(reimportWorker.identity, localReimportPreview.data.identity);
  assert.deepEqual(
    reimportWorker.affectedReferences,
    localReimportPreview.data.affectedReferences,
  );
  assert.equal(
    reimportWorker.affectedReferences.resourceId,
    localReimportPreview.data.affectedReferences.resourceId,
  );
  assert(reimportWorker.preview);
  assert.deepEqual(
    await registry.previewImportedReimport(
      'local-reimport-worker',
      localReimportInput,
    ),
    reimportWorker,
  );
  assert.equal(reimportWorker.preview.draw.geometry.meshes.length, 2);
  assert(
    !('imageSources' in reimportWorker) && !('document' in reimportWorker),
  );
  assert(!('imageSources' in localReimportPreview.data));
  const cancelledReimport = startImportedReimport(
    reimportWorkerInput,
    inspectionOptions,
  );
  cancelledReimport.cancel();
  await assert.rejects(cancelledReimport.result, /cancelled/i);
  await assert.rejects(
    startImportedReimport(
      {
        ...reimportWorkerInput,
        source: {
          ...localReimportInput,
          expectedDescriptorHash: '0'.repeat(64),
        },
      },
      inspectionOptions,
    ).result,
    /changed/i,
  );
  assert.deepEqual(service.query({ importId: args.importId }), localResized);
  const localReimportChange = await changes.propose({
    summary: 'Reimport source while preserving local parameters',
    operations: [
      {
        command: 'model.import.reimport',
        input: {
          ...localReimportInput,
          expectedSnapshotHash: localReimportPreview.data.report.snapshotHash,
        },
      },
    ],
  });
  changes.approve(localReimportChange.id);
  changes.apply(localReimportChange.id);
  const localReimported = service.query({ importId: args.importId });
  assert.equal(localReimported.resourceId, localResized.resourceId);
  assert.deepEqual(
    localReimported.document.nodes.find(
      (node) => node.id === 'part:local-block',
    )!.localParametric,
    localResized.document.nodes.find((node) => node.id === 'part:local-block')!
      .localParametric,
  );
  assert.deepEqual(
    localReimported.document.meshes.find(
      (mesh) => mesh.nodeId === 'part:local-block',
    )!.geometry,
    localResized.document.meshes.find(
      (mesh) => mesh.nodeId === 'part:local-block',
    )!.geometry,
  );
  changes.rollback(localReimportChange.id);
  assert.deepEqual(service.query({ importId: args.importId }), localResized);
  changes.rollback(localResizeChange.id);
  assert.deepEqual(service.query({ importId: args.importId }), localPartModel);
  changes.rollback(localPartChange.id);
  assert.deepEqual(service.query({ importId: args.importId }), ready);
  assert.deepEqual(readFileSync(original), bytes);
  const overlayHash = createHash('sha256').update(overlayPixels).digest('hex');
  const overlayAssetPath = 'assets/import-overlay.png';
  writeFileSync(join(project.root, overlayAssetPath), overlayPixels);
  const assetManifestPath = join(project.root, 'assets/asset-manifest.json');
  const assetManifest = JSON.parse(readFileSync(assetManifestPath, 'utf8'));
  assetManifest.assets.push({
    id: 'asset:overlay',
    kind: 'image',
    status: 'ready',
    path: overlayAssetPath,
    mime: 'image/png',
    bytes: overlayPixels.length,
    sha256: overlayHash,
    license: 'CC0-1.0',
  });
  writeFileSync(
    assetManifestPath,
    JSON.stringify(assetManifest, null, 2) + '\n',
  );
  const beforeAssignment = readFileSync(join(project.root, descriptorPath));
  const assignmentArgs = {
    importId: args.importId,
    expectedDescriptorHash: ready.descriptorHash,
    operations: [
      {
        kind: 'material.texture',
        id: ready.document.materials[0].id,
        value: { resourceId: 'asset:overlay', sha256: overlayHash },
      },
    ],
  };
  assert.equal(
    registry.execute('model.import.preview_edit', assignmentArgs).changed,
    false,
  );
  const textureMcp = spawnSync(
    process.execPath,
    [
      resolve(
        process.argv.includes('--bundled')
          ? 'dist/electron/engine-mcp/server.js'
          : 'studio/server/engine-mcp-server.ts',
      ),
      '--project',
      project.root,
    ],
    {
      encoding: 'utf8',
      windowsHide: true,
      timeout: 30000,
      env: { ...process.env, AIGAME_STUDIO_KERNEL_CLI: kernel },
      input:
        [
          { jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} },
          {
            jsonrpc: '2.0',
            id: 2,
            method: 'tools/call',
            params: {
              name: 'model.import.preview_edit',
              arguments: assignmentArgs,
            },
          },
        ]
          .map((message) => JSON.stringify(message))
          .join('\n') + '\n',
    },
  );
  assert.equal(textureMcp.status, 0, textureMcp.stderr);
  const textureReplies = textureMcp.stdout
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line));
  const textureTool = textureReplies
    .find((reply) => reply.id === 1)
    .result.tools.find(
      (tool: { name: string }) => tool.name === 'model.import.preview_edit',
    );
  assert.match(textureTool.description, /material\.texture/);
  assert.match(textureTool.description, /node\.duplicate/);
  assert.match(textureTool.description, /node\.add-parametric/);
  assert.match(textureTool.description, /node\.geometry/);
  const textureReply = textureReplies.find((reply) => reply.id === 2);
  assert.equal(textureReply.error, undefined);
  assert.notEqual(
    textureReply.result.isError,
    true,
    JSON.stringify(textureReply),
  );
  assert.deepEqual(
    readFileSync(join(project.root, descriptorPath)),
    beforeAssignment,
  );
  const assignment = await changes.propose({
    summary: 'Assign a project image to imported material',
    operations: [{ command: 'model.import.edit', input: assignmentArgs }],
  });
  changes.approve(assignment.id);
  writeFileSync(join(project.root, overlayAssetPath), modelPng(4, 255));
  assert.throws(() => changes.apply(assignment.id), {
    code: 'CHANGESET_BASE_CHANGED',
  });
  assert.deepEqual(
    readFileSync(join(project.root, descriptorPath)),
    beforeAssignment,
  );
  writeFileSync(join(project.root, overlayAssetPath), overlayPixels);
  changes.apply(assignment.id);
  const assigned = service.query({ importId: args.importId });
  assert.equal(
    assigned.document.materials[0].baseColorTexture!.imageHash,
    overlayHash,
  );
  assert.deepEqual(assigned.document.meshes, ready.document.meshes);
  // Different asset identities may reuse one owned blob without overwriting it.
  // A subsequent revision of either asset must remain independently reversible.
  const assignedManifest = readFileSync(assetManifestPath);
  const aliasManifest = JSON.parse(assignedManifest.toString('utf8'));
  aliasManifest.assets.push({
    ...aliasManifest.assets.find(
      (asset: { id: string }) => asset.id === 'asset:overlay',
    ),
    id: 'asset:overlay-alias',
  });
  writeFileSync(assetManifestPath, JSON.stringify(aliasManifest));
  const aliasChange = await changes.propose({
    summary: 'Bind another image identity with identical owned bytes',
    operations: [
      {
        command: 'model.import.edit',
        input: {
          ...assignmentArgs,
          expectedDescriptorHash: assigned.descriptorHash,
          operations: [
            {
              kind: 'material.texture',
              id: assigned.document.materials[0].id,
              value: { resourceId: 'asset:overlay-alias', sha256: overlayHash },
            },
          ],
        },
      },
    ],
  });
  changes.approve(aliasChange.id);
  changes.apply(aliasChange.id);
  const aliased = service.query({ importId: args.importId });
  assert.equal(
    aliased.document.materials[0].baseColorTexture!.imageHash,
    overlayHash,
  );
  const nextPixels = modelPng(2, 127);
  const nextHash = createHash('sha256').update(nextPixels).digest('hex');
  assert.notEqual(nextHash, overlayHash);
  const aliasAsset = aliasManifest.assets.find(
    (asset: { id: string }) => asset.id === 'asset:overlay-alias',
  );
  aliasAsset.path = 'assets/import-overlay-revision.png';
  aliasAsset.bytes = nextPixels.length;
  aliasAsset.sha256 = nextHash;
  writeFileSync(join(project.root, aliasAsset.path), nextPixels);
  writeFileSync(assetManifestPath, JSON.stringify(aliasManifest));
  const revisionChange = await changes.propose({
    summary: 'Advance alias image without replacing its previous snapshot',
    operations: [
      {
        command: 'model.import.edit',
        input: {
          ...assignmentArgs,
          expectedDescriptorHash: aliased.descriptorHash,
          operations: [
            {
              kind: 'material.texture',
              id: aliased.document.materials[0].id,
              value: { resourceId: 'asset:overlay-alias', sha256: nextHash },
            },
          ],
        },
      },
    ],
  });
  changes.approve(revisionChange.id);
  changes.apply(revisionChange.id);
  assert.equal(
    service.query({ importId: args.importId }).document.materials[0]
      .baseColorTexture!.imageHash,
    nextHash,
  );
  changes.rollback(revisionChange.id);
  assert.deepEqual(service.query({ importId: args.importId }), aliased);
  // The asset catalog is external to these overlay writes: restore its test
  // revision before reversing the earlier transaction's guarded inputs.
  aliasAsset.path = overlayAssetPath;
  aliasAsset.bytes = overlayPixels.length;
  aliasAsset.sha256 = overlayHash;
  writeFileSync(assetManifestPath, JSON.stringify(aliasManifest));
  changes.rollback(aliasChange.id);
  assert.deepEqual(service.query({ importId: args.importId }), assigned);
  writeFileSync(assetManifestPath, assignedManifest);
  const textureResources = new ModelResourceService(
    project.root,
    resolve('target/debug/ai-game-player.exe'),
  );
  const textureResourceInput = {
    path: assigned.descriptorPath,
    resourceId: assigned.resourceId,
  };
  const textureResourceBefore = textureResources.query(textureResourceInput);
  const texturePublish = await changes.propose({
    summary: 'Publish imported image override with provenance',
    operations: [
      {
        command: 'model.resource.publish',
        input: {
          ...textureResourceInput,
          expectedSourceHash: textureResourceBefore.sourceHash,
          expectedManifestHash: textureResourceBefore.manifestHash,
          expectedArtifactHash: textureResourceBefore.artifactHash,
        },
      },
    ],
  });
  changes.approve(texturePublish.id);
  changes.apply(texturePublish.id);
  const textureResourcePublished = textureResources.query(textureResourceInput);
  assert.equal(textureResourcePublished.status, 'ready');
  const textureProvenance = JSON.parse(
    readFileSync(
      join(project.root, textureResourcePublished.metadata!.provenance),
      'utf8',
    ),
  );
  assert.equal(textureProvenance.licenseScope, 'source-model-only');
  assert.equal(textureProvenance.textureSnapshots[0].sha256, overlayHash);
  assert.equal(textureProvenance.textureSnapshots[0].license, 'CC0-1.0');
  changes.rollback(texturePublish.id);
  assert.deepEqual(
    textureResources.query(textureResourceInput),
    textureResourceBefore,
  );
  renameSync(
    join(project.root, overlayAssetPath),
    join(project.root, overlayAssetPath + '.offline'),
  );
  const offlineAssigned = new ModelImportService(
    project.root,
    resolve('target/debug/ai-game-player.exe'),
  ).query({ importId: args.importId });
  assert.deepEqual(offlineAssigned, assigned);
  const texturedPreview = await startImportedPreview(
    {
      projectRoot: project.root,
      importId: args.importId,
      expectedDescriptorHash: assigned.descriptorHash,
      inspectorExecutable: resolve('target/debug/ai-game-player.exe'),
    },
    inspectionOptions,
  ).result;
  assert.equal(texturedPreview.images[0].sha256, overlayHash);
  const texturedPublication = service.preparePublication({
    importId: args.importId,
    expectedDescriptorHash: assigned.descriptorHash,
  });
  assert.ok(
    texturedPublication.guards.some((guard) =>
      guard.path.includes('/textures/'),
    ),
  );
  const outputPlan = planGltfImport({
    importId: 'import:texture-output',
    sourcePath: 'output.glb',
    files: new Map([['output.glb', texturedPublication.output.bytes]]),
    inspectorExecutable: resolve('target/debug/ai-game-player.exe'),
  });
  assert.ok(outputPlan.document);
  assert.equal(outputPlan.imageSources[0].sha256, overlayHash);
  assert.deepEqual(readFileSync(original), bytes);
  const textureSourceRevision = Buffer.from(bytes);
  const textureNameOffset = textureSourceRevision.indexOf(
    Buffer.from('Fixture'),
  );
  assert(textureNameOffset >= 0);
  textureSourceRevision.set(Buffer.from('Updated'), textureNameOffset);
  writeFileSync(
    join(project.root, 'incoming/texture-revised.glb'),
    textureSourceRevision,
  );
  const textureReimportInput = {
    importId: args.importId,
    sourcePath: 'incoming/texture-revised.glb',
    files: ['incoming/texture-revised.glb'],
    expectedDescriptorHash: assigned.descriptorHash,
  };
  const textureReimportPreview = service.reimport(textureReimportInput, true);
  assert.equal(textureReimportPreview.data.status, 'ready-to-reimport');
  assert.equal(
    textureReimportPreview.data.document!.materials[0].baseColorTexture!
      .imageHash,
    overlayHash,
  );
  assert.deepEqual(
    service.query({ importId: args.importId }),
    assigned,
    'Reimport preview must not write',
  );
  const textureReimport = await changes.propose({
    summary: 'Reimport while preserving local texture snapshot',
    operations: [
      {
        command: 'model.import.reimport',
        input: {
          ...textureReimportInput,
          expectedSnapshotHash: textureReimportPreview.data.report.snapshotHash,
        },
      },
    ],
  });
  changes.approve(textureReimport.id);
  changes.apply(textureReimport.id);
  const textureReimported = service.query({ importId: args.importId });
  assert.notEqual(
    textureReimported.report.snapshotHash,
    assigned.report.snapshotHash,
  );
  assert.equal(
    textureReimported.document.materials[0].baseColorTexture!.imageHash,
    overlayHash,
  );
  assert.equal(textureReimported.resourceId, assigned.resourceId);
  changes.rollback(textureReimport.id);
  assert.deepEqual(service.query({ importId: args.importId }), assigned);
  renameSync(
    join(project.root, overlayAssetPath + '.offline'),
    join(project.root, overlayAssetPath),
  );
  changes.rollback(assignment.id);
  assert.deepEqual(
    readFileSync(join(project.root, descriptorPath)),
    beforeAssignment,
  );
  assert.deepEqual(service.query({ importId: args.importId }), ready);
  const removeTextureArgs = {
    importId: args.importId,
    expectedDescriptorHash: ready.descriptorHash,
    operations: [
      {
        kind: 'material.texture',
        id: ready.document.materials[0].id,
        value: null,
      },
    ],
  };
  assert.ok(ready.document.materials[0].baseColorTexture);
  const descriptorBeforeTextureEdit = readFileSync(
    join(project.root, descriptorPath),
  );
  const removalPreview = registry.execute(
    'model.import.preview_edit',
    removeTextureArgs,
  );
  assert.equal(removalPreview.changed, false);
  assert.deepEqual(
    readFileSync(join(project.root, descriptorPath)),
    descriptorBeforeTextureEdit,
  );
  const removalProposal = await changes.propose({
    summary: 'Remove imported texture through the shared overlay',
    operations: [{ command: 'model.import.edit', input: removeTextureArgs }],
  });
  changes.approve(removalProposal.id);
  changes.apply(removalProposal.id);
  const withoutTexture = service.query({ importId: args.importId });
  assert.equal(withoutTexture.document.materials[0].baseColorTexture, null);
  assert.deepEqual(withoutTexture.document.meshes, ready.document.meshes);
  const untexturedPreview = await startImportedPreview(
    {
      projectRoot: project.root,
      importId: args.importId,
      expectedDescriptorHash: withoutTexture.descriptorHash,
      inspectorExecutable: resolve('target/debug/ai-game-player.exe'),
    },
    inspectionOptions,
  ).result;
  assert.equal(untexturedPreview.images.length, 0);
  const untexturedPublication = service.preparePublication({
    importId: args.importId,
    expectedDescriptorHash: withoutTexture.descriptorHash,
  });
  assert.deepEqual(
    readGlbContainer(untexturedPublication.output.bytes).document.images ?? [],
    [],
  );
  assert.deepEqual(readFileSync(original), bytes);
  changes.rollback(removalProposal.id);
  assert.deepEqual(
    readFileSync(join(project.root, descriptorPath)),
    descriptorBeforeTextureEdit,
  );
  assert.deepEqual(service.query({ importId: args.importId }), ready);
  const editArgs = {
    importId: args.importId,
    expectedDescriptorHash: ready.descriptorHash,
    operations: [
      { kind: 'node.rename', id: ready.document.nodes[0].id, value: 'Granary' },
      {
        kind: 'node.transform',
        id: ready.document.nodes[0].id,
        translation: [3, 4, 5],
        rotation: [0, 0, 0, 1],
        scale: [2, 1, 1],
      },
      {
        kind: 'material.color',
        id: ready.document.materials[0].id,
        value: [0, 1, 0, 1],
      },
    ],
  };
  const preview = registry.execute('model.import.preview_edit', editArgs);
  assert.equal(preview.changed, false);
  assert.deepEqual(service.query({ importId: args.importId }), ready);
  const editProposal = await changes.propose({
    summary: 'Edit imported model',
    operations: [{ command: 'model.import.edit', input: editArgs }],
  });
  changes.approve(editProposal.id);
  changes.apply(editProposal.id);
  const edited = service.query({ importId: args.importId });
  assert.equal(edited.document.nodes[0].name, 'Granary');
  assert.deepEqual(
    edited.document.nodes[0].worldMatrix.slice(12, 15),
    [3, 4, 5],
  );
  assert.deepEqual(edited.document.materials[0].baseColor, [0, 1, 0, 1]);
  assert.deepEqual(edited.mapping, ready.mapping);
  assert.deepEqual(readFileSync(original), bytes);
  assert.throws(() => service.edit(editArgs), /changed/);
  const badEdit = {
    ...editArgs,
    expectedDescriptorHash: edited.descriptorHash,
    operations: [
      editArgs.operations[0],
      { kind: 'material.color', id: 'material:missing', value: [1, 1, 1, 1] },
    ],
  };
  assert.throws(
    () => registry.execute('model.import.edit', badEdit),
    /Unknown/,
  );
  assert.deepEqual(service.query({ importId: args.importId }), edited);
  registry.execute('history.undo', {});
  assert.deepEqual(service.query({ importId: args.importId }), ready);
  registry.execute('history.redo', {});
  assert.deepEqual(service.query({ importId: args.importId }), edited);
  const revised = Buffer.from(bytes);
  const nameOffset = revised.indexOf(Buffer.from('Fixture'));
  assert(nameOffset >= 0);
  revised.set(Buffer.from('Renamed'), nameOffset);
  writeFileSync(join(project.root, 'incoming/revised.glb'), revised);
  const reimportArgs = {
    importId: args.importId,
    sourcePath: 'incoming/revised.glb',
    files: ['incoming/revised.glb'],
    expectedDescriptorHash: edited.descriptorHash,
  };
  const reimportPreview = service.reimport(reimportArgs, true);
  const conflictContainer = readGlbContainer(revised);
  const conflictDocument = JSON.parse(
    JSON.stringify(conflictContainer.document),
  );
  conflictDocument.buffers[0].uri = 'conflict.bin';
  conflictDocument.meshes[0].primitives.push(
    structuredClone(conflictDocument.meshes[0].primitives[0]),
  );
  writeFileSync(
    join(project.root, 'incoming/conflict.gltf'),
    JSON.stringify(conflictDocument),
  );
  writeFileSync(
    join(project.root, 'incoming/conflict.bin'),
    conflictContainer.binary!.subarray(
      0,
      conflictDocument.buffers[0].byteLength,
    ),
  );
  const conflictArgs = {
    ...reimportArgs,
    sourcePath: 'incoming/conflict.gltf',
    files: ['incoming/conflict.gltf', 'incoming/conflict.bin'],
  };
  const conflict = service.reimport(conflictArgs, true);
  assert.equal(conflict.data.status, 'conflict');
  const oldNode = edited.mapping!.entries.find(
    (entry) => entry.id === edited.document.nodes[0].id,
  )!;
  const candidate = conflict.data.report.identityCandidates.find(
    (entry) => entry.sourceKey === oldNode.sourceKey,
  )!;
  assert(candidate);
  const resolvedConflict = service.reimport(
    {
      ...conflictArgs,
      resolutions: [{ previousId: oldNode.id, sourceKey: candidate.sourceKey }],
    },
    true,
  );
  assert.equal(resolvedConflict.data.status, 'ready-to-reimport');
  assert.equal(
    resolvedConflict.data.document!.nodes.find(
      (node) => node.id === oldNode.id,
    )!.name,
    'Granary',
  );
  assert(
    conflict.data.identity.conflicts.some(
      (item) => item.code === 'EDITED_IDENTITY_REMOVED',
    ),
  );
  assert.throws(
    () =>
      service.reimport({
        ...conflictArgs,
        expectedSnapshotHash: conflict.data.report.snapshotHash,
      }),
    /Resolve reimport/,
  );
  assert.deepEqual(service.query({ importId: args.importId }), edited);
  assert.equal(reimportPreview.data.status, 'ready-to-reimport');
  assert.deepEqual(service.query({ importId: args.importId }), edited);
  assert.equal(reimportPreview.data.document!.nodes[0].name, 'Granary');
  assert.deepEqual(
    reimportPreview.data.document!.nodes[0].worldMatrix.slice(12, 15),
    [3, 4, 5],
  );
  assert.deepEqual(
    reimportPreview.data.identity.mapping!.entries.map((entry) => entry.id),
    edited.mapping!.entries.map((entry) => entry.id),
  );
  assert.throws(
    () =>
      service.reimport({
        ...reimportArgs,
        expectedSnapshotHash: '0'.repeat(64),
      }),
    /snapshot changed/,
  );
  const reimportProposal = await changes.propose({
    summary: 'Reimport with overlays',
    operations: [
      {
        command: 'model.import.reimport',
        input: {
          ...reimportArgs,
          expectedSnapshotHash: reimportPreview.data.report.snapshotHash,
        },
      },
    ],
  });
  changes.approve(reimportProposal.id);
  changes.apply(reimportProposal.id);
  const reimported = service.query({ importId: args.importId });
  assert.equal(
    reimported.report.snapshotHash,
    reimportPreview.data.report.snapshotHash,
  );
  assert.equal(reimported.document.nodes[0].name, 'Granary');
  assert.deepEqual(reimported.document.materials[0].baseColor, [0, 1, 0, 1]);
  assert.throws(
    () => service.reimport(reimportArgs, true),
    /descriptor changed/,
  );
  registry.execute('history.undo', {});
  assert.deepEqual(service.query({ importId: args.importId }), edited);
  registry.execute('history.redo', {});
  assert.deepEqual(service.query({ importId: args.importId }), reimported);
  registry.execute('history.undo', {});
  registry.execute('history.undo', {});
  unlinkSync(original);
  const reopened = new ModelImportService(
    project.root,
    resolve('target/debug/ai-game-player.exe'),
  ).query({ importId: args.importId });
  assert.deepEqual(
    reopened,
    ready,
    'Owned snapshot must survive loss of original staging file.',
  );
  writeFileSync(
    join(project.root, 'incoming/mcp-settings.obj'),
    'v 0 0 0\nv 1 0 0\nv 0 1 0\nvn 0 0 1\nf 1//1 2//1 3//1\n',
  );
  const rpc = spawnSync(
    process.execPath,
    [
      resolve(
        process.argv.includes('--bundled')
          ? 'dist/electron/engine-mcp/server.js'
          : 'studio/server/engine-mcp-server.ts',
      ),
      '--project',
      project.root,
    ],
    {
      encoding: 'utf8',
      windowsHide: true,
      timeout: 20000,
      env: { ...process.env, AIGAME_STUDIO_KERNEL_CLI: kernel },
      input:
        [
          { jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} },
          {
            jsonrpc: '2.0',
            id: 2,
            method: 'tools/call',
            params: {
              name: 'model.import.query',
              arguments: { importId: args.importId },
            },
          },
          {
            jsonrpc: '2.0',
            id: 3,
            method: 'tools/call',
            params: { name: 'model.import.preview_edit', arguments: editArgs },
          },
          {
            jsonrpc: '2.0',
            id: 4,
            method: 'tools/call',
            params: {
              name: 'model.import.preview_reimport',
              arguments: {
                ...reimportArgs,
                expectedDescriptorHash: ready.descriptorHash,
              },
            },
          },
          {
            jsonrpc: '2.0',
            id: 6,
            method: 'tools/call',
            params: {
              name: 'model.import.inspect',
              arguments: {
                importId: 'import:mcp-obj',
                modelId: 'model:mcp-obj',
                resourceId: 'asset:mcp-obj',
                sourcePath: 'incoming/mcp-settings.obj',
                files: ['incoming/mcp-settings.obj'],
                objSettings: { metersPerUnit: 0.01, upAxis: 'Z' },
                missingNormals: 'reject',
                materialPolicy: 'base-color-only',
              },
            },
          },
          {
            jsonrpc: '2.0',
            id: 5,
            method: 'tools/call',
            params: {
              name: 'model.import.preview_duplicate',
              arguments: {
                sourceImportId: args.importId,
                expectedDescriptorHash: ready.descriptorHash,
                importId: 'import:mcp-copy-preview',
                modelId: 'model:mcp-copy-preview',
                resourceId: 'resource:mcp-copy-preview',
              },
            },
          },
        ]
          .map((row) => JSON.stringify(row))
          .join('\n') + '\n',
    },
  );
  assert.equal(rpc.status, 0, rpc.stderr);
  const replies = new Map(
    rpc.stdout
      .trim()
      .split('\n')
      .map((line) => {
        const reply = JSON.parse(line);
        return [reply.id, reply.result];
      }),
  );
  assert(
    replies
      .get(1)
      .tools.some(
        (tool: { name: string }) => tool.name === 'model.import.inspect',
      ),
  );
  assert(
    replies
      .get(1)
      .tools.some(
        (tool: { name: string }) =>
          tool.name === 'model.import.preview_duplicate',
      ),
  );
  assert.equal(
    replies.get(5).structuredContent.importId,
    'import:mcp-copy-preview',
  );
  assert(
    !existsSync(
      join(project.root, replies.get(5).structuredContent.descriptorPath),
    ),
  );
  for (const name of [
    'model.import.inspect',
    'model.import.preview_reimport',
  ]) {
    const tool = replies
      .get(1)
      .tools.find((item: { name: string }) => item.name === name);
    assert(tool.inputSchema.properties.sourceRef);
    assert(tool.inputSchema.properties.objSettings);
    assert.deepEqual(tool.inputSchema.properties.materialPolicy.enum, [
      'strict',
      'base-color-only',
    ]);
    assert.equal(tool.inputSchema.oneOf.length, 2);
    assert.match(tool.description, /expectedSettingsHash/);
  }
  assert.equal(replies.get(6).structuredContent.status, 'preview');
  assert.equal(replies.get(6).structuredContent.report.format, 'obj');
  assert.deepEqual(
    replies.get(6).structuredContent.report.settings.objSettings,
    { metersPerUnit: 0.01, upAxis: 'Z' },
  );
  // JSON transports canonicalize IEEE-754 negative zero to zero.
  assert.deepEqual(
    replies.get(2).structuredContent,
    JSON.parse(JSON.stringify(ready)),
  );
  assert.deepEqual(
    replies.get(3).structuredContent,
    JSON.parse(JSON.stringify(preview.data)),
  );
  assert.deepEqual(
    replies.get(4).structuredContent,
    JSON.parse(
      JSON.stringify(
        service.reimport(
          { ...reimportArgs, expectedDescriptorHash: ready.descriptorHash },
          true,
        ).data,
      ),
    ),
  );
  const descriptor = JSON.parse(
    readFileSync(join(project.root, descriptorPath), 'utf8'),
  );
  const owned = join(project.root, descriptor.sources[0].projectPath);
  writeFileSync(owned, Buffer.from('corrupt'));
  assert.throws(() => service.query({ importId: args.importId }), /integrity/);
  writeFileSync(owned, bytes);
  assert.deepEqual(service.query({ importId: args.importId }), ready);
  await checkImportDuplicate(
    project.root,
    service,
    registry,
    changes,
    args.importId,
    {
      resourceId: 'asset:overlay',
      sha256: overlayHash,
      path: overlayAssetPath,
    },
  );
  const closingPreview = registry.readImportedModelPreview(
    args.importId,
    ready.descriptorHash,
  );
  const closingInspection = registry.inspectImportedModel(
    'closing-inspection',
    args,
  );
  registry.dispose();
  await Promise.all([
    assert.rejects(closingPreview, /cancelled/),
    assert.rejects(closingInspection, /cancelled/),
  ]);
  assert.equal(importedPreviewProcessCount(), 0);
  console.log(
    JSON.stringify({
      gate: 'p37-import-transaction',
      approvalCas: true,
      exactUndoRedo: true,
      reopenWithoutOriginal: true,
      corruptSnapshotRejected: true,
      isolatedPreimportInspection: true,
      independentCopyPublished: true,
      copyOverlaySnapshotsOffline: true,
      runtimePublished: false,
      result: 'passed',
    }),
  );
} finally {
  registry.dispose();
}
