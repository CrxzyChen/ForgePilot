import assert from 'node:assert/strict';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { join, relative, resolve } from 'node:path';
import {
  SharedAssetStore,
  validateRelease,
} from '../studio/asset-library/store.ts';
import { draftLibrarySource } from '../studio/asset-library/source-import.ts';
import {
  editLibraryCatalog,
  libraryCatalog,
  libraryDeletionInventory,
  libraryStatus,
} from '../studio/asset-library/catalog.ts';
import { LibraryConnectionRegistry } from '../studio/asset-library/connections.ts';
import { hash, json } from '../studio/asset-library/files.ts';
import { readSharedAssetLock } from '../studio/asset-library/project-install.ts';
import { workspaceFingerprint } from '../studio/workspace/workspace-fingerprint.ts';
import { SharedAssetController } from '../studio/electron/shared-asset-controller.ts';
import { ProjectManager } from '../studio/project/project-manager.ts';
import { StudioCommandRegistry } from '../studio/workspace/studio-command-registry.ts';
import Ajv2020 from 'ajv/dist/2020.js';

const out = resolve(
  process.argv[2] ?? 'artifacts/independent-library-check-' + Date.now(),
);
assert(!existsSync(out), 'Use a new evidence directory.');
mkdirSync(out, { recursive: true });
const cases: Array<{ id: string; status: 'PASS' }> = [];
const pass = (id: string) => {
  cases.push({ id, status: 'PASS' });
  console.log('PASS', id);
};
const exe = resolve('target/debug/ai-game-player.exe');
const fixtures = resolve('fixtures/engine/shared-assets');
const legacyStore = new SharedAssetStore(join(fixtures, 'v1'));
const legacyAssets = legacyStore.list();
assert.deepEqual(legacyAssets.map((entry) => entry.assetId), ['asset:neutral-pixel']);
const [legacy] = legacyAssets;
const legacyRelease = legacyStore.read(
  legacy.assetId,
  legacy.revision,
  legacy.releaseHash,
).release;
const pixel = legacyRelease.content.files[0];
const imagePath = join(out, 'neutral.png');
copyFileSync(join(legacyStore.root, 'blobs/sha256', pixel.sha256), imagePath);
assert.equal(hash(readFileSync(imagePath)), pixel.sha256);
const modelPath = join(fixtures, 'triangle.glb');
const a = SharedAssetStore.initialize(join(out, 'library-a'));
const b = SharedAssetStore.initialize(join(out, 'library-b'));
const cache = join(out, 'source-cache');
function publishFile(
  store: SharedAssetStore,
  path: string,
  name: string,
  assetId?: string,
) {
  const draft = draftLibrarySource(
    store,
    cache,
    {
      metadata: {
        name,
        tags: ['neutral'],
        note: 'C07 source',
        ...(assetId ? { assetId } : {}),
      },
      license: 'test-only',
      source: { files: [path] },
      dependencies: [],
    },
    exe,
  );
  assert.equal(draft.release.content.sourceProject, null);
  assert.equal(draft.release.version, 'shared-asset-release/2');
  return store.publish(draft.draftHash);
}
const texture = publishFile(a, imagePath, 'Texture A');
const model = publishFile(a, modelPath, 'Model A');
const unselected = publishFile(b, imagePath, 'Unselected B');
assert(!existsSync(join(a.root, 'project.aigame.json')));
assert.deepEqual(readdirSync(cache), []);
pass(
  'standalone-image-and-model-import-reuses-native-publication-without-project',
);

const textureRelease = a.read(texture.assetId, 1, texture.releaseHash).release;
const dependency = {
  root: a.root,
  assetId: texture.assetId,
  revision: 1,
  releaseHash: texture.releaseHash,
};
const materialSource = {
  schemaVersion: '1.0.0' as const,
  materialId: 'material:neutral-library',
  name: 'Material',
  baseColor: [0.6, 0.4, 0.2, 1] as [number, number, number, number],
  pbr: { roughness: 0.7, metallic: 0.1 },
  baseColorTexture: { resourceId: textureRelease.content.resourceId },
};
const materialDraft = draftLibrarySource(
  a,
  cache,
  {
    metadata: { name: 'Material A', tags: [], note: 'texture closure' },
    license: 'test-only',
    source: { material: materialSource },
    dependencies: [dependency],
  },
  exe,
);
assert.equal(materialDraft.release.content.assets.length, 2);
const material = a.publish(materialDraft.draftHash);
assert.throws(
  () =>
    draftLibrarySource(
      a,
      cache,
      {
        metadata: { name: 'Incomplete', tags: [], note: '' },
        license: 'test-only',
        source: { material: materialSource },
        dependencies: [],
      },
      exe,
    ),
  /依赖/,
);
pass('standalone-material-captures-only-declared-selected-texture-dependency');

