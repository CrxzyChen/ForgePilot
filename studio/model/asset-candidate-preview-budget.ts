import type { AssetCandidateModelPreview } from '../contracts/asset-candidate-preview.ts';

/** Candidate-animation resident asset memory, including the existing draw streams and texture roles.
 * Static preview limits remain unchanged. Window-sized render targets are owned by the viewport.
 */
export function assertAssetCandidateAnimationBudget(model: AssetCandidateModelPreview['model']) {
  if (!model.animation) return 0;
  const { draw, images, animation } = model;
  const fail = (): never => { throw Error('ASSET_CANDIDATE_MODEL_SIZE_INVALID: 候选动画资源超过 128 MiB GPU 预算或计账无效。'); };
  let bytes = 4; // Renderer-owned white fallback texture.
  const add = (size: number) => {
    if (!Number.isSafeInteger(size) || size < 0) return fail();
    bytes += size;
    if (!Number.isSafeInteger(bytes) || bytes > 128 * 1024 * 1024) return fail();
  };
  const materialById = new Map(draw.geometry.materials.map(material => [material.id, material]));
  for (const mesh of draw.geometry.meshes) {
    const material = materialById.get(mesh.materialId);
    if (!material) return fail();
    add(mesh.indices.length * (44 + (material.normalTexture ? 16 : 0)));
  }
  for (const part of animation.parts) {
    if (part.kind === 'skin') add(part.vertexBytes.byteLength + part.vertexCount * 64 + part.boneIds.length * 64);
  }
  const textureById = new Map(draw.textures.map(texture => [texture.resourceId, texture]));
  const imageByHash = new Map(images.map(image => [image.sha256, image]));
  const charged = new Set<string>();
  for (const material of draw.geometry.materials) {
    for (const [role, reference] of [
      ['srgb', material.baseColorTexture], ['srgb', material.emissiveTexture],
      ['linear', material.normalTexture], ['linear', material.metallicRoughnessTexture], ['linear', material.occlusionTexture],
    ] as const) {
      if (!reference) continue;
      const key = JSON.stringify([role, reference.resourceId]);
      if (charged.has(key)) continue;
      charged.add(key);
      const texture = textureById.get(reference.resourceId), image = texture && imageByHash.get(texture.imageHash);
      if (!texture || !image || !Number.isSafeInteger(image.width) || !Number.isSafeInteger(image.height)
        || image.width < 1 || image.height < 1 || image.width > 4096 || image.height > 4096) return fail();
      const mipmapped = texture.sampler.minFilter !== null && [9984, 9985, 9986, 9987].includes(texture.sampler.minFilter);
      let width = image.width, height = image.height;
      for (;;) {
        add(width * height * 4);
        if (!mipmapped || (width === 1 && height === 1)) break;
        width = Math.max(1, Math.floor(width / 2)); height = Math.max(1, Math.floor(height / 2));
      }
    }
  }
  return bytes;
}
