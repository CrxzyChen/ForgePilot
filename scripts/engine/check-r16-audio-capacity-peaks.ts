import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { build } from 'esbuild';
import { NativeStudioAudioOutputV2 } from '../../studio/electron/renderer/native-audio-output-v2.ts';
import { decodeNativeAudioWave, nativeAudioWaveMetadata } from '../../studio/compiler/native-audio-wave.ts';
import type { NativeAudioSnapshotV2 } from '../../studio/contracts/native-audio-v2.ts';
import { runEngineGate } from './evidence.ts';

const fixturePath = 'fixtures/engine/runtime/audio2-player-reference.json';
const fixture = JSON.parse(readFileSync(fixturePath, 'utf8'));
type Peaks = { residentBytes: number; reservedBytes: number; chargedPcmBytes: number;
  retainedClips: number; activeVoices: number; resourceLanes: number;
  activeDeviceOperations: number; queuedDeviceOperations: number };
type Capacity = { version: 'native-audio-capacity/1'; peaks: Peaks;
  limits: { pcmBytes: number; resourceLanes: number; activeDeviceOperations: number; queuedDeviceOperations: number } };
const zero: Peaks = { residentBytes: 0, reservedBytes: 0, chargedPcmBytes: 0,
  retainedClips: 0, activeVoices: 0, resourceLanes: 0,
  activeDeviceOperations: 0, queuedDeviceOperations: 0 };
