import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { build } from 'esbuild';
import { NativeStudioAudioOutputV2 } from '../../studio/electron/renderer/native-audio-output-v2.ts';
import { NativeStudioAudioSession } from '../../studio/electron/renderer/native-studio-audio-session.ts';
import { NativeAudioDeviceController, type AudioDeviceBackend } from '../../studio/electron/renderer/native-audio-device-controller.ts';
import { decodeNativeAudioWave, nativeAudioWaveMetadata } from '../../studio/compiler/native-audio-wave.ts';
import type { NativeAudioSnapshotV2 } from '../../studio/contracts/native-audio-v2.ts';
import { runEngineGate } from './evidence.ts';

const fixturePath = 'fixtures/engine/runtime/audio2-player-reference.json';
const fixture = JSON.parse(readFileSync(fixturePath, 'utf8'));
function publication(session = 'pending:one'): NativeAudioSnapshotV2 {
  const payload = structuredClone(fixture.initial);
  for (const voice of payload.voices) voice.state.playing = true;
  return { session, revision: 'revision:one', tick: 0, payload };
}
function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>(yes => { resolve = yes; });
  return { promise, resolve };
}
async function until(test: () => boolean) {
  for (let i = 0; i < 1000; i++) {
    if (test()) return;
    await delay(5);
  }
  assert.fail('pending retirement condition timeout');
}
function harness(stage: 'load' | 'decode', reject = false) {
  const held = deferred();
  const events: string[] = [];
  let entered = false, failClose = false;
  const output = new NativeStudioAudioOutputV2(async resource => {
    if (stage === 'load') {
      entered = true;
      await held.promise;
      if (reject) throw Error('late load failure');
    }
    const bytes = Buffer.from(fixture.waves[resource.projectPath], 'base64');
    return { bytes, metadata: nativeAudioWaveMetadata(bytes) };
  }, async bytes => {
    if (stage === 'decode') {
      entered = true;
      await held.promise;
      if (reject) throw Error('late decode failure');
    }
    const wave = decodeNativeAudioWave(Buffer.from(bytes));
    const channels = Array.from({ length: wave.channels }, (_, c) =>
      Float32Array.from({ length: wave.frames }, (_, i) => wave.samples[i * wave.channels + c]!));
    return { sampleRate: wave.sampleRate, length: wave.frames,
      numberOfChannels: wave.channels, getChannelData: (c: number) => channels[c]! };
  }, d => events.push(`diagnostic:${d.code}`));
  const backend: AudioDeviceBackend = {
    inventory: async () => [{ key: 'private:a', label: 'Controlled endpoint', isDefault: true, available: true }],
    create: () => ({
      activate: async () => {},
      start: () => { events.push('start'); return { stop: () => {}, gain: () => {} }; },
      close: async () => { events.push('close'); if (failClose) throw Error('close failed'); },
    }),
  };
  return { output, backend, held, events, get entered() { return entered; },
    set failClose(value: boolean) { failClose = value; } };
}
function retired(h: ReturnType<typeof harness>) {
  assert.equal(h.output.work.decodeLanes, 0);
  assert.equal(h.output.work.reservedBytes, 0);
  assert.equal(h.output.work.residentBytes, 0);
  assert.equal(h.output.work.activeVoices, 0);
  assert.equal(h.output.work.available, false);
  assert(!h.events.some(e => e === 'start' || e.startsWith('diagnostic:')));
}
const cases = (['load', 'decode'] as const).flatMap(stage => [false, true].map(reject => ({
  id: `terminal-${stage}-${reject ? 'rejection' : 'success'}-awaits-lane`,
  async run() {
    const h = harness(stage, reject);
    await h.output.replaceDevice(async () => h.backend.create('private:a', () => {}));
    h.output.update(publication(), 'running');
    await until(() => h.entered);
    let done = false;
    const close = h.output.dispose().then(() => { done = true; });
    const duplicate = h.output.dispose();
    try {
      await delay(25);
      assert(h.events.includes('close'), 'physical retirement starts before resource completion');
      assert.equal(done, false, 'close must not acknowledge a pending resource lane');
      assert.equal(h.output.work.decodeLanes, 1);
      if (stage === 'decode') assert(h.output.work.reservedBytes > 0);
    } finally {
      h.held.resolve();
      await Promise.all([close, duplicate]);
    }
    retired(h);
    assert.equal(h.events.filter(e => e === 'close').length, 1);
    assert.equal(h.output.work.loads, 1);
    assert.equal(h.output.work.decodes, stage === 'decode' ? 1 : 0);
    return { work: h.output.work, events: h.events };
  },
})));
cases.push({
  id: 'failed-device-close-retains-pending-lane-for-retry',
  async run() {
    const h = harness('decode');
    await h.output.replaceDevice(async () => h.backend.create('private:a', () => {}));
    h.output.update(publication(), 'running');
    await until(() => h.entered);
    h.failClose = true;
    await assert.rejects(h.output.dispose(), /close failed/);
    h.failClose = false;
    let done = false;
    const retry = h.output.dispose().then(() => { done = true; });
    try {
      await delay(25);
      assert.equal(done, false);
      assert.equal(h.events.filter(e => e === 'close').length, 2);
    } finally { h.held.resolve(); await retry; }
    retired(h);
    return { work: h.output.work, events: h.events };
  },
});
cases.push({
  id: 'controller-deadline-keeps-resource-operation-owned-until-explicit-retry',
  async run() {
    const h = harness('decode');
    await h.output.replaceDevice(async () => h.backend.create('private:a', () => {}));
    h.output.update(publication(), 'running');
    await until(() => h.entered);
    const timers = new Set<() => void>();
    const controller = new NativeAudioDeviceController('pending:controller', h.output, h.backend, {
      set(callback, ms) { assert.equal(ms, 5000); timers.add(callback); return callback; },
      clear(timer) { timers.delete(timer as () => void); },
    });
    const request = () => controller.request({ protocol: 'native-audio-device/1',
      requestId: 'pending:close', hostSession: 'pending:controller', inventoryRevision: 0, operation: { op: 'close' } });
    const close = request();
    try {
      await delay(25);
      assert.equal(controller.work.activeOperations, 1);
      assert.equal(timers.size, 1);
      for (const timer of timers) timer();
      const reply = await close;
      assert.equal(reply.error?.code, 'NATIVE_AUDIO_DEVICE_TIMEOUT');
      assert.equal(reply.status, 'failed');
      assert.equal(controller.work.activeOperations, 1);
      h.held.resolve();
      await until(() => controller.work.activeOperations === 0);
      assert.equal(controller.snapshot().status, 'failed', 'late completion cannot rewrite timeout');
      const retry = await request();
      assert.equal(retry.status, 'closed');
      assert.equal(retry.error, null);
      retired(h);
    } finally { h.held.resolve(); await close; }
    return { work: h.output.work, events: h.events };
  },
});
cases.push({
  id: 'studio-successor-waits-for-old-resource-lane',
  async run() {
    const old = harness('decode'), next = harness('decode');
    next.held.resolve();
    const roots: string[] = [];
    const session = new NativeStudioAudioSession({
      legacy: () => { throw Error('legacy not requested'); },
      output(root) { roots.push(root); return root === 'old' ? old.output : next.output; },
      backend: () => old.backend,
    });
    const first = session.acquire('old', () => {});
    first.update(publication(), 'running', []);
    await until(() => old.entered);
    const successor = session.acquire('next', () => {});
    successor.update(publication('pending:next'), 'paused', []);
    try {
      await delay(25);
      assert.deepEqual(roots, ['old']);
      assert.equal(session.getSnapshot().phase, 'retiring');
      assert(old.events.includes('close'));
      old.held.resolve();
      await until(() => roots.length === 2 && session.getSnapshot().device?.status === 'ready');
      retired(old);
    } finally {
      old.held.resolve();
      successor.release();
      await until(() => session.getSnapshot().phase === 'inactive');
    }
    return { work: old.output.work, events: old.events };
  },
});
const deps = await build({ entryPoints: [process.argv[1]!], bundle: true, platform: 'node',
  packages: 'external', format: 'esm', write: false, metafile: true });
await runEngineGate('R16', 'r16-audio-pending-retirement/1', 'audio-pending-retirement',
  process.argv.includes('--baseline') ? 'BASELINE' : 'CONTROLLED_PENDING_IO_ACTUAL_OWNER', cases,
  [fixturePath, 'docs/testing/R16-AUDIO-PENDING-RETIREMENT-v1.json', ...Object.keys(deps.metafile!.inputs)]);
