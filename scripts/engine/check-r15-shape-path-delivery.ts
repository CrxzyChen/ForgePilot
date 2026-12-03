import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { buildSync } from 'esbuild';
import { createMixedShapeProject } from './mixed-shape-project-fixture.ts';
import { visibilitySourceEvidence } from '../fixtures/visibility-source-evidence.ts';
import { readRgbaCapture } from '../fixtures/read-rgba-capture.ts';
import { runEngineGate, hashFile } from './evidence.ts';
import { nativeRuntimeEvidenceSources } from '../r10/native-runtime-sources.ts';
import { NativeProjectSession } from '../../studio/workspace/project-session-service.ts';
import { captureMaterialViewport } from '../fixtures/material-viewport-capture.ts';
mkdirSync('artifacts/engine-functional/r15-shape-after', {
  recursive: true,
});
const output = mkdtempSync(
    resolve('artifacts/engine-functional/r15-shape-after/run-'),
  ),
  files: string[] = [];
const deps = buildSync({
  entryPoints: [
    'studio/electron/renderer/EngineViewport.tsx',
    'scripts/fixtures/visibility-source-evidence.ts',
    'scripts/engine/mixed-shape-project-fixture.ts',
    'studio/electron/native-image-resource.ts',
    'studio/model/model-import-preview-executor.ts',
    'studio/model/model-import-preview-worker.ts',
  ],
  bundle: true,
  platform: 'node',
  packages: 'external',
  write: false,
  outdir: 'unused-shape-after',
  metafile: true,
  logLevel: 'silent',
});
const baselinePath =
  'artifacts/engine-functional/R15/shape-path-before/run-7tYhDs/result.json';
