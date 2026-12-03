/// <reference types="node" />
import assert from 'node:assert/strict';
import {
  closeSync,
  existsSync,
  ftruncateSync,
  mkdirSync,
  openSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { previewSharedAsset } from '../studio/asset-library/preview.ts';
import { hash, json } from '../studio/asset-library/files.ts';
import { SHARED_AUDIO_FILE_LIMIT } from '../studio/asset-library/audio.ts';
import type { SharedAssetRelease } from '../studio/contracts/shared-assets.ts';
import { PreviewRequestOwner } from '../studio/electron/renderer/features/shared-assets/preview-request-owner.ts';
import {
  SharedAudioPreviewSession,
  type AudioPreviewState,
  type PreviewMedia,
} from '../studio/electron/renderer/features/shared-assets/shared-audio-preview.ts';

const out = resolve(
  process.argv[2] ?? 'artifacts/shared-audio-preview-' + Date.now(),
);
assert(!existsSync(out), 'Use a new evidence directory.');
mkdirSync(join(out, 'blobs/sha256'), { recursive: true });
const cases: Array<{ id: string; status: 'PASS' | 'FAIL'; error?: string }> =
  [];
async function check(id: string, run: () => unknown) {
  try {
    await run();
    cases.push({ id, status: 'PASS' });
    console.log('PASS', id);
  } catch (error) {
    cases.push({ id, status: 'FAIL', error: String(error) });
    console.error('FAIL', id, error);
  }
  writeFileSync(
    join(out, 'result.json'),
    json({
      version: 'shared-audio-preview-check/1',
      cases,
      realBrowserPlayback: 'NOT_RUN',
      nativePlayback: 'NOT_RUN',
    }),
  );
}
function deferred() {
  let resolve!: () => void, reject!: (reason: Error) => void;
  const promise = new Promise<void>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}
class Media implements PreviewMedia {
  src = '';
  currentTime = 0;
  preload = '';
  autoplay = true;
  error: { code: number } | null = null;
  playCalls = 0;
  pauseCalls = 0;
  loadCalls = 0;
  readonly plays: ReturnType<typeof deferred>[] = [];
  readonly listeners = new Map<string, Set<() => void>>();
  play() {
    this.playCalls++;
    const next = deferred();
    this.plays.push(next);
    return next.promise;
  }
  pause() {
    this.pauseCalls++;
  }
  load() {
    this.loadCalls++;
  }
  removeAttribute(name: string) {
    assert.equal(name, 'src');
    this.src = '';
  }
  addEventListener(name: string, listener: () => void) {
    if (!this.listeners.has(name)) this.listeners.set(name, new Set());
    this.listeners.get(name)!.add(listener);
  }
  removeEventListener(name: string, listener: () => void) {
    this.listeners.get(name)?.delete(listener);
  }
  emit(name: string) {
    for (const callback of this.listeners.get(name) ?? []) callback();
  }
  get listenerCount() {
    return [...this.listeners.values()].reduce(
      (sum, listeners) => sum + listeners.size,
      0,
    );
  }
}
function fixture() {
  const media = new Media(),
    states: AudioPreviewState[] = [];
  const session = new SharedAudioPreviewSession(
    media,
    'data:audio/wav;base64,original',
    (state) => states.push(state),
  );
  return { media, session, states, state: () => states.at(-1)! };
}
function wave(float = false) {
  const width = float ? 4 : 2,
    bytes = Buffer.alloc(44 + 16 * width);
  bytes.write('RIFF', 0);
  bytes.writeUInt32LE(bytes.length - 8, 4);
  bytes.write('WAVEfmt ', 8);
  bytes.writeUInt32LE(16, 16);
  bytes.writeUInt16LE(float ? 3 : 1, 20);
  bytes.writeUInt16LE(1, 22);
  bytes.writeUInt32LE(8000, 24);
  bytes.writeUInt32LE(8000 * width, 28);
  bytes.writeUInt16LE(width, 32);
  bytes.writeUInt16LE(width * 8, 34);
  bytes.write('data', 36);
  bytes.writeUInt32LE(bytes.length - 44, 40);
  for (let i = 0; i < 16; i++) {
    if (float) bytes.writeFloatLE(i / 32, 44 + i * width);
    else bytes.writeInt16LE(i * 1024 - 8192, 44 + i * width);
  }
  return bytes;
}
function release(bytes: Buffer): SharedAssetRelease {
  const sha256 = hash(bytes);
  writeFileSync(join(out, 'blobs/sha256', sha256), bytes);
  return {
    version: 'shared-asset-release/4',
    libraryId: 'library:audio-preview',
    assetId: 'asset:audition',
    revision: 2,
    name: '短提示',
    tags: [],
    note: '',
    createdAt: '2026-11-06T00:00:00.000Z',
    previousHash: 'b'.repeat(64),
    content: {
      kind: 'audio',
      resourceId: 'audio:audition',
      assets: [
        {
          id: 'audio:audition',
          path: 'assets/audio/audition.wav',
          kind: 'audio',
          mime: 'audio/wav',
          bytes: bytes.length,
          sha256,
          status: 'ready',
        },
      ],
      files: [
        { path: 'assets/audio/audition.wav', bytes: bytes.length, sha256 },
      ],
      sourceProject: null,
      provenance: [],
      sourceGuards: [],
      payloadBytes: bytes.length,
    },
  };
}

await check(
  'original-wav-preview-retains-persisted-release-and-file-identities',
  async () => {
    const bytes = wave(),
      source = release(bytes);
    // A valid release serialized with other whitespace must retain its real stored identity.
    const persisted = Buffer.from(JSON.stringify(source, null, 4) + '\n\n'),
      releaseHash = hash(persisted);
    assert.notEqual(releaseHash, hash(json(source)));
    const preview = await previewSharedAsset(
      out,
      source,
      'not-used-for-audio',
      undefined,
      releaseHash,
    );
    assert.equal(preview.kind, 'audio');
    if (preview.kind !== 'audio') throw new Error('Audio preview missing');
    assert.deepEqual(preview.identity, {
      libraryId: source.libraryId,
      assetId: source.assetId,
      revision: 2,
      releaseHash,
      resourceId: source.content.resourceId,
      fileHash: hash(bytes),
    });
    assert.deepEqual(preview.metadata, {
      sampleRate: 8000,
      channels: 1,
      frames: 16,
      decodedBytes: 64,
    });
    assert.deepEqual(
      Buffer.from(
        preview.dataUrl.slice('data:audio/wav;base64,'.length),
        'base64',
      ),
      bytes,
    );
    assert.equal(preview.bytes, bytes.length);
    assert(!('samples' in preview.metadata));
    assert(
      preview.dataUrl.length <=
        'data:audio/wav;base64,'.length +
          4 * Math.ceil(SHARED_AUDIO_FILE_LIMIT / 3),
    );
  },
);
await check(
  'preview-rejects-nonfinite-samples-identity-and-file-budget-before-playback',
  async () => {
    const invalid = wave(true);
    invalid.writeFloatLE(NaN, invalid.length - 4);
    await assert.rejects(
      previewSharedAsset(
        out,
        release(invalid),
        'unused',
        undefined,
        'c'.repeat(64),
      ),
      /Nonfinite/,
    );
    const source = release(wave());
    await assert.rejects(previewSharedAsset(out, source, 'unused'), /摘要/);
    const legacy = structuredClone(source);
    legacy.version = 'shared-asset-release/3';
    await assert.rejects(
      previewSharedAsset(out, legacy, 'unused', undefined, 'c'.repeat(64)),
      /发布版本/,
    );
    const corrupted = structuredClone(source);
    corrupted.content.assets[0].sha256 = 'd'.repeat(64);
    writeFileSync(join(out, 'blobs/sha256', 'd'.repeat(64)), wave());
    await assert.rejects(
      previewSharedAsset(out, corrupted, 'unused', undefined, 'c'.repeat(64)),
      /摘要/,
    );
    const large = structuredClone(source);
    large.content.assets[0].sha256 = 'e'.repeat(64);
    large.content.assets[0].bytes = SHARED_AUDIO_FILE_LIMIT + 1;
    const fd = openSync(join(out, 'blobs/sha256', 'e'.repeat(64)), 'wx');
    try {
      ftruncateSync(fd, SHARED_AUDIO_FILE_LIMIT + 1);
    } finally {
      closeSync(fd);
    }
    await assert.rejects(
      previewSharedAsset(out, large, 'unused', undefined, 'c'.repeat(64)),
      /预算/,
    );
  },
);
await check('audition-requires-play-and-stops-at-zero', async () => {
  const { media, session, state } = fixture();
  assert.equal(media.playCalls, 0);
  assert.equal(media.autoplay, false);
  assert.equal(state().phase, 'ready');
  const playing = session.play();
  assert.equal(media.playCalls, 1);
  assert.equal(state().phase, 'starting');
  media.plays[0].resolve();
  await playing;
  media.currentTime = 0.125;
  media.emit('timeupdate');
  assert.equal(state().position, 0.125);
  assert.equal(state().phase, 'playing');
  session.stop();
  assert.equal(media.currentTime, 0);
  assert.equal(state().phase, 'stopped');
  assert.equal(state().position, 0);
  session.dispose();
  assert.equal(media.src, '');
  assert.equal(media.listenerCount, 0);
  assert.equal(media.preload, 'none');
});
await check('stop-does-not-allow-late-play-to-restart-the-clip', async () => {
  const { media, session, state } = fixture();
  const playing = session.play();
  session.stop();
  const pauses = media.pauseCalls;
  media.emit('playing');
  media.plays[0].resolve();
  await playing;
  assert.equal(state().phase, 'stopped');
  assert(media.pauseCalls > pauses);
  assert.equal(state().position, 0);
  const restarted = session.play();
  media.plays[1].resolve();
  await restarted;
  assert.equal(state().phase, 'playing');
  session.dispose();
});
await check(
  'switch-and-unmount-release-old-source-listeners-and-pending-play',
  async () => {
    const old = fixture();
    const playing = old.session.play();
    old.session.dispose();
    const stateCount = old.states.length;
    const replacement = fixture();
    old.media.plays[0].reject(
      new Error('Old decoder completed after switching'),
    );
    await playing;
    old.media.emit('playing');
    old.media.emit('error');
    assert.equal(old.states.length, stateCount);
    assert.equal(old.media.src, '');
    assert.equal(old.media.listenerCount, 0);
    assert.equal(replacement.media.playCalls, 0);
    assert.equal(replacement.state().phase, 'ready');
    replacement.session.dispose();
    assert.equal(replacement.media.src, '');
    assert.equal(replacement.media.listenerCount, 0);
  },
);
await check(
  'browser-decoder-and-play-rejection-are-visible-and-release-media',
  async () => {
    const error = fixture();
    error.media.error = { code: 4 };
    error.media.emit('error');
    assert.equal(error.state().phase, 'error');
    assert.match(error.state().error, /浏览器不支持.*原始 WAV/);
    assert.equal(error.media.src, '');
    assert.equal(error.media.listenerCount, 0);
    const rejected = fixture();
    const playing = rejected.session.play();
    rejected.media.plays[0].reject(
      Object.assign(new Error('Blocked'), { name: 'NotAllowedError' }),
    );
    await playing;
    assert.equal(rejected.state().phase, 'error');
    assert.match(rejected.state().error, /未允许播放/);
    assert.equal(rejected.media.src, '');
    assert.equal(rejected.media.listenerCount, 0);
  },
);
await check(
  'late-preview-replies-cannot-replace-new-selection-or-reopened-manager',
  async () => {
    const owner = new PreviewRequestOwner(),
      replies: string[] = [];
    const firstReply = deferred(),
      secondReply = deferred();
    const first = owner.begin();
    const a = firstReply.promise.then(() => {
      if (first()) replies.push('old');
    });
    const second = owner.begin();
    const b = secondReply.promise.then(() => {
      if (second()) replies.push('selected');
    });
    secondReply.resolve();
    await b;
    firstReply.resolve();
    await a;
    assert.deepEqual(replies, ['selected']);
    const beforeClose = owner.begin();
    owner.close();
    assert(!beforeClose());
    owner.open();
    assert(!beforeClose());
    const reopened = owner.begin();
    assert(reopened());
    const draft = owner.current();
    owner.invalidate();
    assert(!draft());
    assert(!reopened());
  },
);
assert.equal(
  cases.filter((row) => row.status === 'FAIL').length,
  0,
  'One or more focused checks failed; see result.json.',
);
