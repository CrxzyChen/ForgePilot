import type { NativeAudioSourceV2, NativeAudioBindingsV2, NativeAudioPositionV2 } from './native-audio-v2.ts';
export type NativeAudioSourceV3 = Omit<NativeAudioSourceV2,'version'> & {version:'native-audio-controls/3'};
export type NativeAudioBindingsV3 = Omit<NativeAudioBindingsV2,'version'> & {version:'native-audio-bindings/3'};
export type NativeAudioRoutingBus = {schemaVersion:'native-audio-bus/2';busId:string;volume:number;muted:boolean;solo:boolean;bypass:boolean;send:string;sendGain:number;filterEnabled:boolean;cutoffHz:number};
export type NativeAudioStereoListener = {schemaVersion:'native-audio-listener/2';position:NativeAudioPositionV2;right:NativeAudioPositionV2;spatialModel:'equal-power-stereo'};

/** Explicit compact-room-binaural/1 profile; identical bounded component intents. */
export type NativeAudioSourceV4 = Omit<NativeAudioSourceV3,'version'> & {version:'native-audio-controls/4'};
