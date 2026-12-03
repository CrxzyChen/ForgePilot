import type { Key } from './compiled-project.ts';
import type { Identity } from './session-data.ts';
import type { RuntimeAssetReference } from './runtime-session-protocol.ts';

/** Exact R16 DTO. A type declaration does not admit this version to a host. */
export type NativeAudioBindingsV2 = {
  version: 'native-audio-bindings/2';
  buses: Array<{ id: string; key: Key }>;
  listener: Key;
  voices: Array<{ id: string; key: Key; emitter: Key | null }>;
};

export type NativeAudioSourceV2 = Omit<NativeAudioBindingsV2, 'version'> & {
  version: 'native-audio-controls/2';
  clips: Array<{
    id: string;
    sha256: string;
    sample_rate: number;
    channels: number;
    frames: number;
    decodedBytes: number;
  }>;
};

export type NativeAudioBusV2 = {
  schemaVersion: 'native-audio-bus/1';
  busId: string;
  volume: number;
  muted: boolean;
};
export type NativeAudioPositionV2 = { x: number; y: number; z: number };
export type NativeAudioListenerV2 = {
  schemaVersion: 'native-audio-listener/1';
  position: NativeAudioPositionV2;
};
export type NativeAudioEmitterV2 = {
  schemaVersion: 'native-audio-emitter/1';
  position: NativeAudioPositionV2;
  referenceDistance: number;
  maximumDistance: number;
};

export type NativeAudioVoiceStateV2 = {
  schemaVersion: 'native-audio-voice/1';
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
export type NativeAudioVoiceRowV2 = {
  id: string;
  active: boolean;
  state: NativeAudioVoiceStateV2 | null;
};
export type NativeAudioBusRowV2 = {
  id: string;
  active: boolean;
  state: NativeAudioBusV2 | import('./native-audio-v3.ts').NativeAudioRoutingBus | null;
};
export type NativeAudioListenerRowV2 = {
  key: Key;
  active: boolean;
  state: NativeAudioListenerV2 | import('./native-audio-v3.ts').NativeAudioStereoListener | null;
};
export type NativeAudioEmitterRowV2 = {
  key: Key;
  active: boolean;
  state: NativeAudioEmitterV2 | null;
};
export type NativeAudioPayloadV2 = {
  version: 'native-audio-payload/2';
  source: NativeAudioSourceV2 | import('./native-audio-v3.ts').NativeAudioSourceV3 | import('./native-audio-v3.ts').NativeAudioSourceV4 | null;
  resources: RuntimeAssetReference[];
  voices: NativeAudioVoiceRowV2[];
  buses: NativeAudioBusRowV2[];
  listener: NativeAudioListenerRowV2 | null;
  emitters: NativeAudioEmitterRowV2[];
};
export type NativeAudioSnapshotV2 = Identity & {
  payload: NativeAudioPayloadV2;
};
export type NativeAudioPatchV2 = {
  version: 'native-worker-audio/2';
  session: string;
  execution: string;
  serial: number;
} & (
  | { reset: true; payload: NativeAudioPayloadV2 }
  | {
      reset: false;
      baseSerial: number;
      voices: NativeAudioVoiceRowV2[];
      buses: NativeAudioBusRowV2[];
      listener: NativeAudioListenerRowV2 | null;
      emitters: NativeAudioEmitterRowV2[];
    }
);
