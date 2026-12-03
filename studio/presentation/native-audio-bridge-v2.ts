import type {
  NativeAudioPayloadV2,
  NativeAudioPatchV2,
  NativeAudioSnapshotV2,
} from '../contracts/native-audio-v2.ts';
import type { Identity } from '../contracts/session-data.ts';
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
  validateSelectedAudioRoutes,
} from '../resource-validation/native-audio-delivery-v2.ts';
import type { AudioIndexV2 } from '../resource-validation/native-audio-delivery-v2.ts';
import { frozenData } from '../resource-validation/native-immutable-data.ts';

function identity(value: Identity) {
  audioRecordV2(value, ['session', 'revision', 'tick']);
  if (
    typeof value.session !== 'string' ||
    !value.session.length ||
    value.session.length > 256 ||
    typeof value.revision !== 'string' ||
    !value.revision.length ||
    value.revision.length > 256 ||
    !audioIntegerV2(value.tick)
  )
    rejectAudioV2('snapshot identity');
}
function merge<T>(previous: T[], updates: T[], key: (row: T) => string): T[] {
  if (!updates.length) return previous;
  const changed = new Map(updates.map((r) => [key(r), r]));
  return previous.map((r) => changed.get(key(r)) ?? r);
}
const rowId = (r: { id: string }) => r.id;
const rowKey = (r: { key: { object: string; component: string } }) =>
  audioKeyTokenV2(r.key);

/** Untrusted wire admission. Failed candidates leave all receiver state intact. */
export class NativeAudioDecoderV2 {
  #snapshot: NativeAudioSnapshotV2 | undefined;
  #index: AudioIndexV2 | undefined;
  #serial = -1;
  get serial() {
    return this.#serial;
  }
  get snapshot() {
    return this.#snapshot;
  }
  clear() {
    this.#snapshot = undefined;
    this.#index = undefined;
    this.#serial = -1;
  }

  apply(value: unknown, current: Identity): NativeAudioSnapshotV2 {
    identity(current);
    const previous = this.#snapshot;
    const same =
      previous?.session === current.session &&
      previous.revision === current.revision;
    if (same && current.tick < previous!.tick) rejectAudioV2('stale Tick');
    if (value === undefined) {
      if (!same) rejectAudioV2('missing reset');
      this.#snapshot = Object.freeze({
        ...current,
        payload: previous!.payload,
      });
      return this.#snapshot;
    }
    // Read the discriminant through a data descriptor, never execute a getter.
    const reset =
      value && typeof value === 'object'
        ? Object.getOwnPropertyDescriptor(value, 'reset')?.value
        : undefined;
    if (typeof reset !== 'boolean') rejectAudioV2('patch discriminant');
    const p = audioRecordV2(value, [
      'version',
      'session',
      'execution',
      'serial',
      'reset',
      ...(reset
        ? ['payload']
        : ['baseSerial', 'voices', 'buses', 'listener', 'emitters']),
    ]);
    if (
      p.version !== 'native-worker-audio/2' ||
      p.session !== current.session ||
      p.execution !== current.revision ||
      !audioIntegerV2(p.serial)
    )
      rejectAudioV2('patch identity');
    let payload: NativeAudioPayloadV2,
      index = this.#index;
    if (reset) {
      if (same ? p.serial <= this.#serial : p.serial !== 0)
        rejectAudioV2('reset sequence');
      payload = copyAudioPayloadV2(p.payload, current.tick);
      index = indexAudioV2(payload.source);
    } else {
      if (
        !same ||
        !index ||
        !audioIntegerV2(p.baseSerial) ||
        p.baseSerial !== this.#serial ||
        p.serial !== this.#serial + 1
      )
        rejectAudioV2('delta baseline');
      const voices = copyAudioRowsV2(
        p.voices,
        128,
        (r) => copyAudioVoiceRowV2(r, index!, current.tick),
        rowId,
      );
      const buses = copyAudioRowsV2(
        p.buses,
        32,
        (r) => copyAudioBusRowV2(r, index!),
        rowId,
      );
      const emitters = copyAudioRowsV2(
        p.emitters,
        128,
        (r) => copyAudioEmitterRowV2(r, index!),
        rowKey,
      );
      const listener =
        p.listener === null
          ? previous!.payload.listener
          : copyAudioListenerRowV2(p.listener, index);
      payload = freezeAudioV2({
        ...previous!.payload,
        voices: merge(previous!.payload.voices, voices, rowId),
        buses: merge(previous!.payload.buses, buses, rowId),
        emitters: merge(previous!.payload.emitters, emitters, rowKey),
        listener,
      });
    }
    if(index?.graph)validateSelectedAudioRoutes(payload.buses);
    const snapshot = Object.freeze({ ...current, payload });
    this.#snapshot = snapshot;
    this.#index = index;
    this.#serial = p.serial;
    return snapshot;
  }
}

