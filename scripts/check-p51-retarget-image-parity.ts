import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import sharpFactory from 'sharp';
const sharp = sharpFactory as (path: string) => {
  ensureAlpha(): {
    raw(): {
      toBuffer(options: {
        resolveWithObject: true;
      }): Promise<{
        data: Buffer;
        info: { width: number; height: number; channels: number; size: number };
      }>;
    };
  };
};
const root = resolve(process.argv[2]);
const comparisons = [];
for (const name of ['rest', 'retarget-motion']) {
  const read = (file: string) =>
    sharp(join(root, file))
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
  const studio = await read(name + '.png'),
    native = await read('native-' + name + '.png');
  assert.deepEqual(studio.info, native.info);
  let sum = 0,
    overTolerance = 0,
    maximum = 0;
  for (let i = 0; i < studio.data.length; i++) {
    const delta = Math.abs(studio.data[i] - native.data[i]);
    sum += delta;
    maximum = Math.max(maximum, delta);
    if (delta > 2) overTolerance++;
  }
  const mean = sum / studio.data.length,
    fraction = overTolerance / studio.data.length;
  assert(
    mean <= 0.1 && fraction <= 0.005,
    `Cross-renderer image mismatch: mean=${mean}, fraction=${fraction}`,
  );
  comparisons.push({
    name,
    mean,
    maximum,
    overTolerance,
    channels: studio.data.length,
  });
}
writeFileSync(
  join(root, 'cross-renderer.json'),
  JSON.stringify({ status: 'passed', comparisons }, null, 2) + '\n',
);
console.log(JSON.stringify({ status: 'passed', comparisons }));
