import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';

/** Reads bounded, noninterlaced RGB/RGBA8 GPU captures; returns RGBA pixels. */
export function readRgbaCapture(path: string) {
  const bytes = readFileSync(path);
  assert.equal(bytes.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
  const width = bytes.readUInt32BE(16),
    height = bytes.readUInt32BE(20);
  assert(width > 0 && height > 0 && width * height <= 4096 * 4096);
  assert.equal(bytes[24], 8);
  assert([2, 6].includes(bytes[25]));
  const channels = bytes[25] === 6 ? 4 : 3;
  assert.equal(bytes[28], 0);
  const compressed: Buffer[] = [];
  for (let offset = 8; offset < bytes.length;) {
    const length = bytes.readUInt32BE(offset);
    assert(offset + length + 12 <= bytes.length);
    if (bytes.toString('ascii', offset + 4, offset + 8) === 'IDAT')
      compressed.push(bytes.subarray(offset + 8, offset + 8 + length));
    offset += length + 12;
  }
  const stride = width * channels;
  const rows = inflateSync(Buffer.concat(compressed), {
    maxOutputLength: (stride + 1) * height,
  });
  assert.equal(rows.length, (stride + 1) * height);
  const pixels = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    const filter = rows[y * (stride + 1)]!;
    assert(filter <= 4);
    for (let x = 0; x < stride; x++) {
      const index = y * stride + x;
      const a = x >= channels ? pixels[index - channels]! : 0;
      const b = y ? pixels[index - stride]! : 0;
      const c = y && x >= channels ? pixels[index - stride - channels]! : 0;
      const p = a + b - c;
      const pa = Math.abs(p - a),
        pb = Math.abs(p - b),
        pc = Math.abs(p - c);
      const paeth = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      pixels[index] =
        (rows[y * (stride + 1) + x + 1]! +
          [0, a, b, Math.floor((a + b) / 2), paeth][filter]!) &
        255;
    }
  }
  if (channels === 4) return { width, height, pixels };
  const rgba = Buffer.alloc(width * height * 4, 255);
  for (let i = 0; i < width * height; i++)
    pixels.copy(rgba, i * 4, i * 3, i * 3 + 3);
  return { width, height, pixels: rgba };
}
