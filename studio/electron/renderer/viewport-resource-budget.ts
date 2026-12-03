import type { RuntimeDrawableProjection } from '../../contracts/runtime-session-protocol.ts';
import {materialImageComplete,materialImageWidth,materialImageHeight,type WebGlImageDimensions} from './webgl-surface.ts';
import {
  modelResourceUsage,
  type ResourceLoadState,
} from './model-resource-loader.ts';

export const viewportResourceGpuBudget = 384 * 1024 * 1024;
export const materialTextureResidencyKey = (
  path: string,
  gltfUv: boolean,
  source?: string,
  linearData = false,
) =>
  JSON.stringify([
    source?.startsWith('blob:') ? source : path,
    gltfUv,
    ...(linearData ? ['linear-data'] : []),
  ]);

/** Conservative GLB mesh/embedded texture plus object texture upload estimate.
 * This is a per-view resource budget, not a measurement of total GPU memory. */
export function assertViewportResourceBudget(
  resources: readonly ResourceLoadState[],
  drawables: readonly RuntimeDrawableProjection[],
  images: ReadonlyMap<string, WebGlImageDimensions>,
  sources: Readonly<Record<string, string>> = {},
): number {
  let bytes = 0;
  const models = new Set<string>();
  const textures = new Set<string>();
  const add = (value: number, reference: string) => {
    if (
      !Number.isSafeInteger(value) ||
      value < 0 ||
      !Number.isSafeInteger(bytes + value)
    )
      throw new Error(`VIEWPORT_RESOURCE_BUDGET_INVALID: ${reference}`);
    bytes += value;
    if (bytes > viewportResourceGpuBudget)
      throw new Error(
        `VIEWPORT_RESOURCE_BUDGET_EXCEEDED: ${reference}；模型与覆盖贴图合计超过 384 MiB 预览预算。请减少可见资源或贴图尺寸。`,
      );
  };
  for (const resource of resources) {
    if (
      resource.status !== 'ready' ||
      !resource.data ||
      models.has(resource.key)
    )
      continue;
    models.add(resource.key);
    add(modelResourceUsage(resource.data, resource.textureMaxSide).gpu, resource.resourceId);
  }
  for (const drawable of drawables) {
    if (!drawable.visible || drawable.space !== '3d' || !drawable.transform3d)
      continue;
    for (const [reference, linearData] of [
      [drawable.texture, false],
      [drawable.materialBinding?.normalTexture, true],
      [drawable.materialBinding?.metallicRoughnessTexture, true],
    ] as const) {
      if (!reference) continue;
      const path = reference.projectPath;
      // The same image with legacy UV/mipmapping and GLB sampling has two GPU bindings.
      const key = materialTextureResidencyKey(
        path,
        drawable.asset?.projectPath.toLowerCase().endsWith('.glb') ?? false,
        sources[path],
        linearData,
      );
      if (textures.has(key)) continue;
      const image = images.get(path);
      if (
        !image || !materialImageComplete(image) ||
        materialImageWidth(image) <= 0 ||
        materialImageHeight(image) <= 0
      )
        continue;
      textures.add(key);
      add(
        materialImageWidth(image) * materialImageHeight(image) * (linearData ? 4 : 8),
        reference.id,
      );
    }
  }
  return bytes;
}
