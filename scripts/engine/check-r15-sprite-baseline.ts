import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { buildSync } from 'esbuild';
import { createSpriteProject } from './sprite-project-fixture.ts';
import { prepareNativeProjectDefinition } from '../../studio/compiler/native-project-loader.ts';
import { runEngineGate } from './evidence.ts';
mkdirSync('artifacts/engine-functional/r15-sprite-baseline', {
  recursive: true,
});
const output = mkdtempSync(
    resolve('artifacts/engine-functional/r15-sprite-baseline/run-'),
  ),
  files: string[] = [];
const deps = buildSync({
  entryPoints: ['studio/compiler/native-project-loader.ts'],
  bundle: true,
  platform: 'node',
  packages: 'external',
  write: false,
  metafile: true,
  logLevel: 'silent',
});
await runEngineGate(
  'R15',
  'r15-render-animation/1',
  'sprite-before',
  'BASELINE',
  [
    {
      id: 'fresh64sprite-source-actually-rejected-by-native-builtin-admission-before-construction',
      run() {
        const fixture = createSpriteProject(output);
        files.push(...fixture.files);
        assert.equal(
          fixture.scene.objects.filter((o) =>
            o.components.some((c) => c.type === 'render:sprite2d'),
          ).length,
          64,
        );
        let rejection = '';
        try {
          prepareNativeProjectDefinition(fixture.root);
        } catch (error) {
          rejection = String(error);
        }
        assert.match(rejection, /builtin component/u);
        const path = join(output, 'actual-before-rejection.json');
        writeFileSync(
          path,
          JSON.stringify({
            rejection,
            actualSprites: 64,
            gpuSupport: 'NOT_RUN',
          }) + '\n',
        );
        files.push(path);
        return {
          rejection,
          actualSprites: 64,
          atlasPixels: [64, 64],
          publicSpriteBackend: 'UNAVAILABLE',
          actualGpuPixelOrPerformance: 'NOT_RUN',
        };
      },
    },
  ],
  [
    ...Object.keys(deps.metafile!.inputs),
    'scripts/engine/check-r15-sprite-baseline.ts',
    'scripts/engine/sprite-project-fixture.ts',
    'scripts/fixtures/model-png.ts',
    'docs/design/R15-SPRITE-SOURCE-CONTRACT.json',
    'studio/electron/renderer/EngineViewport.tsx',
  ],
  () => files,
);
