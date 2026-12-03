import assert from 'node:assert/strict';
import { AnimationRuntime } from '../studio/animation/animation-runtime.ts';
import { loadProjectAnimationRuntime, loadProjectAnimationBinding } from '../studio/animation/animation-project-runtime.ts';
import { animationGlbGpu } from '../studio/animation/animation-glb-gpu.ts';
import { createHash } from 'node:crypto';
import { callImportMcp } from './fixtures/check-import-mcp-preview.ts';
import { ProjectManager } from '../studio/project/project-manager.ts';
import { StudioCommandRegistry } from '../studio/workspace/studio-command-registry.ts';
import { StudioChangeSetService } from '../studio/workspace/changesets/index.ts';
import { planAnimationResourceCreate } from '../studio/animation/animation-resource-plan.ts';
import { ModelResourceService } from '../studio/model/model-resource-service.ts';
import { buildModelGeometry } from '../studio/model/model-geometry.ts';
import { parseModelRecipe } from '../studio/model/model-recipe.ts';
import { ModelDocumentError } from '../studio/contracts/model-error.ts';
import { planAnimationModel } from '../studio/animation/animation-model-plan.ts';
import { prepareAnimationImportSnapshot, verifyAnimationImportSnapshot } from '../studio/animation/animation-import-snapshot.ts';
import { resolve, dirname } from 'node:path';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { modelPng } from './fixtures/model-png.ts';
import { planAnimationGlb } from '../studio/animation/animation-glb-plan.ts';
import { animationControlMesh } from '../studio/animation/animation-control-mesh.ts';
import { importAnimationGlb } from '../studio/animation/animation-glb-import.ts';
import { skinAnimationPositions } from '../studio/animation/animation-skinning.ts';
import { sampleAnimationClip } from '../studio/animation/animation-sampler.ts';
import { parseAnimationSource } from '../studio/resource-validation/animation-source.ts';

