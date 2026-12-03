import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { build } from 'esbuild';
import type { NativeOpenCommand } from '../../studio/contracts/compiled-project.ts';
import type { SceneObjectDocument } from '../../studio/contracts/scene-documents.ts';
import type { RuntimeAssetReference } from '../../studio/contracts/runtime-session-protocol.ts';
import type {
  NativeAudioPayloadV2,
  NativeAudioSnapshotV2,
} from '../../studio/contracts/native-audio-v2.ts';
import {
  compileNativeAudioV2,
  installAudioSchemaV2,
} from '../../studio/compiler/native-audio-v2.ts';
import { compileNativeModule } from '../../studio/compiler/native-module-compiler.ts';
import { decodeNativeAudioWave } from '../../studio/compiler/native-audio-wave.ts';
import { NativeWorldProjection } from '../../studio/presentation/native-world-projection.ts';
import { NativeAudioProjectionV2 } from '../../studio/presentation/native-audio-projection-v2.ts';
import {
  NativeAudioEncoderV2,
  NativeAudioDecoderV2,
} from '../../studio/presentation/native-audio-bridge-v2.ts';
import { freezeAudioV2 } from '../../studio/resource-validation/native-audio-delivery-v2.ts';
import { NativeRuntimeClient } from '../../studio/runtime-host/adapters/native-runtime-client.ts';
import {
  NativeStudioAudioOutputV2,
  type AudioOutputDeviceV2,
  type AudioOutputDiagnosticV2,
} from '../../studio/electron/renderer/native-audio-output-v2.ts';
import type { AudioPcm } from '../../studio/electron/renderer/native-audio-output.ts';
import { readNativeAudioResource } from '../../studio/electron/native-audio-resource.ts';
import { nativeRuntimeEvidenceSources } from '../r10/native-runtime-sources.ts';
import { createUiAudioTargetFixture } from './ui-audio-target-fixture.ts';
import { createUiAudioFixture } from './ui-audio-fixture.ts';
import { runEngineGate } from './evidence.ts';

const base = 'artifacts/engine-functional/r16-audio2-output';
mkdirSync(base, { recursive: true });
const out = mkdtempSync(resolve(base, 'run-')),
  files: string[] = [];
const target = createUiAudioTargetFixture(join(out, 'target'));
const originalFixture = createUiAudioFixture(join(out, 'original'));
files.push(...target.files, ...originalFixture.files);
const objects = target.scene.objects as SceneObjectDocument[];
const resources = target.resources as RuntimeAssetReference[];
const components = (target.scene.objects as SceneObjectDocument[]).flatMap(
  (o) =>
    o.components.map(
      (c) =>
        [
          { object: o.id, component: c.id },
          { component_type: c.type, enabled: c.enabled, value: c.data },
        ] as NativeOpenCommand['components'][number],
    ),
);
const audio = compileNativeAudioV2(
  target.audio,
  components,
  resources,
  (path, limit) => {
    const bytes = readFileSync(join(target.root, path));
    assert(bytes.length <= limit);
    return bytes;
  },
);
const world = () =>
  new NativeWorldProjection({
    tick: 0,
    objects: objects.map((o) => o.id),
    components,
  });
const initial = () =>
  new NativeAudioProjectionV2(world(), audio, resources).payload;
const playing = () =>
  change(initial(), (p) => {
    for (const v of p.voices) v.state!.playing = true;
  });
