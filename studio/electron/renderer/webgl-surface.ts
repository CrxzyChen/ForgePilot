/** Private renderer surfaces; neither canvas nor GPU handles enter the game SDK. */
export type WebGlSurface = HTMLCanvasElement | OffscreenCanvas;

/** ImageBitmap ignores WebGL UNPACK_FLIP_Y_WEBGL. Keep both decode orientations
 * when a resource is used by generic 3D materials as well as glTF/sprites. */
export type WebGlBitmapImage = {
  readonly source:string; readonly bitmap:ImageBitmap; readonly flipped:ImageBitmap;
};
export type WebGlMaterialImage = HTMLImageElement | WebGlBitmapImage;
export type WebGlImageDimensions = Pick<HTMLImageElement,'complete'|'naturalWidth'|'naturalHeight'> | WebGlBitmapImage;
export const materialImageComplete=(image:WebGlImageDimensions)=>'bitmap' in image||image.complete;
export const materialImageWidth=(image:WebGlImageDimensions)=>'bitmap' in image?image.bitmap.width:image.naturalWidth;
export const materialImageHeight=(image:WebGlImageDimensions)=>'bitmap' in image?image.bitmap.height:image.naturalHeight;
export const materialImageSource=(image:WebGlMaterialImage)=>'bitmap' in image?image.source:image.src;
export const materialImagePixels=(image:WebGlMaterialImage,flip:boolean)=>'bitmap' in image?(flip?image.flipped:image.bitmap):image;

/** Worker sprites use bitmaps decoded without orientation, alpha or color
 * conversion, matching the HTML image upload's UNPACK settings. */
export type WebGlSpriteImage = HTMLImageElement | ImageBitmap;
export function spriteImageWidth(image: WebGlSpriteImage): number {
  return 'naturalWidth' in image ? image.naturalWidth : image.width;
}
export function spriteImageHeight(image: WebGlSpriteImage): number {
  return 'naturalHeight' in image ? image.naturalHeight : image.height;
}
export function spriteImageReady(image: WebGlSpriteImage | undefined): image is WebGlSpriteImage {
  return !!image && (!('complete' in image) || image.complete) &&
    spriteImageWidth(image) > 0 && spriteImageHeight(image) > 0;
}