const original = json(a.read(model.assetId, 1, model.releaseHash));
const c0 = libraryCatalog(a);
const c1 = editLibraryCatalog(a, {
  operation: 'asset.edit',
  assetId: model.assetId,
  expectedHash: c0.hash,
  name: 'Renamed model',
  tags: ['rock'],
});
assert.equal(
  libraryStatus(a).assets.find((x) => x.assetId === model.assetId)?.name,
  'Renamed model',
);
assert.throws(
  () =>
    editLibraryCatalog(a, {
      operation: 'asset.archive',
      assetId: model.assetId,
      expectedHash: c0.hash,
    }),
  /变化/,
);
const c2 = editLibraryCatalog(a, {
  operation: 'asset.archive',
  assetId: model.assetId,
  expectedHash: c1.hash,
});
assert.equal(
  libraryStatus(a).assets.find((x) => x.assetId === model.assetId)?.archived,
  true,
);
assert.throws(
  () => publishFile(a, modelPath, 'Blocked', model.assetId),
  /恢复/,
);
const c3 = editLibraryCatalog(a, {
  operation: 'asset.restore',
  assetId: model.assetId,
  expectedHash: c2.hash,
});
assert.equal(c3.value.revision, 3);
assert(original.equals(json(a.read(model.assetId, 1, model.releaseHash))));
pass('catalog-CAS-edit-archive-restore-preserves-immutable-releases');

const registry = new LibraryConnectionRegistry(join(out, 'registry'));
const r0 = registry.snapshot();
const r1 = registry.connect(
  { libraryId: a.libraryId, root: a.root, name: 'A' },
  r0.hash,
);
assert.throws(
  () =>
    registry.connect(
      { libraryId: a.libraryId, root: a.root, name: 'Duplicate' },
      r1.hash,
    ),
  /已连接/,
);
assert.throws(() => registry.disconnect(a.libraryId, r0.hash), /变化/);
const r2 = registry.connect(
  { libraryId: b.libraryId, root: b.root, name: 'B' },
  r1.hash,
);
const inventory = libraryDeletionInventory(a);
registry.disconnect(a.libraryId, r2.hash);
assert.deepEqual(libraryDeletionInventory(a), inventory);
registry.connect(
  { libraryId: a.libraryId, root: a.root, name: 'A' },
  registry.snapshot().hash,
);
pass('multiple-connections-disconnect-does-not-delete-library-files');
writeFileSync(join(a.root, 'foreign.txt'), 'not library owned');
assert.throws(() => libraryDeletionInventory(a), /外部文件/);
rmSync(join(a.root, 'foreign.txt'));
pass('delete-inventory-refuses-foreign-files');

const legacyRoot = join(out, 'legacy-user');
mkdirSync(legacyRoot);
writeFileSync(
  join(legacyRoot, 'shared-asset-location.json'),
  JSON.stringify({ version: 1, root: a.root }),
);
const migrated = new LibraryConnectionRegistry(legacyRoot);
assert.equal(migrated.snapshot().connections[0].libraryId, a.libraryId);
writeFileSync(
  join(legacyRoot, 'shared-asset-location.json'),
  '{not used after migration}',
);
assert.equal(
  new LibraryConnectionRegistry(legacyRoot).snapshot().connections[0].libraryId,
  a.libraryId,
);
pass('single-library-location-migrates-once-to-independent-multilib-registry');

const schema = JSON.parse(
  readFileSync('schemas/shared-asset-release.schema.json', 'utf8'),
);
const validate = new Ajv2020({ strict: true }).compile(schema);
assert(validate(materialDraft.release), JSON.stringify(validate.errors));
assert.equal(legacyRelease.version, 'shared-asset-release/1');
assert(validate(legacyRelease));
assert.throws(
  () =>
    validateRelease({
      ...materialDraft.release,
      version: 'shared-asset-release/1',
    }),
  /闭包/,
);
pass(
  'versioned-reader-preserves-v1-history-and-rejects-v1-without-project-provenance',
);

