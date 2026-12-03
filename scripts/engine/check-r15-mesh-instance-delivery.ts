import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createMeshInstanceProject } from './mesh-instance-project-fixture.ts';
import { prepareNativePlayerPackage } from '../../studio/workspace/player-build-service.ts';
import { NativeProjectSession } from '../../studio/workspace/project-session-service.ts';
import { hashFile, runEngineGate } from './evidence.ts';
import { nativeRuntimeEvidenceSources } from '../r10/native-runtime-sources.ts';
import { verifiedRustRegression } from '../r10/architecture-rust-regression.ts';
import { readRgbaCapture } from '../fixtures/read-rgba-capture.ts';

const baselinePath =
  'artifacts/engine-functional/R15/mesh-instance-before/run-0GzvMM/result.json';
mkdirSync('artifacts/engine-functional/r15-mesh-instance-after', {
  recursive: true,
});
const output = mkdtempSync(
  resolve('artifacts/engine-functional/r15-mesh-instance-after/run-'),
);
const files: string[] = [baselinePath];
function raw(name: string, value: unknown) {
  const path = join(output, name + '.json');
  writeFileSync(path, JSON.stringify(value, null, 2) + '\n');
  files.push(path);
  return path;
}

await runEngineGate(
  'R15',
  'r15-render-animation/1',
  'mesh-instance-delivery',
  'SELECTED_SOURCE_ACTUAL_GPU_PARTIAL_NOT_ACCEPTED',
  [
    {
      id: 'fresh512-static-main-and-shadow-share-cold-output-zero-hot-work-and-exact-before-pixels',
      async run() {
        const regression = verifiedRustRegression();
        files.push(
          regression.report,
          ...regression.runs.map((r: { log: string }) => r.log),
        );
        const before = JSON.parse(readFileSync(baselinePath, 'utf8'));
        assert.equal(before.status, 'PASS');
        assert.equal(before.scope, 'BASELINE');
        for (const [path, hash] of Object.entries(before.artifactHashes)) {
          assert.equal(
            hashFile(path),
            hash,
            'Immutable baseline artifact changed: ' + path,
          );
        }
        for (const [path, snapshot] of Object.entries(before.sourceSnapshots)) {
          assert.equal(
            hashFile(join(resolve(baselinePath, '..'), String(snapshot))),
            before.hashes[path],
          );
        }
        const fixture = createMeshInstanceProject(output);
        files.push(...fixture.files);
        const originalScene = Object.keys(before.artifactHashes).find((p) =>
          p.endsWith('scenes\\main.game.json'),
        )!;
        assert(originalScene);
        assert.deepEqual(
          fixture.scene,
          JSON.parse(readFileSync(originalScene, 'utf8')),
          'Source fixture changed',
        );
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
          const work = report.staticMeshResources.meshInstanceOutputWork;
          assert.equal(work.main.bufferAllocations, 0);
          assert.equal(work.main.initialUploadBytes, 0);
          assert.equal(work.shadow.bufferAllocations, 0);
          assert.equal(work.shadow.initialUploadBytes, 0);
          assert.deepEqual(work.cached, {
            bufferAllocations: 512,
            bufferReleases: 0,
            outputUploads: 512,
            outputBytes: 512 * 148,
          });
          assert.equal(work.liveCachedOutputs, 512);
          assert.equal(work.residentCachedBufferBytes, 512 * 148);
          const original = Object.keys(before.artifactHashes).find((p) =>
            p.endsWith('player-' + frames + '.png'),
          )!;
          assert(original);
          assert.deepEqual(
            readRgbaCapture(capture).pixels,
            readRgbaCapture(original).pixels,
            'Cached main/depth changed actual surface pixels',
          );
          files.push(capture);
          rows.push(report);
        }
        assert.deepEqual(
          rows[0].staticMeshResources.meshInstanceOutputWork,
          rows[1].staticMeshResources.meshInstanceOutputWork,
        );
        raw('actual-cache-work', {
          rows,
          unchangedOneFrameAllocations: 0,
          unchangedOneFrameUploadBytes: 0,
          full600FrameQualification: 'NOT_RUN',
        });
        return {
          sourceStaticDrawables: 512,
          actualSurfaceFrames: 9,
          coldInstanceBytes: 75776,
          sharedMainAndShadow: true,
          unchangedExtraFrameAllocations: 0,
          unchangedExtraFrameUploadBytes: 0,
          immutableBeforePixels: 'EXACT',
          fullQualification: 'NOT_RUN',
        };
      },
    },
    ...[
      'native_mesh_instances::tests::unchanged_mesh_output_has_zero_hot_uploads_and_shared_shadow_buffer',
      'platform::render_pipeline::shadow_depth::tests::native_shadow_receiver_direct_light_only',
      'platform::render_pipeline::shadow_depth::tests::native_shadow_depth_mask_culling_and_mirror',
      'multisample_tests::multisample_resize_capture_and_mixed_pipelines',
    ].map((name) => ({
      id: 'actual-device-' + name.replaceAll('::', '-'),
      run() {
        const run = spawnSync(
          'cargo',
          [
            'test',
            '--locked',
            '-p',
            'ai-game-player',
            '--bin',
            'ai-game-player',
            name,
            '--',
            '--exact',
            '--include-ignored',
            '--test-threads=1',
            '--nocapture',
          ],
          { encoding: 'utf8', timeout: 300000, maxBuffer: 16 * 1024 * 1024 },
        );
        const log = join(output, name.replaceAll('::', '-') + '.log');
        writeFileSync(log, run.stdout + run.stderr);
        files.push(log);
        assert(!run.error);
        assert.equal(run.status, 0, run.stdout + run.stderr);
        assert.match(run.stdout, /1 passed; 0 failed; 0 ignored/u);
        return {
          executedRustCases: 1,
          failed: 0,
          ignored: 0,
          fullQualification: 'NOT_RUN',
        };
      },
    })),
  ],
  [
    ...nativeRuntimeEvidenceSources(),
    'scripts/engine/check-r15-mesh-instance-delivery.ts',
    'scripts/engine/mesh-instance-project-fixture.ts',
    'scripts/engine/directional-project-fixture.ts',
    'scripts/engine/point-light-project-fixture.ts',
    'scripts/fixtures/read-rgba-capture.ts',
    'docs/design/R15-MESH-INSTANCE-CACHE-CONTRACT.json',
    baselinePath,
    'target/debug/game-runtime.exe',
    'target/debug/ai-game-player.exe',
  ],
  () => files,
);
