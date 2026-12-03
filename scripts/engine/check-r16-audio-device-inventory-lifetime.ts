import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { NativeAudioDeviceController } from '../../studio/electron/renderer/native-audio-device-controller.ts';
import { NativeStudioAudioOutputV2 } from '../../studio/electron/renderer/native-audio-output-v2.ts';
import { webAudioBackendV2 } from '../../studio/electron/renderer/native-audio-web-device-v2.ts';
import { runEngineGate } from './evidence.ts';

const flush = async () => {
  for (let i = 0; i < 60; i++) await Promise.resolve();
};
function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((yes) => {
    resolve = yes;
  });
  return { promise, resolve };
}
function harness() {
  const events = new EventTarget();
  const present = [
    {
      kind: 'audiooutput',
      deviceId: 'endpoint:a',
      groupId: 'group:a',
      label: 'A',
    },
  ] as MediaDeviceInfo[];
  const resume = deferred();
  const timers = new Set<() => void>();
  let inventory = async () => present;
  let resumeEntered = false,
    contextCloses = 0,
    inventoryCalls = 0,
    lost = 0;
  let listeners = 0;
  const devices = {
    enumerateDevices: () => {
      inventoryCalls++;
      return inventory();
    },
    addEventListener: (type: string, fn: EventListener) => {
      listeners++;
      events.addEventListener(type, fn);
    },
    removeEventListener: (type: string, fn: EventListener) => {
      listeners--;
      events.removeEventListener(type, fn);
    },
  };
  const context = Object.assign(new EventTarget(), {
    state: 'suspended',
    sinkId: '',
    async setSinkId(id: string) {
      context.sinkId = id;
    },
    async resume() {
      resumeEntered = true;
      await resume.promise;
      context.state = 'running';
    },
    async close() {
      contextCloses++;
      context.state = 'closed';
    },
  });
  const backend = webAudioBackendV2(
    devices as unknown as Parameters<typeof webAudioBackendV2>[0],
    () =>
      context as unknown as ReturnType<
        NonNullable<Parameters<typeof webAudioBackendV2>[1]>
      >,
  );
  const output = new NativeStudioAudioOutputV2(
    async () => {
      throw Error('unexpected load');
    },
    async () => {
      throw Error('unexpected decode');
    },
    () => {},
  );
  const controller = new NativeAudioDeviceController(
    'inventory:lifetime',
    output,
    {
      inventory: () => backend.inventory(),
      create: (id, loss) =>
        backend.create(id, () => {
          lost++;
          loss();
        }),
    },
    {
      set: (fn, ms) => {
        assert.equal(ms, 5000);
        timers.add(fn);
        return fn;
      },
      clear: (timer) => {
        timers.delete(timer as () => void);
      },
    },
  );
  const request = (
    operation: { op: 'inventory' | 'close' } | { op: 'select'; device: string },
  ) =>
    controller.request({
      protocol: 'native-audio-device/1',
      requestId: 'request:lifetime',
      hostSession: 'inventory:lifetime',
      inventoryRevision: controller.snapshot().inventoryRevision,
      operation,
    });
  return {
    resume,
    timers,
    output,
    controller,
    request,
    present,
    set inventory(fn: () => Promise<MediaDeviceInfo[]>) {
      inventory = fn;
    },
    change: () => events.dispatchEvent(new Event('devicechange')),
    stats: () => ({
      resumeEntered,
      contextCloses,
      inventoryCalls,
      listeners,
      lost,
    }),
    async select() {
      const receipt = await request({ op: 'inventory' });
      assert.equal(receipt.error, null);
      const selecting = request({
        op: 'select',
        device: receipt.devices[0]!.id,
      });
      await flush();
      assert.equal(resumeEntered, true);
      return { selecting };
    },
  };
}