// Original mathematical fixture: triangle, one joint, independent default/bind poses.
const values: number[] = [];
const accessors: Record<string, unknown>[] = [];
const bufferViews: Record<string, unknown>[] = [];
function accessor(
  type: string,
  data: number[],
  width: number,
  bounds?: { min: number[]; max: number[] },
) {
  const index = accessors.length;
  bufferViews.push({
    buffer: 0,
    byteOffset: values.length * 4,
    byteLength: data.length * 4,
  });
  values.push(...data);
  accessors.push({
    bufferView: index,
    componentType: 5126,
    type,
    count: data.length / width,
    ...bounds,
  });
  return index;
}
const position = accessor('VEC3', [3, 0, 0, 3, 1, 0, 4, 0, 0], 3, {
  min: [3, 0, 0],
  max: [4, 1, 0],
});
const weights = accessor('VEC4', [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0], 4);
const inverse = accessor(
  'MAT4',
  [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -1, 0, 0, 1],
  16,
);
const time = accessor('SCALAR', [0, 1], 1, { min: [0], max: [1] });
const translation = accessor('VEC3', [2, 0, 0, 5, 0, 0], 3);
const uv0 = accessor('VEC2', [0, 0, 0, 1, 1, 0], 2);
const joints = accessors.length;
bufferViews.push({ buffer: 0, byteOffset: values.length * 4, byteLength: 12 });
accessors.push({
  bufferView: joints,
  componentType: 5121,
  type: 'VEC4',
  count: 3,
});
const bin = new Uint8Array(values.length * 4 + 16);
bin.set([2, 1, 0], bin.length - 4);
values.forEach((value, i) =>
  new DataView(bin.buffer).setFloat32(i * 4, value, true),
);
const document = {
  asset: { version: '2.0', generator: 'ForgePilot analytic animation test' },
  scene: 0,
  scenes: [{ nodes: [0, 1] }],
  nodes: [
    { translation: [2, 0, 0] },
    { mesh: 0, skin: 0, translation: [100, 0, 0] },
  ],
  meshes: [
    {
      primitives: [
        {
          attributes: {
            POSITION: position,
            JOINTS_0: joints,
            WEIGHTS_0: weights,
          },
        },
      ],
    },
  ],
  skins: [{ joints: [0], inverseBindMatrices: inverse }],
  animations: [
    {
      samplers: [{ input: time, output: translation }],
      channels: [{ sampler: 0, target: { node: 0, path: 'translation' } }],
    },
  ],
  buffers: [{ byteLength: bin.length }],
  bufferViews,
  accessors,
};
function glb(doc: unknown) {
  const json = Buffer.from(JSON.stringify(doc));
  const length = Math.ceil(json.length / 4) * 4;
  const bytes = Buffer.alloc(12 + 8 + length + 8 + bin.length);
  bytes.writeUInt32LE(0x46546c67, 0);
  bytes.writeUInt32LE(2, 4);
  bytes.writeUInt32LE(bytes.length, 8);
  bytes.writeUInt32LE(length, 12);
  bytes.writeUInt32LE(0x4e4f534a, 16);
  bytes.fill(32, 20, 20 + length);
  json.copy(bytes, 20);
  bytes.writeUInt32LE(bin.length, 20 + length);
  bytes.writeUInt32LE(0x004e4942, 24 + length);
  Buffer.from(bin).copy(bytes, 28 + length);
  return bytes;
}
const input = {
  missingNormals: 'generate-flat' as const,
  bytes: glb(document),
  animationId: 'animation:glb',
  ticksPerSecond: 60,
  nodeIds: new Map([
    [0, 'node:joint'],
    [1, 'node:mesh'],
  ]),
  skeletonIds: new Map([[0, 'skeleton:test']]),
  clipIds: new Map([[0, 'clip:move']]),
  parts: [
    {
      nodeIndex: 1,
      primitiveIndex: 0,
      skinId: 'skin:test',
      meshResourceId: 'model:test',
      meshPartId: 'part:triangle',
      vertexIds: ['vertex:a', 'vertex:b', 'vertex:c'],
    },
  ],
};
const result = importAnimationGlb(input);
const inspectorExecutable = resolve(
  'target/debug',
  process.platform === 'win32' ? 'ai-game-player.exe' : 'ai-game-player',
);
const textured = {
  ...structuredClone(document),
  images: [{ uri: 'textures/test.png' }],
  textures: [{ source: 0 }],
  materials: [{ pbrMetallicRoughness: { baseColorTexture: { index: 0 } } }],
};
Object.assign(textured.meshes[0].primitives[0], { material: 0 });
Object.assign(textured.meshes[0].primitives[0].attributes, { TEXCOORD_0: uv0 });
const png = modelPng(2, 255);
const texturedInput = {
  ...input,
  bytes: glb(textured),
  inspectorExecutable,
  imageDependencies: new Map([['textures/test.png', png]]),
};
const textureResult = importAnimationGlb(texturedInput);
assert.equal(textureResult.images.length, 1);
assert.equal(textureResult.images[0].width, 2);
assert.deepEqual(textureResult.images[0].bytes, png);
assert.deepEqual(
  textureResult.renderMeshes.get('skin:test')!.geometry.uvs,
  [0, 0, 0, 1, 1, 0],
);
assert.equal(
  textureResult.renderMeshes.get('skin:test')!.material.baseColorTexture!
    .adapterImageIndex,
  0,
);
const changedTexture = importAnimationGlb({
  ...texturedInput,
  imageDependencies: new Map([['textures/test.png', modelPng(2, 100)]]),
});
assert.equal(changedTexture.sourceHash, textureResult.sourceHash);
assert.notEqual(changedTexture.snapshotHash, textureResult.snapshotHash);
assert.throws(() =>
  importAnimationGlb({ ...texturedInput, imageDependencies: new Map() }),
);
assert.throws(() =>
  importAnimationGlb({
    ...texturedInput,
    imageDependencies: new Map([['textures/test.png', png.subarray(0, 16)]]),
  }),
);
assert.throws(() =>
  importAnimationGlb({ ...texturedInput, inspectorExecutable: undefined }),
);
const plan = planAnimationGlb({ ...input, importId: 'import:analytic' });
const automaticInput = {
  bytes: input.bytes,
  importId: 'import:auto',
  animationId: input.animationId,
  ticksPerSecond: input.ticksPerSecond,
  missingNormals: input.missingNormals,
  meshResourceId: 'model:auto',
};
const automatic = planAnimationGlb(automaticInput);
const transactionDirectory = mkdtempSync(
  resolve('artifacts/p48-import-transaction-'),
);
const manager = new ProjectManager({
  templateRoot: resolve('templates'),
  storageDirectory: resolve(transactionDirectory, 'studio'),
  engineVersion: '0.4.0-preview.1',
});
const project = manager.createProject({
  parentDirectory: transactionDirectory,
  name: 'Animation Import Transaction',
});
const transactionBytes = glb(textured);
writeFileSync(resolve(project.root, 'texture.png'), png);
writeFileSync(resolve(project.root, 'source.glb'), transactionBytes);
const registry = new StudioCommandRegistry({
  projectRoot: project.root,
  kernelCliPath: resolve('target/debug/kernelctl.exe'),
});
try {
  const args = {
    sourcePath: 'source.glb',
    expectedSourceHash: createHash('sha256')
      .update(transactionBytes)
      .digest('hex'),
    importId: 'import:transaction',
    animationId: 'animation:transaction',
    modelId: 'model:transaction',
    resourceId: 'mesh:transaction',
    name: 'Transaction fixture',
    ticksPerSecond: 60,
    missingNormals: 'generate-flat',
    imageDependencies: [
      {
        uri: 'textures/test.png',
        path: 'texture.png',
        expectedHash: createHash('sha256').update(png).digest('hex'),
      },
    ],
  };
  const manifestPath = resolve(project.root, 'assets/asset-manifest.json');
  const before = readFileSync(manifestPath);
  const inspected = registry.execute('animation.import.inspect', args).data;
  assert.deepEqual(
    callImportMcp(project.root, 'animation.import.inspect', args),
    JSON.parse(JSON.stringify(inspected)),
  );
  const catalog = callImportMcp<{ tools: string[]; commands: string[] }>(
    project.root,
    'capabilities.list',
    {},
  );
  assert(catalog.tools.includes('animation.import.inspect'));
  assert(catalog.commands.includes('animation.import.create'));
  assert(!catalog.tools.includes('animation.import.create'));
  callImportMcp(
    project.root,
    'animation.import.inspect',
    { ...args, expectedSourceHash: '0'.repeat(64) },
    { expectError: true },
  );
  assert.deepEqual(readFileSync(manifestPath), before);
  assert.throws(() =>
    registry.execute('animation.import.inspect', {
      ...args,
      sourcePath: '../escape.glb',
    }),
  );
  assert.throws(() =>
    registry.execute('animation.import.inspect', {
      ...args,
      expectedSourceHash: '0'.repeat(64),
    }),
  );
  const changes = new StudioChangeSetService({
    projectRoot: project.root,
    kernelCliPath: resolve('target/debug/kernelctl.exe'),
    registry,
  });
  const proposal = callImportMcp<{
    id: string;
    proposalHash: string;
    status: string;
  }>(project.root, 'change.propose', {
    summary: 'Import analytic animation',
    operations: [{ command: 'animation.import.create', input: args }],
  });
  assert.equal(proposal.status, 'awaitingApproval');
  assert.deepEqual(readFileSync(manifestPath), before);
  assert.throws(() => changes.apply(proposal.id));
  writeFileSync(
    resolve(project.root, 'source.glb'),
    Buffer.concat([Buffer.from(transactionBytes), Buffer.from([0])]),
  );
  assert.throws(() =>
    changes.applyFromCodexToolCall(proposal.id, proposal.proposalHash),
  );
  assert.deepEqual(readFileSync(manifestPath), before);
  writeFileSync(resolve(project.root, 'source.glb'), transactionBytes);
  writeFileSync(resolve(project.root, 'texture.png'), modelPng(2, 100));
  assert.throws(() =>
    changes.applyFromCodexToolCall(proposal.id, proposal.proposalHash),
  );
  writeFileSync(resolve(project.root, 'texture.png'), png);
  changes.applyFromCodexToolCall(proposal.id, proposal.proposalHash);
  assert.notDeepEqual(readFileSync(manifestPath), before);
  const importReport = inspected as {
    descriptorPath: string;
    descriptorHash: string;
  };
  const queryArgs = {
    descriptorPath: importReport.descriptorPath,
    expectedDescriptorHash: importReport.descriptorHash,
  };
  const reopened = registry.execute('animation.import.query', queryArgs).data;
  const projectRuntime = loadProjectAnimationRuntime(
    project.root,
    {
      ...queryArgs,
      sourcePath: (inspected as { animationPath: string }).animationPath,
      expectedSourceHash: createHash('sha256')
        .update(
          readFileSync(
            resolve(
              project.root,
              (inspected as { animationPath: string }).animationPath,
            ),
          ),
        )
        .digest('hex'),
    },
    inspectorExecutable,
  );
  const projectSource = JSON.parse(
    readFileSync(
      resolve(
        project.root,
        (inspected as { animationPath: string }).animationPath,
      ),
      'utf8',
    ),
  );
  projectRuntime.runtime.add({
    schemaVersion: '1.0.0',
    instanceId: 'animation-instance:project',
    animationId: projectSource.animationId,
    clipId: projectSource.clips[0].id,
    simulationTicksPerSecond: 60,
    anchorTick: 0,
    positionTick: 0,
    speed: { numerator: 1, denominator: 1 },
    playing: true,
    loop: true,
  });
  assert.equal(
    projectRuntime.runtime.sample('animation-instance:project', 30).sourceTick,
    30,
  );
  projectRuntime.assertCurrent();
  const runtimeModelPath = resolve(
    project.root,
    (inspected as { modelPath: string }).modelPath,
  );
  const runtimeModelBytes = readFileSync(runtimeModelPath);
  writeFileSync(
    runtimeModelPath,
    Buffer.concat([runtimeModelBytes, Buffer.from(' ')]),
  );
  assert.throws(() => projectRuntime.assertCurrent());
  writeFileSync(runtimeModelPath, runtimeModelBytes);
  projectRuntime.assertCurrent();
  const sceneBinding = {
    schemaVersion: '1.0.0',
    descriptorPath: queryArgs.descriptorPath,
    sourcePath: (inspected as { animationPath: string }).animationPath,
    skinId: projectSource.skins[0].id,
    state: projectRuntime.runtime.snapshot()[0],
  };
  const boundRuntime = loadProjectAnimationBinding(
    project.root,
    sceneBinding,
    projectSource.skins[0].meshResourceId,
    inspectorExecutable,
  );
  assert.deepEqual(
    boundRuntime.sample(30).skin,
    projectRuntime.runtime.sample('animation-instance:project', 30).skins[0],
  );
  assert.throws(
    () =>
      loadProjectAnimationBinding(
        project.root,
        sceneBinding,
        'mesh:wrong',
        inspectorExecutable,
      ),
    /does not target/,
  );
  const reloadArgs = {
    ...queryArgs,
    sourcePath: (inspected as { animationPath: string }).animationPath,
    expectedSourceHash: createHash('sha256')
      .update(JSON.stringify(projectSource))
      .digest('hex'),
  };
  // Use the persisted bytes (formatting is part of the resource revision).
  reloadArgs.expectedSourceHash = createHash('sha256')
    .update(readFileSync(resolve(project.root, reloadArgs.sourcePath)))
    .digest('hex');
  const reloadedRuntime = loadProjectAnimationRuntime(
    project.root,
    reloadArgs,
    inspectorExecutable,
  );
  assert.equal(reloadedRuntime.revision, projectRuntime.revision);
  for (const state of JSON.parse(
    JSON.stringify(projectRuntime.runtime.snapshot()),
  ))
    reloadedRuntime.runtime.add(state);
  assert.deepEqual(
    reloadedRuntime.runtime.sample('animation-instance:project', 30),
    projectRuntime.runtime.sample('animation-instance:project', 30),
  );
  assert.throws(() =>
    loadProjectAnimationRuntime(
      project.root,
      {
        ...reloadArgs,
        expectedSourceHash: '0'.repeat(64),
      },
      inspectorExecutable,
    ),
  );
  const reimportArgs = { ...args, ...queryArgs };
  const unchanged = registry.execute(
    'animation.import.preview_reimport',
    reimportArgs,
  ).data as {
    status: string;
    changedIds: string[];
    retainedIds: string[];
    canApply: boolean;
  };
  assert.equal(unchanged.status, 'identity-matched');
  assert.equal(unchanged.canApply, false);
  assert.deepEqual(unchanged.changedIds, []);
  assert(unchanged.retainedIds.length > 0);
  const liveSourcePath = resolve(
    project.root,
    (inspected as { animationPath: string }).animationPath,
  );
  const liveOriginal = readFileSync(liveSourcePath);
  const modelEditPath = resolve(
    project.root,
    (inspected as { modelPath: string }).modelPath,
  );
  const modelOriginal = readFileSync(modelEditPath);
  const modelEdited = JSON.parse(modelOriginal.toString('utf8'));
  modelEdited.materials[0].baseColor = [0.7, 0.1, 0.2, 1];
  writeFileSync(modelEditPath, JSON.stringify(modelEdited));
  const modelPreserved = callImportMcp<{
    modelMerge: { model: { materials: { baseColor: number[] }[] } };
  }>(project.root, 'animation.import.preview_reimport', reimportArgs);
  assert.deepEqual(
    modelPreserved.modelMerge.model.materials[0].baseColor,
    [0.7, 0.1, 0.2, 1],
  );
  assert.equal(
    readFileSync(modelEditPath, 'utf8'),
    JSON.stringify(modelEdited),
  );
  writeFileSync(modelEditPath, modelOriginal);
  const liveEdited = JSON.parse(liveOriginal.toString('utf8'));
  liveEdited.clips[0].durationTicks += 30;
  writeFileSync(liveSourcePath, JSON.stringify(liveEdited));
  const preserving = callImportMcp<{
    liveMerge: {
      source: { clips: { durationTicks: number }[] };
      conflicts: unknown[];
    };
  }>(project.root, 'animation.import.preview_reimport', reimportArgs);
  assert.equal(
    preserving.liveMerge.source.clips[0].durationTicks,
    liveEdited.clips[0].durationTicks,
  );
  assert.deepEqual(preserving.liveMerge.conflicts, []);
  assert.equal(
    readFileSync(liveSourcePath, 'utf8'),
    JSON.stringify(liveEdited),
  );
  writeFileSync(liveSourcePath, liveOriginal);
  assert.deepEqual(
    callImportMcp(
      project.root,
      'animation.import.preview_reimport',
      reimportArgs,
    ),
    JSON.parse(JSON.stringify(unchanged)),
  );
  const revisedDocument = structuredClone(textured);
  const noClips = structuredClone(textured);
  delete (noClips as { animations?: unknown }).animations;
  const removedClipBytes = glb(noClips);
  const removedClipId = JSON.parse(liveOriginal.toString('utf8')).clips[0].id;
  writeFileSync(
    resolve(project.root, 'animations/playback.instance.json'),
    JSON.stringify({ clipId: removedClipId }),
  );
  writeFileSync(resolve(project.root, 'source.glb'), removedClipBytes);
  const removedPreview = callImportMcp<{
    removedReferences: {
      complete: boolean;
      references: { id: string; path: string }[];
    };
  }>(project.root, 'animation.import.preview_reimport', {
    ...reimportArgs,
    expectedSourceHash: createHash('sha256')
      .update(removedClipBytes)
      .digest('hex'),
  });
  assert(removedPreview.removedReferences.complete);
  assert(
    removedPreview.removedReferences.references.some(
      (reference) =>
        reference.id === removedClipId &&
        reference.path === 'animations/playback.instance.json',
    ),
  );
  revisedDocument.nodes[0] = {
    ...revisedDocument.nodes[0],
    translation: [2.5, 0, 0],
  };
  const revisedGlb = glb(revisedDocument);
  writeFileSync(resolve(project.root, 'source.glb'), revisedGlb);
  const revisedArgs = {
    ...reimportArgs,
    expectedSourceHash: createHash('sha256').update(revisedGlb).digest('hex'),
  };
  const conflicted = registry.execute(
    'animation.import.preview_reimport',
    revisedArgs,
  ).data as {
    status: string;
    identity: { conflicts: { sourceKey: string; previousIds: string[] }[] };
  };
  assert.equal(conflicted.status, 'conflict');
  assert(conflicted.identity.conflicts.length > 0);
  const resolutions = conflicted.identity.conflicts.map((item) => ({
    sourceKey: item.sourceKey,
    previousId: item.previousIds[0],
  }));
  const resolved = registry.execute('animation.import.preview_reimport', {
    ...revisedArgs,
    resolutions,
  }).data as { status: string; changedIds: string[] };
  assert.equal(resolved.status, 'identity-matched');
  assert(resolved.changedIds.length > 0);
  const beforeLocalModelEditManifest = readFileSync(manifestPath);
  const customImage = modelPng(2, 170);
  const customImagePath = 'assets/images/user-texture.png';
  writeFileSync(resolve(project.root, customImagePath), customImage);
  const customMaterialPath = 'assets/materials/user-animation.material.json';
  const customMaterial = Buffer.from(
    JSON.stringify({
      schemaVersion: '1.0.0',
      materialId: 'material:user-animation',
      name: 'Retained animation material',
      baseColor: [0.2, 0.7, 0.8, 1],
      baseColorTexture: { resourceId: 'image:user-texture' },
    }),
  );
  mkdirSync(resolve(project.root, 'assets/materials'), { recursive: true });
  writeFileSync(resolve(project.root, customMaterialPath), customMaterial);
  delete modelEdited.materials[0].baseColorTexture;
  modelEdited.materials[0].sourceMaterialId = 'material:user-animation';
  writeFileSync(modelEditPath, JSON.stringify(modelEdited));
  const editedManifest = JSON.parse(
    beforeLocalModelEditManifest.toString('utf8'),
  );
  editedManifest.assets.push({
    id: 'material:user-animation',
    kind: 'material',
    status: 'ready',
    path: customMaterialPath,
    mime: 'application/json',
    bytes: customMaterial.length,
    sha256: createHash('sha256').update(customMaterial).digest('hex'),
  });
  editedManifest.assets.push({
    id: 'image:user-texture',
    kind: 'image',
    status: 'ready',
    path: customImagePath,
    mime: 'image/png',
    bytes: customImage.length,
    sha256: createHash('sha256').update(customImage).digest('hex'),
    width: 2,
    height: 2,
  });
  editedManifest.assets.find(
    (asset: { id: string }) => asset.id === args.resourceId,
  ).source.sourceHash = createHash('sha256')
    .update(JSON.stringify(modelEdited))
    .digest('hex');
  writeFileSync(manifestPath, JSON.stringify(editedManifest));
  const reimportReport = registry.execute('animation.import.preview_reimport', {
    ...revisedArgs,
    resolutions,
  }).data as { liveSource: { hash: string }; liveModel: { hash: string } };
  const reimportInput = {
    ...revisedArgs,
    resolutions,
    expectedLiveSourceHash: reimportReport.liveSource.hash,
    expectedLiveModelHash: reimportReport.liveModel.hash,
    expectedManifestHash: createHash('sha256')
      .update(readFileSync(manifestPath))
      .digest('hex'),
  };
  const reimportBaseline = readFileSync(manifestPath);
  const reimportProposal = callImportMcp<{ id: string; proposalHash: string }>(
    project.root,
    'change.propose',
    {
      summary: 'Update animation preserving semantic identities',
      operations: [
        { command: 'animation.import.reimport', input: reimportInput },
      ],
    },
  );
  assert.deepEqual(readFileSync(manifestPath), reimportBaseline);
  writeFileSync(
    resolve(project.root, customMaterialPath),
    Buffer.from(customMaterial.toString().replace('Retained', 'Changed')),
  );
  assert.throws(() =>
    changes.applyFromCodexToolCall(
      reimportProposal.id,
      reimportProposal.proposalHash,
    ),
  );
  assert.deepEqual(readFileSync(manifestPath), reimportBaseline);
  writeFileSync(resolve(project.root, customMaterialPath), customMaterial);
  writeFileSync(resolve(project.root, customImagePath), modelPng(2, 171));
  assert.throws(() =>
    changes.applyFromCodexToolCall(
      reimportProposal.id,
      reimportProposal.proposalHash,
    ),
  );
  assert.deepEqual(readFileSync(manifestPath), reimportBaseline);
  writeFileSync(resolve(project.root, customImagePath), customImage);
  changes.applyFromCodexToolCall(
    reimportProposal.id,
    reimportProposal.proposalHash,
  );
  assert.deepEqual(
    JSON.parse(readFileSync(modelEditPath, 'utf8')).materials[0].baseColor,
    modelEdited.materials[0].baseColor,
  );
  assert.equal(
    JSON.parse(readFileSync(modelEditPath, 'utf8')).materials[0]
      .sourceMaterialId,
    'material:user-animation',
  );
  const updatedManifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  const updatedAsset = updatedManifest.assets.find(
    (asset: { id: string }) => asset.id === args.resourceId,
  );
  assert(
    readFileSync(resolve(project.root, updatedAsset.path)).includes(
      customImage,
    ),
    'Published geometry GLB must embed the retained user texture bytes.',
  );
  const updatedSettings = JSON.parse(
    readFileSync(resolve(project.root, updatedAsset.importSettings), 'utf8'),
  );
  assert.deepEqual(updatedSettings.materialDependencies, [
    {
      resourceId: 'material:user-animation',
      path: customMaterialPath,
      sha256: createHash('sha256').update(customMaterial).digest('hex'),
    },
  ]);
  const reopenedResource = new ModelResourceService(
    project.root,
    inspectorExecutable,
  ).query({
    path: (inspected as { modelPath: string }).modelPath,
    resourceId: args.resourceId,
  });
  assert.equal(
    reopenedResource.status,
    'ready',
    JSON.stringify(reopenedResource.diagnostics),
  );
  const rebound = loadProjectAnimationBinding(
    project.root,
    sceneBinding,
    args.resourceId,
    inspectorExecutable,
  );
  rebound.sample(30);
  rebound.assertCurrent();
  assert.deepEqual(
    readFileSync(resolve(project.root, customMaterialPath)),
    customMaterial,
  );
  assert(
    updatedSettings.textureDependencies.some(
      (texture: { resourceId: string }) =>
        texture.resourceId === 'image:user-texture',
    ),
  );
  assert.deepEqual(
    readFileSync(resolve(project.root, customImagePath)),
    customImage,
  );
  const updatedDescriptorPath = resolve(
    project.root,
    importReport.descriptorPath,
  );
  const updatedDescriptorHash = createHash('sha256')
    .update(readFileSync(updatedDescriptorPath))
    .digest('hex');
  assert.notEqual(updatedDescriptorHash, importReport.descriptorHash);
  callImportMcp(project.root, 'animation.import.query', {
    descriptorPath: importReport.descriptorPath,
    expectedDescriptorHash: updatedDescriptorHash,
  });
  const undoReimport = await changes.proposeRollback({
    id: reimportProposal.id,
    expectedProposalHash: reimportProposal.proposalHash,
    summary: 'Restore first-import baseline',
  });
  changes.applyFromCodexToolCall(undoReimport.id, undoReimport.proposalHash);
  assert.deepEqual(readFileSync(manifestPath), reimportBaseline);
  assert.deepEqual(
    readFileSync(resolve(project.root, customMaterialPath)),
    customMaterial,
  );
  assert.equal(
    createHash('sha256')
      .update(readFileSync(updatedDescriptorPath))
      .digest('hex'),
    importReport.descriptorHash,
  );
  assert.equal(
    readFileSync(modelEditPath, 'utf8'),
    JSON.stringify(modelEdited),
  );
  writeFileSync(modelEditPath, modelOriginal);
  writeFileSync(manifestPath, beforeLocalModelEditManifest);
  writeFileSync(resolve(project.root, 'source.glb'), transactionBytes);
  assert.deepEqual(
    callImportMcp(project.root, 'animation.import.query', queryArgs),
    JSON.parse(JSON.stringify(reopened)),
  );
  assert.throws(() =>
    registry.execute('animation.import.query', {
      ...queryArgs,
      expectedDescriptorHash: '0'.repeat(64),
    }),
  );
  const snapshotDescriptor = JSON.parse(
    readFileSync(resolve(project.root, importReport.descriptorPath), 'utf8'),
  );
  const ownedImagePath = resolve(
    project.root,
    snapshotDescriptor.dependencies[0].path,
  );
  const ownedImage = readFileSync(ownedImagePath);
  writeFileSync(ownedImagePath, modelPng(2, 100));
  callImportMcp(project.root, 'animation.import.query', queryArgs, {
    expectError: true,
  });
  writeFileSync(ownedImagePath, ownedImage);
  const descriptorFile = resolve(project.root, importReport.descriptorPath);
  const descriptorOriginal = readFileSync(descriptorFile);
  const derivedFile = resolve(project.root, snapshotDescriptor.animation.path);
  const derivedOriginal = readFileSync(derivedFile);
  const changedDerived = JSON.parse(derivedOriginal.toString('utf8'));
  changedDerived.nodes[0].name = 'Tampered derived source';
  const derivedBytes = Buffer.from(
    `${JSON.stringify(changedDerived, null, 2)}\n`,
  );
  writeFileSync(derivedFile, derivedBytes);
  snapshotDescriptor.animation.bytes = derivedBytes.length;
  snapshotDescriptor.animation.sha256 = createHash('sha256')
    .update(derivedBytes)
    .digest('hex');
  const changedDescriptor = Buffer.from(
    `${JSON.stringify(snapshotDescriptor, null, 2)}\n`,
  );
  writeFileSync(descriptorFile, changedDescriptor);
  assert.throws(() =>
    registry.execute('animation.import.query', {
      ...queryArgs,
      expectedDescriptorHash: createHash('sha256')
        .update(changedDescriptor)
        .digest('hex'),
    }),
  );
  writeFileSync(derivedFile, derivedOriginal);
  writeFileSync(descriptorFile, descriptorOriginal);
  assert(inspected);
  const rollback = await changes.proposeRollback({
    id: proposal.id,
    expectedProposalHash: proposal.proposalHash,
    summary: 'Restore import transaction baseline',
  });
  changes.applyFromCodexToolCall(rollback.id, rollback.proposalHash);
  assert.deepEqual(readFileSync(manifestPath), before);
  assert.deepEqual(
    readFileSync(resolve(project.root, 'source.glb')),
    Buffer.from(transactionBytes),
  );
} finally {
  registry.dispose();
}
console.log(`PASS animation import transaction: ${transactionDirectory}`);
const initialManifest = Buffer.from(
  JSON.stringify({
    schemaVersion: '1.0.0',
    assets: [{ id: 'audio:unrelated', kind: 'audio', status: 'pending' }],
  }),
);
const resourcePlan = planAnimationResourceCreate(
  {
    ...automaticInput,
    modelId: 'model:auto',
    name: 'Registered animation model',
  },
  (path) => (path === 'assets/asset-manifest.json' ? initialManifest : null),
);
assert.equal(resourcePlan.status, 'prepared');
if (resourcePlan.status !== 'prepared')
  throw new Error('Expected complete first-import candidate');
