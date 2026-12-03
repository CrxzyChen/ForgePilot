import assert from 'node:assert/strict';
import {mkdirSync,mkdtempSync,readFileSync,writeFileSync,readdirSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {spawnSync} from 'node:child_process';
import {build} from 'esbuild';
import electron from 'electron';
import {createControllerProjectFixture} from './controller-project-fixture.ts';
import {NativeProjectSession} from '../../studio/workspace/project-session-service.ts';
import {nativeRuntimeEvidenceSources} from '../r10/native-runtime-sources.ts';
import {runEngineGate} from './evidence.ts';
import {readRgbaCapture} from '../fixtures/read-rgba-capture.ts';
import type {RuntimeRenderSnapshot} from '../../studio/contracts/runtime-session-protocol.ts';
mkdirSync('artifacts/engine-functional/r15-controller-studio-viewport',{recursive:true});
const out=mkdtempSync(resolve('artifacts/engine-functional/r15-controller-studio-viewport/run-')),files:string[]=[],runtime=resolve('target/debug/game-runtime.exe');
const deps=await build({entryPoints:['studio/electron/renderer/EngineViewport.tsx'],bundle:true,platform:'browser',packages:'external',write:false,
  outdir:'unused-controller-viewport-deps',metafile:true,logLevel:'silent'});
const coldDeps=await build({entryPoints:['studio/workspace/studio-command-registry.ts','studio/electron/model-import-preview-requests.ts','studio/model/model-import-preview-worker.ts'],
  bundle:true,platform:'node',format:'esm',packages:'external',write:false,outdir:'unused-controller-worker-deps',metafile:true,logLevel:'silent'});
const save=(name:string,body:string)=>{const p=join(out,name);mkdirSync(join(p,'..'),{recursive:true});writeFileSync(p,body);files.push(p);return p;};
const absolute=(p:string)=>JSON.stringify(resolve(p).replaceAll('\\','/'));
await runEngineGate('R15','r15-render-animation/1','controller-studio-viewport','ACTUAL_DEFAULT_COMPONENT_AND_RESOURCE_WORKER_GPU_PARTIAL_BUDGET_AND_PLAYER_NOT_ACCEPTED',[
  {id:'ordinary-engine-viewport-actual-source7-owner-workers-committed-poses-pixels-hot-residency-and-release',async run(){
    const f=createControllerProjectFixture(out),host=await NativeProjectSession.open(f.root,runtime,{render:true}),snapshots:RuntimeRenderSnapshot[]=[];
    try{snapshots.push(host.renderSnapshot(1,0)!);for(let tick=0;tick<600;tick++){
      assert.equal((await host.advance([[]])).failure,null);
      if([121,135,241,301,331,421,480,600].includes(tick+1))snapshots.push(host.renderSnapshot(1,tick+1)!);
    }}finally{await host.close();}
    files.push(...readdirSync(f.root,{recursive:true,withFileTypes:true}).filter(e=>e.isFile()).map(e=>join(e.parentPath,e.name)));
    save('actual-host-frames.json',JSON.stringify(snapshots));
    const ownerSource=save('controller-preview/owner.ts',`export{StudioCommandRegistry}from${absolute('studio/workspace/studio-command-registry.ts')};export{ModelImportPreviewRequests}from${absolute('studio/electron/model-import-preview-requests.ts')};`);
    await build({entryPoints:[ownerSource],bundle:true,platform:'node',format:'esm',packages:'external',outfile:join(out,'controller-preview/owner.mjs'),logLevel:'silent'});
    await build({entryPoints:['studio/model/model-import-preview-worker.ts'],bundle:true,platform:'node',format:'esm',packages:'external',outfile:join(out,'import-preview-worker/worker.js'),logLevel:'silent'});
    // Existing packaged default worker selection resolves relative to owner.mjs.
    save('package.json','{"type":"module"}');
    const preload=save('preload.cjs',`const{contextBridge,ipcRenderer}=require('electron');contextBridge.exposeInMainWorld('aiGameStudio',{workspace:{assetPreview:p=>ipcRenderer.invoke('controller-asset',p),readText:p=>ipcRenderer.invoke('controller-read',p),animationResourcePreview:r=>ipcRenderer.invoke('controller-animation',r),modelResourcePreview:r=>ipcRenderer.invoke('controller-model',r),modelResourcePreviewCancel:r=>ipcRenderer.invoke('controller-cancel',r),onExternalChange:()=>()=>{}}});`);
    const renderer=save('renderer.tsx',`import React from'react';import{createRoot}from'react-dom/client';import{EngineViewport}from${absolute('studio/electron/renderer/EngineViewport.tsx')};import{webGlAnimationWork}from${absolute('studio/electron/renderer/webgl-animated-model-resource.ts')};import{webGlSelectedAnimationWork}from${absolute('studio/electron/renderer/webgl3d-renderer.ts')};import${absolute('studio/electron/renderer/styles.css')};
const snapshots=${JSON.stringify(snapshots)},root=createRoot(document.querySelector('#root')),next=()=>new Promise(requestAnimationFrame);let current=0;
const owned=new Set(),counts={buffers:0,uploads:0,morphUploads:0};for(const kind of ['Buffer','Texture','Framebuffer','Renderbuffer','VertexArray','Program','Shader','TransformFeedback']){const p=WebGL2RenderingContext.prototype,create=p['create'+kind],remove=p['delete'+kind];p['create'+kind]=function(...args){const v=create.apply(this,args);if(v)owned.add(v);if(kind==='Buffer')counts.buffers++;return v;};p['delete'+kind]=function(v){owned.delete(v);return remove.call(this,v);};}const upload=WebGL2RenderingContext.prototype.bufferData;WebGL2RenderingContext.prototype.bufferData=function(...args){counts.uploads++;return upload.apply(this,args);};const texture=WebGL2RenderingContext.prototype.texImage2D;WebGL2RenderingContext.prototype.texImage2D=function(...args){if(args[2]===this.RGBA32F&&args[3]===192)counts.morphUploads++;return texture.apply(this,args);};
const render=s=>root.render(<EngineViewport snapshot={s}mode="scene"showGrid={false}projectRoot=${JSON.stringify(f.root)}/>);
window.draw=async index=>{current=index;render(snapshots[index]);for(let attempt=0;attempt<1200;attempt++){await next();const canvas=document.querySelector('.engine-viewport-webgl');if(canvas?.dataset.renderTick===String(snapshots[index].tick)&&!document.querySelector('.engine-model-resource-status')){for(let settle=0;settle<8;settle++)await next();if(canvas.dataset.renderTick!==String(snapshots[index].tick)||document.querySelector('.engine-model-resource-status'))continue;const gl=canvas.getContext('webgl2');return{tick:snapshots[index].tick,renderer:document.querySelector('.engine-viewport').dataset.renderer,counts:{...counts},owned:owned.size,work:webGlAnimationWork(gl),cadence:webGlSelectedAnimationWork(canvas)};}}throw Error(document.querySelector('.engine-model-resource-status')?.textContent??'viewport never ready');};
window.stable=async()=>{const before={...counts};for(let i=0;i<12;i++){render({...snapshots[current],sequence:1000+i});await next();await next();}return{before,after:{...counts}};};
window.release=async()=>{root.unmount();for(let i=0;i<8;i++)await next();return{owned:owned.size,counts};};`);
    await build({entryPoints:[renderer],outfile:join(out,'renderer.js'),bundle:true,platform:'browser',format:'esm',jsx:'automatic',logLevel:'error'});
    const html=save('index.html','<link rel="stylesheet"href="renderer.css"><style>html,body,#root{margin:0;width:1280px;height:720px;overflow:hidden}</style><div id="root"></div><script type="module"src="renderer.js"></script>');
    const main=save('main.cjs',`const{app,BrowserWindow,ipcMain}=require('electron'),fs=require('node:fs');app.setPath('userData',${JSON.stringify(join(out,'user-data'))});app.commandLine.appendSwitch('force-device-scale-factor','1');app.whenReady().then(async()=>{let w,owner;const calls={asset:0,read:0,animation:0,model:0,cancel:0},responses=[];try{const{StudioCommandRegistry,ModelImportPreviewRequests}=await import(${JSON.stringify('file:///'+join(out,'controller-preview/owner.mjs').replaceAll('\\','/'))});owner=new StudioCommandRegistry({projectRoot:${JSON.stringify(f.root)},kernelCliPath:${JSON.stringify(resolve('target/debug/kernelctl.exe'))},playerExecutablePath:${JSON.stringify(resolve('target/debug/ai-game-player.exe'))}},'memory');const requests=new ModelImportPreviewRequests(),wrap=fn=>async(_e,r)=>{try{return{ok:true,value:await fn(r)}}catch(error){return{ok:false,error:{code:error.code,message:error.message}}}};ipcMain.handle('controller-asset',wrap(r=>{calls.asset++;return owner.readAssetPreview(r)}));ipcMain.handle('controller-read',wrap(r=>{calls.read++;return owner.readText(r)}));ipcMain.handle('controller-animation',wrap(async r=>{calls.animation++;const v=await requests.animationResource(owner,r,()=>true);responses.push({requestId:r.requestId,controller:v.controller?.version,guards:v.guards});return v}));ipcMain.handle('controller-model',wrap(r=>{calls.model++;return requests.resource(owner,r,()=>true,()=>{})}));ipcMain.handle('controller-cancel',wrap(r=>{calls.cancel++;requests.cancel(owner,r)}));w=new BrowserWindow({show:false,width:1280,height:720,useContentSize:true,focusable:false,skipTaskbar:true,webPreferences:{preload:${JSON.stringify(preload)},contextIsolation:true,backgroundThrottling:false}});await w.loadFile(${JSON.stringify(html)});w.showInactive();const samples=[];for(let i=0;i<${snapshots.length};i++){const s=await w.webContents.executeJavaScript('window.draw('+i+')');samples.push(s);fs.writeFileSync(${JSON.stringify(out)}+'/studio-'+s.tick+'.png',(await w.webContents.capturePage()).toPNG());}const before={...calls},stable=await w.webContents.executeJavaScript('window.stable()'),after={...calls},release=await w.webContents.executeJavaScript('window.release()');fs.writeFileSync(${JSON.stringify(join(out,'studio.json'))},JSON.stringify({status:'PASS',samples,stable,release,before,after,responses}));owner.dispose();w.close();app.exit(0);}catch(error){fs.writeFileSync(${JSON.stringify(join(out,'studio-failure.json'))},JSON.stringify({status:'FAIL',error:String(error),stack:error.stack,calls,responses}));owner?.dispose();if(w)w.close();app.exit(1);}});`);
    files.push(join(out,'renderer.js'),join(out,'renderer.css'),join(out,'controller-preview/owner.mjs'),join(out,'import-preview-worker/worker.js'));
    const run=spawnSync(electron as unknown as string,[main],{encoding:'utf8',windowsHide:true,timeout:90000,maxBuffer:4*1024*1024});
    save('process.json',JSON.stringify({exit:run.status,error:run.error?.message,stdout:run.stdout,stderr:run.stderr}));
    assert.equal(run.status,0,run.stdout+run.stderr);assert(!run.error);
    const raw=join(out,'studio.json'),observed=JSON.parse(readFileSync(raw,'utf8'));files.push(raw);
    assert.equal(observed.samples.length,snapshots.length);assert(observed.samples.every((s:any)=>s.renderer==='webgl2-depth'&&s.work.residentDrawables===128));
    assert.equal(observed.stable.after.buffers,observed.stable.before.buffers);assert.equal(observed.stable.after.uploads,observed.stable.before.uploads);
    assert.equal(observed.after.asset,observed.before.asset);assert.equal(observed.after.read,observed.before.read);assert.equal(observed.after.animation,observed.before.animation);assert.equal(observed.after.model,observed.before.model);
    assert.equal(observed.release.owned,0);assert(observed.responses.every((r:any)=>r.controller==='native-controller-resource-preview/1'&&r.guards.length===9));
    const images=snapshots.map(s=>{const p=join(out,'studio-'+s.tick+'.png');files.push(p);return readRgbaCapture(p);});
    let changed=0;for(let i=0;i<images[0]!.pixels.length;i+=4)if(images[0]!.pixels[i]!==images.at(-1)!.pixels[i]||images[0]!.pixels[i+1]!==images.at(-1)!.pixels[i+1]||images[0]!.pixels[i+2]!==images.at(-1)!.pixels[i+2])changed++;
    assert(changed>100,'Actual full-controller viewport stayed visually static');
    return{raw,frames:snapshots.length,authoritativeTicks:600,actors:32,parts:128,changedPixels:changed,actualDefaultResourceWorkers:observed.responses.length,
      stableHotSourceReads:0,stableHotGeometryUploads:0,finalOwnedGpuObjects:0,performanceBudgets:'NOT_RUN',player:'NOT_INSTALLED',formalAcceptance:'NOT_RUN'};
  }}
],['scripts/engine/check-r15-controller-studio-viewport.ts','scripts/engine/controller-project-fixture.ts','scripts/engine/controller-project-resource-fixture.ts',
  ...Object.keys(deps.metafile!.inputs),...Object.keys(coldDeps.metafile!.inputs),runtime,'target/debug/ai-game-player.exe',
  'docs/design/R15-CONTROLLER-STUDIO-HOST-CONTRACT.json',...nativeRuntimeEvidenceSources()],()=>files);
