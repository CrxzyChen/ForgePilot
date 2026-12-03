import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createMixedShapeProject } from './mixed-shape-project-fixture.ts';
import { prepareNativePlayerPackage } from '../../studio/workspace/player-build-service.ts';
import { nativeRuntimeEvidenceSources } from '../r10/native-runtime-sources.ts';
import { verifiedRustRegression } from '../r10/architecture-rust-regression.ts';
import { readRgbaCapture } from '../fixtures/read-rgba-capture.ts';
import { hashFile, runEngineGate } from './evidence.ts';
import contract from '../../docs/design/R15-PRIMITIVE-INSTANCE-CACHE-CONTRACT.json' with { type: 'json' };

const baseline = contract.baseline;
mkdirSync('artifacts/engine-functional/r15-primitive-cache-after', {
  recursive: true,
});
const output = mkdtempSync(
    resolve('artifacts/engine-functional/r15-primitive-cache-after/run-'),
  ),
  files: string[] = [baseline];
const raw = (name: string, value: unknown) => {
  const p = join(output, name + '.json');
  writeFileSync(p, JSON.stringify(value, null, 2) + '\n');
  files.push(p);
  return p;
};
await runEngineGate(
  'R15',
  'r15-render-animation/1',
  'primitive-cache-delivery',
  'SELECTED_ACTUAL_GPU_PARTIAL_NOT_ACCEPTED',
  [
    {
      id: 'fresh64-ordinary-rectangles-zero-stable-frame-work-and-exact-independent-before-pixels',
      run() {
        assert(contract.frozen);
        const regression = verifiedRustRegression();
        files.push(
          regression.report,
          ...regression.runs.map((r: { log: string }) => r.log),
        );
        const before = JSON.parse(readFileSync(baseline, 'utf8'));
        assert.equal(before.status, 'PASS');
        assert.equal(before.scope, 'BASELINE');
        for (const [path, hash] of Object.entries(before.artifactHashes))
          assert.equal(
            hashFile(path),
            hash,
            'Immutable artifact changed: ' + path,
          );
        for (const [path, snapshot] of Object.entries(before.sourceSnapshots))
          assert.equal(
            hashFile(join(resolve(baseline, '..'), String(snapshot))),
            before.hashes[path],
          );
        const fixture = createMixedShapeProject(output);
        files.push(...fixture.files);
        const original = Object.keys(before.artifactHashes).find((p) =>
          p.endsWith('scenes\\main.game.json'),
        )!;
        assert(original);
        assert.deepEqual(
          fixture.scene,
          JSON.parse(readFileSync(original, 'utf8')),
        );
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
          files.push(capture);
          rows.push(report);
          assert.deepEqual(
            report.staticMeshResources.primitiveInstanceOutputWork,
            {
              bufferAllocations: 1,
              bufferReleases: 0,
              // The ordinary smoke path presents while reaching Tick4:
              // cold64 records, one color record, then64 reordered records.
              outputUploads: 3,
              outputBytes: 3328 + 52 + 3328,
            },
          );
          assert.equal(
            report.staticMeshResources.primitiveCachedOutputCount,
            1,
          );
          assert.equal(
            report.staticMeshResources.primitiveCachedPayloadBytes,
            3328,
          );
          const previous = Object.keys(before.artifactHashes).find((p) =>
            p.endsWith('player-' + frames + '.png'),
          )!;
          assert(previous);
          assert.deepEqual(
            readRgbaCapture(capture).pixels,
            readRgbaCapture(previous).pixels,
            'Rectangle cache changed actual pixels',
          );
        }
        assert.deepEqual(
          rows[0].staticMeshResources.primitiveInstanceOutputWork,
          rows[1].staticMeshResources.primitiveInstanceOutputWork,
        );
        return {
          sourceRectangles: 64,
          sourceMeshes: 2,
          actualSurfaceFrames: 9,
          coldAllocationCount: 1,
          coldOutputBytes: 3328,
          actualScheduledColorUpdateBytes: 52,
          actualScheduledLayerReorderBytes: 3328,
          unchangedExtraFrameAllocations: 0,
          unchangedExtraFrameUploads: 0,
          unchangedExtraFrameBytes: 0,
          beforePixels: 'EXACT',
          full600FrameQualification: 'NOT_RUN',
        };
      },
    },
    {
      id: 'explicit-real-GPU-rectangle-partial-update-budget-removal-release-and-device-rebuild',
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
            'native_primitive_instances::tests::rectangle_cache_real_gpu_static_partial_updates_budgets_release_and_new_device',
            '--',
            '--ignored',
            '--exact',
            '--test-threads=1',
          ],
          {
            windowsHide: true,
            encoding: 'utf8',
            timeout: 120000,
            maxBuffer: 16 * 1024 * 1024,
          },
        );
        const log = join(output, 'actual-gpu-cache.log');
        writeFileSync(log, run.stdout + run.stderr);
        files.push(log);
        assert(!run.error);
        assert.equal(run.status, 0, run.stdout + run.stderr);
        assert.match(run.stdout, /1 passed; 0 failed; 0 ignored/u);
        return {
          explicitGpuCases: 1,
          staticRedraws: 10,
          singleChangedRecordUploadBytes: 52,
          invalidAndBudget: 'REJECTED_WITHOUT_CACHE_PUBLICATION',
          releaseAndNewDevice: 'VERIFIED',
          wholeSuiteDeviceIgnore: 'PRESERVED_NOT_GLOBAL_ACCEPTANCE',
          fullFrameQualification: 'NOT_RUN',
        };
      },
    },
  ],
  [
    ...nativeRuntimeEvidenceSources(),
    'scripts/engine/check-r15-primitive-cache-delivery.ts',
    'scripts/engine/mixed-shape-project-fixture.ts',
    'scripts/engine/mixed-render-project-fixture.ts',
    'scripts/engine/sprite-project-fixture.ts',
    'scripts/engine/directional-project-fixture.ts',
    'scripts/engine/point-light-project-fixture.ts',
    'scripts/fixtures/read-rgba-capture.ts',
    'docs/design/R15-PRIMITIVE-INSTANCE-CACHE-CONTRACT.json',
    baseline,
    'schemas/native-shape2d-component.json',
    'target/debug/game-runtime.exe',
    'target/debug/ai-game-player.exe',
  ],
  () => files,
);
