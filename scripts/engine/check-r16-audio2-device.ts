import assert from 'node:assert/strict';
import { build } from 'esbuild';
import {
  NativeAudioDeviceController,
  type AudioEndpoint,
  type PreparedAudioDevice,
} from '../../studio/electron/renderer/native-audio-device-controller.ts';
import {
  concreteAudioEndpoints,
  webAudioBackendV2,
} from '../../studio/electron/renderer/native-audio-web-device-v2.ts';
import { NativeStudioAudioOutputV2 } from '../../studio/electron/renderer/native-audio-output-v2.ts';
import type { AudioDeviceRequest } from '../../studio/contracts/native-audio-device.ts';
import { runEngineGate } from './evidence.ts';

const flush = async () => {
  for (let i = 0; i < 40; i++) await Promise.resolve();
};
const deferred = () => {
  let resolve!: () => void, reject!: (error: Error) => void;
  const promise = new Promise<void>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
};
function harness() {
  const output = new NativeStudioAudioOutputV2(
    async () => {
      throw Error('no content');
    },
    async () => {
      throw Error('no content');
    },
    () => {},
  );
  let endpoints: AudioEndpoint[] = [
    {
      key: 'native-endpoint-a',
      label: '扬声器',
      available: true,
      isDefault: true,
    },
    {
      key: 'native-endpoint-b',
      label: '扬声器',
      available: true,
      isDefault: false,
    },
  ];
  const timers = new Set<() => void>();
  const created: Array<{
    endpoint: string;
    loss: () => void;
    closes: number;
    activations: number;
    device: PreparedAudioDevice;
  }> = [];
  let activate: (() => Promise<void>) | undefined,
    close: (() => Promise<void>) | undefined;
  const control = new NativeAudioDeviceController(
    'host:device',
    output,
    {
      async inventory() {
        return endpoints;
      },
      create(endpoint, loss) {
        const activation = activate,
          retirement = close;
        const entry = {
          endpoint,
          loss,
          closes: 0,
          activations: 0,
          device: undefined as unknown as PreparedAudioDevice,
        };
        entry.device = {
          async activate() {
            entry.activations++;
            await activation?.();
          },
          async close() {
            entry.closes++;
            await retirement?.();
          },
          start() {
            throw Error('empty source');
          },
        };
        created.push(entry);
        return entry.device;
      },
    },
    {
      set(callback, ms) {
        assert.equal(ms, 5000);
        timers.add(callback);
        return callback;
      },
      clear(timer) {
        timers.delete(timer as () => void);
      },
    },
  );
  const request = (
    operation: AudioDeviceRequest['operation'],
    extra: Partial<AudioDeviceRequest> = {},
  ) =>
    control.request({
      protocol: 'native-audio-device/1',
      requestId: 'request:test',
      hostSession: 'host:device',
      inventoryRevision: control.snapshot().inventoryRevision,
      operation,
      ...extra,
    });
  return {
    output,
    control,
    created,
    request,
    timers,
    endpoints: (value: AudioEndpoint[]) => {
      endpoints = value;
    },
    activate: (value: () => Promise<void>) => {
      activate = value;
    },
    close: (value: () => Promise<void>) => {
      close = value;
    },
    async ids() {
      const reply = await request({ op: 'inventory' });
      assert.equal(reply.error, null);
      return reply.devices.map((d) => d.id);
    },
  };
}
const deps = await build({
  entryPoints: [process.argv[1]!],
  bundle: true,
  platform: 'node',
  format: 'esm',
  packages: 'external',
  write: false,
  metafile: true,
});
await runEngineGate(
  'R16',
  'r16-game-ui-audio/1',
  'audio2-device',
  'INTERNAL_DEVICE_INJECTION_NOT_AUDIBLE',
  [
    {
      id: 'inventory-private-stable-identities-and-aliases',
      async run() {
        const h = harness(),
          ids = await h.ids(),
          original = h.control.snapshot();
        assert.equal(ids.length, 2);
        assert.notEqual(ids[0], ids[1]);
        assert(!JSON.stringify(original).includes('native-endpoint'));
        assert.deepEqual(await h.ids(), ids);
        original.devices[0]!.label = 'mutated';
        assert.notEqual(h.control.snapshot().devices[0]!.label, 'mutated');
        const row = (deviceId: string, groupId: string) =>
          ({
            deviceId,
            groupId,
            label: 'same',
            kind: 'audiooutput',
          }) as MediaDeviceInfo;
        assert.deepEqual(
          concreteAudioEndpoints([
            row('default', 'g'),
            row('communications', 'g'),
            row('real', 'g'),
          ]),
          [{ key: 'real', label: 'same', isDefault: true, available: true }],
        );
        assert.equal(
          concreteAudioEndpoints([row('default', ''), row('real', '')])[0]!
            .isDefault,
          false,
        );
        assert.equal(concreteAudioEndpoints([row('default', 'g')]).length, 0);
        const revision = original.inventoryRevision;
        h.endpoints([
          {
            key: 'new-native-key',
            label: 'same',
            isDefault: true,
            available: true,
          },
        ]);
        const fresh = await h.ids();
        assert(!ids.includes(fresh[0]!));
        assert(h.control.snapshot().inventoryRevision > revision);
        await h.output.dispose();
        return { aliasesDeduplicated: true, endpointKeysExposed: false };
      },
    },
    {
      id: 'exact-request-and-stale-admission-no-output-change',
      async run() {
        const h = harness(),
          [id] = await h.ids();
        assert.equal(
          (await h.request({ op: 'select', device: id! })).status,
          'ready',
        );
        const before = h.control.snapshot();
        for (const extra of [
          { protocol: 'bad' },
          { hostSession: 'other' },
          { inventoryRevision: 0 },
          { surprise: true },
        ]) {
          const reply = await h.request(
            { op: 'select', device: id! },
            extra as Partial<AudioDeviceRequest>,
          );
          assert(reply.error);
          assert.equal(h.created.length, 1);
          assert.equal(h.output.work.available, true);
        }
        assert((await h.request({ op: 'recover', device: 'unknown' })).error);
        assert.equal(h.control.snapshot().generation, before.generation);
        assert.equal((await h.request({ op: 'close' })).status, 'closed');
        assert((await h.request({ op: 'select', device: id! })).error);
        return { rejectsBeforeRetirement: true };
      },
    },
    {
      id: 'recovery-retirement-ordered-and-old-loss-ignored',
      async run() {
        const h = harness(),
          [id, other] = await h.ids();
        const barrier = deferred();
        h.close(() => barrier.promise);
        await h.request({ op: 'select', device: id! });
        const switching = h.request({ op: 'select', device: other! });
        await flush();
        assert.equal(h.created.length, 1);
        assert.equal(h.created[0]!.closes, 1);
        assert.equal(h.output.work.available, false);
        barrier.resolve();
        assert.equal((await switching).generation, 2);
        h.created[0]!.loss();
        assert.equal(h.control.snapshot().status, 'ready');
        h.created[1]!.loss();
        assert.equal(h.control.snapshot().status, 'unavailable');
        assert.equal(h.output.work.available, false);
        assert.equal(
          (await h.request({ op: 'recover', device: other! })).generation,
          3,
        );
        await h.request({ op: 'close' });
        return { freshGenerations: 3, overlap: false };
      },
    },
    {
      id: 'failed-preparation-keeps-owner-until-retired',
      async run() {
        const h = harness(),
          [id] = await h.ids();
        h.activate(async () => {
          throw Error('sink failed');
        });
        const first = await h.request({ op: 'select', device: id! });
        assert.equal(first.status, 'failed');
        assert.equal(first.generation, 0);
        const barrier = deferred();
        h.created[0]!.device.close = () => barrier.promise;
        h.activate(async () => {});
        const second = h.request({ op: 'recover', device: id! });
        await flush();
        assert.equal(h.created.length, 1);
        barrier.resolve();
        assert.equal((await second).status, 'ready');
        await h.request({ op: 'close' });
        return { failedContextOwned: true };
      },
    },
    {
      id: 'timeout-retains-lane-and-retires-late-activation',
      async run() {
        const h = harness(),
          [id] = await h.ids(),
          barrier = deferred();
        h.activate(() => barrier.promise);
        const first = h.request({ op: 'select', device: id! });
        await flush();
        assert.equal(h.created.length, 1);
        for (const timer of h.timers) timer();
        assert.equal((await first).error?.code, 'NATIVE_AUDIO_DEVICE_TIMEOUT');
        assert.equal(h.control.work.activeOperations, 1);
        h.activate(async () => {});
        const pending = Array.from({ length: 4 }, () =>
          h.request({ op: 'recover', device: id! }),
        );
        assert.equal(
          (await h.request({ op: 'recover', device: id! })).error?.code,
          'NATIVE_AUDIO_DEVICE_QUEUE_FULL',
        );
        assert.equal(h.created.length, 1);
        barrier.resolve();
        const replies = await Promise.all(pending);
        assert(replies.every((r) => !r.error));
        assert.equal(h.created[0]!.closes, 1);
        assert.equal(h.output.work.generation, 4); // timed-out activation never becomes ready
        assert.deepEqual(h.control.work, {
          activeOperations: 0,
          queuedOperations: 0,
        });
        await h.request({ op: 'close' });
        return {
          timeoutMs: 5000,
          queuedBound: 4,
          lateActivationPublished: false,
        };
      },
    },
    {
      id: 'queued-deadline-cancels-without-disturbing-active-owner',
      async run() {
        const h = harness(),
          [id] = await h.ids(),
          barrier = deferred();
        h.activate(() => barrier.promise);
        const first = h.request({ op: 'select', device: id! });
        await flush();
        const pending = h.request({ op: 'close' });
        const timers = [...h.timers];
        assert.equal(timers.length, 2);
        timers[1]!();
        assert.equal(
          (await pending).error?.code,
          'NATIVE_AUDIO_DEVICE_TIMEOUT',
        );
        assert.equal(h.created[0]!.closes, 0);
        barrier.resolve();
        assert.equal((await first).status, 'ready');
        await flush();
        assert.equal(h.created.length, 1);
        assert.equal(h.control.snapshot().status, 'ready');
        assert.equal(h.timers.size, 0);
        assert.equal((await h.request({ op: 'close' })).status, 'closed');
        return { queuedTimeoutHasNoSideEffects: true };
      },
    },
    {
      id: 'failed-close-not-acknowledged-and-retry-retires-owner',
      async run() {
        const h = harness(),
          [id] = await h.ids();
        let fail = true;
        h.close(async () => {
          if (fail) throw Error('native close failed');
        });
        await h.request({ op: 'select', device: id! });
        assert.equal((await h.request({ op: 'close' })).status, 'failed');
        assert.equal(h.created[0]!.closes, 1);
        fail = false;
        assert.equal((await h.request({ op: 'close' })).status, 'closed');
        assert.equal(h.created[0]!.closes, 2);
        return { retriesRetainedOwner: true };
      },
    },
    {
      id: 'web-adapter-context-loss-sink-change-and-failed-retirement',
      async run() {
        const events = new EventTarget();
        const info = {
          deviceId: 'concrete',
          groupId: 'group',
          kind: 'audiooutput',
          label: 'speaker',
        } as MediaDeviceInfo;
        let inventory = [info],
          losses = 0,
          closes = 0,
          failClose = true;
        const contextEvents = new EventTarget();
        const context = Object.assign(contextEvents, {
          state: 'suspended',
          sinkId: '',
          async setSinkId(id: string) {
            this.sinkId = id;
          },
          async resume() {
            this.state = 'running';
          },
          async close() {
            closes++;
            if (failClose) throw Error('close failed');
            this.state = 'closed';
          },
        });
        const devices = Object.assign(events, {
          async enumerateDevices() {
            return inventory;
          },
        });
        const backend = webAudioBackendV2(
          devices,
          () =>
            context as unknown as AudioContext & {
              setSinkId(id: string): Promise<void>;
              sinkId: string;
            },
        );
        const first = backend.create('concrete', () => {
          losses++;
        });
        await first.activate();
        context.sinkId = 'unexpected';
        contextEvents.dispatchEvent(new Event('sinkchange'));
        assert.equal(losses, 1);
        contextEvents.dispatchEvent(new Event('statechange'));
        assert.equal(losses, 1);
        await assert.rejects(first.close(), /close failed/);
        assert.equal(closes, 1);
        failClose = false;
        await first.close();
        assert.equal(closes, 2);
        contextEvents.dispatchEvent(new Event('sinkchange'));
        assert.equal(losses, 1);
        context.state = 'suspended';
        const second = backend.create('concrete', () => {
          losses++;
        });
        await second.activate();
        inventory = [];
        events.dispatchEvent(new Event('devicechange'));
        await flush();
        assert.equal(losses, 2);
        await second.close();
        const missing = backend.create('concrete', () => {
          losses++;
        });
        await assert.rejects(missing.activate(), /REMOVED/);
        await missing.close();
        return {
          nativeEventSemanticsInjected: true,
          noInvisibleFallback: true,
          failedCloseRetried: true,
        };
      },
    },
    {
      id: 'inventory-bounds-and-removed-device-loss',
      async run() {
        const h = harness(),
          [id] = await h.ids();
        await h.request({ op: 'select', device: id! });
        h.endpoints([]);
        await h.ids();
        assert.equal(h.control.snapshot().status, 'unavailable');
        assert.equal(h.output.work.available, false);
        const revision = h.control.snapshot().inventoryRevision;
        for (const endpoints of [
          Array.from({ length: 65 }, (_, i) => ({
            key: `key:${i}`,
            label: '',
            isDefault: false,
            available: true,
          })),
          [
            {
              key: 'key',
              label: '中'.repeat(86),
              isDefault: true,
              available: true,
            },
          ],
        ]) {
          h.endpoints(endpoints);
          assert((await h.request({ op: 'inventory' })).error);
          assert.equal(h.control.snapshot().inventoryRevision, revision);
        }
        await h.request({ op: 'close' });
        return { maximumDevices: 64, labelBytes: 256 };
      },
    },
  ],
  [
    ...Object.keys(deps.metafile!.inputs),
    'docs/design/R16-DELIVERY-CONTRACT.json',
  ],
);
