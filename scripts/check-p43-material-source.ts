import { evidenceRun } from './test-support/run-storage.mjs';
import assert from 'node:assert/strict';
import { Ajv2020 } from 'ajv/dist/2020.js';
import schema from '../schemas/model-recipe.schema.json' with { type: 'json' };
import materialSchema from '../schemas/material-source.schema.json' with { type: 'json' };
import { controlBustFixture } from './fixtures/control-bust.ts';
import { parseMaterialSource, resolveMaterialSources } from '../studio/model/material-source.ts';
import { buildModelArtifact } from '../studio/model/model-build.ts';
import { exportModelGlb } from '../studio/model/model-glb.ts';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { createHash } from 'node:crypto';
import { ProjectManager } from '../studio/project/project-manager.ts';
import { StudioCommandRegistry } from '../studio/workspace/studio-command-registry.ts';
import { StudioChangeSetService } from '../studio/workspace/changesets/index.ts';
import { ModelResourceService } from '../studio/model/model-resource-service.ts';
import { modelSourceHash } from '../studio/model/model-build.ts';
import { callImportMcp } from './fixtures/check-import-mcp-preview.ts';
import { loadProjectMaterialDependencies } from '../studio/model/project-material-dependencies.ts';
import { ModelBuildJobs } from '../studio/model/model-build-jobs.ts';
import { startModelBuild } from '../studio/model/model-build-executor.ts';
import { pathToFileURL } from 'node:url';
import { ModelDraftSession } from '../studio/model/model-draft-session.ts';
const material = {
  schemaVersion: '1.0.0',
  materialId: 'material:shared-cloth',
  name: 'Shared cloth',
  baseColor: [0.2, 0.3, 0.8, 1],
};
const source = JSON.stringify(material),
  documents = new Map([[material.materialId, source]]);
assert.equal(parseMaterialSource(source).materialId, material.materialId);
assert(new Ajv2020({ strict: false }).compile(materialSchema)(material));
const a = controlBustFixture(),
  b = controlBustFixture();
b.modelId = 'model:second';
b.materials[0].id = 'material:other-slot';
b.parts[0].materialId = 'material:other-slot';
for (const recipe of [a, b]) {
  recipe.materials[0].sourceMaterialId = material.materialId;
  assert(new Ajv2020({ strict: false }).compile(schema)(recipe));
  const text = JSON.stringify(recipe),
    artifact = buildModelArtifact(text, { materialSources: documents });
  assert.deepEqual(
    artifact.geometry.materials[0].baseColor,
    material.baseColor,
  );
  assert.equal(artifact.geometry.materials[0].id, recipe.materials[0].id);
  assert.throws(() => buildModelArtifact(text), /unavailable/);
  const changed = new Map([
    [
      material.materialId,
      JSON.stringify({ ...material, baseColor: [0.8, 0.2, 0.1, 1] }),
    ],
  ]);
  assert.notEqual(
    buildModelArtifact(text, { materialSources: changed }).artifactHash,
    artifact.artifactHash,
  );
  const glb = exportModelGlb(text, undefined, documents).bytes;
  const json = JSON.parse(
    glb.subarray(20, 20 + glb.readUInt32LE(12)).toString(),
  );
  assert.deepEqual(
    json.materials[0].pbrMetallicRoughness.baseColorFactor,
    material.baseColor,
  );
  assert.equal(recipe.materials[0].sourceMaterialId, material.materialId);
}
assert.throws(
  () =>
    resolveMaterialSources(
      a,
      new Map([
        [
          material.materialId,
          JSON.stringify({ ...material, materialId: 'material:wrong' }),
        ],
      ]),
    ),
  /identity/,
);
const sidedSources = new Map([
  [material.materialId, JSON.stringify({ ...material, doubleSided: true })],
]);
assert.equal(
  buildModelArtifact(JSON.stringify(a), { materialSources: sidedSources })
    .geometry.materials[0].doubleSided,
  true,
);
const sidedGlb = exportModelGlb(
  JSON.stringify(a),
  undefined,
  sidedSources,
).bytes;
assert.equal(
  JSON.parse(sidedGlb.subarray(20, 20 + sidedGlb.readUInt32LE(12)).toString())
    .materials[0].doubleSided,
  true,
);
assert.throws(() =>
  parseMaterialSource(JSON.stringify({ ...material, doubleSided: 'true' })),
);
assert.equal(
  parseMaterialSource(JSON.stringify({ ...material, alphaMode: 'BLEND' }))
    .alphaMode,
  'BLEND',
);
for (const bad of [
  { alphaMode: 'INVALID' },
  { alphaCutoff: 0.5 },
  { alphaMode: 'MASK', alphaCutoff: 2 },
])
  assert.throws(() =>
    parseMaterialSource(JSON.stringify({ ...material, ...bad })),
  );