assert.equal(resourcePlan.dependencies.meshes.length, 1);
assert.equal(resourcePlan.dependencies.meshes[0].vertexCount, 3);
assert.ok(
  resourcePlan.files.some((file) => file.path === resourcePlan.animationPath),
);
const candidateManifest = JSON.parse(
  resourcePlan.files
    .find((file) => file.path === 'assets/asset-manifest.json')!
    .after.toString('utf8'),
);
assert.equal(candidateManifest.assets.length, 2);
assert.equal(candidateManifest.assets[0].id, 'audio:unrelated');
assert.equal(
  resourcePlan.files
    .find((file) => file.path === resourcePlan.asset.path)!
    .after.readUInt32LE(0),
  0x46546c67,
);
assert.equal(
  JSON.parse(initialManifest.toString('utf8')).assets.length,
  1,
  'Planning must not mutate the current manifest.',
);
const occupied = new Map(
  resourcePlan.files.map((file) => [file.path, file.after]),
);
assert.throws(() =>
  planAnimationResourceCreate(
    { ...automaticInput, modelId: 'model:auto', name: 'Duplicate import' },
    (path) => occupied.get(path) ?? null,
  ),
);
const snapshot = prepareAnimationImportSnapshot(automaticInput);
assert.ok(snapshot.bundle);
verifyAnimationImportSnapshot(snapshot.bundle, snapshot.bundle.descriptorHash);
assert.deepEqual(
  snapshot.bundle.files.find((file) => file.path.endsWith('/source.glb'))!
    .content,
  automaticInput.bytes,
);
assert.equal(snapshot.bundle.files.length, 4);
const originalByte = snapshot.bundle.files[0].content[0];
snapshot.bundle.files[0].content[0] ^= 255;
assert.throws(() =>
  verifyAnimationImportSnapshot(
    snapshot.bundle!,
    snapshot.bundle!.descriptorHash,
  ),
);
snapshot.bundle.files[0].content[0] = originalByte;
verifyAnimationImportSnapshot(snapshot.bundle, snapshot.bundle.descriptorHash);
assert.equal(
  automaticInput.bytes[0],
  originalByte,
  'Prepared bytes must not alias the selected source.',
);
const savedDescriptor = JSON.parse(
  snapshot.bundle.files
    .find((file) => file.path === snapshot.bundle!.descriptorPath)!
    .content.toString('utf8'),
);
assert.equal(savedDescriptor.kind, 'animation-import-snapshot');
const snapshotRoot = mkdtempSync(resolve('artifacts', 'p48-snapshot-'));
for (const file of snapshot.bundle.files) {
  const path = resolve(snapshotRoot, file.path);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, file.content);
}
const reopenedBundle = {
  ...snapshot.bundle,
  files: snapshot.bundle.files.map((file) => ({
    ...file,
    content: readFileSync(resolve(snapshotRoot, file.path)),
  })),
};
verifyAnimationImportSnapshot(reopenedBundle, snapshot.bundle.descriptorHash);
const replay = planAnimationGlb({
  ...automaticInput,
  bytes: readFileSync(
    resolve(snapshotRoot, snapshot.bundle.descriptor.source.path),
  ),
  previous: JSON.parse(
    readFileSync(
      resolve(snapshotRoot, snapshot.bundle.descriptor.mapping.path),
      'utf8',
    ),
  ),
});
assert.deepEqual(replay.result?.source, snapshot.plan.result!.source);
console.log(
  `PASS isolated snapshot file persistence and reconstruction: ${snapshotRoot}`,
);
assert.ok(automatic.result);
const editableModel = planAnimationModel({
  imported: automatic.result,
  modelId: 'model:auto',
  name: 'Analytic animated model',
});
assert.ok(editableModel.model);
assert.equal(
  buildModelGeometry(JSON.stringify(editableModel.model)).triangleCount,
  1,
);
assert.deepEqual(editableModel.model.materials[0].pbr, {
  metallic: 1,
  roughness: 1,
});
const curvedNormals = structuredClone(automatic.result);
curvedNormals.renderMeshes.get(
  curvedNormals.source.skins[0].id,
)!.geometry.normals = [0, 1, 0, 0, 1, 0, 0, 1, 0];
curvedNormals.renderMeshes.get(
  curvedNormals.source.skins[0].id,
)!.geometry.conversions = [];
const preservedNormals = planAnimationModel({
  imported: curvedNormals,
  modelId: 'model:curved',
  name: 'Preserve normals',
});
assert.ok(preservedNormals.model);
assert.deepEqual(
  buildModelGeometry(JSON.stringify(preservedNormals.model)).meshes[0].normals,
  [0, 1, 0, 0, 1, 0, 0, 1, 0],
);
assert.deepEqual(editableModel.limitations, []);
assert.equal(
  editableModel.model.parts[0].id,
  automatic.result.source.skins[0].meshPartId,
);
assert.equal(editableModel.model.parts[0].geometry.kind, 'controlMesh');
const texturedModel = planAnimationModel({
  imported: textureResult,
  modelId: 'model:textured',
  name: 'Textured animated model',
});
assert.ok(texturedModel.model);
assert.deepEqual(texturedModel.limitations, []);
assert.equal(texturedModel.imageResources.length, 1);
assert.equal(
  texturedModel.model.materials[0].baseColorTexture!.resourceId,
  texturedModel.imageResources[0].asset.id,
);
assert.deepEqual(texturedModel.imageResources[0].content, png);
assert.equal(
  buildModelGeometry(JSON.stringify(texturedModel.model)).triangleCount,
  1,
);
const staleImage = structuredClone(textureResult);
staleImage.images[0].bytes[0] ^= 255;
assert.throws(() =>
  planAnimationModel({
    imported: staleImage,
    modelId: 'model:stale',
    name: 'Stale image',
  }),
);
const wrapped = structuredClone(textureResult);
wrapped.renderMeshes.get(
  'skin:test',
)!.material.baseColorTexture!.sampler.wrapS = 33071;
const wrappedModel = planAnimationModel({
    imported: wrapped,
    modelId: 'model:wrapped',
    name: 'Preserve sampler',
  });
