import type { Burst3D } from './native-burst3d.ts';
import type { NativeParticleMedium } from './native-particle-medium.ts';

/** Authored values only. Project bindings and executing event state are separate. */
export type EffectVec3 = { x: number; y: number; z: number };
export type EffectParticleLayer = {
  id: string;
  delayTicks: number;
  meshResourceId: string;
  offset: EffectVec3;
  rotation: EffectVec3;
  scale: EffectVec3;
  orientToNormal: boolean;
  burst: Burst3D;
  medium?: NativeParticleMedium;
};
export type EffectAudioCue = {
  id: string;
  delayTicks: number;
  clipResourceId: string;
  volume: number;
  referenceDistance: number;
  maximumDistance: number;
};
/** The existing render:point-light authoring fields, never a detached GPU light. */
export type EffectPointLight = {
  color: string;
  intensity: number;
  radius: number;
};
export type EffectLightCue = {
  id: string;
  delayTicks: number;
  durationTicks: number;
  offset: EffectVec3;
  light: EffectPointLight;
  intensityCurve: EffectVec3;
};
export type EffectSource = {
  version: 'effect-source/1';
  effectId: string;
  name: string;
  ticksPerSecond: 60;
  durationTicks: number;
  layers: EffectParticleLayer[];
  audio: EffectAudioCue[];
  lights: EffectLightCue[];
  preview: { sampleTicks: number[] };
};
export type EffectResourceDependency = { id: string; kind: 'mesh' | 'audio' };
export const EFFECT_SOURCE_LIMITS = {
  bytes: 256 * 1024,
  layers: 16,
  audio: 16,
  lights: 4,
  reservedParticles: 256,
  delayTicks: 600,
  durationTicks: 4200,
  samples: 4,
} as const;
