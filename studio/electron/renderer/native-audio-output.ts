import type { NativeAudioDeliverySnapshot } from '../../contracts/native-audio-delivery.ts';
import { isAudioSnapshotV2 } from '../../contracts/native-audio-delivery.ts';
import type { NativeAudioSnapshot } from '../../contracts/session-data.ts';
import type { RuntimeAssetReference } from '../../contracts/runtime-session-protocol.ts';
import type { NativeAudioResource } from '../native-audio-resource.ts';

type Voice = {
  schemaVersion: string;
  voiceId: string;
  clipId: string;
  busId: string;
  anchorTick: number;
  positionUnits: number;
  playSequence: number;
  playing: boolean;
  loop: boolean;
  volume: number;
};
type Clip = { id: string; sample_rate: number; frames: number };
type Row = {
  id: string;
  active: boolean;
  voice: Voice | null;
  clip?: Clip;
  resource?: RuntimeAssetReference;
  metadataRejected?: boolean;
};
export type AudioPcm = {
  sampleRate: number;
  length: number;
  numberOfChannels: number;
  getChannelData(channel: number): Float32Array;
};
export type AudioCursor = { stop(): void; gain(value: number): void };
export type NativeAudioDevice = {
  readonly running: boolean;
  resume(): Promise<void>;
  decode(bytes: ArrayBuffer, rate: number): Promise<AudioPcm>;
  start(
    buffer: AudioPcm,
    seconds: number,
    looping: boolean,
    gain: number,
  ): AudioCursor;
  close(): void | Promise<void>;
};
type Entry = {
  resource: RuntimeAssetReference;
  status: 'queued' | 'loading' | 'ready' | 'error';
  buffer?: AudioPcm;
  bytes: number;
};
const key = (resource: RuntimeAssetReference) =>
  `${resource.projectPath}@${resource.derivedHash ?? resource.sourceHash}`;
const BUDGET = 256 * 1024 * 1024;
export function audioPosition(voice: Voice, clip: Clip, tick: number) {
  const length = BigInt(clip.frames) * BigInt(60);
  const elapsed = voice.playing
    ? BigInt(Math.max(0, tick - voice.anchorTick)) * BigInt(clip.sample_rate)
    : BigInt(0);
  const value = BigInt(voice.positionUnits) + elapsed;
  return {
    units: Number(
      voice.loop ? value % length : value < length ? value : length,
    ),
    playing: voice.playing && (voice.loop || value < length),
  };
}
function sameTimeline(a: Voice, b: Voice, clip: Clip) {
  return (
    a.clipId === b.clipId &&
    a.playSequence === b.playSequence &&
    a.playing === b.playing &&
    a.loop === b.loop &&
    audioPosition(a, clip, b.anchorTick).units === b.positionUnits
  );
}

