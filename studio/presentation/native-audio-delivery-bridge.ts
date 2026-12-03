import type {
  NativeAudioDeliverySnapshot,
  NativeAudioDeliveryPatch,
} from '../contracts/native-audio-delivery.ts';
import { isAudioSnapshotV2 } from '../contracts/native-audio-delivery.ts';
import type {
  NativeAudioSnapshot,
  Identity,
} from '../contracts/session-data.ts';
import {
  NativeAudioEncoder,
  NativeAudioDecoder,
} from './native-audio-bridge.ts';
import {
  NativeAudioEncoderV2,
  NativeAudioDecoderV2,
} from './native-audio-bridge-v2.ts';
import { rejectAudioV2 } from '../resource-validation/native-audio-delivery-v2.ts';

/** Explicit family dispatch at the owning Worker boundary. */
export class NativeAudioDeliveryEncoder {
  #v1 = new NativeAudioEncoder();
  #v2 = new NativeAudioEncoderV2();
  #family: 1 | 2 | undefined;
  get work() {
    return this.#family === 2 ? this.#v2.work : this.#v1.work;
  }
  encode(
    snapshot: NativeAudioDeliverySnapshot | undefined,
  ): NativeAudioDeliveryPatch | null | undefined {
    if (!snapshot) {
      const had = this.#family !== undefined;
      this.#family = undefined;
      this.#v1 = new NativeAudioEncoder();
      this.#v2.clear();
      return had ? null : undefined;
    }
    if (isAudioSnapshotV2(snapshot)) {
      const next = this.#family === 2 ? this.#v2 : new NativeAudioEncoderV2();
      const patch = next.encode(snapshot);
      if (this.#family !== 2) this.#v1 = new NativeAudioEncoder();
      this.#v2 = next;
      this.#family = 2;
      return patch;
    }
    const next = this.#family === 1 ? this.#v1 : new NativeAudioEncoder();
    const patch = next.encode(snapshot as NativeAudioSnapshot);
    if (this.#family !== 1) this.#v2.clear();
    this.#v1 = next;
    this.#family = 1;
    return patch;
  }
}

export class NativeAudioDeliveryDecoder {
  #v1 = new NativeAudioDecoder();
  #v2 = new NativeAudioDecoderV2();
  #family: 1 | 2 | undefined;
  get payload() {
    return this.#family === 2 ? this.#v2.snapshot?.payload : this.#v1.payload;
  }
  clear() {
    this.#family = undefined;
    this.#v1.clear();
    this.#v2.clear();
  }
  apply(
    patch: NativeAudioDeliveryPatch | null | undefined,
    identity: Identity,
  ) {
    if (patch === null) {
      this.clear();
      return;
    }
    const current = {
      session: identity.session,
      revision: identity.revision,
      tick: identity.tick,
    };
    const version =
      patch === undefined
        ? undefined
        : Object.getOwnPropertyDescriptor(patch, 'version');
    if (
      patch !== undefined &&
      (!version?.enumerable || !Object.hasOwn(version, 'value'))
    )
      rejectAudioV2('worker version data field');
    const family =
      patch === undefined
        ? this.#family
        : version!.value === 'native-worker-audio/2'
          ? 2
          : version!.value === 'native-worker-audio/1'
            ? 1
            : rejectAudioV2('unsupported worker family');
    if (family === 2) {
      const next = this.#family === 2 ? this.#v2 : new NativeAudioDecoderV2();
      next.apply(patch, current);
      if (this.#family !== 2) this.#v1.clear();
      this.#v2 = next;
      this.#family = 2;
    } else {
      if (
        patch &&
        Object.getOwnPropertyDescriptor(patch, 'reset')?.value === true
      ) {
        const payload = Object.getOwnPropertyDescriptor(
          patch,
          'payload',
        )?.value;
        const source =
          payload && Object.getOwnPropertyDescriptor(payload, 'source')?.value;
        if (
          payload &&
          (Object.hasOwn(payload, 'version') ||
            (source &&
              Object.getOwnPropertyDescriptor(source, 'version')?.value ===
                'native-audio-controls/2'))
        )
          rejectAudioV2('audio2 payload requires worker2');
      }
      const next = this.#family === 1 ? this.#v1 : new NativeAudioDecoder();
      next.apply(patch as Parameters<NativeAudioDecoder['apply']>[0], current);
      if (this.#family !== 1) this.#v2.clear();
      this.#v1 = next;
      this.#family = family;
    }
  }
}
