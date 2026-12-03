import { NATIVE_RENDER3D_TYPES } from '../resource-validation/native-render3d.ts';
import {
  nativePhysicsTypes,
  type NativeScenePhysics,
} from './native-scene-physics.ts';
import { assertGameSdkProject } from './game-sdk-contract.ts';

/** Shared installed boundary, not an authoring registry or performance claim. */
export const NATIVE_BUILTIN_TYPES = Object.freeze([
  'core:metadata',
  'core:prefab-instance',
  'core:transform2d',
  'render:camera2d',
  'render:shape2d',
]);
export const NATIVE_3D_SPATIAL_TYPES = Object.freeze([
  'core:transform3d',
  'spatial:bounds3d',
]);
export function nativeBuiltinTypes(
  version?: string | null,
  physics?: NativeScenePhysics,
): readonly string[] {
  const base =
    version === 'game-project/7' ||
    version === 'game-project/8' ||
    (version === 'game-project/9' || version === 'game-project/10')
      ? [
          ...NATIVE_BUILTIN_TYPES,
          ...NATIVE_3D_SPATIAL_TYPES,
          ...NATIVE_RENDER3D_TYPES,
          ...((version === 'game-project/9' || version === 'game-project/10')
            ? [
                'render:point-light',
                'render:directional-light',
                'render:sprite2d',
                'render:mesh-lod',
                'render:burst3d',
                ...(version === 'game-project/10' ? ['render:reflection-probes', 'render:camera-exposure', 'render:exposure-zone', 'render:light-probes', 'render:day-night', 'render:night-light', 'render:weather', 'render:stream-cell', 'render:environment-visibility', 'render:spatial-lighting', 'render:camera-imaging', 'render:environment', 'render:particle-medium', 'render:mesh-variants', 'render:water-interaction'] : []),
              ]
            : []),
        ]
      : NATIVE_BUILTIN_TYPES;
  return physics ? [...base, ...nativePhysicsTypes(physics), ...(version==='game-project/10'&&physics.dimension==='3d'?['terrain:surface']:[])] : base;
}

/** The product has exactly one execution backend. Unsupported projects fail admission. */
export function usesNativeRuntime(root: string): true {
  assertGameSdkProject(root);
  return true;
}
