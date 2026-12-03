import type { NativeAudioSnapshotV2, NativeAudioSourceV2, NativeAudioVoiceStateV2 } from '../../contracts/native-audio-v2.ts';
import { audioIntegerV2, audioRecordV2, copyAudioPayloadV2, rejectAudioV2 } from '../../resource-validation/native-audio-delivery-v2.ts';
import { audioPosition } from './native-audio-output.ts';
import { frozenData } from '../../resource-validation/native-immutable-data.ts';

type Voice = NativeAudioVoiceStateV2;
type Clip = NativeAudioSourceV2['clips'][number];
export type AudioDeliveryReceipt = Readonly<{
  version: 'native-audio-delivery/1'; sequence: number; session: string;
  execution: string; revision: null; tick: number; voice: string; clip: string;
  playSequence: number; status: 'device-started' | 'rejected'; code: string | null;
}>;
type Attempt = {
  scope: object; session: string; execution: string; tick: number; sequence: number;
  voice: Voice; clip: Clip; deadline: number; receipt?: AudioDeliveryReceipt;
};
export const AUDIO_DELIVERY_CAPACITY = 256;
const sameTimeline = (a: Voice, b: Voice, clip: Clip) =>
  a.clipId === b.clipId && a.playSequence === b.playSequence && a.loop === b.loop &&
  a.playing === b.playing && audioPosition(a, clip, b.anchorTick).units === b.positionUnits;

/** The waiting lease has no output/cache owner yet, but must admit each intent
 * before replacing its latest publication. This never reads or decodes PCM. */
export function admitWaitingAudio(candidate: NativeAudioSnapshotV2, previous?: NativeAudioSnapshotV2): NativeAudioSnapshotV2 {
  audioRecordV2(candidate, ['session', 'revision', 'tick', 'payload']);
  if (typeof candidate.session !== 'string' || !candidate.session.length || candidate.session.length > 256 ||
      typeof candidate.revision !== 'string' || !candidate.revision.length || candidate.revision.length > 256 ||
      !audioIntegerV2(candidate.tick)) rejectAudioV2('output identity');
  if (previous?.session === candidate.session && previous.revision === candidate.revision && candidate.tick < previous.tick)
    rejectAudioV2('output stale Tick');
  const detached = copyAudioPayloadV2(candidate.payload, candidate.tick);
  // Validated immutable publications can retain their ordinary stream identity;
  // mutable callers must not change intent while another owner is retiring.
  return Object.freeze({ session: candidate.session, revision: candidate.revision, tick: candidate.tick,
    payload: frozenData(candidate.payload) ? candidate.payload : detached });
}

/** Renderer-local semantic ownership; never owns a device, decoder, or PCM.
 * Terminal receipts remain charged until the ordinary Session consumes them. */
