import type { NativeAudioSnapshot, Identity, NativeAudioPatch } from '../contracts/session-data.ts';
import type { NativeAudioPayload } from '../contracts/session-data.ts';

function freeze<T>(value: T): T {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    for (const child of Object.values(value)) freeze(child);
    Object.freeze(value);
  }
  return value;
}
function reject(): never {
  throw Error('Invalid native worker audio baseline.');
}

/** Trusted ordered worker channel. Stable payloads cost one identity comparison. */
export class NativeAudioEncoder {
  #previous: NativeAudioSnapshot | undefined;
  #serial = 0;
  #compared = 0;
  #sent = 0;
  get work() {
    return { comparedVoices: this.#compared, sentVoices: this.#sent };
  }
  encode(
    snapshot: NativeAudioSnapshot | undefined,
  ): NativeAudioPatch | null | undefined {
    const before = this.#previous;
    if (!snapshot) {
      this.#previous = undefined;
      this.#serial = 0;
      return before ? null : undefined;
    }
    const reset =
      !before ||
      snapshot.session !== before.session ||
      snapshot.revision !== before.revision ||
      snapshot.payload.source !== before.payload.source ||
      snapshot.payload.resources !== before.payload.resources;
    if (!reset && snapshot.payload === before.payload) return undefined;
    const header = {
      version: 'native-worker-audio/1' as const,
      session: snapshot.session,
      execution: snapshot.revision,
    };
    if (reset) {
      this.#previous = snapshot;
      this.#serial = 0;
      this.#sent += snapshot.payload.voices.length;
      return { ...header, serial: 0, reset: true, payload: snapshot.payload };
    }
    const old = new Map(
      before.payload.voices.map((voice) => [voice.id, voice]),
    );
    this.#compared += snapshot.payload.voices.length;
    const voices = snapshot.payload.voices.filter(
      (voice) => old.get(voice.id) !== voice,
    );
    this.#previous = snapshot;
    this.#sent += voices.length;
    const baseSerial = this.#serial++;
    return {
      ...header,
      serial: this.#serial,
      reset: false,
      baseSerial,
      voices,
    };
  }
}

/** Base and identity checks precede publication; failure leaves the old state intact. */
export class NativeAudioDecoder {
  #payload: NativeAudioPayload | undefined;
  #session: string | undefined;
  #execution: string | undefined;
  #serial = 0;
  get payload() {
    return this.#payload;
  }
  clear() {
    this.#payload = undefined;
    this.#session = undefined;
    this.#execution = undefined;
    this.#serial = 0;
  }
  apply(patch: NativeAudioPatch | null | undefined, identity: Identity) {
    if (patch === null) {
      this.clear();
      return;
    }
    if (patch === undefined) {
      if (
        this.#payload &&
        (identity.session !== this.#session ||
          identity.revision !== this.#execution)
      )
        reject();
      return;
    }
    if (
      patch.version !== 'native-worker-audio/1' ||
      patch.session !== identity.session ||
      patch.execution !== identity.revision ||
      !Number.isSafeInteger(patch.serial) ||
      patch.serial < 0
    )
      reject();
    let payload: NativeAudioPayload;
    if (patch.reset) {
      if (this.#payload && this.#session === patch.session) reject();
      if (
        patch.serial !== 0 ||
        !patch.payload ||
        !Array.isArray(patch.payload.voices) ||
        patch.payload.voices.length > 128
      )
        reject();
      const ids = patch.payload.voices.map((voice) => voice.id);
      const bindings =
        patch.payload.source?.voices.map((voice) => voice.id) ?? [];
      if (
        new Set(ids).size !== ids.length ||
        ids.length !== bindings.length ||
        bindings.some((id) => !ids.includes(id))
      )
        reject();
      payload = freeze(patch.payload);
    } else {
      if (
        !this.#payload ||
        this.#session !== patch.session ||
        this.#execution !== patch.execution ||
        patch.baseSerial !== this.#serial ||
        patch.serial !== this.#serial + 1 ||
        !Array.isArray(patch.voices) ||
        patch.voices.length > 128
      )
        reject();
      const updates = new Map(patch.voices.map((voice) => [voice.id, voice]));
      const ids = new Set(this.#payload.voices.map((voice) => voice.id));
      if (
        updates.size !== patch.voices.length ||
        [...updates.keys()].some((id) => !ids.has(id))
      )
        reject();
      payload = freeze({
        ...this.#payload,
        voices: this.#payload.voices.map(
          (voice) => updates.get(voice.id) ?? voice,
        ),
      });
    }
    this.#payload = payload;
    this.#session = patch.session;
    this.#execution = patch.execution;
    this.#serial = patch.serial;
  }
}
