import exposure from '../../schemas/native-camera-exposure-component.json' with { type: 'json' };
import zone from '../../schemas/native-exposure-zone-component.json' with { type: 'json' };
export const NATIVE_CAMERA_EXPOSURE_DESCRIPTOR = exposure;
export const NATIVE_EXPOSURE_ZONE_DESCRIPTOR = zone;
export type NativeAutoExposure = {
  version: 'native-camera-exposure/1'; minEV: number; maxEV: number; compensationEV: number;
  keyValue: number; brightenHalfLifeSeconds: number; darkenHalfLifeSeconds: number;
  lowPercentile: number; highPercentile: number;
};
export type NativeExposureZone = {
  id: string; worldToLocal: number[]; halfExtents: [number, number, number];
  blendDistance: number; priority: number; minEV: number; maxEV: number; compensationEV: number;
};
export type NativeCameraExposure = {
  version: 'native-camera-imaging/2'; toneMapping: 'linear' | 'reinhard';
  autoExposure: NativeAutoExposure; zones: NativeExposureZone[];
};