// Preserve unchanged source/resource identities as the real immutable receiver does.
function change(
  payload: NativeAudioPayloadV2,
  edit: (next: NativeAudioPayloadV2) => void,
) {
  const next = {
    ...structuredClone(payload),
    source: payload.source,
    resources: payload.resources,
  };
  edit(next);
  return freezeAudioV2(next);
}
function snapshot(
  payload: NativeAudioPayloadV2,
  tick = 0,
): NativeAudioSnapshotV2 {
  return {
    session: 'session:output',
    revision: 'revision:output',
    tick,
    payload,
  };
}
function raw(name: string, value: unknown) {
  const path = join(out, name + '.json');
  writeFileSync(path, JSON.stringify(value, null, 2) + '\n');
  files.push(path);
  return value;
}
function deferred<T>() {
  let resolve!: (value: T) => void, reject!: (error: Error) => void;
  const promise = new Promise<T>((a, b) => {
    resolve = a;
    reject = b;
  });
  return { promise, resolve, reject };
}
async function until(check: () => boolean) {
  for (let i = 0; i < 1000; i++) {
    if (check()) return;
    await delay(5);
  }
  assert.fail('output condition timeout');
}
const decode = async (bytes: ArrayBuffer): Promise<AudioPcm> => {
  const result = decodeNativeAudioWave(Buffer.from(bytes));
  const channels = Array.from({ length: result.channels }, (_, channel) =>
    Float32Array.from(
      { length: result.frames },
      (_, i) => result.samples[i * result.channels + channel]!,
    ),
  );
  return {
    sampleRate: result.sampleRate,
    length: result.frames,
    numberOfChannels: result.channels,
    getChannelData: (c) => channels[c]!,
  };
};
const load = (r: RuntimeAssetReference) =>
  readNativeAudioResource(
    target.root,
    r.projectPath,
    r.derivedHash ?? r.sourceHash,
    () => true,
  );