const maskedSources = new Map([
  [
    material.materialId,
    JSON.stringify({
      ...material,
      alphaMode: 'MASK',
      alphaCutoff: 0.4,
      baseColor: [0.2, 0.3, 0.8, 0.25],
    }),
  ],
]);
const maskedGlb = exportModelGlb(
  JSON.stringify(a),
  undefined,
  maskedSources,
).bytes;
const maskedJson = JSON.parse(
  maskedGlb.subarray(20, 20 + maskedGlb.readUInt32LE(12)).toString(),
);
assert.equal(maskedJson.materials[0].alphaMode, 'MASK');
assert.equal(maskedJson.materials[0].alphaCutoff, 0.4);
const draftSource = JSON.stringify(a),
  draftSession = new ModelDraftSession();
const draftRequest = {
  path: 'models/shared.model.json',
  source: draftSource,
  sourceHash: modelSourceHash(draftSource),
  command: 'edit' as const,
  operations: [{ kind: 'model.rename', name: 'Draft shared' }],
  materialSources: documents,
};
const editedDraft = draftSession.transition(draftRequest);
assert.throws(
  () =>
    draftSession.transition({
      ...draftRequest,
      source: editedDraft.source,
      command: 'undo',
      materialSources: new Map(),
    }),
  /unavailable/,
);
assert.equal(
  draftSession.transition({
    ...draftRequest,
    source: editedDraft.source,
    command: 'undo',
  }).source,
  draftSource,
);
assert.equal(
  draftSession.transition({ ...draftRequest, command: 'redo' }).source,
  editedDraft.source,
);
assert.equal(
  new ModelDraftSession().transition({
    ...draftRequest,
    source: editedDraft.source,
    command: 'undo',
    checkpoint: editedDraft.checkpoint,
  }).source,
  draftSource,
);
for (const workerUrl of [
  undefined,
  ...(process.argv.includes('--bundled-worker')
    ? [pathToFileURL(resolve('dist/electron/model-worker/worker.js'))]
    : []),
]) {
  const artifact = await startModelBuild(JSON.stringify(a), {
    materialSources: documents,
    workerUrl,
  }).result;
  assert.equal(
    artifact.artifactHash,
    buildModelArtifact(JSON.stringify(a), { materialSources: documents })
      .artifactHash,
  );
}
for (const bad of [
  { ...material, schemaVersion: '2.0.0' },
  { ...material, unexpected: true },
  { ...material, baseColor: [-1, 0, 0, 1] },
])
  assert.throws(() => parseMaterialSource(JSON.stringify(bad)));
