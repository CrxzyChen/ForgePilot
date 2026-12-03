import type { NativeAudioPublication } from './native-audio-publication.ts';
import {
  NativeAudioPublicationEncoder,
  applyNativeAudioPublication,
} from './native-audio-publication.ts';
import type { RuntimeSessionSummary } from './workspace-types.ts';
import type {
  Identity,
  NativeAudioSnapshot,
} from '../contracts/session-data.ts';
import type {
  NativeAudioSnapshotV2,
  NativeAudioPayloadV2,
} from '../contracts/native-audio-v2.ts';
import { isAudioSnapshotV2 } from '../contracts/native-audio-delivery.ts';
import { NativeAudioEncoderV2 } from '../presentation/native-audio-bridge-v2.ts';
import {
  audioRecordV2,
  audioIntegerV2,
  audioKeyTokenV2,
  copyAudioPayloadV2,
  indexAudioV2,
  copyAudioRowsV2,
  copyAudioVoiceRowV2,
  copyAudioBusRowV2,
  copyAudioListenerRowV2,
  copyAudioEmitterRowV2,
  freezeAudioV2,
  rejectAudioV2,
  type AudioIndexV2,
} from '../resource-validation/native-audio-delivery-v2.ts';

export type NativeAudioPublicationV2 = {
  version: 'native-audio-publication/2';
} & (
  | { kind: 'replace'; snapshot: NativeAudioSnapshotV2 | undefined }
  | { kind: 'reuse'; baseSequence: number; snapshot: Identity }
  | {
      kind: 'delta';
      baseSequence: number;
      snapshot: Identity;
      voices: NativeAudioPayloadV2['voices'];
      buses: NativeAudioPayloadV2['buses'];
      listener: NativeAudioPayloadV2['listener'];
      emitters: NativeAudioPayloadV2['emitters'];
    }
);
export type NativeAudioPublicationDelivery =
  | NativeAudioPublication
  | NativeAudioPublicationV2;
type LegacyRuntime = Omit<RuntimeSessionSummary, 'nativeAudioSnapshot'> & {
  nativeAudioSnapshot?: NativeAudioSnapshot;
};
const version = 'native-audio-publication/2' as const;

