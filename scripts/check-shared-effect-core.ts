import assert from 'node:assert/strict';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { sharedEffectFixture } from './shared-effect-fixture.ts';
import { sharedAnimationFixture } from './shared-animation-fixture.ts';
import { captureSharedAsset } from '../studio/asset-library/capture.ts';
import {
  inspectProjectEffectSource,
  validateSharedEffect,
  validateSharedEffectSelection,
  SHARED_EFFECT_SOURCE_LIMIT,
} from '../studio/asset-library/effect.ts';
import {
  SharedAssetStore,
  validateRelease,
} from '../studio/asset-library/store.ts';
import { hash, json } from '../studio/asset-library/files.ts';
import type { SharedAssetRelease } from '../studio/contracts/shared-assets.ts';

const out = resolve(
  process.argv[2] ?? 'artifacts/shared-effect-core-' + Date.now(),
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
function put(root: string, path: string, bytes: Buffer) {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), bytes);
}
function release(
  f: ReturnType<typeof sharedEffectFixture>,
): SharedAssetRelease {
  return {
    version: 'shared-asset-release/6',
    libraryId: 'library:neutral',
    assetId: 'asset:neutral',
    revision: 1,
    name: 'Effect',
    tags: [],
    note: '',
    createdAt: '2026-11-06T00:00:00Z',
    previousHash: null,
    content: f.content,
  };
}
check('effect-release-six-and-source-selection-exact', (root) => {
  const f = sharedEffectFixture();
  assert.deepEqual(validateSharedEffect(f.content, f.files).source, f.source);
  assert.equal(validateRelease(release(f)).version, 'shared-asset-release/6');
  put(root, f.sourcePath, f.files.get(f.sourcePath)!);
  assert.equal(
    inspectProjectEffectSource(root, f.sourcePath).audio[0].clipResourceId,
    'audio:neutral',
  );
  for (const path of [
    'effects/../neutral.effect.json',
    'assets/x.effect.json',
    'effects/a\\b.effect.json',
    'effects/x.effect.json/extra',
  ])
    assert.throws(() =>
      validateSharedEffectSelection({
        sourcePath: path,
        sourceHash: f.content.effect!.sourceHash,
      }),
    );
  assert.throws(() =>
    validateRelease({ ...release(f), version: 'shared-asset-release/5' }),
  );
  const old = sharedAnimationFixture();
  assert.throws(() => validateRelease({ ...release(f), content: old.content }));
});
check('typed-roots-missing-extra-and-cross-kind-rejected', () => {
  const f = sharedEffectFixture();
  const alias = sharedEffectFixture();
  alias.source.effectId = alias.source.layers[0].meshResourceId;
  alias.content.resourceId = alias.source.effectId;
  alias.files.set(alias.sourcePath, json(alias.source));
  alias.refresh();
  assert.throws(() => validateSharedEffect(alias.content, alias.files), /身份/);
  const absent = structuredClone(f.content);
  absent.assets.pop();
  assert.throws(() => validateSharedEffect(absent, f.files));
  f.files.set('assets/unused.json', json({ ignored: true }));
  f.refresh();
  assert.throws(() => validateSharedEffect(f.content, f.files), /额外/);
  f.files.delete('assets/unused.json');
  f.source.audio[0].clipResourceId = f.source.layers[0].meshResourceId;
  f.files.set(f.sourcePath, json(f.source));
  f.refresh();
  assert.throws(() => validateSharedEffect(f.content, f.files));
});
check('model-source-and-pbr-closure-remain-authoritative', () => {
  const f = sharedEffectFixture();
  f.content.assets[0].source!.sourceHash = '0'.repeat(64);
  assert.throws(() => validateSharedEffect(f.content, f.files), /版本/);
  f.content.assets[0].source!.sourceHash = hash(f.files.get(f.modelPath)!);
  const model = JSON.parse(f.files.get(f.modelPath)!.toString());
  model.materials[0].baseColorTexture = { resourceId: 'image:missing' };
  const bytes = json(model);
  f.files.set(f.modelPath, bytes);
  f.content.assets[0].source!.sourceHash = hash(bytes);
  f.refresh();
  assert.throws(() => validateSharedEffect(f.content, f.files), /资源未就绪/);
  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aD1sAAAAASUVORK5CYII=',
    'base64',
  );
  f.files.set('assets/pbr.png', png);
  f.content.assets.push({
    id: 'image:missing',
    kind: 'image',
    status: 'ready',
    path: 'assets/pbr.png',
    mime: 'image/png',
    bytes: png.length,
    sha256: hash(png),
  });
  f.refresh();
  assert.equal(
    validateSharedEffect(f.content, f.files).source.effectId,
    f.source.effectId,
  );
});
check('pcm-full-decode-and-end-time-not-only-container', () => {
  const f = sharedEffectFixture();
  f.source.audio[0].delayTicks = 59;
  f.files.set(f.sourcePath, json(f.source));
  f.refresh();
  assert.throws(
    () => validateSharedEffect(f.content, f.files),
    /duration|时长/i,
  );
  f.source.audio[0].delayTicks = 2;
  f.files.set(f.sourcePath, json(f.source));
  const clip = f.content.assets.find((asset) => asset.kind === 'audio')!;
  const wave = Buffer.from(f.files.get(clip.path)!);
  wave.writeUInt16LE(3, 20); // PCM float format with a mismatched 16-bit layout.
  f.files.set(clip.path, wave);
  clip.sha256 = hash(wave);
  f.refresh();
  assert.throws(() => validateSharedEffect(f.content, f.files));
});
check('bounded-source-unique-path-and-capture-guard-before-native', (root) => {
  const f = sharedEffectFixture();
  put(
    root,
    'assets/asset-manifest.json',
    json({ schemaVersion: '1.0.0', assets: f.content.assets }),
  );
  put(root, f.sourcePath, f.files.get(f.sourcePath)!);
  assert.throws(
    () =>
      captureSharedAsset(
        root,
        f.source.effectId,
        'NATIVE_MUST_NOT_RUN',
        null,
        undefined,
        { sourcePath: f.sourcePath, sourceHash: '0'.repeat(64) },
      ),
    /已变化/,
  );
  f.files.set('effects/unselected.effect.json', f.files.get(f.sourcePath)!);
  f.refresh();
  assert.throws(() => validateSharedEffect(f.content, f.files), /一个/);
  put(root, f.sourcePath, Buffer.alloc(SHARED_EFFECT_SOURCE_LIMIT + 1));
  assert.throws(() => inspectProjectEffectSource(root, f.sourcePath), /预算/);
});
check('explicit-audio-metadata-only-and-old-audio-boundary', () => {
  const f = sharedEffectFixture(),
    clip = f.content.assets.find((asset) => asset.kind === 'audio')!;
  clip.source = { path: 'private/unrelated-project.json', type: 'generated' };
  clip.provenance = 'assets/audio-origin.json';
  clip.provenanceSha256 = hash(json({ provider: 'neutral' }));
  f.files.set(clip.provenance, json({ provider: 'neutral' }));
  f.refresh();
  assert.equal(validateSharedEffect(f.content, f.files).audio.size, 1);
  clip.provenanceSha256 = '0'.repeat(64);
  assert.throws(() => validateSharedEffect(f.content, f.files), /摘要/);
  assert.throws(() =>
    validateRelease({
      ...release(f),
      version: 'shared-asset-release/4',
      content: {
        ...f.content,
        kind: 'audio',
        effect: undefined,
        resourceId: clip.id,
      },
    }),
  );
});
check('immutable-publish-reread-and-stale-head', (root) => {
  const f = sharedEffectFixture(),
    store = SharedAssetStore.initialize(join(root, 'library'));
  const metadata = { name: 'Neutral effect', tags: [], note: '' };
  const a = store.draft(f, metadata),
    published = store.publish(a.draftHash);
  assert.deepEqual(
    store.payload(published.assetId, 1, published.releaseHash).files,
    f.files,
  );
  const b = store.draft(f, { ...metadata, assetId: published.assetId });
  const c = store.draft(f, {
    ...metadata,
    name: 'New name',
    assetId: published.assetId,
  });
  store.publish(c.draftHash);
  assert.throws(() => store.publish(b.draftHash), /新版本/);
  const file = f.content.files[0];
  put(store.root, 'blobs/sha256/' + file.sha256, Buffer.alloc(file.bytes));
  assert.throws(
    () => store.payload(published.assetId, 1, published.releaseHash),
    /损坏/,
  );
});
check('forged-hash-valid-invalid-effect-cannot-publish', (root) => {
  const f = sharedEffectFixture(),
    store = SharedAssetStore.initialize(join(root, 'library'));
  f.source.layers[0].burst.startTick = 4;
  f.files.set(f.sourcePath, json(f.source));
  f.refresh();
  const forged = { ...release(f), libraryId: store.libraryId },
    bytes = json(forged),
    draftHash = hash(bytes);
  put(store.root, 'drafts/' + draftHash + '.json', bytes);
  for (const file of f.content.files)
    put(store.root, 'blobs/sha256/' + file.sha256, f.files.get(file.path)!);
  assert.throws(() => store.publish(draftHash));
  assert.deepEqual(store.list(), []);
});
const result = {
  version: 'shared-effect-core-checks/1',
  cases,
  passed: cases.filter((c) => c.status === 'PASS').length,
  failed: cases.filter((c) => c.status === 'FAIL').length,
  ignored: 0,
  scope:
    'Pure TS closure/release checks using generated neutral GLB/PCM. No native capture-readiness, install publication, GPU, preview, UI or ordinary gameplay qualification.',
};
writeFileSync(join(out, 'result.json'), json(result));
if (result.failed) process.exitCode = 1;
