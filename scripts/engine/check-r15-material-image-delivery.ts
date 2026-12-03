import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { buildSync } from 'esbuild';
import { captureMaterialViewport } from '../fixtures/material-viewport-capture.ts';
import { createMaterialImageProject } from './material-image-project-fixture.ts';
import { NativeProjectSession } from '../../studio/workspace/project-session-service.ts';
import { prepareNativePlayerPackage } from '../../studio/workspace/player-build-service.ts';
import { validateNativeMaterialBinding } from '../../studio/resource-validation/native-material-policy.ts';
import type { RuntimeRenderSnapshot } from '../../studio/contracts/runtime-session-protocol.ts';
import { nativeRuntimeEvidenceSources } from '../r10/native-runtime-sources.ts';
import { verifiedRustRegression } from '../r10/architecture-rust-regression.ts';
import { readRgbaCapture } from '../fixtures/read-rgba-capture.ts';
import { runEngineGate } from './evidence.ts';
mkdirSync('artifacts/engine-functional/r15-material-image-after', {
  recursive: true,
});
const output = mkdtempSync(
  resolve('artifacts/engine-functional/r15-material-image-after/run-'),
);
const files: string[] = [];
function raw(name: string, value: unknown) {
  const path = join(output, name + '.json');
  writeFileSync(path, JSON.stringify(value, null, 2) + '\n');
  files.push(path);
  return path;
}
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
  outdir: 'unused-image-evidence',
  metafile: true,
  logLevel: 'silent',
});
let fixture: ReturnType<typeof createMaterialImageProject>,
  pkg: ReturnType<typeof prepareNativePlayerPackage>['payload'];
