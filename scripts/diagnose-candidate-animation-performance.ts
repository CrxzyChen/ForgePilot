/** Isolated, read-only timing of the real admitted candidate review path. */
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { performance } from 'node:perf_hooks';
import { serialize } from 'node:v8';
import { spawn } from 'node:child_process';
import { build } from 'esbuild';
import electron from 'electron';
import { prepareAssetCandidateAnimation } from '../studio/model/asset-candidate-animation-preview.ts';
import { readGlbContainer } from '../studio/model/model-glb-container.ts';

const out = mkdtempSync(resolve('artifacts/candidate-animation-performance-'));
const sourceRoot = resolve('work/projects/starfield-farm');
const jobs = JSON.parse(
  readFileSync(join(sourceRoot, '.aigame/local/asset-jobs/jobs.json'), 'utf8'),
).jobs;
const job = jobs.find(
  (value: { outputName: string }) =>
    value.outputName === 'starfield-indoor-body-shared-actions-v1.glb',
);
const candidate = job.candidates[0];
const start = performance.now(),
  bytes = readFileSync(join(sourceRoot, candidate.path));
const readMs = performance.now() - start;
const parsedAt = performance.now(),
  { document } = readGlbContainer(bytes);
const parsedMs = performance.now() - parsedAt;
const preparedAt = performance.now();
const prepared = prepareAssetCandidateAnimation({
  bytes,
  document,
  inspectorExecutable: resolve('target/debug/ai-game-player.exe'),
});
const prepareMs = performance.now() - preparedAt;
const model = {
  draw: prepared.draw,
  animation: prepared.animation,
  images: prepared.imageSources.map((image) => ({
    sha256: image.sha256,
    mimeType: image.mimeType,
    width: image.width,
    height: image.height,
    decodedBytes: image.decodedBytes,
    hasTransparency: image.hasTransparency,
    bytes: new Uint8Array(image.bytes),
  })),
};
writeFileSync(join(out, 'model.bin'), serialize(model));
writeFileSync(
  join(out, 'source.json'),
  JSON.stringify(
    {
      candidatePath: candidate.path,
      sha256: candidate.sha256,
      readMs,
      parsedMs,
      prepareMs,
      triangles: model.draw.geometry.triangleCount,
      parts: model.animation.parts.length,
      bones: model.animation.source.skeletons.map((s) => s.bones.length),
      images: model.images.map((i) => ({ width: i.width, height: i.height })),
      sourceBytes: bytes.length,
    },
    null,
    2,
  ),
);
const module = (path: string) =>
  JSON.stringify(resolve(path).replaceAll('\\', '/'));
