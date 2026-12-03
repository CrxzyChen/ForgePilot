import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { readRgbaCapture } from './fixtures/read-rgba-capture.ts';
import { contrastCentroid } from './fixtures/contrast-centroid.ts';
const a = readRgbaCapture(process.argv[2]),
  b = readRgbaCapture(process.argv[3]);
assert.equal(a.width, b.width);
assert.equal(a.height, b.height);
const ca = contrastCentroid(a.pixels, a.width),
  cb = contrastCentroid(b.pixels, b.width);
const distance = Math.hypot(ca.x - cb.x, ca.y - cb.y);
let intersection = 0,
  union = 0;
for (let i = 0; i < a.pixels.length; i += 4) {
  const x = a.pixels[i + 1] > a.pixels[i] + 20,
    y = b.pixels[i + 1] > b.pixels[i] + 20;
  if (x || y) union++;
  if (x && y) intersection++;
}
assert(union > 100, 'Both renders must contain visible geometry');
assert(distance < 1, `World centroid mismatch: ${distance}`);
assert(intersection / union > 0.95, 'Runtime mesh silhouette mismatch');
const result = {
  status: 'PASS',
  centroidDistance: distance,
  silhouetteIoU: intersection / union,
  modelPixels: union,
  inputs: process.argv.slice(2, 4),
};
writeFileSync(process.argv[4], JSON.stringify(result, null, 2));
console.log(JSON.stringify(result));
