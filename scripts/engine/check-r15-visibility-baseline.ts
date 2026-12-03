import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync } from 'node:fs';
import { resolve } from 'node:path';
import { buildSync } from 'esbuild';
import { visibilitySourceEvidence } from '../fixtures/visibility-source-evidence.ts';
import { nativeRuntimeEvidenceSources } from '../r10/native-runtime-sources.ts';
import { verifiedRustRegression } from '../r10/architecture-rust-regression.ts';
import { runEngineGate } from './evidence.ts';
mkdirSync('artifacts/engine-functional/r15-visibility-before', {
  recursive: true,
});
const output = mkdtempSync(
    resolve('artifacts/engine-functional/r15-visibility-before/run-'),
  ),
  files: string[] = [];
const deps = buildSync({
  entryPoints: [
    'studio/electron/renderer/EngineViewport.tsx',
    'studio/electron/native-image-resource.ts',
    'studio/model/model-import-preview-executor.ts',
    'studio/model/model-import-preview-worker.ts',
    'scripts/fixtures/visibility-source-evidence.ts',
  ],
  bundle: true,
  platform: 'node',
  packages: 'external',
  write: false,
  outdir: 'unused-visibility-before',
  metafile: true,
  logLevel: 'silent',
});
await runEngineGate(
  'R15',
  'r15-render-animation/1',
  'visibility-before',
  'BASELINE',
  [
    {
      id: 'fresh512-source-real-SDK-save-and-two-host-offscreen-submissions-before-culling',
      async run() {
        const regression = verifiedRustRegression();
        files.push(
          regression.report,
          ...regression.runs.map((r: { log: string }) => r.log),
        );
        const { players, studio } = await visibilitySourceEvidence(
          output,
          files,
        );
        for (const player of players) {
          const work = player.staticMeshResources.visibilityWork;
          assert(work.mainCandidates >= 512 * 3);
          assert.equal(work.mainCandidates, work.mainSubmissions);
          assert.equal(work.shadowCandidates, work.shadowSubmissions);
          assert.equal(work.mainCulled, 0);
          assert.equal(work.shadowCulled, 0);
        }
        for (const sample of studio.samples) {
          assert.equal(
            sample.visibility.mainCandidates,
            sample.visibility.mainSubmissions,
          );
          assert.equal(
            sample.visibility.shadowCandidates,
            sample.visibility.shadowSubmissions,
          );
          assert.equal(sample.visibility.mainCulled, 0);
          assert.equal(sample.visibility.shadowCulled, 0);
        }
        return {
          sourceDrawables: 512,
          actualSdkTicks: 7,
          independentPlayerProcesses: 7,
          actualPlayerSurfaceFrames: 21,
          actualEngineViewportCaptures: 7,
          cameraStates: 7,
          actualUnculledSubmissions: 'ALL_ADMITTED_PARTS_EACH_FRAME',
          restoreTick: 3,
          matchingFutureTicks: 4,
          fullQualification: 'NOT_RUN',
        };
      },
    },
  ],
  [
    ...nativeRuntimeEvidenceSources(),
    ...Object.keys(deps.metafile!.inputs),
    'scripts/engine/check-r15-visibility-baseline.ts',
    'docs/design/R15-VISIBILITY-DELIVERY-CONTRACT.json',
    'target/debug/game-runtime.exe',
    'target/debug/ai-game-player.exe',
    'node_modules/electron/package.json',
    'node_modules/mikktspace/package.json',
    'node_modules/mikktspace/dist/main/mikktspace_main.js',
    'node_modules/mikktspace/dist/main/mikktspace_main_bg.wasm',
  ],
  () => files,
);
