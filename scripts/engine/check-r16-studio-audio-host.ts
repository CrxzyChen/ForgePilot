import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { build } from 'esbuild';
import { NativeStudioAudioSession } from '../../studio/electron/renderer/native-studio-audio-session.ts';
import { NativeStudioAudioOutputV2 } from '../../studio/electron/renderer/native-audio-output-v2.ts';
import {
  NativeStudioAudioOutput,
  webAudioDevice,
} from '../../studio/electron/renderer/native-audio-output.ts';
import {
  decodeNativeAudioWave,
  nativeAudioWaveMetadata,
} from '../../studio/compiler/native-audio-wave.ts';
import type { AudioEndpoint } from '../../studio/electron/renderer/native-audio-device-controller.ts';
import type { NativeAudioSnapshotV2 } from '../../studio/contracts/native-audio-v2.ts';
import type { NativeAudioDeliverySnapshot } from '../../studio/contracts/native-audio-delivery.ts';
import type { AudioDeviceRequest } from '../../studio/contracts/native-audio-device.ts';
import { runEngineGate } from './evidence.ts';

const fixturePath = 'fixtures/engine/runtime/audio2-player-reference.json';
const fixture = JSON.parse(readFileSync(fixturePath, 'utf8'));
function publication(session = 'session:one'): NativeAudioSnapshotV2 {
  const payload = structuredClone(fixture.initial);
  for (const voice of payload.voices) voice.state.playing = true;
  return { session, revision: 'revision:one', tick: 0, payload };
}
const legacy = {
  session: 'session:legacy',
  revision: 'revision:legacy',
  tick: 0,
  payload: {
    version: 'native-audio-payload/1',
    source: null,
    voices: [],
    resources: [],
  },
} as unknown as NativeAudioDeliverySnapshot;
function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((yes) => {
    resolve = yes;
  });
  return { promise, resolve };
}
async function until(test: () => boolean) {
  for (let i = 0; i < 1500; i++) {
    if (test()) return;
    await delay(5);
  }
  assert.fail('host condition timeout');
}
function harness() {
  const outputs: NativeStudioAudioOutputV2[] = [],
    errors: string[] = [];
  const roots: string[] = [],
    legacyRoots: string[] = [];
  const contexts: {
    lost: () => void;
    closed: boolean;
    closeCalls: number;
    starts: number;
    live: Set<string>;
  }[] = [];
  let inventories = 0,
    active = 0,
    peak = 0,
    legacyCloses = 0;
  let endpoints: AudioEndpoint[] = [
    { key: 'private:a', label: '同名扬声器', isDefault: true, available: true },
    {
      key: 'private:b',
      label: '同名扬声器',
      isDefault: false,
      available: true,
    },
  ];
  let activation: (() => Promise<void>) | undefined;
  let retirement: (() => Promise<void>) | undefined;
  let inventoryWait: (() => Promise<void>) | undefined;
  const session = new NativeStudioAudioSession({
    legacy(root, report) {
      legacyRoots.push(root);
      active++;
      peak = Math.max(peak, active);
      let closed = false;
      return new NativeStudioAudioOutput(
        async () => {
          throw Error('empty');
        },
        {
          running: true,
          resume: async () => {},
          decode: async () => {
            throw Error('empty');
          },
          start: () => {
            throw Error('empty');
          },
          async close() {
            legacyCloses++;
            await retirement?.();
            if (!closed) {
              closed = true;
              active--;
            }
          },
        },
        report,
      );
    },
    output(root, report) {
      roots.push(root);
      const output = new NativeStudioAudioOutputV2(
        async (resource) => {
          const bytes = Buffer.from(
            fixture.waves[resource.projectPath],
            'base64',
          );
          return { bytes, metadata: nativeAudioWaveMetadata(bytes) };
        },
        async (bytes) => {
          const wave = decodeNativeAudioWave(Buffer.from(bytes));
          const channels = Array.from({ length: wave.channels }, (_, c) =>
            Float32Array.from(
              { length: wave.frames },
              (_, i) => wave.samples[i * wave.channels + c]!,
            ),
          );
          return {
            sampleRate: wave.sampleRate,
            length: wave.frames,
            numberOfChannels: wave.channels,
            getChannelData: (c) => channels[c]!,
          };
        },
        report,
      );
      outputs.push(output);
      return output;
    },
    backend: () => ({
      async inventory() {
        inventories++;
        await inventoryWait?.();
        return endpoints;
      },
      create(_endpoint, lost) {
        const ctx = {
          lost,
          closed: false,
          closeCalls: 0,
          starts: 0,
          live: new Set<string>(),
        };
        active++;
        peak = Math.max(peak, active);
        contexts.push(ctx);
        return {
          activate: async () => {
            await activation?.();
          },
          async close() {
            ctx.closeCalls++;
            assert.equal(ctx.live.size, 0);
            await retirement?.();
            if (!ctx.closed) {
              ctx.closed = true;
              active--;
            }
          },
          start(id) {
            assert(!ctx.closed);
            ctx.starts++;
            ctx.live.add(id);
            return {
              stop: () => {
                ctx.live.delete(id);
              },
              gain: () => {},
            };
          },
        };
      },
    }),
  });
  const acquire = (root = 'project:one') =>
    session.acquire(root, (message) => errors.push(message));
  const request = (operation: AudioDeviceRequest['operation']) => {
    const d = session.getSnapshot().device!;
    return session.request({
      protocol: d.protocol,
      requestId: 'request:host-test',
      hostSession: d.hostSession,
      inventoryRevision: d.inventoryRevision,
      operation,
    });
  };
  return {
    session,
    acquire,
    request,
    outputs,
    errors,
    roots,
    legacyRoots,
    contexts,
    set endpoints(value: AudioEndpoint[]) {
      endpoints = value;
    },
    set activation(value: (() => Promise<void>) | undefined) {
      activation = value;
    },
    set retirement(value: (() => Promise<void>) | undefined) {
      retirement = value;
    },
    set inventoryWait(value: (() => Promise<void>) | undefined) {
      inventoryWait = value;
    },
    get work() {
      return { inventories, active, peak, legacyCloses };
    },
  };
}
const deps = await build({
  entryPoints: [process.argv[1]!],
  bundle: true,
  platform: 'node',
  packages: 'external',
  format: 'esm',
  write: false,
  metafile: true,
});
await runEngineGate(
  'R16',
  'r16-game-ui-audio/1',
  'studio-audio-host',
  'INJECTED_DEVICE_ACTUAL_OUTPUT_LIFECYCLE_NOT_PUBLIC',
  [
    {
      id: 'default-pcm-pause-loss-notification-explicit-recovery',
      async run() {
        const h = harness(),
          lease = h.acquire(),
          p = publication();
        let notices = 0;
        h.session.subscribe(() => {
          notices++;
        });
        lease.update(p, 'running', []);
        await until(() => h.outputs[0]?.work.activeVoices === 32);
        assert.equal(h.outputs[0]!.work.decodes, 4);
        assert.equal(h.work.peak, 1);
        const d = h.session.getSnapshot().device!;
        assert.equal(d.devices.length, 2);
        assert.equal(new Set(d.devices.map((v) => v.id)).size, 2);
        assert(d.devices.find((v) => v.id === d.selected)!.isDefault);
        assert(!JSON.stringify(d).includes('private:'));
        lease.update(p, 'paused', []);
        assert.equal(h.contexts[0]!.live.size, 0);
        const before = notices;
        h.contexts[0]!.lost();
        assert(notices > before);
        assert.equal(h.session.getSnapshot().device!.status, 'unavailable');
        assert.equal(h.contexts.length, 1);
        assert.equal(
          (await h.request({ op: 'recover', device: d.selected! })).status,
          'ready',
        );
        assert(h.contexts[0]!.closed);
        assert.equal(h.contexts[1]!.starts, 0);
        h.contexts[0]!.lost();
        assert.equal(h.session.getSnapshot().device!.status, 'ready');
        lease.update({ ...p, tick: 120 }, 'running', []);
        await until(() => h.contexts[1]!.live.size === 32);
        assert.equal(h.outputs[0]!.work.decodes, 4);
        const stable = h.session.getSnapshot();
        const count = notices;
        for (let tick = 121; tick < 201; tick++)
          lease.update({ ...p, tick }, 'running', []);
        assert.equal(h.session.getSnapshot(), stable);
        assert.equal(notices, count);
        lease.release();
        await until(() => h.work.active === 0);
        assert.equal(h.outputs[0]!.work.residentBytes, 0);
        return {
          voices: 32,
          decodes: 4,
          hotTicksWithoutStateNotification: 80,
          peakOwners: h.work.peak,
        };
      },
    },
    {
      id: 'no-default-no-fallback-explicit-identity',
      async run() {
        const h = harness();
        h.endpoints = [
          {
            key: 'private:only',
            label: '扬声器',
            isDefault: false,
            available: true,
          },
        ];
        const lease = h.acquire();
        lease.update(publication(), 'paused', []);
        await until(() => h.session.getSnapshot().phase === 'active');
        assert.equal(h.contexts.length, 0);
        assert.equal(
          h.session.getSnapshot().error!.code,
          'NATIVE_AUDIO_DEFAULT_UNAVAILABLE',
        );
        const d = h.session.getSnapshot().device!;
        assert.equal(
          (await h.request({ op: 'select', device: d.devices[0]!.id })).status,
          'ready',
        );
        assert.equal(h.contexts[0]!.starts, 0);
        lease.release();
        await until(() => h.work.active === 0);
      },
    },
    {
      id: 'failed-close-retains-owner-blocks-project-until-explicit-retry',
      async run() {
        const h = harness(),
          old = h.acquire('old');
        old.update(publication(), 'running', []);
        await until(() => h.outputs[0]?.work.activeVoices === 32);
        h.retirement = async () => {
          throw Error('injected close failure');
        };
        const next = h.acquire('new');
        next.update(publication('session:new'), 'running', []);
        await until(() => h.session.getSnapshot().phase === 'blocked');
        assert.deepEqual(h.roots, ['old']);
        assert.equal(h.contexts[0]!.live.size, 0);
        assert.equal(h.work.active, 1);
        old.update(publication(), 'running', []);
        old.release();
        next.update(publication('session:new'), 'paused', []);
        await delay(20);
        assert.equal(h.contexts[0]!.closeCalls, 1);
        h.retirement = undefined;
        h.session.retryRetirement();
        await until(() => h.session.getSnapshot().device?.status === 'ready');
        assert.deepEqual(h.roots, ['old', 'new']);
        assert.equal(h.work.peak, 1);
        assert.equal(h.contexts[1]!.starts, 0);
        next.release();
        await until(() => h.work.active === 0);
      },
    },
    {
      id: 'late-activation-cannot-revive-replaced-project',
      async run() {
        const h = harness(),
          held = deferred();
        h.activation = () => held.promise;
        const old = h.acquire('old');
        old.update(publication(), 'running', []);
        await until(() => h.contexts.length === 1);
        const next = h.acquire('new');
        next.update(publication('session:new'), 'paused', []);
        assert.equal(h.contexts[0]!.live.size, 0);
        h.activation = undefined;
        held.resolve();
        await until(
          () =>
            h.roots.length === 2 &&
            h.session.getSnapshot().device?.status === 'ready',
        );
        assert.equal(h.contexts[0]!.starts, 0);
        assert(h.contexts[0]!.closed);
        assert.equal(h.work.peak, 1);
        next.release();
        await until(() => h.work.active === 0);
      },
    },
    {
      id: 'legacy-close-acknowledgement-and-retry-before-audio2',
      async run() {
        const h = harness(),
          lease = h.acquire();
        lease.update(legacy, 'running', []);
        await until(() => h.legacyRoots.length === 1);
        const held = deferred();
        h.retirement = () => held.promise;
        lease.update(publication(), 'running', []);
        await delay(20);
        assert.equal(h.outputs.length, 0);
        assert.equal(h.work.legacyCloses, 1);
        h.retirement = undefined;
        held.resolve();
        await until(() => h.outputs[0]?.work.activeVoices === 32);
        assert.equal(h.work.peak, 1);
        h.retirement = async () => {
          throw Error('close v2');
        };
        lease.update(legacy, 'running', []);
        await until(() => h.session.getSnapshot().phase === 'blocked');
        assert.equal(h.legacyRoots.length, 1);
        h.retirement = undefined;
        h.session.retryRetirement();
        await until(() => h.legacyRoots.length === 2);
        assert.equal(h.work.peak, 1);
        lease.release();
        await until(() => h.work.active === 0);
      },
    },
    {
      id: 'invalid-publication-before-inventory-and-strictmode-lease',
      async run() {
        const h = harness(),
          old = h.acquire();
        old.release();
        const lease = h.acquire();
        const bad = publication();
        bad.tick = -1;
        lease.update(bad, 'running', []);
        await until(() => h.session.getSnapshot().phase === 'inactive');
        assert.equal(h.work.inventories, 0);
        assert.equal(h.contexts.length, 0);
        assert(h.errors.length);
        lease.update(publication(), 'running', []);
        await delay(10);
        assert.equal(h.contexts.length, 0);
        lease.update(publication('session:after-failure'), 'paused', []);
        await until(() => h.session.getSnapshot().device?.status === 'ready');
        lease.release();
        await until(() => h.work.active === 0);
        const fresh = h.acquire();
        fresh.update(publication(), 'paused', []);
        await until(() => h.session.getSnapshot().device?.status === 'ready');
        old.release();
        old.update(publication(), 'running', []);
        assert.equal(h.contexts[0]!.starts, 0);
        fresh.release();
        await until(() => h.work.active === 0);
      },
    },
    {
      id: 'pending-native-retirement-deadline-keeps-ownership',
      async run() {
        const h = harness(),
          old = h.acquire();
        old.update(publication(), 'paused', []);
        await until(() => h.session.getSnapshot().device?.status === 'ready');
        const held = deferred();
        h.retirement = () => held.promise;
        const next = h.acquire('next');
        next.update(publication('session:new'), 'paused', []);
        await until(() => h.session.getSnapshot().phase === 'blocked');
        assert.equal(
          h.session.getSnapshot().error!.code,
          'NATIVE_AUDIO_DEVICE_TIMEOUT',
        );
        assert.equal(h.session.getSnapshot().activeOperations, 1);
        assert.equal(h.roots.length, 1);
        held.resolve();
        h.retirement = undefined;
        await until(() => h.session.getSnapshot().activeOperations === 0);
        assert.equal(h.session.getSnapshot().phase, 'blocked');
        assert.equal(h.roots.length, 1);
        h.session.retryRetirement();
        await until(
          () =>
            h.roots.length === 2 &&
            h.session.getSnapshot().device?.status === 'ready',
        );
        assert.equal(h.work.peak, 1);
        next.release();
        await until(() => h.work.active === 0);
      },
    },
    {
      id: 'explicit-command-cancels-startup-continuation',
      async run() {
        const h = harness(),
          held = deferred();
        h.inventoryWait = () => held.promise;
        const lease = h.acquire();
        lease.update(publication(), 'paused', []);
        await until(() => h.work.inventories === 1);
        const pending = h.request({ op: 'inventory' });
        held.resolve();
        const reply = await pending;
        assert.equal(reply.error!.code, 'NATIVE_AUDIO_INVENTORY_STALE');
        await until(() => h.session.getSnapshot().phase === 'active');
        assert.equal(h.contexts.length, 0);
        const current = h.session.getSnapshot().device!;
        await h.request({
          op: 'select',
          device: current.devices.find((d) => d.isDefault)!.id,
        });
        assert.equal(h.contexts.length, 1);
        lease.release();
        await until(() => h.work.active === 0);
      },
    },
    {
      id: 'legacy-web-context-failed-close-retained-for-retry',
      async run() {
        const original = globalThis.AudioContext;
        let created = 0,
          closes = 0;
        class Context {
          state = 'suspended';
          constructor() {
            created++;
          }
          async resume() {
            this.state = 'running';
          }
          async close() {
            closes++;
            if (closes === 1) throw Error('native close failed');
            this.state = 'closed';
          }
        }
        globalThis.AudioContext = Context as unknown as typeof AudioContext;
        try {
          const device = webAudioDevice();
          await device.resume();
          assert(device.running);
          await assert.rejects(
            async () => device.close(),
            /native close failed/,
          );
          await assert.rejects(
            () => device.resume(),
            /NATIVE_AUDIO_DEVICE_CLOSED/,
          );
          await device.close();
          assert(!device.running);
          assert.equal(created, 1);
          assert.equal(closes, 2);
        } finally {
          globalThis.AudioContext = original;
        }
      },
    },
  ],
  [
    process.argv[1]!,
    fixturePath,
    'docs/design/R16-STUDIO-AUDIO-HOST-CONTRACT.json',
    ...Object.keys(deps.metafile!.inputs),
  ],
);
