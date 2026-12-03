import { NativeAudioPcmCache, nativeAudioPcmBacking } from '../../studio/electron/renderer/native-audio-pcm-cache.ts';
import { NativeStudioAudioOutputV2 } from '../../studio/electron/renderer/native-audio-output-v2.ts';
import { NativeAudioDeviceController } from '../../studio/electron/renderer/native-audio-device-controller.ts';
import { decodeWebAudioV2, webAudioBackendV2 } from '../../studio/electron/renderer/native-audio-web-device-v2.ts';
import type { NativeAudioPayloadV2 } from '../../studio/contracts/native-audio-v2.ts';
import fixture from '../../fixtures/engine/runtime/audio2-player-reference.json';

const NativeContext = window.OfflineAudioContext;
let contexts = 0, copiedBytes = 0, loads = 0, starts = 0, stops = 0, cycle = 0;
window.OfflineAudioContext = class extends NativeContext {
  constructor(channels: number, length: number, rate: number) { super(channels, length, rate); contexts++; }
} as typeof OfflineAudioContext;
// Observe only JS Float32 copies of fixture-sized channels. Native data and
// return values are untouched; no buffer references retained by instrumentation.
// eslint-disable-next-line typescript/unbound-method -- Reflect.apply below preserves the original receiver.
const slice = Float32Array.prototype.slice;
Float32Array.prototype.slice = function (...args) {
  const result = Reflect.apply(slice, this, args);
  if (this.length === 48000) copiedBytes += result.byteLength;
  return result;
};
const cache = new NativeAudioPcmCache(decodeWebAudioV2); cache.selectProject('project:copy-control');
const decode = cache.forProject('project:copy-control');
const backend = webAudioBackendV2();
const inventory = backend.inventory();
const waves = fixture.waves as Record<string, string>;
const payload = structuredClone(fixture.initial) as NativeAudioPayloadV2;
for (const row of payload.voices) row.state!.playing = true;
const clips = payload.source!.clips;
const pcmHashes: Array<{ rate: number; frames: number; channels: number; hashes: string[] }> = [];
async function wait(test: () => boolean) {
  for (let i = 0; i < 1000; i++) { if (test()) return; await new Promise(yes => setTimeout(yes, 5)); }
  throw Error('PCM_COPY_CONTROL_TIMEOUT');
}
Object.assign(window, {
  async decoderCycle() {
    const diagnostics: string[] = [];
    const output = new NativeStudioAudioOutputV2(async resource => {
      loads++;
      const c = clips.find(c => c.id === resource.id)!;
      return { bytes: Uint8Array.from(atob(waves[resource.projectPath]!), c => c.charCodeAt(0)),
        metadata: { sampleRate: c.sample_rate, channels: c.channels, frames: c.frames, decodedBytes: c.decodedBytes } };
    }, async (bytes, rate, current) => {
      const pcm = await decode(bytes, rate, current);
      if (cycle === 0 || cycle === 29) {
        const raw = nativeAudioPcmBacking(pcm), hashes: string[] = [];
        for (let channel = 0; channel < pcm.numberOfChannels; channel++) {
          const data = raw.getChannelData(channel);
          const hash = await crypto.subtle.digest('SHA-256', data as Float32Array<ArrayBuffer>);
          hashes.push([...new Uint8Array(hash)].map(n => n.toString(16).padStart(2, '0')).join(''));
        }
        const shape = { rate: pcm.sampleRate, frames: pcm.length, channels: pcm.numberOfChannels, hashes };
        if (cycle === 0) pcmHashes.push(shape);
        else if (!pcmHashes.some(p => JSON.stringify(p) === JSON.stringify(shape))) throw Error('PCM_CHANGED');
      }
      return pcm;
    }, d => diagnostics.push(d.code));
    const controller = new NativeAudioDeviceController('host:copy-control', output, {
      inventory: () => inventory,
      create(endpoint, lost) {
        const device = backend.create(endpoint, lost);
        return { activate: () => device.activate(), close: () => device.close(), start(...args) {
          const cursor = device.start(...args); starts++;
          return { gain: value => cursor.gain(value), stop() { cursor.stop(); stops++; } };
        } };
      },
    });
    const request = (operation: { op: 'inventory' } | { op: 'close' } | { op: 'select'; device: string }) => controller.request({
      protocol: 'native-audio-device/1', requestId: 'request:copy', hostSession: 'host:copy-control', inventoryRevision: controller.snapshot().inventoryRevision, operation,
    });
    let closeFailed = false;
    try {
      const devices = await request({ op: 'inventory' });
      const selected = devices.devices.find(d => d.available && d.isDefault);
      if (!selected) throw Error('NO_CONCRETE_OUTPUT');
      output.update({ session: 'session:copy-' + cycle, revision: 'revision:copy', tick: 0, payload }, 'running');
      const ready = await request({ op: 'select', device: selected.id });
      if (ready.error) throw Error(JSON.stringify(ready.error));
      await wait(() => output.work.activeVoices === 32 || diagnostics.length > 0);
      if (diagnostics.length) throw Error(JSON.stringify(diagnostics));
      await new Promise(yes => setTimeout(yes, 20));
    } finally {
      const closed = await request({ op: 'close' });
      closeFailed = !!closed.error || closed.status !== 'closed';
    }
    if (closeFailed) throw Error('CLOSE_FAILED');
    if (output.work.activeVoices || output.work.residentBytes || starts !== stops) throw Error('RETIRED_OWNER_REMAINS');
    cycle++;
    return { pcm: pcmHashes, contexts, copiedBytes, loads, starts, stops, cacheEntries: cache.work.entries, cacheBytes: cache.work.residentBytes, cacheRequests: cache.work.requests };
  },
  async decoderSemantics() { return { contexts, copiedBytes, loads, starts, stops, cycles: cycle, cache: cache.work }; },
});