await runEngineGate(
  'R15',
  'r15-render-animation/1',
  'shape-path-delivery',
  'SELECTED_SOURCE_ACTUAL_GPU_PARTIAL_NOT_ACCEPTED',
  [
    {
      id: 'ordinary64-rectangle2mesh-mixed-SDK-save-independent-Player-linear-default-and-real-EngineViewport',
      async run() {
        const before = JSON.parse(readFileSync(baselinePath, 'utf8'));
        assert.equal(before.status, 'PASS');
        assert.equal(before.scope, 'BASELINE');
        for (const [p, hash] of Object.entries(before.artifactHashes))
          assert.equal(hashFile(p), hash);
        const { players, studio, snapshots } = await visibilitySourceEvidence(
          output,
          files,
          {
            create: createMixedShapeProject,
            ticks: 7,
            drawables: 66,
            imageReads: 0,
            mode: 'game',
          },
        );
        assert(
          snapshots.every(
            (s) =>
              s.payload.drawables.filter((d) => d.space === '2d').length === 64,
          ),
        );
        assert(
          snapshots.every(
            (s) => s.payload.cameras.filter((c) => c.primary).length === 2,
          ),
        );
        assert(
          snapshots[0]!.payload.drawables.some(
            (d) => d.space === '2d' && d.layer === -100,
          ),
        );
        const comparisons = [];
        for (let tick = 1; tick <= 7; tick++) {
          const a = readRgbaCapture(join(output, 'player-' + tick + '.png')),
            b = readRgbaCapture(join(output, 'studio-' + tick + '.png'));
          assert.equal(a.width, 1280);
          assert.equal(a.height, 720);
          assert.equal(b.width, a.width);
          assert.equal(b.height, a.height);
          let square = 0,
            foreground = 0,
            union = 0,
            intersection = 0,
            large = 0;
          for (let p = 0; p < a.width * a.height; p++) {
            let local = 0,
              onA = false,
              onB = false,
              max = 0;
            for (let c = 0; c < 3; c++) {
              const va = a.pixels[p * 4 + c]!,
                vb = b.pixels[p * 4 + c]!,
                d = Math.abs(va - vb);
              local += d * d;
              onA ||= va > 16;
              onB ||= vb > 16;
              max = Math.max(max, d);
            }
            square += local;
            if (onA || onB) {
              union++;
              foreground += local;
            }
            if (onA && onB) intersection++;
            if (max > 32) large++;
          }
          const row = {
            tick,
            rmse: Math.sqrt(square / (a.width * a.height * 3)),
            foregroundRmse: Math.sqrt(foreground / (union * 3)),
            largeDifferenceFraction: large / (a.width * a.height),
            silhouetteIou: intersection / union,
          };
          comparisons.push(row);
          const path = join(output, 'pixel-parity-progress.json');
          writeFileSync(path, JSON.stringify(comparisons, null, 2) + '\n');
          if (!files.includes(path)) files.push(path);
          assert(union > 10000);
          assert(
            row.rmse <= 8 &&
              row.foregroundRmse <= 8 &&
              row.largeDifferenceFraction <= 0.02 &&
              row.silhouetteIou >= 0.98,
            JSON.stringify(row),
          );
        }
        const at = (host: string, tick: number) =>
          readRgbaCapture(join(output, host + '-' + tick + '.png')).pixels;
        // The same negative-layer rectangle overlays 3D. Color, alpha,
        // layer and 3D shadow writes must actually change pixels.
        for (const host of ['player', 'studio'])
          for (const [a, b] of [
            [1, 2],
            [2, 3],
            [3, 4],
          ])
            assert.notDeepEqual(at(host, a!), at(host, b!));
        for (const host of ['player', 'studio']) {
          for (const tick of [5, 6, 7])
            assert.deepEqual(at(host, 4), at(host, tick));
        }
        assert(studio.maximum <= 2);
        assert.equal(studio.activeTasks, 0);
        assert.deepEqual(studio.stable.before, studio.stable.after);
        assert.equal(studio.release.owned, 0);
        return {
          actualSdkTicks: 7,
          restoreTick: 3,
          matchingFutureTicks: 4,
          independentPlayerProcesses: 7,
          actualPlayerSurfaceFrames: players.reduce(
            (n, p) => n + p.framesPresented,
            0,
          ),
          actualEngineViewportCaptures: 7,
          sourceShapes: 64,
          sourceMeshes: 2,
          comparisons,
          studioStaticGpuAllocationsAndUploads: 0,
          playerPrimitiveBatchStaticUpload: 'PARTIAL_CACHE_VERIFIED_SEPARATELY_FULL_P82_C4_NOT_RUN',
          finalOwnedHandles: 0,
          full600FrameQualification: 'NOT_RUN',
          unsupportedShapeAndWeakSchemaGate: 'REMAINING_P82_C2_NOT_ACCEPTED',
          switchResize: 'NOT_THIS_CASE',
        };
      },
    },
    {
      id: 'ordinary-shape-only-mixed-pure3D-pure2D-switch-resize-return-same-pixels-and-dispose-one-context',
      async run() {
        const directory = join(output, 'lifecycle');
        mkdirSync(directory);
        const fixture = createMixedShapeProject(directory);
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
          const p = join(directory, name + '.json');
          writeFileSync(p, JSON.stringify(value, null, 2) + '\n');
          files.push(p);
          return p;
        };
        const studio = await captureMaterialViewport(
          directory,
          fixture,
          [snapshot],
          files,
          raw,
          'game',
          true,
        );
        assert.equal(studio.lifecycle.length, 6);
        const original = readRgbaCapture(join(directory, 'studio-1.png'));
        files.push(join(directory, 'studio-1.png'));
        for (const row of studio.lifecycle) {
          const path = join(directory, 'studio-' + row.name + '.png');
          files.push(path);
          const frame = readRgbaCapture(path);
          assert.equal(frame.width, row.width);
          assert.equal(frame.height, row.height);
          if (row.name.startsWith('mixed-return'))
            assert.deepEqual(frame.pixels, original.pixels);
          else assert(frame.pixels.some((v) => v > 16));
        }
        assert.deepEqual(studio.stable.before, studio.stable.after);
        assert.equal(studio.release.owned, 0);
        assert.equal(studio.activeTasks, 0);
        assert(studio.maximum <= 2);
        const vao = studio.samples[0].vaoDiagnostics;
        assert(
          vao.some(
            (v: any) =>
              v.args[1] === 2 &&
              v.args[4] === 0 &&
              v.bufferPrefix.join(',') === '0,0,1,0,1,1,0,0,1,1,0,1',
          ),
        );
        assert(vao.some((v: any) => v.args[1] === 3 && v.args[4] === 24));
        return {
          actualEngineViewportCaptures: 7,
          actualSourceSdkTicks: 1,
          switches: studio.lifecycle,
          contextIdentity: 'SAME_OWNED_CONTEXT',
          returnedPixels: 'EXACT',
          distinctVertexLayouts: 'VERIFIED',
          unchangedGpuAllocationsAndUploads: 0,
          finalOwnedHandles: 0,
          full600FrameQualification: 'NOT_RUN',
        };
      },
    },
  ],
  [
    ...nativeRuntimeEvidenceSources(),
    ...Object.keys(deps.metafile!.inputs),
    'scripts/engine/check-r15-shape-path-delivery.ts',
    'scripts/engine/mixed-shape-project-fixture.ts',
    'scripts/engine/sprite-project-fixture.ts',
    'scripts/engine/directional-project-fixture.ts',
    'scripts/engine/point-light-project-fixture.ts',
    'scripts/fixtures/read-rgba-capture.ts',
    'docs/design/R15-MIXED-RENDER-DELIVERY-CONTRACT.json',
    baselinePath,
    'target/debug/game-runtime.exe',
    'target/debug/ai-game-player.exe',
    'node_modules/electron/package.json',
    'node_modules/mikktspace/package.json',
    'node_modules/mikktspace/dist/main/mikktspace_main.js',
    'node_modules/mikktspace/dist/main/mikktspace_main_bg.wasm',
    'studio/electron/renderer/styles.css',
  ],
  () => files,
);
