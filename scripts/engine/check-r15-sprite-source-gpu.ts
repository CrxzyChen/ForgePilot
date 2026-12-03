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
import electron from 'electron';
import { build, buildSync } from 'esbuild';
import { runEngineGate } from './evidence.ts';
import { nativeRuntimeEvidenceSources } from '../r10/native-runtime-sources.ts';
import { verifiedRustRegression } from '../r10/architecture-rust-regression.ts';
import { createSpriteProject } from './sprite-project-fixture.ts';
import { prepareNativePlayerPackage } from '../../studio/workspace/player-build-service.ts';
import { NativeProjectSession } from '../../studio/workspace/project-session-service.ts';
import { readRgbaCapture } from '../fixtures/read-rgba-capture.ts';
mkdirSync('artifacts/engine-functional/r15-source-sprite-gpu', {
  recursive: true,
});
const output = mkdtempSync(
    resolve('artifacts/engine-functional/r15-source-sprite-gpu/run-'),
  ),
  files: string[] = [];
const dependencies = buildSync({
  entryPoints: ['studio/electron/renderer/webgl2d-sprites.ts'],
  bundle: true,
  platform: 'browser',
  format: 'esm',
  packages: 'external',
  write: false,
  metafile: true,
  logLevel: 'silent',
});
function raw(name: string, value: unknown) {
  const path = join(output, name + '.json');
  writeFileSync(path, JSON.stringify(value, null, 2) + '\n');
  files.push(path);
  return path;
}
await runEngineGate(
  'R15',
  'r15-render-animation/1',
  'sprite-source-gpu',
  'SELECTED_SOURCE_ACTUAL_GPU_PARTIAL_NOT_ACCEPTED',
  [
    {
      id: 'same64-sprite-source-actual-player-window-and-studio-linear-gpu-pixels-cache-and-rebuild',
      async run() {
        const regression = verifiedRustRegression();
        files.push(
          regression.report,
          ...regression.runs.map((r: { log: string }) => r.log),
        );
        const fixture = createSpriteProject(output);
        files.push(...fixture.files);
        const pkg = prepareNativePlayerPackage(
            fixture.root,
            { id: 'fixture:r15-sprite-gpu', name: 'Sprites', version: '1' },
            fixture.manifest.scene,
            '0.4.0-preview.1',
          ).payload,
          packagePath = join(fixture.root, 'player.json'),
          snapshots: unknown[] = [];
        copyFileSync(raw('source-package', pkg), packagePath);
        files.push(packagePath);
        const ticks = [1, 2, 3, 5, 9, 12];
        const session = await NativeProjectSession.open(
          fixture.root,
          resolve('target/debug/game-runtime.exe'),
          { render: true },
        );
        try {
          for (let tick = 1; tick <= 12; tick++) {
            assert.equal((await session.advance([[]])).failure, null);
            if (ticks.includes(tick)) {
              const snapshot = session.renderSnapshot(1, tick);
              assert(snapshot);
              snapshots.push(snapshot);
            }
          }
        } finally {
          await session.close();
        }
        raw('actual-sdk-snapshots', snapshots);
        const playerRows = [];
        for (const tick of ticks) {
          const capture = join(output, 'player-' + tick + '.png'),
            run = spawnSync(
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
                timeout: 45000,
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
          assert(!run.stdout.includes('"status":"failed"'), run.stdout);
          const report = JSON.parse(run.stdout);
          assert.equal(report.ok, true);
          assert.equal(report.capturedGpuFrame, true);
          assert(report.drawableCount >= 60);
          files.push(capture);
          playerRows.push({ tick, capture, report });
        }
        const resources = JSON.parse(
          readFileSync(join(fixture.root, 'assets/resources.json'), 'utf8'),
        ).resources as Array<{ projectPath: string }>;
        const sources = Object.fromEntries(
          resources.map((r) => [
            r.projectPath,
            'data:image/png;base64,' +
              readFileSync(join(fixture.root, r.projectPath)).toString(
                'base64',
              ),
          ]),
        );
        const renderer = join(output, 'renderer.ts'),
          rendererModule = resolve(
            'studio/electron/renderer/webgl2d-sprites.ts',
          ).replaceAll('\\', '/');
        writeFileSync(
          renderer,
          `import {drawWebGl2d,disposeWebGl2d,spriteWebGlWork} from ${JSON.stringify(rendererModule)};
const snapshots=${JSON.stringify(snapshots)},sources=${JSON.stringify(sources)},canvas=document.querySelector('canvas'),images=new Map();
const ready=Promise.all(Object.entries(sources).map(async([path,url])=>{const image=new Image();await new Promise((yes,no)=>{image.onload=yes;image.onerror=no;image.src=url;});images.set(path,image);}));
function draw(snapshot){const camera=snapshot.payload.cameras.find(c=>c.space==='2d'&&c.primary),height=camera.orthographicHeight;drawWebGl2d({canvas,snapshot,width:1280,height:720,pixelRatio:1,view:{center:camera.transform2d.position,width:height*1280/720,height,viewBasis:camera.viewBasis2d},images});}
window.draw=async index=>{await ready;const snapshot=snapshots[index];draw(snapshot);const before=spriteWebGlWork(canvas);await new Promise(requestAnimationFrame);draw(snapshot);const after=spriteWebGlWork(canvas);if(before.textureUploads!==after.textureUploads||before.vertexAllocations!==after.vertexAllocations||before.targetAllocations!==after.targetAllocations)throw Error('unchanged frame allocated/uploaded static resources');const gl=canvas.getContext('webgl2'),ext=gl.getExtension('WEBGL_debug_renderer_info');return {tick:snapshot.tick,before,after,renderer:ext?gl.getParameter(ext.UNMASKED_RENDERER_WEBGL):gl.getParameter(gl.RENDERER),error:gl.getError()};};
window.rebuild=async()=>{const snapshot=snapshots.at(-1),before=spriteWebGlWork(canvas);disposeWebGl2d(canvas);draw(snapshot);const rebuilt=spriteWebGlWork(canvas);draw(snapshot);const stable=spriteWebGlWork(canvas);if(rebuilt.textureUploads!==stable.textureUploads)throw Error('generation upload repeated');return {before,rebuilt,stable};};
window.release=()=>{disposeWebGl2d(canvas);return spriteWebGlWork(canvas)===undefined;};`,
        );
        await build({
          entryPoints: [renderer],
          outfile: join(output, 'renderer.js'),
          bundle: true,
          platform: 'browser',
          format: 'esm',
          logLevel: 'error',
        });
        const html = join(output, 'index.html'),
          main = join(output, 'main.cjs');
        writeFileSync(
          html,
          '<style>html,body{margin:0;background:black}canvas{width:1280px;height:720px}</style><canvas></canvas><script type="module" src="renderer.js"></script>',
        );
        writeFileSync(
          main,
          `const {app,BrowserWindow}=require('electron'),fs=require('node:fs');app.setPath('userData',${JSON.stringify(join(output, 'user-data'))});app.commandLine.appendSwitch('force-device-scale-factor','1');app.whenReady().then(async()=>{let w;try{w=new BrowserWindow({show:false,width:1280,height:720,useContentSize:true,focusable:false,skipTaskbar:true,webPreferences:{backgroundThrottling:false}});await w.loadFile(${JSON.stringify(html)});w.showInactive();const samples=[];for(let i=0;i<${ticks.length};i++){const sample=await w.webContents.executeJavaScript('window.draw('+i+')');if(sample.error!==0)throw Error('WebGL '+sample.error);const image=await w.webContents.capturePage();fs.writeFileSync(${JSON.stringify(output)}+'/studio-'+sample.tick+'.png',image.toPNG());samples.push(sample);}const generation=await w.webContents.executeJavaScript('window.rebuild()');if(!await w.webContents.executeJavaScript('window.release()'))throw Error('resident resources');fs.writeFileSync(${JSON.stringify(join(output, 'studio.json'))},JSON.stringify({status:'PASS',samples,generation}));w.close();app.exit(0);}catch(error){fs.writeFileSync(${JSON.stringify(join(output, 'studio-failure.json'))},JSON.stringify({status:'FAIL',error:String(error)}));if(w)w.close();app.exit(1);}});`,
        );
        files.push(renderer, main, html, join(output, 'renderer.js'));
        const run = spawnSync(electron as unknown as string, [main], {
          encoding: 'utf8',
          windowsHide: true,
          timeout: 60000,
          maxBuffer: 4 * 1024 * 1024,
        });
        raw('studio-process', {
          exit: run.status,
          error: run.error?.message,
          stdout: run.stdout,
          stderr: run.stderr,
        });
        assert.equal(run.status, 0, run.stdout + run.stderr);
        const studio = JSON.parse(
          readFileSync(join(output, 'studio.json'), 'utf8'),
        );
        files.push(join(output, 'studio.json'));
        const comparisons = [];
        for (const row of playerRows) {
          const path = join(output, 'studio-' + row.tick + '.png');
          files.push(path);
          const a = readRgbaCapture(row.capture),
            b = readRgbaCapture(path);
          assert.equal(a.width, 1280);
          assert.equal(a.height, 720);
          assert.equal(a.width, b.width);
          assert.equal(a.height, b.height);
          let squared = 0,
            large = 0,
            union = 0,
            intersection = 0,
            foregroundSquared = 0;
          for (let p = 0; p < a.width * a.height; p++) {
            let onA = false,
              onB = false,
              max = 0,
              local = 0;
            for (let c = 0; c < 3; c++) {
              const x = a.pixels[p * 4 + c]!,
                y = b.pixels[p * 4 + c]!,
                diff = Math.abs(x - y);
              onA ||= x > 16;
              onB ||= y > 16;
              max = Math.max(max, diff);
              local += diff * diff;
            }
            squared += local;
            if (max > 32) large++;
            if (onA || onB) {
              union++;
              foregroundSquared += local;
            }
            if (onA && onB) intersection++;
          }
          const comparison = {
            tick: row.tick,
            rmse: Math.sqrt(squared / (a.width * a.height * 3)),
            foregroundRmse: Math.sqrt(
              foregroundSquared / Math.max(1, union * 3),
            ),
            largeDifferenceFraction: large / (a.width * a.height),
            silhouetteIou: union ? intersection / union : 1,
            foregroundPixels: union,
          };
          comparisons.push(comparison);
          raw('pixel-parity-progress', { comparisons, studio, playerRows });
          assert(union > 10000);
          assert(
            comparison.rmse <= 8 &&
              comparison.foregroundRmse <= 8 &&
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
          scope: '64_SOURCE_SPRITES_ORDINARY_PLAYER_SURFACE_AND_STUDIO_WEBGL2D',
          full512mesh32actors600frameBudget: 'NOT_RUN',
          physicalInput: 'NOT_RUN',
          mixedSpriteDelivery: 'UNAVAILABLE',
          actualEngineViewportImageWorker: 'NOT_RUN',
        });
        return {
          sprites: 64,
          actualPlayerSurfaceFrames: ticks.length * 3,
          studioCaptures: ticks.length,
          resolution: [1280, 720],
          comparisons,
          source: 'game-project/9/render1',
          qualification: 'NOT_ACCEPTED',
        };
      },
    },
  ],
  [
    ...nativeRuntimeEvidenceSources(),
    ...Object.keys(dependencies.metafile!.inputs),
    'scripts/engine/check-r15-sprite-source-gpu.ts',
    'scripts/engine/sprite-project-fixture.ts',
    'scripts/fixtures/read-rgba-capture.ts',
    'target/debug/game-runtime.exe',
    'target/debug/ai-game-player.exe',
    'docs/design/R15-SPRITE-SOURCE-CONTRACT.json',
  ],
  () => files,
);
