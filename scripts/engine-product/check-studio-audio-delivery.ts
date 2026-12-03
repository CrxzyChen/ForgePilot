import assert from 'node:assert/strict';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { NativeStudioAudioSession } from '../../studio/electron/renderer/native-studio-audio-session.ts';
import { NativeStudioAudioOutputV2 } from '../../studio/electron/renderer/native-audio-output-v2.ts';
import { decodeNativeAudioWave, nativeAudioWaveMetadata } from '../../studio/compiler/native-audio-wave.ts';
import type { NativeAudioPayloadV2, NativeAudioSnapshotV2 } from '../../studio/contracts/native-audio-v2.ts';
import { hashFile } from '../engine/evidence.ts';
import { Ajv2020 } from 'ajv/dist/2020.js';
import { freezeAudioV2 } from '../../studio/resource-validation/native-audio-delivery-v2.ts';

const fixturePath = 'fixtures/engine/runtime/audio2-player-reference.json';
const fixture = JSON.parse(readFileSync(fixturePath, 'utf8')) as { initial: NativeAudioPayloadV2; waves: Record<string, string> };
const baseline = process.argv.includes('--baseline');
const receiptSchema = 'schemas/native-audio-delivery-receipt.json';
const validReceipt = new Ajv2020({ strict: true, allErrors: true }).compile(JSON.parse(readFileSync(receiptSchema, 'utf8')));
const inputs = [import.meta.filename, fixturePath, receiptSchema,
  'studio/electron/renderer/native-studio-audio-session.ts',
  'studio/electron/renderer/native-audio-output-v2.ts',
  'studio/electron/renderer/native-audio-delivery-ledger.ts',
  'studio/electron/renderer/native-audio-device-controller.ts',
  'studio/electron/renderer/native-audio-output.ts',
  'studio/resource-validation/native-audio-delivery-v2.ts',
  'studio/resource-validation/native-immutable-data.ts',
  'studio/contracts/native-audio-delivery.ts',
  'studio/contracts/project.ts',
  'studio/compiler/native-audio-wave.ts',
  'docs/development/contracts/N02-RELIABLE-OUTPUTS.md',
];
mkdirSync('artifacts/engine-product/N02', { recursive: true });
const out = mkdtempSync('artifacts/engine-product/N02/studio-audio-delivery-');
const hashes = Object.fromEntries(inputs.map(p => [p, hashFile(p)]));
const sourceSnapshots: Record<string, string> = {};
if (baseline) inputs.forEach((p, i) => { const target = join(out, String(i)); copyFileSync(p, target); sourceSnapshots[p] = target; });
const cases: Array<{ id: string; status: string; details?: unknown; error?: string }> = [];
function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>(yes => { resolve = yes; });
  return { promise, resolve };
}
async function until(test: () => boolean) {
  const end = performance.now() + 8000;
  while (performance.now() < end) { if (test()) return; await delay(2); }
  assert.fail('Studio owner did not reach the requested state');
}
function publication(session: string, tick: number, playing: boolean): NativeAudioSnapshotV2 {
  const payload = structuredClone(fixture.initial);
  for (const row of payload.voices) row.state!.playing = false;
  Object.assign(payload.voices[0]!.state!, { playing, loop: false, playSequence: 1 });
  return { session, revision: 'execution:reliable-audio', tick, payload };
}
function harness() {
  const h = { starts: 0, active: 0, peak: 0, decodes: 0, errors: [] as string[], outputs: [] as NativeStudioAudioOutputV2[],
    startFail: false, decodeFail: false,
    activationWait: undefined as Promise<void> | undefined,
    decodeWait: undefined as Promise<void> | undefined, retireWait: undefined as Promise<void> | undefined };
  const session = new NativeStudioAudioSession({
    legacy() { throw Error('Audio2 fixture must not create a legacy owner'); },
    output(_root, report) {
      const output = new NativeStudioAudioOutputV2(async resource => {
        const bytes = Buffer.from(fixture.waves[resource.projectPath]!, 'base64');
        return { bytes, metadata: nativeAudioWaveMetadata(bytes) };
      }, async bytes => {
        h.decodes++; await h.decodeWait;
        if (h.decodeFail) throw Error('injected decode failure');
        const wave = decodeNativeAudioWave(Buffer.from(bytes));
        const channels = Array.from({ length: wave.channels }, (_, c) => Float32Array.from(
          { length: wave.frames }, (_, i) => wave.samples[i * wave.channels + c]!));
        return { sampleRate: wave.sampleRate, length: wave.frames, numberOfChannels: wave.channels, getChannelData: (c: number) => channels[c]! };
      }, report);
      h.outputs.push(output); return output;
    },
    backend: () => ({
      async inventory() { return [{ key: 'private:reliable', label: 'fixture', available: true, isDefault: true }]; },
      create() {
        h.active++; h.peak = Math.max(h.peak, h.active);
        let closed = false;
        return {
          activate: async () => { await h.activationWait; },
          async close() { await h.retireWait; if (!closed) { closed = true; h.active--; } },
          start() { assert(!closed); if (h.startFail) throw Error('injected start failure'); h.starts++; return { stop() {}, gain() {} }; },
        };
      },
    }),
  });
  return { h, session };
}
async function check(id: string, run: () => Promise<unknown>) {
  try { cases.push({ id, status: 'PASS', details: await run() }); }
  catch (error) { cases.push({ id, status: 'FAIL', error: String(error) }); }
}
await check('decode-stall-start-stop-has-semantic-terminal-receipt', async () => {
  const { h, session } = harness(), held = deferred(); h.decodeWait = held.promise;
  const lease = session.acquire('project:decode', message => h.errors.push(message));
  let observed: unknown;
  try {
    lease.update(publication('session:decode', 0, true), 'running', []);
    await until(() => h.decodes === 1);
    lease.update(publication('session:decode', 1, false), 'running', []);
    held.resolve(); await delay(20);
    observed = { starts: h.starts, snapshot: session.getSnapshot() };
    writeFileSync(join(out, 'decode-observation.json'), JSON.stringify(observed, null, 2));
    assert.equal(h.starts, 0);
    const snapshot = session.getSnapshot();
    assert.equal(snapshot.delivery?.accepted, 1, 'Accepted short audio intent has no delivery ownership');
    assert.equal(snapshot.delivery?.rejected, 1); assert.equal(snapshot.delivery?.pending, 0);
    assert(snapshot.deliveryReceipts?.some(r => r.session === 'session:decode' && r.status === 'rejected'));
    return observed;
  } finally { held.resolve(); lease.release(); await until(() => h.active === 0); }
});
await check('successor-lease-stalled-by-retirement-does-not-erase-start-stop', async () => {
  const { h, session } = harness(), held = deferred();
  const first = session.acquire('project:old', message => h.errors.push(message));
  let successor: ReturnType<typeof session.acquire> | undefined;
  try {
    first.update(publication('session:old', 0, true), 'running', []);
    await until(() => h.starts === 1);
    h.retireWait = held.promise;
    successor = session.acquire('project:new', message => h.errors.push(message));
    successor.update(publication('session:new', 0, true), 'running', []);
    successor.update(publication('session:new', 1, false), 'running', []);
    assert.equal(session.getSnapshot().phase, 'retiring');
    held.resolve(); await until(() => session.getSnapshot().device?.status === 'ready');
    const observed = { starts: h.starts, peakOwners: h.peak, snapshot: session.getSnapshot() };
    writeFileSync(join(out, 'retirement-observation.json'), JSON.stringify(observed, null, 2));
    assert.equal(h.starts, 1); assert.equal(h.peak, 1);
    const snapshot = session.getSnapshot();
    assert(snapshot.deliveryReceipts?.some(r => r.session === 'session:new' && r.status === 'rejected'), 'Successor short sound disappeared in the latest-publication slot');
    return observed;
  } finally { held.resolve(); successor?.release(); first.release(); await until(() => h.active === 0); }
});
await check('bounded-unread-receipts-reject-before-admission-and-preserve-failed-session', async () => {
  const { h, session } = harness();
  const lease = session.acquire('project:capacity', message => h.errors.push(message));
  try {
    for (let sequence = 1; sequence <= 257; sequence++) {
      const p = publication('session:capacity', 0, true);
      p.payload.voices[0]!.state!.playSequence = sequence;
      lease.update(p, 'running', []);
    }
    await delay(0);
    const snapshot = session.getSnapshot();
    assert.equal(snapshot.delivery.accepted, 256); assert.equal(snapshot.delivery.capacityRejections, 1);
    assert.equal(snapshot.delivery.rejected, 256); assert.equal(snapshot.delivery.pending, 0);
    assert.equal(snapshot.error?.code, 'NATIVE_AUDIO_DELIVERY_QUEUE_FULL');
    lease.update(publication('session:capacity', 1, true), 'running', []);
    await delay(0); assert.equal(session.getSnapshot().delivery.accepted, 256);
    assert.equal(h.starts, 0);
    return snapshot.delivery;
  } finally { lease.release(); await until(() => session.getSnapshot().phase === 'inactive'); }
});
await check('ordinary-session-steady-loops-retain-constant-work-and-valid-receipts', async () => {
  const { h, session } = harness(), lease = session.acquire('project:steady', message => h.errors.push(message));
  try {
    const p = publication('session:steady', 0, true);
    for (const row of p.payload.voices) { row.state!.playing = true; row.state!.loop = true; }
    freezeAudioV2(p.payload);
    lease.update(p, 'running', []); await until(() => h.starts === 32);
    await delay(0);
    const before = h.outputs[0]!.work;
    // oxlint-disable-next-line typescript/unbound-method
    const get = Map.prototype.get;
    let mapGets = 0;
    Map.prototype.get = function(key) { mapGets++; return Reflect.apply(get, this, [key]); };
    try { for (let tick = 1; tick <= 1024; tick++) lease.update({ ...p, tick }, 'running', []); }
    finally { Map.prototype.get = get; }
    assert.equal(mapGets, 0, 'Stable clocks must not rescan voice ownership');
    const after = h.outputs[0]!.work;
    for (const key of ['starts', 'loads', 'decodes', 'plans', 'gainWrites'] as const) assert.equal(after[key], before[key], key);
    const receipts = session.getSnapshot().deliveryReceipts; assert.equal(receipts.length, 32);
    for (const receipt of receipts) assert(validReceipt(receipt), JSON.stringify(validReceipt.errors));
    const first = receipts[0]!;
    assert(!validReceipt({ ...first, sequence: 0 }));
    assert(!validReceipt({ ...first, status: 'rejected', code: null }));
    assert(!validReceipt({ ...first, rendererHandle: 1 }));
    assert(validReceipt({ ...first, revision: 0 }), 'Player numeric revision uses the same receipt grammar');
    return { ticks: 1024, voices: 32, mapGets, before, after, receipts };
  } finally { lease.release(); await until(() => session.getSnapshot().phase === 'inactive'); }
});
await check('decode-deadline-rejects-intent-but-retains-actual-lane-until-return', async () => {
  const { h, session } = harness(), held = deferred(); h.decodeWait = held.promise;
  const lease = session.acquire('project:deadline', message => h.errors.push(message));
  try {
    lease.update(publication('session:deadline', 0, true), 'running', []);
    await until(() => h.decodes === 1);
    await until(() => session.getSnapshot().delivery.rejected === 1);
    assert.equal(session.getSnapshot().deliveryReceipts[0]?.code, 'NATIVE_AUDIO_DELIVERY_TIMEOUT');
    assert.equal(h.outputs[0]!.work.decodeLanes, 1); assert.equal(h.active, 1);
    held.resolve(); await until(() => h.outputs[0]!.work.decodeLanes === 0);
    assert.equal(h.starts, 0); assert.equal(session.getSnapshot().delivery.accepted, 1);
    const device = session.getSnapshot().device!;
    const reply = await session.request({ protocol: device.protocol, requestId: 'request:retry', hostSession: device.hostSession,
      inventoryRevision: device.inventoryRevision, operation: { op: 'recover', device: device.selected } });
    assert.equal(reply.error, null);
    await until(() => session.getSnapshot().delivery.started === 1);
    assert.equal(session.getSnapshot().delivery.accepted, 2); assert.equal(h.starts, 1); assert.equal(h.peak, 1);
    return session.getSnapshot().deliveryReceipts;
  } finally { held.resolve(); lease.release(); await until(() => session.getSnapshot().phase === 'inactive'); }
});
await check('late-automatic-activation-does-not-retry-a-rejected-intent', async () => {
  const { h, session } = harness(), held = deferred(); h.activationWait = held.promise;
  const lease = session.acquire('project:activation', message => h.errors.push(message));
  try {
    lease.update(publication('session:activation', 0, true), 'running', []);
    await until(() => h.active === 1);
    await until(() => session.getSnapshot().delivery.rejected === 1);
    held.resolve(); await until(() => session.getSnapshot().activeOperations === 0);
    assert.equal(h.starts, 0); assert.equal(session.getSnapshot().delivery.accepted, 1);
    assert.equal(session.getSnapshot().delivery.pending, 0);
    return session.getSnapshot().delivery;
  } finally { held.resolve(); lease.release(); await until(() => session.getSnapshot().phase === 'inactive'); }
});
await check('same-lease-restart-survives-old-owner-retirement-callback', async () => {
  const { h, session } = harness(), held = deferred();
  const lease = session.acquire('project:restart', message => h.errors.push(message));
  try {
    lease.update(publication('session:before', 0, true), 'running', []); await until(() => h.starts === 1);
    h.retireWait = held.promise;
    lease.update(undefined, 'stopped', []);
    lease.update(publication('session:after', 0, true), 'running', []);
    assert.equal(session.getSnapshot().phase, 'retiring');
    held.resolve(); await until(() => h.starts === 2);
    await until(() => session.getSnapshot().delivery.started === 2);
    assert.equal(h.peak, 1); assert.equal(session.getSnapshot().delivery.rejected, 0);
    return session.getSnapshot().deliveryReceipts;
  } finally { held.resolve(); lease.release(); await until(() => session.getSnapshot().phase === 'inactive'); }
});
await check('voice-duplicate-and-gain-updates-do-not-replay', async () => {
  const { h, session } = harness(), lease = session.acquire('project:reuse', message => h.errors.push(message));
  try {
    const initial = publication('session:reuse', 0, true);
    initial.payload.voices[0]!.state!.loop = true;
    lease.update(initial, 'running', []); await until(() => h.starts === 1);
    for (let i = 0; i < 20; i++) lease.update(initial, 'running', []);
    const volume = structuredClone(initial); volume.payload.voices[0]!.state!.volume *= 0.5;
    lease.update(volume, 'running', []); await delay(0);
    assert.equal(h.starts, 1); assert.equal(session.getSnapshot().delivery.accepted, 1);
    assert.equal(h.outputs[0]!.work.gainWrites, 1);
    return session.getSnapshot().delivery;
  } finally { lease.release(); await until(() => session.getSnapshot().phase === 'inactive'); }
});
await check('changed-content-is-new-attempt-and-decode-failure-is-terminal', async () => {
  const { h, session } = harness(), lease = session.acquire('project:content', message => h.errors.push(message));
  try {
    lease.update(publication('session:content', 0, true), 'running', []);
    const next = publication('session:content', 0, true), oldHash = next.payload.source!.clips[0]!.sha256;
    for (const clip of next.payload.source!.clips) if (clip.sha256 === oldHash) clip.sha256 = 'a'.repeat(64);
    next.payload.resources = next.payload.resources.map(resource => resource.sourceHash === oldHash
      ? { ...resource, sourceHash: 'a'.repeat(64) } : resource);
    lease.update(next, 'running', []);
    await until(() => session.getSnapshot().delivery.rejected === 2);
    assert.equal(h.starts, 0); assert.equal(session.getSnapshot().delivery.accepted, 2);
    assert.deepEqual(session.getSnapshot().deliveryReceipts.map(r => r.code),
      ['NATIVE_AUDIO_DELIVERY_SUPERSEDED', 'NATIVE_AUDIO_DELIVERY_DECODE_FAILED']);
    return session.getSnapshot().deliveryReceipts;
  } finally { lease.release(); await until(() => session.getSnapshot().phase === 'inactive'); }
});
await check('device-start-failure-is-not-a-success-receipt', async () => {
  const { h, session } = harness(); h.startFail = true;
  const lease = session.acquire('project:failure', message => h.errors.push(message));
  try {
    lease.update(publication('session:failure', 0, true), 'running', []);
    await until(() => session.getSnapshot().delivery.rejected === 1);
    assert.equal(session.getSnapshot().delivery.started, 0); assert.equal(h.starts, 0);
    assert.equal(session.getSnapshot().deliveryReceipts[0]?.code, 'NATIVE_AUDIO_DELIVERY_DEVICE_UNAVAILABLE');
    return session.getSnapshot().delivery;
  } finally { lease.release(); await until(() => session.getSnapshot().phase === 'inactive'); }
});
await check('consumed-history-truncation-is-explicit-and-does-not-hide-unread-results', async () => {
  const { h, session } = harness(), held = deferred(); h.activationWait = held.promise;
  const lease = session.acquire('project:history', message => h.errors.push(message));
  try {
    for (let sequence = 1; sequence <= 300; sequence++) {
      const p = publication('session:history', 0, true); p.payload.voices[0]!.state!.playSequence = sequence;
      lease.update(p, 'running', []); await delay(0);
    }
    lease.update(publication('session:history', 1, false), 'running', []); await delay(0);
    const snapshot = session.getSnapshot();
    assert.equal(snapshot.delivery.accepted, 300); assert.equal(snapshot.delivery.acknowledged, 300);
    assert.equal(snapshot.delivery.retained, 0); assert.equal(snapshot.delivery.capacityRejections, 0);
    assert.equal(snapshot.deliveryHistoryTruncated, 44); assert.equal(snapshot.deliveryReceipts.length, 256);
    assert.equal(snapshot.deliveryReceipts[0]!.sequence, 45); assert.equal(snapshot.deliveryReceipts.at(-1)!.sequence, 300);
    assert.equal(h.starts, 0);
    return { delivery: snapshot.delivery, truncated: snapshot.deliveryHistoryTruncated };
  } finally { held.resolve(); lease.release(); await until(() => session.getSnapshot().phase === 'inactive'); }
});
const status = cases.every(c => c.status === 'PASS') ? 'PASS' : 'FAIL';
writeFileSync(join(out, 'result.json'), JSON.stringify({ identity: 'engine-studio-audio-delivery/1', plan: 'engine-product-development/1', task: 'N02-03', status,
  scope: baseline ? 'BASELINE' : 'STUDIO_SESSION_OUTPUT_WITH_CONTROLLED_DEVICE', cases, hashes, sourceSnapshots,
  physicalPlayback: 'NOT_MEASURED', reactEntry: 'COVERED_SEPARATELY',
  artifactHashes: Object.fromEntries(['decode-observation.json', 'retirement-observation.json'].map(p => [join(out,p),hashFile(join(out,p))])),
}, null, 2) + '\n');
console.log(JSON.stringify({ out, status, cases: cases.length }));
assert.equal(status, baseline ? 'FAIL' : 'PASS');
if (baseline) assert.equal(cases.filter(c => c.status === 'FAIL').length, 2);
