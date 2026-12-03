import { CONTENT_IMPORT_LIMITS, type ImportedImage } from '../contracts/content-extension.ts';
import { ProjectError } from '../contracts/project.ts';

/** QOI v1, sRGB. Pure bounded decoder; no files, imports or registration. */
export function decodeQoi(input: Uint8Array): ImportedImage {
  const reject = (code = 'CONTENT_QOI_INVALID'): never => {
    throw new ProjectError(code, 'Invalid or unsupported bounded QOI image.');
  };
  if (!(input instanceof Uint8Array) || !(input.buffer instanceof ArrayBuffer) ||
      input.length < 23 || input.length > CONTENT_IMPORT_LIMITS.inputBytes) reject();
  if (input[0] !== 113 || input[1] !== 111 || input[2] !== 105 || input[3] !== 102) reject();
  const view = new DataView(input.buffer, input.byteOffset, input.byteLength);
  const width = view.getUint32(4), height = view.getUint32(8), pixels = width * height;
  if (!width || !height || width > CONTENT_IMPORT_LIMITS.dimension ||
      height > CONTENT_IMPORT_LIMITS.dimension || pixels * 4 > CONTENT_IMPORT_LIMITS.decodedBytes)
    reject('CONTENT_IMAGE_BUDGET');
  if (input[12] !== 3 && input[12] !== 4) reject();
  if (input[13] !== 0) reject('CONTENT_QOI_COLORSPACE_UNSUPPORTED');
  const end = input.length - 8;
  if (input[end + 7] !== 1 || input.subarray(end, end + 7).some(x => x !== 0)) reject();
  const rgba = new Uint8Array(pixels * 4), index = new Uint8Array(64 * 4);
  let pos = 14, out = 0, r = 0, g = 0, b = 0, a = 255, previousIndex = -1;
  const byte = (): number => { if (pos >= end) reject(); return input[pos++]!; };
  while (out < pixels) {
    const tag = byte(); let run = 1, currentIndex = -1;
    if (tag === 254) { r = byte(); g = byte(); b = byte(); }
    else if (tag === 255) { r = byte(); g = byte(); b = byte(); a = byte(); }
    else if ((tag & 192) === 0) {
      currentIndex = tag & 63;
      if (currentIndex === previousIndex) reject();
      const i = currentIndex * 4;
      r = index[i]!; g = index[i + 1]!; b = index[i + 2]!; a = index[i + 3]!;
    } else if ((tag & 192) === 64) {
      r = (r + ((tag >> 4) & 3) - 2) & 255;
      g = (g + ((tag >> 2) & 3) - 2) & 255;
      b = (b + (tag & 3) - 2) & 255;
    } else if ((tag & 192) === 128) {
      const second = byte(), dg = (tag & 63) - 32;
      r = (r + dg + (second >> 4) - 8) & 255;
      g = (g + dg) & 255; b = (b + dg + (second & 15) - 8) & 255;
    } else run = (tag & 63) + 1;
    if (out + run > pixels) reject();
    previousIndex = currentIndex;
    const i = ((r * 3 + g * 5 + b * 7 + a * 11) & 63) * 4;
    index[i] = r; index[i + 1] = g; index[i + 2] = b; index[i + 3] = a;
    for (let n = 0; n < run; n++, out++) {
      const k = out * 4; rgba[k] = r; rgba[k + 1] = g; rgba[k + 2] = b; rgba[k + 3] = a;
    }
  }
  if (pos !== end) reject();
  return { width, height, rgba, colorspace: 'srgb' };
}