console.log(
  JSON.stringify({
    gate: 'P43 material source foundation',
    result: 'passed',
    sharedConsumers: 2,
    missingDependencyFails: true,
    slotIdentityPreserved: true,
    glbResolved: true,
    studioIntegration: false,
  }),
);
if (process.argv.includes('--integration')) {
  const evidence = evidenceRun('p43-material');
  mkdirSync(join(evidence, 'projects'));
  const manager = new ProjectManager({
    templateRoot: resolve('templates'),
    storageDirectory: join(evidence, 'settings'),
    engineVersion: '0.4.0-preview.1',
  });
  const { root } = manager.createProject({
    parentDirectory: join(evidence, 'projects'),
    directoryName: 'material',
    name: 'Shared material test',
    preset: 'empty-3d',
    initializeGit: false,
  });
  const player = resolve('target/debug/ai-game-player.exe'),
    kernelCliPath = resolve('target/debug/kernelctl.exe');
  const registry = new StudioCommandRegistry({
      projectRoot: root,
      kernelCliPath,
      playerExecutablePath: player,
    }),
    service = new ModelResourceService(root, player);
  const path = 'models/shared.model.json',
    materialPath = 'assets/materials/cloth.material.json',
    manifestPath = join(root, 'assets/asset-manifest.json');
  mkdirSync(join(root, 'assets/materials'), { recursive: true });
  mkdirSync(join(root, 'models'), { recursive: true });
  const install = (text: string) => {
    writeFileSync(join(root, materialPath), text);
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
    manifest.assets = manifest.assets.filter(
      (row: { id: string }) => row.id !== material.materialId,
    );
    manifest.assets.push({
      id: material.materialId,
      path: materialPath,
      kind: 'material',
      status: 'ready',
      mime: 'application/json',
      bytes: Buffer.byteLength(text),
      sha256: createHash('sha256').update(text).digest('hex'),
    });
    writeFileSync(manifestPath, JSON.stringify(manifest));
  };
  install(source);
  try {
    const candidateSource = JSON.stringify({
      ...material,
      baseColor: [0.1, 0.9, 0.2, 1],
    });
    const candidateManifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
    const candidateAsset = candidateManifest.assets.find(
      (row: { id: string }) => row.id === material.materialId,
    );
    candidateAsset.bytes = Buffer.byteLength(candidateSource);
    candidateAsset.sha256 = createHash('sha256')
      .update(candidateSource)
      .digest('hex');
    const candidateFiles = new Map<string, Buffer | null>([
      [materialPath, Buffer.from(candidateSource)],
      [
        'assets/asset-manifest.json',
        Buffer.from(JSON.stringify(candidateManifest)),
      ],
    ]);
    assert.equal(
      loadProjectMaterialDependencies(root, [a], candidateFiles).sources.get(
        material.materialId,
      ),
      candidateSource,
    );
    assert.throws(
      () =>
        loadProjectMaterialDependencies(
          root,
          [a],
          new Map([[materialPath, null]]),
        ),
      /deleted/,
    );
    assert.throws(
      () =>
        loadProjectMaterialDependencies(
          root,
          [a],
          new Map([[materialPath, Buffer.from(candidateSource)]]),
        ),
      /hash mismatch/,
    );
    registry.execute('model.create', {
      path,
      expectedSourceHash: null,
      recipe: a,
    });
    const sourceHash = modelSourceHash(readFileSync(join(root, path), 'utf8'));
    const jobs = new ModelBuildJobs(root);
    const build = jobs.start({
      path,
      expectedSourceHash: sourceHash,
      idempotencyKey: 'shared-blue',
    });
    assert.equal((await jobs.wait(build.id)).status, 'succeeded');
    const blueArtifact = jobs.artifact(build.id);
    assert.deepEqual(
      blueArtifact.geometry.materials[0].baseColor,
      material.baseColor,
    );
    const cached = jobs.start({
      path,
      expectedSourceHash: sourceHash,
      idempotencyKey: 'shared-blue-cached',
    });
    assert.equal((await jobs.wait(cached.id)).cacheHit, true);
    install(JSON.stringify({ ...material, baseColor: [1, 0, 0, 1] }));
    assert.throws(
      () => jobs.artifact(build.id),
      /Material dependencies changed/,
    );
    assert.throws(
      () =>
        jobs.start({
          path,
          expectedSourceHash: sourceHash,
          idempotencyKey: 'shared-blue',
        }),
      /another input/,
    );
    const red = jobs.start({
      path,
      expectedSourceHash: sourceHash,
      idempotencyKey: 'shared-red',
    });
    assert.equal((await jobs.wait(red.id)).status, 'succeeded');
    assert.notEqual(
      jobs.artifact(red.id).artifactHash,
      blueArtifact.artifactHash,
    );
    const raced = jobs.start({
      path,
      expectedSourceHash: sourceHash,
      idempotencyKey: 'shared-race',
    });
    install(source);
    const rejected = await jobs.wait(raced.id);
    assert.equal(rejected.status, 'failed');
    assert.equal(rejected.diagnostic?.code, 'MODEL_MATERIAL_CHANGED');
    const editInput = {
      path,
      expectedSourceHash: sourceHash,
      operations: [{ kind: 'model.rename', name: 'Shared edited' }],
    };
    for (const bundled of [false, true]) {
      const preview = callImportMcp<{
        files: { before: Array<{ path: string }> };
      }>(
        root,
        'model.preview',
        { command: 'model.edit', input: editInput },
        { bundled },
      );
      assert(preview.files.before.some((f) => f.path === materialPath));
      assert(
        preview.files.before.some(
          (f) => f.path === 'assets/asset-manifest.json',
        ),
      );
    }
    const editChanges = new StudioChangeSetService({
      projectRoot: root,
      kernelCliPath,
      registry,
    });
    const edit = await editChanges.propose({
      summary: 'Edit material-bound model',
      operations: [{ command: 'model.edit', input: editInput }],
    });
    editChanges.approve(edit.id);
    const originalManifest = readFileSync(manifestPath);
    install(JSON.stringify({ ...material, baseColor: [1, 0, 0, 1] }));
    assert.throws(() => editChanges.apply(edit.id));
    install(source);
    writeFileSync(manifestPath, originalManifest);
    const fresh = await editChanges.propose({
      summary: 'Edit material-bound model',
      operations: [{ command: 'model.edit', input: editInput }],
    });
    editChanges.approve(fresh.id);
    editChanges.apply(fresh.id);
    editChanges.rollback(fresh.id);
    assert.equal(
      modelSourceHash(readFileSync(join(root, path), 'utf8')),
      sourceHash,
    );
    const observe = async (prefix: string) => {
      const response = await registry.executeAsync('model.observe', {
        path,
        expectedSourceHash: sourceHash,
      });
      const images = (response.data as { images: Array<{ data: string }> })
        .images;
      images.forEach((image, i) =>
        writeFileSync(
          join(evidence, `${prefix}-${i}.png`),
          Buffer.from(image.data, 'base64'),
        ),
      );
      return images[0].data;
    };
    const before = await observe('blue');
    const resourceId = 'mesh:shared',
      query = service.query({ path, resourceId });
    assert(query.canPublish);
    assert('materialDependencies' in query);
    assert.equal(query.materialDependencies.length, 1);
    const changes = new StudioChangeSetService({
      projectRoot: root,
      kernelCliPath,
      registry,
    });
    const proposal = await changes.propose({
      summary: 'Publish shared material model',
      operations: [
        {
          command: 'model.resource.publish',
          input: {
            path,
            resourceId,
            expectedSourceHash: query.sourceHash,
            expectedManifestHash: query.manifestHash,
            expectedArtifactHash: query.artifactHash,
          },
        },
      ],
    });
    changes.approve(proposal.id);
    changes.apply(proposal.id);
    const published = service.query({ path, resourceId });
    assert.equal(
      published.status,
      'ready',
      JSON.stringify(published.diagnostics),
    );
    const publishedManifest = readFileSync(manifestPath);
    const prepared = service.prepareObservation(path, sourceHash);
    install(JSON.stringify({ ...material, baseColor: [0.8, 0.2, 0.1, 1] }));
    assert.throws(
      () => service.verifyObservationGuards(prepared.guards),
      /changed/,
    );
    const stale = service.query({ path, resourceId });
    assert.equal(stale.status, 'stale');
    assert(
      stale.diagnostics.some((d) => d.code === 'MODEL_RESOURCE_MATERIAL_STALE'),
    );
    const after = await observe('red');
    assert.notEqual(before, after);
    // Restore exact dependency and publication manifest bytes before journal rollback.
    install(source);
    writeFileSync(manifestPath, publishedManifest);
    changes.rollback(proposal.id);
    const sheet = structuredClone(a);
    sheet.modelId = 'model:back-sheet';
    sheet.parts = [
      {
        ...sheet.parts[0],
        geometry: { kind: 'plane', size: [2, 2] },
        transform: {
          translation: [0, 0, 0],
          rotation: [1, 0, 0, 0],
          scale: [1, 1, 1],
        },
      },
    ];
    registry.execute('model.create', {
      path: 'models/back-sheet.model.json',
      recipe: sheet,
      expectedSourceHash: null,
    });
    const sheetHash = modelSourceHash(
      readFileSync(join(root, 'models/back-sheet.model.json'), 'utf8'),
    );
    const sheetObserve = async (prefix: string) => {
      const response = await registry.executeAsync('model.observe', {
        path: 'models/back-sheet.model.json',
        expectedSourceHash: sheetHash,
      });
      const images = (response.data as { images: Array<{ data: string }> })
        .images;
      images.forEach((image, index) =>
        writeFileSync(
          join(evidence, `${prefix}-${index}.png`),
          Buffer.from(image.data, 'base64'),
        ),
      );
      return images.map((image) => image.data);
    };
    const single = await sheetObserve('single');
    install(JSON.stringify({ ...material, doubleSided: true }));
    const double = await sheetObserve('double');
    assert(single.some((image, index) => image !== double[index]));
    install(
      JSON.stringify({
        ...material,
        doubleSided: true,
        alphaMode: 'MASK',
        alphaCutoff: 0.5,
        baseColor: [0.2, 0.3, 0.8, 0.25],
      }),
    );
    const masked = await sheetObserve('mask-hidden');
    install(
      JSON.stringify({
        ...material,
        doubleSided: true,
        alphaMode: 'MASK',
        alphaCutoff: 0.5,
        baseColor: [0.2, 0.3, 0.8, 0.75],
      }),
    );
    const visible = await sheetObserve('mask-visible');
    assert(masked.some((image, index) => image !== visible[index]));
    console.log(
      JSON.stringify({
        gate: 'P43 material resource observation',
        result: 'passed',
        evidence,
        dependencyGuards: true,
        publishStaleness: true,
        copilotAuthored: false,
      }),
    );
  } finally {
    registry.dispose();
    manager.closeProject();
  }
}
