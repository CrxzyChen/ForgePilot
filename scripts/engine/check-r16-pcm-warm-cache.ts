import assert from 'node:assert/strict';
import { buildSync } from 'esbuild';
import { NativeAudioPcmCache } from '../../studio/electron/renderer/native-audio-pcm-cache.ts';
import { runEngineGate } from './evidence.ts';

const bytes = (id: number) => new Uint8Array([id, id >> 8]).buffer;
function pcm(rate: number, length = 64, value = 0.25) {
  const samples = new Float32Array(length).fill(value);
  return { sampleRate: rate, length, numberOfChannels: 1, getChannelData: () => samples };
}
function scoped(decode: ConstructorParameters<typeof NativeAudioPcmCache>[0]) {
  const cache = new NativeAudioPcmCache(decode); cache.selectProject('project:a');
  return { cache, decode: cache.forProject('project:a') };
}
const source = buildSync({ entryPoints: [import.meta.filename], bundle: true, platform: 'node', format: 'esm', packages: 'external', write: false, metafile: true });
await runEngineGate('R16', 'r16-game-ui-audio/1', 'pcm-warm-cache', 'BOUNDED_PCM_CACHE_SEMANTICS_NOT_RSS_QUALIFICATION', [
  { id: 'same-content-reuse-with-detached-input-and-immutable-channels', async run() {
    const h = scoped(async (_bytes, rate) => pcm(rate));
    const input = bytes(1), first = await h.decode(input, 48000);
    assert.equal(input.byteLength, 0); assert(Object.isFrozen(first));
    first.getChannelData(0).fill(9);
    const second = await h.decode(bytes(1), 48000);
    assert.equal(second, first); assert.equal(second.getChannelData(0)[0], 0.25);
    assert.deepEqual(h.cache.work, { requests: 2, hits: 1, nativeDecodes: 1, hashVerifications: 2, residentBytes: 256, entries: 1, capacityBytes: 8388608, capacityEntries: 32 });
    return h.cache.work;
  } },
  { id: 'content-rate-and-project-invalidation', async run() {
    const h = scoped(async (_bytes, rate) => pcm(rate));
    await h.decode(bytes(1), 48000); await h.decode(bytes(2), 48000); await h.decode(bytes(1), 44100);
    assert.equal(h.cache.work.nativeDecodes, 3);
    h.cache.selectProject('project:b'); assert.equal(h.cache.work.entries, 0);
    await assert.rejects(h.decode(bytes(1), 48000), /NATIVE_AUDIO_PCM_STALE/);
    await h.cache.forProject('project:b')(bytes(1), 48000);
    assert.equal(h.cache.work.nativeDecodes, 4); return h.cache.work;
  } },
  { id: 'entry-bound-and-least-recently-used-eviction', async run() {
    const h = scoped(async (_bytes, rate) => pcm(rate));
    for (let i = 0; i < 32; i++) await h.decode(bytes(i), 48000);
    await h.decode(bytes(0), 48000); await h.decode(bytes(32), 48000);
    assert.equal(h.cache.work.entries, 32);
    await h.decode(bytes(0), 48000); assert.equal(h.cache.work.nativeDecodes, 33);
    await h.decode(bytes(1), 48000); assert.equal(h.cache.work.nativeDecodes, 34);
    assert.equal(h.cache.work.residentBytes, 32 * 256); return h.cache.work;
  } },
  { id: 'byte-bound-eviction-and-oversized-resource-bypass', async run() {
    const h = scoped(async (data, rate) => pcm(rate, new Uint8Array(data)[0] === 9 ? 9 * 1024 * 256 : 1024 * 1024));
    for (let i = 0; i < 3; i++) await h.decode(bytes(i), 48000);
    assert.equal(h.cache.work.entries, 2); assert.equal(h.cache.work.residentBytes, 8 * 1024 * 1024);
    const over = await h.decode(bytes(9), 48000);
    assert.equal(over.length * 4, 9 * 1024 * 1024);
    assert.equal(h.cache.work.entries, 2); assert.equal(h.cache.work.residentBytes, 8 * 1024 * 1024);
    return h.cache.work;
  } },
  { id: 'concurrent-misses-do-not-double-count-retained-pcm', async run() {
    const h = scoped(async (_bytes, rate) => { await new Promise(yes => setTimeout(yes, 10)); return pcm(rate); });
    await Promise.all(Array.from({ length: 8 }, () => h.decode(bytes(1), 48000)));
    assert.equal(h.cache.work.entries, 1); assert.equal(h.cache.work.residentBytes, 256);
    assert(h.cache.work.nativeDecodes >= 1 && h.cache.work.nativeDecodes <= 8);
    return h.cache.work;
  } },
  { id: 'cancelled-and-project-replaced-pending-decodes-never-repopulate', async run() {
    for (const change of ['cancel', 'project'] as const) {
      let release!: () => void, entered!: () => void;
      const gate = new Promise<void>(yes => { release = yes; });
      const entry = new Promise<void>(yes => { entered = yes; });
      const h = scoped(async (_bytes, rate) => { entered(); await gate; return pcm(rate); });
      let current = true;
      const pending = h.decode(bytes(1), 48000, () => current);
      await entry;
      if (change === 'cancel') current = false; else h.cache.selectProject('project:b');
      release(); await assert.rejects(pending, /NATIVE_AUDIO_PCM_STALE/);
      assert.equal(h.cache.work.entries, 0); assert.equal(h.cache.work.residentBytes, 0);
    }
  } },
  { id: 'invalid-decode-does-not-poison-retry-or-warm-cache', async run() {
    let invalid = true;
    const h = scoped(async (_bytes, rate) => pcm(rate, 64, invalid ? NaN : 0.25));
    await assert.rejects(h.decode(bytes(1), 48000), /NONFINITE/);
    assert.equal(h.cache.work.entries, 0); invalid = false;
    assert.equal((await h.decode(bytes(1), 48000)).getChannelData(0)[0], 0.25);
    assert.equal(h.cache.work.nativeDecodes, 2);
  } },
], [...Object.keys(source.metafile.inputs), 'docs/testing/R16-PCM-WARM-CACHE-ADOPTION.json', 'package-lock.json']);