assert.deepEqual(wrappedModel.limitations, []);
assert.ok(wrappedModel.model);
assert.equal(wrappedModel.model?.schemaVersion, '1.2.0');
assert.deepEqual(wrappedModel.model.materials[0].baseColorTexture?.sampler,
  wrapped.renderMeshes.get('skin:test')!.material.baseColorTexture!.sampler);
// The previous authoring contract still cannot persist this texture sampler.
assert.throws(() => parseModelRecipe(JSON.stringify({ ...wrappedModel.model,
  schemaVersion: '1.1.0', generatorVersion: 'forgepilot-static-2' })),
  (error: unknown) => error instanceof ModelDocumentError && error.diagnostic.code === 'MODEL_UNKNOWN_FIELD');
assert.ok(automatic.identity.mapping);
assert.ok(
  !JSON.stringify(automatic.result.source).includes('import-temporary'),
);
assert.equal(automatic.result.source.skins[0].meshResourceId, 'model:auto');
assert.deepEqual(
  planAnimationGlb({ ...automaticInput, previous: automatic.identity.mapping }),
  automatic,
);
const autoSkin = automatic.result.source.skins[0];
const autoSample = sampleAnimationClip(
  automatic.result.source,
  automatic.result.source.clips[0].id,
  30,
  60,
);
const autoPositions = skinAnimationPositions(
  automatic.result.source,
  autoSkin.id,
  automatic.result.positions.get(autoSkin.id)!,
  new Map(autoSample.poses.map((entry) => [entry.id, entry.pose])),
);
assert.deepEqual(autoPositions.get(autoSkin.vertices[0].vertexId), [5.5, 0, 0]);
assert.ok(plan.result);
assert.ok(plan.identity.mapping);
assert.deepEqual(
  planAnimationGlb({
    ...input,
    importId: 'import:analytic',
    previous: plan.identity.mapping,
  }),
  plan,
);
assert.ok(!JSON.stringify(plan.result.source).includes('import-temporary'));
const reorderedNodes = structuredClone(document);
reorderedNodes.nodes.reverse();
reorderedNodes.skins[0].joints = [1];
reorderedNodes.animations[0].channels[0].target.node = 1;
const autoReordered = planAnimationGlb({
  ...automaticInput,
  previous: automatic.identity.mapping,
  bytes: glb(reorderedNodes),
});
assert.ok(autoReordered.result);
assert.equal(autoReordered.result.source.skins[0].id, autoSkin.id);
assert.equal(
  autoReordered.result.source.skins[0].meshPartId,
  autoSkin.meshPartId,
);
assert.deepEqual(
  autoReordered.result.source.skins[0].vertices,
  autoSkin.vertices,
);
assert.throws(() =>
  planAnimationGlb({ ...automaticInput, parts: input.parts }),
);
const reorderedPlan = planAnimationGlb({
  ...input,
  importId: 'import:analytic',
  previous: plan.identity.mapping,
  bytes: glb(reorderedNodes),
  parts: [{ ...input.parts[0], nodeIndex: 0 }],
});
assert.ok(reorderedPlan.result);
assert.equal(
  reorderedPlan.result.source.nodes[1].id,
  plan.result.source.nodes[0].id,
);
assert.equal(
  reorderedPlan.result.source.skeletons[0].id,
  plan.result.source.skeletons[0].id,
);
assert.equal(
  reorderedPlan.result.source.clips[0].id,
  plan.result.source.clips[0].id,
);
const changedNode = structuredClone(document);
changedNode.nodes[0].translation = [3, 0, 0];
const conflictingPlan = planAnimationGlb({
  ...input,
  importId: 'import:analytic',
  previous: plan.identity.mapping,
  bytes: glb(changedNode),
});
assert.equal(conflictingPlan.result, null);
assert.ok(conflictingPlan.identity.conflicts.length > 0);
assert.equal(result.source.schemaVersion, '1.1.0');
const editable = animationControlMesh(
  'part:triangle',
  result.positions.get('skin:test')!,
  result.triangles.get('skin:test')!,
);
assert.equal(editable.vertices.length, 3);
assert.equal(editable.edges.length, 3);
assert.equal(editable.faces.length, 1);
assert.deepEqual(
  editable.vertices.map((vertex) => vertex.id),
  input.parts[0].vertexIds,
);
const rotated = animationControlMesh(
  'part:triangle',
  result.positions.get('skin:test')!,
  [['vertex:b', 'vertex:c', 'vertex:a']],
);
assert.deepEqual(rotated, editable);
assert.throws(() =>
  animationControlMesh('part:triangle', result.positions.get('skin:test')!, [
    ['vertex:a', 'vertex:a', 'vertex:c'],
  ]),
);
assert.deepEqual(result.triangles.get('skin:test'), [
  ['vertex:a', 'vertex:b', 'vertex:c'],
]);
const indexed = structuredClone(document);
const indexView = indexed.bufferViews.length;
indexed.bufferViews.push({
  buffer: 0,
  byteOffset: bin.length - 4,
  byteLength: 3,
});
const indexAccessor = indexed.accessors.length;
indexed.accessors.push({
  bufferView: indexView,
  componentType: 5121,
  type: 'SCALAR',
  count: 3,
});
Object.assign(indexed.meshes[0].primitives[0], { indices: indexAccessor });
assert.deepEqual(
  importAnimationGlb({ ...input, bytes: glb(indexed) }).triangles.get(
    'skin:test',
  ),
  [['vertex:c', 'vertex:b', 'vertex:a']],
);
const invalidIndices = structuredClone(indexed);
const rendered = importAnimationGlb({
  ...input,
  bytes: glb(indexed),
}).renderMeshes.get('skin:test')!;
assert.deepEqual(rendered.sourceVertexIds, [
  'vertex:c',
  'vertex:b',
  'vertex:a',
]);
assert.equal(rendered.geometry.normals!.length, 9);
assert.deepEqual(rendered.geometry.indices, [0, 1, 2]);
assert.ok(result.conversions.includes('skin:test:GENERATED_FLAT_NORMALS'));
assert.throws(() => importAnimationGlb({ ...input, missingNormals: 'reject' }));
const painted = {
  ...structuredClone(document),
  materials: [
    {
      pbrMetallicRoughness: {
        baseColorFactor: [0.2, 0.3, 0.4, 1],
        metallicFactor: 0.7,
        roughnessFactor: 0.4,
      },
    },
  ],
};
Object.assign(painted.meshes[0].primitives[0], { material: 0 });
assert.deepEqual(
  importAnimationGlb({ ...input, bytes: glb(painted) }).renderMeshes.get(
    'skin:test',
  )!.material.baseColor,
  [0.2, 0.3, 0.4, 1],
);
const badMaterial = structuredClone(painted);
badMaterial.materials[0].pbrMetallicRoughness.metallicFactor = 2;
assert.throws(() => importAnimationGlb({ ...input, bytes: glb(badMaterial) }));
const badNormals = structuredClone(document);
Object.assign(badNormals.meshes[0].primitives[0].attributes, {
  NORMAL: position,
});
assert.throws(() => importAnimationGlb({ ...input, bytes: glb(badNormals) }));
invalidIndices.accessors[indexAccessor].count = 2;
assert.throws(() =>
  importAnimationGlb({ ...input, bytes: glb(invalidIndices) }),
);
const savedIndex = bin[bin.length - 4];
bin[bin.length - 4] = 3;
assert.throws(() => importAnimationGlb({ ...input, bytes: glb(indexed) }));
bin[bin.length - 4] = savedIndex;
assert.equal(result.source.clips[0].tracks.length, 2);
assert.equal(result.bindingDiagnostics[0].defaultPoseMismatchBoneIds.length, 1);
for (const [tick, expected] of [
  [0, 4],
  [30, 5.5],
  [60, 7],
]) {
  const sample = sampleAnimationClip(result.source, 'clip:move', tick, 60);
  const poses = new Map(sample.poses.map((entry) => [entry.id, entry.pose]));
  const deformed = skinAnimationPositions(
    result.source,
    'skin:test',
    result.positions.get('skin:test')!,
    poses,
  );
  assert.deepEqual(
    deformed.get('vertex:a'),
    [expected, 0, 0],
    'Mesh node translation must not be added to skin deformation.',
  );
  const reopened = parseAnimationSource(JSON.stringify(result.source));
  assert.deepEqual(
    skinAnimationPositions(
      reopened,
      'skin:test',
      result.positions.get('skin:test')!,
      poses,
    ),
    deformed,
  );
}
assert.deepEqual(importAnimationGlb(input), result);
assert.throws(() => importAnimationGlb({ ...input, parts: [] }));
assert.throws(() =>
  importAnimationGlb({ ...input, parts: [...input.parts, ...input.parts] }),
);
assert.throws(() =>
  importAnimationGlb({
    ...input,
    parts: [{ ...input.parts[0], vertexIds: ['vertex:missing'] }],
  }),
);
assert.throws(() =>
  importAnimationGlb({
    ...input,
    bytes: input.bytes.subarray(0, input.bytes.length - 1),
  }),
);
console.log(
  'PASS real GLB byte pipeline: hierarchy, joints, bindings, weights, clips, semantic source, analytic deformation at 0/30/60, ignored mesh-node transform, reopen and invalid mapping rejection.',
);
const gpuSamples = [];
const normalDocument = structuredClone(textured);
Object.assign(normalDocument.materials[0], {
  normalTexture: { index: 0, scale: 1 },
});
const normalImported = importAnimationGlb({
  ...texturedInput,
  bytes: glb(normalDocument),
});
assert(
  animationGlbGpu(normalImported, 'skin:test').conversions.includes(
    'GENERATED_MIKKTSPACE_TANGENTS',
  ),
);
for (const imported of [result, textureResult, normalImported])
  for (const tick of [0, 30, 60]) {
    const poses = new Map(
      sampleAnimationClip(imported.source, 'clip:move', tick, 60).poses.map(
        (entry) => [entry.id, entry.pose],
      ),
    );
    const adapted = animationGlbGpu(imported, 'skin:test', poses);
    assert.deepEqual(
      adapted.renderVertexIds,
      imported.triangles.get('skin:test')!.flat(),
    );
    const expected = skinAnimationPositions(
      imported.source,
      'skin:test',
      imported.positions.get('skin:test')!,
      poses,
    );
    gpuSamples.push({
      tick,
      vertexBytes: [...adapted.packet.vertexBytes],
      nativeBytes: [...adapted.packet.nativeBytes],
      paletteBytes: [...adapted.packet.paletteBytes],
      expected: adapted.renderVertexIds.map((id) => expected.get(id)),
    });
  }
