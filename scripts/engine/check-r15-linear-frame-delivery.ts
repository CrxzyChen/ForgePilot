import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { buildSync } from 'esbuild';
import { visibilitySourceEvidence } from '../fixtures/visibility-source-evidence.ts';
import { createOffCameraShadowProject } from './off-camera-shadow-project-fixture.ts';
import { readRgbaCapture } from '../fixtures/read-rgba-capture.ts';
import { nativeRuntimeEvidenceSources } from '../r10/native-runtime-sources.ts';
import { runEngineGate, hashFile } from './evidence.ts';
mkdirSync('artifacts/engine-functional/r15-linear-frame-after', {
  recursive: true,
});
const output = mkdtempSync(
    resolve('artifacts/engine-functional/r15-linear-frame-after/run-'),
  ),
  files: string[] = [];
const deps = buildSync({
  entryPoints: [
    'studio/electron/renderer/EngineViewport.tsx',
    'scripts/fixtures/visibility-source-evidence.ts',
    'studio/electron/native-image-resource.ts',
    'studio/model/model-import-preview-executor.ts',
    'studio/model/model-import-preview-worker.ts',
  ],
  bundle: true,
  platform: 'node',
  packages: 'external',
  write: false,
  outdir: 'unused-linear-frame-after',
  metafile: true,
  logLevel: 'silent',
});
const baselinePath =
    'artifacts/engine-functional/R15/visibility-before/run-gRRpO3/result.json',
  failurePath =
    'artifacts/engine-functional/R15/visibility-delivery/run-DYVHut/result.json';