export class NativeAudioDeliveryLedger {
  readonly #changed: () => void;
  #queue: Attempt[] = [];
  #current = new Map<string, Attempt>();
  #short: Attempt[] = [];
  #accepted = 0;
  #started = 0;
  #rejected = 0;
  #acknowledged = 0;
  #capacityRejections = 0;
  #timer: ReturnType<typeof setTimeout> | undefined;
  #deadline: number | undefined;
  #lastPayload: WeakRef<NativeAudioSnapshotV2['payload']> | undefined;
  #lastScope: object | undefined;
  #lastSession = '';
  #lastExecution = '';
  constructor(changed: () => void) { this.#changed = changed; }
  get summary() {
    return Object.freeze({ version: 'native-audio-delivery-owner/1' as const, capacity: AUDIO_DELIVERY_CAPACITY,
      retained: this.#queue.length, currentVoices: this.#current.size, accepted: this.#accepted,
      started: this.#started, rejected: this.#rejected, pending: this.#accepted - this.#started - this.#rejected,
      acknowledged: this.#acknowledged, capacityRejections: this.#capacityRejections });
  }
  #finish(attempt: Attempt, status: AudioDeliveryReceipt['status'], code: string | null) {
    if (attempt.receipt) return;
    attempt.receipt = Object.freeze({ version: 'native-audio-delivery/1', sequence: attempt.sequence,
      session: attempt.session, execution: attempt.execution, revision: null, tick: attempt.tick,
      voice: attempt.voice.voiceId, clip: attempt.voice.clipId, playSequence: attempt.voice.playSequence, status, code });
    if (status === 'device-started') this.#started++; else this.#rejected++;
    this.#changed();
  }
  #arm() {
    let deadline: number | undefined;
    for (const attempt of this.#queue) if (!attempt.receipt)
      deadline = Math.min(deadline ?? Infinity, attempt.deadline);
    if (deadline === this.#deadline) return;
    clearTimeout(this.#timer); this.#timer = undefined; this.#deadline = deadline;
    if (deadline !== undefined) this.#timer = setTimeout(() => {
      this.#timer = undefined; this.#deadline = undefined;
      const now = performance.now();
      for (const attempt of this.#queue) if (!attempt.receipt && attempt.deadline <= now)
        this.#finish(attempt, 'rejected', 'NATIVE_AUDIO_DELIVERY_TIMEOUT');
      this.#arm();
    }, Math.max(0, deadline - performance.now()));
  }
  #expire(tick: number) {
    for (const attempt of this.#short) if (!attempt.receipt && !audioPosition(attempt.voice, attempt.clip, tick).playing)
      this.#finish(attempt, 'rejected', 'NATIVE_AUDIO_DELIVERY_EXPIRED');
  }
  /** Candidate has passed complete audio admission. No mutation before capacity
   * reservation; volume/bus changes and repeated clocks reuse the same attempt. */
  admit(scope: object, snapshot: NativeAudioSnapshotV2, retryRejected = false) {
    if (!retryRejected && this.#lastScope === scope && this.#lastSession === snapshot.session &&
        this.#lastExecution === snapshot.revision && this.#lastPayload?.deref() === snapshot.payload) {
      if (this.#short.length) { this.#expire(snapshot.tick); this.#arm(); }
      return;
    }
    const clips = new Map(snapshot.payload.source?.clips.map(c => [c.id, c]));
    const desired = snapshot.payload.voices.filter(r => r.active && r.state?.playing).map(r => r.state!);
    const reusable = (voice: Voice) => {
      const prior = this.#current.get(voice.voiceId), clip = clips.get(voice.clipId)!;
      return prior?.scope === scope && prior.session === snapshot.session && prior.execution === snapshot.revision &&
        prior.clip.sha256 === clip.sha256 && sameTimeline(prior.voice, voice, clip) &&
        !(retryRejected && prior.receipt?.status === 'rejected') ? prior : undefined;
    };
    const needed = desired.filter(v => !reusable(v)).length;
    if (desired.length > 128 || this.#queue.length + needed > AUDIO_DELIVERY_CAPACITY) {
      this.#capacityRejections++; this.#changed(); throw Error('NATIVE_AUDIO_DELIVERY_QUEUE_FULL');
    }
    if (!Number.isSafeInteger(this.#accepted + needed)) throw Error('NATIVE_AUDIO_DELIVERY_SEQUENCE_EXHAUSTED');
    const current = new Map<string, Attempt>();
    for (const voice of desired) {
      let attempt = reusable(voice);
      if (!attempt) {
        attempt = { scope, session: snapshot.session, execution: snapshot.revision, tick: snapshot.tick,
          sequence: ++this.#accepted, voice: { ...voice }, clip: { ...clips.get(voice.clipId)! }, deadline: performance.now() + 5000 };
        this.#queue.push(attempt); this.#changed();
      }
      current.set(voice.voiceId, attempt);
    }
    for (const [id, attempt] of this.#current) if (current.get(id) !== attempt)
      this.#finish(attempt, 'rejected', attempt.scope !== scope || attempt.session !== snapshot.session || attempt.execution !== snapshot.revision
        ? 'NATIVE_AUDIO_DELIVERY_SESSION_REPLACED' : 'NATIVE_AUDIO_DELIVERY_SUPERSEDED');
    this.#current = current;
    this.#short = [...current.values()].filter(a => !a.voice.loop);
    this.#lastScope = scope; this.#lastSession = snapshot.session; this.#lastExecution = snapshot.revision;
    this.#lastPayload = new WeakRef(snapshot.payload);
    this.#expire(snapshot.tick); this.#arm();
  }
  attempt(scope: object, voice: Voice, clip: Clip) {
    const attempt = this.#current.get(voice.voiceId);
    if (attempt && !attempt.receipt && attempt.deadline <= performance.now()) {
      this.#finish(attempt, 'rejected', 'NATIVE_AUDIO_DELIVERY_TIMEOUT'); this.#arm();
    }
    if (attempt?.scope !== scope || attempt.clip.sha256 !== clip.sha256 || !sameTimeline(attempt.voice, voice, clip) ||
        attempt.receipt?.status === 'rejected') return undefined;
    return attempt;
  }
  started(attempt: Attempt) {
    if (this.#current.get(attempt.voice.voiceId) !== attempt || attempt.receipt?.status === 'rejected') return false;
    this.#finish(attempt, 'device-started', null);
    if (this.#accepted === this.#started + this.#rejected) this.#arm();
    return true;
  }
  rejectClip(scope: object, hash: string, code: string) {
    for (const attempt of this.#current.values()) if (attempt.scope === scope && attempt.clip.sha256 === hash)
      this.#finish(attempt, 'rejected', code);
    this.#arm();
  }
  cancel(scope: object, code: string, clear = false) {
    for (const attempt of this.#queue) if (attempt.scope === scope) this.#finish(attempt, 'rejected', code);
    if (clear && this.#lastScope === scope) {
      this.#current.clear(); this.#short = []; this.#lastScope = undefined; this.#lastPayload = undefined;
      this.#changed();
    }
    this.#arm();
  }
  takeReceipts() {
    const receipts: AudioDeliveryReceipt[] = [];
    while (this.#queue[0]?.receipt) { receipts.push(this.#queue.shift()!.receipt!); this.#acknowledged++; }
    return receipts;
  }
}
