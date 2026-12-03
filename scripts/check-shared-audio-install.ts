import type { FileState } from '../studio/contracts/project-transaction.ts';
import assert from 'node:assert/strict';
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { ProjectManager } from '../studio/project/project-manager.ts';
import { StudioCommandRegistry } from '../studio/workspace/studio-command-registry.ts';
import { SharedAssetStore } from '../studio/asset-library/store.ts';
import { draftLibrarySource } from '../studio/asset-library/source-import.ts';
import { draftEnvironment } from '../studio/asset-library/environment.ts';
import { defaultEnvironment } from '../studio/environment/preset.ts';
import { stageSharedAsset } from '../studio/asset-library/project-bridge.ts';
import {
  planSharedAssetInstall,
  readSharedAssetLock,
} from '../studio/asset-library/project-install.ts';
import { hash, json } from '../studio/asset-library/files.ts';
import type {
  SharedAssetRelease,
  SharedAssetSummary,
} from '../studio/contracts/shared-assets.ts';

const out = resolve(
  process.argv[2] ?? 'artifacts/shared-audio-install-' + Date.now(),
);
assert(
  !existsSync(out),
  'Use a fresh evidence directory; never overwrite a failed run.',
);
mkdirSync(out, { recursive: true });
mkdirSync(join(out, 'projects'));
const cases: { id: string; status: 'PASS' }[] = [];
const pass = (id: string) => {
  cases.push({ id, status: 'PASS' });
  console.log('PASS', id);
};
const read = (root: string, path: string) =>
  JSON.parse(readFileSync(join(root, path), 'utf8'));
function put(root: string, path: string, value: unknown) {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), Buffer.isBuffer(value) ? value : json(value));
}
const bytes = (state: FileState) =>
  state.content === null
    ? null
    : Buffer.from(state.content, state.encoding ?? 'utf8');
const digestState = (state: FileState) =>
  state.content === null ? null : hash(bytes(state)!);
