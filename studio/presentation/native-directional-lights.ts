import { selectedReflectionProbes } from '../resource-validation/native-reflection-probes.ts';
import {selectedEnvironment} from '../resource-validation/native-environment.ts';
import { selectedLightProbes } from '../resource-validation/native-light-probes.ts';
import type {RuntimeAssetReference} from '../contracts/runtime-session-protocol.ts';
import type { SceneObjectDocument } from '../contracts/scene-documents.ts';
import type { NativeAffine3D } from '../contracts/session-data.ts';
import type {
  RuntimeDirectionalLightProjection,
  RuntimeLightProjection,
} from '../contracts/runtime-session-protocol.ts';
import { ProjectError } from '../contracts/project.ts';
import {
  selectedDirectionalLight,
  NATIVE_DIRECTIONAL_LIGHT_TYPE,
} from '../resource-validation/native-directional-light-policy.ts';
import { selectedDirectionalShadow } from '../engine-math/selected-directional-shadow.ts';
export { NATIVE_DIRECTIONAL_LIGHT_TYPE };

export function nativeDirectionalLights(
  object: SceneObjectDocument,
  matrix: NativeAffine3D | undefined | null,
  semantic: (object: string, component: string) => `render:${string}`,
  resources: ReadonlyMap<string,RuntimeAssetReference> = new Map(),
): RuntimeDirectionalLightProjection[] {
  const components = object.components.filter(
    (c) => c.type === NATIVE_DIRECTIONAL_LIGHT_TYPE,
  );
  if (components.length > 1)
    throw new ProjectError(
      'NATIVE_RENDER_LIGHT_UNSUPPORTED',
      'Duplicate directional component on one object.',
    );
  const component = components[0];
  const environment=selectedEnvironment(object,resources);
  const lightProbes=selectedLightProbes(object,resources);
  const reflectionProbes=selectedReflectionProbes(object,resources);
  if (
    !component?.enabled ||
    object.visible === false ||
    object.enabled === false
  )
    return [];
  if (!matrix)
    throw new ProjectError(
      'NATIVE_RENDER_POLICY_INVALID',
      'Directional light needs a committed native3D affine.',
    );
  const parsed = selectedDirectionalLight(component, matrix);
  return [
    {
      id: semantic(object.id, component.id),
      objectId: object.id as `${string}:${string}`,
      kind: 'directional',
      ...(environment ? {environment}:{}),
      ...(lightProbes ? {lightProbes}:{}),
      ...(reflectionProbes ? {reflectionProbes}:{}),
      direction: parsed.direction.map((n) =>
        Number(n.toFixed(12)),
      ) as unknown as RuntimeDirectionalLightProjection['direction'],
      color: parsed.color,
      intensity: parsed.intensity,
      ambientIntensity: parsed.ambientIntensity,
      ...(parsed.shadow
        ? { shadow: selectedDirectionalShadow(matrix.slice(9)) }
        : {}),
    },
  ];
}

/** Selected-source catalog validation; old point-only/private consumers stay distinct. */
export function validateSelectedLightCatalog(
  rows: readonly RuntimeLightProjection[],
) {
  let points = 0,
    directional = 0;
  const ids = new Set<string>();
  for (const row of rows) {
    if (ids.has(row.id))
      throw new ProjectError(
        'NATIVE_RENDER_POLICY_INVALID',
        'Duplicate selected light identity.',
      );
    ids.add(row.id);
    if (row.kind === 'point') points++;
    else if (row.kind === 'directional') directional++;
    else
      throw new ProjectError(
        'NATIVE_RENDER_POLICY_INVALID',
        'Unknown selected light kind.',
      );
  }
  if (points > 4 || directional > 1)
    throw new ProjectError(
      'NATIVE_RENDER_LIGHT_BUDGET',
      'At most four points and one directional light.',
    );
}
