import { ProjectError } from '../contracts/project.ts';
import type { PrefabDocument } from '../contracts/scene-documents.ts';
import { compileNativeScenePhysics, type NativeScenePhysics } from './native-scene-physics.ts';
export function nativePhysicsPrefabSelection(
  value: unknown,
  physics?: NativeScenePhysics,
): 'native-physics-prefabs/1' | undefined {
  if (value === undefined) return undefined;
  if (value !== 'native-physics-prefabs/1' || !physics || ['native-scene-physics/3','native-scene-physics/4'].includes(physics.version))
    throw new ProjectError(
      'NATIVE_PHYSICS_PREFAB_SELECTION',
      'Physical prefabs require explicit native-physics-prefabs/1 and matching scene physics.',
    );
  return value;
}
/** Uses the same component compiler as the scene, from the already observed source bytes. */
export function compileNativePhysicsPrefab(
  prefab: PrefabDocument,
  physics: NativeScenePhysics,
) {
  const bodies = compileNativeScenePhysics(prefab, physics)!.physics.world
    .bodies;
  if (!bodies.length) return undefined;
  if (
    bodies.length > 256 ||
    !bodies.some((body) => body.id === prefab.rootObjectIds[0])
  )
    throw new ProjectError(
      'NATIVE_PHYSICS_PREFAB_INVALID',
      'Physical prefab root must own a body; at most 256 bodies.',
    );
  return bodies;
}
