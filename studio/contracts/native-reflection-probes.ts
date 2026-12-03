import descriptor from '../../schemas/native-reflection-probes-component.json' with { type: 'json' };
import type { RuntimeAssetReference } from './runtime-session-protocol.ts';
import type { NativeLightProbeResource } from './native-light-probes.ts';

export const NATIVE_REFLECTION_PROBES_DESCRIPTOR = descriptor;
export const REFLECTION_PROBES_LIMITS = Object.freeze({
  fileBytes: 8 * 1024 * 1024, probes: 4, dependencies: 128, contributors: 1024,
  resolution: 64, mipCount: 7, halfWords: 131064, payloadBytes: 262128,
});
export type NativeReflectionProbes = {
  version: 'native-reflection-probes/1'; resource: RuntimeAssetReference; intensity: number;
};
export type NativeReflectionProbeResource = {
  version: 'native-reflection-probes-resource/1'; bakerVersion: 'reflection-capture-gpu/1';
  source: NativeLightProbeResource['source']; resolution: 64; mipCount: 7; layout: 'mip-face-row-rgba16';
  probes: Array<{
    id: string; capturePosition: [number, number, number]; boxMin: [number, number, number];
    boxMax: [number, number, number]; blendDistance: number; intensity: number; rgba16: number[];
  }>;
};
