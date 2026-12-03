import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { readRgbaCapture } from './fixtures/read-rgba-capture.ts';
import { contrastCentroid } from './fixtures/contrast-centroid.ts';
const project = resolve(process.argv[2]),
  studio = resolve(process.argv[3]);
const evidence = mkdtempSync(resolve('artifacts/p49-machine-player-'));
const frames = JSON.parse(
  readFileSync(join(studio, 'result.json'), 'utf8'),
).frames;
const comparisons = [];
for (const frame of frames) {
  const path = join(evidence, 'snapshot-' + frame.tick + '.json'),
    output = join(evidence, 'player-' + frame.tick + '.png');
  writeFileSync(path, JSON.stringify(frame.snapshot));
  const run = spawnSync(
    resolve('target/debug/ai-game-player.exe'),
    [
      '--render-snapshot',
      path,
      '--asset-root',
      project,
      '--output',
      output,
      '--width',
      '320',
      '--height',
      '240',
    ],
    { encoding: 'utf8', windowsHide: true, timeout: 30000 },
  );
  assert.equal(run.status, 0, run.stdout + run.stderr);
  const a = readRgbaCapture(join(studio, 'machine-' + frame.tick + '.png')),
    b = readRgbaCapture(output);
  assert.equal(a.width, b.width);
  assert.equal(a.height, b.height);
  const mask = (p: Buffer) =>
    new Set(
      Array.from({ length: p.length / 4 }, (_, i) => i).filter(
        (i) => p[i * 4 + 1] > p[i * 4] + 30 && p[i * 4 + 2] > p[i * 4] + 30,
      ),
    );
  const left = mask(a.pixels),
    right = mask(b.pixels);
  assert(left.size > 50 && right.size > 50);
  const outside = (from: Set<number>, to: Set<number>) =>
    [...from].filter(
      (i) =>
        ![-1, 0, 1].some((dy) =>
          [-1, 0, 1].some((dx) => {
            const x = (i % 320) + dx,
              y = Math.floor(i / 320) + dy;
            return (
              x >= 0 && x < 320 && y >= 0 && y < 240 && to.has(y * 320 + x)
            );
          }),
        ),
    ).length;
  assert.equal(outside(left, right) + outside(right, left), 0);
  const p = contrastCentroid(a.pixels, 320),
    q = contrastCentroid(b.pixels, 320),
    centroid = Math.hypot(p.x - q.x, p.y - q.y);
  assert(centroid < 1);
  const interior = [...left].filter((i) =>
    [i, i - 1, i + 1, i - 320, i + 320].every(
      (j) => left.has(j) && right.has(j),
    ),
  );
  assert(interior.length > 20);
  const color =
    interior.reduce(
      (n, i) =>
        n +
        [0, 1, 2].reduce(
          (v, c) => v + Math.abs(a.pixels[i * 4 + c] - b.pixels[i * 4 + c]),
          0,
        ),
      0,
    ) /
    interior.length /
    3;
  assert(color < 4);
  comparisons.push({
    tick: frame.tick,
    centroid,
    color,
    studioPixels: left.size,
    playerPixels: right.size,
  });
}
const invalid = structuredClone(frames[0].snapshot);
invalid.tick++;
const invalidPath = join(evidence, 'invalid-tick.json');
writeFileSync(invalidPath, JSON.stringify(invalid));
const rejected = spawnSync(
  resolve('target/debug/ai-game-player.exe'),
  [
    '--render-snapshot',
    invalidPath,
    '--asset-root',
    project,
    '--output',
    join(evidence, 'invalid.png'),
    '--width',
    '320',
    '--height',
    '240',
  ],
  { encoding: 'utf8', windowsHide: true, timeout: 30000 },
);
assert.notEqual(rejected.status, 0);
assert(
  (rejected.stdout + rejected.stderr).includes(
    'Machine checkpoint tick/playback mismatch',
  ),
);
writeFileSync(
  join(evidence, 'result.json'),
  JSON.stringify(
    { status: 'PASS', comparisons, invalidTickRejected: true },
    null,
    2,
  ),
);
console.log('PASS real machine Studio/Player frames: ' + evidence, comparisons);
