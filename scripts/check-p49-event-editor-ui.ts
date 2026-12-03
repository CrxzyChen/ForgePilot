import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { build } from 'vite';
import { spawnSync } from 'node:child_process';
import electron from 'electron';
const base = resolve(process.argv[2]);
const evidence = mkdtempSync(resolve('artifacts/p49-event-editor-'));
const manifest = JSON.parse(
  readFileSync(join(base, 'project.aigame.json'), 'utf8'),
);
const scene = JSON.parse(
  readFileSync(join(base, manifest.entry.scene), 'utf8'),
);
const object = scene.objects.find((o: { components: { type: string }[] }) =>
  o.components.some((c) => c.type === 'render:mesh3d'),
);
const component = object.components.find(
  (c: { type: string }) => c.type === 'render:mesh3d',
);
writeFileSync(
  join(evidence, 'config.json'),
  JSON.stringify({
    scene: manifest.entry.scene,
    objectId: object.id,
    componentId: component.id,
    meshId: component.data.mesh,
    files: [component.data.eventBinding.eventPath],
    binding: component.data.animation,
    sourcePath: component.data.animation.sourcePath,
    machinePath: component.data.animation.layerStack.path,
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
      entry: resolve('scripts/fixtures/event-editor-ui.tsx'),
      formats: ['iife'],
      name: 'MachineEditorFixture',
      fileName: () => 'renderer.js',
    },
  },
});
const run = spawnSync(
  electron as unknown as string,
  [
    resolve('scripts/fixtures/event-editor-ui-electron.mjs'),
    evidence,
    base,
    process.execPath,
  ],
  { encoding: 'utf8', windowsHide: true, timeout: 180000 },
);
assert.equal(run.status, 0, run.stdout + run.stderr + '\n' + evidence);
assert.equal(
  JSON.parse(readFileSync(join(evidence, 'result.json'), 'utf8')).status,
  'PASS',
);
console.log(
  (process.env.AIGAME_EVENT_EDITOR_VISUAL_ONLY
    ? 'PASS event binding visual density at 100%/150%: '
    : 'PASS event binding actual registry transactions at 100%/150%: ') +
    evidence,
);
