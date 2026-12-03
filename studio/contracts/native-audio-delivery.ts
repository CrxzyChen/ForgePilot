import type { NativeAudioPayload, NativeAudioPatch } from './session-data.ts';
import type { Identity } from './session-data.ts';
import type {
  NativeAudioPayloadV2,
  NativeAudioPatchV2,
  NativeAudioSnapshotV2,
} from './native-audio-v2.ts';

/** Selected delivery family; version discrimination is not semantic admission. */
export type NativeAudioDeliveryPayload =
  | NativeAudioPayload
  | NativeAudioPayloadV2;
export type NativeAudioDeliverySnapshot = Identity & {
  payload: NativeAudioDeliveryPayload;
};
export type NativeAudioDeliveryPatch = NativeAudioPatch | NativeAudioPatchV2;
export function isAudioSnapshotV2(
  snapshot: NativeAudioDeliverySnapshot,
): snapshot is NativeAudioSnapshotV2 {
  return (
    'version' in snapshot.payload &&
    snapshot.payload.version === 'native-audio-payload/2'
  );
}
