import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { sharedAnimationFixture } from './shared-animation-fixture.ts';
import {
  inspectProjectAnimationSource,
  parseSharedAnimationSource,
  SHARED_ANIMATION_SOURCE_LIMIT,
  validateSharedAnimation,
} from '../studio/asset-library/animation.ts';
import {
  SharedAssetStore,
  validateRelease,
} from '../studio/asset-library/store.ts';
import { hash, json } from '../studio/asset-library/files.ts';
import type { SharedAssetRelease } from '../studio/contracts/shared-assets.ts';

const out = resolve(
  process.argv[2] ?? 'artifacts/shared-animation-core-' + Date.now(),
);
assert(!existsSync(out), 'Evidence directory must be new.');
mkdirSync(out, { recursive: true });
const cases: Array<{ id: string; status: string; error?: string }> = [];
function check(id: string, run: (root: string) => void) {
  const root = join(out, id);
  mkdirSync(root);
  try {
    run(root);
    cases.push({ id, status: 'PASS' });
    console.log('PASS', id);
  } catch (error) {
    cases.push({ id, status: 'FAIL', error: String(error) });
    console.error('FAIL', id, error);
  }
}
function release(
  fixture: ReturnType<typeof sharedAnimationFixture>,
): SharedAssetRelease {
  return {
    version: 'shared-asset-release/5',
    libraryId: 'library:neutral',
    assetId: 'asset:neutral',
    revision: 1,
    name: 'Neutral animation',
    tags: [],
    note: '',
    createdAt: '2026-11-06T00:00:00Z',
    previousHash: null,
    content: fixture.content,
  };
}
function put(root: string, path: string, bytes: Buffer) {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), bytes);
}
check('selected-source-all-clips-and-independent-payload', (root) => {
  const f = sharedAnimationFixture(),
    original = Buffer.from(f.files.get(f.sourcePath)!);
  put(root, f.sourcePath, original);
  const inspected = inspectProjectAnimationSource(root, f.sourcePath);
  assert.equal(inspected.sourceHash, hash(original));
  assert.equal(inspected.clips.length, 2);
  assert.equal(inspected.clips[1].durationTicks, 60.25);
  assert.equal(inspected.previewClipId, f.source.clips[0].id);
  const result = validateSharedAnimation(f.content, f.files);
  assert.deepEqual(result.source, f.source);
  assert.equal(result.skin.meshPartId, 'part:strip');
  assert.equal(result.model.parts[0].geometry.kind, 'controlMesh');
  assert.equal(result.source.nodes.length, 1);
  result.source.clips[0].durationTicks = 1;
  assert.deepEqual(f.files.get(f.sourcePath), original);
});
check('profile-and-portable-path-reject-without-trimming', (root) => {
  const f = sharedAnimationFixture();
  const legacy = readFileSync(
    new URL(
      '../tests/fixtures/animation/deformation-strip.animation.json',
      import.meta.url,
    ),
  );
  assert.throws(() => parseSharedAnimationSource(legacy), /节点动作/);
  const multiple = structuredClone(f.source);
  multiple.skins.push({ ...multiple.skins[0], id: 'skin:other' });
  assert.throws(() => parseSharedAnimationSource(json(multiple)), /单个 skin/);
  const noClips = structuredClone(f.source);
  noClips.clips = [];
  assert.throws(() => parseSharedAnimationSource(json(noClips)));
  assert.throws(() =>
    parseSharedAnimationSource(json({ ...f.source, schemaVersion: '9.0.0' })),
  );
  for (const path of [
    'animations/中文.animation.json',
    'animations/../bad.animation.json',
    'animations/' + 'a'.repeat(241) + '.animation.json',
  ])
    assert.throws(() => inspectProjectAnimationSource(root, path));
  assert.throws(
    () =>
      parseSharedAnimationSource(
        Buffer.alloc(SHARED_ANIMATION_SOURCE_LIMIT + 1),
      ),
    /4 MiB/,
  );
});
check('skin-weights-model-link-and-revision-fail-closed', () => {
  for (const mutate of [
    (f: ReturnType<typeof sharedAnimationFixture>) => {
      f.source.skins[0].vertices[0].influences[0].weight = 0.25;
    },
    (f: ReturnType<typeof sharedAnimationFixture>) => {
      f.source.skins[0].vertices[0].vertexId = 'vertex:missing';
    },
    (f: ReturnType<typeof sharedAnimationFixture>) => {
      f.source.skins[0].meshPartId = 'part:missing';
    },
  ]) {
    const f = sharedAnimationFixture();
    mutate(f);
    f.files.set(f.sourcePath, json(f.source));
    f.refresh();
    assert.throws(() => validateSharedAnimation(f.content, f.files));
  }
  for (const field of ['skinId', 'meshResourceId', 'previewClipId'] as const) {
    const f = sharedAnimationFixture();
    f.content.animation![field] = 'missing:value';
    assert.throws(() => validateSharedAnimation(f.content, f.files));
  }
  const f = sharedAnimationFixture();
  f.content.assets[0].source!.sourceHash = '0'.repeat(64);
  assert.throws(() => validateSharedAnimation(f.content, f.files), /stale/);
});
check('exact-closure-file-budgets-and-source-identity', () => {
  const missing = sharedAnimationFixture();
  missing.files.delete(missing.modelPath);
  assert.throws(() => validateSharedAnimation(missing.content, missing.files));
  const corrupt = sharedAnimationFixture();
  corrupt.files.get(corrupt.sourcePath)![0] ^= 1;
  assert.throws(
    () => validateSharedAnimation(corrupt.content, corrupt.files),
    /摘要/,
  );
  const extra = sharedAnimationFixture();
  extra.files.set('assets/unrelated.json', json({ unrelated: true }));
  extra.refresh();
  assert.throws(
    () => validateSharedAnimation(extra.content, extra.files),
    /额外/,
  );
  const oversized = sharedAnimationFixture();
  oversized.files.set(oversized.modelPath, Buffer.alloc(16_000_001));
  oversized.refresh();
  assert.throws(
    () => validateSharedAnimation(oversized.content, oversized.files),
    /超过预算/,
  );
  const total = sharedAnimationFixture();
  total.content.files[0].bytes = 256 * 1024 * 1024 + 1;
  assert.throws(() => validateRelease(release(total)));
  const wrong = sharedAnimationFixture();
  wrong.content.resourceId = 'animation:wrong';
  assert.throws(
    () => validateSharedAnimation(wrong.content, wrong.files),
    /身份/,
  );
});
check('release-version-and-selected-animation-path-only', () => {
  const f = sharedAnimationFixture();
  assert.equal(validateRelease(release(f)).version, 'shared-asset-release/5');
  for (const version of ['1', '2', '3', '4'])
    assert.throws(() =>
      validateRelease({
        ...release(f),
        version: 'shared-asset-release/' + version,
      } as SharedAssetRelease),
    );
  const other = sharedAnimationFixture();
  other.content.kind = 'model';
  other.content.resourceId = other.content.assets[0].id;
  assert.throws(() =>
    validateRelease({ ...release(other), version: 'shared-asset-release/2' }),
  );
  for (const location of ['files', 'sourceGuards'] as const) {
    const f = sharedAnimationFixture();
    f.content[location].push({
      path: 'animations/other.animation.json',
      bytes: 0,
      sha256: hash(''),
    });
    assert.throws(() => validateRelease(release(f)), /明确选择/);
  }
  const unknown = sharedAnimationFixture();
  Object.assign(unknown.content.animation!, { hidden: true });
  assert.throws(() => validateRelease(release(unknown)), /描述/);
  const staticModel = sharedAnimationFixture();
  delete staticModel.content.animation;
  staticModel.content.kind = 'model';
  staticModel.content.resourceId = staticModel.content.assets[0].id;
  staticModel.files.delete(staticModel.sourcePath);
  staticModel.content.files = staticModel.content.files.filter(
    (file) => file.path !== staticModel.sourcePath,
  );
  staticModel.content.payloadBytes = staticModel.content.files.reduce(
    (n, file) => n + file.bytes,
    0,
  );
  staticModel.content.sourceProject = {
    id: 'project:neutral',
    name: 'Neutral',
  };
  for (const version of ['1', '2', '3', '4'])
    assert.equal(
      validateRelease({
        ...release(staticModel),
        version: 'shared-asset-release/' + version,
      } as SharedAssetRelease).content.kind,
      'model',
    );
});
check('pbr-channel-and-explicit-metadata-closure', () => {
  const f = sharedAnimationFixture();
  const recipe = JSON.parse(f.files.get(f.modelPath)!.toString('utf8'));
  recipe.materials[0].sourceMaterialId = 'material:shared';
  f.files.set(f.modelPath, json(recipe));
  f.content.assets[0].source!.sourceHash = hash(f.files.get(f.modelPath)!);
  const material = json({
    schemaVersion: '1.0.0',
    materialId: 'material:shared',
    name: 'Neutral PBR',
    baseColor: [1, 1, 1, 1],
    pbr: { metallic: 0.2, roughness: 0.8 },
    ...Object.fromEntries(
      [
        'baseColorTexture',
        'emissiveTexture',
        'normalTexture',
        'metallicRoughnessTexture',
        'occlusionTexture',
      ].map((channel) => [channel, { resourceId: 'image:neutral' }]),
    ),
  });
  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aD1sAAAAASUVORK5CYII=',
    'base64',
  );
  const metadata = json({ original: 'neutral authored fixture' });
  f.files.set('assets/pbr.material.json', material);
  f.files.set('assets/pbr.png', png);
  f.files.set('assets/origin.json', metadata);
  f.content.assets.push(
    {
      id: 'material:shared',
      kind: 'material',
      path: 'assets/pbr.material.json',
      status: 'ready',
      mime: 'application/json',
      bytes: material.length,
      sha256: hash(material),
      provenance: 'assets/origin.json',
      provenanceSha256: hash(metadata),
    },
    {
      id: 'image:neutral',
      kind: 'image',
      path: 'assets/pbr.png',
      status: 'ready',
      mime: 'image/png',
      bytes: png.length,
      sha256: hash(png),
    },
  );
  f.refresh();
  assert.equal(
    validateSharedAnimation(f.content, f.files).source.clips.length,
    2,
  );
  const absent = structuredClone(f.content);
  absent.assets = absent.assets.filter((asset) => asset.id !== 'image:neutral');
  assert.throws(() => validateSharedAnimation(absent, f.files), /资源未就绪/);
  f.content.assets[1].provenanceSha256 = '0'.repeat(64);
  assert.throws(
    () => validateSharedAnimation(f.content, f.files),
    /元数据摘要/,
  );
});
check('immutable-publication-reread-and-stale-head', (root) => {
  const f = sharedAnimationFixture(),
    store = SharedAssetStore.initialize(join(root, 'library'));
  const input = {
    name: 'Neutral',
    tags: [],
    note: 'No native model readiness claimed by pure fixture.',
  };
  const first = store.draft(f, input);
  assert.equal(first.release.version, 'shared-asset-release/5');
  const published = store.publish(first.draftHash);
  const read = store.payload(published.assetId, 1, published.releaseHash);
  assert.deepEqual(read.files.get(f.sourcePath), f.files.get(f.sourcePath));
  const a = store.draft(f, { ...input, assetId: published.assetId, note: 'A' });
  const b = store.draft(f, { ...input, assetId: published.assetId, note: 'B' });
  store.publish(a.draftHash);
  assert.throws(() => store.publish(b.draftHash), /新版本/);
  assert.equal(
    store.read(published.assetId, 1).releaseHash,
    published.releaseHash,
  );
  writeFileSync(
    join(store.root, 'blobs/sha256', f.content.animation!.sourceHash),
    Buffer.from('{}'),
  );
  assert.throws(
    () => store.payload(published.assetId, 1, published.releaseHash),
    /损坏/,
  );
});
check('publish-revalidates-valid-hash-but-invalid-source', (root) => {
  const f = sharedAnimationFixture(),
    store = SharedAssetStore.initialize(join(root, 'library'));
  f.source.skins[0].vertices[0].vertexId = 'vertex:foreign';
  f.files.set(f.sourcePath, json(f.source));
  f.refresh();
  const forged = { ...release(f), libraryId: store.libraryId },
    bytes = json(forged),
    draftHash = hash(bytes);
  put(store.root, 'drafts/' + draftHash + '.json', bytes);
  for (const file of f.content.files)
    put(store.root, 'blobs/sha256/' + file.sha256, f.files.get(file.path)!);
  assert.throws(() => store.publish(draftHash), /vertex|Vertex|vertices/i);
  assert.deepEqual(store.list(), []);
});
const result = {
  version: 'shared-animation-core-checks/1',
  scope:
    'Pure TS source/link/release checks; no native readiness, GPU, preview, install or game execution.',
  cases,
  passed: cases.filter((c) => c.status === 'PASS').length,
  failed: cases.filter((c) => c.status === 'FAIL').length,
  ignored: 0,
};
writeFileSync(join(out, 'result.json'), json(result));
if (result.failed) process.exitCode = 1;
