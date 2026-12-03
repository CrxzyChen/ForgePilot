import type { RuntimeRenderSnapshot, RuntimeDrawableProjection } from '../../contracts/runtime-session-protocol.ts';
import { nativeMeshLodResources } from '../../resource-validation/native-mesh-lod-resources.ts';
import { conservativeFrustumVisible } from '../../engine-math/conservative-frustum.ts';
import { directionalShadowFrame } from '../../engine-math/model-shadow-frame.ts';
import { directionalShadowSettings } from '../../resource-validation/model-shadow-settings.ts';
import { viewportCamera, drawableModelMatrix, multiply, type ViewportNavigation } from './viewport-camera.ts';
import { resourcePreviewKey, type ModelResourceDemand } from './model-resource-loader.ts';

/** Static editor demand uses the exact drawing camera and validated local bounds.
 * Deformed/LOD objects and unknown geometry stay conservative, never unit boxes. */
export function sceneModelDemand(snapshot: RuntimeRenderSnapshot, navigation: ViewportNavigation,
  width: number, height: number, selected: ReadonlySet<string>): ModelResourceDemand {
  const { viewProjection } = viewportCamera(snapshot, width, height, navigation);
  const lights = snapshot.payload.lights.filter(light => light.kind === 'directional');
  if (lights.length > 1 || snapshot.payload.lights.some(light => light.kind !== 'directional' && light.shadow !== undefined))
    throw Error('Only one directional light may cast shadows.');
  const settings = directionalShadowSettings(lights[0]?.shadow);
  const shadow = settings ? new Float32Array(directionalShadowFrame({ ...settings,
    direction: lights[0]?.direction ?? [0.35, -1, 0.25] }).matrix) : undefined;
  const draws = new Map<string, RuntimeDrawableProjection[]>();
  for (const drawable of snapshot.payload.drawables) {
    if (!drawable.visible || !drawable.asset) continue;
    for (const asset of nativeMeshLodResources(drawable)) {
      const key = resourcePreviewKey({ resourceId: asset.id, expectedArtifactHash: asset.derivedHash ?? asset.sourceHash });
      const group = draws.get(key) ?? []; group.push(drawable); draws.set(key, group);
    }
  }
  return (target, metadata) => {
    if (!metadata.bounds) return true;
    const group = draws.get(resourcePreviewKey(target));
    if (!group) return true;
    for (const drawable of group) {
      if (selected.has(drawable.objectId) || drawable.animation || drawable.morph || drawable.resourceLod ||
        drawable.space !== '3d' || !drawable.transform3d) return true;
      const matrix = drawableModelMatrix(drawable);
      if (conservativeFrustumVisible(metadata.bounds, multiply(viewProjection, matrix), 'minus-one-to-one', metadata.outline) ||
        shadow && conservativeFrustumVisible(metadata.bounds, multiply(shadow, matrix), 'minus-one-to-one')) return true;
    }
    return false;
  };
}
