import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createMixedShapeProject } from './mixed-shape-project-fixture.ts';
import { prepareNativePlayerPackage } from '../../studio/workspace/player-build-service.ts';
import { nativeRuntimeEvidenceSources } from '../r10/native-runtime-sources.ts';
import { verifiedRustRegression } from '../r10/architecture-rust-regression.ts';
import { runEngineGate } from './evidence.ts';
mkdirSync('artifacts/engine-functional/r15-primitive-cache-before', {
  recursive: true,
});
const output = mkdtempSync(
    resolve('artifacts/engine-functional/r15-primitive-cache-before/run-'),
  ),
  files: string[] = [];
const raw = (name: string, value: unknown) => {
  const p = join(output, name + '.json');
  writeFileSync(p, JSON.stringify(value, null, 2) + '\n');
  files.push(p);
  return p;
};
await runEngineGate(
  'R15',
  'r15-render-animation/1',
  'primitive-cache-before',
  'BASELINE',
  [
    {
      id: 'fresh64-selected-rectangles-extra-stable-frame-allocates-and-uploads-batch-before',
      run() {
        const regression = verifiedRustRegression();
        files.push(
          regression.report,
          ...regression.runs.map((r: { log: string }) => r.log),
        );
        const fixture = createMixedShapeProject(output);
        files.push(...fixture.files);
        const pkg = prepareNativePlayerPackage(
          fixture.root,
          {
            id: 'fixture:r15-rectangle-cache',
            name: 'Rectangle cache',
            version: '1',
          },
          fixture.manifest.scene,
          '0.4.0-preview.1',
        ).payload;
        const path = raw('package', pkg),
          rows = [];
        for (const frames of [4, 5]) {
          const capture = join(output, 'player-' + frames + '.png');
          const run = spawnSync(
            resolve('target/debug/ai-game-player.exe'),
            [
              '--package',
              path,
              '--smoke',
              String(frames),
              '--smoke-tick',
              '4',
              '--smoke-capture',
              capture,
            ],
            {
              windowsHide: true,
              encoding: 'utf8',
              timeout: 60000,
              maxBuffer: 16 * 1024 * 1024,
            },
          );
          raw('process-' + frames, {
            exit: run.status,
            error: run.error?.message,
            stdout: run.stdout,
            stderr: run.stderr,
          });
          assert(!run.error);
          assert.equal(run.status, 0, run.stdout + run.stderr);
          const report = JSON.parse(run.stdout);
          assert.equal(report.ok, true);
          assert.equal(report.framesPresented, frames);
          assert.equal(report.drawableCount, 66);
          assert.equal(report.capturedGpuFrame, true);
          assert(report.staticMeshResources.primitiveInstanceOutputWork);
          files.push(capture);
          rows.push(report);
        }
        const a = rows[0].staticMeshResources.primitiveInstanceOutputWork,
          b = rows[1].staticMeshResources.primitiveInstanceOutputWork;
        assert.equal(b.bufferAllocations - a.bufferAllocations, 1);
        assert.equal(b.outputUploads - a.outputUploads, 1);
        assert.equal(b.outputBytes - a.outputBytes, 64 * 52);
        const observation = {
          sourceShapes: 64,
          sourceMeshes: 2,
          actualSurfaceFrames: 9,
          unchangedExtraFrame: {
            bufferAllocations: 1,
            outputUploads: 1,
            outputBytes: 64 * 52,
          },
          before: a,
          after: b,
          pixels: 'CAPTURED_FOR_EXACT_AFTER_COMPARISON',
          full600FrameQualification: 'NOT_RUN',
        };
        raw('actual-unchanged-frame-work', observation);
        return observation;
      },
    },
  ],
  [
    ...nativeRuntimeEvidenceSources(),
    'scripts/engine/check-r15-primitive-cache-baseline.ts',
    'scripts/engine/mixed-shape-project-fixture.ts',
    'scripts/engine/mixed-render-project-fixture.ts',
    'scripts/engine/sprite-project-fixture.ts',
    'scripts/engine/directional-project-fixture.ts',
    'scripts/engine/point-light-project-fixture.ts',
    'schemas/native-shape2d-component.json',
    'target/debug/game-runtime.exe',
    'target/debug/ai-game-player.exe',
  ],
  () => files,
);
