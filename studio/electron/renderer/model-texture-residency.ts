import type { ModelResourcePreview } from '../model-import-preview-requests.ts';
import type { ModelTextureColorSpace } from './model-texture-upload.ts';

type Draw = ModelResourcePreview['preview']['draw'];
/** Exact sampler/role ownership shared by model upload and its GPU preflight. */
export function modelTextureResidency(draw: Draw) {
  const declared = new Map(draw.textures.map(texture => [texture.resourceId, texture]));
  const needed = new Map<string, Draw['textures'][number] & { key: string; colorSpace: ModelTextureColorSpace }>();
  const add = (resourceId: string | undefined, colorSpace: ModelTextureColorSpace) => {
    if (resourceId === undefined) return;
    const texture = declared.get(resourceId);
    if (!texture) throw Error('模型材质引用缺少贴图绑定。');
    const key = colorSpace === 'srgb' ? resourceId : JSON.stringify(['linear', resourceId]);
    if (!needed.has(key)) needed.set(key, { ...texture, key, colorSpace });
  };
  for (const material of draw.geometry.materials) {
    add(material.baseColorTexture?.resourceId, 'srgb');
    add(material.emissiveTexture?.resourceId, 'srgb');
    add(material.normalTexture?.resourceId, 'linear');
    add(material.metallicRoughnessTexture?.resourceId, 'linear');
    add(material.occlusionTexture?.resourceId, 'linear');
  }
  return [...needed.values()];
}
