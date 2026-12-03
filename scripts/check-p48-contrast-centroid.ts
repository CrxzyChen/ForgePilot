import assert from 'node:assert/strict';
import { contrastCentroid } from './fixtures/contrast-centroid.ts';
const width = 40,
  height = 20;
const image = (shift: number, edge: number) => {
  const p = new Uint8Array(width * height * 4);
  for (let y = 6; y < 14; y++)
    for (let x = 10; x < 20; x++) {
      const i = (y * width + x + shift) * 4;
      p[i + 1] = x === 10 || x === 19 ? edge : 200;
      p[i + 2] = p[i + 1];
      p[i + 3] = 255;
    }
  return p;
};
const a = contrastCentroid(image(0, 40), width),
  b = contrastCentroid(image(0, 90), width);
assert(Math.abs(a.x - 14.5) < 1e-10);
assert(Math.abs(a.y - 9.5) < 1e-10);
assert(Math.hypot(a.x - b.x, a.y - b.y) < 1e-10);
const shifted = contrastCentroid(image(2, 40), width);
assert(Math.abs(shifted.x - a.x - 2) < 1e-10);
assert(
  Math.hypot(shifted.x - a.x, shifted.y - a.y) > 1,
  'Two-pixel translation must fail parity',
);
assert.throws(() => contrastCentroid(new Uint8Array(16), 2), /No contrast/);
console.log(
  'PASS contrast centroid: analytic center, partial edges, two-pixel displacement rejected, blank rejected',
);

