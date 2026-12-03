/** Editor-local derived resolution. The source metadata and asset hash never change. */
export type ModelTexturePreviewMaxSide = 1024;

export function texturePreviewSize(
  image: { width: number; height: number },
  maxSide?: ModelTexturePreviewMaxSide,
) {
  if (maxSide !== undefined && maxSide !== 1024)
    throw Error('无效的编辑贴图预览精度。');
  if (![image.width, image.height].every(n => Number.isInteger(n) && n >= 1 && n <= 4096))
    throw Error('无效的编辑贴图源尺寸。');
  const divisor = maxSide === undefined ? 1 : 2 ** Math.max(0,
    Math.ceil(Math.log2(Math.max(image.width, image.height) / maxSide)));
  return { width: Math.max(1, Math.floor(image.width / divisor)),
    height: Math.max(1, Math.floor(image.height / divisor)) };
}