const snapshots: RuntimeRenderSnapshot[] = [];
await runEngineGate(
  'R15',
  'r15-render-animation/1',
  'material-image-delivery',
  'SELECTED_SOURCE_ACTUAL_GPU_PARTIAL_NOT_ACCEPTED',
  [
    {
      id: 'ordinary-selected-image-SDK-save-new-process-independent-Player-and-detached-negatives',
      async run() {
        const regression = verifiedRustRegression();
        files.push(
          regression.report,
          ...regression.runs.map((r: { log: string }) => r.log),
        );
        fixture = createMaterialImageProject(output);
        files.push(...fixture.files);
        pkg = prepareNativePlayerPackage(
          fixture.root,
          {
            id: 'fixture:r15-material-images',
            name: 'Material data images',
            version: '1',
          },
          fixture.manifest.scene,
          '0.4.0-preview.1',
        ).payload;
        const packagePath = raw('source-package', pkg),
          session = await NativeProjectSession.open(
            fixture.root,
            resolve('target/debug/game-runtime.exe'),
            { render: true },
          );
        let restored: NativeProjectSession | undefined;
        try {
          for (let tick = 1; tick <= 7; tick++) {
            assert.equal((await session.advance([[]])).failure, null);
            const snapshot = session.renderSnapshot(1, tick)!;
            snapshots.push(snapshot);
            const observation = join(output, 'observe-' + tick + '.json'),
              request = raw('request-' + tick, { ticks: tick, inputs: [] });
            const run = spawnSync(
              resolve('target/debug/ai-game-player.exe'),
              [
                '--package',
                packagePath,
                '--observe-runtime',
                observation,
                '--request',
                request,
              ],
              {
                windowsHide: true,
                encoding: 'utf8',
                timeout: 60000,
                maxBuffer: 8 * 1024 * 1024,
              },
            );
            raw('observe-process-' + tick, {
              exit: run.status,
              error: run.error?.message,
              stdout: run.stdout,
              stderr: run.stderr,
            });
            assert(!run.error);
            assert.equal(run.status, 0, run.stdout + run.stderr);
            const observed = JSON.parse(readFileSync(observation, 'utf8'));
            files.push(observation);
            assert.equal(observed.status, 'completed');
            assert.deepEqual(observed.renderSnapshot.payload, snapshot.payload);
            if (tick === 3) {
              restored = await NativeProjectSession.open(
                fixture.root,
                resolve('target/debug/game-runtime.exe'),
                { render: true },
              );
              await restored.restore(await session.checkpoint());
              assert.deepEqual(
                restored.renderSnapshot(1, 0)?.payload,
                snapshot.payload,
              );
            } else if (tick > 3 && restored) {
              assert.equal((await restored.advance([[]])).failure, null);
              assert.deepEqual(
                restored.renderSnapshot(1, tick)?.payload,
                snapshot.payload,
              );
              assert.deepEqual(
                await restored.checkpoint(),
                await session.checkpoint(),
              );
            }
          }
        } finally {
          await restored?.close();
          await session.close();
        }
        const binding = (tick: number) =>
          snapshots[tick - 1]!.payload.drawables.find(
            (d) => d.objectId === 'fixture:mesh',
          )!.materialBinding!;
        assert.equal(binding(1).normalTexture, undefined);
        assert.equal(binding(2).normalTexture?.id, 'image:r15-normal');
        assert.equal(binding(3).metallicRoughnessTexture?.id, 'image:r15-mr');
        assert.equal(binding(4).normalTexture, undefined);
        assert.equal(binding(5).alpha, 'mask');
        assert.equal(binding(6).metallicRoughnessTexture, undefined);
        assert.equal(binding(7).mode, 'toon');
        for (const bad of [
          null,
          {},
          'image:r15-normal',
          { ...binding(2).normalTexture, kind: 'mesh' },
          { ...binding(2).normalTexture, derivedHash: null },
          { ...binding(2).normalTexture, projectPath: '../escape.png' },
        ])
          assert.throws(() =>
            validateNativeMaterialBinding({
              ...binding(2),
              normalTexture: bad,
            }),
          );
        raw('actual-sdk-snapshots', snapshots);
        return {
          actualSdkTicks: 7,
          independentPlayerProcesses: 7,
          restoreTick: 3,
          matchingFutureTicks: 4,
          malformedDetachedImageReferences: 6,
          fullQualification: 'NOT_RUN',
        };
      },
    },
    {
      id: 'actual-surface-and-EngineViewport-native-image-model-workers-linear-material-pixels-and-release',
      async run() {
        assert(
          fixture && pkg && snapshots.length === 7,
          'Missing preceding source evidence',
        );
        const packagePath = join(fixture.root, 'player.json'),
          players = [];
        writeFileSync(packagePath, JSON.stringify(pkg, null, 2) + '\n');
        files.push(packagePath);
        for (let tick = 1; tick <= 7; tick++) {
          const capture = join(output, 'player-' + tick + '.png');
          const run = spawnSync(
            resolve('target/debug/ai-game-player.exe'),
            [
              '--package',
              packagePath,
              '--smoke',
              '3',
              '--smoke-tick',
              String(tick),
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
          raw('surface-process-' + tick, {
            exit: run.status,
            error: run.error?.message,
            stdout: run.stdout,
            stderr: run.stderr,
          });
          assert(!run.error);
          assert.equal(run.status, 0, run.stdout + run.stderr);
          const report = JSON.parse(run.stdout);
          assert.equal(report.ok, true);
          assert.equal(report.framesPresented, 3);
          assert.equal(report.capturedGpuFrame, true);
          files.push(capture);
          players.push(report);
        }
        const studio = await captureMaterialViewport(
          output,
          fixture,
          snapshots,
          files,
          raw,
        );
        assert.deepEqual(studio.stable.before, studio.stable.after);
        assert.equal(studio.release.owned, 0);
        assert.equal(studio.modelReads, 1);
        assert.equal(studio.activeTasks, 0);
        assert(studio.maximum <= 2);
        assert(studio.reads >= 3 && studio.reads <= 5);
        const comparisons = [];
        for (let tick = 1; tick <= 7; tick++) {
          const studioPath = join(output, 'studio-' + tick + '.png');
          files.push(studioPath);
          const a = readRgbaCapture(join(output, 'player-' + tick + '.png')),
            b = readRgbaCapture(studioPath);
          assert.equal(a.width, 1280);
          assert.equal(a.height, 720);
          assert.equal(b.width, a.width);
          assert.equal(b.height, a.height);
          let squared = 0,
            large = 0,
            intersection = 0,
            union = 0,
            foregroundSquared = 0;
          for (let p = 0; p < a.width * a.height; p++) {
            let onA = false,
              onB = false,
              max = 0,
              local = 0;
            for (let c = 0; c < 3; c++) {
              const va = a.pixels[p * 4 + c]!,
                vb = b.pixels[p * 4 + c]!,
                delta = Math.abs(va - vb);
              onA ||= va > 16;
              onB ||= vb > 16;
              max = Math.max(max, delta);
              local += delta * delta;
            }
            squared += local;
            if (max > 32) large++;
            if (onA || onB) {
              union++;
              foregroundSquared += local;
            }
            if (onA && onB) intersection++;
          }
          const row = {
            tick,
            rmse: Math.sqrt(squared / (a.width * a.height * 3)),
            foregroundRmse: Math.sqrt(foregroundSquared / (union * 3)),
            largeDifferenceFraction: large / (a.width * a.height),
            silhouetteIou: intersection / union,
          };
          comparisons.push(row);
          raw('pixel-comparison-progress', comparisons);
          assert(union > 10000);
          assert(
            row.rmse <= 8 &&
              row.foregroundRmse <= 8 &&
              row.largeDifferenceFraction <= 0.02 &&
              row.silhouetteIou >= 0.98,
            JSON.stringify(row),
          );
        }
        const samples = [];
        for (const host of ['player', 'studio']) {
          const sample = (tick: number, x = 600) => {
            const frame = readRgbaCapture(
              join(output, host + '-' + tick + '.png'),
            );
            return [
              ...frame.pixels.subarray(
                (360 * frame.width + x) * 4,
                (360 * frame.width + x) * 4 + 3,
              ),
            ];
          };
          const delta = (a: number[], b: number[]) =>
            Math.max(...a.map((v, i) => Math.abs(v - b[i]!)));
          const initial = sample(1),
            normal = sample(2),
            both = sample(3),
            mr = sample(4),
            mask = sample(5),
            maskOpaqueHalf = sample(5, 760),
            cleared = sample(6, 760),
            toon = sample(7, 760);
          assert(
            delta(initial, normal) > 5,
            'Normal map did not change actual pixels',
          );
          assert(
            delta(normal, both) > 5,
            'MR map did not change actual pixels',
          );
          assert(
            delta(both, mr) > 5,
            'Clearing normal did not restore imported normal',
          );
          assert(delta(mr, mask) > 5, 'Source alpha mask not visible');
          assert(
            delta(maskOpaqueHalf, cleared) > 5,
            'Clearing MR did not restore source factors',
          );
          assert(
            delta(cleared, toon) > 5,
            'Source normal/Toon change not visible',
          );
          samples.push({
            host,
            initial,
            normal,
            both,
            mr,
            mask,
            maskOpaqueHalf,
            cleared,
            toon,
          });
        }
        raw('actual-two-host-pixels', {
          comparisons,
          samples,
          studio,
          players,
          linearAnalyticalChannelQualification: 'NOT_RUN',
          full600FrameQualification: 'NOT_RUN',
        });
        return {
          actualPlayerSurfaceFrames: 21,
          actualEngineViewportCaptures: 7,
          realModelWorkerReads: studio.modelReads,
          actualNativeImageReads: studio.reads,
          unchangedGpuAllocationsAndUploads: 0,
          ownedGpuHandlesAfterUnmount: 0,
          comparisons,
          samples,
          linearAnalyticalChannelQualification: 'NOT_RUN',
          shadowMaskAndMirroredTBNQualification: 'NOT_RUN',
          watcher: 'NOT_RUN_READONLY_SUBSCRIPTION_STUB',
          fullQualification: 'NOT_RUN',
        };
      },
    },
    {
      id: 'actual-device-linear-versus-srgb-sampling-warm-source-scalar-binding-reuse-and-release',
      run() {
        assert(fixture && snapshots.length === 7);
        const run = spawnSync(
          'cargo',
          [
            'test',
            '--locked',
            '-p',
            'ai-game-player',
            '--bin',
            'ai-game-player',
            'native_material_images::tests::actual_source_data_images_sample_linear_and_scalar_updates_reuse_material_bindings',
            '--',
            '--exact',
            '--include-ignored',
            '--test-threads=1',
            '--nocapture',
          ],
          {
            encoding: 'utf8',
            timeout: 300000,
            maxBuffer: 16 * 1024 * 1024,
            env: {
              ...process.env,
              AIGAME_R15_MATERIAL_IMAGE_ROOT: fixture.root,
              AIGAME_R15_MATERIAL_IMAGE_SNAPSHOTS: join(
                output,
                'actual-sdk-snapshots.json',
              ),
            },
          },
        );
        const log = join(output, 'actual-linear-data-gpu.log');
        writeFileSync(log, run.stdout + run.stderr);
        files.push(log);
        assert(!run.error);
        assert.equal(run.status, 0, run.stdout + run.stderr);
        assert.match(run.stdout, /1 passed; 0 failed; 0 ignored/u);
        const path = join(fixture.root, 'actual-material-data-gpu.json');
        const report = JSON.parse(readFileSync(path, 'utf8'));
        files.push(path);
        assert.equal(report.status, 'PASS');
        assert.equal(report.snapshots, 7);
        assert.equal(report.unchangedRepeatsPerSnapshot, 4);
        assert.equal(report.scalarInstanceBytes, 148);
        assert.equal(report.scalarGroupAllocations, 0);
        return {
          executedRustCases: 1,
          failed: 0,
          ignored: 0,
          sourceFrames: 35,
          normalSampled: report.normalSampled,
          mrSampled: report.mrSampled,
          sameImageSrgbSampled: report.sameImageSrgbSampled,
          scalarInstanceBytes: 148,
          scalarGroupAllocations: 0,
          fullQualification: 'NOT_RUN',
        };
      },
    },
  ],
  [
    ...nativeRuntimeEvidenceSources(),
    ...Object.keys(deps.metafile!.inputs),
    'scripts/engine/check-r15-material-image-delivery.ts',
    'scripts/engine/material-image-project-fixture.ts',
    'scripts/fixtures/material-viewport-capture.ts',
    'scripts/fixtures/normal-authored-glb.ts',
    'scripts/fixtures/model-png.ts',
    'scripts/fixtures/read-rgba-capture.ts',
    'docs/design/R15-MATERIAL-IMAGE-DELIVERY-CONTRACT.json',
    'node_modules/mikktspace/package.json',
    'node_modules/mikktspace/dist/main/mikktspace_main.js',
    'node_modules/mikktspace/dist/main/mikktspace_main_bg.wasm',
    'node_modules/electron/package.json',
    'target/debug/game-runtime.exe',
    'target/debug/ai-game-player.exe',
  ],
  () => files,
);