const noNativeExecutable = join(out, 'NO_NATIVE_PROCESS_ALLOWED.exe');
const manager = new ProjectManager({
  templateRoot: resolve('templates'),
  storageDirectory: join(out, 'manager'),
  engineVersion: '0.4.0-preview.1',
});
const registries: StudioCommandRegistry[] = [];
const receipts: { project: string; id: string | null; files: string[] }[] = [];
function create(
  name: string,
  version = 'game-project/10',
  catalog = 'native-resource-catalog/5',
) {
  const project = manager.createProject({
    parentDirectory: join(out, 'projects'),
    directoryName: name,
    name,
    preset: 'empty-2d',
    initializeGit: false,
  });
  manager.closeProject();
  const runtime = read(project.root, 'scripts/runtime.json');
  runtime.version = version;
  if (version === 'game-project/9' || version === 'game-project/10')
    runtime.rendering = { version: 'native-scene-render/1' };
  runtime.audio = {
    version:
      version === 'game-project/10'
        ? 'native-scene-audio/2'
        : 'native-scene-audio/1',
    source: 'audio/voices.json',
  };
  runtime.resource_catalog = 'assets/audio-catalog.json';
  put(project.root, 'scripts/runtime.json', runtime);
  put(project.root, runtime.resource_catalog, {
    version: catalog,
    resources: [],
  });
  // These authored declarations are deliberately separate from installation.
  // Installation must not create or change playback bindings.
  put(project.root, 'audio/voices.json', {
    version:
      version === 'game-project/10'
        ? 'native-audio-bindings/2'
        : 'native-audio-bindings/1',
    buses: [],
    voices: [],
  });
  return project.root;
}
function registry(root: string) {
  const value = new StudioCommandRegistry({
    projectRoot: root,
    kernelCliPath: noNativeExecutable,
    playerExecutablePath: noNativeExecutable,
  });
  registries.push(value);
  return value;
}
function apply(root: string, plan: ReturnType<typeof planSharedAssetInstall>) {
  const id = registry(root).applyApprovedFiles(
    plan.label,
    plan.after.map((s) => ({ path: s.path, content: bytes(s) })),
    Object.fromEntries(plan.before.map((s) => [s.path, digestState(s)])),
  );
  assert(id);
  receipts.push({
    project: root,
    id,
    files: plan.after
      .filter(
        (s) =>
          digestState(s) !==
          digestState(
            plan.before.find((b) => b.path === s.path) ?? {
              path: s.path,
              content: null,
            },
          ),
      )
      .map((s) => s.path),
  });
}
function wave(frames = 800, marker = 0, float = false) {
  const width = float ? 4 : 1,
    data = Buffer.alloc(44 + frames * width, marker);
  data.write('RIFF');
  data.writeUInt32LE(data.length - 8, 4);
  data.write('WAVEfmt ', 8);
  data.writeUInt32LE(16, 16);
  data.writeUInt16LE(float ? 3 : 1, 20);
  data.writeUInt16LE(1, 22);
  data.writeUInt32LE(48000, 24);
  data.writeUInt32LE(48000 * width, 28);
  data.writeUInt16LE(width, 32);
  data.writeUInt16LE(width * 8, 34);
  data.write('data', 36);
  data.writeUInt32LE(frames * width, 40);
  return data;
}
const store = SharedAssetStore.initialize(join(out, 'library'));
function publish(name: string, data: Buffer, assetId?: string) {
  const path = join(out, name + '.wav');
  writeFileSync(path, data);
  const draft = draftLibrarySource(
    store,
    join(out, 'source-cache'),
    {
      metadata: {
        name,
        tags: [],
        note: 'Synthetic PCM install fixture',
        ...(assetId ? { assetId } : {}),
      },
      license: 'Synthetic test tone; generated locally for testing.',
      source: { files: [path] },
      dependencies: [],
    },
    noNativeExecutable,
  );
  return store.publish(draft.draftHash);
}
function plan(
  root: string,
  item: SharedAssetSummary,
  expectedInstalledHash: string | null = null,
) {
  const sourceRef = stageSharedAsset(
    store,
    root,
    item.assetId,
    item.revision,
    item.releaseHash,
  );
  return planSharedAssetInstall(
    root,
    root,
    { sourceRef, expectedInstalledHash },
    noNativeExecutable,
  );
}
function stageRaw(
  root: string,
  release: SharedAssetRelease,
  files: Map<string, Buffer>,
) {
  const encoded = json(release),
    sourceRef = hash(encoded),
    base = '.aigame/local/shared-asset-inputs/' + sourceRef;
  put(root, base + '/release.json', encoded);
  for (const file of release.content.files)
    put(root, base + '/blobs/' + file.sha256, files.get(file.path)!);
  return () =>
    planSharedAssetInstall(
      root,
      root,
      { sourceRef, expectedInstalledHash: null },
      noNativeExecutable,
    );
}
try {
  const selectedBytes = wave(),
    selected = publish('selected', selectedBytes);
  const unused = publish('unused', wave(900, 2));
  const target = create('audio2');
  const environment = draftEnvironment(store, {
    metadata: { name: 'Preserved environment', tags: [], note: '' },
    preset: defaultEnvironment(),
  });
  const environmentRelease = store.publish(environment.draftHash);
  apply(target, plan(target, environmentRelease));
  const oldEnvironment = structuredClone(
    readSharedAssetLock(target).installations[0],
  );
  assert.equal(readSharedAssetLock(target).version, 'shared-asset-lock/2');
  const untouched = [
    'project.aigame.json',
    'scripts/runtime.json',
    'scenes/main.game.json',
    'audio/voices.json',
  ].map((path) => [path, readFileSync(join(target, path))] as const);
  const prepared = plan(target, selected);
  assert(
    !existsSync(
      join(
        target,
        prepared.data.files.find((f) => f.path.endsWith('.wav'))!.path,
      ),
    ),
  );
  assert.equal(readSharedAssetLock(target).installations.length, 1);
  pass(
    'preparation-and-uncommitted-cancellation-do-not-install-or-create-playback',
  );
  apply(target, prepared);
  const installed = readSharedAssetLock(target).installations.find(
    (i) => i.kind === 'audio',
  )!;
  assert.equal(readSharedAssetLock(target).version, 'shared-asset-lock/3');
  assert.deepEqual(
    readSharedAssetLock(target).installations[0],
    oldEnvironment,
  );
  assert.equal(Object.keys(installed.assets).length, 1);
  assert.equal(Object.keys(installed.runtime).length, 1);
  assert(
    !readSharedAssetLock(target).installations.some(
      (i) => i.assetId === unused.assetId,
    ),
  );
  assert.equal(
    installed.files.filter((f) => f.path.endsWith('.wav')).length,
    1,
  );
  const asset = read(target, 'assets/asset-manifest.json').assets.find(
    (a: { id: string }) => a.id === installed.resourceId,
  );
  assert(readFileSync(join(target, asset.path)).equals(selectedBytes));
  assert.deepEqual(read(target, 'assets/audio-catalog.json'), {
    version: 'native-resource-catalog/5',
    resources: [
      {
        id: asset.id,
        kind: 'audio',
        projectPath: asset.path,
        sourceHash: hash(selectedBytes),
      },
    ],
  });
  for (const [path, original] of untouched)
    assert(readFileSync(join(target, path)).equals(original), path);
  assert(
    !JSON.stringify(read(target, 'assets/library-lock.json')).includes(
      store.root,
    ),
  );
  pass(
    'approved-transaction-copies-only-selected-clip-and-preserves-project-catalog-and-environment',
  );

  const materialDraft = draftLibrarySource(
    store,
    join(out, 'source-cache'),
    {
      metadata: { name: 'Material', tags: [], note: '' },
      license: 'Synthetic test material',
      source: {
        material: {
          schemaVersion: '1.0.0',
          materialId: 'material:neutral',
          name: 'Neutral',
          baseColor: [0.8, 0.7, 0.6, 1],
        },
      },
      dependencies: [],
    },
    noNativeExecutable,
  );
  apply(target, plan(target, store.publish(materialDraft.draftHash)));
  const environment2 = draftEnvironment(store, {
    metadata: { name: 'Second environment', tags: [], note: '' },
    preset: defaultEnvironment(),
  });
  apply(target, plan(target, store.publish(environment2.draftHash)));
  assert.equal(readSharedAssetLock(target).version, 'shared-asset-lock/3');
  assert.deepEqual(
    readSharedAssetLock(target).installations.find((i) => i.kind === 'audio'),
    installed,
  );
  for (const version of ['shared-asset-lock/1', 'shared-asset-lock/2']) {
    const lock = read(target, 'assets/library-lock.json');
    put(target, 'assets/library-lock.json', { ...lock, version });
    assert.throws(() => readSharedAssetLock(target));
    put(target, 'assets/library-lock.json', lock);
  }
  pass(
    'lock3-preserves-static-environment-installs-and-old-locks-reject-audio',
  );

  for (const [version, catalog] of [
    ['game-project/6', 'native-resource-catalog/2'],
    ['game-project/9', 'native-resource-catalog/3'],
    ['game-project/10', 'native-resource-catalog/4'],
  ]) {
    const root = create(
      version.replace('/', '-') + '-' + catalog.at(-1),
      version,
      catalog,
    );
    const source = readFileSync(join(root, 'scripts/runtime.json'));
    apply(root, plan(root, selected));
    assert(readFileSync(join(root, 'scripts/runtime.json')).equals(source));
    assert.equal(read(root, 'assets/audio-catalog.json').version, catalog);
  }
  const incompatible = create('incompatible'),
    runtime = read(incompatible, 'scripts/runtime.json');
  for (const selection of [
    undefined,
    { version: 'native-scene-audio/1', source: 'audio/voices.json' },
  ]) {
    put(incompatible, 'scripts/runtime.json', { ...runtime, audio: selection });
    assert.throws(() => plan(incompatible, selected));
    assert(!existsSync(join(incompatible, 'assets/library-lock.json')));
  }
  put(incompatible, 'scripts/runtime.json', runtime);
  put(incompatible, 'assets/audio-catalog.json', {
    version: 'native-resource-catalog/1',
    resources: [],
  });
  assert.throws(() => plan(incompatible, selected));
  assert.equal(
    read(incompatible, 'assets/audio-catalog.json').version,
    'native-resource-catalog/1',
  );
  pass(
    'explicit-audio1-audio2-selection-and-catalog2-through5-without-silent-migration',
  );

  const stale = create('stale'),
    stalePlan = plan(stale, selected);
  const changed = json({
    schemaVersion: '1.0.0',
    assets: [],
    note: 'changed after preview',
  });
  put(stale, 'assets/asset-manifest.json', changed);
  assert.throws(
    () => apply(stale, stalePlan),
    (e: unknown) => (e as { code?: string }).code === 'CHANGESET_FILE_CONFLICT',
  );
  assert(
    readFileSync(join(stale, 'assets/asset-manifest.json')).equals(changed),
  );
  assert(!existsSync(join(stale, 'assets/library-lock.json')));
  assert(stalePlan.data.files.every((f) => !existsSync(join(stale, f.path))));
  pass('stale-approved-plan-fails-atomically-without-partial-copy');

  const corruptRoot = create('corrupt'),
    payload = store.payload(
      selected.assetId,
      selected.revision,
      selected.releaseHash,
    );
  for (const version of [
    'shared-asset-release/1',
    'shared-asset-release/2',
    'shared-asset-release/3',
  ] as const) {
    assert.throws(
      stageRaw(corruptRoot, { ...payload.release, version }, payload.files),
    );
  }
  const malformed = wave(4, 0, true);
  malformed.writeFloatLE(Number.NaN, 44);
  const badRelease = structuredClone(payload.release),
    primary = badRelease.content.assets[0];
  const priorBytes = primary.bytes;
  primary.bytes = malformed.length;
  primary.sha256 = hash(malformed);
  Object.assign(
    badRelease.content.files.find((f) => f.path === primary.path)!,
    { bytes: primary.bytes, sha256: primary.sha256 },
  );
  badRelease.content.payloadBytes += malformed.length - priorBytes;
  const badFiles = new Map(payload.files);
  badFiles.set(primary.path, malformed);
  assert.throws(
    stageRaw(corruptRoot, badRelease, badFiles),
    (e: unknown) =>
      (e as { code?: string }).code === 'NATIVE_AUDIO_WAVE_INVALID',
  );
  const sourceRef = stageSharedAsset(
    store,
    corruptRoot,
    selected.assetId,
    selected.revision,
    selected.releaseHash,
  );
  const file = payload.release.content.files.find(
    (f) => f.path === payload.release.content.assets[0].path,
  )!;
  const tampered = Buffer.from(selectedBytes);
  tampered[44] ^= 1;
  put(
    corruptRoot,
    '.aigame/local/shared-asset-inputs/' + sourceRef + '/blobs/' + file.sha256,
    tampered,
  );
  assert.throws(
    () =>
      planSharedAssetInstall(
        corruptRoot,
        corruptRoot,
        { sourceRef, expectedInstalledHash: null },
        noNativeExecutable,
      ),
    /损坏/,
  );
  assert(!existsSync(join(corruptRoot, 'assets/library-lock.json')));
  pass(
    'old-audio-releases-staged-hash-and-nonfinite-pcm-rejected-before-install',
  );

  const metaRoot = create('metadata'),
    metadata = json({ license: 'CC0 test metadata', source: 'synthetic' });
  const metaRelease = structuredClone(payload.release),
    metadataPath = 'assets/provenance/test.json';
  metaRelease.content.assets[0].provenance = metadataPath;
  metaRelease.content.assets[0].provenanceSha256 = hash(metadata);
  metaRelease.content.files.push({
    path: metadataPath,
    sha256: hash(metadata),
    bytes: metadata.length,
  });
  metaRelease.content.payloadBytes += metadata.length;
  const metaFiles = new Map(payload.files);
  metaFiles.set(metadataPath, metadata);
  const metaPlan = stageRaw(metaRoot, metaRelease, metaFiles)();
  apply(metaRoot, metaPlan);
  const metaAsset = read(metaRoot, 'assets/asset-manifest.json').assets[0];
  assert.notEqual(metaAsset.provenance, metadataPath);
  assert(readFileSync(join(metaRoot, metaAsset.provenance)).equals(metadata));
  const origin = read(metaRoot, metaAsset.provenancePath);
  assert.deepEqual(origin.sourceMetadata, [
    {
      sourcePath: metadataPath,
      path: metaAsset.provenance,
      sha256: hash(metadata),
    },
  ]);
  pass(
    'explicit-provenance-json-copied-with-exact-bytes-and-remapped-owned-reference',
  );

  const next = publish('revision-two', wave(1200, 4), selected.assetId);
  const upgrade = plan(target, next, selected.releaseHash);
  assert.equal(upgrade.data.resourceId, installed.resourceId);
  apply(target, upgrade);
  const upgraded = readSharedAssetLock(target).installations.find(
    (i) => i.kind === 'audio',
  )!;
  assert.equal(upgraded.revision, 2);
  assert.equal(upgraded.resourceId, installed.resourceId);
  const audioFile = upgraded.files.find((f) => f.path.endsWith('.wav'))!;
  put(target, audioFile.path, selectedBytes);
  assert.throws(
    () => plan(target, selected, next.releaseHash),
    (e: unknown) =>
      (e as { code?: string }).code === 'ASSET_LIBRARY_LOCAL_CONFLICT',
  );
  assert.equal(
    readSharedAssetLock(target).installations.find((i) => i.kind === 'audio')!
      .revision,
    2,
  );
  put(target, audioFile.path, wave(1200, 4));
  pass('revision-replacement-keeps-target-id-and-rejects-local-edit');

  const budgetRoot = create('pcm-budget'),
    catalog = read(budgetRoot, 'assets/audio-catalog.json');
  // Four distinct 64 MiB decoded clips exactly fill the pre-existing budget.
  // Source PCM8 files are 16 MiB each; no existing clip is decoded by installation.
  for (let i = 0; i < 4; i++) {
    const pcm = wave(16 * 1024 * 1024, i + 1),
      path = 'assets/budget-' + i + '.wav';
    put(budgetRoot, path, pcm);
    catalog.resources.push({
      id: 'clip:budget-' + i,
      kind: 'audio',
      projectPath: path,
      sourceHash: hash(pcm),
    });
  }
  put(budgetRoot, 'assets/audio-catalog.json', catalog);
  assert.throws(() => plan(budgetRoot, selected), /256 MiB/);
  assert(!existsSync(join(budgetRoot, 'assets/library-lock.json')));
  // Same content at distinct verified paths is one PCM allocation in audio2.
  const same = readFileSync(join(budgetRoot, 'assets/budget-0.wav'));
  for (let i = 1; i < 4; i++) {
    put(budgetRoot, 'assets/budget-' + i + '.wav', same);
    catalog.resources[i].sourceHash = hash(same);
  }
  put(budgetRoot, 'assets/audio-catalog.json', catalog);
  const aliasedPlan = plan(budgetRoot, selected);
  assert.equal(
    aliasedPlan.before.filter((s) => /^assets\/budget-\d\.wav$/.test(s.path))
      .length,
    4,
  );
  const audio1 = read(budgetRoot, 'scripts/runtime.json');
  audio1.version = 'game-project/9';
  audio1.audio.version = 'native-scene-audio/1';
  put(budgetRoot, 'scripts/runtime.json', audio1);
  catalog.version = 'native-resource-catalog/3';
  put(budgetRoot, 'assets/audio-catalog.json', catalog);
  assert.throws(() => plan(budgetRoot, selected), /256 MiB/);
  pass(
    'aggregate-pcm-budget-and-source-guards-match-audio1-path-and-audio2-content-accounting',
  );

  for (const root of [target, stale, corruptRoot, metaRoot, budgetRoot]) {
    const cache = join(root, '.aigame/local/shared-asset-preparation');
    if (existsSync(cache)) assert.equal(readdirSync(cache).length, 0);
  }
  pass('success-and-failure-preparation-directories-retired');

  const readRoot = create('audio-cache-boundary');
  const readRef = stageSharedAsset(
    store,
    readRoot,
    selected.assetId,
    selected.revision,
    selected.releaseHash,
  );
  const clipPath = payload.release.content.assets[0].path;
  // Observe only this synchronous install's already-admitted source payload.
  // Substitution is a cache-boundary fault, not an admitted oversized release.
  function cacheProbe(substitute?: Buffer) {
    const original = Map.prototype.get;
    let lookups = 0,
      error: unknown;
    Map.prototype.get = function (key: unknown) {
      const value = original.call(this, key);
      if (
        key === clipPath &&
        Buffer.isBuffer(value) &&
        value.equals(selectedBytes)
      ) {
        lookups++;
        return substitute ?? value;
      }
      return value;
    };
    try {
      planSharedAssetInstall(
        readRoot,
        readRoot,
        { sourceRef: readRef, expectedInstalledHash: null },
        noNativeExecutable,
      );
    } catch (caught) {
      error = caught;
    } finally {
      Map.prototype.get = original;
    }
    return { lookups, error };
  }
  const admitted = cacheProbe();
  assert.equal(admitted.error, undefined);
  assert.equal(
    admitted.lookups,
    1,
    'Selected audio payload is consumed once, without the generic 128 MiB lookup.',
  );
  const oversized = Buffer.alloc(25 * 1024 * 1024 + 1);
  const injected = cacheProbe(oversized);
  assert.match(String(injected.error), /缺少素材依赖或超过预算/);
  assert.equal(
    injected.lookups,
    1,
    'Audio ceiling applies at the first cached payload access.',
  );
  put(
    readRoot,
    '.aigame/local/shared-asset-inputs/' +
      readRef +
      '/blobs/' +
      hash(selectedBytes),
    oversized,
  );
  const stagedOversize = cacheProbe();
  assert.match(String(stagedOversize.error), /文件不存在或超过素材预算/);
  assert.equal(
    stagedOversize.lookups,
    0,
    'Actual oversized staged file is rejected before payload caching/consumption.',
  );
  assert(!existsSync(join(readRoot, 'assets/library-lock.json')));
  assert.equal(
    readdirSync(join(readRoot, '.aigame/local/shared-asset-preparation'))
      .length,
    0,
  );
  pass(
    'audio-payload-first-access-limit-and-single-lookup-with-staged-oversize-rejection',
  );
  put(out, 'result.json', {
    status: 'PASS_SCOPED',
    cases,
    passed: cases.length,
    failed: 0,
    ignored: 0,
    receipts,
    nativeExecutions: 0,
    limitation:
      'Selected installer/approved-file transaction checks only; no native playback, physical listening, complete C11 or C11-A2 matrix.',
  });
} catch (error) {
  put(out, 'result.json', {
    status: 'FAIL',
    cases,
    passed: cases.length,
    failed: 1,
    ignored: 0,
    receipts,
    error: String(error),
    stack: (error as Error).stack,
    nativeExecutions: 0,
  });
  throw error;
} finally {
  for (const value of registries) value.dispose();
  manager.closeProject();
}
