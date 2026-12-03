import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { NativeStudioAudioOutputV2 } from '../../studio/electron/renderer/native-audio-output-v2.ts';
import { freezeAudioV2 } from '../../studio/resource-validation/native-audio-delivery-v2.ts';
import type { NativeAudioPayloadV2 } from '../../studio/contracts/native-audio-v2.ts';
import { hashFile, runEngineGate } from './evidence.ts';

const contract = 'docs/testing/R16-PCM-SCAN.json';
const spec = JSON.parse(readFileSync(contract, 'utf8'));
assert.equal(hashFile(spec.source), spec.sha256);
const base = resolve('artifacts/engine-functional/r16-pcm-scan'); mkdirSync(base, { recursive: true });
const out = mkdtempSync(join(base, 'semantics-'));
const originalModule = join(out, 'original.mjs');
await build({ stdin: { contents: readFileSync(spec.source, 'utf8'), loader: 'ts', resolveDir: resolve('studio/electron/renderer') }, bundle: true, platform: 'node', format: 'esm', outfile: originalModule, logLevel: 'silent' });
const Original = (await import(pathToFileURL(originalModule).href)).NativeStudioAudioOutputV2 as typeof NativeStudioAudioOutputV2;
const fixturePath = 'fixtures/engine/runtime/audio2-player-reference.json';
const fixture = JSON.parse(readFileSync(fixturePath, 'utf8')) as { waves: Record<string, string>; steps: Array<{ expected: NativeAudioPayloadV2 }> };
const frames = 131073;
async function exercise(Owner: typeof NativeStudioAudioOutputV2, bad?: { index: number; value: number }, cancel = false) {
  const payload = structuredClone(fixture.steps[0]!.expected);
  for (const clip of payload.source!.clips) { clip.frames = frames; clip.decodedBytes = frames * clip.channels * 4; }
  const errors: string[] = [], live = new Set<string>();
  let starts = 0, stops = 0, yields = 0, cancelled = false;
  const channels = Array.from({ length: 2 }, () => {
    const value = new Float32Array(frames);
    const finite = [-0, 0, 1.401298464324817e-45, -1.401298464324817e-45, 3.4028234663852886e38, -3.4028234663852886e38];
    for (let i = 0; i < value.length; i++) value[i] = finite[i % finite.length]!;
    if (bad) value[bad.index] = bad.value;
    return value;
  });
  const output = new Owner(async resource => {
    const clip = payload.source!.clips.find(c => c.sha256 === resource.sourceHash)!;
    return { bytes: Uint8Array.from(Buffer.from(fixture.waves[resource.projectPath]!, 'base64')),
      metadata: { sampleRate: 48000, channels: 2, frames, decodedBytes: clip.decodedBytes } };
  }, async () => ({ sampleRate: 48000, length: frames, numberOfChannels: 2, getChannelData: c => channels[c]! }), d => errors.push(d.code));
  await output.replaceDevice(async () => ({ start(id) { assert(!live.has(id)); live.add(id); starts++; return { stop() { assert(live.delete(id)); stops++; }, gain() {} }; }, async close() { assert.equal(live.size, 0); } }));
  const originalTimeout = globalThis.setTimeout;
  // Observe existing chunk-yield scheduling without changing its delay or callback.
  globalThis.setTimeout = new Proxy(originalTimeout, { apply(target, receiver, args: Parameters<typeof setTimeout>) {
    yields++;
    if (cancel && !cancelled) { cancelled = true; output.update(undefined, 'stopped'); }
    return Reflect.apply(target, receiver, args);
  } });
  try {
    output.update({ session: 'session:pcm', revision: 'revision:pcm', tick: 1, payload: freezeAudioV2(payload) }, 'running');
    for (let i = 0; i < 1000; i++) {
      if (output.work.decodeLanes === 0 && (starts === 32 || errors.length === 4 || cancelled)) break;
      await new Promise<void>(yes => originalTimeout(yes, 1));
    }
    assert.equal(output.work.decodeLanes, 0);
    if (cancel) { assert(cancelled); assert.equal(starts, 0); assert.deepEqual(errors, []); assert.equal(yields, 1); }
    else if (bad) { assert.equal(starts, 0); assert.deepEqual(errors, Array(4).fill('NATIVE_AUDIO_NONFINITE_PCM')); }
    else { assert.equal(starts, 32); assert.deepEqual(errors, []); assert.equal(yields, 16); }
  } finally { globalThis.setTimeout = originalTimeout; await output.dispose(); }
  assert.equal(output.work.residentBytes, 0); assert.equal(output.work.reservedBytes, 0); assert.equal(live.size, 0);
  return { starts, stops, yields, errors, work: output.work };
}
const deps = await build({ entryPoints: [process.argv[1]!], bundle: true, platform: 'node', format: 'esm', packages: 'external', write: false, metafile: true, logLevel: 'silent' });
const files = [originalModule];
await runEngineGate('R16', 'r16-game-ui-audio/1', 'pcm-scan-semantics', 'ORIGINAL_OWNER_COMPARISON_NOT_NATIVE_DEVICE_OR_RSS', [
  { id: 'finite-extrema-signed-zero-subnormal-and-original-chunk-yields', async run() {
    const before = await exercise(Original), after = await exercise(NativeStudioAudioOutputV2);
    assert.deepEqual(after, before); return { before, after, samples: frames * 2 * 4 };
  } },
  { id: 'all-nonfinite-forms-at-first-last-and-both-chunk-boundaries', async run() {
    const rows = [];
    for (const value of [NaN, Infinity, -Infinity]) for (const index of [0, 65535, 65536, 131072]) {
      const before = await exercise(Original, { index, value }), after = await exercise(NativeStudioAudioOutputV2, { index, value });
      assert.deepEqual(after, before); rows.push({ value: String(value), index, before, after });
    }
    const path = join(out, 'negative-cases.json'); writeFileSync(path, JSON.stringify(rows, null, 2)); files.push(path); return { path, vectors: rows.length };
  } },
  { id: 'stop-at-first-chunk-yield-releases-reservation-without-resurrection', async run() {
    const before = await exercise(Original, undefined, true), after = await exercise(NativeStudioAudioOutputV2, undefined, true);
    assert.deepEqual(after, before); return { before, after };
  } },
], [contract, spec.source, fixturePath, ...Object.keys(deps.metafile!.inputs)], () => files);
