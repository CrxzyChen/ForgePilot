import type {
  SceneDocument,
  SceneObjectDocument,
} from '../contracts/scene-documents.ts';
import type { AnimationMatrix } from '../contracts/animation-bindings.ts';
import type { NativeExposureZone } from '../contracts/native-camera-exposure.ts';
import { ProjectError } from '../contracts/project.ts';
import {
  animationPoseMatrix,
  multiplyAnimationMatrices,
} from '../engine-math/animation-math.ts';
import { quaternionFromEuler } from '../engine-math/scene-transforms.ts';
import { selectedExposureZone } from './native-camera-exposure.ts';

/** Cold source admission only. Preserve full affine ancestry; decomposed world
 * TRS would lose shear produced by rotated children of nonuniformly scaled parents. */
export function sceneExposureZones(
  scene: Pick<SceneDocument, 'objects'>,
): NativeExposureZone[] {
  const zones = scene.objects.filter((o) =>
    o.components.some((c) => c.type === 'render:exposure-zone'),
  );
  if (!zones.length) return [];
  const objects = new Map(scene.objects.map((o) => [o.id, o]));
  const matrices = new Map<string, AnimationMatrix>(),
    visiting = new Set<string>();
  function matrix(object: SceneObjectDocument): AnimationMatrix {
    const cached = matrices.get(object.id);
    if (cached) return cached;
    if (visiting.has(object.id))
      throw new ProjectError(
        'NATIVE_CAMERA_EXPOSURE_INVALID',
        'Cyclic exposure ancestry.',
      );
    visiting.add(object.id);
    const transforms = object.components.filter(
      (c) => c.type === 'core:transform3d',
    );
    if (transforms.length > 1)
      throw new ProjectError(
        'NATIVE_CAMERA_EXPOSURE_INVALID',
        'Duplicate exposure transform.',
      );
    const transform = transforms[0]?.enabled ? transforms[0].data : undefined;
    function vec(key: string, fallback: number): [number, number, number] {
      if (!transform) return [fallback, fallback, fallback];
      const v = transform[key] as Record<string, unknown>;
      if (
        !v ||
        ['x', 'y', 'z'].some(
          (k) =>
            typeof v[k] !== 'number' ||
            !Number.isFinite(v[k]) ||
            !Number.isFinite(Math.fround(v[k])),
        )
      )
        throw new ProjectError(
          'NATIVE_CAMERA_EXPOSURE_INVALID',
          'Invalid exposure transform.',
        );
      return [v.x as number, v.y as number, v.z as number];
    }
    const rotation = vec('rotation', 0);
    const local = animationPoseMatrix({
      translation: vec('position', 0),
      rotation: [
        ...quaternionFromEuler({
          x: rotation[0],
          y: rotation[1],
          z: rotation[2],
        }),
      ],
      scale: vec('scale', 1),
    });
    const parent = object.parentId ? objects.get(object.parentId) : undefined;
    if (object.parentId && !parent)
      throw new ProjectError(
        'NATIVE_CAMERA_EXPOSURE_INVALID',
        'Missing exposure ancestor.',
      );
    const world = parent
      ? multiplyAnimationMatrices(matrix(parent), local)
      : local;
    visiting.delete(object.id);
    matrices.set(object.id, world);
    return world;
  }
  return zones
    .flatMap((object) => {
      const row = selectedExposureZone(object, matrix(object), object.id);
      return row ? [row] : [];
    })
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}
