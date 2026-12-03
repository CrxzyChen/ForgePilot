import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import electron from 'electron';
import { build, buildSync } from 'esbuild';
import { runEngineGate } from './evidence.ts';
import { nativeRuntimeEvidenceSources } from '../r10/native-runtime-sources.ts';
import { verifiedRustRegression } from '../r10/architecture-rust-regression.ts';
import { createMaterialProject } from './material-project-fixture.ts';
import { prepareNativePlayerPackage } from '../../studio/workspace/player-build-service.ts';
import { NativeProjectSession } from '../../studio/workspace/project-session-service.ts';
import { readRgbaCapture } from '../fixtures/read-rgba-capture.ts';
mkdirSync('artifacts/engine-functional/r15-source-material-gpu', {
  recursive: true,
});
const output = mkdtempSync(
    resolve('artifacts/engine-functional/r15-source-material-gpu/run-'),
  ),
  files: string[] = [];
const dependencies = buildSync({
  entryPoints: ['studio/electron/renderer/webgl3d-renderer.ts'],
  bundle: true,
  platform: 'browser',
  format: 'esm',
  packages: 'external',
  write: false,
  metafile: true,
  logLevel: 'silent',
});

const raw = (name: string, value: unknown) => {
  const path = join(output, name + '.json');
  writeFileSync(path, JSON.stringify(value, null, 2) + '\n');
  files.push(path);
  return path;
};
await runEngineGate(
  'R15',
  'r15-render-animation/1',
  'material-source-gpu',
  'SELECTED_SOURCE_ACTUAL_GPU_PARTIAL_NOT_ACCEPTED',
  [
    {
      id: 'same-eight-source-pbr-toon-metal-roughness-color-and-mirror-actual-two-host-pixels',
      async run() {
        const regression = verifiedRustRegression();
        files.push(
          regression.report,
          ...regression.runs.map((r: { log: string }) => r.log),
        );
        const fixture = createMaterialProject(output);
        files.push(...fixture.files);
        const pkg = prepareNativePlayerPackage(
          fixture.root,
          {
            id: 'fixture:r15-source-gpu',
            name: 'Source point GPU',
            version: '1',
          },
          fixture.manifest.scene,
          '0.4.0-preview.1',
        ).payload;
        const packagePath = raw('source-package', pkg),
          snapshots: unknown[] = [];
        const session = await NativeProjectSession.open(
          fixture.root,
          resolve('target/debug/game-runtime.exe'),
          { render: true },
        );
        try {
          for (let tick = 1; tick <= 7; tick++) {
            const result = await session.advance([[]]);
            assert.equal(result.failure, null);
            if ([1, 2, 3, 4, 6, 7].includes(tick)) {
              const value = session.renderSnapshot(1, tick);
              assert(value);
              snapshots.push(value);
            }
          }
        } finally {
          await session.close();
        }
        raw('actual-sdk-snapshots', snapshots);
        const playerRows = [];
        for (const tick of [1, 2, 3, 4, 6, 7]) {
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
              encoding: 'utf8',
              windowsHide: true,
              timeout: 45_000,
              maxBuffer: 16 * 1024 * 1024,
            },
          );
          raw('player-' + tick + '-process', {
            exit: run.status,
            error: run.error?.message,
            stdout: run.stdout,
            stderr: run.stderr,
          });
          assert.equal(run.status, 0, run.stdout + run.stderr);
          assert(!run.error);
          const report = JSON.parse(run.stdout);
          assert.equal(report.ok, true);
          assert.equal(report.capturedGpuFrame, true);
          assert.equal(report.drawableCount, 2);
          files.push(capture);
          playerRows.push({ tick, capture, report });
        }
        const first = readRgbaCapture(playerRows[0]!.capture);
        assert.equal(first.width, 1280);
        assert.equal(first.height, 720);
        const renderer = join(output, 'renderer.ts'),
          rendererModule = resolve(
            'studio/electron/renderer/webgl3d-renderer.ts',
          ).replaceAll('\\', '/');
        writeFileSync(
          renderer,
          `import {drawWebGl3D,disposeWebGl3D} from ${JSON.stringify(rendererModule)};
const snapshots=${JSON.stringify(snapshots)},canvas=document.querySelector('canvas');
window.draw=async index=>{const snapshot=snapshots[index];for(let settle=0;settle<5;settle++){drawWebGl3D({canvas,snapshot,width:1280,height:720,pixelRatio:1});await new Promise(requestAnimationFrame);}drawWebGl3D({canvas,snapshot,width:1280,height:720,pixelRatio:1});const gl=canvas.getContext('webgl2'),v=new Uint8Array(4);gl.readPixels(640,359,1,1,gl.RGBA,gl.UNSIGNED_BYTE,v);const ext=gl.getExtension('WEBGL_debug_renderer_info');return {tick:snapshot.tick,center:[...v],renderer:ext?gl.getParameter(ext.UNMASKED_RENDERER_WEBGL):gl.getParameter(gl.RENDERER),error:gl.getError()};};
window.release=()=>disposeWebGl3D(canvas);`,
        );
        await build({
          entryPoints: [renderer],
          outfile: join(output, 'renderer.js'),
          bundle: true,
          platform: 'browser',
          format: 'esm',
          metafile: true,
          logLevel: 'error',
        });
        const html = join(output, 'index.html');
        writeFileSync(
          html,
          '<style>html,body{margin:0;background:black}canvas{width:1280px;height:720px}</style><canvas></canvas><script type="module" src="renderer.js"></script>',
        );
        const main = join(output, 'main.cjs');
        writeFileSync(
          main,
          `const {app,BrowserWindow}=require('electron'),fs=require('node:fs');
app.setPath('userData',${JSON.stringify(join(output, 'user-data'))});app.commandLine.appendSwitch('force-device-scale-factor','1');
app.whenReady().then(async()=>{let w;try{w=new BrowserWindow({show:false,width:1280,height:720,useContentSize:true,focusable:false,skipTaskbar:true,webPreferences:{backgroundThrottling:false}});await w.loadFile(${JSON.stringify(html)});w.showInactive();const samples=[];
for(let i=0;i<6;i++){const sample=await w.webContents.executeJavaScript('window.draw('+i+')');if(sample.error!==0)throw Error('WebGL '+sample.error);const image=await w.webContents.capturePage();fs.writeFileSync(${JSON.stringify(output)}+'/studio-'+sample.tick+'.png',image.toPNG());samples.push(sample);}
await w.webContents.executeJavaScript('window.release()');fs.writeFileSync(${JSON.stringify(join(output, 'studio.json'))},JSON.stringify({status:'PASS',samples}));w.close();app.exit(0);
}catch(error){fs.writeFileSync(${JSON.stringify(join(output, 'studio-failure.json'))},JSON.stringify({status:'FAIL',error:String(error)}));if(w)w.close();app.exit(1);}});`,
        );
        files.push(renderer, main, html, join(output, 'renderer.js'));
        const studioRun = spawnSync(electron as unknown as string, [main], {
          encoding: 'utf8',
          windowsHide: true,
          timeout: 60_000,
          maxBuffer: 4 * 1024 * 1024,
        });
        raw('studio-process', {
          exit: studioRun.status,
          error: studioRun.error?.message,
          stdout: studioRun.stdout,
          stderr: studioRun.stderr,
        });
        assert.equal(studioRun.status, 0, studioRun.stdout + studioRun.stderr);
        const studio = JSON.parse(
          readFileSync(join(output, 'studio.json'), 'utf8'),
        );
        files.push(join(output, 'studio.json'));
        const comparisons = [];
        for (const row of playerRows) {
          const studioPath = join(output, 'studio-' + row.tick + '.png');
          files.push(studioPath);
          const a = readRgbaCapture(row.capture),
            b = readRgbaCapture(studioPath);
          assert.equal(a.width, b.width);
          assert.equal(a.height, b.height);
          let squared = 0,
            large = 0,
            union = 0,
            intersection = 0,
            foregroundSquared = 0,
            foregroundChannels = 0;
          for (let p = 0; p < a.width * a.height; p++) {
            let onA = false,
              onB = false,
              max = 0,
              localSquared = 0;
            for (let c = 0; c < 3; c++) {
              const va = a.pixels[p * 4 + c]!,
                vb = b.pixels[p * 4 + c]!,
                difference = Math.abs(va - vb);
              onA ||= va > 16;
              onB ||= vb > 16;
              max = Math.max(max, difference);
              localSquared += difference * difference;
            }
            squared += localSquared;
            if (max > 32) large++;
            if (onA || onB) {
              union++;
              foregroundSquared += localSquared;
              foregroundChannels += 3;
            }
            if (onA && onB) intersection++;
          }
          const center = (image: typeof a) => [
            ...image.pixels.subarray(
              (360 * a.width + 640) * 4,
              (360 * a.width + 640) * 4 + 4,
            ),
          ];
          const comparison = {
            tick: row.tick,
            rmse: Math.sqrt(squared / (a.width * a.height * 3)),
            foregroundRmse: foregroundChannels
              ? Math.sqrt(foregroundSquared / foregroundChannels)
              : 0,
            largeDifferenceFraction: large / (a.width * a.height),
            silhouetteIou: union ? intersection / union : 1,
            foregroundPixels: union,
            playerCenter: center(a),
            studioCenter: center(b),
          };
          comparisons.push(comparison);
          assert(union > 10000);
          assert(comparison.foregroundRmse <= 8, JSON.stringify(comparison));
          raw('pixel-comparison-progress', comparisons);
          assert(
            comparison.rmse <= 8 &&
              comparison.largeDifferenceFraction <= 0.02 &&
              comparison.silhouetteIou >= 0.98,
            JSON.stringify(comparison),
          );
        }
        raw('pixel-parity', {
          status: 'PASS',
          comparisons,
          studio,
          playerRows,
          scope:
            'EIGHT_OBJECT_SELECTED_MATERIAL_SCALARS_REAL_PLAYER_SURFACE_AND_ORDINARY_STUDIO_WEBGL',
          complete512And32FrameBudget: 'NOT_RUN',
          physicalInput: 'NOT_RUN',
        });
        const materialPixels = [];
        for (const host of ['player', 'studio']) {
          const sample = (tick: number) => {
            const image = readRgbaCapture(
              join(output, host + '-' + tick + '.png'),
            );
            return [
              ...image.pixels.subarray(
                (360 * image.width + 544) * 4,
                (360 * image.width + 544) * 4 + 3,
              ),
            ];
          };
          const initial = sample(1),
            toon = sample(2),
            metal = sample(3),
            rough = sample(4),
            blue = sample(6),
            mirrored = sample(7);
          const delta = (a: number[], b: number[]) =>
            Math.max(...a.map((v, i) => Math.abs(v - b[i]!)));
          assert(
            delta(initial, toon) > 5,
            'SDK Toon mode did not change actual color',
          );
          assert(
            delta(initial, metal) > 5,
            'SDK metallic factor did not change actual color',
          );
          assert(
            delta(metal, rough) > 5,
            'SDK roughness/metal change missing in pixels',
          );
          assert(blue[2]! > blue[0]! * 1.2, 'SDK source color not applied');
          assert.deepEqual(
            blue,
            mirrored,
            'double-sided mirrored material differs from symmetric original',
          );
          materialPixels.push({
            host,
            initial,
            toon,
            metal,
            rough,
            blue,
            mirrored,
          });
        }
        raw('actual-material-pixels', materialPixels);
        return {
          actualPlayerSurfaceFrames: 18,
          studioCapturedFrames: 6,
          resolution: [1280, 720],
          source: 'game-project/9/rendering1',
          materialPixels,
          comparisons,
          completeR15Qualification: 'NOT_RUN',
        };
      },
    },
  ],
  [
    ...nativeRuntimeEvidenceSources(),
    ...Object.keys(dependencies.metafile!.inputs),
    'scripts/engine/check-r15-material-source-gpu.ts',
    'scripts/engine/material-project-fixture.ts',
    'scripts/fixtures/read-rgba-capture.ts',
    'target/debug/game-runtime.exe',
    'target/debug/ai-game-player.exe',
    'docs/design/R15-RENDER-DELIVERY-CONTRACT.json',
    'docs/design/R15-MATERIAL-SOURCE-CONTRACT.json',
  ],
  () => files,
);
