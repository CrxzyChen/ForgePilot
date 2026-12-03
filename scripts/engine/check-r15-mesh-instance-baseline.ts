import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createMeshInstanceProject } from './mesh-instance-project-fixture.ts';
import { prepareNativePlayerPackage } from '../../studio/workspace/player-build-service.ts';
import { NativeProjectSession } from '../../studio/workspace/project-session-service.ts';
import { runEngineGate } from './evidence.ts';
import { nativeRuntimeEvidenceSources } from '../r10/native-runtime-sources.ts';
import { verifiedRustRegression } from '../r10/architecture-rust-regression.ts';
import { readRgbaCapture } from '../fixtures/read-rgba-capture.ts';
mkdirSync('artifacts/engine-functional/r15-mesh-instance-before', {
  recursive: true,
});
const output = mkdtempSync(
    resolve('artifacts/engine-functional/r15-mesh-instance-before/run-'),
  ),
  files: string[] = [];
function raw(name: string, value: unknown) {
  const p = join(output, name + '.json');
  writeFileSync(p, JSON.stringify(value, null, 2) + '\n');
  files.push(p);
  return p;
}
await runEngineGate(
  'R15',
  'r15-render-animation/1',
  'mesh-instance-before',
  'BASELINE',
  [
    {
      id: 'actual-fresh512-source-static-main-and-shadow-repeat-device-instance-allocation-before-cache',
      async run() {
        const regression = verifiedRustRegression();
        files.push(
          regression.report,
          ...regression.runs.map((r: { log: string }) => r.log),
        );
        const fixture = createMeshInstanceProject(output);
        files.push(...fixture.files);
        const pkg = prepareNativePlayerPackage(
          fixture.root,
          {
            id: 'fixture:mesh-instance-before',
            name: 'Mesh allocation baseline',
            version: '1',
          },
          fixture.manifest.scene,
          '0.4.0-preview.1',
        ).payload;
        const path = raw('package', pkg);
        const session = await NativeProjectSession.open(
          fixture.root,
          resolve('target/debug/game-runtime.exe'),
          { render: true },
        );
        try {
          const initial = session.renderSnapshot(1, 0)!;
          assert.equal(initial.payload.drawables.length, 512);
          assert.equal(
            initial.payload.lights.filter((l) => l.shadow).length,
            1,
          );
          assert.equal((await session.advance([[]])).failure, null);
          assert.equal(
            session.renderSnapshot(1, 1)?.payload.drawables,
            initial.payload.drawables,
          );
          raw('source-observation', initial);
        } finally {
          await session.close();
        }
        const rows = [];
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
              '1',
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
          assert.equal(report.drawableCount, 512);
          assert.equal(report.capturedGpuFrame, true);
          files.push(capture);
          // Surface frame receipts exclude the initial/capture render call.
          // Keep actual allocation totals; compare one extra unchanged surface
          // frame across the two runs instead of guessing that warm offset.
          assert(
            report.staticMeshResources.meshInstanceOutputWork.main
              .bufferAllocations >=
              frames * 512,
          );
          assert(
            report.staticMeshResources.meshInstanceOutputWork.shadow
              .bufferAllocations >=
              frames * 512,
          );
          assert.equal(
            report.staticMeshResources.meshInstanceOutputWork.main
              .bufferAllocations % 512,
            0,
          );
          assert.equal(
            report.staticMeshResources.meshInstanceOutputWork.shadow
              .bufferAllocations % 512,
            0,
          );
          assert(
            report.staticMeshResources.meshInstanceOutputWork.main
              .initialUploadBytes > 0,
          );
          rows.push(report);
        }
        assert.deepEqual(
          readRgbaCapture(join(output, 'player-4.png')).pixels,
          readRgbaCapture(join(output, 'player-5.png')).pixels,
          'Unchanged source frame changed pixels',
        );
        const delta = {
          mainAllocations:
            rows[1].staticMeshResources.meshInstanceOutputWork.main
              .bufferAllocations -
            rows[0].staticMeshResources.meshInstanceOutputWork.main
              .bufferAllocations,
          shadowAllocations:
            rows[1].staticMeshResources.meshInstanceOutputWork.shadow
              .bufferAllocations -
            rows[0].staticMeshResources.meshInstanceOutputWork.shadow
              .bufferAllocations,
          mainBytes:
            rows[1].staticMeshResources.meshInstanceOutputWork.main
              .initialUploadBytes -
            rows[0].staticMeshResources.meshInstanceOutputWork.main
              .initialUploadBytes,
          shadowBytes:
            rows[1].staticMeshResources.meshInstanceOutputWork.shadow
              .initialUploadBytes -
            rows[0].staticMeshResources.meshInstanceOutputWork.shadow
              .initialUploadBytes,
        };
        assert.equal(delta.mainAllocations, 512);
        assert.equal(delta.shadowAllocations, 512);
        assert(delta.mainBytes > 0 && delta.shadowBytes > 0);
        raw('actual-repeated-work', {
          rows,
          delta,
          full600FrameCpuGpuInputAndResidency: 'NOT_RUN',
          animatedActors: 0,
          spriteQualification: 'NOT_RUN',
        });
        return {
          sourceStaticDrawables: 512,
          actualSurfaceFrames: 9,
          unchangedOneFrameDelta: delta,
          mainAndShadowCachedOutput: 'NOT_IMPLEMENTED',
          fullQualification: 'NOT_RUN',
        };
      },
    },
  ],
  [
    ...nativeRuntimeEvidenceSources(),
    'scripts/engine/check-r15-mesh-instance-baseline.ts',
    'scripts/engine/mesh-instance-project-fixture.ts',
    'scripts/engine/directional-project-fixture.ts',
    'scripts/engine/point-light-project-fixture.ts',
    'scripts/fixtures/read-rgba-capture.ts',
    'docs/design/R15-MESH-INSTANCE-CACHE-CONTRACT.json',
    'target/debug/game-runtime.exe',
    'target/debug/ai-game-player.exe',
  ],
  () => files,
);
