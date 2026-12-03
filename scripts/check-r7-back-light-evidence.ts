import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { readRgbaCapture } from './fixtures/read-rgba-capture.ts';
const root = resolve(
  'work/projects/r7-character-study/.aigame/local/r7-authoring',
);
const before = readRgbaCapture(join(root, 'stage-a-extra/view-0.png'));
const after = readRgbaCapture(join(root, 'stage-a-back-light/view-0.png'));
assert.equal(before.width, after.width);
assert.equal(before.height, after.height);
let oldSum = 0,
  newSum = 0,
  count = 0;
for (let i = 0; i < before.pixels.length; i += 4) {
  const a = before.pixels.subarray(i, i + 3),
    b = after.pixels.subarray(i, i + 3);
  // Neutral-clay silhouette, excluding the blue-gray clear color.
  if (Math.max(...a) - Math.min(...a) < 8 && a[0] > 60) {
    oldSum += a[0];
    newSum += b[0];
    count++;
  }
}
assert(count > 1000);
assert(newSum / count > oldSum / count + 10);
const first = JSON.parse(
  readFileSync(join(root, 'stage-a-extra/observation.json'), 'utf8'),
);
const second = JSON.parse(
  readFileSync(join(root, 'stage-a-back-light/observation.json'), 'utf8'),
);
assert.equal(first.images[0].sourceHash, second.images[0].sourceHash);
assert.deepEqual(first.images[0].camera, second.images[0].camera);
assert.notEqual(first.images[0].observationId, second.images[0].observationId);
assert.deepEqual(second.images[0].lighting, {
  direction: [0.4, -0.6, 0.8],
  color: [1, 1, 1],
  intensity: 0.8,
});
console.log(
  JSON.stringify({
    result: 'passed',
    sameSourceAndCamera: true,
    oldMean: oldSum / count,
    newMean: newSum / count,
    silhouettePixels: count,
    scope: 'local back-light response, not artwork acceptance',
  }),
);