function device(close: () => Promise<void> = async () => {}) {
  const live = new Map<
    string,
    { gain: number; seconds: number; pcm: AudioPcm }
  >();
  const events: Array<{
    op: string;
    id?: string;
    gain?: number;
    seconds?: number;
    loop?: boolean;
  }> = [];
  let closed = false;
  const api: AudioOutputDeviceV2 = {
    start(id, pcm, seconds, loop, gain) {
      assert(!closed);
      assert(!live.has(id));
      live.set(id, { gain, seconds, pcm });
      events.push({ op: 'start', id, gain, seconds, loop });
      return {
        stop() {
          live.delete(id);
          events.push({ op: 'stop', id });
        },
        gain(value) {
          live.get(id)!.gain = value;
          events.push({ op: 'gain', id, gain: value });
        },
      };
    },
    async close() {
      events.push({ op: 'close-begin' });
      assert.equal(live.size, 0);
      await close();
      closed = true;
      events.push({ op: 'close-end' });
    },
  };
  return { api, live, events };
}
function owner(overrides: { load?: typeof load; decode?: typeof decode } = {}) {
  const diagnostics: AudioOutputDiagnosticV2[] = [];
  const output = new NativeStudioAudioOutputV2(
    overrides.load ?? load,
    overrides.decode ?? decode,
    (d) => diagnostics.push(d),
  );
  return { output, diagnostics };
}
const deps = await build({
  entryPoints: [process.argv[1]!],
  bundle: true,
  platform: 'node',
  format: 'esm',
  packages: 'external',
  write: false,
  metafile: true,
  logLevel: 'silent',
});
const executable = resolve('target/debug/game-runtime.exe');
await runEngineGate(
  'R16',
  'r16-game-ui-audio/1',
  'audio2-output',
  'INTERNAL_OUTPUT_SEMANTICS_NOT_AUDIBLE_QUALIFICATION',
  [
    {
      id: 'master-child-linear-spatial-stereo-and-idle-reuse',
      async run() {
        const { output, diagnostics } = owner(),
          d = device();
        const payload = playing();
        try {
          await output.replaceDevice(async () => d.api);
          output.update(snapshot(payload), 'running');
          await until(() => d.live.size === 32);
          assert.equal(output.work.decodes, 4);
          assert.equal(output.work.loads, 4);
          assert.equal(output.work.residentBytes, 1536000);
          const baseline = output.work;
          for (let tick = 1; tick <= 600; tick++)
            output.update(snapshot(payload, tick), 'running');
          assert.deepEqual(output.work, baseline);
          const adjusted = change(payload, (p) => {
            p.buses[0]!.state!.volume = 0.5;
            p.buses[1]!.state!.volume = 0.5;
            p.emitters[0]!.state!.position.x = 5.5;
          });
          output.update(snapshot(adjusted, 601), 'running');
          for (let i = 0; i < 32; i++) {
            const row = adjusted.voices[i]!,
              v = d.live.get(row.id)!;
            assert.equal(v.gain, i % 2 ? 0.025 * 0.5 * 0.5 * 0.5 : 0.025 * 0.5);
            const left = v.pcm.getChannelData(0),
              right = v.pcm.getChannelData(1);
            assert.equal(left.length, 48000);
            assert.notDeepEqual(left, right);
            assert(Math.abs(left[1]! / right[1]! - 2) < 0.01);
          }
          const far = change(adjusted, (p) => {
            p.emitters[0]!.state!.position.x = 10;
          });
          output.update(snapshot(far, 602), 'running');
          assert.equal(d.live.get(far.voices[1]!.id)!.gain, 0);
          const near = change(adjusted, (p) => {
            p.emitters[0]!.state!.position.x = 1;
          });
          output.update(snapshot(near, 603), 'running');
          assert.equal(d.live.get(near.voices[1]!.id)!.gain, 0.00625);
          assert.equal(output.work.starts, 32);
          assert.equal(output.work.decodes, 4);
          assert.deepEqual(diagnostics, []);
          return raw('gains', {
            work: output.work,
            events: d.events,
            idleTicks: 600,
            stereoPreserved: true,
            audible: false,
          });
        } finally {
          await output.dispose();
          assert.equal(output.work.residentBytes, 0);
        }
      },
    },
    {
      id: 'inactive-bus-listener-emitter-voice-and-invalid-atomicity',
      async run() {
        const { output, diagnostics } = owner(),
          d = device();
        let p = playing();
        try {
          await output.replaceDevice(async () => d.api);
          output.update(snapshot(p), 'running');
          await until(() => d.live.size === 32);
          for (const edit of [
            (v: NativeAudioPayloadV2) => {
              v.buses[0]!.active = false;
            },
            (v: NativeAudioPayloadV2) => {
              v.buses[0]!.state!.muted = true;
            },
            (v: NativeAudioPayloadV2) => {
              v.buses[1]!.active = false;
            },
            (v: NativeAudioPayloadV2) => {
              v.listener!.active = false;
            },
            (v: NativeAudioPayloadV2) => {
              v.emitters[0]!.active = false;
            },
            (v: NativeAudioPayloadV2) => {
              v.emitters[0]!.active = false;
              v.emitters[0]!.state = null;
            },
          ]) {
            p = change(playing(), edit);
            output.update(snapshot(p), 'running');
            assert.equal(d.live.get(p.voices[1]!.id)!.gain, 0);
            assert.equal(
              d.live.get(p.voices[0]!.id)!.gain,
              p.buses[0]!.active && !p.buses[0]!.state!.muted ? 0.025 : 0,
            );
          }
          assert.equal(diagnostics.length, 16); // Same unavailable interval is deduplicated.
          const before = { ...output.work },
            events = d.events.length;
          const bad = structuredClone(p);
          bad.emitters[0]!.state = structuredClone(
            playing().emitters[0]!.state,
          );
          bad.emitters[0]!.state!.maximumDistance = 1;
          assert.throws(
            () => output.update(snapshot(bad), 'running'),
            /emitter state/,
          );
          assert.deepEqual(output.work, before);
          assert.equal(d.events.length, events);
          p = change(p, (v) => {
            v.voices[1]!.active = false;
            v.voices[1]!.state = null;
          });
          output.update(snapshot(p), 'running');
          assert.equal(d.live.size, 31);
          return raw('inactive', {
            work: output.work,
            diagnostics,
            rejectedCandidateDidNotChangeCursors: true,
          });
        } finally {
          await output.dispose();
        }
      },
    },
    {
      id: 'pause-resume-seek-generation-close-and-live-pcm-ownership',
      async run() {
        const close = deferred<void>(),
          first = device(() => close.promise),
          second = device();
        const { output } = owner();
        let p = playing();
        try {
          await output.replaceDevice(async () => first.api);
          output.update(snapshot(p), 'running');
          await until(() => first.live.size === 32);
          output.update(snapshot(p, 15), 'paused');
          assert.equal(first.live.size, 0);
          output.update(snapshot(p, 30), 'running');
          assert.equal(first.live.size, 32);
          assert.equal(first.live.get(p.voices[0]!.id)!.seconds, 0.5);
          p = change(p, (v) => {
            for (const r of v.voices) {
              r.state!.anchorTick = 30;
              r.state!.positionUnits = 12000 * 60;
            }
          });
          output.update(snapshot(p, 30), 'running');
          assert.equal(first.live.get(p.voices[0]!.id)!.seconds, 0.25);
          let activated = false;
          const switching = output.replaceDevice(async () => {
            activated = true;
            return second.api;
          });
          await until(() => first.events.some((e) => e.op === 'close-begin'));
          output.update(snapshot(p, 45), 'running');
          assert(!activated);
          assert.equal(first.live.size, 0);
          assert.equal(second.live.size, 0);
          close.resolve();
          await switching;
          assert.equal(output.work.generation, 2);
          assert.equal(second.live.size, 32);
          assert.equal(second.live.get(p.voices[0]!.id)!.seconds, 0.5);
          assert.equal(output.work.decodes, 4);
          output.unavailable();
          assert.equal(second.live.size, 0);
          output.update(snapshot(p, 60), 'running');
          assert.equal(second.live.size, 0);
          return raw('lifecycle', {
            work: output.work,
            first: first.events,
            second: second.events,
            lossNeedsExplicitRecovery: true,
            audible: false,
          });
        } finally {
          close.resolve();
          await output.dispose();
          assert.equal(output.work.residentBytes, 0);
        }
      },
    },
    {
      id: 'retirement-failure-never-overlaps-and-queue-is-bounded',
      async run() {
        let fail = true,
          activations = 0;
        const old = device(async () => {
          if (fail) throw Error('retirement refused');
        });
        const { output } = owner();
        try {
          await output.replaceDevice(async () => old.api);
          await assert.rejects(
            output.replaceDevice(async () => {
              activations++;
              return device().api;
            }),
            /retirement refused/,
          );
          assert.equal(activations, 0);
          assert.equal(output.work.available, false);
          assert.equal(output.work.generation, 1);
          fail = false;
          const wait = deferred<AudioOutputDeviceV2>();
          const running = output.replaceDevice(() => wait.promise);
          await until(() => output.work.activeOperations === 1);
          const queued = Array.from({ length: 4 }, () =>
            output.replaceDevice(async () => device().api),
          );
          await assert.rejects(
            output.replaceDevice(async () => device().api),
            /QUEUE_FULL/,
          );
          assert.equal(output.work.queuedOperations, 4);
          wait.resolve(device().api);
          await running;
          await Promise.all(queued);
          assert.equal(output.work.generation, 6);
          return raw('retirement', {
            work: output.work,
            failedCloseRetriedBeforeActivation: true,
          });
        } finally {
          fail = false;
          await output.dispose();
        }
      },
    },
    {
      id: 'pending-decode-scene-exit-device-generation-and-dispose-no-resurrection',
      async run() {
        const gate = deferred<void>();
        let blocked = true;
        const { output, diagnostics } = owner({
          decode: async (bytes) => {
            if (blocked) await gate.promise;
            return decode(bytes);
          },
        });
        const first = device(),
          second = device();
        try {
          await output.replaceDevice(async () => first.api);
          output.update(snapshot(playing()), 'running');
          await until(() => output.work.reservedBytes > 0);
          output.update(undefined, 'stopped');
          assert.equal(output.work.residentBytes, 0);
          await output.replaceDevice(async () => second.api);
          const next = snapshot(playing(), 30);
          next.session = 'session:new';
          output.update(next, 'running');
          assert.equal(output.work.decodeLanes, 1);
          blocked = false;
          gate.resolve();
          await until(() => second.live.size === 32);
          assert.equal(first.events.filter((e) => e.op === 'start').length, 0);
          assert.equal(output.work.reservedBytes, 0);
          assert.equal(output.work.residentBytes, 1536000);
          assert.equal(output.work.decodes, 5);
          assert.deepEqual(diagnostics, []);
          const active = deferred<AudioOutputDeviceV2>();
          let activationEntered = false;
          const replacing = output.replaceDevice(() => {
            activationEntered = true;
            return active.promise;
          });
          await until(() => activationEntered);
          const disposed = output.dispose(),
            retired = device();
          active.resolve(retired.api);
          await assert.rejects(replacing, /ACTIVATION_RETIRED/);
          await disposed;
          assert.equal(
            retired.events.filter((e) => e.op === 'start').length,
            0,
          );
          assert(retired.events.some((e) => e.op === 'close-end'));
          assert.equal(output.work.activeVoices, 0);
          assert.equal(output.work.residentBytes, 0);
          return raw('cancellation', {
            work: output.work,
            diagnostics,
            rejectedOldCallbacks: true,
          });
        } finally {
          gate.resolve();
          await output.dispose();
        }
      },
    },
    {
      id: 'hash-metadata-nonfinite-and-shared-content-aliases',
      async run() {
        const outcomes = [];
        for (const kind of ['hash', 'metadata', 'nonfinite'] as const) {
          const { output, diagnostics } = owner({
            load: async (r) => {
              const result = await load(r);
              if (kind === 'hash') result.bytes[0] ^= 1;
              if (kind === 'metadata') result.metadata.channels = 1;
              return result;
            },
            decode: async (bytes) => {
              const result = await decode(bytes);
              if (kind === 'nonfinite') result.getChannelData(0)[0] = NaN;
              return result;
            },
          });
          const d = device();
          try {
            await output.replaceDevice(async () => d.api);
            output.update(snapshot(playing()), 'running');
            await until(
              () => diagnostics.length === 4 && output.work.decodeLanes === 0,
            );
            assert.equal(d.live.size, 0);
            assert.equal(output.work.reservedBytes, 0);
            assert.equal(output.work.residentBytes, 0);
            assert(
              diagnostics.every(
                (v) =>
                  v.code ===
                  {
                    hash: 'NATIVE_AUDIO_RESOURCE_HASH',
                    metadata: 'NATIVE_AUDIO_METADATA_MISMATCH',
                    nonfinite: 'NATIVE_AUDIO_NONFINITE_PCM',
                  }[kind],
              ),
            );
            outcomes.push({ kind, diagnostics, work: output.work });
          } finally {
            await output.dispose();
          }
        }
        const { output } = owner(),
          d = device();
        try {
          const p = structuredClone(playing());
          const firstClip = p.source!.clips[0]!,
            firstResource = p.resources.find((r) => r.id === firstClip.id)!;
          const alias = p.source!.clips[1]!;
          Object.assign(alias, firstClip, { id: alias.id });
          const r = p.resources.find((v) => v.id === alias.id)!;
          Object.assign(r, firstResource, { id: r.id });
          await output.replaceDevice(async () => d.api);
          output.update(snapshot(freezeAudioV2(p)), 'running');
          await until(() => d.live.size === 32);
          assert.equal(output.work.decodes, 3);
          assert.equal(output.work.residentBytes, 1152000);
          const bad = structuredClone(p);
          bad.source!.clips[0]!.frames--;
          bad.source!.clips[0]!.decodedBytes -= 8;
          bad.source!.clips[1]!.frames--;
          bad.source!.clips[1]!.decodedBytes -= 8;
          const before = output.work;
          assert.throws(
            () => output.update(snapshot(bad), 'running'),
            /cached PCM/,
          );
          assert.deepEqual(output.work, before);
          return raw('resources', {
            outcomes,
            aliasWork: output.work,
            metadataConflictAtomic: true,
          });
        } finally {
          await output.dispose();
        }
      },
    },
    {
      id: 'pending-work-uses-latest-committed-gain-phase-and-content-revision',
      async run() {
        const gate = deferred<void>();
        let entered = false;
        const { output, diagnostics } = owner({
          decode: async (bytes) => {
            entered = true;
            await gate.promise;
            return decode(bytes);
          },
        });
        const d = device();
        let p = playing();
        try {
          await output.replaceDevice(async () => d.api);
          output.update(snapshot(p), 'running');
          await until(() => entered);
          p = change(p, (next) => {
            next.buses[0]!.state!.volume = 0.5;
            for (const row of next.voices) {
              row.state!.anchorTick = 12;
              row.state!.positionUnits = 12000 * 60;
              row.state!.playSequence++;
            }
            next.emitters[0]!.state!.position = { x: 3, y: 4, z: 0 };
            next.listener!.state!.position = { x: 0, y: 0, z: 0 };
          });
          output.update(snapshot(p, 27), 'running');
          gate.resolve();
          await until(() => d.live.size === 32);
          for (const value of d.live.values()) assert.equal(value.seconds, 0.5);
          assert.equal(
            d.live.get(p.voices[1]!.id)!.gain,
            0.025 * 0.5 * (5 / 9),
          );
          // Rebind a semantic clip to another physically verified fixture WAV.
          // The new source retains three unique hashes and releases the old owner.
          const next = structuredClone(p),
            before = output.work;
          const first = next.source!.clips[0]!,
            replacement = next.source!.clips[2]!;
          Object.assign(first, replacement, { id: first.id });
          next.resources = next.resources.map((resource) =>
            resource.id === first.id
              ? {
                  ...resource,
                  sourceHash: replacement.sha256,
                  projectPath: next.resources.find(
                    (r) => r.id === replacement.id,
                  )!.projectPath,
                }
              : resource,
          );
          output.update(snapshot(freezeAudioV2(next), 28), 'running');
          assert.equal(output.work.decodes, before.decodes);
          assert.equal(output.work.residentBytes, 3 * 384000);
          assert.equal(output.work.activeVoices, 32);
          assert.deepEqual(diagnostics, []);
          return raw('latest-intent', {
            work: output.work,
            events: d.events,
            pendingUsesLatest: true,
            contentRevisionUsesOwnedHash: true,
          });
        } finally {
          gate.resolve();
          await output.dispose();
        }
      },
    },
    {
      id: 'nonloop-completion-mutable-input-admission-and-loss-during-activation',
      async run() {
        const { output } = owner(),
          d = device();
        try {
          let p = change(playing(), (next) => {
            for (const row of next.voices) row.state!.loop = false;
          });
          await output.replaceDevice(async () => d.api);
          output.update(snapshot(p), 'running');
          await until(() => d.live.size === 32);
          output.update(snapshot(p, 60), 'running');
          assert.equal(d.live.size, 0);
          p = change(p, (next) => {
            for (const row of next.voices) {
              row.state!.anchorTick = 60;
              row.state!.positionUnits = 0;
              row.state!.playSequence++;
            }
          });
          output.update(snapshot(p, 60), 'running');
          assert.equal(d.live.size, 32);
          const mutable = structuredClone(p);
          output.update(snapshot(mutable, 61), 'running');
          mutable.buses[0]!.state!.volume = NaN;
          const before = output.work;
          assert.throws(
            () => output.update(snapshot(mutable, 62), 'running'),
            /bus state/,
          );
          assert.deepEqual(output.work, before);
          assert.throws(
            () => output.update(snapshot(p, 60), 'running'),
            /stale Tick/,
          );
          const activating = deferred<AudioOutputDeviceV2>();
          let entered = false;
          const pending = output.replaceDevice(() => {
            entered = true;
            return activating.promise;
          });
          await until(() => entered);
          output.unavailable();
          const late = device();
          activating.resolve(late.api);
          await assert.rejects(pending, /ACTIVATION_RETIRED/);
          assert.equal(output.work.generation, 1);
          assert.equal(output.work.available, false);
          assert.equal(late.live.size, 0);
          assert(late.events.some((e) => e.op === 'close-end'));
          return raw('termination', {
            work: output.work,
            lossRejectedPendingActivation: true,
            nonloopEndsAtFrameBoundary: true,
          });
        } finally {
          await output.dispose();
        }
      },
    },
    ...[1, 4, 8].map((batch) => ({
      id: 'real-runtime-frozen-720tick-output-batch-' + batch,
      async run() {
        const original = originalFixture.definition.command;
        const previous = original.registry as {
          components: Array<{ type: string }>;
        };
        const command = {
          ...structuredClone(original),
          components,
          audio,
          registry: installAudioSchemaV2({
            ...previous,
            components: previous.components.filter(
              (c) => c.type !== 'audio:voice',
            ),
          }),
          objects: objects.map((o) => o.id),
          object_states: Object.fromEntries(
            objects.map((o) => [
              o.id,
              {
                name: o.name,
                parent: o.parentId,
                enabled: o.enabled,
                visible: o.visible ?? true,
                order: o.order,
              },
            ]),
          ),
          modules: original.modules.map((m) => ({
            ...m,
            code: compileNativeModule(
              m.source,
              readFileSync(join(target.root, 'scripts/ui-audio.ts'), 'utf8'),
            ),
          })),
          systems: original.systems.map((s) => ({
            ...s,
            writable: [
              ...s.writable,
              ...target.components.map((c) => ({
                object: c.object,
                component: c.component,
              })),
            ],
          })),
        };
        command.project_revision = createHash('sha256')
          .update(JSON.stringify(command))
          .digest('hex');
        raw('command-' + batch, command);
        const client = new NativeRuntimeClient({
          executable,
          projectRoot: target.root,
        });
        const { output, diagnostics } = owner(),
          d = device();
        try {
          const opened = await client.request<{
            session: string;
            revision: string;
            tick: number;
            object_metadata: unknown;
            transforms2d: unknown;
            transforms3d?: unknown;
          }>({
            ...command,
            component_observation: 'presentation-audio2-components/1',
          });
          const w = world();
          w.installObjectState(
            opened.object_metadata,
            opened.transforms2d,
            opened.transforms3d,
          );
          const projection = new NativeAudioProjectionV2(w, audio, resources),
            encoder = new NativeAudioEncoderV2(),
            receiver = new NativeAudioDecoderV2();
          await output.replaceDevice(async () => d.api);
          const samples = [];
          for (let tick = 0, sequence = 0; tick < 720; sequence++) {
            const count = Math.min(batch, 720 - tick);
            const advanced = await client.request<{
              failure: unknown;
              ticks: unknown[];
            }>({
              op: 'advance',
              request: {
                protocol: 'native-session/6',
                session: opened.session,
                revision: opened.revision,
                sequence,
                expected_tick: tick,
                ticks: count,
                inputs: Array.from({ length: count }, () => []),
              },
            });
            assert.equal(advanced.failure, null);
            for (const record of advanced.ticks) {
              projection.update(w, w.applyRecords([record]));
              const id = {
                session: opened.session,
                revision: opened.revision,
                tick: w.tick,
              };
              const patch = encoder.encode({
                ...id,
                payload: projection.payload,
              });
              const received = receiver.apply(
                patch === undefined
                  ? undefined
                  : JSON.parse(JSON.stringify(patch)),
                id,
              );
              output.update(received, 'running');
              if (w.tick === 1) await until(() => d.live.size === 32);
              const playingNow =
                w.tick <= 480 || (w.tick >= 511 && w.tick <= 660);
              assert.equal(d.live.size, playingNow ? 32 : 0);
              if (playingNow) {
                const master = w.tick >= 601 ? 0.5 : 1;
                const child =
                  w.tick >= 181 && w.tick <= 240
                    ? 0
                    : w.tick >= 121 && w.tick <= 180
                      ? 0.5
                      : 1;
                const attenuation =
                  w.tick >= 361 && w.tick <= 420
                    ? 0
                    : w.tick >= 301 && w.tick <= 360
                      ? 0.5
                      : 1;
                for (let i = 0; i < 32; i++)
                  assert.equal(
                    d.live.get(received.payload.voices[i]!.id)!.gain,
                    0.025 * master * (i % 2 ? child * attenuation : 1),
                  );
              }
              if (patch !== undefined)
                samples.push({
                  tick: w.tick,
                  work: output.work,
                  live: [...d.live].map(([id, value]) => ({
                    id,
                    gain: value.gain,
                    seconds: value.seconds,
                  })),
                });
            }
            tick += count;
          }
          assert.equal(output.work.decodes, 4);
          assert.equal(output.work.starts, 96);
          assert.equal(output.work.plans, 12);
          assert.deepEqual(diagnostics, []);
          return raw('runtime-' + batch, {
            batch,
            ticks: 720,
            samples,
            work: output.work,
            diagnostics,
            actualRuntime: true,
            actualPcm: true,
            device: 'injected',
            audible: false,
            publicEntry: false,
          });
        } finally {
          await output.dispose();
          await client.dispose();
        }
      },
    })),
  ],
  [
    ...Object.keys(deps.metafile!.inputs),
    ...nativeRuntimeEvidenceSources(),
    executable,
    'docs/design/R16-DELIVERY-CONTRACT.json',
    'docs/design/R16-TARGET-SOURCE-SEMANTICS.json',
  ],
  () => files,
);
