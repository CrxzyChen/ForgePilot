import type { RuntimeDrawableProjection } from '../../contracts/runtime-session-protocol.ts';
import { nativeMeshLodResources } from '../../resource-validation/native-mesh-lod-resources.ts';
import { materialTextureResidencyKey } from './viewport-resource-budget.ts';

// Transaction-local inventories. Keep collection separate so the renderer's
// validation and resource release stages retain their original ordering.
export function retainedObjResources(drawables: readonly RuntimeDrawableProjection[]): Set<string> {
  const retained = new Set<string>();
  for (const drawable of drawables) {
    if (!drawable.visible) continue;
    for (const asset of nativeMeshLodResources(drawable)) {
      if (asset.projectPath.toLowerCase().endsWith('.obj'))
        retained.add(`${asset.projectPath}@${asset.derivedHash ?? asset.sourceHash}`);
    }
  }
  return retained;
}

export function retainedTextureResources(
  drawables: readonly RuntimeDrawableProjection[],
  assetSources: Readonly<Record<string, string>>,
): Set<string> {
  const retained = new Set<string>();
  for (const drawable of drawables) {
    if (!drawable.visible || drawable.space !== '3d' || !drawable.transform3d) continue;
    const texture = drawable.texture;
    if (texture !== undefined)
      retained.add(materialTextureResidencyKey(texture.projectPath,
        drawable.asset?.projectPath.toLowerCase().endsWith('.glb') ?? false,
        assetSources[texture.projectPath], false));
    const normal = drawable.materialBinding?.normalTexture;
    if (normal !== undefined)
      retained.add(materialTextureResidencyKey(normal.projectPath,
        drawable.asset?.projectPath.toLowerCase().endsWith('.glb') ?? false,
        assetSources[normal.projectPath], true));
    const roughness = drawable.materialBinding?.metallicRoughnessTexture;
    if (roughness !== undefined)
      retained.add(materialTextureResidencyKey(roughness.projectPath,
        drawable.asset?.projectPath.toLowerCase().endsWith('.glb') ?? false,
        assetSources[roughness.projectPath], true));
  }
  return retained;
}

export function retainedAnimationInstances(drawables: readonly RuntimeDrawableProjection[]): Set<string> {
  const retained = new Set<string>();
  for (const drawable of drawables)
    if (drawable.visible && drawable.animation) retained.add(drawable.id);
  return retained;
}
