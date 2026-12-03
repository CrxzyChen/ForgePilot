import type { ModelRecipe, ModelTexturePreview } from '../../model/model-types.ts';
import { materialTextureIds } from '../../model/material-textures.ts';

/** Owns decoded bitmaps until the caller uploads them; cancelled work never survives. */
export async function loadModelTextures(
  materials: ModelRecipe['materials'],
  assets: Record<string, unknown>[],
  load: (id: string, sha256: string) => Promise<ModelTexturePreview>,
  signal: AbortSignal,
) {
  const textures = new Map<string, ImageBitmap>();
  const check = () => {
    if (signal.aborted) throw new Error('模型贴图载入已取消。');
  };
  let decodedBytes = 0;
  try {
    for (const id of materials.flatMap(materialTextureIds)) {
      if (!id || textures.has(id)) continue;
      check();
      const asset = assets.find((row) => row.id === id);
      if (
        !asset ||
        asset.kind !== 'image' ||
        asset.status !== 'ready' ||
        typeof asset.sha256 !== 'string'
      )
        throw new Error(`贴图资源不可用：${id}`);
      const preview = await load(id, asset.sha256);
      check();
      if (
        preview.resourceId !== id ||
        preview.sha256 !== asset.sha256 ||
        !['image/png', 'image/jpeg'].includes(preview.mimeType) ||
        !preview.dataUrl.startsWith(`data:${preview.mimeType};base64,`) ||
        !Number.isInteger(preview.width) ||
        !Number.isInteger(preview.height) ||
        preview.width < 1 ||
        preview.height < 1 ||
        preview.width > 4096 ||
        preview.height > 4096 ||
        preview.decodedBytes !== preview.width * preview.height * 4
      )
        throw new Error('贴图预览与资源版本不一致。');
      decodedBytes += preview.decodedBytes;
      if (decodedBytes > 256 * 1024 * 1024)
        throw new Error('贴图总解码大小超过 256 MiB。');
      const bytes = Uint8Array.from(atob(preview.dataUrl.split(',')[1]), (c) =>
        c.charCodeAt(0),
      );
      const digest = new Uint8Array(
        await crypto.subtle.digest('SHA-256', bytes),
      );
      if (
        Array.from(digest, (value) => value.toString(16).padStart(2, '0')).join(
          '',
        ) !== preview.sha256
      )
        throw new Error('贴图预览内容哈希不一致。');
      check();
      const bitmap = await createImageBitmap(
        new Blob([bytes], { type: preview.mimeType }),
        {
          premultiplyAlpha: 'none',
          colorSpaceConversion: 'none',
          imageOrientation: 'none',
        },
      );
      textures.set(id, bitmap);
      check();
      if (bitmap.width !== preview.width || bitmap.height !== preview.height)
        throw new Error('浏览器与原生贴图解码尺寸不一致。');
    }
    return textures;
  } catch (error) {
    for (const bitmap of textures.values()) bitmap.close();
    throw error;
  }
}
