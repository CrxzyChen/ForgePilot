import descriptor from '../../schemas/native-light-probes-component.json' with { type: 'json' };
import type { RuntimeAssetReference } from './runtime-session-protocol.ts';

export const NATIVE_LIGHT_PROBES_DESCRIPTOR = descriptor;
export const LIGHT_PROBES_LIMITS = Object.freeze({
  fileBytes: 4 * 1024 * 1024, probes: 512, dependencies: 128, contributors: 1024,
});
export type NativeLightProbes = {
  version: 'native-light-probes/1';
  resource: RuntimeAssetReference;
  intensity: number;
};
export type NativeLightProbeResource = {
  version: 'native-light-probes-resource/1';
  bakerVersion: 'light-probes-cpu/1';
  source: {
    contributors: Array<{ id: string; signature: string }>;
    lightingHash: string;
    dependencies: RuntimeAssetReference[];
  };
  grid: { origin: [number, number, number]; spacing: [number, number, number]; counts: [number, number, number] };
  coefficients: Array<Array<[number, number, number]>>;
  visibility: { resolution: 8; range: number; moments: Array<Array<[number, number]>> };
  valid: boolean[];
};
