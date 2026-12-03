import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import electron from 'electron';
import { build, buildSync } from 'esbuild';
import { createMaterialProject } from './material-project-fixture.ts';
import { NativeProjectSession } from '../../studio/workspace/project-session-service.ts';
import { nativeRuntimeEvidenceSources } from '../r10/native-runtime-sources.ts';
import { verifiedRustRegression } from '../r10/architecture-rust-regression.ts';
import { readRgbaCapture } from '../fixtures/read-rgba-capture.ts';
import { runEngineGate } from './evidence.ts';
mkdirSync('artifacts/engine-functional/r15-studio-material-viewport', {
  recursive: true,
});
const output = mkdtempSync(
    resolve('artifacts/engine-functional/r15-studio-material-viewport/run-'),
  ),
  files: string[] = [];
const deps = buildSync({
  entryPoints: ['studio/electron/renderer/EngineViewport.tsx'],
  bundle: true,
  platform: 'browser',
  packages: 'external',
  write: false,
  outdir: 'unused-evidence-output',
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
  'studio-material-viewport',
  'ACTUAL_STUDIO_COMPONENT_MATERIAL_PARTIAL_NOT_ACCEPTED',
  [
    {
      id: 'ordinary-engine-viewport-committed-material-scalars-pixels-cache-and-disposal',
      async run() {
        const regression = verifiedRustRegression();
        files.push(
          regression.report,
          ...regression.runs.map((r: { log: string }) => r.log),
        );
        const fixture = createMaterialProject(output);
        files.push(...fixture.files);
        const snapshots = [],
          ticks = [1, 2, 3, 4, 6, 7];
        const session = await NativeProjectSession.open(
          fixture.root,
          resolve('target/debug/game-runtime.exe'),
          { render: true },
        );
        try {
          for (let tick = 1; tick <= 7; tick++) {
            assert.equal((await session.advance([[]])).failure, null);
            if (ticks.includes(tick))
              snapshots.push(session.renderSnapshot(1, tick)!);
          }
        } finally {
          await session.close();
        }
        raw('actual-sdk-snapshots', snapshots);
        const renderer = join(output, 'renderer.tsx'),
          viewport = resolve(
            'studio/electron/renderer/EngineViewport.tsx',
          ).replaceAll('\\', '/'),
          styles = resolve('studio/electron/renderer/styles.css').replaceAll(
            '\\',
            '/',
          );
        writeFileSync(
          renderer,
          `import React from'react';import{createRoot}from'react-dom/client';import{EngineViewport}from${JSON.stringify(viewport)};import${JSON.stringify(styles)};
const snapshots=${JSON.stringify(snapshots)},root=createRoot(document.querySelector('#root')),next=()=>new Promise(requestAnimationFrame);let current=0;
const owned=new Set(),counts={buffers:0,uploads:0};for(const kind of ['Buffer','Texture','Framebuffer','Renderbuffer','VertexArray','Program']){const prototype=WebGL2RenderingContext.prototype,create=prototype['create'+kind],remove=prototype['delete'+kind];prototype['create'+kind]=function(...args){const value=create.apply(this,args);if(value)owned.add(value);if(kind==='Buffer')counts.buffers++;return value;};prototype['delete'+kind]=function(value){owned.delete(value);return remove.call(this,value);};}const upload=WebGL2RenderingContext.prototype.bufferData;WebGL2RenderingContext.prototype.bufferData=function(...args){counts.uploads++;return upload.apply(this,args);};
window.aiGameStudio={workspace:{onExternalChange:()=>()=>{}}};
function render(snapshot){root.render(<EngineViewport snapshot={snapshot}mode="scene"showGrid={false}projectRoot=${JSON.stringify(fixture.root)}/>);}
window.draw=async index=>{current=index;render(snapshots[index]);for(let attempt=0;attempt<180;attempt++){await next();const canvas=document.querySelector('.engine-viewport-webgl');if(canvas?.dataset.renderTick===String(snapshots[index].tick)&&!document.querySelector('.engine-model-resource-status')){for(let settle=0;settle<5;settle++)await next();if(canvas.dataset.renderTick!==String(snapshots[index].tick)||document.querySelector('.engine-model-resource-status'))continue;return {tick:snapshots[index].tick,renderer:document.querySelector('.engine-viewport').dataset.renderer,counts:{...counts},owned:owned.size};}}throw Error(document.querySelector('.engine-model-resource-status')?.textContent??'viewport not ready');};
window.stable=async()=>{const before={...counts};for(let frame=0;frame<10;frame++){render({...snapshots[current],sequence:999+frame});await next();await next();}return {before,after:{...counts}};};
window.release=async()=>{root.unmount();for(let frame=0;frame<5;frame++)await next();return {owned:owned.size,counts};};`,
        );
        await build({
          entryPoints: [renderer],
          outfile: join(output, 'renderer.js'),
          bundle: true,
          platform: 'browser',
          format: 'esm',
          jsx: 'automatic',
          logLevel: 'error',
        });
        const html = join(output, 'index.html');
        writeFileSync(
          html,
          '<link rel="stylesheet"href="renderer.css"><style>html,body,#root{margin:0;width:1280px;height:720px;overflow:hidden}</style><div id="root"></div><script type="module"src="renderer.js"></script>',
        );
        const main = join(output, 'main.cjs');
        writeFileSync(
          main,
          `const{app,BrowserWindow}=require('electron'),fs=require('node:fs');app.setPath('userData',${JSON.stringify(join(output, 'user-data'))});app.commandLine.appendSwitch('force-device-scale-factor','1');app.whenReady().then(async()=>{let w;try{w=new BrowserWindow({show:false,width:1280,height:720,useContentSize:true,focusable:false,skipTaskbar:true,webPreferences:{backgroundThrottling:false}});await w.loadFile(${JSON.stringify(html)});w.showInactive();const samples=[];for(let index=0;index<6;index++){const sample=await w.webContents.executeJavaScript('window.draw('+index+')');samples.push(sample);fs.writeFileSync(${JSON.stringify(output)}+'/studio-'+sample.tick+'.png',(await w.webContents.capturePage()).toPNG());}const stable=await w.webContents.executeJavaScript('window.stable()'),release=await w.webContents.executeJavaScript('window.release()');fs.writeFileSync(${JSON.stringify(join(output, 'studio.json'))},JSON.stringify({status:'PASS',samples,stable,release}));w.close();app.exit(0);}catch(error){fs.writeFileSync(${JSON.stringify(join(output, 'studio-failure.json'))},JSON.stringify({status:'FAIL',error:String(error)}));if(w)w.close();app.exit(1);}});`,
        );
        files.push(
          renderer,
          main,
          html,
          ...['renderer.js', 'renderer.css'].map((p) => join(output, p)),
        );
        const run = spawnSync(electron as unknown as string, [main], {
          encoding: 'utf8',
          timeout: 60000,
          maxBuffer: 4 * 1024 * 1024,
          windowsHide: true,
        });
        raw('studio-process', {
          exit: run.status,
          error: run.error?.message,
          stdout: run.stdout,
          stderr: run.stderr,
        });
        assert.equal(run.status, 0, run.stdout + run.stderr);
        assert(!run.error);
        const path = join(output, 'studio.json'),
          observed = JSON.parse(readFileSync(path, 'utf8'));
        files.push(path);
        for (const tick of ticks)
          files.push(join(output, 'studio-' + tick + '.png'));
        assert(
          observed.samples.every(
            (s: { renderer: string }) => s.renderer === 'webgl2-depth',
          ),
        );
        assert.equal(
          observed.stable.after.buffers,
          observed.stable.before.buffers,
        );
        assert.equal(
          observed.stable.after.uploads,
          observed.stable.before.uploads,
        );
        assert.equal(
          observed.release.owned,
          0,
          'actual component unmount leaked owned WebGL handles',
        );
        const sample = (tick: number) => {
          const image = readRgbaCapture(
            join(output, 'studio-' + tick + '.png'),
          );
          return [
            ...image.pixels.subarray(
              (360 * image.width + 544) * 4,
              (360 * image.width + 544) * 4 + 3,
            ),
          ];
        };
        const materialPixels = {
          initial: sample(1),
          toon: sample(2),
          metal: sample(3),
          rough: sample(4),
          blue: sample(6),
          mirror: sample(7),
        };
        const delta = (a: number[], b: number[]) =>
          Math.max(...a.map((v, i) => Math.abs(v - b[i]!)));
        assert(
          delta(materialPixels.initial, materialPixels.toon) > 5,
          'actual viewport ignores source Toon',
        );
        assert(
          delta(materialPixels.initial, materialPixels.metal) > 5,
          'actual viewport ignores source metal',
        );
        assert(
          materialPixels.blue[2]! > materialPixels.blue[0]! * 1.2,
          'actual source color missing',
        );
        assert.deepEqual(
          materialPixels.blue,
          materialPixels.mirror,
          'actual mirrored double-sided color changed',
        );
        raw('actual-component-pixels', {
          materialPixels,
          actualWindowCaptures: 6,
          observed,
        });
        return {
          actualComponent: 'EngineViewport',
          actualWindowCaptures: 6,
          materialPixels,
          staticGeometryUploadsAfterCold: 0,
          unchangedBufferAllocations: 0,
          ownedGpuHandlesAfterUnmount: 0,
          watcher: 'NOT_RUN_READONLY_SUBSCRIPTION_STUB',
          full600FrameQualification: 'NOT_RUN',
        };
      },
    },
  ],
  [
    ...nativeRuntimeEvidenceSources(),
    ...Object.keys(deps.metafile!.inputs),
    'scripts/engine/check-r15-studio-material-viewport.ts',
    'scripts/engine/material-project-fixture.ts',
    'docs/design/R15-MATERIAL-SOURCE-CONTRACT.json',
    'target/debug/game-runtime.exe',
    'target/debug/ai-game-player.exe',
  ],
  () => files,
);
