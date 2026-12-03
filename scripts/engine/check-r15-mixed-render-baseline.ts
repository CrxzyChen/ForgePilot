import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { buildSync } from 'esbuild';
import { createMixedRenderProject } from './mixed-render-project-fixture.ts';
import { NativeProjectSession } from '../../studio/workspace/project-session-service.ts';
import { prepareNativePlayerPackage } from '../../studio/workspace/player-build-service.ts';
import { captureMaterialViewport } from '../fixtures/material-viewport-capture.ts';
import { nativeRuntimeEvidenceSources } from '../r10/native-runtime-sources.ts';
import { verifiedRustRegression } from '../r10/architecture-rust-regression.ts';
import { runEngineGate } from './evidence.ts';
mkdirSync('artifacts/engine-functional/r15-mixed-render-before', {
  recursive: true,
});
const output = mkdtempSync(
    resolve('artifacts/engine-functional/r15-mixed-render-before/run-'),
  ),
  files: string[] = [];
const deps = buildSync({
  entryPoints: [
    'studio/electron/renderer/EngineViewport.tsx',
    'studio/electron/native-image-resource.ts',
    'studio/model/model-import-preview-executor.ts',
    'studio/model/model-import-preview-worker.ts',
  ],
  bundle: true,
  platform: 'node',
  packages: 'external',
  write: false,
  outdir: 'unused-mixed-before',
  metafile: true,
  logLevel: 'silent',
});
const raw = (name: string, value: unknown) => {
  const path = join(output, name + '.json');
  writeFileSync(path, JSON.stringify(value, null, 2) + '\n');
  files.push(path);
  return path;
};
await runEngineGate(
  'R15',
  'r15-render-animation/1',
  'mixed-render-before',
  'BASELINE',
  [
    {
      id: 'fresh64-sprites-plus3D-source-native-Player-available-and-real-EngineViewport-unavailable-before',
      async run() {
        const regression = verifiedRustRegression();
        files.push(
          regression.report,
          ...regression.runs.map((r: { log: string }) => r.log),
        );
        const fixture = createMixedRenderProject(output);
        files.push(...fixture.files);
        const pkg = prepareNativePlayerPackage(
          fixture.root,
          { id: 'fixture:r15-mixed', name: 'Mixed', version: '1' },
          fixture.manifest.scene,
          '0.4.0-preview.1',
        ).payload;
        const packagePath = join(fixture.root, 'player.json');
        writeFileSync(packagePath, JSON.stringify(pkg, null, 2) + '\n');
        files.push(packagePath);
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
          assert.equal(snapshot.payload.drawables.length, 66);
          assert.equal(
            snapshot.payload.drawables.filter(
              (d) => d.atlasRegionUnits === 'pixels',
            ).length,
            64,
          );
        } finally {
          await session.close();
        }
        raw('actual-sdk-snapshot', snapshot);
        const capture = join(output, 'player-1.png'),
          run = spawnSync(
            resolve('target/debug/ai-game-player.exe'),
            [
              '--package',
              packagePath,
              '--smoke',
              '3',
              '--smoke-tick',
              '1',
              '--smoke-capture',
              capture,
            ],
            {
              encoding: 'utf8',
              windowsHide: true,
              timeout: 60000,
              maxBuffer: 16 * 1024 * 1024,
            },
          );
        raw('player-process', {
          exit: run.status,
          error: run.error?.message,
          stdout: run.stdout,
          stderr: run.stderr,
        });
        assert(!run.error);
        assert.equal(run.status, 0, run.stdout + run.stderr);
        const player = JSON.parse(run.stdout);
        assert.equal(player.framesPresented, 3);
        assert.equal(player.capturedGpuFrame, true);
        assert.equal(player.drawableCount, 66);
        files.push(capture);
        let failure: unknown;
        try {
          await captureMaterialViewport(
            output,
            fixture,
            [snapshot],
            files,
            raw,
          );
        } catch (e) {
          failure = e;
        }
        assert(
          failure,
          'mixed viewport unexpectedly available before construction',
        );
        const failedPath = join(output, 'studio-failure.json'),
          failed = JSON.parse(readFileSync(failedPath, 'utf8'));
        files.push(failedPath);
        assert.equal(failed.status, 'FAIL');
        assert.match(
          failed.error,
          /NATIVE_SELECTED_MIXED_SPRITE_DELIVERY_UNAVAILABLE/u,
        );
        return {
          sourceSprites: 64,
          sourceMeshes: 2,
          actualSdkTicks: 1,
          actualPlayerSurfaceFrames: 3,
          actualStudioState: 'EXPLICITLY_UNAVAILABLE',
          observedStudioFailure: failed.error,
          fullQualification: 'NOT_RUN',
        };
      },
    },
  ],
  [
    ...nativeRuntimeEvidenceSources(),
    ...Object.keys(deps.metafile!.inputs),
    'scripts/engine/check-r15-mixed-render-baseline.ts',
    'scripts/engine/mixed-render-project-fixture.ts',
    'scripts/engine/sprite-project-fixture.ts',
    'scripts/engine/directional-project-fixture.ts',
    'scripts/engine/point-light-project-fixture.ts',
    'scripts/fixtures/model-png.ts',
    'scripts/fixtures/material-viewport-capture.ts',
    'docs/design/R15-MIXED-RENDER-DELIVERY-CONTRACT.json',
    'target/debug/game-runtime.exe',
    'target/debug/ai-game-player.exe',
    'node_modules/electron/package.json',
    'node_modules/mikktspace/package.json',
    'node_modules/mikktspace/dist/main/mikktspace_main.js',
    'node_modules/mikktspace/dist/main/mikktspace_main_bg.wasm',
  ],
  () => files,
);
