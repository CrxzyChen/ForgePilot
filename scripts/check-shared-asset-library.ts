import type { FileState } from '../studio/contracts/project-transaction.ts';
import {
  draftProjectAsset,
  publishProjectAsset,
  stageSharedAsset,
} from '../studio/asset-library/project-bridge.ts';
import assert from 'node:assert/strict';
import { deflateSync, crc32 } from 'node:zlib';
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import {
  SharedAssetStore,
  validateRelease,
} from '../studio/asset-library/store.ts';
import { hash, json } from '../studio/asset-library/files.ts';
import {
  planSharedAssetInstall,
  readSharedAssetLock,
} from '../studio/asset-library/project-install.ts';
import { ProjectManager } from '../studio/project/project-manager.ts';
import { StudioCommandRegistry } from '../studio/workspace/studio-command-registry.ts';
import { StudioChangeSetService } from '../studio/workspace/changesets/index.ts';
import { ModelResourceService } from '../studio/model/model-resource-service.ts';
import { MaterialAuthoringService } from '../studio/model/material-authoring-service.ts';

import type {
  SharedAssetRelease,
  SharedAssetSummary,
} from '../studio/contracts/shared-assets.ts';
import Ajv2020 from 'ajv/dist/2020.js';

const out = resolve(
  process.argv[2] ?? 'artifacts/shared-asset-library-check-' + Date.now(),
);
assert(!existsSync(out), 'Evidence output must be new.');
mkdirSync(join(out, 'projects'), { recursive: true });
const exe = resolve('target/debug/ai-game-player.exe'),
  kernel = resolve('target/debug/kernelctl.exe');
const cases: { id: string; status: 'PASS' }[] = [];
const pass = (id: string) => {
  cases.push({ id, status: 'PASS' });
  console.log('PASS', id);
};
const manager = new ProjectManager({
  templateRoot: resolve('templates'),
  storageDirectory: join(out, 'manager'),
  engineVersion: '0.4.0-preview.1',
});
function create(name: string) {
  const project = manager.createProject({
    parentDirectory: join(out, 'projects'),
    name,
    directoryName: name,
    preset: 'empty-3d',
    initializeGit: false,
  });
  manager.closeProject();
  return project.root;
}
const source = create('library-source'),
  target = create('library-target');
