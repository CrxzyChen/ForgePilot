import { NativeStudioAudioOutputV2 } from '../../studio/electron/renderer/native-audio-output-v2.ts';
import { freezeAudioV2 } from '../../studio/resource-validation/native-audio-delivery-v2.ts';
import type { NativeAudioPayloadV2 } from '../../studio/contracts/native-audio-v2.ts';
import fixtureData from '../../fixtures/engine/runtime/audio2-player-reference.json';

const fixture = fixtureData as { waves: Record<string, string>; steps: Array<{ expected: NativeAudioPayloadV2 }> };
const payload = freezeAudioV2(structuredClone(fixture.steps[0]!.expected));
const waves = new Map<string, Uint8Array<ArrayBuffer>>();
const buffers = new Map<string, AudioBuffer>();
const check = (value: unknown, message: string) => { if (!value) throw Error(message); };
const delay = () => new Promise<void>(resolve => setTimeout(resolve, 0));
async function until(checkReady: () => boolean) {
  for (let i = 0; i < 1000; i++) { if (checkReady()) return; await delay(); }
  throw Error('PCM_PROBE_TIMEOUT');
}
Object.assign(window, {
  async preparePcmScan() {
    for (const resource of payload.resources) {
      const clip = payload.source!.clips.find(c => c.sha256 === resource.sourceHash)!;
      const bytes = Uint8Array.from(atob(fixture.waves[resource.projectPath]!), c => c.charCodeAt(0));
      const hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map(n => n.toString(16).padStart(2, '0')).join('');
      check(hash === clip.sha256, 'FIXTURE_HASH');
      const context = new OfflineAudioContext(clip.channels, clip.frames, clip.sample_rate);
      const pcm = await context.decodeAudioData(bytes.slice().buffer);
      check(pcm.length === clip.frames && pcm.numberOfChannels === clip.channels, 'NATIVE_DECODE_SHAPE');
      waves.set(resource.projectPath, bytes); buffers.set(resource.sourceHash, pcm);
    }
    return { clips: buffers.size, frames: payload.source!.clips.map(c => c.frames) };
  },
  async runPcmScan() {
    let totalStarts = 0, totalStops = 0, totalSamples = 0, loads = 0, decodes = 0;
    const sessions = [];
    for (let session = 0; session < 6; session++) {
      const live = new Set<string>(), errors: unknown[] = [];
      const output = new NativeStudioAudioOutputV2(async resource => {
        const clip = payload.source!.clips.find(c => c.sha256 === resource.sourceHash)!;
        return { bytes: waves.get(resource.projectPath)!, metadata: {
          sampleRate: clip.sample_rate, channels: clip.channels, frames: clip.frames, decodedBytes: clip.decodedBytes,
        } };
      }, async bytes => {
        const hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map(n => n.toString(16).padStart(2, '0')).join('');
        const pcm = buffers.get(hash)!;
        totalSamples += pcm.length * pcm.numberOfChannels;
        return pcm;
      }, error => errors.push(error));
      await output.replaceDevice(async () => ({
        start(id, pcm) {
          check(pcm instanceof AudioBuffer, 'ACTUAL_NATIVE_PCM');
          check(!live.has(id), 'DUPLICATE_START'); live.add(id); totalStarts++;
          return { stop() { check(live.delete(id), 'DUPLICATE_STOP'); totalStops++; }, gain() {} };
        },
        async close() { check(live.size === 0, 'LIVE_AFTER_CLOSE'); },
      }));
      try {
        output.update({ session: 'session:' + session, revision: 'revision:pcm', tick: 1, payload }, 'running');
        await until(() => live.size === 32 || errors.length > 0);
        check(errors.length === 0, JSON.stringify(errors)); check(live.size === 32, 'MISSING_VOICES');
        check(output.work.loads === 4 && output.work.decodes === 4, 'RESOURCE_WORK');
        loads += output.work.loads; decodes += output.work.decodes;
      } finally { await output.dispose(); }
      check(output.work.residentBytes === 0 && output.work.reservedBytes === 0 && live.size === 0, 'RETIREMENT');
      sessions.push(output.work);
    }
    return { totalStarts, totalStops, totalSamples, loads, decodes, sessions };
  },
});
