import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { spawnSync } from 'node:child_process';
import electron from 'electron';
import { build } from 'vite';
import { callImportMcp } from './fixtures/check-import-mcp-preview.ts';
import { projectSceneToRenderSnapshot } from '../studio/presentation/runtime-projection.ts';
import type { SceneDocument } from '../studio/contracts/scene-documents.ts';
const root = resolve(process.argv[2]),
  evidence = mkdtempSync(resolve('artifacts/p49-socket-preview-ui-'));
const path = JSON.parse(readFileSync(join(root, 'project.aigame.json'), 'utf8'))
  .entry.scene;
const data = callImportMcp<{ scene: SceneDocument }>(
  root,
  'scene.sockets.read',
  { path },
);
const assets = JSON.parse(
  readFileSync(join(root, 'assets/asset-manifest.json'), 'utf8'),
).assets;
writeFileSync(
  join(evidence, 'config.json'),
  JSON.stringify({
    input: {
      path,
      scene: data.scene,
      snapshot: projectSceneToRenderSnapshot({ scene: data.scene, assets }),
      refresh: 0,
    },
    data,
  }),
);
await build({
  configFile: false,
  publicDir: false,
  logLevel: 'error',
  define: { 'process.env.NODE_ENV': '"production"' },
  build: {
    outDir: evidence,
    emptyOutDir: false,
    lib: {
      entry: resolve('scripts/fixtures/socket-preview-ui.tsx'),
      formats: ['iife'],
      name: 'SocketPreview',
      fileName: () => 'renderer.js',
    },
  },
});
const run = spawnSync(
  electron as unknown as string,
  [resolve('scripts/fixtures/socket-preview-ui-electron.mjs'), evidence],
  { encoding: 'utf8', windowsHide: true, timeout: 60000 },
);
writeFileSync(join(evidence, 'electron.log'), run.stdout + run.stderr);
assert.equal(run.status, 0, run.stdout + run.stderr);
console.log('PASS socket preview lifecycle at 100%/150%: ' + evidence);
