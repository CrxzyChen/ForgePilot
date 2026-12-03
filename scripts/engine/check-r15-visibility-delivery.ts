import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { buildSync } from 'esbuild';
import { visibilitySourceEvidence } from '../fixtures/visibility-source-evidence.ts';
import { captureMaterialViewport } from '../fixtures/material-viewport-capture.ts';
import { createOffCameraShadowProject } from './off-camera-shadow-project-fixture.ts';
import { readRgbaCapture } from '../fixtures/read-rgba-capture.ts';
import {
  conservativeFrustumVisible,
  vertexBounds,
} from '../../studio/engine-math/conservative-frustum.ts';
import { nativeRuntimeEvidenceSources } from '../r10/native-runtime-sources.ts';
import { verifiedRustRegression } from '../r10/architecture-rust-regression.ts';
import { runEngineGate, hashFile } from './evidence.ts';
mkdirSync('artifacts/engine-functional/r15-visibility-after', {
  recursive: true,
});
const output = mkdtempSync(
    resolve('artifacts/engine-functional/r15-visibility-after/run-'),
  ),
  files: string[] = [];
const baselinePath =
  'artifacts/engine-functional/R15/visibility-before/run-gRRpO3/result.json';
const before = JSON.parse(readFileSync(baselinePath, 'utf8'));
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
  outdir: 'unused-visibility-after',
  metafile: true,
  logLevel: 'silent',
});
const raw = (directory: string, name: string, value: unknown) => {
  const path = join(directory, name + '.json');
  writeFileSync(path, JSON.stringify(value, null, 2) + '\n');
  files.push(path);
  return path;
};
function parity(directory: string, ticks: number) {
  const result = [];
  for (let tick = 1; tick <= ticks; tick++) {
    const a = readRgbaCapture(join(directory, 'player-' + tick + '.png')),
      b = readRgbaCapture(join(directory, 'studio-' + tick + '.png'));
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
    result.push(row);
    raw(directory, 'pixel-parity-progress', result);
    assert(union > 10000);
    assert(
      row.rmse <= 8 &&
        row.foregroundRmse <= 8 &&
        row.largeDifferenceFraction <= 0.02 &&
        row.silhouetteIou >= 0.98,
      JSON.stringify(row),
    );
  }
  return result;
}
await runEngineGate(
  'R15',
  'r15-render-animation/1',
  'visibility-delivery',
  'SELECTED_SOURCE_ACTUAL_GPU_PARTIAL_NOT_ACCEPTED',
  [
    {
      id: 'pure-homogeneous-boundary-near-outline-mirror-shear-and-invalid-candidates',
      run() {
        const bounds = { min: [-0.5, -0.5, -0.5], max: [0.5, 0.5, 0.5] },
          identity = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
        const moved = (x: number, y: number, z: number) => {
          const matrix = [...identity];
          matrix[12] = x;
          matrix[13] = y;
          matrix[14] = z;
          return matrix;
        };
        const checks = [
          [0, 0, 0, true],
          [3, 0, 0.5, false],
          [0, 0, -2, false],
          [0, 0, 2, false],
          [0, 0, -0.5, true],
          [1.5, 0, 0.5, true],
          [1.5002, 0, 0.5, false],
        ] as const;
        for (const [x, y, z, expected] of checks)
          assert.equal(
            conservativeFrustumVisible(bounds, moved(x, y, z), 'zero-to-one'),
            expected,
          );
        assert.equal(
          conservativeFrustumVisible(
            bounds,
            moved(0, 0, -0.8),
            'minus-one-to-one',
          ),
          true,
        );
        assert.equal(
          conservativeFrustumVisible(bounds, moved(0, 0, -0.8), 'zero-to-one'),
          false,
        );
        assert(
          conservativeFrustumVisible(
            bounds,
            moved(1.7, 0, 0.5),
            'zero-to-one',
            0.3,
          ),
        );
        const mirror = [...identity];
        mirror[0] = -2;
        mirror[5] = 3;
        mirror[10] = 0.2;
        assert(conservativeFrustumVisible(bounds, mirror, 'zero-to-one'));
        const shear = [...identity];
        shear[4] = 4;
        shear[12] = 2;
        assert(conservativeFrustumVisible(bounds, shear, 'zero-to-one'));
        assert.deepEqual(
          vertexBounds([-2, 1, 3, 9, 9, 9, 4, -5, 2, 0, 0, 0], 6),
          { min: [-2, -5, 2], max: [4, 1, 3] },
        );
        for (const bad of [
          { min: [NaN, 0, 0], max: [1, 1, 1] },
          { min: [1, 1, 1], max: [0, 0, 0] },
        ])
          assert.throws(() =>
            conservativeFrustumVisible(bad, identity, 'zero-to-one'),
          );
        assert.throws(() =>
          conservativeFrustumVisible(
            bounds,
            [Infinity, ...identity.slice(1)],
            'zero-to-one',
          ),
        );
        assert.throws(() =>
          conservativeFrustumVisible(bounds, identity, 'zero-to-one', -1),
        );
        assert.throws(() => vertexBounds([NaN, 0, 0]));
        assert.throws(() => vertexBounds([0, 0], 2));
        return {
          analyticalCases: 15,
          publicSdkOperationsAdded: 0,
          gpu: 'NOT_THIS_CASE',
        };
      },
    },
    {
      id: 'fresh512-ordinary-SDK-save-two-host-camera-cull-revisit-zero-static-work-and-before-pixels',
      async run() {
        const regression = verifiedRustRegression();
        files.push(
          regression.report,
          ...regression.runs.map((r: { log: string }) => r.log),
        );
        assert.equal(before.status, 'PASS');
        assert.equal(before.scope, 'BASELINE');
        for (const [path, hash] of Object.entries(before.artifactHashes))
          assert.equal(hashFile(path), hash);
        for (const [path, snapshot] of Object.entries(before.sourceSnapshots))
          assert.equal(
            hashFile(
              join(
                resolve(
                  'artifacts/engine-functional/R15/visibility-before/run-gRRpO3',
                ),
                String(snapshot),
              ),
            ),
            before.hashes[path],
          );
        const directory = join(output, 'source512');
        mkdirSync(directory);
        const { players, studio, snapshots, root } =
          await visibilitySourceEvidence(directory, files);
        const work = players.map(
            (p) => p.staticMeshResources.visibilityLastFrameWork,
          ),
          ratios = work.map((w) => w.mainSubmissions / w.mainCandidates);
        assert(ratios[0]! < 0.1 && ratios[0]! > 0, 'tight camera not culled');
        assert.equal(ratios[1], 1, 'wide camera falsely culled');
        assert.equal(ratios[2], ratios[0]);
        assert.equal(ratios[4], ratios[0]);
        assert.equal(ratios[6], ratios[0]);
        assert(
          ratios[5]! < 1 && ratios[5]! > ratios[0]!,
          'perspective not recomputed',
        );
        for (const [i, w] of work.entries()) {
          assert.equal(w.mainCandidates, w.mainCulled + w.mainSubmissions);
          assert.equal(
            w.shadowCandidates,
            w.shadowCulled + w.shadowSubmissions,
          );
          assert(
            w.shadowSubmissions > w.mainSubmissions || i === 1,
            'main camera wrongly gated shadow',
          );
          const resource = players[i]!.staticMeshResources;
          assert.equal(
            resource.meshInstanceOutputWork.cached.bufferAllocations,
            512,
          );
          assert.equal(
            resource.meshInstanceOutputWork.cached.outputUploads,
            512,
          );
          assert.equal(
            resource.meshInstanceOutputWork.main.bufferAllocations,
            0,
          );
        }
        const studioRatios = studio.samples.map(
          (s: any) =>
            s.visibilityLastFrame.mainSubmissions /
            s.visibilityLastFrame.mainCandidates,
        );
        for (let i = 0; i < 7; i++)
          assert.equal(
            studioRatios[i],
            ratios[i],
            'two-host cull decision count differs',
          );
        for (let tick = 1; tick <= 7; tick++)
          for (const host of ['player', 'studio']) {
            const original = Object.keys(before.artifactHashes).find((p) =>
              p.endsWith(host + '-' + tick + '.png'),
            );
            assert(original);
            // Preserve exact equality, but reject with a bounded diagnostic
            // before Node formats a multi-megabyte Buffer difference.
            const actualPixels = readRgbaCapture(
                join(directory, host + '-' + tick + '.png'),
              ).pixels,
              referencePixels = readRgbaCapture(original).pixels;
            assert(
              actualPixels.equals(referencePixels),
              'Exact frozen visibility pixels differ: ' + host + ' Tick' + tick,
            );
            assert.deepEqual(
              readRgbaCapture(join(directory, host + '-' + tick + '.png'))
                .pixels,
              readRgbaCapture(original).pixels,
              'culling changed ' + host + ' source pixels Tick' + tick,
            );
          }
        // Scene view includes editor chrome and still matches all immutable
        // before pixels. A second ordinary Game viewport verifies game pixels.
        const gameDirectory = join(directory, 'game-preview');
        mkdirSync(gameDirectory);
        for (let tick = 1; tick <= 7; tick++) {
          const path = join(gameDirectory, 'player-' + tick + '.png');
          copyFileSync(join(directory, 'player-' + tick + '.png'), path);
          files.push(path);
        }
        const gameStudio = await captureMaterialViewport(
          gameDirectory,
          { root },
          snapshots,
          files,
          (name, value) => raw(gameDirectory, name, value),
          'game',
        );
        assert.deepEqual(gameStudio.stable.before, gameStudio.stable.after);
        assert.equal(gameStudio.release.owned, 0);
        for (let tick = 1; tick <= 7; tick++)
          files.push(join(gameDirectory, 'studio-' + tick + '.png'));
        const comparisons = parity(gameDirectory, 7);
        raw(directory, 'actual-visibility-result', {
          work,
          ratios,
          studioRatios,
          comparisons,
          staticUploadsOnCameraChanges: 0,
          retainedInstanceBuffers: 512,
          beforePixels: 'EXACT',
          sdkTicks: 7,
          restoredFutureTicks: 4,
          fullQualification: 'NOT_RUN',
        });
        return {
          sourceDrawables: 512,
          actualSdkTicks: 7,
          actualPlayerSurfaceFrames: 21,
          actualEngineViewportCaptures: 14,
          work,
          ratios,
          studioRatios,
          beforePixels: 'EXACT',
          comparisons,
          unchangedGpuAllocationsAndUploads: 0,
          closeOwnedHandles: 0,
          fullQualification: 'NOT_RUN',
        };
      },
    },
    {
      id: 'ordinary-off-camera-caster-still-shadows-visible-receiver-and-hidden-authority-removes-shadow',
      async run() {
        const directory = join(output, 'off-camera');
        mkdirSync(directory);
        const { players, studio } = await visibilitySourceEvidence(
          directory,
          files,
          { create: createOffCameraShadowProject, ticks: 5, drawables: 2 },
        );
        const comparisons = parity(directory, 5),
          shadows: { host: string; count: number; mask: Set<number> }[] = [];
        for (const host of ['player', 'studio']) {
          const frame = (tick: number) =>
            readRgbaCapture(join(directory, host + '-' + tick + '.png'));
          const off = frame(1),
            on = frame(2),
            hidden = frame(3),
            returned = frame(4),
            offAgain = frame(5);
          let count = 0;
          const mask = new Set<number>();
          for (let p = 0; p < off.width * off.height; p++) {
            if (off.pixels[p * 4]! - on.pixels[p * 4]! > 20) {
              count++;
              mask.add(p);
            }
          }
          assert(count > 500, 'off-camera caster lost visible shadow');
          for (let y = 80; y < 640; y++) {
            const start = (y * 1280 + 80) * 4,
              end = (y * 1280 + 1200) * 4;
            assert.deepEqual(
              off.pixels.subarray(start, end),
              hidden.pixels.subarray(start, end),
              'hidden caster retained shadow',
            );
            assert.deepEqual(
              on.pixels.subarray(start, end),
              returned.pixels.subarray(start, end),
              'visible caster shadow not restored',
            );
            assert.deepEqual(
              off.pixels.subarray(start, end),
              offAgain.pixels.subarray(start, end),
              'disabled shadow remained',
            );
          }
          shadows.push({ host, count, mask });
        }
        const iou =
          [...shadows[0]!.mask].filter((p) => shadows[1]!.mask.has(p)).length /
          new Set([...shadows[0]!.mask, ...shadows[1]!.mask]).size;
        assert(iou >= 0.95);
        const w = players[1]!.staticMeshResources.visibilityLastFrameWork;
        assert.equal(w.mainCandidates, w.mainSubmissions * 2);
        assert.equal(w.mainCulled, w.mainSubmissions);
        assert.equal(w.shadowCandidates, w.shadowSubmissions);
        assert(w.shadowSubmissions > w.mainSubmissions);
        raw(directory, 'actual-off-camera-shadow', {
          shadows: shadows.map(({ host, count }) => ({ host, count })),
          iou,
          work: w,
          studio,
          comparisons,
        });
        return {
          actualSdkTicks: 5,
          actualPlayerSurfaceFrames: 15,
          actualEngineViewportCaptures: 5,
          mainCamera: 'CASTER_CULLED',
          shadow: 'CASTER_RETAINED',
          shadowPixels: shadows.map((v) => v.count),
          shadowIou: iou,
          comparisons,
          fullQualification: 'NOT_RUN',
        };
      },
    },
    {
      id: 'actual-Rust-conservative-math-cases-not-static-mapping',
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
            'native_render_visibility::tests',
            '--',
            '--test-threads=1',
          ],
          { encoding: 'utf8', timeout: 300000, maxBuffer: 8 * 1024 * 1024 },
        );
        const log = join(output, 'rust-visibility.log');
        writeFileSync(log, run.stdout + run.stderr);
        files.push(log);
        assert(!run.error);
        assert.equal(run.status, 0, run.stdout + run.stderr);
        assert.match(run.stdout, /2 passed; 0 failed; 0 ignored/u);
        return { executedRustCases: 2, failed: 0, ignored: 0 };
      },
    },
  ],
  [
    ...nativeRuntimeEvidenceSources(),
    ...Object.keys(deps.metafile!.inputs),
    'scripts/engine/check-r15-visibility-delivery.ts',
    'scripts/engine/off-camera-shadow-project-fixture.ts',
    'studio/engine-math/conservative-frustum.ts',
    'scripts/fixtures/read-rgba-capture.ts',
    'docs/design/R15-VISIBILITY-DELIVERY-CONTRACT.json',
    baselinePath,
    'target/debug/game-runtime.exe',
    'target/debug/ai-game-player.exe',
    'node_modules/electron/package.json',
    'node_modules/mikktspace/package.json',
    'node_modules/mikktspace/dist/main/mikktspace_main.js',
    'node_modules/mikktspace/dist/main/mikktspace_main_bg.wasm',
  ],
  () => files,
);
