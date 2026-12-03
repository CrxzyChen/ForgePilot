import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { build } from 'vite';
import electron from 'electron';
import { readRgbaCapture } from './fixtures/read-rgba-capture.ts';
assert(process.argv[2], 'Pass a completed normal-preview evidence directory');
const fixture = resolve(process.argv[2]),
  evidence = mkdtempSync(resolve('artifacts/p43-normal-scene-'));
const cases = JSON.parse(
  readFileSync(join(fixture, 'cases.json'), 'utf8'),
).filter((row: { name: string }) =>
  [
    'base',
    'zero',
    'normal',
    'neutral',
    'authored-rotated',
    'mirrored',
  ].includes(row.name),
);
writeFileSync(join(evidence, 'cases.json'), JSON.stringify(cases));
await build({
  configFile: false,
  publicDir: false,
  logLevel: 'error',
  build: {
    outDir: evidence,
    emptyOutDir: false,
    lib: {
      entry: resolve('scripts/fixtures/normal-scene-renderer.ts'),
      formats: ['iife'],
      name: 'NormalScene',
      fileName: () => 'renderer.js',
    },
  },
});
const run = spawnSync(
  electron as unknown as string,
  [resolve('scripts/fixtures/normal-scene-electron.mjs'), evidence],
  { windowsHide: true, encoding: 'utf8', timeout: 45000 },
);
assert.equal(run.status, 0, run.stderr || run.stdout || String(run.error));
const comparisons = [];
for (const { name } of cases) {
  const a = readRgbaCapture(join(evidence, `${name}.png`)).pixels,
    b = readRgbaCapture(join(fixture, `${name}.png`)).pixels;
  let error = 0,
    count = 0,
    bad = 0;
  for (let y = 120; y < 390; y++)
    for (let x = 160; x < 350; x++) {
      const i = (y * 512 + x) * 4;
      for (let c = 0; c < 3; c++) {
        const delta = Math.abs(a[i + c] - b[i + c]);
        error += delta;
        count++;
        if (delta > 3) bad++;
      }
    }
  const comparison = { name, meanError: error / count, badRatio: bad / count };
  assert(
    comparison.meanError < 1.5 && comparison.badRatio < 0.02,
    JSON.stringify(comparison),
  );
  comparisons.push(comparison);
}
assert.deepEqual(
  readRgbaCapture(join(evidence, 'base.png')).pixels,
  readRgbaCapture(join(evidence, 'zero.png')).pixels,
);
writeFileSync(
  join(evidence, 'result.json'),
  JSON.stringify(
    { result: 'passed', comparisons, resourceWorkerVerified: false },
    null,
    2,
  ),
);
console.log(JSON.stringify({ result: 'passed', evidence, comparisons }));
