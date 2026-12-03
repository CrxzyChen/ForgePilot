import assert from 'node:assert/strict';
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  truncateSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import {
  SharedAssetStore,
  validateRelease,
} from '../studio/asset-library/store.ts';
import { draftLibrarySource } from '../studio/asset-library/source-import.ts';
import { captureSharedAsset } from '../studio/asset-library/capture.ts';
import {
  SHARED_AUDIO_FILE_LIMIT,
  validateSharedAudio,
} from '../studio/asset-library/audio.ts';
import { nativeAudioWaveMetadata } from '../studio/compiler/native-audio-wave.ts';
import { hash, json } from '../studio/asset-library/files.ts';
import type {
  SharedAssetRecord,
  SharedAssetRelease,
} from '../studio/contracts/shared-assets.ts';

const out = resolve(
  process.argv[2] ?? 'artifacts/shared-audio-core-' + Date.now(),
);
assert(!existsSync(out), 'Evidence output must be new.');
mkdirSync(out, { recursive: true });
const cases: { id: string; status: string; error?: string }[] = [];
function check(id: string, body: (root: string) => void) {
  const root = join(out, id);
  mkdirSync(root);
  try {
    body(root);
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
function wav(
  codec = 1,
  bits = 16,
  data = Buffer.from([0, 0, 0, 64, 0, 192, 0, 0]),
) {
  const bytes = Buffer.alloc(44 + data.length + (data.length % 2));
  bytes.write('RIFF');
  bytes.writeUInt32LE(bytes.length - 8, 4);
  bytes.write('WAVEfmt ', 8);
  bytes.writeUInt32LE(16, 16);
  bytes.writeUInt16LE(codec, 20);
  bytes.writeUInt16LE(1, 22);
  bytes.writeUInt32LE(192000, 24);
  bytes.writeUInt32LE((192000 * bits) / 8, 28);
  bytes.writeUInt16LE(bits / 8, 32);
  bytes.writeUInt16LE(bits, 34);
  bytes.write('data', 36);
  bytes.writeUInt32LE(data.length, 40);
  data.copy(bytes, 44);
  return bytes;
}
const metadata = {
  name: 'Neutral clip',
  tags: ['neutral'],
  note: 'Original synthetic PCM, no device playback.',
};
function sourceDraft(
  store: SharedAssetStore,
  root: string,
  bytes: Buffer,
  assetId?: string,
) {
  put(root, 'neutral.wav', bytes);
  return draftLibrarySource(
    store,
    join(root, 'cache'),
    {
      metadata: { ...metadata, ...(assetId ? { assetId } : {}) },
      license: 'original-neutral-test',
      source: { files: [join(root, 'neutral.wav')] },
      dependencies: [],
    },
    join(root, 'deliberately-absent-inspector.exe'),
  );
}
function authored(root: string, bytes = wav()) {
  const record: SharedAssetRecord = {
    id: 'neutral:clip',
    kind: 'audio',
    path: 'assets/audio/neutral.wav',
    mime: 'audio/wav',
    status: 'ready',
    sha256: hash(bytes),
    bytes: bytes.length,
    source: {
      type: 'local-authored',
      generator: { path: 'scripts/do-not-collect.ts' },
      license: 'neutral',
    },
    provenancePath: 'assets/provenance/neutral.json',
    importSettings: {},
  };
  put(root, record.path, bytes);
  put(root, record.provenancePath!, json({ original: true }));
  const save = () =>
    put(
      root,
      'assets/asset-manifest.json',
      json({
        schemaVersion: '1.0.0',
        assets: [
          record,
          {
            ...record,
            id: 'neutral:unselected',
            path: 'assets/audio/not-read.wav',
            sha256: '0'.repeat(64),
          },
        ],
      }),
    );
  save();
  return { record, save };
}

check('standalone-original-bytes-and-no-project', (root) => {
  const store = SharedAssetStore.initialize(join(root, 'library')),
    bytes = wav();
  const draft = sourceDraft(store, root, bytes);
  assert.equal(draft.release.version, 'shared-asset-release/4');
  assert.equal(draft.release.content.kind, 'audio');
  assert.equal(draft.release.content.sourceProject, null);
  assert.deepEqual(draft.release.content.sourceGuards, []);
  assert.equal(
    draft.release.content.provenance[0].license,
    'original-neutral-test',
  );
  const published = store.publish(draft.draftHash);
  const payload = store.payload(published.assetId, 1, published.releaseHash);
  assert.equal(payload.files.size, 1);
  assert(
    payload.files.get(payload.release.content.assets[0].path)!.equals(bytes),
  );
  assert.deepEqual(validateSharedAudio(bytes), {
    sampleRate: 192000,
    channels: 1,
    frames: 4,
    decodedBytes: 16,
  });
  assert.deepEqual(readdirSync(join(root, 'cache')), []);
  assert(!existsSync(join(store.root, 'project.aigame.json')));
});

check('selected-clip-explicit-provenance-only', (root) => {
  const { record } = authored(root),
    bytes = readFileSync(join(root, record.path));
  const captured = captureSharedAsset(root, record.id, 'absent.exe', {
    id: 'neutral',
    name: 'Neutral',
  });
  assert.deepEqual(
    captured.content.assets.map((a) => a.id),
    [record.id],
  );
  assert.deepEqual(
    [...captured.files.keys()],
    [record.path, record.provenancePath],
  );
  assert(captured.files.get(record.path)!.equals(bytes));
  assert.deepEqual(captured.content.provenance, [record.source]);
  assert.equal(captured.content.sourceGuards.length, 3);
  const store = SharedAssetStore.initialize(join(root, 'library'));
  const draft = store.draft(captured, metadata);
  store.publish(draft.draftHash);
  assert.equal(
    store.payload(draft.release.assetId, 1, draft.draftHash).files.size,
    2,
  );
});

check('release-four-single-clip-and-old-versions', (root) => {
  const store = SharedAssetStore.initialize(join(root, 'library'));
  const release = sourceDraft(store, root, wav()).release;
  for (const version of [
    'shared-asset-release/1',
    'shared-asset-release/2',
    'shared-asset-release/3',
  ] as const)
    assert.throws(() => validateRelease({ ...release, version }), /依赖闭包/);
  const extra = structuredClone(release);
  extra.content.assets.push({
    ...extra.content.assets[0],
    id: 'neutral:extra',
  });
  assert.throws(() => validateRelease(extra), /一个有界 WAV/);
  const hidden = structuredClone(release);
  hidden.content.kind = 'model';
  assert.throws(() => validateRelease(hidden), /资源记录/);
  const extraFile = structuredClone(release);
  extraFile.content.files.push({
    path: 'assets/unselected.wav',
    bytes: 0,
    sha256: hash(''),
  });
  assert.throws(() => validateRelease(extraFile), /一个有界 WAV/);
  for (const version of [
    'shared-asset-release/1',
    'shared-asset-release/2',
    'shared-asset-release/3',
  ] as const) {
    const old = structuredClone(release);
    old.version = version;
    old.content.kind = 'material';
    old.content.sourceProject = { id: 'neutral', name: 'Neutral' };
    old.content.assets[0].kind = 'material';
    assert.equal(validateRelease(old).version, version);
  }
  const environment = structuredClone(release);
  environment.version = 'shared-asset-release/3';
  environment.content.kind = 'environment';
  environment.content.assets = [];
  environment.content.files[0].path =
    'assets/environments/neutral.environment.json';
  assert.equal(validateRelease(environment).version, 'shared-asset-release/3');
});

check('complete-pcm-not-header-and-input-cleanup', (root) => {
  const pcm = Buffer.alloc(4);
  pcm.writeFloatLE(NaN);
  const bad = wav(3, 32, pcm);
  assert.equal(nativeAudioWaveMetadata(bad).frames, 1);
  assert.throws(() => validateSharedAudio(bad), /Nonfinite/);
  const store = SharedAssetStore.initialize(join(root, 'library'));
  assert.throws(() => sourceDraft(store, root, bad), /Nonfinite/);
  assert.deepEqual(readdirSync(join(root, 'cache')), []);
  assert.deepEqual(store.list(), []);
  const malformed = wav();
  malformed.writeUInt32LE(100, 40);
  assert.throws(() => validateSharedAudio(malformed), /PCM RIFF/);
  const input = {
    metadata,
    license: 'neutral',
    source: { files: [join(root, 'unsupported.mp3')] },
    dependencies: [],
  };
  assert.throws(
    () => draftLibrarySource(store, join(root, 'cache'), input, 'absent.exe'),
    /MP3\/OGG/,
  );
  input.source.files = [join(root, 'one.wav'), join(root, 'two.wav')];
  assert.throws(
    () => draftLibrarySource(store, join(root, 'cache'), input, 'absent.exe'),
    /只能选择一个/,
  );
  assert.deepEqual(readdirSync(join(root, 'cache')), []);
});

check('file-decoded-metadata-and-source-budgets', (root) => {
  const store = SharedAssetStore.initialize(join(root, 'library'));
  put(root, 'huge.wav', wav());
  truncateSync(join(root, 'huge.wav'), SHARED_AUDIO_FILE_LIMIT + 1);
  assert.throws(
    () =>
      draftLibrarySource(
        store,
        join(root, 'cache'),
        {
          metadata,
          license: 'neutral',
          source: { files: [join(root, 'huge.wav')] },
          dependencies: [],
        },
        'absent.exe',
      ),
    /超过素材预算/,
  );
  assert.throws(
    () => validateSharedAudio(wav(1, 8, Buffer.alloc(16 * 1024 * 1024 + 1))),
    /PCM RIFF/,
  );
  const { record, save } = authored(root);
  record.provenance = record.provenancePath;
  record.provenanceSha256 = '0'.repeat(64);
  save();
  assert.throws(
    () => captureSharedAsset(root, record.id, 'absent.exe', null),
    /元数据摘要不符/,
  );
  delete record.provenance;
  delete record.provenanceSha256;
  save();
  put(root, record.provenancePath!, Buffer.from('{invalid'));
  assert.throws(
    () => captureSharedAsset(root, record.id, 'absent.exe', null),
    /有效 JSON/,
  );
  const release = sourceDraft(store, root, wav()).release;
  release.content.provenance = [{ text: 'x'.repeat(2 * 1024 * 1024) }];
  assert.throws(() => validateRelease(release), /一个有界 WAV/);
});

check('immutable-publish-rereads-hash-and-full-pcm', (root) => {
  const store = SharedAssetStore.initialize(join(root, 'library'));
  const draft = sourceDraft(store, root, wav());
  put(
    store.root,
    'blobs/sha256/' + draft.release.content.assets[0].sha256,
    Buffer.alloc(wav().length),
  );
  assert.throws(() => store.publish(draft.draftHash), /依赖损坏/);
  assert.deepEqual(store.list(), []);
  const raw = Buffer.alloc(4);
  raw.writeFloatLE(Infinity);
  const bad = wav(3, 32, raw);
  const forged = structuredClone(draft.release);
  forged.assetId = 'neutral:forged';
  forged.content.assets[0].bytes = bad.length;
  forged.content.assets[0].sha256 = hash(bad);
  forged.content.files[0].bytes = bad.length;
  forged.content.files[0].sha256 = hash(bad);
  forged.content.payloadBytes = bad.length;
  const releaseBytes = json(forged);
  put(store.root, 'drafts/' + hash(releaseBytes) + '.json', releaseBytes);
  put(store.root, 'blobs/sha256/' + hash(bad), bad);
  assert.throws(() => store.publish(hash(releaseBytes)), /Nonfinite/);
  assert.deepEqual(store.list(), []);
});

check('stale-head-rejected-and-earlier-bytes-retained', (root) => {
  const store = SharedAssetStore.initialize(join(root, 'library')),
    first = wav();
  const initial = sourceDraft(store, root, first),
    summary = store.publish(initial.draftHash);
  const next = sourceDraft(
    store,
    root,
    wav(1, 16, Buffer.from([1, 0, 2, 0])),
    summary.assetId,
  );
  const stale = sourceDraft(
    store,
    root,
    wav(1, 16, Buffer.from([3, 0, 4, 0])),
    summary.assetId,
  );
  store.publish(next.draftHash);
  assert.throws(() => store.publish(stale.draftHash), /已有新版本/);
  assert.equal(store.revisions(summary.assetId).length, 2);
  const old = store.payload(summary.assetId, 1, summary.releaseHash);
  assert(old.files.get(old.release.content.assets[0].path)!.equals(first));
  assert.equal(
    store.read(summary.assetId, 2, next.draftHash).release.previousHash,
    summary.releaseHash,
  );
});

const result = {
  version: 'shared-audio-core-check/1',
  scope: 'Cold library core only; no native/device/UI/project installation.',
  cases,
  passed: cases.filter((c) => c.status === 'PASS').length,
  failed: cases.filter((c) => c.status === 'FAIL').length,
  sources: Object.fromEntries(
    [
      'studio/asset-library/audio.ts',
      'studio/asset-library/capture.ts',
      'studio/asset-library/store.ts',
      'studio/asset-library/source-import.ts',
      'studio/compiler/native-audio-wave.ts',
      'scripts/check-shared-audio-core.ts',
    ].map((path) => [path, hash(readFileSync(resolve(path)))]),
  ),
};
writeFileSync(join(out, 'result.json'), json(result));
process.exitCode = result.failed ? 1 : 0;