const manager = new ProjectManager({
  templateRoot: resolve('templates'),
  storageDirectory: join(out, 'project-manager'),
  engineVersion: '0.4.0-preview.1',
});
mkdirSync(join(out, 'projects'));
const project = manager.createProject({
  parentDirectory: join(out, 'projects'),
  name: 'Library consumer',
  directoryName: 'consumer',
  preset: 'empty-3d',
  initializeGit: false,
});
manager.closeProject();
const registryOwner = new StudioCommandRegistry({
  projectRoot: project.root,
  playerExecutablePath: exe,
  kernelCliPath: resolve('target/debug/kernelctl.exe'),
});
let active = false;
const lifetime = new AbortController();
const owner = {
  root: project.root,
  registry: registryOwner,
  signal: lifetime.signal,
  isCurrent: () => active,
};
let trashFails = false;
const controller = new SharedAssetController({
  storageRoot: join(out, 'app'),
  inspectorExecutable: exe,
  project: () => (active ? owner : null),
  trash: async (root) => {
    if (trashFails) throw new Error('Simulated OS recycle failure');
    const inside = relative(out, resolve(root));
    assert(inside && !inside.startsWith('..') && !inside.includes(':'));
    const destination = join(out, 'recycled-' + root.split(/[\\/]/).at(-1));
    assert(!existsSync(destination));
    renameSync(root, destination);
  },
});
await controller.connect(a.root, 'connect', controller.connections().hash);
await controller.connect(b.root, 'connect', controller.connections().hash);
assert.equal(await controller.project(), null);
assert.equal(
  (await controller.request(a.libraryId, 'status', {})).assets.length,
  3,
);
await assert.rejects(
  () =>
    controller.prepareImport(a.libraryId, {
      assetId: model.assetId,
      revision: 1,
      releaseHash: model.releaseHash,
      expectedInstalledHash: null,
    }),
  /活动项目/,
);
pass('app-library-worker-browses-without-active-project');

active = true;
const beforeProject = workspaceFingerprint(project.root);
await controller.request(a.libraryId, 'catalogEdit', {
  operation: 'library.edit',
  expectedHash: libraryCatalog(a).hash,
  name: 'Library A',
  description: 'Independent catalog',
});
assert.equal(workspaceFingerprint(project.root), beforeProject);
const prepInput = {
  assetId: model.assetId,
  revision: 1,
  releaseHash: model.releaseHash,
  expectedInstalledHash: null,
};
const cancelled = await controller.prepareImport(a.libraryId, prepInput);
controller.cancel(cancelled.token);
assert.throws(() => controller.confirmImport(cancelled.token), /失效/);
assert.equal(workspaceFingerprint(project.root), beforeProject);
const switched = await controller.prepareImport(a.libraryId, prepInput);
active = false;
assert.throws(() => controller.confirmImport(switched.token), /切换/);
assert.equal(
  (await controller.request(a.libraryId, 'status', {})).libraryId,
  a.libraryId,
);
active = true;
pass(
  'project-independent-metadata-and-cancelled-or-switched-import-do-not-touch-project',
);

const stale = await controller.prepareImport(a.libraryId, prepInput);
writeFileSync(join(project.root, 'new-reference.txt'), 'new authoring file');
assert.throws(() => controller.confirmImport(stale.token), /变化/);
rmSync(join(project.root, 'new-reference.txt'));
assert.equal(readSharedAssetLock(project.root).installations.length, 0);
pass('manual-confirm-revalidates-complete-project-fingerprint');

const reviewed = await controller.prepareImport(a.libraryId, prepInput);
assert(reviewed.files.some((f) => f.path === 'assets/library-lock.json'));
const installed = controller.confirmImport(reviewed.token);
assert(installed.transactionId);
assert.equal(readSharedAssetLock(project.root).installations.length, 1);
assert.equal(
  readSharedAssetLock(project.root).installations[0].assetId,
  model.assetId,
);
assert(
  !JSON.stringify(readSharedAssetLock(project.root)).includes(
    unselected.assetId,
  ),
);
assert.throws(
  () =>
    registryOwner.execute('asset.library.install', {
      sourceRef: model.releaseHash,
      expectedInstalledHash: model.releaseHash,
    }),
  /ChangeSet/,
);
pass(
  'manual-selected-resource-uses-existing-transaction-while-AI-command-remains-gated',
);
registryOwner.execute('history.undo');
assert.equal(readSharedAssetLock(project.root).installations.length, 0);
registryOwner.execute('history.redo');
assert.equal(readSharedAssetLock(project.root).installations.length, 1);
pass('manual-resource-import-supports-project-undo-and-redo');