const gpuDirectory = mkdtempSync(resolve('artifacts/p48-glb-gpu-'));
writeFileSync(
  resolve(gpuDirectory, 'packet.json'),
  JSON.stringify({ samples: gpuSamples }),
);
assert.throws(() => animationGlbGpu(result, 'skin:missing'));
console.log(`PASS imported GLB GPU packets: ${gpuDirectory}/packet.json`);
const runtime = new AnimationRuntime(result);
const instance = {
  schemaVersion: '1.0.0' as const,
  instanceId: 'animation-instance:first',
  animationId: result.source.animationId,
  clipId: 'clip:move',
  simulationTicksPerSecond: 60,
  anchorTick: 0,
  positionTick: 0,
  speed: { numerator: 1, denominator: 1 },
  playing: true,
  loop: true,
};
runtime.add(instance);
const editedRuntimeModel = planAnimationModel({
  imported: result,
  modelId: 'model:runtime-current',
  name: 'Current runtime mesh',
}).model!;
editedRuntimeModel.parts[0].transform.translation = [0.25, 0, 0];
const currentRuntime = new AnimationRuntime(result, {
  models: new Map([['model:test', JSON.stringify(editedRuntimeModel)]]),
});
currentRuntime.add(instance);
const currentPacket = currentRuntime.sample(instance.instanceId, 0).skins[0];
assert.equal(
  new DataView(currentPacket.vertexBytes.buffer).getFloat32(0, true),
  3.25,
);
assert.throws(() => new AnimationRuntime(result, { models: new Map() }));
runtime.add({ ...instance, instanceId: 'animation-instance:second' });
assert.throws(() => runtime.add(instance));
runtime.control('animation-instance:first', 30, { kind: 'pause' });
assert.equal(runtime.sample('animation-instance:first', 45).sourceTick, 30);
assert.equal(runtime.sample('animation-instance:second', 45).sourceTick, 45);
runtime.control('animation-instance:second', 45, {
  kind: 'speed',
  numerator: 2,
  denominator: 1,
});
assert.equal(runtime.sample('animation-instance:second', 60).sourceTick, 15);
runtime.control('animation-instance:first', 60, {
  kind: 'seek',
  positionTick: 10,
});
runtime.control('animation-instance:first', 60, { kind: 'play' });
assert.equal(runtime.sample('animation-instance:first', 70).sourceTick, 20);
const reopenedRuntime = new AnimationRuntime(result);
for (const state of runtime.snapshot()) reopenedRuntime.add(state);
assert.deepEqual(
  reopenedRuntime.sample('animation-instance:first', 70),
  runtime.sample('animation-instance:first', 70),
);
const runtimeSamples = [];
for (const [id, tick, sourceTick] of [
  ['animation-instance:first', 70, 20],
  ['animation-instance:second', 60, 15],
] as const) {
  const sampled = runtime.sample(id, tick),
    packet = sampled.skins[0];
  const poses = new Map(
    sampleAnimationClip(result.source, 'clip:move', sourceTick, 60).poses.map(
      (entry) => [entry.id, entry.pose],
    ),
  );
  const expected = skinAnimationPositions(
    result.source,
    'skin:test',
    result.positions.get('skin:test')!,
    poses,
  );
  runtimeSamples.push({
    tick,
    vertexBytes: [...packet.vertexBytes],
    nativeBytes: [...packet.nativeBytes],
    paletteBytes: [...packet.paletteBytes],
    expected: result.triangles
      .get('skin:test')!
      .flat()
      .map((id) => expected.get(id)),
  });
}
writeFileSync(
  resolve(gpuDirectory, 'instances.json'),
  JSON.stringify({ samples: runtimeSamples }),
);
const beforeInvalid = runtime.snapshot();
assert.throws(() =>
  runtime.control('animation-instance:first', 70, {
    kind: 'speed',
    numerator: 1,
    denominator: 0,
  }),
);
assert.deepEqual(runtime.snapshot(), beforeInvalid);
runtime.remove('animation-instance:first');
assert.throws(() => runtime.sample('animation-instance:first', 70));
assert.equal(runtime.sample('animation-instance:second', 60).sourceTick, 15);
runtime.clear();
assert.deepEqual(runtime.snapshot(), []);
console.log(
  `PASS independent animation runtime controls and reopen; GPU instances: ${gpuDirectory}/instances.json`,
);
