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
type Residency = { closed: boolean; retainedClips: number; queuedUniqueClips: number;
  pendingResourceLanes: number; residentBytes: number; reservedBytes: number;
  activeVoices: number; retainedDeviceOwners: number;
  activeDeviceOperations: number; queuedDeviceOperations: number };
const snapshot = (output: NativeStudioAudioOutputV2): Residency => {
  const value = (output as unknown as { readonly residency: Residency }).residency;
  assert(value, 'MISSING_AUDIO_RESIDENCY');
  return value;
};
async function until(test: () => boolean) {
  for (let i = 0; i < 1000; i++) { if (test()) return; await delay(5); }
  assert.fail('audio residency condition timeout');
}
const cases = (['load', 'decode'] as const).flatMap(stage => [false, true].map(reject => ({
  id: `residency-${stage}-${reject ? 'rejection' : 'success'}-retains-pending-owner`,
  async run() {
    let release!: () => void;
    const held = new Promise<void>(resolve => { release = resolve; });
    let entered = false, starts = 0, closes = 0, closed = false;
    const diagnostics: string[] = [];
    const wait = async () => { entered = true; await held; if (reject) throw Error('controlled late failure'); };
    const output = new NativeStudioAudioOutputV2(async resource => {
      if (stage === 'load') await wait();
      const bytes = Buffer.from(fixture.waves[resource.projectPath], 'base64');
      return { bytes, metadata: nativeAudioWaveMetadata(bytes) };
    }, async bytes => {
      if (stage === 'decode') await wait();
      const wave = decodeNativeAudioWave(Buffer.from(bytes));
      const channels = Array.from({ length: wave.channels }, (_, channel) =>
        Float32Array.from({ length: wave.frames }, (_, i) => wave.samples[i * wave.channels + channel]!));
      return { sampleRate: wave.sampleRate, length: wave.frames,
        numberOfChannels: wave.channels, getChannelData: (channel: number) => channels[channel]! };
    }, diagnostic => diagnostics.push(diagnostic.code));
    let closing: Promise<void> | undefined;
    try {
      await output.replaceDevice(async () => ({
        start: () => { starts++; return { stop() {}, gain() {} }; },
        close: async () => { closes++; },
      }));
      const payload = structuredClone(fixture.initial);
      for (const row of payload.voices) row.state.playing = true;
      const publication: NativeAudioSnapshotV2 = { session: 'residency:one', revision: 'revision:one', tick: 0, payload };
      output.update(publication, 'running');
      await until(() => entered);
      const beforeWork = output.work;
      const before = snapshot(output);
      assert.equal(before.closed, false);
      assert(before.retainedClips > 0);
      assert.equal(before.pendingResourceLanes, 1);
      assert.equal(before.retainedDeviceOwners, 1);
      assert.equal(before.queuedUniqueClips, before.retainedClips - 1);
      for (let i = 0; i < 100; i++) assert.deepEqual(snapshot(output), before);
      assert.deepEqual(output.work, beforeWork, 'observation cannot change ordinary work');
      closing = output.dispose().then(() => { closed = true; });
      await until(() => closes === 1);
      const pending = snapshot(output);
      assert.equal(closed, false);
      assert.equal(pending.closed, true);
      assert.equal(pending.retainedClips, 0);
      assert.equal(pending.queuedUniqueClips, 0);
      assert.equal(pending.pendingResourceLanes, 1, 'logical clear cannot hide pending IO');
      assert.equal(pending.residentBytes, 0);
      assert.equal(pending.reservedBytes > 0, stage === 'decode');
      release();
      await closing;
      const retired = snapshot(output);
      assert.deepEqual(retired, { closed: true, retainedClips: 0, queuedUniqueClips: 0,
        pendingResourceLanes: 0, residentBytes: 0, reservedBytes: 0, activeVoices: 0,
        retainedDeviceOwners: 0, activeDeviceOperations: 0, queuedDeviceOperations: 0 });
      assert.equal(starts, 0);
      assert.equal(closes, 1);
      assert.deepEqual(diagnostics, []);
      return { before, pending, retired, starts, closes, diagnostics };
    } finally {
      release();
      if (closing) await closing;
      else await output.dispose();
    }
  },
})));
for (const failFirst of [false, true]) cases.push({
  id: `residency-device-close-${failFirst ? 'failure-retry' : 'pending'}-retains-owner`,
  async run() {
    let release!: () => void;
    const held = new Promise<void>(resolve => { release = resolve; });
    let entered = false, settled = false, attempts = 0;
    const output = new NativeStudioAudioOutputV2(
      async () => { throw Error('unexpected resource request'); },
      async () => { throw Error('unexpected decode'); },
      () => { throw Error('unexpected diagnostic'); },
    );
    await output.replaceDevice(async () => ({
      start: () => { throw Error('unexpected cursor'); },
      close: async () => { entered = true; attempts++; await held; if (failFirst && attempts === 1) throw Error('controlled close failure'); },
    }));
    const close = output.dispose();
    const observed = close.then(() => { settled = true; }, () => { settled = true; });
    try {
      await until(() => entered);
      const pending = snapshot(output);
      assert.equal(settled, false);
      assert.equal(pending.pendingResourceLanes, 0);
      assert.equal(pending.retainedClips, 0);
      assert.equal(pending.retainedDeviceOwners, 1, 'empty resource lane is not device retirement');
      release();
      if (failFirst) {
        await assert.rejects(close, /controlled close failure/);
        assert.equal(snapshot(output).retainedDeviceOwners, 1);
        await output.dispose();
      } else await close;
      await observed;
      assert.equal(snapshot(output).retainedDeviceOwners, 0);
      return { before: pending, pending, retired: snapshot(output), starts: 0, closes: attempts, diagnostics: [] };
    } finally { release(); await observed; await output.dispose(); }
  },
});
const deps = await build({ entryPoints: [process.argv[1]!], bundle: true,
  platform: 'node', packages: 'external', format: 'esm', write: false, metafile: true });
await runEngineGate('R16', 'r16-audio-residency/1', 'audio-residency',
  process.argv.includes('--baseline') ? 'BASELINE' : 'CONTROLLED_PENDING_IO_COUNTERS', cases,
  [fixturePath, 'docs/testing/R16-AUDIO-RESIDENCY-v1.json', ...Object.keys(deps.metafile!.inputs)]);
