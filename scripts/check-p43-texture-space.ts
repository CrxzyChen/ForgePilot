import { evidenceRun, temporaryFixture } from './test-support/run-storage.mjs';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { build } from 'vite';
import electron from 'electron';
const evidence = evidenceRun('p43-texture-space');
const compiled = temporaryFixture('p43-texture-space');
await build({
  configFile: false,
  publicDir: false,
  logLevel: 'error',
  build: {
    outDir: compiled,
    emptyOutDir: false,
    lib: {
      entry: resolve('scripts/fixtures/texture-space-renderer.ts'),
      formats: ['iife'],
      name: 'TextureSpaceFixture',
      fileName: () => 'texture.js',
    },
  },
});
const run = spawnSync(
  electron as unknown as string,
  [resolve('scripts/fixtures/texture-space-electron.mjs'), evidence, compiled],
  { windowsHide: true, encoding: 'utf8', timeout: 45000 },
);
assert.equal(run.status, 0, run.stderr || run.stdout || String(run.error));
const samples = JSON.parse(
  readFileSync(join(evidence, 'samples.json'), 'utf8'),
);
const expected = {
  'srgb-0': [55, 55, 255, 128],
  'srgb-1': [27, 55, 255, 128],
  'linear-0': [128, 128, 255, 128],
  'linear-1': [64, 128, 255, 128],
  'wrap-10497-1.25': [0, 0, 0, 255],
  'wrap-10497-1.75': [128, 128, 0, 255],
  'wrap-10497--0.25': [128, 128, 0, 255],
  'wrap-33071-1.25': [128, 128, 0, 255],
  'wrap-33071-1.75': [128, 128, 0, 255],
  'wrap-33071--0.25': [0, 0, 0, 255],
  'wrap-33648-1.25': [128, 128, 0, 255],
  'wrap-33648-1.75': [0, 0, 0, 255],
  'wrap-33648--0.25': [0, 0, 0, 255],
  'filter-9728': [128, 128, 0, 255],
  'filter-9729': [64, 64, 0, 255],
};
for (const [key, values] of Object.entries(expected))
  for (let i = 0; i < 4; i++)
    assert(
      Math.abs(samples[key][i] - values[i]) <= 1,
      JSON.stringify({ key, samples: samples[key], expected: values }),
    );
const result = {
  result: 'passed',
  evidence,
  samples,
  dataAndColorGpuPaths: true,
  wrapAndFilterGpuSamples: true,
  normalMapMaterial: false,
};
writeFileSync(join(evidence, 'result.json'), JSON.stringify(result, null, 2));
console.log(JSON.stringify(result));