const next = publishFile(a, modelPath, 'New source identity', model.assetId);
assert.notEqual(
  a.read(model.assetId, 1).release.content.resourceId,
  a.read(model.assetId, 2).release.content.resourceId,
);
const upgrade = await controller.prepareImport(a.libraryId, {
  assetId: model.assetId,
  revision: 2,
  releaseHash: next.releaseHash,
  expectedInstalledHash: model.releaseHash,
});
const upgraded = controller.confirmImport(upgrade.token);
assert.equal(
  upgraded.installation.resourceId,
  installed.installation.resourceId,
);
const downgrade = await controller.prepareImport(a.libraryId, {
  ...prepInput,
  expectedInstalledHash: next.releaseHash,
});
controller.confirmImport(downgrade.token);
for (const file of installed.installation.files)
  assert.equal(hash(readFileSync(join(project.root, file.path))), file.sha256);
pass(
  'cross-source-revision-preserves-primary-project-identity-and-explicit-downgrade',
);

const matReview = await controller.prepareImport(a.libraryId, {
  assetId: material.assetId,
  revision: 1,
  releaseHash: material.releaseHash,
  expectedInstalledHash: null,
});
assert.equal(matReview.dependencies, 1);
controller.confirmImport(matReview.token);
assert.equal(readSharedAssetLock(project.root).installations.length, 2);
assert(
  !readSharedAssetLock(project.root).installations.some(
    (i) => i.assetId === texture.assetId || i.assetId === unselected.assetId,
  ),
);
pass(
  'selected-material-imports-required-texture-without-whole-library-installation',
);

const currentFingerprint = workspaceFingerprint(project.root);
const reviewDelete = await controller.previewDelete(a.libraryId);
await assert.rejects(
  () => controller.confirmDelete(reviewDelete.token, 'wrong name'),
  /库名/,
);
editLibraryCatalog(a, {
  operation: 'library.edit',
  expectedHash: libraryCatalog(a).hash,
  name: 'Library A changed',
  description: '',
});
await assert.rejects(
  () => controller.confirmDelete(reviewDelete.token, reviewDelete.name),
  /变化/,
);
assert(existsSync(a.root));
assert.equal(workspaceFingerprint(project.root), currentFingerprint);
const finalDelete = await controller.previewDelete(a.libraryId);
await controller.confirmDelete(finalDelete.token, finalDelete.name);
assert(!existsSync(a.root));
assert(
  !controller
    .connections()
    .connections.some((c) => c.libraryId === a.libraryId),
);
assert.equal(workspaceFingerprint(project.root), currentFingerprint);
pass(
  'confirmed-library-deletion-rechecks-inventory-and-leaves-project-copies-independent',
);

const selectedPath = join(project.root, installed.installation.files[0].path);
assert(existsSync(selectedPath));
trashFails = true;
const failedDelete = await controller.previewDelete(b.libraryId);
await assert.rejects(
  () => controller.confirmDelete(failedDelete.token, failedDelete.name),
  /Simulated OS recycle failure/,
);
assert(existsSync(b.root));
assert(
  controller.connections().connections.some((c) => c.libraryId === b.libraryId),
);
assert(
  existsSync(
    join(
      out,
      'app/shared-asset-operations',
      failedDelete.token,
      'failure.json',
    ),
  ),
);
assert.equal(workspaceFingerprint(project.root), currentFingerprint);
pass(
  'os-delete-failure-preserves-library-connection-project-and-durable-receipt',
);
const closingTask = controller.request(b.libraryId, 'status', {});
controller.dispose();
await assert.rejects(() => closingTask);
assert.throws(() => controller.request(b.libraryId, 'status', {}), /关闭/);
pass(
  'application-dispose-cancels-library-work-without-project-lifetime-coupling',
);
const corruptLegacy = join(out, 'corrupt-legacy');
mkdirSync(corruptLegacy);
writeFileSync(join(corruptLegacy, 'shared-asset-location.json'), '{');
const recoverableRegistry = new LibraryConnectionRegistry(corruptLegacy);
assert.throws(() => recoverableRegistry.snapshot(), /原文件未修改/);
assert.equal(
  readFileSync(join(corruptLegacy, 'shared-asset-location.json'), 'utf8'),
  '{',
);
pass('bad-legacy-preference-does-not-crash-studio-or-overwrite-source');
registryOwner.dispose();
writeFileSync(
  join(out, 'result.json'),
  JSON.stringify(
    {
      status: 'PASS',
      cases,
      skipped: [],
      project: project.root,
      libraries: [a.root, b.root],
      releaseIds: { model, material, texture, unselected },
      limitations: [
        'OS trash is mocked here; real Electron trash and ordinary offline runs require separate evidence.',
      ],
    },
    null,
    2,
  ),
);
console.log('PASS', cases.length, 'cases');
