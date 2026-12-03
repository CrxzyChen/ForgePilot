import { deflateSync } from 'node:zlib';

// Independent PNG fixture writer: RGBA8, unfiltered scanlines, valid chunk CRCs.
function chunk(type: string, data: Buffer) {
  const payload = Buffer.concat([Buffer.from(type), data]);
  let crc = 0xffffffff;
  for (const byte of payload) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++)
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  }
  const size = Buffer.alloc(4);
  size.writeUInt32BE(data.length);
  const checksum = Buffer.alloc(4);
  checksum.writeUInt32BE((crc ^ 0xffffffff) >>> 0);
  return Buffer.concat([size, payload, checksum]);
}
export function modelPng(
  width: number,
  alpha: number,
  height = 1,
  color: readonly [number, number, number] = [255, 0, 0],
  pixelColor?: (x: number, y: number) => readonly [number, number, number],
  pixelAlpha?: (x: number, y: number) => number,
) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = 6;
  const stride = 1 + width * 4;
  const pixels = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const rgb = pixelColor?.(x, y) ?? color;
      pixels[y * stride + 1 + x * 4] = rgb[0];
      pixels[y * stride + 2 + x * 4] = rgb[1];
      pixels[y * stride + 3 + x * 4] = rgb[2];
      pixels[y * stride + 4 + x * 4] = pixelAlpha?.(x, y) ?? alpha;
    }
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(pixels)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}