/** Internal immutable-projection encoder; the decoder independently validates wire copies. */
export class NativeAudioEncoderV2 {
  #previous: NativeAudioSnapshotV2 | undefined;
  readonly #validation = new NativeAudioDecoderV2();
  #compared = 0;
  #sent = 0;
  get work() {
    return { comparedRows: this.#compared, sentRows: this.#sent };
  }
  clear() {
    this.#previous = undefined;
    this.#validation.clear();
  }
  encode(snapshot: NativeAudioSnapshotV2): NativeAudioPatchV2 | undefined {
    const current = {
      session: snapshot.session,
      revision: snapshot.revision,
      tick: snapshot.tick,
    };
    identity(current);
    const before = this.#previous,
      payload = snapshot.payload;
    const same =
      before?.session === current.session &&
      before.revision === current.revision;
    if (same && current.tick < before!.tick)
      rejectAudioV2('encoder stale Tick');
    if (same && before!.payload === payload) {
      this.#validation.apply(undefined, current);
      this.#previous = Object.freeze({ ...current, payload });
      return undefined;
    }
    let reset =
      !same ||
      before!.payload.source !== payload.source ||
      before!.payload.resources !== payload.resources;
    const diff = <T>(
      next: T[],
      previous: T[] | undefined,
      key: (row: T) => string,
    ) => {
      if (reset || !previous) return [];
      if (next === previous) return [];
      if (
        next.length !== previous.length ||
        next.some((r, i) => key(r) !== key(previous[i]!))
      ) {
        reset = true;
        return [];
      }
      return next.filter((r, i) => {
        this.#compared++;
        return r !== previous[i];
      });
    };
    const voices = diff(payload.voices, before?.payload.voices, rowId);
    const buses = diff(payload.buses, before?.payload.buses, rowId);
    const emitters = diff(payload.emitters, before?.payload.emitters, rowKey);
    if (!!payload.listener !== !!before?.payload.listener) reset = true;
    const serial = same ? this.#validation.serial + 1 : 0;
    if (!audioIntegerV2(serial)) rejectAudioV2('serial overflow');
    const header = {
      version: 'native-worker-audio/2' as const,
      session: current.session,
      execution: current.revision,
      serial,
    };
    const patch: NativeAudioPatchV2 = reset
      ? { ...header, reset: true, payload }
      : {
          ...header,
          reset: false,
          baseSerial: this.#validation.serial,
          voices,
          buses,
          emitters,
          listener:
            payload.listener === before!.payload.listener
              ? null
              : payload.listener,
        };
    // Only the internal immutable projection is accepted as encoder input.
    // Neither an immutability failure nor a wire validation failure installs state.
    if (!frozenData(payload)) rejectAudioV2('mutable projection payload');
    this.#validation.apply(patch, current);
    this.#previous = Object.freeze({ ...current, payload });
    this.#sent += reset
      ? payload.voices.length +
        payload.buses.length +
        payload.emitters.length +
        (payload.listener ? 1 : 0)
      : voices.length +
        buses.length +
        emitters.length +
        (patch.reset ? 0 : patch.listener ? 1 : 0);
    return freezeAudioV2(patch);
  }
}