writeFileSync(
  join(out, 'index.html'),
  '<meta charset="utf-8"><link rel="stylesheet" href="./renderer.css"><div id="root"></div><script src="./renderer.js" type="module"></script>',
);
writeFileSync(
  join(out, 'renderer.tsx'),
  `
import React,{Profiler,useState}from'react';import{createRoot}from'react-dom/client';import{flushSync}from'react-dom';
import{ChangeSetModelViewport}from${module('studio/electron/renderer/ChangeSetModelReview.tsx')};
import{ModelPreviewRenderer,fitModelCamera}from${module('studio/electron/renderer/model-preview-renderer.ts')};
import{loadImportedModelTextures}from${module('studio/electron/renderer/model-import-texture-loader.ts')};
import{ModelPreviewAnimation}from${module('studio/electron/renderer/model-preview-animation.ts')};
import{WebGlSkinner}from${module('studio/electron/renderer/webgl-animation-skinner.ts')};
import{sampleAnimationSourceTick}from${module('studio/animation/animation-sampler.ts')};
import{animationSkinPalette}from${module('studio/animation/animation-skinning.ts')};
import${module('studio/electron/renderer/styles.css')};
const timings={},gpuTimes={},glCalls={},longtasks=[],react=[];let phase='cold',readyAt=0,draws=0,live=true;const record=(k,v)=>(timings[phase+':'+k]??=[]).push(v);globalThis.__measure=record;
new PerformanceObserver(list=>longtasks.push(...list.getEntries().map(e=>({start:e.startTime,duration:e.duration})))).observe({type:'longtask'});
const timer=(proto,name,label)=>{const original=proto[name];proto[name]=function(...args){const start=performance.now();try{return original.apply(this,args)}finally{record(label,performance.now()-start)}}};
timer(ModelPreviewRenderer.prototype,'setGeometry','geometryInstall');timer(ModelPreviewRenderer.prototype,'setAnimation','animationInstall');timer(ModelPreviewRenderer.prototype,'draw','draw');timer(ModelPreviewAnimation.prototype,'seek','seek');timer(WebGlSkinner.prototype,'update','skinSubmit');
for(const name of ['getParameter','getError','getUniformLocation','texSubImage2D','bufferData','drawArrays','texImage2D','texStorage2D']){const original=WebGL2RenderingContext.prototype[name];WebGL2RenderingContext.prototype[name]=function(...args){const start=performance.now();try{return original.apply(this,args)}finally{const key=phase+':'+name;const value=glCalls[key]??={count:0,ms:0,max:0};const ms=performance.now()-start;value.count++;value.ms+=ms;value.max=Math.max(value.max,ms)}}}
let model;const transferStart=performance.now();model=await window.fixture.load();const transferMs=performance.now()-transferStart;
const root=createRoot(document.getElementById('root'));let close;const mountAt=performance.now();
function App(){const[open,setOpen]=useState(true);close=()=>flushSync(()=>setOpen(false));return open&&<Profiler id="review" onRender={(_id,p,ms)=>react.push({phase,p,ms})}><ChangeSetModelViewport model={model} animation={model.animation} label="测量" onReady={value=>{if(value&&!readyAt)readyAt=performance.now()}}/></Profiler>};
root.render(<App/>);const sleep=ms=>new Promise(r=>setTimeout(r,ms));while(!readyAt){await sleep(30);if(document.querySelector('[data-model-state="error"]'))throw Error(document.body.innerText)}
const source=model.animation.source,clip=source.clips[0];
phase='pure';for(let i=0;i<400;i++){const t=performance.now(),sample=sampleAnimationSourceTick(source,clip.id,i%clip.durationTicks);record('sample',performance.now()-t);const poses=new Map(sample.poses.map(p=>[p.id,p.pose]));const p=performance.now();for(const part of model.animation.parts.filter(p=>p.kind==='skin'))animationSkinPalette(source,part.bindingId,poses);record('palette',performance.now()-p)}
const frameRun=async(name,frames)=>{phase=name;const stamps=[];for(let i=0;i<frames;i++)await new Promise(resolve=>requestAnimationFrame(t=>{stamps.push(t);resolve()}));timings[name+':rafInterval']=stamps.slice(1).map((t,i)=>t-stamps[i]);};
await frameRun('paused',120);document.querySelector('[data-action="toggle-model-animation"]').click();await frameRun('playing',360);document.querySelector('[data-action="toggle-model-animation"]').click();
const gl=document.querySelector('canvas').getContext('webgl2'),ext=gl.getExtension('WEBGL_debug_renderer_info');const renderer=ext?gl.getParameter(ext.UNMASKED_RENDERER_WEBGL):gl.getParameter(gl.RENDERER);
const image=document.querySelector('canvas').toDataURL();close();await sleep(100);phase='parity';
const canvas=document.createElement('canvas'),preview=new ModelPreviewRenderer(canvas),textures=await loadImportedModelTextures({images:model.images,textures:model.draw.textures},new AbortController().signal);
const options={samplers:new Map(model.draw.textures.map(t=>[t.resourceId,t.sampler])),doubleSided:new Map(model.draw.materialSettings.map(m=>[m.id,m.doubleSided]))},camera=fitModelCamera({...model.draw.geometry,bounds:model.animation.bounds});
const parity=[];for(const clipId of [null,model.animation.clips[0].id,model.animation.clips[1].id]){const snapshots=[];for(const optimized of [false,true]){preview.setGeometry(model.draw.geometry,textures.bindings,{...options,...(optimized?{animationParts:model.animation.parts}:{})});preview.setAnimation(model.animation);preview.setAnimationTime(clipId,30);preview.draw(camera,960,600);snapshots.push(canvas.toDataURL())}if(snapshots[0]!==snapshots[1])throw Error('GPU_PARITY_FAILED:'+clipId);parity.push({clipId,tick:30,byteIdentical:true})}textures.close();preview.dispose();canvas.getContext('webgl2').getExtension('WEBGL_lose_context')?.loseContext();
const stats=values=>{const sorted=[...values].sort((a,b)=>a-b);return{count:values.length,mean:values.reduce((a,b)=>a+b,0)/values.length,p50:sorted[Math.floor(sorted.length*.5)],p95:sorted[Math.floor(sorted.length*.95)],p99:sorted[Math.min(sorted.length-1,Math.floor(sorted.length*.99))],max:sorted.at(-1)}};
window.result={status:'PASS',renderer,transferMs,readyMs:readyAt-mountAt,timings:Object.fromEntries(Object.entries(timings).map(([k,v])=>[k,stats(v)])),glCalls,longtasks,react,parity,images:model.images.map(i=>({width:i.width,height:i.height})),image};
`,
);
await build({
  entryPoints: [join(out, 'renderer.tsx')],
  bundle: true,
  platform: 'browser',
  format: 'esm',
  outfile: join(out, 'renderer.js'),
  logLevel: 'error',
  plugins: [
    {
      name: 'measure-preparation',
      setup(builder) {
        builder.onLoad(
          {
            filter:
              /(outline-vertices|model-tangent-buffer|model-import-texture-loader)\.ts$/,
          },
          (args) => {
            let code = readFileSync(args.path, 'utf8');
            const name = args.path.includes('outline-vertices')
              ? 'outlineVertices'
              : args.path.includes('model-tangent-buffer')
                ? 'tangentBuffer'
                : 'loadImportedModelTextures';
            const async = name === 'loadImportedModelTextures';
            code = code.replace(
              'export ' + (async ? 'async ' : '') + 'function ' + name + '(',
              (async ? 'async ' : '') + 'function measuredOriginal(',
            );
            code +=
              '\nexport ' +
              (async ? 'async ' : '') +
              'function ' +
              name +
              '(...args){const start=performance.now();try{return ' +
              (async ? 'await ' : '') +
              'measuredOriginal(...args)}finally{globalThis.__measure?.(' +
              JSON.stringify(name) +
              ',performance.now()-start)}}';
            return { contents: code, loader: 'ts' };
          },
        );
      },
    },
  ],
});
writeFileSync(
  join(out, 'preload.cjs'),
  `const{contextBridge,ipcRenderer}=require('electron');contextBridge.exposeInMainWorld('fixture',{load:()=>ipcRenderer.invoke('load')});`,
);
writeFileSync(
  join(out, 'main.cjs'),
  `const{app,BrowserWindow,ipcMain}=require('electron');const fs=require('node:fs'),v8=require('node:v8');const data=v8.deserialize(fs.readFileSync(${JSON.stringify(join(out, 'model.bin'))}));app.setPath('userData',${JSON.stringify(join(out, 'profile'))});ipcMain.handle('load',()=>data);app.whenReady().then(async()=>{const win=new BrowserWindow({width:1100,height:760,show:false,webPreferences:{preload:${JSON.stringify(join(out, 'preload.cjs'))},contextIsolation:true,sandbox:true,backgroundThrottling:false,offscreen:true}});const errors=[];win.webContents.on('console-message',(_e,l,m)=>{if(l>=3)errors.push(m)});try{await win.loadFile(${JSON.stringify(join(out, 'index.html'))});let result;for(let i=0;i<1200;i++){result=await win.webContents.executeJavaScript('window.result');if(result)break;await new Promise(r=>setTimeout(r,30));}if(!result)throw Error('Timed out '+errors.join(' | '));fs.writeFileSync(${JSON.stringify(join(out, 'frame.png'))},Buffer.from(result.image.split(',')[1],'base64'));delete result.image;result.errors=errors;fs.writeFileSync(${JSON.stringify(join(out, 'result.json'))},JSON.stringify(result,null,2));win.destroy();app.exit(0)}catch(e){console.error(e);win.destroy();app.exit(1)}});`,
);
console.log(JSON.stringify({ out, prepareMs }));
const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;
const child = spawn(electron as unknown as string, [join(out, 'main.cjs')], {
  env,
  windowsHide: true,
  stdio: 'pipe',
});
let logs = '';
child.stdout.on('data', (b) => {
  logs += b;
});
child.stderr.on('data', (b) => {
  logs += b;
});
const timeout = setTimeout(() => child.kill(), 60000);
const exitCode = await new Promise((resolve) =>
  child.on('exit', resolve),
).finally(() => clearTimeout(timeout));
writeFileSync(join(out, 'electron.log'), logs);
console.log(JSON.stringify({ out, exitCode }));
if (exitCode !== 0) process.exitCode = 1;