/** Subscriber-owned encoder; a refresh constructs a new complete baseline. */
export class NativeAudioPublicationDeliveryEncoder {
  #legacy = new NativeAudioPublicationEncoder();
  #audio = new NativeAudioEncoderV2();
  #previous: { generation: number; sequence: number } | undefined;
  #family: 1 | 2 | undefined;
  encode(
    runtime: RuntimeSessionSummary,
  ): NativeAudioPublicationDelivery | undefined {
    const snapshot = runtime.nativeAudioSnapshot;
    if (!snapshot || !isAudioSnapshotV2(snapshot)) {
      if (this.#family === 2 && !snapshot) {
        this.#family = undefined;
        this.#previous = undefined;
        this.#audio.clear();
        return { version, kind: 'replace', snapshot: undefined };
      }
      if (this.#family !== 1)
        this.#legacy = new NativeAudioPublicationEncoder();
      const result = this.#legacy.encode(runtime as LegacyRuntime);
      this.#family = snapshot ? 1 : undefined;
      this.#previous = undefined;
      this.#audio.clear();
      return result;
    }
    validateIdentity(snapshot, runtime, true);
    if (
      !audioIntegerV2(runtime.generation) ||
      !audioIntegerV2(runtime.sequence)
    )
      rejectAudioV2('publication sequence');
    const continuous =
      this.#family === 2 &&
      this.#previous?.generation === runtime.generation &&
      runtime.sequence > this.#previous.sequence;
    const encoder = continuous ? this.#audio : new NativeAudioEncoderV2();
    const patch = encoder.encode(snapshot);
    const identity = {
      session: snapshot.session,
      revision: snapshot.revision,
      tick: snapshot.tick,
    };
    const result: NativeAudioPublicationV2 = !patch
      ? {
          version,
          kind: 'reuse',
          baseSequence: this.#previous!.sequence,
          snapshot: identity,
        }
      : patch.reset
        ? {
            version,
            kind: 'replace',
            snapshot: { ...identity, payload: patch.payload },
          }
        : {
            version,
            kind: 'delta',
            baseSequence: this.#previous!.sequence,
            snapshot: identity,
            voices: patch.voices,
            buses: patch.buses,
            listener: patch.listener,
            emitters: patch.emitters,
          };
    this.#audio = encoder;
    if (this.#family !== 2) this.#legacy = new NativeAudioPublicationEncoder();
    this.#family = 2;
    this.#previous = {
      generation: runtime.generation,
      sequence: runtime.sequence,
    };
    // Electron mutable-copy subscribers cannot modify host snapshots or each other.
    return structuredClone(result);
  }
}

function validateIdentity(
  value: unknown,
  runtime: RuntimeSessionSummary,
  payload = false,
): Identity {
  const s = audioRecordV2(value, [
    'session',
    'revision',
    'tick',
    ...(payload ? ['payload'] : []),
  ]);
  if (
    typeof s.session !== 'string' ||
    !s.session.length ||
    s.session.length > 256 ||
    typeof s.revision !== 'string' ||
    !s.revision.length ||
    s.revision.length > 256 ||
    !audioIntegerV2(s.tick) ||
    s.session !== runtime.sessionId ||
    s.revision !== runtime.executionRevision ||
    s.tick !== runtime.tick
  )
    rejectAudioV2('publication identity');
  return { session: s.session, revision: s.revision, tick: s.tick };
}
// Only receiver-owned immutable payloads enter this cache. It retains no retired session.
const admitted = new WeakMap<NativeAudioPayloadV2, AudioIndexV2>();
function baseline(snapshot: NativeAudioSnapshotV2) {
  const cached = admitted.get(snapshot.payload);
  if (cached) return { payload: snapshot.payload, index: cached };
  const payload = copyAudioPayloadV2(snapshot.payload, snapshot.tick),
    index = indexAudioV2(payload.source);
  admitted.set(payload, index);
  return { payload, index };
}
function merge<T>(previous: T[], updates: T[], key: (row: T) => string) {
  if (!updates.length) return previous;
  const changed = new Map(updates.map((r) => [key(r), r]));
  return previous.map((r) => changed.get(key(r)) ?? r);
}
const rowId = (r: { id: string }) => r.id;
const rowKey = (r: { key: { object: string; component: string } }) =>
  audioKeyTokenV2(r.key);

export function applyNativeAudioPublicationDelivery(
  previous: RuntimeSessionSummary | undefined,
  runtime: RuntimeSessionSummary,
  update: NativeAudioPublicationDelivery,
) {
  if (!('version' in update)) {
    if (
      update.kind === 'replace' &&
      update.snapshot &&
      isAudioSnapshotV2(update.snapshot)
    )
      rejectAudioV2('audio2 snapshot requires publication2');
    if (
      update.kind !== 'replace' &&
      previous?.nativeAudioSnapshot &&
      isAudioSnapshotV2(previous.nativeAudioSnapshot)
    )
      rejectAudioV2('audio1 delta against audio2 baseline');
    return applyNativeAudioPublication(
      previous as LegacyRuntime | undefined,
      runtime as LegacyRuntime,
      update,
    );
  }
  const kind = Object.getOwnPropertyDescriptor(update, 'kind')?.value;
  if (!['replace', 'reuse', 'delta'].includes(kind))
    rejectAudioV2('publication kind');
  const p = audioRecordV2(update, [
    'version',
    'kind',
    'snapshot',
    ...(kind === 'replace' ? [] : ['baseSequence']),
    ...(kind === 'delta' ? ['voices', 'buses', 'listener', 'emitters'] : []),
  ]);
  if (p.version !== version) rejectAudioV2('publication version');
  if (!audioIntegerV2(runtime.generation) || !audioIntegerV2(runtime.sequence))
    rejectAudioV2('publication sequence');
  if (
    previous &&
    audioIntegerV2(previous.generation) &&
    (runtime.generation < previous.generation ||
      (runtime.generation === previous.generation &&
        audioIntegerV2(previous.sequence) &&
        runtime.sequence <= previous.sequence))
  )
    rejectAudioV2('stale publication sequence');
  if (kind === 'replace' && p.snapshot === undefined) return undefined;
  const identity = validateIdentity(p.snapshot, runtime, kind === 'replace');
  const before = previous?.nativeAudioSnapshot;
  if (
    before &&
    before.session === identity.session &&
    before.revision === identity.revision &&
    previous?.generation === runtime.generation &&
    (identity.tick < before.tick ||
      !audioIntegerV2(previous.sequence) ||
      runtime.sequence <= previous.sequence)
  )
    rejectAudioV2('stale publication');
  if (kind === 'replace') {
    const payload = copyAudioPayloadV2(
      (p.snapshot as NativeAudioSnapshotV2).payload,
      identity.tick,
    );
    admitted.set(payload, indexAudioV2(payload.source));
    return Object.freeze({ ...identity, payload });
  }
  if (
    !before ||
    !isAudioSnapshotV2(before) ||
    before.session !== identity.session ||
    before.revision !== identity.revision ||
    previous?.generation !== runtime.generation ||
    !audioIntegerV2(p.baseSequence) ||
    previous.sequence !== p.baseSequence ||
    runtime.sequence <= p.baseSequence
  )
    rejectAudioV2('publication baseline');
  const { payload: base, index } = baseline(before);
  if (kind === 'reuse') return Object.freeze({ ...identity, payload: base });
  const voices = copyAudioRowsV2(
    p.voices,
    128,
    (r) => copyAudioVoiceRowV2(r, index, identity.tick),
    rowId,
  );
  const buses = copyAudioRowsV2(
    p.buses,
    32,
    (r) => copyAudioBusRowV2(r, index),
    rowId,
  );
  const emitters = copyAudioRowsV2(
    p.emitters,
    128,
    (r) => copyAudioEmitterRowV2(r, index),
    rowKey,
  );
  const listener =
    p.listener === null
      ? base.listener
      : copyAudioListenerRowV2(p.listener, index);
  const payload = freezeAudioV2({
    ...base,
    voices: merge(base.voices, voices, rowId),
    buses: merge(base.buses, buses, rowId),
    emitters: merge(base.emitters, emitters, rowKey),
    listener,
  });
  admitted.set(payload, index);
  return Object.freeze({ ...identity, payload });
}