function capacity(output: NativeStudioAudioOutputV2): Capacity {
  const report = (output as unknown as { readonly capacity: Capacity }).capacity;
  assert(report, 'MISSING_AUDIO_LIFETIME_CAPACITY');
  assert.equal(report.version, 'native-audio-capacity/1');
  assert.deepEqual(report.limits, { pcmBytes: 268435456, resourceLanes: 1,
    activeDeviceOperations: 1, queuedDeviceOperations: 4 });
  return report;
}
function latch() {
  let release!: () => void;
  const promise = new Promise<void>(resolve => { release = resolve; });
  return { promise, release };
}
async function until(test: () => boolean) {
  for (let i = 0; i < 1000; i++) { if (test()) return; await delay(5); }
  assert.fail('audio capacity condition timeout');
}
function create(beforeDecode: () => Promise<void> = async () => {}) {
  const diagnostics: string[] = [];
  let starts = 0, stops = 0, decodes = 0;
  const output = new NativeStudioAudioOutputV2(async resource => {
    const bytes = Buffer.from(fixture.waves[resource.projectPath], 'base64');
    return { bytes, metadata: nativeAudioWaveMetadata(bytes) };
  }, async bytes => {
    decodes++;
    await beforeDecode();
    const wave = decodeNativeAudioWave(Buffer.from(bytes));
    const channels = Array.from({ length: wave.channels }, (_, channel) =>
      Float32Array.from({ length: wave.frames }, (_, i) => wave.samples[i * wave.channels + channel]!));
    return { sampleRate: wave.sampleRate, length: wave.frames, numberOfChannels: wave.channels,
      getChannelData: (channel: number) => channels[channel]! };
  }, diagnostic => diagnostics.push(diagnostic.code));
  const device = { start() { starts++; return { stop() { stops++; }, gain() {} }; }, close: async () => {} };
  const payload = structuredClone(fixture.initial);
  for (const row of payload.voices) { row.state.playing = true; row.state.loop = true; }
  const publication: NativeAudioSnapshotV2 = { session: 'capacity:one', revision: 'revision:one', tick: 0, payload };
  return { output, device, publication, diagnostics, counts: () => ({ starts, stops, decodes }) };
}
const cases = [
  { id: 'successful-deduplicated-pcm-voices-and-retained-peaks', async run() {
    const f = create();
    try {
      capacity(f.output);
      await f.output.replaceDevice(async () => f.device);
      f.output.update(f.publication, 'running');
      await until(() => f.counts().starts === 32 && f.output.work.decodeLanes === 0);
      const clips = f.publication.payload.source!.clips;
      const unique = [...new Map(clips.map(clip => [clip.sha256, clip])).values()];
      const bytes = unique.reduce((sum, clip) => sum + clip.decodedBytes, 0);
      const ready = capacity(f.output);
      assert.deepEqual(ready.peaks, { residentBytes: bytes, reservedBytes: Math.max(...unique.map(c => c.decodedBytes)),
        chargedPcmBytes: bytes, retainedClips: unique.length, activeVoices: 32, resourceLanes: 1,
        activeDeviceOperations: 1, queuedDeviceOperations: 1 });
      assert.equal(f.counts().decodes, unique.length, '32 voices share four PCM owners');
      f.output.update(undefined, 'stopped');
      assert.equal(f.output.work.residentBytes, 0);
      assert.equal(f.counts().stops, 32);
      assert.deepEqual(capacity(f.output), ready, 'stop must not erase lifetime peaks');
      // A second session reuses the same owner, not cumulative byte accounting.
      f.output.update({ ...f.publication, session: 'capacity:two' }, 'running');
      await until(() => f.counts().starts === 64 && f.output.work.decodeLanes === 0);
      assert.deepEqual(capacity(f.output), ready);
      await f.output.dispose();
      assert.deepEqual(capacity(f.output), ready);
      assert.deepEqual(f.diagnostics, []);
      return { capacity: ready, counts: f.counts(), repeatedSessions: 2 };
    } finally { await f.output.dispose(); }
  } },
  { id: 'held-decode-failure-and-cancellation-reservations', async run() {
    const rows = [];
    for (const cancel of [false, true]) {
      const gate = latch(); let entered = false;
      const f = create(async () => { entered = true; await gate.promise; throw Error('controlled decode failure'); });
      let closing: Promise<void> | undefined;
      try {
        capacity(f.output);
        await f.output.replaceDevice(async () => f.device);
        f.output.update(f.publication, 'running');
        await until(() => entered);
        const held = capacity(f.output);
        assert.equal(held.peaks.residentBytes, 0);
        assert.equal(held.peaks.reservedBytes, f.publication.payload.source!.clips[0]!.decodedBytes);
        assert.equal(held.peaks.chargedPcmBytes, held.peaks.reservedBytes);
        if (cancel) {
          closing = f.output.dispose();
          assert.equal(f.output.residency.retainedClips, 0);
          assert(f.output.residency.reservedBytes > 0, 'in-flight reservation survives logical clear');
          assert.deepEqual(capacity(f.output), held);
        }
        gate.release();
        if (closing) await closing;
        else await until(() => f.output.work.decodeLanes === 0);
        assert.equal(f.output.work.reservedBytes, 0);
        assert.equal(f.counts().starts, 0);
        assert.deepEqual(capacity(f.output), held);
        assert.equal(f.diagnostics.length, cancel ? 0 : f.publication.payload.source!.clips.length);
        rows.push({ cancel, held, diagnostics: f.diagnostics, counts: f.counts() });
      } finally { gate.release(); await f.output.dispose(); }
    }
    return rows;
  } },
  { id: 'saturated-device-queue-peaks-survive-retirement', async run() {
    const f = create(), gate = latch(); let entered = false, activated = 0;
    try {
      capacity(f.output);
      const first = f.output.replaceDevice(async () => { entered = true; await gate.promise; activated++; return f.device; });
      await until(() => entered);
      const queued = Array.from({ length: 4 }, () => f.output.replaceDevice(async () => { activated++; return f.device; }));
      await assert.rejects(f.output.replaceDevice(async () => { activated++; return f.device; }), /NATIVE_AUDIO_DEVICE_QUEUE_FULL/);
      const held = capacity(f.output);
      assert.equal(held.peaks.queuedDeviceOperations, 4);
      assert.equal(held.peaks.activeDeviceOperations, 1);
      gate.release();
      await Promise.all([first, ...queued]);
      assert.equal(activated, 5);
      await f.output.dispose();
      assert.equal(f.output.work.queuedOperations, 0);
      assert.deepEqual(capacity(f.output), held);
      return { capacity: held, activated, rejected: 1 };
    } finally { gate.release(); await f.output.dispose(); }
  } },
  { id: 'independent-owners-and-read-only-observation', async run() {
    const a = create(), b = create();
    try {
      assert.deepEqual(capacity(a.output).peaks, zero);
      await a.output.replaceDevice(async () => a.device);
      const recorded = structuredClone(capacity(a.output)), beforeWork = a.output.work;
      const borrowed = capacity(a.output);
      borrowed.peaks.residentBytes = 999;
      borrowed.limits.pcmBytes = 0;
      for (let i = 0; i < 100; i++) assert.deepEqual(capacity(a.output), recorded);
      assert.deepEqual(a.output.work, beforeWork);
      assert.deepEqual(capacity(b.output).peaks, zero);
      await a.output.dispose();
      assert.deepEqual(capacity(a.output), recorded);
      return { reads: 100, newOwnerZero: true, detached: true, capacity: recorded };
    } finally { await a.output.dispose(); await b.output.dispose(); }
  } },
];
const deps = await build({ entryPoints: [process.argv[1]!], bundle: true,
  platform: 'node', packages: 'external', format: 'esm', write: false, metafile: true });
await runEngineGate('R16', 'r16-audio-capacity-peaks/1', 'audio-capacity-peaks',
  process.argv.includes('--baseline') ? 'BASELINE' : 'LIFETIME_CAPACITY_NOT_PROCESS_MEMORY', cases,
  [fixturePath, 'docs/testing/R16-AUDIO-CAPACITY-PEAKS-v1.json', ...Object.keys(deps.metafile!.inputs)]);
