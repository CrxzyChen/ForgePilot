import type { ModelImportPreview } from '../model-import-preview-requests.ts';
import { texturePreviewSize, type ModelTexturePreviewMaxSide } from './model-texture-preview.ts';

type Input = Pick<ModelImportPreview, 'images'> &
  Pick<ModelImportPreview['draw'], 'textures'>;

/** Decode each image once; sampler-specific draw bindings share the bitmap until upload. */
export async function loadImportedModelTextures(
  input: Input,
  signal: AbortSignal,
  maxSide?: ModelTexturePreviewMaxSide,
) {
  const bitmaps = new Map<string, ImageBitmap>();
  let sourceBitmap: ImageBitmap | undefined;
  const check = () => {
    if (signal.aborted) throw new Error('导入模型贴图载入已取消。');
  };
  const close = () => {
    sourceBitmap?.close();
    sourceBitmap = undefined;
    for (const bitmap of bitmaps.values()) bitmap.close();
  };
  try {
    check();
    texturePreviewSize({ width: 1, height: 1 }, maxSide);
    const expected = new Set(
      input.textures.map((texture) => texture.imageHash),
    );
    if (
      input.images.length !== expected.size ||
      input.images.length > 256 ||
      input.textures.length > 16
    )
      throw new Error('导入贴图载荷与绑定不一致。');
    const unique = new Set<string>();
    let encoded = 0,
      decoded = 0;
    for (const image of input.images) {
      if (
        unique.has(image.sha256) ||
        !expected.has(image.sha256) ||
        !/^[a-f0-9]{64}$/u.test(image.sha256) ||
        !['image/png', 'image/jpeg'].includes(image.mimeType) ||
        !(image.bytes instanceof Uint8Array) ||
        !Number.isInteger(image.width) ||
        !Number.isInteger(image.height) ||
        image.width < 1 ||
        image.height < 1 ||
        image.width > 4096 ||
        image.height > 4096 ||
        image.decodedBytes !== image.width * image.height * 4
      )
        throw new Error('导入贴图元数据无效。');
      unique.add(image.sha256);
      encoded += image.bytes.byteLength;
      decoded += image.decodedBytes;
      if (encoded > 128 * 1024 * 1024 || decoded > 256 * 1024 * 1024)
        throw new Error('导入贴图超过内存预算。');
    }
    for (const image of input.images) {
      check();
      const bytes = new Uint8Array(image.bytes);
      const digest = new Uint8Array(
        await crypto.subtle.digest('SHA-256', bytes),
      );
      if (
        Array.from(digest, (v) => v.toString(16).padStart(2, '0')).join('') !==
        image.sha256
      )
        throw new Error('导入贴图内容哈希不一致。');
      check();
      sourceBitmap = await createImageBitmap(
        new Blob([bytes], { type: image.mimeType }),
        {
          premultiplyAlpha: 'none',
          colorSpaceConversion: 'none',
          imageOrientation: 'none',
        },
      );
      check();
      if (sourceBitmap.width !== image.width || sourceBitmap.height !== image.height)
        throw new Error('浏览器与原生导入贴图解码尺寸不一致。');
      const size = texturePreviewSize(image, maxSide);
      if (size.width === sourceBitmap.width && size.height === sourceBitmap.height) {
        bitmaps.set(image.sha256, sourceBitmap);
        sourceBitmap = undefined;
      } else {
        const preview = await createImageBitmap(sourceBitmap, {
          resizeWidth: size.width, resizeHeight: size.height, resizeQuality: 'high',
          premultiplyAlpha: 'none', colorSpaceConversion: 'none', imageOrientation: 'none',
        });
        bitmaps.set(image.sha256, preview);
        sourceBitmap.close();
        sourceBitmap = undefined;
        check();
        if (preview.width !== size.width || preview.height !== size.height)
          throw Error('编辑贴图预览尺寸不一致。');
      }
    }
    const bindings = new Map<string, ImageBitmap>();
    for (const texture of input.textures) {
      if (bindings.has(texture.resourceId))
        throw new Error('重复的导入贴图绑定。');
      const bitmap = bitmaps.get(texture.imageHash);
      if (!bitmap) throw new Error('缺少导入贴图。');
      bindings.set(texture.resourceId, bitmap);
    }
    return { bindings, close };
  } catch (error) {
    close();
    throw error;
  }
}