const applyFixture = (files: FileState[]) => {
  for (const file of files) {
    assert.notEqual(file.content, null);
    mkdirSync(dirname(join(source, file.path)), { recursive: true });
    writeFileSync(
      join(source, file.path),
      Buffer.from(file.content!, file.encoding ?? 'utf8'),
    );
  }
};
const chunk = (kind: string, data: Buffer) => {
  const head = Buffer.alloc(4);
  head.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(kind), data]),
    crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([head, body, crc]);
};
const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(2);
ihdr.writeUInt32BE(2, 4);
ihdr[8] = 8;
ihdr[9] = 6;
const pixels = Buffer.from([
  0, 255, 240, 210, 255, 220, 205, 180, 255, 0, 220, 205, 180, 255, 255, 240,
  210, 255,
]);
const png = Buffer.concat([
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
  chunk('IHDR', ihdr),
  chunk('IDAT', deflateSync(pixels)),
  chunk('IEND', Buffer.alloc(0)),
]);
mkdirSync(join(source, 'assets/textures'), { recursive: true });
writeFileSync(join(source, 'assets/textures/neutral.png'), png);
writeFileSync(
  join(source, 'assets/asset-manifest.json'),
  json({
    schemaVersion: '1.0.0',
    assets: [
      {
        id: 'texture:neutral',
        kind: 'image',
        path: 'assets/textures/neutral.png',
        mime: 'image/png',
        status: 'ready',
        bytes: png.length,
        sha256: hash(png),
        source: { type: 'test-fixture', license: 'test-only' },
      },
    ],
  }),
);
const materialService = new MaterialAuthoringService(source);
const material = {
  schemaVersion: '1.0.0',
  materialId: 'material:neutral',
  name: 'Neutral',
  baseColor: [0.8, 0.7, 0.6, 1],
  baseColorTexture: { resourceId: 'texture:neutral' },
};
applyFixture(
  materialService.mutate('material.create', {
    path: 'assets/materials/neutral.material.json',
    material,
    expectedSourceHash: null,
    expectedManifestHash: hash(
      readFileSync(join(source, 'assets/asset-manifest.json')),
    ),
  }).after,
);
mkdirSync(join(source, 'models'), { recursive: true });
writeFileSync(
  join(source, 'models/neutral.model.json'),
  json({
    schemaVersion: '1.1.0',
    generatorVersion: 'forgepilot-static-2',
    modelId: 'model:neutral',
    name: 'Neutral',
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
        id: 'part:cube',
        name: 'Cube',
        parentId: null,
        materialId: 'material:slot',
        geometry: { kind: 'box', size: [2, 2, 2] },
        transform: {
          translation: [0, 1, 0],
          rotation: [0, 0, 0, 1],
          scale: [1, 1, 1],
        },
      },
    ],
  }),
);
function publishModel() {
  const service = new ModelResourceService(source, exe),
    query = service.query({
      path: 'models/neutral.model.json',
      resourceId: 'mesh:neutral',
    });
  applyFixture(
    service.publish({
      path: 'models/neutral.model.json',
      resourceId: 'mesh:neutral',
      expectedSourceHash: query.sourceHash,
      expectedManifestHash: query.manifestHash,
      expectedArtifactHash: query.artifactHash,
    }).after,
  );
}
publishModel();
const store = SharedAssetStore.initialize(join(out, 'library'));
const release = (resourceId: string, name: string, assetId?: string) => {
  const draft = draftProjectAsset(
    store,
    source,
    {
      resourceId,
      name,
      tags: ['neutral'],
      note: 'Deterministic generic fixture',
      ...(assetId ? { assetId } : {}),
    },
    exe,
  );
  return { draft, saved: publishProjectAsset(store, source, draft.draftHash) };
};
const model = release('mesh:neutral', 'Neutral model');
assert.equal(
  store.read(model.saved.assetId, 1).release.content.assets.length,
  3,
);
pass('model-material-texture-closure');
const blobCount = readdirSync(join(out, 'library/blobs/sha256')).length;
release('material:neutral', 'Neutral material');
release('texture:neutral', 'Neutral texture');
assert.equal(readdirSync(join(out, 'library/blobs/sha256')).length, blobCount);
pass('independent-material-texture-and-blob-deduplication');
assert.throws(
  () => publishProjectAsset(store, source, model.draft.draftHash),
  /新版本/,
);
pass('published-version-cannot-be-overwritten');
const bad: SharedAssetRelease = structuredClone(model.draft.release);
bad.content.files[0].path = '../escaped';
assert.throws(() => validateRelease(bad));
pass('traversal-rejected');
const over = structuredClone(model.draft.release);
over.content.files[0].bytes = 257 * 1024 * 1024;
over.content.payloadBytes = over.content.files.reduce((n, f) => n + f.bytes, 0);
assert.throws(() => validateRelease(over));
pass('release-byte-budget-enforced');
const missing = structuredClone(model.draft.release);
missing.content.files = missing.content.files.filter(
  (f) => f.path !== missing.content.assets[0].path,
);
missing.content.payloadBytes = missing.content.files.reduce(
  (n, f) => n + f.bytes,
  0,
);
assert.throws(() => validateRelease(missing));
pass('missing-primary-payload-rejected');
const registry = new StudioCommandRegistry({
  projectRoot: target,
  kernelCliPath: kernel,
  playerExecutablePath: exe,
});
const changes = new StudioChangeSetService({
  projectRoot: target,
  kernelCliPath: kernel,
  registry,
  defaultReviewProtocol: 'changeset-review/2',
});
const receipts: unknown[] = [];
async function install(
  item: SharedAssetSummary,
  expectedInstalledHash: string | null,
) {
  const sourceRef = stageSharedAsset(
    store,
    target,
    item.assetId,
    item.revision,
    item.releaseHash,
  );
  const proposal = await changes.propose({
    summary: 'Install ' + item.name + ' r' + item.revision,
    operations: [
      {
        command: 'asset.library.install',
        input: { sourceRef, expectedInstalledHash },
      },
    ],
  });
  assert(proposal.files.length > 0);
  changes.approve(proposal.id);
  const applied = changes.apply(proposal.id);
  assert.equal(applied.status, 'applied');
  receipts.push({
    id: applied.id,
    proposalHash: applied.proposalHash,
    files: applied.files.map((f) => ({
      path: f.path,
      beforeHash: f.beforeHash,
      afterHash: f.afterHash,
    })),
  });
  return applied;
}
try {
  const sourceRef = stageSharedAsset(
    store,
    target,
    model.saved.assetId,
    1,
    model.saved.releaseHash,
  );
  assert.throws(
    () =>
      registry.execute('asset.library.install', {
        sourceRef,
        expectedInstalledHash: null,
      }),
    /ChangeSet/,
  );
  pass('ordinary-command-requires-changeset');
  await install(model.saved, null);
  const v1 = readSharedAssetLock(target).installations[0];
  assert.equal(v1.revision, 1);
  assert.equal(Object.keys(v1.assets).length, 3);
  assert.notEqual(v1.resourceId, 'mesh:neutral');
  assert.equal(
    JSON.parse(readFileSync(join(target, 'scripts/runtime.json'), 'utf8'))
      .resource_catalog,
    'assets/runtime-catalog.json',
  );
  pass('ordinary-changeset-import-remaps-and-admits-resources');
  const draft = draftProjectAsset(
    store,
    source,
    {
      resourceId: 'mesh:neutral',
      name: 'Neutral model',
      tags: [],
      note: 'stale check',
      assetId: model.saved.assetId,
    },
    exe,
  );
  const path = join(source, 'assets/materials/neutral.material.json'),
    original = readFileSync(path);
  writeFileSync(path, Buffer.concat([original, Buffer.from(' ')]));
  assert.throws(
    () => publishProjectAsset(store, source, draft.draftHash),
    /变化/,
  );
  writeFileSync(path, original);
  pass('changed-source-cannot-publish-reviewed-draft');
  const query = materialService.query({
    path: 'assets/materials/neutral.material.json',
  });
  applyFixture(
    materialService.mutate('material.edit', {
      path: 'assets/materials/neutral.material.json',
      material: { ...material, baseColor: [0.4, 0.65, 0.85, 1] },
      expectedSourceHash: query.sourceHash,
      expectedManifestHash: hash(
        readFileSync(join(source, 'assets/asset-manifest.json')),
      ),
    }).after,
  );
  assert.throws(
    () =>
      draftProjectAsset(
        store,
        source,
        { resourceId: 'mesh:neutral', name: 'Stale', tags: [], note: '' },
        exe,
      ),
    /发布/,
  );
  pass('stale-model-must-use-existing-publication');
  publishModel();
  const v2 = release(
    'mesh:neutral',
    'Neutral model',
    model.saved.assetId,
  ).saved;
  const v2ref = stageSharedAsset(store, target, v2.assetId, 2, v2.releaseHash);
  const edit = v1.files.find((f) => f.path.endsWith('.material.json'))!,
    editPath = join(target, edit.path),
    old = readFileSync(editPath);
  writeFileSync(editPath, Buffer.concat([old, Buffer.from(' ')]));
  assert.throws(
    () =>
      planSharedAssetInstall(
        target,
        target,
        { sourceRef: v2ref, expectedInstalledHash: v1.releaseHash },
        exe,
      ),
    /本地修改/,
  );
  assert(readFileSync(editPath).equals(Buffer.concat([old, Buffer.from(' ')])));
  writeFileSync(editPath, old);
  pass('local-edits-conflict-without-overwrite');
  assert.throws(
    () =>
      planSharedAssetInstall(
        target,
        target,
        { sourceRef: v2ref, expectedInstalledHash: null },
        exe,
      ),
    /版本已变化/,
  );
  pass('stale-installed-version-rejected');
  await install(v2, v1.releaseHash);
  const next = readSharedAssetLock(target).installations[0];
  assert.deepEqual(next.identities, v1.identities);
  assert.equal(next.resourceId, v1.resourceId);
  const oldMesh = v1.files.find((f) => f.path.endsWith('.glb'))!,
    newMesh = next.files.find((f) => f.path === oldMesh.path)!;
  assert.notEqual(oldMesh.sha256, newMesh.sha256);
  pass('upgrade-changes-rendered-material-with-stable-identities');
  const downgrade = await install(model.saved, v2.releaseHash);
  const back = readSharedAssetLock(target).installations[0];
  assert.equal(back.releaseHash, model.saved.releaseHash);
  assert.equal(
    back.files.find((f) => f.path === oldMesh.path)!.sha256,
    oldMesh.sha256,
  );
  pass('explicit-version-downgrade-restores-content');
  const inverse = await changes.proposeRollback({
    id: downgrade.id,
    expectedProposalHash: downgrade.proposalHash,
    summary: 'Undo version downgrade',
  });
  changes.approve(inverse.id);
  assert.equal(changes.apply(inverse.id).status, 'applied');
  assert.equal(
    readSharedAssetLock(target).installations[0].releaseHash,
    v2.releaseHash,
  );
  pass('changeset-rollback-restores-prior-version-lock');
  const noTexture = { ...material };
  delete (noTexture as Partial<typeof material>).baseColorTexture;
  const materialQuery = materialService.query({
    path: 'assets/materials/neutral.material.json',
  });
  applyFixture(
    materialService.mutate('material.edit', {
      path: 'assets/materials/neutral.material.json',
      material: noTexture,
      expectedSourceHash: materialQuery.sourceHash,
      expectedManifestHash: hash(
        readFileSync(join(source, 'assets/asset-manifest.json')),
      ),
    }).after,
  );
  publishModel();
  const v3 = release(
    'mesh:neutral',
    'Neutral model',
    model.saved.assetId,
  ).saved;
  const v3ref = stageSharedAsset(store, target, v3.assetId, 3, v3.releaseHash);
  const consumer = join(target, 'scripts/library-reference-check.ts');
  writeFileSync(
    consumer,
    'export const texture = ' +
      JSON.stringify(next.identities['texture:neutral']) +
      ';\n',
  );
  assert.throws(
    () =>
      planSharedAssetInstall(
        target,
        target,
        { sourceRef: v3ref, expectedInstalledHash: v2.releaseHash },
        exe,
      ),
    /仍被项目引用/,
  );
  unlinkSync(consumer);
  pass('external-reference-prevents-dependency-removal');
  await install(v3, v2.releaseHash);
  assert.equal(
    Object.keys(readSharedAssetLock(target).installations[0].assets).length,
    2,
  );
  await install(v2, v3.releaseHash);
  assert.equal(
    Object.keys(readSharedAssetLock(target).installations[0].assets).length,
    3,
  );
  pass('dependency-removal-and-downgrade-restoration');
  const ajv = new Ajv2020({ strict: true, allErrors: true });
  for (const [name, value] of [
    ['shared-asset-release', model.draft.release],
    ['shared-asset-lock', readSharedAssetLock(target)],
  ] as const) {
    const validate = ajv.compile(
      JSON.parse(
        readFileSync(resolve('schemas/' + name + '.schema.json'), 'utf8'),
      ),
    );
    assert(validate(value), JSON.stringify(validate.errors));
  }
  pass('versioned-schema-and-produced-data-agree');
  // /2 graph layers must follow the same destination identity mapping as base
  // textures, both for separate materials and inline recipe materials.
  const graphManifest = JSON.parse(
    readFileSync(join(source, 'assets/asset-manifest.json'), 'utf8'),
  );
  graphManifest.assets.push({
    ...graphManifest.assets.find(
      (a: { id: string }) => a.id === 'texture:neutral',
    ),
    id: 'texture:layer',
  });
  writeFileSync(
    join(source, 'assets/asset-manifest.json'),
    json(graphManifest),
  );
  const layered = {
    ...material,
    materialId: 'material:layered',
    pbr: { metallic: 0, roughness: 0.7 },
    graph: {
      version: 2,
      layerTexture: { resourceId: 'texture:layer' },
      nodes: [
        { id: 'uv', op: 'input', name: 'worldXZ' },
        { id: 'base', op: 'sample', channel: 'baseColor', uv: 'uv' },
        { id: 'layer', op: 'sample', channel: 'layer', uv: 'uv' },
        { id: 'factor', op: 'constant', value: 0.5 },
        { id: 'color', op: 'mix', a: 'base', b: 'layer', factor: 'factor' },
      ],
      outputs: { baseColor: 'color' },
    },
  };
  applyFixture(
    materialService.mutate('material.create', {
      path: 'assets/materials/layered.material.json',
      material: layered,
      expectedSourceHash: null,
      expectedManifestHash: hash(
        readFileSync(join(source, 'assets/asset-manifest.json')),
      ),
    }).after,
  );
  const graphRecipe = JSON.parse(
    readFileSync(join(source, 'models/neutral.model.json'), 'utf8'),
  );
  for (const inline of [false, true]) {
    graphRecipe.materials = [
      inline
        ? {
            id: 'material:slot',
            name: 'Layered inline',
            baseColor: layered.baseColor,
            baseColorTexture: layered.baseColorTexture,
            pbr: layered.pbr,
            graph: layered.graph,
          }
        : {
            id: 'material:slot',
            name: 'Layered external',
            baseColor: [1, 1, 1, 1],
            sourceMaterialId: layered.materialId,
          },
    ];
    writeFileSync(join(source, 'models/neutral.model.json'), json(graphRecipe));
    publishModel();
    const graphRelease = release(
      'mesh:neutral',
      inline ? 'Inline graph' : 'External graph',
    ).saved;
    await install(graphRelease, null);
    const installed = readSharedAssetLock(target).installations.find(
      (i) => i.assetId === graphRelease.assetId,
    )!;
    const graphFile = installed.files.find((f) =>
      f.path.endsWith(inline ? '.model.json' : '.material.json'),
    )!;
    const document = JSON.parse(
      readFileSync(join(target, graphFile.path), 'utf8'),
    );
    const imported = inline ? document.materials[0] : document;
    assert.equal(
      imported.graph.layerTexture.resourceId,
      installed.identities['texture:layer'],
    );
    assert.equal(
      imported.baseColorTexture.resourceId,
      installed.identities['texture:neutral'],
    );
    assert.notEqual(imported.graph.layerTexture.resourceId, 'texture:layer');
    assert.notEqual(
      imported.graph.layerTexture.resourceId,
      imported.baseColorTexture.resourceId,
    );
    assert.deepEqual(imported.graph.nodes, layered.graph.nodes);
    assert.equal(Object.keys(installed.assets).length, inline ? 3 : 4);
    pass(
      inline
        ? 'inline-layer-graph-import-remaps-complete-closure'
        : 'material-layer-graph-import-remaps-complete-closure',
    );
  }
  const blob = join(
      out,
      'library/blobs/sha256',
      model.draft.release.content.files[0].sha256,
    ),
    blobBytes = readFileSync(blob);
  writeFileSync(blob, Buffer.alloc(blobBytes.length));
  assert.throws(
    () =>
      stageSharedAsset(
        store,
        target,
        model.saved.assetId,
        1,
        model.saved.releaseHash,
      ),
    /损坏/,
  );
  writeFileSync(blob, blobBytes);
  pass('corrupted-library-dependency-rejected');
  renameSync(join(out, 'library'), join(out, 'library-offline'));
  const manifest = JSON.parse(
      readFileSync(join(target, 'assets/asset-manifest.json'), 'utf8'),
    ),
    owned = manifest.assets.find(
      (a: { id: string }) => a.id === next.resourceId,
    );
  const offlineService = new ModelResourceService(target, exe),
    offlineRequest = { path: owned.source.path, resourceId: owned.id };
  const offlineQuery = offlineService.query(offlineRequest);
  assert.equal(offlineQuery.status, 'ready');
  const offlinePublication = offlineService.publish({
    ...offlineRequest,
    expectedSourceHash: offlineQuery.sourceHash,
    expectedManifestHash: offlineQuery.manifestHash,
    expectedArtifactHash: offlineQuery.artifactHash,
  });
  for (const file of offlinePublication.after) {
    assert(file.content !== null);
    mkdirSync(dirname(join(target, file.path)), { recursive: true });
    writeFileSync(
      join(target, file.path),
      Buffer.from(file.content!, file.encoding ?? 'utf8'),
    );
  }
  assert.equal(offlineService.query(offlineRequest).status, 'ready');
  pass('local-source-republishes-with-library-offline');
  writeFileSync(
    join(out, 'result.json'),
    json({
      status: 'PASS',
      cases,
      receipts,
      source,
      target,
      count: cases.length,
      skipped: [],
    }),
  );
  console.log(
    JSON.stringify({
      status: 'PASS',
      count: cases.length,
      report: join(out, 'result.json'),
    }),
  );
} catch (error) {
  writeFileSync(
    join(out, 'result.json'),
    json({ status: 'FAIL', cases, receipts, error: String(error) }),
  );
  throw error;
} finally {
  registry.dispose();
}
