import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { buildSync } from 'esbuild';
import { createMixedShapeProject } from './mixed-shape-project-fixture.ts';
import { visibilitySourceEvidence } from '../fixtures/visibility-source-evidence.ts';
import { readRgbaCapture } from '../fixtures/read-rgba-capture.ts';
import { nativeRuntimeEvidenceSources } from '../r10/native-runtime-sources.ts';
import { runEngineGate } from './evidence.ts';
mkdirSync('artifacts/engine-functional/r15-shape-before', { recursive: true });
const output = mkdtempSync(
    resolve('artifacts/engine-functional/r15-shape-before/run-'),
  ),
  files: string[] = [];
const deps = buildSync({
  entryPoints: [
    'studio/electron/renderer/EngineViewport.tsx',
    'scripts/fixtures/visibility-source-evidence.ts',
    'scripts/engine/mixed-shape-project-fixture.ts',
  ],
  bundle: true,
  platform: 'node',
  packages: 'external',
  write: false,
  outdir: 'unused-shape-before',
  metafile: true,
  logLevel: 'silent',
});
await runEngineGate(
  'R15',
  'r15-render-animation/1',
  'shape-path-before',
  'BASELINE',
  [
    {
      id: 'fresh64-rectangles-mixed-default-Canvas-color-does-not-match-independent-Player-before',
      async run() {
        const { snapshots, players, studio } = await visibilitySourceEvidence(
          output,
          files,
          {
            create: createMixedShapeProject,
            ticks: 5,
            drawables: 66,
            mode: 'game',
          },
        );
        assert(
          snapshots.every(
            (s) =>
              s.payload.drawables.filter((d) => d.primitive === 'shape2d')
                .length === 64,
          ),
        );
        assert(
          snapshots.every(
            (s) => !s.payload.drawables.some((d) => d.primitive === 'sprite2d'),
          ),
        );
        const a = readRgbaCapture(join(output, 'player-1.png')),
          b = readRgbaCapture(join(output, 'studio-1.png'));
        let square = 0,
          large = 0;
        for (let p = 0; p < 1280 * 720; p++) {
          let max = 0;
          for (let c = 0; c < 3; c++) {
            const d = Math.abs(a.pixels[p * 4 + c]! - b.pixels[p * 4 + c]!);
            square += d * d;
            max = Math.max(max, d);
          }
          if (max > 32) large++;
        }
        const observation = {
          actualSdkTicks: 5,
          actualPlayerSurfaceFrames: 15,
          actualEngineViewportCaptures: 5,
          sourceShapes: 64,
          sourceMeshes: 2,
          sprites: 0,
          rmse: Math.sqrt(square / (1280 * 720 * 3)),
          differenceOver32Fraction: large / (1280 * 720),
          ordinaryStudioPixels: 'CANVAS_APPROXIMATION_BEFORE',
          formalAcceptance: 'NOT_THIS_BASELINE',
        };
        const p = join(output, 'observed-color-failure.json');
        writeFileSync(p, JSON.stringify(observation, null, 2) + '\n');
        files.push(p);
        assert(observation.rmse > 8);
        return observation;
      },
    },
  ],
  [
    ...nativeRuntimeEvidenceSources(),
    ...Object.keys(deps.metafile!.inputs),
    'scripts/engine/check-r15-shape-path-baseline.ts',
    'docs/design/R15-MIXED-RENDER-DELIVERY-CONTRACT.json',
    'target/debug/game-runtime.exe',
    'target/debug/ai-game-player.exe',
    'node_modules/electron/package.json',
    'studio/electron/renderer/styles.css',
  ],
  () => files,
);
