import { decodeWebAudioV2 } from '../../studio/electron/renderer/native-audio-web-device-v2.ts';
import fixture from '../../fixtures/engine/runtime/audio2-player-reference.json';

const NativeContext = window.OfflineAudioContext;
let contexts = 0, releasedBytes = 0;
declare const RETIRE_OWNED_PCM: boolean;
window.OfflineAudioContext = class extends NativeContext {
  constructor(channels: number, length: number, rate: number) {
    super(channels, length, rate); contexts++;
  }
} as typeof OfflineAudioContext;
const waves = Object.values(fixture.waves).map(value => Uint8Array.from(atob(value), c => c.charCodeAt(0)));
async function decode(index: number, rate = 48000) {
  const bytes = waves[index]!.slice().buffer;
  const pcm = await decodeWebAudioV2(bytes, rate);
  if (bytes.byteLength !== 0) throw Error('INPUT_NOT_DETACHED');
  const hashes = [];
  for (let channel = 0; channel < pcm.numberOfChannels; channel++) {
    const samples = pcm.getChannelData(channel);
    const digest = await crypto.subtle.digest('SHA-256', samples);
    hashes.push([...new Uint8Array(digest)].map(n => n.toString(16).padStart(2, '0')).join(''));
  }
  if (RETIRE_OWNED_PCM) for (let channel = 0; channel < pcm.numberOfChannels; channel++) {
    const bytes = pcm.getChannelData(channel).buffer;
    releasedBytes += bytes.byteLength;
    if (!(bytes instanceof ArrayBuffer)) throw Error('PCM_BUFFER_OWNERSHIP');
    bytes.transfer(0);
    if (pcm.getChannelData(channel).length !== 0) throw Error('PCM_BUFFER_NOT_RETIRED');
  }
  return { rate: pcm.sampleRate, frames: pcm.length, channels: pcm.numberOfChannels, hashes };
}
Object.assign(window, {
  async decoderCycle() {
    const pcm = [];
    for (let i = 0; i < waves.length; i++) pcm.push(await decode(i));
    return { pcm, contexts, releasedBytes };
  },
  async decoderSemantics() {
    let error;
    try { await decodeWebAudioV2(new ArrayBuffer(17), 48000); }
    catch (e) { error = (e as Error).name; }
    if (!error) throw Error('CORRUPT_AUDIO_ACCEPTED');
    const recovery = await decode(0);
    const concurrent = await Promise.all([decode(1), decode(2), decode(3)]);
    const changed = await decode(0, 44100);
    const restored = await decode(0);
    return { error, recovery, concurrent, changed, restored, contexts, releasedBytes };
  },
});
