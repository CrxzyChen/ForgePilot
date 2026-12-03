import type {
  NativeAudioPayloadV2,
  NativeAudioSnapshotV2,
  NativeAudioVoiceStateV2,
  NativeAudioSourceV2,
} from '../../contracts/native-audio-v2.ts';
import type { RuntimeAssetReference } from '../../contracts/runtime-session-protocol.ts';
import {
  audioIntegerV2,
  audioKeyTokenV2,
  audioRecordV2,
  copyAudioPayloadV2,
  rejectAudioV2,
} from '../../resource-validation/native-audio-delivery-v2.ts';
import { frozenData } from '../../resource-validation/native-immutable-data.ts';
import type { NativeAudioDeliveryLedger } from './native-audio-delivery-ledger.ts';
import type { NativeAudioResource } from '../native-audio-resource.ts';
import {
  audioPosition,
  type AudioPcm,
  type AudioCursor,
} from './native-audio-output.ts';

function validateFinitePcmChunk(
  samples: Float32Array,
  start: number,
  end: number,
) {
  for (let i = start; i < end; i++)
    if (!Number.isFinite(samples[i])) throw Error('NATIVE_AUDIO_NONFINITE_PCM');
}

type Clip = NativeAudioSourceV2['clips'][number];
type Voice = NativeAudioVoiceStateV2;
export type AudioOutputDiagnosticV2 = {
  code: string;
  voice: string | null;
  generation: number;
};
/** A concrete, already activated endpoint. Endpoint identity/admission belongs to
 * the device controller. close must acknowledge actual retirement, never fire-and-forget. */
export type AudioOutputDeviceV2 = {
  start(
    id: string,
    pcm: AudioPcm,
    seconds: number,
    loop: boolean,
    gain: number,
    cohort?: object,
  ): AudioCursor;
  close(): Promise<void>;
};
type Entry = {
  resource: RuntimeAssetReference;
  clip: Clip;
  state: 'queued' | 'loading' | 'ready' | 'failed';
  pcm?: AudioPcm;
};
type Row = {
  voice: Voice;
  clip: Clip;
  resource: RuntimeAssetReference;
  gain: number;
};
type Live = { voice: Voice; hash: string; gain: number; cursor: AudioCursor };
const BUDGET = 256 * 1024 * 1024;
const sameTimeline = (a: Voice, b: Voice, clip: Clip) =>
  a.clipId === b.clipId &&
  a.playSequence === b.playSequence &&
  a.playing === b.playing &&
  a.loop === b.loop &&
  audioPosition(a, clip, b.anchorTick).units === b.positionUnits;

/** Audio2 output owner selected by the native-audio-device/1 controller. Owns detached
 * validated intent, hash-deduplicated PCM and one asynchronous decode lane.
 * It never changes authoritative clocks, resources, or component values. */
