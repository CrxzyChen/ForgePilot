import assert from 'node:assert/strict';
import { join, resolve } from 'node:path';
import { readRgbaCapture } from './fixtures/read-rgba-capture.ts';
assert(
  process.argv[2] && process.argv[3],
  'Pass WebGL and native depth evidence directories',
);
const web = resolve(process.argv[2]),
  native = resolve(process.argv[3]);
const comparisons = [];
for (const name of ['opaque', 'mask', 'factor-hidden', 'back-culled']) {
  const a = readRgbaCapture(join(web, `${name}.png`)),
    b = readRgbaCapture(join(native, `${name}.png`));
  assert.equal(a.pixels.length, b.pixels.length);
  let max = 0,
    coverageErrors = 0;
  for (let i = 0; i < a.pixels.length; i += 4) {
    max = Math.max(max, Math.abs(a.pixels[i] - b.pixels[i]));
    if (a.pixels[i] < 250 !== b.pixels[i] < 250) coverageErrors++;
  }
  // Depth24 GPU-to-byte versus Depth32 CPU round-to-byte can differ by one code.
  // Require exact occupied/empty coverage, not full-color image equality.
  assert.equal(coverageErrors, 0, name);
  assert(max <= 1, `${name}: depth quantization error ${max}`);
  comparisons.push({ name, maxByteDifference: max, coverageErrors });
}
console.log(
  JSON.stringify({
    result: 'passed',
    comparisons,
    receiverShadingTested: false,
  }),
);
