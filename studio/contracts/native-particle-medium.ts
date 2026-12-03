import descriptor from '../../schemas/native-particle-medium-component.json' with {type:'json'};
export const NATIVE_PARTICLE_MEDIUM_DESCRIPTOR = descriptor;
export type NativeParticleMedium = {
  version: 'native-particle-medium/1';
  softDistance: number;
  density: number;
  lighting: 'unlit' | 'smoke';
  scattering: number;
};