export class NativeStudioAudioOutputV2 {
  #delivery: { ledger: NativeAudioDeliveryLedger; scope: object } | undefined;
  readonly #load: (
    resource: RuntimeAssetReference,
  ) => Promise<NativeAudioResource>;
  readonly #decode: (
    bytes: ArrayBuffer,
    rate: number,
    current: () => boolean,
  ) => Promise<AudioPcm>;
  readonly #report: (diagnostic: AudioOutputDiagnosticV2) => void;
  readonly #cache = new Map<string, Entry>();
  readonly #live = new Map<string, Live>();
  #snapshot: NativeAudioSnapshotV2 | undefined;
  #input: NativeAudioPayloadV2 | undefined;
  #rows: Row[] = [];
  #settledLoopRows: Row[] | undefined;
  #diagnostics = new Set<string>();
  #device: AudioOutputDeviceV2 | undefined;
  #available = false;
  #disposed = false;
  #running = false;
  #pumping = false;
  #pumpTask: Promise<void> | undefined;
  #resident = 0;
  #reserved = 0;
  #epoch = 0;
  #deviceEpoch = 0;
  #generation = 0;
  #tail: Promise<void> = Promise.resolve();
  #queued = 0;
  #activeOperation = false;
  #peaks = {
    residentBytes: 0,
    reservedBytes: 0,
    chargedPcmBytes: 0,
    retainedClips: 0,
    activeVoices: 0,
    resourceLanes: 0,
    activeDeviceOperations: 0,
    queuedDeviceOperations: 0,
  };
  #work = {
    loads: 0,
    decodes: 0,
    starts: 0,
    gainWrites: 0,
    plans: 0,
    catalogComparisons: 0,
  };

  constructor(
    load: (resource: RuntimeAssetReference) => Promise<NativeAudioResource>,
    decode: (
      bytes: ArrayBuffer,
      rate: number,
      current: () => boolean,
    ) => Promise<AudioPcm>,
    report: (diagnostic: AudioOutputDiagnosticV2) => void,
  ) {
    this.#load = load;
    this.#decode = decode;
    this.#report = report;
  }

  get work() {
    return {
      ...this.#work,
      residentBytes: this.#resident,
      reservedBytes: this.#reserved,
      activeVoices: this.#live.size,
      generation: this.#generation,
      available: this.#available,
      queuedOperations: this.#queued,
      activeOperations: Number(this.#activeOperation),
      decodeLanes: Number(this.#pumping),
    };
  }

  bindDelivery(ledger: NativeAudioDeliveryLedger, scope: object) {
    if (this.#delivery || this.#snapshot || this.#device) throw Error('NATIVE_AUDIO_DELIVERY_ALREADY_BOUND');
    this.#delivery = { ledger, scope };
  }
  /** Only an explicit, successfully admitted host recovery may retry rejection.
   * A late inventory/activation/decode completion never creates another intent. */
  retryDelivery() {
    if (this.#disposed || !this.#snapshot || !this.#delivery) return;
    this.#delivery.ledger.admit(this.#delivery.scope, this.#snapshot, true);
    this.#settledLoopRows = undefined;
    this.#reconcile();
  }

  /** Explicit owner inspection. Keep cache traversal out of ordinary work reads.
   * The pump outlives logical cache invalidation while resource I/O settles. */
  get residency() {
    let queuedUniqueClips = 0;
    for (const entry of this.#cache.values())
      if (entry.state === 'queued') queuedUniqueClips++;
    return {
      closed: this.#disposed,
      retainedClips: this.#cache.size,
      queuedUniqueClips,
      pendingResourceLanes: Number(this.#pumping),
      residentBytes: this.#resident,
      reservedBytes: this.#reserved,
      activeVoices: this.#live.size,
      retainedDeviceOwners: Number(this.#device !== undefined),
      activeDeviceOperations: Number(this.#activeOperation),
      queuedDeviceOperations: this.#queued,
    };
  }

  /** Lifetime admission peaks, retained across stop, failure and disposal.
   * PCM charge excludes encoded IO, decoder temporaries and device copies;
   * these counters are not process RSS or independent maxima added together. */
  get capacity() {
    return {
      version: 'native-audio-capacity/1' as const,
      limits: {
        pcmBytes: BUDGET,
        resourceLanes: 1,
        activeDeviceOperations: 1,
        queuedDeviceOperations: 4,
      },
      peaks: { ...this.#peaks },
    };
  }

  update(candidate: NativeAudioSnapshotV2 | undefined, status: string) {
    if (this.#disposed) return;
    if (!candidate || status === 'stopped') {
      this.#clear();
      return;
    }
    // Stage the entire candidate before touching live output or ownership.
    audioRecordV2(candidate, ['session', 'revision', 'tick', 'payload']);
    if (
      typeof candidate.session !== 'string' ||
      !candidate.session.length ||
      candidate.session.length > 256 ||
      typeof candidate.revision !== 'string' ||
      !candidate.revision.length ||
      candidate.revision.length > 256 ||
      !audioIntegerV2(candidate.tick)
    )
      rejectAudioV2('output identity');
    const previous = this.#snapshot;
    const sameSession =
      previous?.session === candidate.session &&
      previous.revision === candidate.revision;
    if (sameSession && candidate.tick < previous!.tick)
      rejectAudioV2('output stale Tick');
    const unchanged = sameSession && this.#input === candidate.payload;
    const payload = unchanged
      ? previous!.payload
      : copyAudioPayloadV2(candidate.payload, candidate.tick);
    if((payload.source?.version==='native-audio-controls/3' || payload.source?.version === 'native-audio-controls/4')) {
      this.#clear();
      throw Error('NATIVE_AUDIO_GRAPH_REQUIRES_NATIVE_OUTPUT');
    }
    for (const clip of unchanged ? [] : (payload.source?.clips ?? [])) {
      const cached = this.#cache.get(clip.sha256);
      if (
        cached?.state === 'ready' &&
        (cached.clip.sample_rate !== clip.sample_rate ||
          cached.clip.channels !== clip.channels ||
          cached.clip.frames !== clip.frames ||
          cached.clip.decodedBytes !== clip.decodedBytes)
      )
        rejectAudioV2('cached PCM metadata conflict');
    }
    const reusable = unchanged || frozenData(candidate.payload);
    // Immutable hot publications retain source/resource identity. A command's
    // full snapshot crosses IPC as a new object; compare its already validated,
    // normalized catalog values before invalidating live cursors. Caller-owned
    // mutable data still passes admission on every update, including in-place edits.
    let copiedCatalogChanged = false;
    if (
      sameSession &&
      !unchanged &&
      (this.#input?.source !== candidate.payload.source ||
        this.#input?.resources !== candidate.payload.resources)
    ) {
      this.#work.catalogComparisons++;
      copiedCatalogChanged =
        JSON.stringify(previous!.payload.source) !==
          JSON.stringify(payload.source) ||
        JSON.stringify(previous!.payload.resources) !==
          JSON.stringify(payload.resources);
    }
    const catalogChanged = !sameSession || copiedCatalogChanged;
    const plan = unchanged ? undefined : this.#plan(payload);
    this.#delivery?.ledger.admit(this.#delivery.scope, {
      session: candidate.session, revision: candidate.revision, tick: candidate.tick, payload,
    }, !!previous && !this.#running && status === 'running');
    if (catalogChanged) {
      this.#stopAll();
      this.#invalidatePending();
      const allowed = new Set(payload.source?.clips.map((c) => c.sha256));
      for (const [hash, entry] of this.#cache) {
        if (!sameSession || !allowed.has(hash)) {
          if (entry.state === 'ready')
            this.#resident -= entry.clip.decodedBytes;
          this.#cache.delete(hash);
        }
      }
    }
    this.#snapshot = {
      session: candidate.session,
      revision: candidate.revision,
      tick: candidate.tick,
      payload,
    };
    this.#input = reusable ? candidate.payload : undefined;
    this.#running = status === 'running';
    if (plan) {
      this.#work.plans++;
      this.#settledLoopRows = undefined;
      this.#rows = plan.rows;
      for (const token of plan.diagnostics)
        if (!this.#diagnostics.has(token)) {
          const [code, voice] = token.split('\0');
          this.#report({
            code: code!,
            voice: voice!,
            generation: this.#generation,
          });
        }
      this.#diagnostics = plan.diagnostics;
    }
    this.#reconcile();
  }

  #plan(payload: NativeAudioPayloadV2) {
    const buses = new Map(payload.buses.map((b) => [b.id, b]));
    const busGain = (id: string) => {
      const b = buses.get(id);
      return b?.active && b.state && !b.state.muted ? b.state.volume : 0;
    };
    const master = busGain('bus:master');
    const clips = new Map(payload.source?.clips.map((c) => [c.id, c]));
    const resources = new Map<string, RuntimeAssetReference>(
      payload.resources.map((r) => [r.id, r]),
    );
    const bindings = new Map(payload.source?.voices.map((v) => [v.id, v]));
    const emitters = new Map(
      payload.emitters.map((e) => [audioKeyTokenV2(e.key), e]),
    );
    const diagnostics = new Set<string>();
    const rows: Row[] = [];
    for (const row of payload.voices) {
      if (!row.active || !row.state) continue;
      const voice = row.state;
      const binding = bindings.get(row.id)!;
      let spatial = 1;
      if (binding.emitter) {
        const emitter = emitters.get(audioKeyTokenV2(binding.emitter));
        const listener = payload.listener;
        if (
          !listener?.active ||
          !listener.state ||
          !emitter?.active ||
          !emitter.state
        ) {
          spatial = 0;
          diagnostics.add('NATIVE_AUDIO_SPATIAL_UNAVAILABLE\0' + row.id);
        } else {
          const e = emitter.state,
            l = listener.state.position;
          const d = Math.hypot(
            e.position.x - l.x,
            e.position.y - l.y,
            e.position.z - l.z,
          );
          spatial =
            d <= e.referenceDistance
              ? 1
              : d >= e.maximumDistance
                ? 0
                : (e.maximumDistance - d) /
                  (e.maximumDistance - e.referenceDistance);
        }
      }
      rows.push({
        voice,
        clip: clips.get(voice.clipId)!,
        resource: resources.get(voice.clipId)!,
        gain:
          voice.volume *
          master *
          (voice.busId === 'bus:master' ? 1 : busGain(voice.busId)) *
          spatial,
      });
    }
    return { rows, diagnostics };
  }

  #emit(code: string) {
    this.#report({ code, voice: null, generation: this.#generation });
  }
  #stop(id: string) {
    const live = this.#live.get(id);
    this.#live.delete(id);
    try {
      live?.cursor.stop();
    } catch {
      this.#available = false;
      this.#emit('NATIVE_AUDIO_CURSOR_RETIRE_FAILED');
    }
  }
  #stopAll() {
    this.#settledLoopRows = undefined;
    for (const id of this.#live.keys()) this.#stop(id);
  }
  #invalidatePending() {
    this.#epoch++;
    for (const [hash, entry] of this.#cache)
      if (entry.state !== 'ready') this.#cache.delete(hash);
  }
  #clear() {
    if (this.#delivery) this.#delivery.ledger.cancel(this.#delivery.scope, 'NATIVE_AUDIO_DELIVERY_CLOSED', true);
    this.#running = false;
    this.#stopAll();
    this.#invalidatePending();
    this.#cache.clear();
    this.#resident = 0;
    this.#rows = [];
    this.#snapshot = undefined;
    this.#input = undefined;
    this.#diagnostics.clear();
  }

  #reconcile() {
    if (this.#disposed || !this.#running || !this.#available || !this.#device) {
      this.#stopAll();
      return;
    }
    // A settled, owned loop plan has no Tick-dependent endpoint. Its device
    // cursors already own playback; new plans and every retirement invalidate
    // this witness. Nonloop/pending/failed plans never establish it.
    if (this.#settledLoopRows === this.#rows) return;
    const tick = this.#snapshot!.tick;
    const startCohort = {};
    const wanted = new Set<string>();
    let settledLoops = this.#rows.length > 0;
    try {
      for (const row of this.#rows) {
        const { voice, clip } = row;
        if (!voice.playing || !voice.loop) settledLoops = false;
        const live = this.#live.get(voice.voiceId);
        // Rows own validated, detached state. An identical looping voice cannot
        // expire or change phase intent; its active device cursor already owns
        // playback. Compute exact phase only when starting/changing a timeline
        // or checking a non-looping endpoint.
        if (
          live &&
          live.voice === voice &&
          live.hash === clip.sha256 &&
          voice.playing &&
          voice.loop
        ) {
          wanted.add(voice.voiceId);
          if (live.gain !== row.gain) {
            live.cursor.gain(row.gain);
            live.gain = row.gain;
            this.#work.gainWrites++;
          }
          continue;
        }
        const position = audioPosition(voice, clip, tick);
        if (!position.playing) continue;
        wanted.add(voice.voiceId);
        if (
          live &&
          live.hash === clip.sha256 &&
          sameTimeline(live.voice, voice, clip)
        ) {
          if (live.gain !== row.gain) {
            live.cursor.gain(row.gain);
            live.gain = row.gain;
            this.#work.gainWrites++;
          }
          live.voice = voice;
          continue;
        }
        this.#stop(voice.voiceId);
        if (!this.#available) break;
        let entry = this.#cache.get(clip.sha256);
        if (!entry) {
          entry = { resource: row.resource, clip, state: 'queued' };
          this.#cache.set(clip.sha256, entry);
          this.#peaks.retainedClips = Math.max(
            this.#peaks.retainedClips,
            this.#cache.size,
          );
        }
        if (entry.state === 'ready') {
          const attempt = this.#delivery?.ledger.attempt(this.#delivery.scope, voice, clip);
          if (this.#delivery && !attempt) continue;
          const cursor = this.#device.start(
            voice.voiceId,
            entry.pcm!,
            position.units / (60 * clip.sample_rate),
            voice.loop,
            row.gain,
            startCohort,
          );
          if (attempt && !this.#delivery!.ledger.started(attempt)) {
            cursor.stop();
            continue;
          }
          this.#live.set(voice.voiceId, {
            voice,
            hash: clip.sha256,
            gain: row.gain,
            cursor,
          });
          this.#work.starts++;
          this.#peaks.activeVoices = Math.max(
            this.#peaks.activeVoices,
            this.#live.size,
          );
        }
      }
      for (const id of this.#live.keys()) if (!wanted.has(id)) this.#stop(id);
      if (
        settledLoops &&
        this.#available &&
        this.#live.size === this.#rows.length
      )
        this.#settledLoopRows = this.#rows;
    } catch {
      this.unavailable();
      this.#emit('NATIVE_AUDIO_DEVICE_OUTPUT_FAILED');
    }
    if (
      this.#available &&
      !this.#pumping &&
      [...this.#cache.values()].some((e) => e.state === 'queued')
    )
      this.#pumpTask = this.#pump();
  }

  async #pump() {
    this.#pumping = true;
    this.#peaks.resourceLanes = 1;
    try {
      while (!this.#disposed && this.#available) {
        const entry = [...this.#cache.values()].find(
          (e) => e.state === 'queued',
        );
        if (!entry) break;
        const epoch = this.#epoch;
        const current = () =>
          !this.#disposed &&
          epoch === this.#epoch &&
          this.#cache.get(entry.clip.sha256) === entry;
        entry.state = 'loading';
        let reservation = 0;
        try {
          this.#work.loads++;
          const loaded = await this.#load(entry.resource);
          if (!current()) continue;
          const m = loaded.metadata,
            c = entry.clip;
          if (
            !(loaded.bytes instanceof Uint8Array) ||
            loaded.bytes.byteLength > 25 * 1024 * 1024 ||
            m.sampleRate !== c.sample_rate ||
            m.channels !== c.channels ||
            m.frames !== c.frames ||
            m.decodedBytes !== c.decodedBytes
          )
            throw Error('NATIVE_AUDIO_METADATA_MISMATCH');
          const bytes = new Uint8Array(loaded.bytes).buffer;
          const digest = await crypto.subtle.digest('SHA-256', bytes);
          if (!current()) continue;
          if (
            Array.from(new Uint8Array(digest), (b) =>
              b.toString(16).padStart(2, '0'),
            ).join('') !== c.sha256
          )
            throw Error('NATIVE_AUDIO_RESOURCE_HASH');
          if (this.#resident + this.#reserved + c.decodedBytes > BUDGET)
            throw Error('NATIVE_AUDIO_PCM_BUDGET');
          reservation = c.decodedBytes;
          this.#reserved += reservation;
          this.#peaks.reservedBytes = Math.max(
            this.#peaks.reservedBytes,
            this.#reserved,
          );
          this.#peaks.chargedPcmBytes = Math.max(
            this.#peaks.chargedPcmBytes,
            this.#resident + this.#reserved,
          );
          this.#work.decodes++;
          const pcm = await this.#decode(bytes, c.sample_rate, current);
          if (!current()) continue;
          if (
            pcm.sampleRate !== c.sample_rate ||
            pcm.length !== c.frames ||
            pcm.numberOfChannels !== c.channels
          )
            throw Error('NATIVE_AUDIO_DECODE_MISMATCH');
          for (let channel = 0; channel < pcm.numberOfChannels; channel++) {
            const samples = pcm.getChannelData(channel);
            if (
              !(samples instanceof Float32Array) ||
              samples.length !== c.frames
            )
              throw Error('NATIVE_AUDIO_DECODE_MISMATCH');
            for (let offset = 0; offset < samples.length; offset += 65536) {
              validateFinitePcmChunk(
                samples,
                offset,
                Math.min(samples.length, offset + 65536),
              );
              if (offset + 65536 < samples.length)
                await new Promise((resolve) => setTimeout(resolve, 0));
              if (!current()) break;
            }
            if (!current()) break;
          }
          if (!current()) continue;
          entry.pcm = pcm;
          entry.state = 'ready';
          this.#resident += reservation;
          // Transfer the existing charge once; no await or callback can observe
          // the same PCM as both reserved and resident.
          this.#reserved -= reservation;
          reservation = 0;
          this.#peaks.residentBytes = Math.max(
            this.#peaks.residentBytes,
            this.#resident,
          );
        } catch (error) {
          entry.state = 'failed';
          if (current() && this.#delivery) this.#delivery.ledger.rejectClip(
            this.#delivery.scope, entry.clip.sha256, 'NATIVE_AUDIO_DELIVERY_DECODE_FAILED');
          if (current())
            this.#emit(
              error instanceof Error
                ? error.message
                : 'NATIVE_AUDIO_RESOURCE_FAILED',
            );
        } finally {
          this.#reserved -= reservation;
        }
      }
    } finally {
      this.#pumping = false;
    }
    this.#reconcile();
  }

  /** Called by explicit loss notification. Never opens a fallback endpoint. */
  unavailable(rejectPending = true) {
    if (rejectPending && this.#delivery) this.#delivery.ledger.cancel(this.#delivery.scope, 'NATIVE_AUDIO_DELIVERY_DEVICE_UNAVAILABLE');
    this.#deviceEpoch++;
    this.#available = false;
    this.#stopAll();
    this.#invalidatePending();
  }

  #enqueue(operation: () => Promise<void>) {
    if (this.#queued >= 4)
      return Promise.reject(Error('NATIVE_AUDIO_DEVICE_QUEUE_FULL'));
    this.#queued++;
    this.#peaks.queuedDeviceOperations = Math.max(
      this.#peaks.queuedDeviceOperations,
      this.#queued,
    );
    const next = this.#tail.then(async () => {
      this.#queued--;
      this.#activeOperation = true;
      this.#peaks.activeDeviceOperations = 1;
      try {
        await operation();
      } finally {
        this.#activeOperation = false;
      }
    });
    this.#tail = next.catch(() => {});
    return next;
  }

  async #retire() {
    this.unavailable(false);
    // Keep the failed device owner so another operation cannot overlap it.
    if (this.#device) await this.#device.close();
    this.#device = undefined;
  }

  replaceDevice(
    activate: () => Promise<AudioOutputDeviceV2>,
    prepare?: (device: AudioOutputDeviceV2) => Promise<void>,
  ): Promise<void> {
    if (this.#disposed)
      return Promise.reject(Error('NATIVE_AUDIO_OUTPUT_CLOSED'));
    return this.#enqueue(async () => {
      if (this.#disposed) throw Error('NATIVE_AUDIO_OUTPUT_CLOSED');
      await this.#retire();
      if (this.#disposed) throw Error('NATIVE_AUDIO_OUTPUT_CLOSED');
      const deviceEpoch = this.#deviceEpoch;
      const device = await activate();
      this.#device = device;
      // Own the concrete context before asynchronous sink selection/resume. A
      // rejected preparation must leave an owner for acknowledged retirement.
      if (prepare) await prepare(device);
      if (this.#disposed || deviceEpoch !== this.#deviceEpoch) {
        await this.#retire();
        throw Error('NATIVE_AUDIO_ACTIVATION_RETIRED');
      }
      this.#generation++;
      this.#available = true;
      this.#reconcile();
    });
  }

  dispose(): Promise<void> {
    this.#disposed = true;
    this.#clear();
    // Terminal cleanup is not rejected by user-operation queue saturation.
    const close = this.#tail.then(async () => {
      await this.#retire();
      // Invalidation prevents late publication, but does not retire pending
      // resource I/O or PCM decoding. Keep terminal ownership until that lane
      // settles; the controller's existing deadline still bounds caller wait.
      await this.#pumpTask;
    });
    this.#tail = close.catch(() => {});
    return close;
  }
}
