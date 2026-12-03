import assert from 'node:assert/strict';
import { setImmediate as turn } from 'node:timers/promises';
import { readFileSync, writeFileSync, mkdirSync, mkdtempSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { NativeProjectSession } from '../studio/workspace/project-session-service.ts';
import { readNativeAudioResource } from '../studio/electron/native-audio-resource.ts';
import { NativeStudioAudioOutput, audioPosition, type NativeAudioDevice, type AudioPcm } from '../studio/electron/renderer/native-audio-output.ts';

const base = resolve('artifacts/r10-studio-audio-output-v1');
mkdirSync(base, { recursive: true });
const output = mkdtempSync(join(base, 'run-'));
const root = resolve(
  'artifacts/r10-native-audio-project-v1/run-BWam5e/empty-2d',
);
const session = await NativeProjectSession.open(
  root,
  resolve('target/debug/game-runtime.exe'),
  { render: true, componentObservation: 'presentation-components/3' },
);
await session.advance([[]]);
const snapshot = session.audioSnapshot()!;
await session.close();
const resource = snapshot.payload.resources[0]!;
const loaded = await readNativeAudioResource(
  root,
  resource.projectPath,
  resource.sourceHash,
  () => true,
);
const cases: string[] = [];
const record = (name: string) => cases.push(name);
const wait = async (predicate: () => boolean) => {
  for (let i = 0; i < 500; i++) {
    if (predicate()) return;
    await turn();
  }
  assert(predicate(), 'async completion did not arrive');
};
class Device implements NativeAudioDevice {
  running = true;
  starts: Array<{
    seconds: number;
    loop: boolean;
    gain: number;
    stopped: boolean;
  }> = [];
  decodes = 0;
  closed = false;
  async resume() {
    this.running = true;
  }
  async decode(): Promise<AudioPcm> {
    this.decodes++;
    return {
      sampleRate: 8000,
      length: 1000,
      numberOfChannels: 1,
      getChannelData: () => new Float32Array(1000),
    };
  }
  start(_pcm: AudioPcm, seconds: number, loop: boolean, gain: number) {
    const row = { seconds, loop, gain, stopped: false };
    this.starts.push(row);
    return {
      stop() {
        row.stopped = true;
      },
      gain(value: number) {
        row.gain = value;
      },
    };
  }
  close() {
    this.closed = true;
    this.running = false;
  }
}
const voice = snapshot.payload.voices[0]!.state as Parameters<
  typeof audioPosition
>[0];
function state(
  tick: number,
  changes: Partial<typeof voice> = {},
  identity = snapshot.session,
) {
  return {
    ...snapshot,
    session: identity,
    tick,
    payload: {
      ...snapshot.payload,
      voices: [
        { id: voice.voiceId, active: true, state: { ...voice, ...changes } },
      ],
    },
  };
}
const device = new Device(),
  errors: string[] = [];
const player = new NativeStudioAudioOutput(
  async () => loaded,
  device,
  (error) => errors.push(error),
);
player.update(snapshot, 'running');
await wait(() => device.starts.length === 1);
assert.equal(player.work.loads, 1);
assert.equal(player.work.decodes, 1);
assert.equal(player.work.residentBytes, 4000);
record('shared-pcm-cold-admission');
for (let tick = 2; tick < 130; tick++)
  player.update({ ...snapshot, tick }, 'running');
assert.equal(device.starts.length, 1);
assert.equal(player.work.loads, 1);
record('128-idle-ticks-no-redecode-or-restart');
const clip = snapshot.payload.source!.clips[0]!;
const volume = state(130, {
  anchorTick: 130,
  positionUnits: audioPosition(voice, clip, 130).units,
  volume: 0.25,
});
player.update(volume, 'running', [
  { id: voice.busId, volume: 0.5, muted: false },
]);
assert.equal(device.starts.length, 1);
assert.equal(device.starts[0]!.gain, 0.125);
record('equivalent-anchor-gain-without-restart');
player.update(volume, 'paused');
assert(device.starts[0]!.stopped);
player.update(volume, 'running');
assert.equal(device.starts.length, 2);
assert.equal(player.work.loads, 1);
record('global-pause-resume-retains-pcm');
const seek = state(131, { anchorTick: 131, positionUnits: 6000 });
player.update(seek, 'running');
assert.equal(device.starts.length, 3);
assert.equal(device.starts[2]!.seconds, 0.0125);
record('seek-reuses-buffer');
const once = state(132, {
  anchorTick: 132,
  positionUnits: 0,
  playSequence: 2,
  loop: false,
});
player.update(once, 'running');
player.update({ ...once, tick: 140 }, 'running');
assert.equal(player.work.activeVoices, 0);
assert.equal(device.starts.length, 4);
record('one-shot-completion');
assert.equal(player.work.catalogBuilds, 1);
const empty = {
  ...snapshot,
  session: 'session:empty',
  tick: 0,
  payload: { source: null, resources: [], voices: [] },
};
player.update(empty, 'running');
assert.equal(player.work.residentBytes, 0);
player.dispose();
assert(device.closed);
assert.equal(errors.length, 0);
record('empty-scene-and-dispose');
let release!: (value: typeof loaded) => void;
const delayedDevice = new Device();
const delayed = new NativeStudioAudioOutput(
  () =>
    new Promise((resolve) => {
      release = resolve;
    }),
  delayedDevice,
  (error) => errors.push(error),
);
delayed.update(snapshot, 'running');
delayed.update(snapshot, 'paused');
release(loaded);
await wait(
  () => delayed.work.reservedBytes === 0 && delayed.work.residentBytes === 4000,
);
assert.equal(delayedDevice.starts.length, 0);
delayed.update({ ...snapshot, tick: 4 }, 'running');
assert.equal(delayedDevice.starts.length, 1);
delayed.dispose();
record('late-load-observes-latest-pause-and-tick');
const rejected: string[] = [];
const failedDevice = new Device();
const failed = new NativeStudioAudioOutput(
  async () => {
    throw Error('hash rejected');
  },
  failedDevice,
  (error) => rejected.push(error),
);
failed.update(snapshot, 'running');
await wait(() => rejected.length === 1);
for (let i = 0; i < 128; i++) failed.update(snapshot, 'running');
assert.equal(failed.work.loads, 1);
assert.equal(failedDevice.starts.length, 0);
failed.dispose();
record('failed-resource-is-cached');
const badDevice = new Device();
badDevice.decode = async () => ({
  sampleRate: 8000,
  length: 1001,
  numberOfChannels: 1,
  getChannelData: () => new Float32Array(1001),
});
const badErrors: string[] = [];
const bad = new NativeStudioAudioOutput(
  async () => loaded,
  badDevice,
  (error) => badErrors.push(error),
);
bad.update(snapshot, 'running');
await wait(() => badErrors.length === 1);
assert.equal(bad.work.reservedBytes, 0);
assert.equal(badDevice.starts.length, 0);
bad.dispose();
record('decode-metadata-rejection');
await assert.rejects(
  readNativeAudioResource(
    root,
    resource.projectPath,
    '0'.repeat(64),
    () => true,
  ),
);
await assert.rejects(
  readNativeAudioResource(
    root,
    '../outside.wav',
    resource.sourceHash,
    () => true,
  ),
);
await assert.rejects(
  readNativeAudioResource(
    root,
    resource.projectPath,
    resource.sourceHash,
    () => false,
  ),
);
record('resource-hash-containment-and-owner-rejection');
const sharedDevice = new Device();
const shared = new NativeStudioAudioOutput(
  async () => loaded,
  sharedDevice,
  (error) => errors.push(error),
);
shared.update(
  {
    ...snapshot,
    payload: {
      ...snapshot.payload,
      voices: [
        ...snapshot.payload.voices,
        {
          id: 'voice:b',
          active: true,
          state: { ...voice, voiceId: 'voice:b' },
        },
      ],
    },
  },
  'running',
);
await wait(() => sharedDevice.starts.length === 2);
assert.equal(shared.work.loads, 1);
assert.equal(shared.work.decodes, 1);
shared.dispose();
record('two-voices-share-one-pcm');
let resume!: () => void;
const blockedDevice = new Device();
blockedDevice.running = false;
blockedDevice.resume = () =>
  new Promise((resolve) => {
    resume = () => {
      if (!blockedDevice.closed) blockedDevice.running = true;
      resolve();
    };
  });
const blocked = new NativeStudioAudioOutput(
  async () => loaded,
  blockedDevice,
  (error) => errors.push(error),
);
blocked.update(snapshot, 'running');
await wait(() => resume !== undefined);
blocked.dispose();
resume();
await turn();
assert.equal(blockedDevice.starts.length, 0);
assert.equal(blocked.work.reservedBytes, 0);
record('dispose-during-device-resume');
const oversizedErrors: string[] = [],
  oversizedDevice = new Device();
const oversized = new NativeStudioAudioOutput(
  async () => ({
    ...loaded,
    metadata: { ...loaded.metadata, decodedBytes: 64 * 1024 * 1024 + 1 },
  }),
  oversizedDevice,
  (error) => oversizedErrors.push(error),
);
oversized.update(snapshot, 'running');
await wait(() => oversizedErrors.length === 1);
assert.equal(oversizedDevice.decodes, 0);
assert.equal(oversized.work.reservedBytes, 0);
oversized.dispose();
record('pcm-budget-rejected-before-decode');
const revised = {
  ...snapshot,
  payload: {
    ...snapshot.payload,
    resources: [{ ...resource, sourceHash: 'a'.repeat(64) }],
  },
};
const revisionDevice = new Device();
const revisionPlayer = new NativeStudioAudioOutput(
  async () => loaded,
  revisionDevice,
  (error) => errors.push(error),
);
revisionPlayer.update(snapshot, 'running');
await wait(() => revisionDevice.starts.length === 1);
revisionPlayer.update(
  {
    ...snapshot,
    payload: { ...snapshot.payload, resources: [{ ...resource }] },
  },
  'running',
);
assert.equal(revisionDevice.starts.length, 1);
assert.equal(revisionPlayer.work.loads, 1);
revisionPlayer.update(revised, 'running');
assert(
  revisionDevice.starts[0]!.stopped,
  'old resource cursor must stop immediately',
);
await wait(() => revisionDevice.starts.length === 2);
assert.equal(revisionPlayer.work.loads, 2);
assert.equal(revisionPlayer.work.decodes, 2);
assert.equal(revisionPlayer.work.residentBytes, 4000);
revisionPlayer.dispose();
record('resource-revision-replaces-cursor-unchanged-content-reuses');
const removedErrors: string[] = [],
  removedDevice = new Device();
const removed = new NativeStudioAudioOutput(
  async () => loaded,
  removedDevice,
  (error) => removedErrors.push(error),
);
removed.update(snapshot, 'running');
await wait(() => removedDevice.starts.length === 1);
removed.update(
  { ...snapshot, payload: { ...snapshot.payload, resources: [] } },
  'running',
);
assert(removedDevice.starts[0]!.stopped);
assert.deepEqual(removedErrors, ['NATIVE_AUDIO_RESOURCE_MISSING']);
assert.equal(removed.work.residentBytes, 0);
removed.dispose();
record('removed-resource-stops-old-cursor');
let finishOld: ((value: typeof loaded) => void) | undefined;
const supersededDevice = new Device();
const superseded = new NativeStudioAudioOutput(
  (input) =>
    input.sourceHash === resource.sourceHash
      ? new Promise((resolve) => {
          finishOld = resolve;
        })
      : Promise.resolve(loaded),
  supersededDevice,
  (error) => errors.push(error),
);
superseded.update(snapshot, 'running');
await wait(() => finishOld !== undefined);
superseded.update(revised, 'running');
finishOld!(loaded);
await wait(() => supersededDevice.starts.length === 1);
assert.equal(superseded.work.loads, 2);
assert.equal(superseded.work.decodes, 1);
assert.equal(superseded.work.reservedBytes, 0);
superseded.dispose();
record('superseded-resource-load-cannot-decode-or-start');
for (const patch of [{ sample_rate: 16000 }, { frames: 999 }]) {
  const metadataDevice = new Device(),
    metadataErrors: string[] = [];
  const metadataPlayer = new NativeStudioAudioOutput(
    async () => loaded,
    metadataDevice,
    (error) => metadataErrors.push(error),
  );
  metadataPlayer.update(snapshot, 'running');
  await wait(() => metadataDevice.starts.length === 1);
  const invalid = {
    ...snapshot,
    payload: {
      ...snapshot.payload,
      source: {
        ...snapshot.payload.source!,
        clips: [{ ...clip, ...patch }],
      },
    },
  };
  metadataPlayer.update(invalid, 'running');
  assert(
    metadataDevice.starts[0]!.stopped,
    'metadata mismatch must stop live cursor',
  );
  for (let tick = 2; tick < 130; tick++)
    metadataPlayer.update({ ...invalid, tick }, 'running');
  assert.deepEqual(metadataErrors, ['NATIVE_AUDIO_METADATA_MISMATCH']);
  assert.equal(metadataPlayer.work.activeVoices, 0);
  metadataPlayer.update(snapshot, 'running');
  assert.equal(metadataDevice.starts.length, 2);
  assert.equal(metadataPlayer.work.loads, 1);
  assert.equal(metadataPlayer.work.decodes, 1);
  metadataPlayer.dispose();
}
record('live-metadata-rejection-and-corrected-source-cache-recovery');
const aliasErrors: string[] = [],
  aliasDevice = new Device();
const aliasPlayer = new NativeStudioAudioOutput(
  async () => loaded,
  aliasDevice,
  (error) => aliasErrors.push(error),
);
const aliases: typeof snapshot = {
  ...snapshot,
  payload: {
    ...snapshot.payload,
    source: {
      ...snapshot.payload.source!,
      clips: [{ ...clip, id: 'clip:bad', frames: 999 }, clip],
    },
    resources: [{ ...resource, id: 'clip:bad' }, resource],
    voices: [
      {
        id: 'voice:bad',
        active: true,
        state: { ...voice, voiceId: 'voice:bad', clipId: 'clip:bad' },
      },
      snapshot.payload.voices[0]!,
    ],
  },
};
aliasPlayer.update(aliases, 'running');
await wait(() => aliasDevice.starts.length === 1);
assert.deepEqual(aliasErrors, ['NATIVE_AUDIO_METADATA_MISMATCH']);
assert.equal(aliasPlayer.work.loads, 1);
assert.equal(aliasPlayer.work.decodes, 1);
aliasPlayer.dispose();
record('invalid-clip-alias-does-not-poison-shared-pcm');
const many: typeof snapshot = {
  ...snapshot,
  payload: {
    ...snapshot.payload,
    voices: Array.from({ length: 128 }, (_, i) => ({
      id: `voice:n${i}`,
      active: true,
      state: { ...voice, voiceId: `voice:n${i}` },
    })),
  },
};
const manyDevice = new Device();
const manyPlayer = new NativeStudioAudioOutput(
  async () => loaded,
  manyDevice,
  (error) => errors.push(error),
);
manyPlayer.update(many, 'running');
await wait(() => manyPlayer.work.activeVoices === 128);
assert.equal(manyPlayer.work.loads, 1);
assert.equal(manyPlayer.work.decodes, 1);
assert.equal(manyPlayer.work.residentBytes, 4000);
const beforeAdmission = manyPlayer.work;
const overflowing = {
  ...many,
  session: 'session:overflow',
  payload: {
    ...many.payload,
    resources: [],
    voices: [
      ...many.payload.voices,
      {
        id: 'voice:extra',
        active: true,
        state: { ...voice, voiceId: 'voice:extra' },
      },
    ],
  },
};
assert.throws(
  () =>
    manyPlayer.update(overflowing, 'paused', [
      { id: voice.busId, volume: 0, muted: true },
    ]),
  /NATIVE_AUDIO_VOICE_LIMIT/u,
);
assert.deepEqual(
  manyPlayer.work,
  beforeAdmission,
  'overflow admission must be atomic',
);
assert(manyDevice.starts.every((row) => !row.stopped));
const invalidVoice = {
  ...many,
  session: 'session:invalid',
  payload: {
    ...many.payload,
    voices: [
      { id: voice.voiceId, active: true, state: { ...voice, volume: 2 } },
    ],
  },
};
assert.throws(
  () =>
    manyPlayer.update(invalidVoice, 'paused', [
      { id: voice.busId, volume: 0, muted: true },
    ]),
  /NATIVE_AUDIO_VOICE_INVALID/u,
);
assert.deepEqual(
  manyPlayer.work,
  beforeAdmission,
  'voice admission must be atomic',
);
manyPlayer.update(many, 'running');
assert.deepEqual(manyPlayer.work, beforeAdmission);
assert(
  manyDevice.starts.every((row) => !row.stopped && row.gain === voice.volume),
);
manyPlayer.update(undefined, 'stopped');
assert(manyDevice.starts.every((row) => row.stopped));
assert.equal(manyPlayer.work.activeVoices, 0);
assert.equal(manyPlayer.work.residentBytes, 0);
manyPlayer.dispose();
record('128-shared-voices-overflow-and-invalid-replacement-atomic');
assert.equal(errors.length, 0);
assert.equal(cases.length, 20);
const paths = [
  'scripts/check-r10-studio-audio-output.ts',
  'studio/electron/native-audio-resource.ts',
  'studio/electron/renderer/native-audio-output.ts',
  'studio/electron/renderer/use-native-studio-audio.ts',
  'studio/electron/renderer/Workbench.tsx',
  'studio/electron/contracts.ts',
  'studio/electron/preload.ts',
  'studio/electron/main.ts',
  'studio/compiler/native-audio-wave.ts',
  join(root, resource.projectPath),
];
writeFileSync(
  join(output, 'result.json'),
  JSON.stringify(
    {
      result: 'PASS',
      cases,
      device: 'injected',
      audibleOutput: false,
      hashes: Object.fromEntries(
        paths.map((path) => [
          path,
          createHash('sha256').update(readFileSync(path)).digest('hex'),
        ]),
      ),
    },
    null,
    2,
  ),
);
console.log(JSON.stringify({ output, cases }));