/** Presentation only. One bounded load/decode lane, shared content-version PCM, at most 128 cursors. */
export class NativeStudioAudioOutput {
  readonly #cache = new Map<string, Entry>();
  readonly #live = new Map<
    string,
    { voice: Voice; cursor: AudioCursor; resourceKey: string }
  >();
  #rows: Row[] = [];
  #latest: NativeAudioSnapshot | undefined;
  #running = false;
  #disposed = false;
  #pumping = false;
  #deviceFailed = false;
  #resident = 0;
  #reserved = 0;
  #buses = new Map<string, { volume: number; muted: boolean }>();
  #loads = 0;
  #decodes = 0;
  #starts = 0;
  #catalogBuilds = 0;
  #clips = new Map<string, Clip>();
  #resources = new Map<string, RuntimeAssetReference>();
  #busSource:
    | readonly { id: string; volume: number; muted: boolean }[]
    | undefined;
  private readonly load: (
    resource: RuntimeAssetReference,
  ) => Promise<NativeAudioResource>;
  private readonly device: NativeAudioDevice;
  private readonly error: (message: string) => void;
  constructor(
    load: (resource: RuntimeAssetReference) => Promise<NativeAudioResource>,
    device: NativeAudioDevice,
    error: (message: string) => void,
  ) {
    this.load = load;
    this.device = device;
    this.error = error;
  }
  get work() {
    return {
      loads: this.#loads,
      decodes: this.#decodes,
      starts: this.#starts,
      catalogBuilds: this.#catalogBuilds,
      residentBytes: this.#resident,
      reservedBytes: this.#reserved,
      activeVoices: this.#live.size,
    };
  }
  update(
    candidate: NativeAudioDeliverySnapshot | undefined,
    status: string,
    buses?: readonly { id: string; volume: number; muted: boolean }[],
  ) {
    if (this.#disposed) return;
    if (candidate && isAudioSnapshotV2(candidate) && status !== 'stopped') {
      void Promise.resolve(this.dispose()).catch((error) => this.error(String(error)));
      throw Error('NATIVE_AUDIO2_OUTPUT_UNAVAILABLE');
    }
    const snapshot = status === 'stopped' ? undefined : candidate as NativeAudioSnapshot | undefined;
    // Stage admission before changing the live session, buses, caches or cursors.
    const previous = this.#latest;
    const catalogChanged =
      previous?.payload.source !== snapshot?.payload.source ||
      previous?.payload.resources !== snapshot?.payload.resources;
    const resources = catalogChanged
      ? new Map<string, RuntimeAssetReference>(
          (snapshot?.payload.resources ?? []).map((resource) => [
            resource.id,
            resource,
          ]),
        )
      : this.#resources;
    const clips = catalogChanged
      ? new Map(
          (snapshot?.payload.source?.clips ?? []).map((clip) => [
            clip.id,
            clip,
          ]),
        )
      : this.#clips;
    let rows = this.#rows;
    if (previous?.payload !== snapshot?.payload) {
      if ((snapshot?.payload.voices.length ?? 0) > 128)
        throw Error('NATIVE_AUDIO_VOICE_LIMIT');
      rows = (snapshot?.payload.voices ?? []).map((row) => {
        const voice = row.state as Voice | null;
        const clip = voice ? clips.get(voice.clipId) : undefined;
        if (
          voice &&
          (!clip ||
            voice.schemaVersion !== 'native-audio-voice/1' ||
            voice.voiceId !== row.id ||
            !Number.isSafeInteger(voice.anchorTick) ||
            voice.anchorTick < 0 ||
            voice.anchorTick > snapshot!.tick ||
            !Number.isSafeInteger(voice.positionUnits) ||
            voice.positionUnits < 0 ||
            voice.positionUnits > clip.frames * 60 ||
            typeof voice.playing !== 'boolean' ||
            typeof voice.loop !== 'boolean' ||
            !Number.isFinite(voice.volume) ||
            voice.volume < 0 ||
            voice.volume > 1)
        )
          throw Error('NATIVE_AUDIO_VOICE_INVALID');
        return {
          id: row.id,
          active: row.active,
          voice,
          clip,
          resource: voice ? resources.get(voice.clipId) : undefined,
        };
      });
    }
    if (this.#busSource !== buses) {
      this.#busSource = buses;
      this.#buses = new Map((buses ?? []).map((bus) => [bus.id, bus]));
    }
    if (
      previous?.session !== snapshot?.session ||
      previous?.revision !== snapshot?.revision
    ) {
      this.#stopAll();
      this.#deviceFailed = false;
    }
    this.#latest = snapshot;
    this.#running = status === 'running';
    if (catalogChanged) {
      this.#catalogBuilds++;
      this.#resources = resources;
      this.#clips = clips;
      const allowed = new Set([...resources.values()].map(key));
      for (const [id, entry] of this.#cache)
        if (!allowed.has(id)) {
          this.#resident -= entry.bytes;
          this.#cache.delete(id);
        }
    }
    this.#rows = rows;
    this.#reconcile();
  }
  #stop(id: string) {
    this.#live.get(id)?.cursor.stop();
    this.#live.delete(id);
  }
  #stopAll() {
    for (const id of this.#live.keys()) this.#stop(id);
  }
  #wanted(row: Row) {
    return (
      !this.#disposed &&
      this.#running &&
      !this.#deviceFailed &&
      row.active &&
      row.voice &&
      row.clip &&
      audioPosition(row.voice, row.clip, this.#latest!.tick).playing
    );
  }
  #reconcile() {
    const valid = new Set(
      this.#rows.filter((row) => this.#wanted(row)).map((row) => row.id),
    );
    for (const id of this.#live.keys()) if (!valid.has(id)) this.#stop(id);
    for (const row of this.#rows) {
      if (!this.#wanted(row)) continue;
      const voice = row.voice!,
        clip = row.clip!;
      const bus = this.#buses.get(voice.busId);
      const gain = bus?.muted
        ? 0
        : voice.volume * Math.max(0, Math.min(1, bus?.volume ?? 1));
      const live = this.#live.get(row.id);
      const cached = row.resource
        ? this.#cache.get(key(row.resource))
        : undefined;
      // Validate each clip binding before the live-timeline fast path. A bad
      // source declaration must not invalidate shared, correctly decoded PCM.
      if (
        cached?.status === 'ready' &&
        (cached.buffer!.sampleRate !== clip.sample_rate ||
          cached.buffer!.length !== clip.frames)
      ) {
        this.#stop(row.id);
        if (!row.metadataRejected) this.error('NATIVE_AUDIO_METADATA_MISMATCH');
        row.metadataRejected = true;
        continue;
      }
      if (
        live &&
        row.resource &&
        live.resourceKey === key(row.resource) &&
        sameTimeline(live.voice, voice, clip)
      ) {
        live.cursor.gain(gain);
        continue;
      }
      this.#stop(row.id);
      if (!row.resource) {
        this.#deviceFailed = true;
        this.#stopAll();
        this.error('NATIVE_AUDIO_RESOURCE_MISSING');
        return;
      }
      const id = key(row.resource);
      let entry = this.#cache.get(id);
      if (!entry) {
        entry = { resource: row.resource, status: 'queued', bytes: 0 };
        this.#cache.set(id, entry);
      }
      if (entry.status === 'ready' && this.device.running) {
        const position = audioPosition(voice, clip, this.#latest!.tick);
        try {
          const cursor = this.device.start(
            entry.buffer!,
            position.units / (60 * clip.sample_rate),
            voice.loop,
            gain,
          );
          this.#live.set(row.id, { voice, cursor, resourceKey: id });
          this.#starts++;
        } catch (error) {
          this.#deviceFailed = true;
          this.#stopAll();
          this.error(String(error));
        }
      }
    }
    if (
      !this.#pumping &&
      !this.#disposed &&
      !this.#deviceFailed &&
      this.#running &&
      this.#rows.some(
        (row) =>
          this.#wanted(row) &&
          (this.#cache.get(key(row.resource!))?.status === 'queued' ||
            (!this.device.running &&
              this.#cache.get(key(row.resource!))?.status === 'ready')),
      )
    )
      void this.#pump();
  }
  async #pump() {
    this.#pumping = true;
    try {
      while (!this.#disposed) {
        const entry = [...this.#cache.values()].find(
          (item) => item.status === 'queued',
        );
        if (!entry) break;
        entry.status = 'loading';
        let reservation = 0;
        try {
          this.#loads++;
          const loaded = await this.load(entry.resource);
          if (this.#disposed || this.#cache.get(key(entry.resource)) !== entry)
            continue;
          const meta = loaded.metadata;
          if (
            loaded.bytes.byteLength > 25 * 1024 * 1024 ||
            !Number.isSafeInteger(meta.decodedBytes) ||
            meta.decodedBytes <= 0 ||
            meta.decodedBytes > 64 * 1024 * 1024 ||
            this.#resident + this.#reserved + meta.decodedBytes > BUDGET
          )
            throw Error('NATIVE_AUDIO_PCM_BUDGET');
          reservation = meta.decodedBytes;
          this.#reserved += reservation;
          this.#decodes++;
          const bytes = loaded.bytes.buffer.slice(
            loaded.bytes.byteOffset,
            loaded.bytes.byteOffset + loaded.bytes.byteLength,
          ) as ArrayBuffer;
          const buffer = await this.device.decode(bytes, meta.sampleRate);
          if (this.#disposed || this.#cache.get(key(entry.resource)) !== entry)
            continue;
          if (
            buffer.sampleRate !== meta.sampleRate ||
            buffer.length !== meta.frames ||
            buffer.numberOfChannels !== meta.channels ||
            buffer.length * buffer.numberOfChannels * 4 !== reservation
          )
            throw Error('NATIVE_AUDIO_DECODE_MISMATCH');
          for (let channel = 0; channel < buffer.numberOfChannels; channel++) {
            const data = buffer.getChannelData(channel);
            for (let start = 0; start < data.length; start += 65536) {
              for (let i = start; i < Math.min(start + 65536, data.length); i++)
                if (!Number.isFinite(data[i]))
                  throw Error('NATIVE_AUDIO_NONFINITE_PCM');
              if (start + 65536 < data.length)
                await new Promise((resolve) => setTimeout(resolve, 0));
              if (
                this.#disposed ||
                this.#cache.get(key(entry.resource)) !== entry
              )
                break;
            }
          }
          if (this.#disposed || this.#cache.get(key(entry.resource)) !== entry)
            continue;
          entry.buffer = buffer;
          entry.bytes = reservation;
          this.#resident += reservation;
          entry.status = 'ready';
        } catch (error) {
          entry.status = 'error';
          if (!this.#disposed && this.#cache.get(key(entry.resource)) === entry)
            this.error(String(error));
        } finally {
          this.#reserved -= reservation;
        }
      }
      if (
        !this.#disposed &&
        this.#running &&
        !this.device.running &&
        this.#rows.some(
          (row) =>
            this.#wanted(row) &&
            this.#cache.get(key(row.resource!))?.status === 'ready',
        )
      )
        await this.device.resume();
    } catch (error) {
      this.#deviceFailed = true;
      this.#stopAll();
      if (!this.#disposed) this.error(String(error));
    } finally {
      this.#pumping = false;
    }
    // Async completion must use the latest committed world, never its initiating voice.
    if (!this.#disposed) {
      this.#reconcileReady();
      if (
        this.#running &&
        !this.#deviceFailed &&
        [...this.#cache.values()].some((entry) => entry.status === 'queued')
      )
        void this.#pump();
    }
  }
  #reconcileReady() {
    // Keep the lane occupied while reconciling so an already-running device cannot
    // trigger an endless chain of empty async pumps.
    this.#pumping = true;
    try {
      this.#reconcile();
    } finally {
      this.#pumping = false;
    }
  }
  dispose() {
    this.#disposed = true;
    this.#running = false;
    this.#stopAll();
    this.#cache.clear();
    this.#rows = [];
    this.#latest = undefined;
    this.#resident = 0;
    return this.device.close();
  }
}

export function webAudioDevice(): NativeAudioDevice {
  let context: AudioContext | undefined;
  let closed = false;
  const get = () => {
    if (closed) throw Error('NATIVE_AUDIO_DEVICE_CLOSED');
    return (context ??= new AudioContext());
  };
  return {
    get running() {
      return context?.state === 'running';
    },
    async resume() {
      await get().resume();
    },
    decode(bytes, rate) {
      return new OfflineAudioContext(1, 1, rate).decodeAudioData(bytes);
    },
    start(pcm, seconds, looping, volume) {
      const ctx = get(),
        source = ctx.createBufferSource(),
        gain = ctx.createGain();
      source.buffer = pcm as AudioBuffer;
      source.loop = looping;
      gain.gain.value = volume;
      source.connect(gain);
      gain.connect(ctx.destination);
      source.start(0, seconds);
      let stopped = false;
      return {
        stop() {
          if (stopped) return;
          stopped = true;
          source.stop();
          source.disconnect();
          gain.disconnect();
        },
        gain(value) {
          if (!stopped && gain.gain.value !== value)
            gain.gain.setValueAtTime(value, ctx.currentTime);
        },
      };
    },
    async close() {
      closed = true;
      if (context && context.state !== 'closed') await context.close();
      context = undefined;
    },
  };
}
