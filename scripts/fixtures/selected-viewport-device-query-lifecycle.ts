import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import electron from 'electron';
import { build } from 'esbuild';
import {boundedPreviewFixtureExport,boundedPreviewFixtureHost} from './bounded-preview-fixture-ports.ts';
import type { RuntimeRenderSnapshot } from '../../studio/contracts/runtime-session-protocol.ts';
/** Isolated ordinary EngineViewport with real native image/model worker ports. */
export async function captureSelectedViewportDeviceQueryLifecycle(
  output: string,
  fixture: { root: string },
  snapshotFiles: string[],
  files: string[],
  raw: (name: string, value: unknown) => string,
  mode: 'scene' | 'game' = 'scene',
  lifecycle = false,
  fullResources = false,
) {
  // Keep one current DTO in each host; never embed720 full worlds in a bundle.
  const snapshots = [JSON.parse(readFileSync(snapshotFiles[0]!, 'utf8')) as RuntimeRenderSnapshot];
  const extraPorts = fullResources
    ? 'readText:path=>window.imageBridge.text(path),assetPreview:(path,root)=>window.imageBridge.asset(path,root),animationResourcePreview:input=>window.imageBridge.animation(input),'
    : '';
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
    `import{observeWebGlGpuPass,webGlGpuPassTimes,projectBounds,observeWebGlCpuPhases,webGlCpuPhases,webGlPrimitiveInstanceWork,webGlVisibilityWork,webGlVisibilityLastFrameWork,webGlSelectedAnimationWork}from${JSON.stringify(resolve('studio/electron/renderer/webgl3d-renderer.ts').replaceAll('\\', '/'))};import React from 'react';import{createRoot}from'react-dom/client';import{EngineViewport}from${JSON.stringify(viewport)};import${JSON.stringify(styles)};
const frameRows=[],nativeRaf=window.requestAnimationFrame.bind(window);window.requestAnimationFrame=callback=>nativeRaf(time=>{const observed=performance.now(),canvas=document.querySelector('.engine-viewport-webgl'),before=webGlSelectedAnimationWork(canvas)?.cadence.presentedFrames??0,started=performance.now();try{callback(time);}finally{const ended=performance.now(),current=document.querySelector('.engine-viewport-webgl'),after=webGlSelectedAnimationWork(current)?.cadence.presentedFrames??0;if(after>before)frameRows.push({frame:after,tick:Number(current.dataset.renderTick),at:time,handlerMs:ended-started,observerMs:started-observed+performance.now()-ended});}});
const root=createRoot(document.querySelector('#root')),snapshots=${JSON.stringify(snapshots)},next=()=>new Promise(requestAnimationFrame);let current=0,currentMode=${JSON.stringify(mode)},picks=[],inputs=[];
let firstContext;const observeContext=canvas=>{const gl=canvas.getContext('webgl2');firstContext??=gl;if(gl!==firstContext)throw Error('viewport replaced owned context');};
const queryOwned=new Set(),owned=new Set(),work={buffers:0,uploads:0,textures:0,textureUploads:0};for(const kind of ['Buffer','Texture','Framebuffer','Renderbuffer','VertexArray','Program','Shader','TransformFeedback','Query']){const p=WebGL2RenderingContext.prototype,c=p['create'+kind],d=p['delete'+kind];p['create'+kind]=function(...args){const v=c.apply(this,args);if(v){owned.add(v);if(kind==='Query')queryOwned.add(v);}if(kind==='Buffer')work.buffers++;if(kind==='Texture')work.textures++;return v;};p['delete'+kind]=function(v){owned.delete(v);if(kind==='Query')queryOwned.delete(v);return d.call(this,v);};}for(const[method,counter]of[['bufferData','uploads'],['texImage2D','textureUploads']]){const p=WebGL2RenderingContext.prototype,f=p[method];p[method]=function(...args){work[counter]++;return f.apply(this,args);};}
let projectionProgram;
{const p=WebGL2RenderingContext.prototype,f=p.getUniformLocation;p.getUniformLocation=function(program,name){const location=f.call(this,program,name);if(name==='uViewProjection'&&location)projectionProgram=program;return location}}
window.exerciseProjection=async()=>{
 const stages=[],canvas=()=>document.querySelector('.engine-viewport-webgl'),container=()=>document.querySelector('.engine-viewport-overlay');
 const waitReady=async(w,h,oldBuffers)=>{for(let i=0;i<300;i++){await next();const c=canvas(),gl=c.getContext('webgl2');if(!gl.isContextLost()&&c.width===w&&c.height===h&&gl.isProgram(projectionProgram)&&(!oldBuffers||work.buffers>oldBuffers)&&!document.querySelector('.engine-model-resource-status')){for(let j=0;j<5;j++)await next();observeWebGlCpuPhases(c);return}}throw Error('Projection lifecycle window not ready')};
 const pick=()=>{const c=canvas(),gl=c.getContext('webgl2'),projection=gl.getUniform(projectionProgram,gl.getUniformLocation(projectionProgram,'uViewProjection'));if(!projection||projection.length!==16)throw Error('Actual main camera uniform missing');const originalProjection=projection.slice();for(const i of[1,5,9,13])originalProjection[i]*=-1;
  const regions=snapshots[0].payload.drawables.filter(d=>!d.animation&&d.visible&&d.space==='3d').map(d=>({drawable:d,region:projectBounds(d,originalProjection,c.width,c.height)})).filter(x=>x.region);
  const candidate=regions.find(x=>Math.abs(x.drawable.worldMatrix[12])>24&&x.region.right-x.region.left>3&&x.region.bottom-x.region.top>3);if(!candidate)throw Error('No isolated actual cube pick');const x=(candidate.region.left+candidate.region.right)/2,y=(candidate.region.top+candidate.region.bottom)/2;
  const expected=[...regions].reverse().find(r=>x>=r.region.left&&x<=r.region.right&&y>=r.region.top&&y<=r.region.bottom).region.objectId;
  const r=container().getBoundingClientRect(),before=picks.length,inputBefore=inputs.length;container().dispatchEvent(new MouseEvent('click',{bubbles:true,clientX:r.left+x,clientY:r.top+y}));
  if(currentMode==='scene'){if(picks.length!==before+1||picks.at(-1)!==expected)throw Error('Actual Scene pick mismatch '+JSON.stringify({expected,actual:picks.at(-1),x,y}));}
  else if(inputs.length!==inputBefore+1||inputs.at(-1).action!=='pointer:Mouse0'||inputs.at(-1).value!==1||inputs.at(-1).source!=='pointer')throw Error('Game fallback pointer changed');
  return{mode:currentMode,expected,actual:currentMode==='scene'?picks.at(-1):inputs.at(-1),x,y,width:c.width,height:c.height};};
 await waitReady(1280,720);stages.push({name:'scene-initial',pick:pick(),work:{...work}});
 for(let i=0;i<6;i++){render({...snapshots[0],sequence:3000+i});await next();await next()}stages.push({name:'scene-warm',pick:pick(),work:{...work}});
 document.querySelector('#root').style.width='640px';document.querySelector('#root').style.height='360px';await waitReady(640,360);stages.push({name:'scene-resize',pick:pick(),work:{...work}});
 document.querySelector('#root').style.width='1280px';document.querySelector('#root').style.height='720px';await waitReady(1280,720);stages.push({name:'scene-resize-return',pick:pick(),work:{...work}});
 currentMode='game';render({...snapshots[0],sequence:4000});await next();await next();await waitReady(1280,720);stages.push({name:'game-pointer',pick:pick(),work:{...work}});
 currentMode='scene';render({...snapshots[0],sequence:4001});await next();await next();await waitReady(1280,720);stages.push({name:'scene-return',pick:pick(),work:{...work}});
 const gl=canvas().getContext('webgl2'),extension=gl.getExtension('WEBGL_lose_context');if(!extension)throw Error('Actual context loss extension unavailable');
 const queryParameter=gl.getQueryParameter.bind(gl);
 gl.getQueryParameter=(query,name)=>name===gl.QUERY_RESULT_AVAILABLE?false:queryParameter(query,name);
 observeWebGlGpuPass(canvas());render({...snapshots[0],sequence:5000,payload:structuredClone(snapshots[0].payload)});
 for(let i=0;i<8;i++)await next();const gpuBefore=webGlGpuPassTimes(canvas());
 if(!gpuBefore||gpuBefore.pending<1||queryOwned.size<1)throw Error('Actual pending device queries were not allocated');
 const beforeBuffers=work.buffers;extension.loseContext();for(let i=0;i<300&&!gl.isContextLost();i++)await next();if(!gl.isContextLost())throw Error('Device did not actually lose context');await next();await next();if(queryOwned.size!==0)throw Error('Lost-context handler retained query leases');gl.getQueryParameter=queryParameter;extension.restoreContext();
 await waitReady(1280,720,beforeBuffers);stages.push({name:'scene-device-restored',pick:pick(),work:{...work},cpuPhases:webGlCpuPhases(canvas()),selectedAnimation:webGlSelectedAnimationWork(canvas())});
 if(queryOwned.size!==0||webGlGpuPassTimes(canvas())!==undefined)throw Error('Device restored with stale observer/query leases');return{queryDevice:{before:{pending:gpuBefore.pending,created:gpuBefore.created,deleted:gpuBefore.deleted},afterRestoreOwnedQueries:queryOwned.size,availability:'CONTROLLED_FALSE_TO_HOLD_ACTUAL_QUERY_OBJECTS_NOT_GPU_LATE_QUALIFICATION'},stages,picks:[...picks],inputs:[...inputs],scope:'Actual ordinary Scene DOM click, Game fallback, resize and real WEBGL_lose_context restoration. No world/solver/controller restore or physical input latency qualification'};
};
window.aiGameStudio={workspace:{${extraPorts}onExternalChange:()=>()=>{},nativeImageResource:(path,hash,root)=>window.imageBridge.read(path,hash,root),modelResourcePreview:input=>window.imageBridge.model(input),modelResourcePreviewCancel:id=>window.imageBridge.cancel(id)}};
function render(snapshot){root.render(<EngineViewport snapshot={snapshot}mode={currentMode}onPick={id=>picks.push(id)}onInput={input=>inputs.push(input)}showGrid={false}projectRoot={${JSON.stringify(fixture.root)}}/>);}
window.draw=async snapshot=>{const i=0;current=0;snapshots[0]=snapshot;render(snapshot);for(let attempt=0;attempt<300;attempt++){await next();const canvas=document.querySelector('.engine-viewport-webgl');if(canvas?.dataset.renderTick===String(snapshots[i].tick)&&!document.querySelector('.engine-model-resource-status')){if(canvas.dataset.renderTick!==String(snapshots[i].tick)||document.querySelector('.engine-model-resource-status'))continue;observeContext(canvas);observeWebGlCpuPhases(canvas);return{tick:snapshots[i].tick,frameRows:[...frameRows],work:{...work},owned:owned.size,visibility:webGlVisibilityWork(canvas),visibilityLastFrame:webGlVisibilityLastFrameWork(canvas),selectedAnimation:webGlSelectedAnimationWork(canvas),primitiveInstances:webGlPrimitiveInstanceWork(canvas),heap:performance.memory?{used:performance.memory.usedJSHeapSize,total:performance.memory.totalJSHeapSize}:null};}}throw Error(document.querySelector('.engine-model-resource-status')?.textContent??'viewport not ready');};
window.variant=async(kind,w,h)=>{current=0;const original=snapshots[0],snapshot={...original,sequence:2000,payload:{...original.payload,drawables:original.payload.drawables.filter(d=>kind==='mixed'||d.space===kind),cameras:original.payload.cameras.filter(c=>kind==='mixed'||c.space===kind),lights:kind==='2d'?[]:original.payload.lights}};document.querySelector('#root').style.width=w+'px';document.querySelector('#root').style.height=h+'px';render(snapshot);for(let attempt=0;attempt<300;attempt++){await next();const canvas=document.querySelector('.engine-viewport-webgl');if(canvas?.dataset.renderTick===String(snapshot.tick)&&canvas.width===w&&canvas.height===h&&!document.querySelector('.engine-model-resource-status')){for(let j=0;j<5;j++)await next();if(canvas.width!==w||canvas.height!==h||document.querySelector('.engine-model-resource-status'))continue;observeContext(canvas);return{kind,width:canvas.width,height:canvas.height,work:{...work},owned:owned.size};}}throw Error(document.querySelector('.engine-model-resource-status')?.textContent??'variant not ready');};
window.drawNext=async()=>window.draw(JSON.parse(await window.imageBridge.frame()));window.settle=async()=>{for(let i=0;i<8;i++)await next();return{frameRows:[...frameRows],cpuPhases:webGlCpuPhases(document.querySelector('.engine-viewport-webgl'))};};window.stable=async()=>{const before={...work},animationBefore=webGlSelectedAnimationWork(document.querySelector('.engine-viewport-webgl')),instanceBefore=webGlPrimitiveInstanceWork(document.querySelector('.engine-viewport-webgl'));for(let i=0;i<10;i++){render({...snapshots[current],sequence:1000+i});await next();await next();}return{before,after:{...work},animationBefore,animationAfter:webGlSelectedAnimationWork(document.querySelector('.engine-viewport-webgl')),instanceBefore,instanceAfter:webGlPrimitiveInstanceWork(document.querySelector('.engine-viewport-webgl'))};};window.release=async()=>{root.unmount();for(let i=0;i<5;i++)await next();return{owned:owned.size};};`,
  );
  await build({
    entryPoints: [renderer],
    outfile: join(output, 'renderer.js'),
    bundle: true,
    platform: 'browser',
    format: 'esm',
    jsx: 'automatic',
    minify: true,
    define: {'process.env.NODE_ENV': JSON.stringify('production')},
    logLevel: 'error',
  });
  const reader = join(output, 'reader.ts');
  const extraReaders = fullResources
    ? `export{startAnimationResourcePreview}from${JSON.stringify(resolve('studio/model/model-import-preview-executor.ts').replaceAll('\\', '/'))};export{StudioCommandRegistry}from${JSON.stringify(resolve('studio/workspace/studio-command-registry.ts').replaceAll('\\', '/'))};`
    : '';
  writeFileSync(
    reader,
    `${boundedPreviewFixtureExport()}${extraReaders}export{readNativeImageResource}from${JSON.stringify(resolve('studio/electron/native-image-resource.ts').replaceAll('\\', '/'))};export{startModelResourcePreview}from${JSON.stringify(resolve('studio/model/model-import-preview-executor.ts').replaceAll('\\', '/'))};`,
  );
  await build({
    entryPoints: [reader],
    outfile: join(output, 'reader.cjs'),
    bundle: true,
    platform: 'node',
    format: 'cjs',
    packages: fullResources ? 'external' : undefined,
    define: fullResources
      ? {
          'import.meta.url': JSON.stringify(
            pathToFileURL(join(output, 'reader.cjs')).href,
          ),
        }
      : undefined,
    logLevel: 'error',
  });
  await build({
    entryPoints: ['studio/model/model-import-preview-worker.ts'],
    outfile: join(output, 'model-worker.mjs'),
    bundle: true,
    platform: 'node',
    format: 'esm',
    packages: 'external',
    logLevel: 'error',
  });
  const preload = join(output, 'preload.cjs');
  writeFileSync(
    preload,
    "const{contextBridge,ipcRenderer}=require('electron');contextBridge.exposeInMainWorld('imageBridge',{frame:()=>ipcRenderer.invoke('frame-profile-next'),read:(p,h,r)=>ipcRenderer.invoke('image',p,h,r),model:i=>ipcRenderer.invoke('model',i),cancel:i=>ipcRenderer.invoke('cancel',i),text:p=>ipcRenderer.invoke('text',p),asset:(p,r)=>ipcRenderer.invoke('asset',p,r),animation:i=>ipcRenderer.invoke('animation',i)});",
  );
  const html = join(output, 'index.html');
  writeFileSync(
    html,
    '<link rel="stylesheet"href="renderer.css"><style>html,body,#root{margin:0;width:1280px;height:720px;overflow:hidden}</style><div id="root"></div><script type="module"src="renderer.js"></script>',
  );
  const main = join(output, 'main.cjs'),
    resources = JSON.parse(
      readFileSync(join(fixture.root, 'assets/resources.json'), 'utf8'),
    ).resources;
  const sourcePaths = [
    ...new Set(
      snapshots.flatMap((snapshot) =>
        snapshot.payload.drawables.flatMap((drawable) =>
          drawable.animation ? [drawable.animation.sourcePath] : [],
        ),
      ),
    ),
  ];
  const extraMain = fullResources
    ? `
let owner;const workspace=()=>owner??=new reader.StudioCommandRegistry({projectRoot:root,kernelCliPath:${JSON.stringify(resolve('target/debug/kernelctl.exe'))},worldRuntimePath:${JSON.stringify(resolve('target/debug/game-runtime.exe'))},playerExecutablePath:${JSON.stringify(resolve('target/debug/ai-game-player.exe'))}},'memory');const sourcePaths=${JSON.stringify(sourcePaths)};
ipcMain.handle('text',(_,path)=>{if(!sourcePaths.includes(path))return{ok:false,error:{message:'animation text authority'}};textReads++;try{return{ok:true,value:workspace().readText(path)}}catch(e){return{ok:false,error:{message:String(e)}}}});
ipcMain.handle('asset',(_,path,projectRoot)=>{if(projectRoot!==root||!resources.some(r=>r.kind==='mesh'&&r.projectPath===path&&path.endsWith('.obj')))return{ok:false,error:{message:'OBJ authority'}};assetReads++;try{return{ok:true,value:workspace().readAssetPreview(path)}}catch(e){return{ok:false,error:{message:String(e)}}}});
ipcMain.handle('animation',async(_,input)=>{if(!resources.some(r=>r.kind==='mesh'&&r.id===input.resourceId&&(r.derivedHash??r.sourceHash)===input.expectedArtifactHash)||!sourcePaths.includes(input.binding?.sourcePath))return{ok:false,error:{message:'animation authority'}};animationReads++;const task={result:previewRequests.animationResource(resourceOwner,input,()=>true),cancel:()=>previewRequests.cancel(resourceOwner,input.requestId)};tasks.set(input.requestId,task);try{return{ok:true,value:await task.result}}catch(e){return{ok:false,error:{message:String(e)}}}finally{tasks.delete(input.requestId);}});
app.on('before-quit',()=>owner?.dispose());`
    : '';
  writeFileSync(
    main,
    `const{app,BrowserWindow,ipcMain}=require('electron');process.on('uncaughtException',error=>{require('node:fs').writeFileSync(${JSON.stringify(join(output, 'studio-bootstrap-failure.json'))},JSON.stringify({status:'FAIL',error:String(error),stack:error.stack}));process.stderr.write(String(error.stack)+'\\n');app.exit(1)});const fs=require('node:fs'),{pathToFileURL}=require('node:url'),reader=require(${JSON.stringify(join(output, 'reader.cjs'))});const root=${JSON.stringify(fixture.root)},resources=${JSON.stringify(resources)},tasks=new Map();let reads=0,modelReads=0,active=0,maximum=0,textReads=0,assetReads=0,animationReads=0,animationActive=0,animationMaximum=0;
ipcMain.handle('image',async(_,path,hash,projectRoot)=>{if(projectRoot!==root||!resources.some(r=>r.kind==='image'&&r.projectPath===path&&r.sourceHash===hash))return{ok:false,error:{message:'image authority'}};reads++;active++;maximum=Math.max(maximum,active);try{return{ok:true,value:await reader.readNativeImageResource(root,path,hash,()=>true,${JSON.stringify(resolve('target/debug/ai-game-player.exe'))})};}catch(e){return{ok:false,error:{message:String(e)}};}finally{active--;}});
  const frameFiles=${JSON.stringify(snapshotFiles)};let frameIndex=0;ipcMain.handle('frame-profile-next',()=>{if(frameIndex>=frameFiles.length)throw Error('Frame stream exhausted');return fs.readFileSync(frameFiles[frameIndex++],'utf8');});
  ipcMain.handle('model',async(_,input)=>{if(!resources.some(r=>r.kind==='mesh'&&r.id===input.resourceId&&r.sourceHash===input.expectedArtifactHash))return{ok:false,error:{message:'model authority'}};modelReads++;const task={result:previewRequests.resource(resourceOwner,input,()=>true,()=>{}),cancel:()=>previewRequests.cancel(resourceOwner,input.requestId)};tasks.set(input.requestId,task);try{return{ok:true,value:await task.result};}catch(e){return{ok:false,error:{message:String(e)}};}finally{tasks.delete(input.requestId);}});ipcMain.handle('cancel',(_,id)=>{tasks.get(id)?.cancel();return{ok:true,value:null};});
${boundedPreviewFixtureHost(join(output, 'model-worker.mjs'))}
${extraMain}
app.setPath('userData',${JSON.stringify(join(output, 'user-data'))});app.commandLine.appendSwitch('force-device-scale-factor','1');app.whenReady().then(async()=>{let w;try{w=new BrowserWindow({show:false,width:1280,height:720,useContentSize:true,focusable:false,skipTaskbar:true,webPreferences:{preload:${JSON.stringify(preload)},backgroundThrottling:false}});w.webContents.on('console-message',(_,level,message)=>fs.appendFileSync(${JSON.stringify(join(output, 'console.log'))},level+' '+message+'\\n'));await w.loadFile(${JSON.stringify(html)});w.showInactive();const samples=[];let frameRows=[];for(const file of ${JSON.stringify(snapshotFiles)}){const s=await w.webContents.executeJavaScript('window.drawNext()');frameRows=s.frameRows;delete s.frameRows;delete s.vaoDiagnostics;delete s.vaoLog;samples.push({...s,reads,modelReads,textReads,assetReads,animationReads});fs.appendFileSync(${JSON.stringify(join(output,'frame-progress.ndjson'))},JSON.stringify({tick:s.tick,frames:frameRows.length,last:frameRows.at(-1),gpu:s.selectedAnimation?.gpu,heap:s.heap})+'\\n');}const settled=await w.webContents.executeJavaScript('window.settle()');frameRows=settled.frameRows;fs.writeFileSync(${JSON.stringify(output)}+'/studio-final.png',(await w.webContents.capturePage()).toPNG());const lifecycle=[];if(${lifecycle})for(const[kind,width,height,name]of[['3d',1280,720,'pure3d'],['mixed',1280,720,'mixed-return1'],['2d',1280,720,'pure2d'],['mixed',1280,720,'mixed-return2'],['mixed',640,360,'resize'],['mixed',1280,720,'mixed-return3']]){const s=await w.webContents.executeJavaScript('window.variant('+JSON.stringify(kind)+','+width+','+height+')');lifecycle.push({...s,name,reads,modelReads});fs.writeFileSync(${JSON.stringify(output)}+'/studio-'+name+'.png',(await w.webContents.capturePage({x:0,y:0,width,height})).toPNG());}const stable=await w.webContents.executeJavaScript('window.stable()'),projectionLifecycle=await w.webContents.executeJavaScript('window.exerciseProjection()');fs.writeFileSync(${JSON.stringify(output)}+'/studio-device-restored.png',(await w.webContents.capturePage()).toPNG());const release=await w.webContents.executeJavaScript('window.release()');fs.writeFileSync(${JSON.stringify(join(output, 'studio.json'))},JSON.stringify({status:'PASS',projectionLifecycle,frameRows,cpuPhases:settled.cpuPhases,samples,lifecycle,reads,modelReads,maximum,textReads,assetReads,animationReads,animationActive,animationMaximum,activeTasks:tasks.size,stable,release,externalWatcher:'READ_ONLY_TEST_SUBSCRIPTION_NOT_HOST_LIFECYCLE_ACCEPTANCE'}));w.close();app.exit(0);}catch(e){fs.writeFileSync(${JSON.stringify(join(output, 'studio-failure.json'))},JSON.stringify({status:'FAIL',error:String(e),reads,modelReads,textReads,assetReads,animationReads,tasks:tasks.size}));if(w)w.close();app.exit(1);}});`,
  );
  files.push(
    renderer,
    reader,
    main,
    preload,
    html,
    ...['renderer.js', 'renderer.css', 'reader.cjs', 'model-worker.mjs'].map(
      (p) => join(output, p),
    ),
  );
  const run = spawnSync(electron as unknown as string, [main], {
    windowsHide: true,
    encoding: 'utf8',
      // Allow the unchanged 720-tick baseline to finish on the measured slow path.
      // This process deadline is not a frame budget or an acceptance threshold.
      timeout: 600000,
    maxBuffer: 8 * 1024 * 1024,
  });
  raw('studio-process', {
    exit: run.status,
    error: run.error?.message,
    stdout: run.stdout,
    stderr: run.stderr,
  });
  assert(!run.error);
  assert.equal(run.status, 0, run.stdout + run.stderr);
  const studio = JSON.parse(readFileSync(join(output, 'studio.json'), 'utf8'));
  files.push(join(output, 'studio.json'));

  return studio;
}
