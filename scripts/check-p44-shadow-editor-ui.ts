import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { build } from 'vite';
import { spawnSync } from 'node:child_process';
import electron from 'electron';
const evidence = mkdtempSync(resolve('artifacts/p44-shadow-editor-'));
await build({
  configFile: false,
  publicDir: false,
  logLevel: 'error',
  define: { 'process.env.NODE_ENV': '"production"' },
  build: {
    outDir: evidence,
    emptyOutDir: false,
    lib: {
      entry: resolve('scripts/fixtures/shadow-editor-ui.tsx'),
      formats: ['iife'],
      name: 'ShadowEditorFixture',
      fileName: () => 'renderer.js',
    },
  },
});
const result = spawnSync(
  electron as unknown as string,
  [resolve('scripts/fixtures/shadow-editor-ui-electron.mjs'), evidence],
  { encoding: 'utf8', windowsHide: true, timeout: 45000 },
);
assert.equal(result.status, 0, result.stderr || result.stdout);
assert.equal(
  JSON.parse(readFileSync(join(evidence, 'result.json'), 'utf8')).result,
  'passed',
);
console.log(JSON.stringify({ result: 'passed', evidence }));
