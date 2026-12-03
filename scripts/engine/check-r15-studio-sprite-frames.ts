import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import electron from 'electron';
import { build, buildSync } from 'esbuild';
import { createSpriteProject } from './sprite-project-fixture.ts';
import { NativeProjectSession } from '../../studio/workspace/project-session-service.ts';
import { nativeRuntimeEvidenceSources } from '../r10/native-runtime-sources.ts';
import { verifiedRustRegression } from '../r10/architecture-rust-regression.ts';
import { runEngineGate } from './evidence.ts';
import { referenceMachine } from './reference-machine.ts';
import { readRgbaCapture } from '../fixtures/read-rgba-capture.ts';
mkdirSync('artifacts/engine-functional/r15-studio-sprite-frames', {
  recursive: true,
});
const output = mkdtempSync(
    resolve('artifacts/engine-functional/r15-studio-sprite-frames/run-'),
  ),
  files: string[] = [];
const dependencies = buildSync({
  entryPoints: ['studio/electron/renderer/EngineViewport.tsx'],
  bundle: true,
  platform: 'browser',
  format: 'esm',
  write: false,
  outdir: 'unused-sprite-viewport-evidence-output',
  packages: 'external',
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
  'studio-sprite-frames',
  'ACTUAL_64SPRITE_120WARM600FRAMES_CPU_AND_GPU_PARTIAL_NOT_PARENT_ACCEPTANCE',
  [
    {
      id: 'ordinary-engine-viewport-real-hash-decoder-image-reuse-pivot-pick-and-resource-release',
      async run() {
        const hardware=referenceMachine();raw('hardware',hardware);const budget=JSON.parse(readFileSync('docs/design/R15-RENDER-ANIMATION-CONTRACT.json','utf8')).budgets;assert.equal(hardware.id,budget.referenceMachineId);
        const regression = verifiedRustRegression();
        files.push(
          regression.report,
          ...regression.runs.map((r: { log: string }) => r.log),
        );
        const fixture = createSpriteProject(output);
        files.push(...fixture.files);
        const snapshots = [];
        const session = await NativeProjectSession.open(
          fixture.root,
          resolve('target/debug/game-runtime.exe'),
          { render: true },
        );
        try {
          snapshots.push(session.renderSnapshot(1, 0)!);
          for (let tick = 1; tick <= 12; tick++) {
            await session.advance([[]]);
            if ([5, 9, 12].includes(tick))
              snapshots.push(session.renderSnapshot(1, tick)!);
          }
        } finally {
          await session.close();
        }
        raw('actual-sdk-snapshots', snapshots);
        const viewport = resolve(
            'studio/electron/renderer/EngineViewport.tsx',
          ).replaceAll('\\', '/'),
          workModule = resolve(
            'studio/electron/renderer/webgl2d-sprites.ts',
          ).replaceAll('\\', '/'),
          styles = resolve('studio/electron/renderer/styles.css').replaceAll(
            '\\',
            '/',
          );
        const gpuObserver=resolve('studio/electron/renderer/webgl-gpu-pass-observer.ts').replaceAll('\\','/');
        const renderer = join(output, 'renderer.tsx');
        writeFileSync(
          renderer,
          `import {WebGlGpuPassObserver}from${JSON.stringify(gpuObserver)};import React from 'react';import {createRoot}from'react-dom/client';import {EngineViewport}from${JSON.stringify(viewport)};import {spriteWebGlWork}from${JSON.stringify(workModule)};import${JSON.stringify(styles)};
const frameRows=[],nativeRaf=window.requestAnimationFrame.bind(window);let measuring=false,gpuTimer,passDraws=0;
window.requestAnimationFrame=callback=>nativeRaf(time=>{const canvas=document.querySelector('.engine-viewport-webgl'),before=canvas?spriteWebGlWork(canvas)?.frames??0:0,started=performance.now();try{callback(time);}finally{const ended=performance.now(),current=document.querySelector('.engine-viewport-webgl'),after=current?spriteWebGlWork(current)?.frames??0:0;if(measuring&&after>before){if(gpuTimer){if(passDraws!==65)throw Error('Expected64 sprite draws and one output pass');gpuTimer.present(64);passDraws=0;}frameRows.push({frame:after,at:time,handlerMs:ended-started});}}});
const root=createRoot(document.querySelector('#root')),snapshots=${JSON.stringify(snapshots)},projectRoot=${JSON.stringify(fixture.root)},picks=[];let current=0;
window.aiGameStudio={workspace:{onExternalChange:()=>()=>{},nativeImageResource:(path,hash,root)=>window.spriteBridge.read(path,hash,root)}};
const next=()=>new Promise(requestAnimationFrame);function render(snapshot){root.render(<EngineViewport snapshot={snapshot}mode="scene"showGrid={false}projectRoot={projectRoot}onPick={id=>picks.push(id)}/>);}
window.draw=async index=>{current=index;const before=spriteWebGlWork(document.querySelector('.engine-viewport-webgl'));render({...snapshots[index],payload:structuredClone(snapshots[index].payload)});for(let i=0;i<180;i++){await next();const canvas=document.querySelector('.engine-viewport-webgl'),work=canvas&&spriteWebGlWork(canvas);if(work&&canvas.dataset.renderTick===String(snapshots[index].tick)&&work.frames>(before?.frames??0)&&!document.querySelector('.engine-model-resource-status')){for(let settle=0;settle<5;settle++)await next();if(canvas.dataset.renderTick!==String(snapshots[index].tick)||document.querySelector('.engine-model-resource-status'))continue;return {index,tick:snapshots[index].tick,work:spriteWebGlWork(canvas),renderer:document.querySelector('.engine-viewport').dataset.renderer,visible:document.querySelector('.engine-viewport').dataset.viewportVisible,debug:(()=>{const gl=canvas.getContext('webgl2'),overlay=document.querySelector('.engine-viewport-overlay').getContext('2d');const points=[[600,640],[920,640],[615,385]].map(([x,y])=>{const pixel=new Uint8Array(4);gl.readPixels(x,719-y,1,1,gl.RGBA,gl.UNSIGNED_BYTE,pixel);return {x,y,gpu:[...pixel],overlay:[...overlay.getImageData(x,y,1,1).data]};});return {points,attributes:gl.getContextAttributes(),white:snapshots[index].payload.drawables.filter(d=>d.objectId==='fixture:sprite-3'||d.objectId==='fixture:sprite-27')};})()};}}throw Error(JSON.stringify({error:document.querySelector('.engine-model-resource-status')?.textContent??'viewport never ready',body:document.body.innerHTML.slice(0,3000),visibility:document.visibilityState,rect:document.querySelector('.engine-viewport-overlay')?.getBoundingClientRect().toJSON()}));};
window.measure=async gpu=>{const canvas=document.querySelector('.engine-viewport-webgl'),gl=canvas.getContext('webgl2'),originalDraw=gl.drawArrays;const repetitions=[];for(let rep=0;rep<3;rep++){await window.draw(0);const before=spriteWebGlWork(canvas),startRows=frameRows.length;if(gpu){gpuTimer=new WebGlGpuPassObserver(gl);gl.drawArrays=function(...args){if(passDraws===0)gpuTimer.begin(0);const result=originalDraw.apply(this,args);if(++passDraws===65)gpuTimer.end();return result;};}measuring=true;try{for(let f=0;f<720;f++){const previous=spriteWebGlWork(canvas).frames;render({...snapshots[0],sequence:10000+rep*720+f,payload:structuredClone(snapshots[0].payload)});let ready=false;for(let wait=0;wait<120;wait++){await next();if(document.querySelector('.engine-model-resource-status'))throw Error('Unexpected resource failure');if(spriteWebGlWork(canvas).frames>previous){ready=true;break;}}if(!ready)throw Error('Missing actual sprite frame');}measuring=false;gl.drawArrays=originalDraw;for(let settle=0;settle<8;settle++)await next();const rows=frameRows.slice(startRows),after=spriteWebGlWork(canvas),timings=gpuTimer?.report();repetitions.push({rep,gpu,before,after,rows,timings});}finally{measuring=false;gl.drawArrays=originalDraw;gpuTimer?.dispose();gpuTimer=undefined;passDraws=0;}}return repetitions;};
window.pick=async()=>{const canvas=document.querySelector('.engine-viewport-overlay');canvas.dispatchEvent(new MouseEvent('click',{bubbles:true,clientX:640,clientY:360,button:0}));await next();return picks;};
window.stable=async()=>{const canvas=document.querySelector('.engine-viewport-webgl'),before=spriteWebGlWork(canvas);render({...snapshots[current],sequence:999});for(let i=0;i<10;i++)await next();const after=spriteWebGlWork(canvas);return {before,after};};
window.release=async()=>{const canvas=document.querySelector('.engine-viewport-webgl');root.unmount();for(let i=0;i<4;i++)await next();return {work:spriteWebGlWork(canvas)};};`,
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
        const reader = join(output, 'reader.ts'),
          nativeReader = resolve(
            'studio/electron/native-image-resource.ts',
          ).replaceAll('\\', '/');
        writeFileSync(
          reader,
          `export {readNativeImageResource}from${JSON.stringify(nativeReader)};`,
        );
        await build({
          entryPoints: [reader],
          outfile: join(output, 'reader.cjs'),
          bundle: true,
          platform: 'node',
          format: 'cjs',
          logLevel: 'error',
        });
        const preload = join(output, 'preload.cjs');
        writeFileSync(
          preload,
          "const{contextBridge,ipcRenderer}=require('electron');contextBridge.exposeInMainWorld('spriteBridge',{read:(path,hash,root)=>ipcRenderer.invoke('sprite-image',path,hash,root)});",
        );
        const html = join(output, 'index.html');
        writeFileSync(
          html,
          '<link rel="stylesheet"href="renderer.css"><style>html,body,#root{margin:0;width:1280px;height:720px;overflow:hidden}</style><div id="root"></div><script type="module"src="renderer.js"></script>',
        );
        const main = join(output, 'main.cjs');
        writeFileSync(
          main,
          `const{app,BrowserWindow,ipcMain}=require('electron'),fs=require('node:fs'),reader=require(${JSON.stringify(join(output, 'reader.cjs'))});let reads=0,active=0,maximum=0;const hashes=${JSON.stringify(JSON.parse(readFileSync(join(fixture.root, 'assets/resources.json'), 'utf8')).resources)};ipcMain.handle('sprite-image',async(event,path,hash,root)=>{if(root!==${JSON.stringify(fixture.root)}||!hashes.some(r=>r.projectPath===path&&r.sourceHash===hash))return{ok:false,error:{message:'fixture resource authority'}};reads++;active++;maximum=Math.max(maximum,active);try{return{ok:true,value:await reader.readNativeImageResource(root,path,hash,()=>true,${JSON.stringify(resolve('target/debug/ai-game-player.exe'))})};}catch(error){return{ok:false,error:{message:String(error)}};}finally{active--;}});app.setPath('userData',${JSON.stringify(join(output, 'user-data'))});app.commandLine.appendSwitch('force-device-scale-factor','1');app.whenReady().then(async()=>{let w;try{w=new BrowserWindow({show:false,width:1280,height:720,useContentSize:true,focusable:false,skipTaskbar:true,webPreferences:{preload:${JSON.stringify(preload)},backgroundThrottling:false}});w.webContents.on('console-message',(_,level,message)=>fs.appendFileSync(${JSON.stringify(join(output, 'console.log'))},String(level)+' '+message+'\\n'));await w.loadFile(${JSON.stringify(html)});w.showInactive();const samples=[];await w.webContents.executeJavaScript('window.draw(0)');const cpuFrames=await w.webContents.executeJavaScript('window.measure(false)'),gpuFrames=await w.webContents.executeJavaScript('window.measure(true)');for(let i=0;i<4;i++){const sample=await w.webContents.executeJavaScript('window.draw('+i+')');samples.push({...sample,reads,maximum});fs.writeFileSync(${JSON.stringify(output)}+'/studio-'+sample.tick+'.png',(await w.webContents.capturePage()).toPNG());if(i===0){const picks=await w.webContents.executeJavaScript('window.pick()');if(picks.at(-1)!=='fixture:sprite-27')throw Error('noncenter pivot pick '+JSON.stringify(picks));}}const stable=await w.webContents.executeJavaScript('window.stable()'),released=await w.webContents.executeJavaScript('window.release()');fs.writeFileSync(${JSON.stringify(join(output, 'studio.json'))},JSON.stringify({status:'PASS',samples,reads,maximum,stable,released,cpuFrames,gpuFrames}));w.close();app.exit(0);}catch(error){fs.writeFileSync(${JSON.stringify(join(output, 'studio-failure.json'))},JSON.stringify({status:'FAIL',error:String(error),reads,maximum}));if(w)w.close();app.exit(1);}});`,
        );
        files.push(
          renderer,
          reader,
          preload,
          html,
          main,
          ...['renderer.js', 'renderer.css', 'reader.cjs'].map((p) =>
            join(output, p),
          ),
        );
        const run = spawnSync(electron as unknown as string, [main], {
          encoding: 'utf8',
          timeout: 240000,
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
        const path = join(output, 'studio.json'),
          result = JSON.parse(readFileSync(path, 'utf8'));
        files.push(path);
        const percentile=(values:number[],p:number)=>[...values].sort((a,b)=>a-b)[Math.ceil(values.length*p)-1]!;
        const measurements=[];for(const rep of [...result.cpuFrames,...result.gpuFrames]){assert(rep.rows.length>=720);assert(rep.after.frames-rep.before.frames>=rep.rows.length);assert.equal(rep.after.drawCalls-rep.before.drawCalls,(rep.after.frames-rep.before.frames)*64);for(const key of ['textureUploads','textureReleases','targetAllocations','vertexAllocations'])assert.equal(rep.after[key],rep.before[key],'Static work '+key);const rows=rep.rows.slice(120,720);assert.equal(rows.length,600);assert(rows.every((r:any)=>Number.isFinite(r.handlerMs)&&r.handlerMs>=0));const cpuP95=percentile(rows.map((r:any)=>r.handlerMs),.95);let gpuP95:number|undefined;if(rep.gpu){assert.equal(rep.timings.samples.length,rep.rows.length);assert.equal(rep.timings.created,rep.timings.deleted);assert.equal(rep.timings.pending,0);assert.equal(rep.timings.active,false);const times=rep.timings.samples.slice(120,720);assert(times.every((r:any)=>r.submissions===64&&Number.isFinite(r.milliseconds)&&r.milliseconds>=0));assert(times.some((r:any)=>r.milliseconds>0));gpuP95=percentile(times.map((r:any)=>r.milliseconds),.95);}measurements.push({rep:rep.rep,gpu:rep.gpu,warmFrames:120,measuredFrames:600,actualCompletedRafFrames:rep.rows.length,allRendererFrames:rep.after.frames-rep.before.frames,unmeasuredNonRafOrSettleFrames:rep.after.frames-rep.before.frames-rep.rows.length,cpuHandlerP95Ms:cpuP95,cpuBudget:rep.gpu?'NOT_QUALIFIED_OPT_IN_GPU_ADAPTER':cpuP95<=budget.frameProcessingP95Ms?'PASS':'FAIL',gpuPassP95Ms:gpuP95,gpuBudget:rep.gpu?gpuP95!<=budget.gpuMainPassP95Ms?'PASS':'FAIL':'NOT_MEASURED',scope:'Pure2D64sprites at unchanged sourceTick0; actual React update and production RAF rendering. CPU handler excludes React scheduling/IPC; GPU test adapter wraps64 sprite draws and output encode. No production GPU observer installation or full journey/Player/full parent qualification.'});}raw('measurements',measurements);
        for (const sample of result.samples) {
          assert.equal(sample.renderer, 'webgl2-sprite-linear');
          assert.equal(sample.visible, 'true');
          files.push(join(output, 'studio-' + sample.tick + '.png'));
          assert.equal(sample.debug.attributes.alpha, false);
          assert.equal(sample.debug.attributes.preserveDrawingBuffer, true);
          const capture = readRgbaCapture(
            join(output, 'studio-' + sample.tick + '.png'),
          );
          const offset = (385 * capture.width + 615) * 4;
          assert(
            capture.pixels
              .subarray(offset, offset + 3)
              .every((value) => value > 240),
            'actual window lost white pivot sprite',
          );
          let whitePixels = 0;
          for (let pixel = 0; pixel < capture.width * capture.height; pixel++)
            if (
              [0, 1, 2].every(
                (channel) => capture.pixels[pixel * 4 + channel]! > 240,
              )
            )
              whitePixels++;
          assert(whitePixels > 30000, 'actual window lost atlas white regions');
        }
        assert.equal(result.reads, 2);
        assert(result.maximum <= 2);
        assert.equal(
          result.stable.before.textureUploads,
          result.stable.after.textureUploads,
        );
        assert.equal(
          result.stable.before.vertexAllocations,
          result.stable.after.vertexAllocations,
        );
        assert.equal(result.released.work, undefined);
        return {
          actualComponent: 'EngineViewport',
          realRustImageInspections: 2,
          workerReadConcurrency: result.maximum,
          unchangedFrameImageReads: 0,
          pivotPick: 'fixture:sprite-27',
          captures: 4,
          measurements,scope: 'PURE2D_STATIC64_FRAMES_NOT_MIXED_OR_PARENT_QUALIFICATION',
          result,
        };
      },
    },
  ],
  [
    ...nativeRuntimeEvidenceSources(),
    ...Object.keys(dependencies.metafile!.inputs),
    'studio/electron/native-image-resource.ts',
    'studio/model/model-image-inspection.ts',
    'studio/electron/renderer/styles.css',
    'scripts/engine/check-r15-studio-sprite-frames.ts',
    'scripts/engine/sprite-project-fixture.ts',
    'docs/design/R15-SPRITE-SOURCE-CONTRACT.json',
    'docs/design/R15-RENDER-ANIMATION-CONTRACT.json',
    'studio/electron/renderer/webgl-gpu-pass-observer.ts',
    'scripts/engine/reference-machine.ts',
    'scripts/fixtures/read-rgba-capture.ts',
    'target/debug/game-runtime.exe',
    'target/debug/ai-game-player.exe',
  ],
  () => files,
);
