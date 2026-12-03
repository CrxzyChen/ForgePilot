import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { buildSync } from 'esbuild';
import {
  createMaterialFeatureProject,
  type MaterialFeature,
} from './material-feature-project-fixture.ts';
import { captureMaterialViewport } from '../fixtures/material-viewport-capture.ts';
import { readRgbaCapture } from '../fixtures/read-rgba-capture.ts';
import { NativeProjectSession } from '../../studio/workspace/project-session-service.ts';
import { prepareNativePlayerPackage } from '../../studio/workspace/player-build-service.ts';
import type { RuntimeRenderSnapshot } from '../../studio/contracts/runtime-session-protocol.ts';
import { nativeRuntimeEvidenceSources } from '../r10/native-runtime-sources.ts';
import { verifiedRustRegression } from '../r10/architecture-rust-regression.ts';
import { runEngineGate } from './evidence.ts';

mkdirSync('artifacts/engine-functional/r15-material-features', {
  recursive: true,
});
const output = mkdtempSync(
    resolve('artifacts/engine-functional/r15-material-features/run-'),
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
  outdir: 'unused-material-features',
  metafile: true,
  logLevel: 'silent',
});
const features: MaterialFeature[] = [
  'imported',
  'mirror',
  'mask-shadow',
  'toon-bands',
  'mr-channels',
];
await runEngineGate(
  'R15',
  'r15-render-animation/1',
  'material-features',
  'SELECTED_SOURCE_ACTUAL_GPU_PARTIAL_NOT_ACCEPTED',
  features.map((feature) => ({
    id: 'ordinary-source-two-host-' + feature,
    async run() {
      const regression = verifiedRustRegression();
      files.push(
        regression.report,
        ...regression.runs.map((r: { log: string }) => r.log),
      );
      const directory = join(output, feature);
      mkdirSync(directory);
      const raw = (name: string, value: unknown) => {
        const path = join(directory, name + '.json');
        writeFileSync(path, JSON.stringify(value, null, 2) + '\n');
        files.push(path);
        return path;
      };
      const fixture = createMaterialFeatureProject(directory, feature);
      files.push(...fixture.files);
      const pkg = prepareNativePlayerPackage(
        fixture.root,
        { id: 'fixture:r15-material-' + feature, name: feature, version: '1' },
        fixture.manifest.scene,
        '0.4.0-preview.1',
      ).payload;
      const packagePath = join(fixture.root, 'player.json');
      writeFileSync(packagePath, JSON.stringify(pkg, null, 2) + '\n');
      files.push(packagePath);
      const snapshots: RuntimeRenderSnapshot[] = [];
      const session = await NativeProjectSession.open(
        fixture.root,
        resolve('target/debug/game-runtime.exe'),
        { render: true },
      );
      let restored: NativeProjectSession | undefined;
      const restoreTick = Math.floor(fixture.ticks / 2);
      try {
        for (let tick = 1; tick <= fixture.ticks; tick++) {
          assert.equal((await session.advance([[]])).failure, null);
          const snapshot = session.renderSnapshot(1, tick)!;
          assert(snapshot);
          snapshots.push(snapshot);
          if (tick === restoreTick) {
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
          } else if (tick > restoreTick && restored) {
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
          const observe = join(directory, 'observe-' + tick + '.json'),
            request = raw('request-' + tick, { ticks: tick, inputs: [] });
          const observed = spawnSync(
            resolve('target/debug/ai-game-player.exe'),
            [
              '--package',
              packagePath,
              '--observe-runtime',
              observe,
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
            exit: observed.status,
            error: observed.error?.message,
            stdout: observed.stdout,
            stderr: observed.stderr,
          });
          assert(!observed.error);
          assert.equal(observed.status, 0, observed.stdout + observed.stderr);
          const value = JSON.parse(readFileSync(observe, 'utf8'));
          files.push(observe);
          assert.equal(value.status, 'completed');
          assert.deepEqual(value.renderSnapshot.payload, snapshot.payload);
        }
      } finally {
        await restored?.close();
        await session.close();
      }
      raw('actual-sdk-snapshots', snapshots);
      const players = [];
      for (let tick = 1; tick <= fixture.ticks; tick++) {
        const capture = join(directory, 'player-' + tick + '.png');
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
        directory,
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
      const frames = (host: string, tick: number) =>
        readRgbaCapture(join(directory, host + '-' + tick + '.png'));
      const comparisons = [];
      for (let tick = 1; tick <= fixture.ticks; tick++) {
        files.push(join(directory, 'studio-' + tick + '.png'));
        const a = frames('player', tick),
          b = frames('studio', tick);
        assert.equal(a.width, 1280);
        assert.equal(a.height, 720);
        assert.equal(b.width, a.width);
        assert.equal(b.height, a.height);
        let squared = 0,
          large = 0,
          intersection = 0,
          union = 0,
          foreground = 0;
        for (let p = 0; p < a.width * a.height; p++) {
          let onA = false,
            onB = false,
            max = 0,
            local = 0;
          for (let c = 0; c < 3; c++) {
            const va = a.pixels[p * 4 + c]!,
              vb = b.pixels[p * 4 + c]!,
              d = Math.abs(va - vb);
            onA ||= va > 16;
            onB ||= vb > 16;
            max = Math.max(max, d);
            local += d * d;
          }
          squared += local;
          if (max > 32) large++;
          if (onA || onB) {
            union++;
            foreground += local;
          }
          if (onA && onB) intersection++;
        }
        const row = {
          tick,
          rmse: Math.sqrt(squared / (a.width * a.height * 3)),
          foregroundRmse: Math.sqrt(foreground / (union * 3)),
          largeDifferenceFraction: large / (a.width * a.height),
          silhouetteIou: intersection / union,
        };
        comparisons.push(row);
        raw('pixel-parity-progress', comparisons);
        assert(union > 10000);
        assert(
          row.rmse <= 8 &&
            row.foregroundRmse <= 8 &&
            row.largeDifferenceFraction <= 0.02 &&
            row.silhouetteIou >= 0.98,
          JSON.stringify(row),
        );
      }
      const observations = [];
      const delta = (a: number[], b: number[]) =>
        Math.max(...a.map((v, i) => Math.abs(v - b[i]!)));
      for (const host of ['player', 'studio']) {
        const sample = (tick: number, x = 600, y = 360) => {
          const image = frames(host, tick);
          return [
            ...image.pixels.subarray(
              (y * image.width + x) * 4,
              (y * image.width + x) * 4 + 3,
            ),
          ];
        };
        const same = (a: number, b: number) => {
          const x = frames(host, a),
            y = frames(host, b);
          for (let row = 200; row < 520; row++)
            assert.deepEqual(
              x.pixels.subarray(
                (row * x.width + 440) * 4,
                (row * x.width + 840) * 4,
              ),
              y.pixels.subarray(
                (row * y.width + 440) * 4,
                (row * y.width + 840) * 4,
              ),
              host + ' return frame ' + a + '/' + b,
            );
        };
        const samples = Array.from({ length: fixture.ticks }, (_, i) =>
          sample(i + 1),
        );
        raw(host + '-feature-progress', { samples });
        if (feature === 'imported') {
          same(1, 5);
          same(1, 8);
          same(1, 10);
          assert(
            delta(samples[0]!, samples[1]!) > 5,
            'source normal override did not replace imported scale/map',
          );
          assert(
            delta(samples[1]!, samples[2]!) > 5,
            'source MR override not visible',
          );
          assert(
            delta(samples[2]!, samples[3]!) > 5,
            'clearing normal did not restore imported map/scale',
          );
          assert(
            delta(samples[3]!, samples[4]!) > 5,
            'clearing MR did not restore imported map',
          );
          assert(
            delta(samples[4]!, samples[5]!) > 5,
            'source color did not multiply imported color',
          );
          assert(
            delta(samples[7]!, samples[8]!) > 1,
            'scalar roughness did not apply to imported map',
          );
        } else if (feature === 'mirror') {
          same(2, 3);
          same(2, 5);
          same(1, 6);
          same(2, 7);
          assert(delta(samples[0]!, samples[1]!) > 5, 'normal map missing');
          assert(
            delta(samples[2]!, samples[3]!) > 10,
            'Y mirror did not change mapped world normal',
          );
        } else if (feature === 'toon-bands') {
          same(2, 4);
          const encoded = (linear: number) =>
            Math.round(
              Math.min(
                1,
                linear <= 0.0031308
                  ? linear * 12.92
                  : 1.055 * linear ** (1 / 2.4) - 0.055,
              ) * 255,
            );
          const expected = [0, 0.5, 1].map((band) =>
            encoded((0.2 + 0.8 * band) * 1.22),
          );
          for (let i = 0; i < 3; i++)
            for (const value of samples[i]!)
              assert(
                Math.abs(value - expected[i]!) <= 1,
                'actual Toon band ' +
                  i +
                  ': ' +
                  samples[i] +
                  ' expected ' +
                  expected[i],
              );
        } else if (feature === 'mr-channels') {
          same(1, 2);
          same(1, 5);
          assert(
            delta(samples[1]!, samples[2]!) > 1,
            'MR green did not control roughness',
          );
          assert(
            delta(samples[2]!, samples[3]!) > 5,
            'MR blue did not control metallic',
          );
        }
        observations.push({ host, samples });
      }
      let shadow: any = null;
      if (feature === 'mask-shadow') {
        const rows = [];
        for (const [name, off, on] of [
          ['opaque', 1, 2],
          ['mask', 4, 3],
          ['mirror-mask', 5, 6],
          ['mirror-opaque', 8, 7],
        ] as const) {
          const masks: Set<number>[] = [];
          for (const host of ['player', 'studio']) {
            const a = frames(host, off),
              b = frames(host, on),
              mask = new Set<number>();
            for (let p = 0; p < a.width * a.height; p++)
              if (a.pixels[p * 4]! - b.pixels[p * 4]! > 20) mask.add(p);
            assert(mask.size > 500, name + ' no actual shadow');
            masks.push(mask);
          }
          const intersection = [...masks[0]!].filter((p) =>
              masks[1]!.has(p),
            ).length,
            union = new Set([...masks[0]!, ...masks[1]!]).size;
          const row = {
            name,
            player: masks[0]!.size,
            studio: masks[1]!.size,
            iou: intersection / union,
          };
          rows.push(row);
          raw('shadow-progress', rows);
          assert(row.iou >= 0.95, 'shadow IoU ' + JSON.stringify(row));
        }
        for (const host of ['player', 'studio'] as const) {
          assert(
            rows[1]![host] / rows[0]![host] > 0.35 &&
              rows[1]![host] / rows[0]![host] < 0.65,
            'mask did not remove half shadow',
          );
          assert(
            rows[2]![host] / rows[3]![host] > 0.35 &&
              rows[2]![host] / rows[3]![host] < 0.65,
            'mirrored mask did not remove half shadow',
          );
          const opaque = frames(host, 1),
            mask = frames(host, 4),
            mirrored = frames(host, 5);
          let removed = 0,
            changed = 0;
          for (let y = 180; y < 540; y++)
            for (let x = 455; x < 630; x++) {
              const p = (y * 1280 + x) * 4;
              if (Math.abs(mask.pixels[p]! - opaque.pixels[p]!) > 20) removed++;
              if (Math.abs(mask.pixels[p]! - mirrored.pixels[p]!) > 20)
                changed++;
            }
          assert(
            removed > 10000 && changed > 20000,
            'actual main mask/mirror pixels absent',
          );
        }
        shadow = rows;
      }
      raw('actual-feature-result', {
        status: 'PASS',
        feature,
        observations,
        shadow,
        comparisons,
        studio,
        players,
        restoreTick,
        futureTicks: fixture.ticks - restoreTick,
        qualification: 'PARTIAL_NOT_ACCEPTED',
        full600FrameQualification: 'NOT_RUN',
      });
      return {
        feature,
        actualSdkTicks: fixture.ticks,
        independentPlayerProcesses: fixture.ticks,
        actualPlayerSurfaceFrames: fixture.ticks * 3,
        actualEngineViewportCaptures: fixture.ticks,
        restoreTick,
        matchingFutureTicks: fixture.ticks - restoreTick,
        comparisons,
        observations,
        shadow,
        unchangedGpuAllocationsAndUploads: 0,
        ownedGpuHandlesAfterUnmount: 0,
        fullQualification: 'NOT_RUN',
      };
    },
  })),
  [
    ...nativeRuntimeEvidenceSources(),
    ...Object.keys(deps.metafile!.inputs),
    'scripts/engine/check-r15-material-features.ts',
    'scripts/engine/material-feature-project-fixture.ts',
    'scripts/engine/material-image-project-fixture.ts',
    'scripts/fixtures/material-viewport-capture.ts',
    'scripts/fixtures/model-png.ts',
    'scripts/fixtures/normal-authored-glb.ts',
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