const cases = (['missing', 'rejected', 'synchronous-rejection'] as const).map(
  (kind) => ({
    id: `activation-rejects-${kind}-inventory-before-resume`,
    async run() {
      const h = harness();
      const { selecting } = await h.select();
      try {
        h.inventory =
          kind === 'synchronous-rejection'
            ? () => {
                throw Error('synchronous inventory failure');
              }
            : async () => {
                if (kind === 'rejected') throw Error('inventory unavailable');
                return [];
              };
        h.change();
        await flush();
        h.resume.resolve();
        const receipt = await selecting;
        assert.equal(
          receipt.error?.code,
          'NATIVE_AUDIO_DEVICE_OPERATION_FAILED',
        );
        assert.equal(receipt.status, 'failed');
        assert.equal(receipt.generation, 0);
        assert.equal(h.output.work.available, false);
        return { receipt, stats: h.stats() };
      } finally {
        h.resume.resolve();
        await selecting;
        await h.request({ op: 'close' });
      }
    },
  }),
);
cases.push({
  id: 'activation-awaits-inflight-inventory-and-coalesced-change',
  async run() {
    const h = harness(),
      held = deferred();
    const { selecting } = await h.select();
    let complete = false;
    void selecting.then(() => {
      complete = true;
    });
    let calls = 0;
    h.inventory = async () => {
      if (++calls === 1) {
        await held.promise;
        return h.present;
      }
      return [];
    };
    try {
      h.change();
      h.change();
      h.resume.resolve();
      await flush();
      assert.equal(
        complete,
        false,
        'activation cannot acknowledge a pending device check',
      );
      assert.equal(calls, 1, 'coalesced changes cannot run overlapping checks');
      held.resolve();
      const receipt = await selecting;
      assert.equal(
        calls,
        2,
        'queued device change must be checked before activation',
      );
      assert.equal(receipt.status, 'failed');
      assert.equal(receipt.generation, 0);
      return { receipt, stats: h.stats() };
    } finally {
      held.resolve();
      h.resume.resolve();
      await selecting;
      await h.request({ op: 'close' });
    }
  },
});
cases.push({
  id: 'healthy-inflight-check-allows-activation-and-runtime-loss',
  async run() {
    const h = harness(),
      held = deferred();
    const { selecting } = await h.select();
    h.inventory = async () => {
      await held.promise;
      return h.present;
    };
    try {
      h.change();
      h.resume.resolve();
      await flush();
      held.resolve();
      const receipt = await selecting;
      assert.equal(receipt.error, null);
      assert.equal(receipt.status, 'ready');
      assert.equal(receipt.generation, 1);
      h.inventory = async () => [];
      h.change();
      await flush();
      assert.equal(h.controller.snapshot().status, 'unavailable');
      assert.equal(h.output.work.available, false);
      assert.equal(h.stats().lost, 1);
      return { receipt, stats: h.stats() };
    } finally {
      held.resolve();
      h.resume.resolve();
      await selecting;
      await h.request({ op: 'close' });
    }
  },
});
cases.push({
  id: 'close-deadline-retains-inflight-inventory-until-retry',
  async run() {
    const h = harness(),
      held = deferred();
    const { selecting } = await h.select();
    h.resume.resolve();
    assert.equal((await selecting).status, 'ready');
    h.inventory = async () => {
      await held.promise;
      return [];
    };
    h.change();
    h.change();
    let complete = false;
    const closing = h.request({ op: 'close' }).then((reply) => {
      complete = true;
      return reply;
    });
    try {
      await flush();
      assert.equal(
        h.stats().contextCloses,
        1,
        'context shutdown must start before inventory settles',
      );
      assert.equal(
        complete,
        false,
        'native check remains owned through terminal close',
      );
      for (const timer of h.timers) timer();
      assert.equal((await closing).error?.code, 'NATIVE_AUDIO_DEVICE_TIMEOUT');
      assert.equal(h.controller.work.activeOperations, 1);
      const calls = h.stats().inventoryCalls;
      held.resolve();
      await flush();
      assert.equal(h.controller.work.activeOperations, 0);
      const receipt = await h.request({ op: 'close' });
      assert.equal(receipt.error, null);
      assert.equal(receipt.status, 'closed');
      assert.equal(
        h.stats().inventoryCalls,
        calls,
        'retirement cancels coalesced rechecks',
      );
      assert.equal(h.stats().listeners, 0);
      assert.equal(h.stats().lost, 0);
      return { receipt, stats: h.stats() };
    } finally {
      held.resolve();
      await closing;
      await h.request({ op: 'close' });
    }
  },
});

const source = process.argv[1]!;
const dependencies = await build({
  entryPoints: [source],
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
  'audio-device-inventory-lifetime',
  process.argv.includes('--baseline')
    ? 'BASELINE'
    : 'CONTROLLED_DEVICE_INVENTORY_LIFETIME_NOT_PHYSICAL_SWITCH',
  cases,
  Object.keys(dependencies.metafile!.inputs),
);
