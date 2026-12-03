import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { build } from 'vite';
import electron from 'electron';
const evidence = mkdtempSync(resolve('artifacts/p44-shadow-depth-'));
const receiver = process.argv.includes('--receiver');
await build({
  configFile: false,
  publicDir: false,
  logLevel: 'error',
  build: {
    outDir: evidence,
    emptyOutDir: false,
    lib: {
      entry: resolve(
        receiver
          ? 'scripts/fixtures/model-shadow-receiver.ts'
          : 'scripts/fixtures/model-shadow-renderer.ts',
      ),
      formats: ['iife'],
      name: 'ShadowFixture',
      fileName: () => 'renderer.js',
    },
  },
});
const run = spawnSync(
  electron as unknown as string,
  [
    resolve(
      receiver
        ? 'scripts/fixtures/model-shadow-receiver-electron.mjs'
        : 'scripts/fixtures/model-shadow-electron.mjs',
    ),
    evidence,
  ],
  { windowsHide: true, encoding: 'utf8', timeout: 45000 },
);
assert.equal(run.status, 0, run.stderr || run.stdout);
assert.equal(
  JSON.parse(readFileSync(join(evidence, 'result.json'), 'utf8')).result,
  'passed',
);
console.log(JSON.stringify({ result: 'passed', evidence }));
