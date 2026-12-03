import type { SceneObjectDocument } from '../contracts/scene-documents.ts';
import type { NativeAffine3D } from '../contracts/session-data.ts';
import { ProjectError } from '../contracts/project.ts';
import { parseNativeRenderLight } from './native-render-policy.ts';

export const NATIVE_DIRECTIONAL_LIGHT_TYPE = 'render:directional-light';
export function selectedDirectionalLight(
  component: SceneObjectDocument['components'][number],
  matrix: NativeAffine3D,
) {
  const value = component.data;
  if (
    Object.keys(value).length !== 5 ||
    Object.keys(value).some(
      (key) =>
        ![
          'color',
          'intensity',
          'ambientIntensity',
          'direction',
          'shadowEnabled',
        ].includes(key),
    ) ||
    typeof value.shadowEnabled !== 'boolean'
  )
    throw new ProjectError(
      'NATIVE_RENDER_POLICY_INVALID',
      'Directional fields must match the five selected engine fields.',
    );
  const direction = value.direction;
  if (
    !direction ||
    typeof direction !== 'object' ||
    Array.isArray(direction) ||
    Object.keys(direction).length !== 3 ||
    !['x', 'y', 'z'].every((key) => Object.hasOwn(direction, key))
  )
    throw new ProjectError(
      'NATIVE_RENDER_POLICY_INVALID',
      'Directional vector requires exactly x/y/z.',
    );
  const vector = ['x', 'y', 'z'].map(
    (key) => (direction as Record<string, unknown>)[key],
  );
  if (
    vector.some(
      (n) =>
        typeof n !== 'number' ||
        !Number.isFinite(n) ||
        Math.abs(n) > 100 ||
        !Number.isFinite(Math.fround(n)),
    )
  )
    throw new ProjectError(
      'NATIVE_RENDER_POLICY_INVALID',
      'Directional coordinates exceed bounded GPU values.',
    );
  const parsed = parseNativeRenderLight(
    component.id,
    'native:validation',
    {
      kind: 'directional',
      color: value.color,
      intensity: value.intensity,
      ambientIntensity: value.ambientIntensity,
      direction: vector,
      shadow: value.shadowEnabled
        ? { resolution: 1024, near: 0.1, far: 100, bias: 0.001, pcfKernel: 3 }
        : null,
    },
    matrix,
  );
  if (parsed.kind !== 'directional' || parsed.color[3] !== 1)
    throw new ProjectError(
      'NATIVE_RENDER_POLICY_INVALID',
      'Directional light requires opaque color.',
    );
  return parsed;
}
