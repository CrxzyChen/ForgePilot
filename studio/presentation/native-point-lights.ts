import { selectedBurst3D } from '../resource-validation/native-burst3d.ts';
import type { SceneObjectDocument } from '../contracts/scene-documents.ts';
import type { NativeAffine3D } from '../contracts/session-data.ts';
import type { RuntimePointLightProjection } from '../contracts/runtime-session-protocol.ts';
import { ProjectError } from '../contracts/project.ts';
import { parseNativeRenderLight } from '../resource-validation/native-render-policy.ts';

export const NATIVE_POINT_LIGHT_TYPE = 'render:point-light';
/** Internal selected adapter; no source admission, editor registration or VM access. */
export function nativePointLights(
  object: SceneObjectDocument,
  matrix: NativeAffine3D | undefined | null,
  semantic: (object: string, component: string) => `render:${string}`,
): RuntimePointLightProjection[] {
  const entries = object.components.filter(c => c.type === NATIVE_POINT_LIGHT_TYPE && c.enabled);
  if (entries.length > 1) throw new ProjectError('NATIVE_RENDER_LIGHT_UNSUPPORTED', 'Duplicate point component on one object.');
  if (!entries.length || object.visible === false || object.enabled === false) return [];
  if (!matrix) throw new ProjectError('NATIVE_RENDER_POLICY_INVALID', 'Point light needs a committed native3D world transform.');
  const component = entries[0]!;
  if (Object.keys(component.data).length !== 3 || Object.keys(component.data).some(key => !['color', 'intensity', 'radius'].includes(key)))
    throw new ProjectError('NATIVE_RENDER_POLICY_INVALID', 'Point light requires exactly color/intensity/radius.');
  const parsed = parseNativeRenderLight(semantic(object.id, component.id), object.id,
    { ...component.data, kind: 'point', ambientIntensity: 0 }, matrix);
  if (parsed.kind !== 'point') throw new ProjectError('NATIVE_RENDER_POLICY_INVALID', 'Expected a selected point light.');
  const burst=selectedBurst3D(object);
  return [{ ...(burst ? {burst} : {}), id: parsed.id as `render:${string}`, objectId: object.id as `${string}:${string}`, kind: 'point',
    position: parsed.position, radius: parsed.radius, color: parsed.color, intensity: parsed.intensity, ambientIntensity: 0 }];
}
