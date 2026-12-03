export type ModelTextureColorSpace = 'srgb' | 'linear';
export type ModelTextureSampler = {
  minFilter?: number | null;
  magFilter?: number | null;
  wrapS?: number;
  wrapT?: number;
};

/** One upload path for Model Editor and Scene. Decoded pixels must have no implicit
 * premultiplication/color conversion. Callers own aggregate memory budgets and cache roles.
 */
export function createModelTexture(
  gl: WebGL2RenderingContext,
  source: ImageBitmap | ImageData,
  sampler: ModelTextureSampler = {},
  colorSpace: ModelTextureColorSpace = 'srgb',
) {
  if (colorSpace !== 'srgb' && colorSpace !== 'linear')
    throw Error('未知贴图颜色空间。');
  if (
    source.width < 1 ||
    source.height < 1 ||
    Math.max(source.width, source.height) > gl.getParameter(gl.MAX_TEXTURE_SIZE)
  )
    throw Error('贴图尺寸超出设备预算。');
  const min = sampler.minFilter ?? gl.LINEAR,
    mag = sampler.magFilter ?? gl.LINEAR,
    wrapS = sampler.wrapS ?? gl.REPEAT,
    wrapT = sampler.wrapT ?? gl.REPEAT;
  if (
    ![
      gl.NEAREST,
      gl.LINEAR,
      gl.NEAREST_MIPMAP_NEAREST,
      gl.LINEAR_MIPMAP_NEAREST,
      gl.NEAREST_MIPMAP_LINEAR,
      gl.LINEAR_MIPMAP_LINEAR,
    ].some((n) => n === min) ||
    ![gl.NEAREST, gl.LINEAR].some((n) => n === mag) ||
    ![gl.REPEAT, gl.MIRRORED_REPEAT, gl.CLAMP_TO_EDGE].some(
      (n) => n === wrapS,
    ) ||
    ![gl.REPEAT, gl.MIRRORED_REPEAT, gl.CLAMP_TO_EDGE].some((n) => n === wrapT)
  )
    throw Error('无效贴图采样设置。');
  const texture = gl.createTexture();
  if (!texture) throw Error('无法分配模型贴图。');
  try {
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, min);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, mag);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrapS);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrapT);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      colorSpace === 'srgb' ? gl.SRGB8_ALPHA8 : gl.RGBA8,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      source,
    );
    if (min !== gl.NEAREST && min !== gl.LINEAR)
      gl.generateMipmap(gl.TEXTURE_2D);
    if (gl.getError() !== gl.NO_ERROR) throw Error('模型贴图上传失败。');
    return texture;
  } catch (error) {
    gl.deleteTexture(texture);
    throw error;
  }
}
