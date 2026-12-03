import { evidenceRun, temporaryFixture } from './test-support/run-storage.mjs';
import assert from 'node:assert/strict';
import { writeFileSync, readFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { build, type Plugin } from 'vite';
import electron from 'electron';
import { mikktspaceBundlePlugin } from './mikktspace-bundle-plugin.mjs';
import { prepareModelTangents } from '../studio/model/model-tangent-frame.ts';
const evidence = evidenceRun('p43-tangent-bundle');
const compiled = temporaryFixture('p43-tangent-bundle');
await build({
  configFile: false,
  publicDir: false,
  logLevel: 'error',
  plugins: [mikktspaceBundlePlugin() as Plugin],
  build: {
    outDir: compiled,
    emptyOutDir: false,
    minify: false,
    lib: {
      entry: resolve('scripts/fixtures/tangent-bundle-entry.ts'),
      formats: ['iife'],
      name: 'TangentFixture',
      fileName: () => 'tangent.js',
    },
  },
});
const base = {
  positions: [0, 0, 0, 1, 0, 0, 0, 1, 0],
  normals: [0, 0, 1, 0, 0, 1, 0, 0, 1],
  uvs: [0, 0, 1, 0, 0, 1],
  indices: [0, 1, 2],
};
const cases = [
  base,
  { ...base, uvs: [0, 0, -1, 0, 0, 1] },
  { ...base, uvs: [0, 0, 0, 1, -1, 0] },
];
writeFileSync(join(evidence, 'cases.json'), JSON.stringify(cases));
const expected = cases.map((input) => {
  const r = prepareModelTangents(input);
  return {
    tangents: [...r.tangents],
    positions: [...r.positions],
    normals: [...r.normals],
    uvs: [...r.uvs],
  };
});
const result = spawnSync(
  electron as unknown as string,
  [resolve('scripts/fixtures/tangent-electron.mjs'), evidence, compiled],
  { windowsHide: true, encoding: 'utf8', timeout: 45000 },
);
assert.equal(
  result.status,
  0,
  result.stderr || result.stdout || String(result.error),
);
const observed = JSON.parse(
  readFileSync(join(evidence, 'electron.json'), 'utf8'),
);
assert.deepEqual(observed.renderer, expected);
assert.deepEqual(observed.worker, expected);
const report = {
  result: 'passed',
  evidence,
  nodeRendererWorkerExact: true,
  externalWasmFileRequired: false,
  normalMapRendering: false,
};
writeFileSync(join(evidence, 'result.json'), JSON.stringify(report, null, 2));
console.log(JSON.stringify(report));
