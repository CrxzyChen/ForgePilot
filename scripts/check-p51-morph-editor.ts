import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { spawn } from 'node:child_process';
import { build } from 'vite';
import electron from 'electron';
const fixture = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const scene = JSON.parse(
  readFileSync(join(fixture.root, 'scenes/main.game.json'), 'utf8'),
);
const data =
  scene.objects[0]?.components.find(
    (c: { type: string }) => c.type === 'render:mesh3d',
  )?.data ?? {};
const compression = process.argv.includes('--compression');
const boneRecipe = process.argv.includes('--bone-recipe');
const lod = process.argv.includes('--lod') || boneRecipe;
const output = mkdtempSync(
  resolve(
    compression
      ? 'artifacts/p52-compression-editor-'
      : lod
        ? 'artifacts/p52-lod-editor-'
        : 'artifacts/p51-morph-editor-',
  ),
);
writeFileSync(
  join(output, 'config.json'),
  JSON.stringify({
    sourcePath: compression
      ? 'animations/compression.animation.json'
      : data.animation.sourcePath,
    morphPath: compression || lod ? '' : data.morph.morphPath,
    compression,
    lod,
    boneRecipe,
    retarget:
      process.argv.includes('--retarget') || process.argv.includes('--profile'),
    profile: process.argv.includes('--profile'),
    donorSource: data.morph?.retarget?.sourcePath,
    donorMorph: data.morph?.retarget?.morphPath,
    profilePath: data.morph?.retarget?.profilePath,
    files: lod
      ? readdirSync(join(fixture.root, 'animations/lod')).map(
          (p) => 'animations/lod/' + p,
        )
      : compression
        ? []
        : readdirSync(join(fixture.root, 'animations/morphs'))
            .map((p) => 'animations/morphs/' + p)
            .concat(
              data.animation.layerStack ? [data.animation.layerStack.path] : [],
            )
            .concat(data.animation.machine ? [data.animation.machine.path] : [])
            .concat(
              process.argv.includes('--retarget') ||
                process.argv.includes('--profile')
                ? readdirSync(
                    join(fixture.root, 'animations/morph-retarget'),
                  ).map((p) => 'animations/morph-retarget/' + p)
                : [],
            ),
  }),
);
await build({
  configFile: false,
  publicDir: false,
  logLevel: 'error',
  define: { 'process.env.NODE_ENV': '"production"' },
  build: {
    outDir: output,
    emptyOutDir: false,
    lib: {
      entry: resolve('scripts/fixtures/morph-editor-ui.tsx'),
      formats: ['iife'],
      name: 'MorphEditorFixture',
      fileName: () => 'renderer.js',
    },
  },
});
console.log('Morph editor: renderer built; starting real transactions');
const run = spawn(
  electron as unknown as string,
  [
    resolve('scripts/fixtures/morph-editor-ui-electron.mjs'),
    output,
    fixture.root,
    process.execPath,
  ],
  { windowsHide: true, timeout: 90000 },
);
let log = '';
for (const stream of [run.stdout, run.stderr])
  stream.on('data', (chunk) => {
    log += chunk.toString();
    process.stdout.write(chunk);
  });
const code = await new Promise<number | null>((resolve, reject) => {
  run.on('error', reject);
  run.on('close', resolve);
});
writeFileSync(join(output, 'electron.log'), log);
assert.equal(code, 0, log + '\n' + output);
console.log('PASS real morph editor transactions at 100%/150%: ' + output);
