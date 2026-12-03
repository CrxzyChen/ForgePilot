import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { buildSync } from 'esbuild';
import { prepareNativePlayerPackage } from '../../studio/workspace/player-build-service.ts';
import { createSelectedRenderAnimationFixture } from './selected-render-animation-fixture.ts';
import { captureMaterialViewport } from '../fixtures/material-viewport-capture.ts';
import { readRgbaCapture } from '../fixtures/read-rgba-capture.ts';
import { NativeProjectSession } from '../../studio/workspace/project-session-service.ts';
import { nativeRuntimeEvidenceSources } from '../r10/native-runtime-sources.ts';
import { verifiedRustRegression } from '../r10/architecture-rust-regression.ts';
import { runEngineGate } from './evidence.ts';
import type { RuntimeRenderSnapshot } from '../../studio/contracts/runtime-session-protocol.ts';

mkdirSync('artifacts/engine-functional/r15-selected-full-camera', {
  recursive: true,
});
const output = mkdtempSync(
    resolve('artifacts/engine-functional/r15-selected-full-camera/run-'),
  ),
  files: string[] = [];
const raw = (name: string, value: unknown) => {
  const path = join(output, name + '.json');
  writeFileSync(path, JSON.stringify(value, null, 2) + '\n');
  files.push(path);
  return path;
};
const deps = buildSync({
  entryPoints: [
    'scripts/engine/selected-render-animation-fixture.ts',
    'scripts/fixtures/material-viewport-capture.ts',
    'studio/electron/renderer/EngineViewport.tsx',
    'studio/model/model-import-preview-worker.ts',
    'studio/workspace/studio-command-registry.ts',
  ],
  bundle: true,
  platform: 'node',
  packages: 'external',
  write: false,
  outdir: 'unused-selected-residency-delivery',
  metafile: true,
  logLevel: 'silent',
});
await runEngineGate(
  'R15',
  'r15-render-animation/1',
  'selected-full-camera',
  'FULL512_32X4_SDK_CAMERA_SWITCH_TWO_HOST_RENDER_NOT_PARENT_ACCEPTANCE',
  [
    {
      id: 'default1_9-full512static32actors-four-part-residency-two-host-pixels-and-release',
      async run() {
        const regression = verifiedRustRegression();
        files.push(
          regression.report,
          ...regression.runs.map((r: { log: string }) => r.log),
        );
        const fixture = createSelectedRenderAnimationFixture(output);
        fixture.manifest.systems[0].writable.push({object:'render:camera',component:'instance:camera'});
        fixture.put('scripts/runtime.json',fixture.manifest);
        const originalScript=readFileSync(join(fixture.root,'scripts/render-animation.ts'),'utf8');
        fixture.put('scripts/render-animation.ts',originalScript.replace('ctx.setState({tick:', "if(ctx.tick===146)ctx.writeField('render:camera','instance:camera','/projection','orthographic');if(ctx.tick===153)ctx.writeField('render:camera','instance:camera','/projection','perspective');ctx.setState({tick:"));
        writeFileSync(fixture.packagePath,JSON.stringify(prepareNativePlayerPackage(fixture.root,{id:'fixture:r15-full-camera',name:'Neutral full SDK camera',version:'1'},fixture.manifest.scene,'0.4.0-preview.1').payload,null,2)+'\n');
        files.push(...fixture.files);
        const session = await NativeProjectSession.open(
          fixture.root,
          resolve('target/debug/game-runtime.exe'),
          { render: true },
        );
        const snapshots: RuntimeRenderSnapshot[] = [];
        try {
          for (let tick = 1; tick <= 156; tick++) {
            assert.equal((await session.advance([[]])).failure, null);
            if (tick === 4 || tick === 150 || tick === 156) {
              const snapshot = session.renderSnapshot(1, tick)!;
              assert.equal(snapshot.payload.drawables.length, 640);
              if (tick === 150)
                assert(
                  snapshot.payload.drawables
                    .filter((d) => d.animation)
                    .every(
                      (d) =>
                        d.animation?.schemaVersion === '1.9.0' &&
                        d.animation.state.clipId === 'clip:walk',
                    ),
                );
              const camera=snapshot.payload.cameras.find(c=>c.space==='3d'&&c.primary)!;
              if(tick===150){assert.equal(camera.orthographicHeight,30);assert.equal(camera.verticalFovRadians,undefined);}else{assert.equal(camera.orthographicHeight,undefined);assert(Math.abs(camera.verticalFovRadians!-Math.PI/3)<1e-12);}
              assert.equal(snapshot.payload.lights!.filter(l=>l.kind==='point').length,4);
              snapshots.push(snapshot);
              raw('sdk-' + tick, snapshot);
            }
          }
        } finally {
          await session.close();
        }
        const studio = await captureMaterialViewport(
          output,
          fixture,
          snapshots,
          files,
          raw,
          'game',
          false,
          true,
        );
        assert.equal(studio.samples.length, 3);
        assert.equal(studio.assetReads, 1);
        assert.equal(studio.animationReads, 4);
        assert.equal(studio.textReads, 4);
        // Ordinary viewport prepares four shared GLB material resources as well
        // as four animation resources; it does not duplicate them per actor.
        assert.equal(studio.modelReads, 4);
        assert.equal(studio.animationMaximum, 1);
        assert.equal(studio.animationActive, 0);
        assert.equal(studio.activeTasks, 0);
        assert.deepEqual(studio.stable.before, studio.stable.after);
        assert(studio.stable.animationBefore && studio.stable.animationAfter);
        assert.equal(studio.stable.animationAfter.gpu.deformations, studio.stable.animationBefore.gpu.deformations);
        assert.equal(studio.stable.animationAfter.gpu.readbacks, studio.stable.animationBefore.gpu.readbacks);
        assert.equal(studio.stable.animationAfter.gpu.allocations, studio.stable.animationBefore.gpu.allocations);
        assert.equal(studio.stable.animationAfter.cadence.residentActors,32);
        assert(studio.stable.animationAfter.gpu.residentGpuPayloadBytes > 0);
        assert(studio.stable.animationAfter.gpu.residentGpuPayloadBytes < 256*1024*1024);
        assert.equal(studio.release.owned, 0);
        const parity = [];
        for (const snapshot of snapshots) {
          const tick = snapshot.tick,
            capture = join(output, 'player-' + tick + '.png');
          const run = spawnSync(
            resolve('target/debug/ai-game-player.exe'),
            [
              '--package',
              fixture.packagePath,
              '--smoke',
              '4',
              '--smoke-tick',
              String(tick),
              '--smoke-capture',
              capture,
            ],
            {
              windowsHide: true,
              encoding: 'utf8',
              timeout: 60000,
              maxBuffer: 24 * 1024 * 1024,
            },
          );
          raw('player-process-' + tick, {
            exit: run.status,
            error: run.error?.message,
            stdout: run.stdout,
            stderr: run.stderr,
          });
          assert(!run.error);
          assert.equal(run.status, 0, run.stderr);
          const report = JSON.parse(run.stdout);
          assert.equal(report.framesPresented, 4);
          assert.equal(report.drawableCount, 640);
          const selected = report.staticMeshResources.selectedAnimationResources;
          const cadence = report.staticMeshResources.selectedAnimationCadence;
          assert.equal(selected.work.sourceReads,1);
          assert.equal(selected.work.meshReads,4);
          assert.equal(selected.work.sourceParses,1);
          assert.equal(selected.work.meshDecodes,4);
          assert.equal(selected.residency.sources,1);
          assert.equal(selected.residency.models,4);
          assert.equal(cadence.residentActors,32);
          assert(cadence.heldParts >= 3*128);
          assert(cadence.gpuOutputBytes > 0);
          assert.equal(report.staticMeshResources.animationReadWork.physicalReads,5);
          assert.equal(report.staticMeshResources.animationReadWork.physicalBytes,666676);
          assert.equal(report.staticMeshResources.animationReadWork.frameCacheCopyBytes,0);
          assert.equal(report.capturedGpuFrame, true);
          files.push(capture, join(output, 'studio-' + tick + '.png'));
          const a = readRgbaCapture(capture),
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
            const fa = [0, 1, 2].some(
                (c) => Math.abs(a.pixels[p * 4 + c]! - a.pixels[c]!) > 8,
              ),
              fb = [0, 1, 2].some(
                (c) => Math.abs(b.pixels[p * 4 + c]! - b.pixels[c]!) > 8,
              );
            if (fa || fb) union++;
            if (fa && fb) intersection++;
            let max = 0;
            for (let c = 0; c < 3; c++) {
              const d = a.pixels[p * 4 + c]! - b.pixels[p * 4 + c]!;
              square += d * d;
              if (fa || fb) foreground += d * d;
              max = Math.max(max, Math.abs(d));
            }
            if (max > 32) large++;
          }
          assert(union > 0);
          const row = {
            tick,
            rmse: Math.sqrt(square / (a.width * a.height * 3)),
            foregroundRmse: Math.sqrt(foreground / (union * 3)),
            largeFraction: large / (a.width * a.height),
            silhouetteIou: intersection / union,
          };
          parity.push(row);
          assert(
            row.rmse <= 8 &&
              row.foregroundRmse <= 8 &&
              row.largeFraction <= 0.02 &&
              row.silhouetteIou >= 0.98,
            JSON.stringify(row),
          );
        }
        raw('parity', parity);
        assert.notDeepEqual(
          readRgbaCapture(join(output, 'studio-4.png')).pixels,
          readRgbaCapture(join(output, 'studio-150.png')).pixels,
          'Actual clock change did not change animated pixels',
        );
        return {
          staticMeshes: 512,
          actors: 32,
          partsPerActor: 4,
          actualSdkTicks: 156,
          studioWindowCaptures: 3,
          playerSurfaceFrames: 12,
          animationWorkerLoads: 4,
          actualSourceTextReads: 4,
          actualObjReads: 1,
          animationWorkerMaximum: 1,
          stableTrackedGpuWork: 0,
          finalOwnedGpuObjectsIncludingShaders: 0,
          studioSelectedAnimationWork:studio.stable.animationAfter,
          parity,
          externalWatcher: 'READ_ONLY_SUBSCRIPTION_NOT_P83_HOST_INTEGRATION',
          basicAnimation: '2',
          controller3: 'NOT_IMPLEMENTED_UNAVAILABLE',
          cameraSwitch:'Ordinary permission-checked SDK perspective/orthographic30/perspective at full640 topology; unchanged CPU resources loaded once',defaultLod:'Full32 distance qualification recorded separately',
          full600FrameQualification: 'NOT_RUN',
        };
      },
    },
  ],
  [
    ...nativeRuntimeEvidenceSources(),
    ...Object.keys(deps.metafile!.inputs),
    'scripts/engine/check-r15-selected-full-camera.ts',
    'docs/design/R15-RENDER-ANIMATION-CONTRACT.json',
    'docs/design/R15-SELECTED-ANIMATION-RESIDENCY-CONTRACT.json',
    'target/debug/game-runtime.exe',
    'target/debug/ai-game-player.exe',
  ],
  () => files,
);
