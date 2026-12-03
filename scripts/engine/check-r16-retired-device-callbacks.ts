import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { NativeAudioDeviceController } from '../../studio/electron/renderer/native-audio-device-controller.ts';
import { NativeStudioAudioOutputV2 } from '../../studio/electron/renderer/native-audio-output-v2.ts';
import { webAudioBackendV2 } from '../../studio/electron/renderer/native-audio-web-device-v2.ts';
import { runEngineGate } from './evidence.ts';

const flush = async () => { for (let i = 0; i < 40; i++) await Promise.resolve(); };
const info = { deviceId: 'concrete', groupId: 'group', kind: 'audiooutput', label: 'speaker' } as MediaDeviceInfo;
function web() {
  const callbacks = new Map<string, EventListener>();
  const target = new EventTarget();
  const add = target.addEventListener.bind(target);
  target.addEventListener = (name, callback, options) => {
    callbacks.set(name, callback as EventListener); add(name, callback, options);
  };
  let enumeration: () => Promise<MediaDeviceInfo[]> = async () => [info];
  const devices = Object.assign(new EventTarget(), { enumerateDevices: () => enumeration() });
  const deviceAdd = devices.addEventListener.bind(devices);
  devices.addEventListener = (name, callback, options) => {
    callbacks.set(name, callback as EventListener); deviceAdd(name, callback, options);
  };
  let failClose = false, losses = 0;
  const context = Object.assign(target, {
    state: 'suspended', sinkId: '',
    async setSinkId(id: string) { this.sinkId = id; },
    async resume() { this.state = 'running'; },
    async close() { if (failClose) throw Error('controlled-close-failure'); this.state = 'closed'; },
  });
  const device = webAudioBackendV2(devices, () => context as unknown as AudioContext & {
    setSinkId(id: string): Promise<void>; sinkId: string;
  }).create('concrete', () => { losses++; });
  return { device, callbacks, context, losses: () => losses,
    enumerate: (fn: typeof enumeration) => { enumeration = fn; },
    fail: (value: boolean) => { failClose = value; } };
}
const deps = await build({ entryPoints: [process.argv[1]!], bundle: true, platform: 'node',
  format: 'esm', packages: 'external', write: false, metafile: true, logLevel: 'silent' });
await runEngineGate('R16', 'r16-game-ui-audio/1', 'retired-device-callbacks',
  'CURRENT_PRODUCT_CALLBACKS_WITH_CONTROLLED_EVENT_AND_ASYNC_DELIVERY_NOT_PHYSICAL_DEVICE', [
    { id: 'old-controller-generation-and-closed-owner-callbacks-publish-zero', async run() {
      let publications = 0;
      const losses: Array<() => void> = [];
      const output = new NativeStudioAudioOutputV2(async () => { throw Error('no content'); },
        async () => { throw Error('no content'); }, () => {});
      const controller = new NativeAudioDeviceController('host:tail', output, {
        async inventory() { return [{ key: 'concrete', label: 'speaker', available: true, isDefault: true }]; },
        create(_endpoint, loss) { losses.push(loss); return {
          async activate() {}, async close() {}, start() { throw Error('no content'); },
        }; },
      }, undefined, () => { publications++; });
      let sequence = 0;
      const request = (operation: { op: 'inventory' | 'close' } | { op: 'select' | 'recover'; device: string }) => controller.request({
        protocol: 'native-audio-device/1', hostSession: 'host:tail', requestId: `request:tail-${sequence++}`,
        inventoryRevision: controller.snapshot().inventoryRevision, operation,
      });
      const inventory = await request({ op: 'inventory' });
      const id = inventory.devices[0]!.id;
      assert.equal((await request({ op: 'select', device: id })).status, 'ready');
      assert.equal((await request({ op: 'recover', device: id })).status, 'ready');
      const before = publications, ready = controller.snapshot();
      for (let i = 0; i < 32; i++) losses[0]!();
      assert.equal(publications - before, 0);
      assert.deepEqual(controller.snapshot(), ready);
      losses[1]!(); // A current-generation callback must still publish real loss.
      assert.equal(publications - before, 1);
      assert.equal(controller.snapshot().status, 'unavailable');
      assert.equal((await request({ op: 'recover', device: id })).status, 'ready');
      assert.equal((await request({ op: 'close' })).status, 'closed');
      const closed = controller.snapshot(), afterClose = publications;
      for (const loss of losses) for (let i = 0; i < 32; i++) loss();
      assert.equal(publications - afterClose, 0);
      assert.deepEqual(controller.snapshot(), closed);
      assert.deepEqual(controller.work, { activeOperations: 0, queuedOperations: 0 });
      return { oldCallbacks: 32, closedCallbacks: losses.length * 32,
        retiredDeviceCallbacksPublishing: 0, currentGenerationLossPublished: 1, actualDevice: false };
    } },
    ...(['resolve', 'reject'] as const).map((completion) => ({
      id: `queued-web-enumeration-${completion}-after-close-publishes-zero`, async run() {
        const h = web(); await h.device.activate();
        let settle!: () => void;
        h.enumerate(() => new Promise((resolve, reject) => {
          settle = () => completion === 'resolve' ? resolve([]) : reject(Error('late enumeration'));
        }));
        h.callbacks.get('devicechange')!(new Event('devicechange')); await flush();
        assert.equal(typeof settle, 'function');
        await h.device.close(); settle(); await flush();
        h.context.sinkId = 'changed-after-retirement';
        for (let i = 0; i < 32; i++) {
          h.callbacks.get('statechange')!(new Event('statechange'));
          h.callbacks.get('sinkchange')!(new Event('sinkchange'));
        }
        assert.equal(h.losses(), 0);
        return { queuedEnumeration: completion, directRetiredCallbacks: 64,
          retiredDeviceCallbacksPublishing: h.losses(), actualDevice: false };
      },
    })),
    { id: 'failed-web-close-suppresses-callbacks-and-keeps-retry-owner', async run() {
      const h = web(); await h.device.activate(); h.fail(true);
      await assert.rejects(h.device.close(), /controlled-close-failure/);
      h.context.state = 'suspended'; h.context.sinkId = 'lost';
      for (let i = 0; i < 32; i++) {
        h.callbacks.get('statechange')!(new Event('statechange'));
        h.callbacks.get('sinkchange')!(new Event('sinkchange'));
      }
      assert.equal(h.losses(), 0); h.fail(false); await h.device.close();
      assert.equal(h.context.state, 'closed');
      return { failedCloseRetried: true, retainedCallbacks: 64,
        retiredDeviceCallbacksPublishing: h.losses(), actualDevice: false };
    } },
  ], [process.argv[1]!, 'docs/testing/R16-RESOURCE-AUDIO-TAIL-WORK.json', ...Object.keys(deps.metafile!.inputs)]);