function parity(directory: string, ticks: number) {
  const rows = [];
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
    rows.push(row);
    const path = join(directory, 'pixel-parity-progress.json');
    writeFileSync(path, JSON.stringify(rows, null, 2) + '\n');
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
  return rows;
}
await runEngineGate(
  'R15',
  'r15-render-animation/1',
  'linear-frame-delivery',
  'SELECTED_SOURCE_ACTUAL_GPU_PARTIAL_NOT_ACCEPTED',
  [
    {
      id: 'fresh512-SDK-save-independent-Player-current-linear-viewport-cull-and-immutable-Player-pixels',
      async run() {
        const before = JSON.parse(readFileSync(baselinePath, 'utf8')),
          failure = JSON.parse(readFileSync(failurePath, 'utf8'));
        assert.equal(before.status, 'PASS');
        assert.equal(before.scope, 'BASELINE');
        assert.equal(failure.status, 'FAIL');
        assert.equal(
          failure.cases.filter((c: any) => c.status === 'PASS').length,
          3,
        );
        for (const [p, hash] of Object.entries(before.artifactHashes))
          assert.equal(hashFile(p), hash);
        const directory = join(output, 'source512');
        mkdirSync(directory);
        const { players, studio } = await visibilitySourceEvidence(
          directory,
          files,
          { mode: 'game' },
        );
        const work = players.map(
            (p) => p.staticMeshResources.visibilityLastFrameWork,
          ),
          ratios = work.map((w) => w.mainSubmissions / w.mainCandidates);
        assert.equal(work[0].mainSubmissions, 34);
        assert.equal(work[0].mainCandidates, 512);
        assert.equal(ratios[1], 1);
        for (const i of [2, 4, 6]) assert.equal(ratios[i], ratios[0]);
        assert(ratios[5]! < 1 && ratios[5]! > ratios[0]!);
        for (let i = 0; i < 7; i++) {
          const w = work[i];
          assert.equal(w.mainCandidates, w.mainCulled + w.mainSubmissions);
          assert.equal(
            w.shadowCandidates,
            w.shadowCulled + w.shadowSubmissions,
          );
          assert(w.shadowSubmissions > w.mainSubmissions || i === 1);
          assert.equal(
            studio.samples[i].visibilityLastFrame.mainSubmissions,
            w.mainSubmissions,
          );
          const resource = players[i].staticMeshResources;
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
          const original = Object.keys(before.artifactHashes).find((p) =>
            p.endsWith('player-' + (i + 1) + '.png'),
          );
          assert(original);
          assert.deepEqual(
            readRgbaCapture(join(directory, 'player-' + (i + 1) + '.png'))
              .pixels,
            readRgbaCapture(original).pixels,
          );
        }
        const comparisons = parity(directory, 7);
        assert.deepEqual(studio.stable.before, studio.stable.after);
        assert.equal(studio.release.owned, 0);
        return {
          sourceDrawables: 512,
          actualSdkTicks: 7,
          matchingRestoredFutureTicks: 4,
          actualPlayerSurfaceFrames: 21,
          actualEngineViewportCaptures: 7,
          work,
          ratios,
          comparisons,
          originalPlayerPixels: 'EXACT',
          studioPixels: 'INTENTIONAL_LINEAR_RESOLVE_CORRECTION',
          allTrackedGpuKindsIncludingShadersReleased: 0,
          staticGpuAllocationsAndUploads: 0,
          full600FrameQualification: 'NOT_RUN',
        };
      },
    },
    {
      id: 'fresh-off-camera-caster-keeps-visible-shadow-linear-two-host-mask-and-hide-return',
      async run() {
        const directory = join(output, 'off-camera');
        mkdirSync(directory);
        const { players, studio } = await visibilitySourceEvidence(
          directory,
          files,
          {
            create: createOffCameraShadowProject,
            ticks: 5,
            drawables: 2,
            mode: 'game',
          },
        );
        const comparisons = parity(directory, 5),
          shadows: { host: string; mask: Set<number> }[] = [];
        for (const host of ['player', 'studio']) {
          const frame = (tick: number) =>
            readRgbaCapture(join(directory, host + '-' + tick + '.png'));
          const off = frame(1),
            on = frame(2),
            hidden = frame(3),
            returned = frame(4),
            offAgain = frame(5),
            mask = new Set<number>();
          for (let p = 0; p < off.width * off.height; p++)
            if (off.pixels[p * 4]! - on.pixels[p * 4]! > 20) mask.add(p);
          assert(mask.size > 500);
          assert.deepEqual(off.pixels, hidden.pixels);
          assert.deepEqual(on.pixels, returned.pixels);
          assert.deepEqual(off.pixels, offAgain.pixels);
          shadows.push({ host, mask });
        }
        const iou =
          [...shadows[0]!.mask].filter((p) => shadows[1]!.mask.has(p)).length /
          new Set([...shadows[0]!.mask, ...shadows[1]!.mask]).size;
        assert(iou >= 0.95);
        const w = players[1].staticMeshResources.visibilityLastFrameWork;
        assert.equal(w.mainCandidates, w.mainSubmissions * 2);
        assert.equal(w.mainCulled, w.mainSubmissions);
        assert.equal(w.shadowCandidates, w.shadowSubmissions);
        assert(w.shadowSubmissions > w.mainSubmissions);
        assert.equal(studio.release.owned, 0);
        return {
          actualSdkTicks: 5,
          actualPlayerSurfaceFrames: 15,
          actualEngineViewportCaptures: 5,
          comparisons,
          shadowPixels: shadows.map((s) => s.mask.size),
          shadowIou: iou,
          work: w,
          allTrackedGpuKindsIncludingShadersReleased: 0,
          full600FrameQualification: 'NOT_RUN',
        };
      },
    },
  ],
  [
    ...nativeRuntimeEvidenceSources(),
    ...Object.keys(deps.metafile!.inputs),
    'scripts/engine/check-r15-linear-frame-delivery.ts',
    'scripts/engine/off-camera-shadow-project-fixture.ts',
    'scripts/engine/visibility-project-fixture.ts',
    'scripts/engine/mesh-instance-project-fixture.ts',
    'scripts/fixtures/read-rgba-capture.ts',
    'docs/design/R15-LINEAR-FRAME-DELIVERY-CONTRACT.json',
    baselinePath,
    failurePath,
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
