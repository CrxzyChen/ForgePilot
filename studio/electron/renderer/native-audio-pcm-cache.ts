import type { AudioPcm } from './native-audio-output.ts';

const MAX_BYTES = 8 * 1024 * 1024;
const MAX_ENTRIES = 32;
const DECODER_REVISION = 'web-audio-pcm/1';
const backing = new WeakMap<AudioPcm, AudioPcm>();

/** Private host adapter access only. Public consumers receive copies of channels. */
export const nativeAudioPcmBacking = (pcm: AudioPcm) => backing.get(pcm) ?? pcm;

/** Renderer-owned, project-scoped warm PCM. Scene/device owners remain separate. */
export class NativeAudioPcmCache {
  readonly #decode: (bytes: ArrayBuffer, rate: number) => Promise<AudioPcm>;
  readonly #entries = new Map<string, { pcm: AudioPcm; bytes: number }>();
  #project: string | undefined;
  #epoch = 0;
  #bytes = 0;
  #requests = 0;
  #hits = 0;
  #decodes = 0;
  #hashes = 0;
  constructor(decode: (bytes: ArrayBuffer, rate: number) => Promise<AudioPcm>) {
    this.#decode = decode;
  }
  get work() {
    return { requests: this.#requests, hits: this.#hits, nativeDecodes: this.#decodes,
      hashVerifications: this.#hashes, residentBytes: this.#bytes, entries: this.#entries.size,
      capacityBytes: MAX_BYTES, capacityEntries: MAX_ENTRIES };
  }
  selectProject(root: string) {
    if (this.#project === root) return;
    this.clear();
    this.#project = root;
  }
  clear() {
    this.#epoch++;
    this.#entries.clear();
    this.#bytes = 0;
  }
  forProject(root: string) {
    const epoch = this.#epoch;
    return async (input: ArrayBuffer, rate: number, current: () => boolean = () => true): Promise<AudioPcm> => {
      const valid = () => epoch === this.#epoch && root === this.#project && current();
      const requireCurrent = () => { if (!valid()) throw Error('NATIVE_AUDIO_PCM_STALE'); };
      requireCurrent();
      this.#requests++;
      // Take exclusive bytes before hashing; neither caller mutation nor a cache
      // hit may avoid input consumption and content-identity verification.
      const bytes = input.transfer();
      const digest = await crypto.subtle.digest('SHA-256', bytes);
      this.#hashes++;
      requireCurrent();
      const hash = [...new Uint8Array(digest)].map(n => n.toString(16).padStart(2, '0')).join('');
      const key = `${DECODER_REVISION}:${rate}:${hash}`;
      const hit = this.#entries.get(key);
      if (hit) {
        this.#hits++;
        this.#entries.delete(key);
        this.#entries.set(key, hit);
        return hit.pcm;
      }
      this.#decodes++;
      const decoded = await this.#decode(bytes, rate);
      requireCurrent();
      const size = decoded.length * decoded.numberOfChannels * Float32Array.BYTES_PER_ELEMENT;
      if (decoded.sampleRate !== rate || !Number.isSafeInteger(decoded.length) || decoded.length <= 0 ||
          !Number.isSafeInteger(decoded.numberOfChannels) || decoded.numberOfChannels < 1 || decoded.numberOfChannels > 32 ||
          !Number.isSafeInteger(size)) throw Error('NATIVE_AUDIO_DECODE_MISMATCH');
      // Check finite samples before any warm admission. Larger ordinary resources
      // retain the existing output budget; they simply do not enter this cache.
      for (let channel = 0; channel < decoded.numberOfChannels; channel++) {
        const samples = decoded.getChannelData(channel);
        if (!(samples instanceof Float32Array) || samples.length !== decoded.length)
          throw Error('NATIVE_AUDIO_DECODE_MISMATCH');
        for (let offset = 0; offset < samples.length; offset += 65536) {
          for (let i = offset; i < Math.min(offset + 65536, samples.length); i++)
            if (!Number.isFinite(samples[i])) throw Error('NATIVE_AUDIO_NONFINITE_PCM');
          if (offset + 65536 < samples.length) await new Promise(resolve => setTimeout(resolve, 0));
          requireCurrent();
        }
      }
      const pcm: AudioPcm = Object.freeze({ sampleRate: decoded.sampleRate, length: decoded.length,
        numberOfChannels: decoded.numberOfChannels,
        getChannelData: (channel: number) => decoded.getChannelData(channel).slice() });
      backing.set(pcm, decoded);
      if (size <= MAX_BYTES) {
        // Concurrent misses may have installed the same key while decoding. Drop
        // that warm reference before replacement so accounting remains exact.
        const previous = this.#entries.get(key);
        if (previous) { this.#bytes -= previous.bytes; this.#entries.delete(key); }
        while (this.#entries.size && (this.#entries.size >= MAX_ENTRIES || this.#bytes + size > MAX_BYTES)) {
          const oldest = this.#entries.keys().next().value!;
          this.#bytes -= this.#entries.get(oldest)!.bytes;
          this.#entries.delete(oldest);
        }
        this.#entries.set(key, { pcm, bytes: size });
        this.#bytes += size;
      }
      return pcm;
    };
  }
}
