import descriptor from '../../schemas/native-spatial-lighting-component.json' with { type: 'json' };
export const NATIVE_SPATIAL_LIGHTING_DESCRIPTOR = descriptor;
export type SpatialLighting = Readonly<{
  version: 'native-spatial-lighting/1';
  radius: number;
  occlusionStrength: number;
  indirectStrength: number;
}>;
