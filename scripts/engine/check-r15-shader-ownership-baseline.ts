import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { buildSync } from 'esbuild';
import { createMixedRenderProject } from './mixed-render-project-fixture.ts';
import { NativeProjectSession } from '../../studio/workspace/project-session-service.ts';
import { captureMaterialViewport } from '../fixtures/material-viewport-capture.ts';
import { nativeRuntimeEvidenceSources } from '../r10/native-runtime-sources.ts';
import { runEngineGate } from './evidence.ts';
mkdirSync('artifacts/engine-functional/r15-shader-before', { recursive: true });
const output = mkdtempSync(
    resolve('artifacts/engine-functional/r15-shader-before/run-'),
  ),
  files: string[] = [];
const deps = buildSync({
  entryPoints: [
    'studio/electron/renderer/EngineViewport.tsx',
    'scripts/fixtures/material-viewport-capture.ts',
  ],
  bundle: true,
  platform: 'node',
  packages: 'external',
  write: false,
  outdir: 'unused-shader-before',
  metafile: true,
  logLevel: 'silent',
});
await runEngineGate(
  'R15',
  'r15-render-animation/1',
  'shader-ownership-before',
  'BASELINE',
  [
    {
      id: 'ordinary-source-mixed-viewport-leaves-two-live-shader-objects-after-unmount-before',
      async run() {
        const fixture = createMixedRenderProject(output);
        files.push(...fixture.files);
        const session = await NativeProjectSession.open(
          fixture.root,
          resolve('target/debug/game-runtime.exe'),
          { render: true },
        );
        let snapshot;
        try {
          assert.equal((await session.advance([[]])).failure, null);
          snapshot = session.renderSnapshot(1, 1)!;
          assert(snapshot);
        } finally {
          await session.close();
        }
        const raw = (name: string, value: unknown) => {
          const p = join(output, name + '.json');
          writeFileSync(p, JSON.stringify(value, null, 2) + '\n');
          files.push(p);
          return p;
        };
        const studio = await captureMaterialViewport(
          output,
          fixture,
          [snapshot],
          files,
          raw,
          'game',
        );
        files.push(join(output, 'studio-1.png'));
        assert.equal(studio.release.owned, 2);
        return {
          actualSourceSdkTicks: 1,
          actualEngineViewportCaptures: 1,
          ownedShadersAfterUnmount: 2,
          otherOwnedObjects: 0,
          qualification: 'OBSERVED_FAILURE_BASELINE_NOT_ACCEPTANCE',
        };
      },
    },
  ],
  [
    ...nativeRuntimeEvidenceSources(),
    ...Object.keys(deps.metafile!.inputs),
    'scripts/engine/check-r15-shader-ownership-baseline.ts',
    'scripts/engine/mixed-render-project-fixture.ts',
    'scripts/engine/sprite-project-fixture.ts',
    'scripts/engine/directional-project-fixture.ts',
    'scripts/engine/point-light-project-fixture.ts',
    'target/debug/game-runtime.exe',
    'target/debug/ai-game-player.exe',
    'node_modules/electron/package.json',
  ],
  () => files,
);
