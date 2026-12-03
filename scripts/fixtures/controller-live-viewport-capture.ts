import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {join,resolve} from 'node:path';
import {mkdirSync,writeFileSync,readFileSync,existsSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import electron from 'electron';
import{liveCostDiagnostic}from'./controller-live-cost-diagnostic.ts';

/** Fixture-owned live Studio. The production publication/control/resource paths
 * remain in charge; only observation and the test window are owned here. */
export async function captureLiveControllerViewport(output:string,rootPath:string,files:string[],inputAnchor?:readonly[number,number],diagnose=false){
 const save=(name:string,text:string)=>{const p=join(output,name);mkdirSync(join(p,'..'),{recursive:true});writeFileSync(p,text);files.push(p);return p;};
 const path=(p:string)=>JSON.stringify(resolve(p).replaceAll('\\','/'));
 save('package.json','{"type":"module"}');
 await build({entryPoints:['studio/model/model-import-preview-worker.ts'],bundle:true,platform:'node',format:'esm',packages:'external',outfile:join(output,'import-preview-worker/worker.js'),logLevel:'silent'});
 const diagnostic=diagnose?liveCostDiagnostic(output,files):undefined;
 await build({entryPoints:[diagnostic?.worker??'studio/workspace/runtime-session-worker.ts'],bundle:true,platform:'node',format:'esm',packages:'external',outfile:join(output,'native-session-worker/worker.js'),logLevel:'silent'});
 const preload=save('preload.cjs',`const{contextBridge,ipcRenderer}=require('electron');
contextBridge.exposeInMainWorld('liveFixture',{listen:f=>{const listener=(_e,u)=>f(u);ipcRenderer.on('runtime-publication',listener);return()=>ipcRenderer.removeListener('runtime-publication',listener)},refresh:()=>ipcRenderer.invoke('runtime-refresh')});
contextBridge.exposeInMainWorld('aiGameStudio',{workspace:{nativeImageResource:(p,h,r)=>ipcRenderer.invoke('image',[p,h,r]),assetPreview:p=>ipcRenderer.invoke('asset',p),readText:p=>ipcRenderer.invoke('read',p),animationResourcePreview:r=>ipcRenderer.invoke('animation',r),modelResourcePreview:r=>ipcRenderer.invoke('model',r),modelResourcePreviewCancel:r=>ipcRenderer.invoke('cancel',r),onExternalChange:()=>()=>{}}});`);
 const renderer=save('renderer.tsx',`import React,{useEffect,useState}from'react';import{createRoot}from'react-dom/client';
import{EngineViewport}from${path('studio/electron/renderer/EngineViewport.tsx')};
import{webGlSelectedAnimationWork}from${path('studio/electron/renderer/webgl3d-renderer.ts')};
import{subscribeRuntimePublications}from${path('studio/workspace/runtime-publication-subscription.ts')};
import${path('studio/electron/renderer/styles.css')};
const owned=new Set(),work={buffers:0,uploads:0,textures:0,textureUploads:0,queries:0};
for(const kind of['Buffer','Texture','Framebuffer','Renderbuffer','VertexArray','Program','Shader','TransformFeedback','Query']){const p=WebGL2RenderingContext.prototype,c=p['create'+kind],d=p['delete'+kind];p['create'+kind]=function(...args){const v=c.apply(this,args);if(v)owned.add(v);if(kind==='Buffer')work.buffers++;if(kind==='Texture')work.textures++;if(kind==='Query')work.queries++;return v};p['delete'+kind]=function(v){owned.delete(v);return d.call(this,v)}}
for(const[name,counter]of[['bufferData','uploads'],['texImage2D','textureUploads']]){const p=WebGL2RenderingContext.prototype,f=p[name];p[name]=function(...args){work[counter]++;return f.apply(this,args)}}
const root=createRoot(document.querySelector('#root')),nativeRaf=window.requestAnimationFrame.bind(window),next=()=>new Promise(nativeRaf),canvas=()=>document.querySelector('.engine-viewport-webgl');
let current,active=true,unsubscribe,ready=false,failure,frames=0,deferredMs=0,deferredCallbacks=0,observedCpuMs=0,observedCallbacks=0,truncated=false;
const rows=[],publications=[],interrupted=[];
const callbackKinds={raf:0,timer:0};const observeControllerCallback=(callback,at,kind)=>{const c=canvas();if(c)c.dataset.measureControllerCallbacks='true';const before=c?webGlSelectedAnimationWork(c)?.cadence.presentedFrames??0:0,serial=c?.dataset.controllerCallback,started=performance.now();try{callback(at)}finally{const end=performance.now(),v=canvas(),after=v?webGlSelectedAnimationWork(v)?.cadence.presentedFrames??0:0;
if(active&&serial!==v?.dataset.controllerCallback){callbackKinds[kind]++;observedCpuMs+=end-started;observedCallbacks++;if(after===before){deferredMs+=end-started;deferredCallbacks++;}else{if(after!==before+1)throw Error('LIVE_CONTROLLER_PRESENTATION_COUNT_CHANGED');frames++;if(rows.length>=4096)truncated=true;else rows.push({frame:frames,tick:Number(v.dataset.renderTick),at,handlerMs:end-started,processingMs:end-started+deferredMs,deferredCallbacks,sequence:current?.renderSnapshot?.sequence});deferredMs=0;deferredCallbacks=0;ready=true;}}}};
window.requestAnimationFrame=callback=>nativeRaf(at=>observeControllerCallback(callback,at,'raf'));
const observedTimeout=window.setTimeout.bind(window);window.setTimeout=(callback,delay,...args)=>observedTimeout(typeof callback==='function'?()=>observeControllerCallback(()=>callback(...args),performance.now(),'timer'):callback,delay);
function App(){const[runtime,setRuntime]=useState();useEffect(()=>{unsubscribe=subscribeRuntimePublications(window.liveFixture.listen,window.liveFixture.refresh,r=>{current=r;if(publications.length>=4096)truncated=true;else publications.push({session:r.sessionId,generation:r.generation,sequence:r.sequence,tick:r.tick,status:r.status,snapshotSequence:r.renderSnapshot?.sequence,snapshotTick:r.renderSnapshot?.tick,at:performance.now()});if(r.status==='failed')failure=r.failure;setRuntime(r)});return()=>unsubscribe?.()},[]);return runtime?.renderSnapshot?<EngineViewport snapshot={runtime.renderSnapshot}mode="game"showGrid={false}projectRoot=${JSON.stringify(rootPath)}/>:null}
root.render(<App/>);
window.liveProgress=()=>({subscribed:Boolean(unsubscribe),ready,frames,tick:current?.tick??0,presentedTick:Number(canvas()?.dataset.renderTick??0),status:current?.status,failure,viewportError:document.querySelector('.engine-render-status')?.textContent,resourcePending:document.querySelector('.engine-model-resource-status')?.textContent,truncated});
window.liveFinish=()=>{active=false;if(deferredCallbacks)interrupted.push({reason:'measurement-end',cpuMs:deferredMs,callbacks:deferredCallbacks,tick:current?.tick});deferredMs=0;deferredCallbacks=0;return{rows,publications,interrupted,observedCpuMs,observedCallbacks,callbackKinds:{...callbackKinds},work:{...work},owned:owned.size,finalSelected:canvas()?webGlSelectedAnimationWork(canvas()):undefined,progress:window.liveProgress(),gpu:'NOT_RUN_DEFAULT_CPU_MODE',scope:'Actual live ordinary EngineViewport redraw callback including every deferred callback; normal simultaneous Runtime and ordered production publication. Not browser compositor/scanout.'}};
window.liveRelease=async()=>{unsubscribe?.();root.unmount();for(let i=0;i<8;i++)await next();return{owned:owned.size,work:{...work}}};`);
 if(diagnostic){
  let body=readFileSync(renderer,'utf8');
  for(const[before,after]of[
   ['frame:frames,tick:Number(v.dataset.renderTick),at,','frame:frames,tick:Number(v.dataset.renderTick),at,completedEpochMs:performance.timeOrigin+end,'],
   ['snapshotTick:r.renderSnapshot?.tick,at:performance.now()','snapshotTick:r.renderSnapshot?.tick,arrivedEpochMs:performance.timeOrigin+performance.now(),at:performance.now()']
  ]){assert.equal(body.split(before).length,2,before);body=body.replace(before,after)}
  writeFileSync(renderer,body);
 }
 await build({entryPoints:[renderer],outfile:join(output,'renderer.js'),bundle:true,platform:'browser',format:'esm',jsx:'automatic',minify:true,define:{'process.env.NODE_ENV':'"production"'},logLevel:'error'});
 const html=save('index.html','<link rel="stylesheet"href="renderer.css"><style>html,body,#root{margin:0;width:1280px;height:720px;overflow:hidden}</style><div id="root"></div><script type="module"src="renderer.js"></script>');
 const main=save('main.ts',`import{app,BrowserWindow,ipcMain}from'electron';import{writeFileSync,appendFileSync}from'node:fs';import{resolve}from'node:path';
import{StudioCommandRegistry}from${path('studio/workspace/studio-command-registry.ts')};import{ModelImportPreviewRequests}from${path('studio/electron/model-import-preview-requests.ts')};import{readNativeImageResource}from${path('studio/electron/native-image-resource.ts')};import{packRuntimeControllerPublication}from${path('studio/workspace/native-runtime-controller-transport.ts')};
import{ownedProcessIdentity,observeWindowProcesses,summarizeWindowObservation}from${path('scripts/engine/window-process-observation.ts')};
app.setPath('userData',${JSON.stringify(join(output,'user-data'))});app.commandLine.appendSwitch('force-device-scale-factor','1');
const delay=ms=>new Promise(r=>setTimeout(r,ms)),save=(n,v)=>writeFileSync(${JSON.stringify(output)}+'/'+n+'.json',JSON.stringify(v));
app.whenReady().then(async()=>{let w,owner,off;const calls={asset:0,image:0,read:0,animation:0,model:0,cancel:0,publications:0,refresh:0},responses=[],consoleErrors=[],observations=[],sent=[];try{
owner=new StudioCommandRegistry({projectRoot:${JSON.stringify(rootPath)},kernelCliPath:${JSON.stringify(resolve('target/debug/kernelctl.exe'))},playerExecutablePath:${JSON.stringify(resolve('target/release/ai-game-player.exe'))},worldRuntimePath:${JSON.stringify(resolve('target/release/game-runtime.exe'))}},'memory');
const requests=new ModelImportPreviewRequests(),wrap=fn=>async(_e,r)=>{try{return{ok:true,value:await fn(r)}}catch(error){appendFileSync(${JSON.stringify(join(output,'port-errors.jsonl'))},JSON.stringify({request:r,code:error.code,message:error.message,stack:error.stack})+'\\n');return{ok:false,error:{code:error.code,message:error.message}}}};
ipcMain.handle('runtime-refresh',()=>{calls.refresh++;owner.refreshRuntimePublication()});
ipcMain.handle('image',wrap(([p,h,r])=>{calls.image++;if(resolve(r)!==resolve(${JSON.stringify(rootPath)}))throw Error('WORKSPACE_CHANGED');return readNativeImageResource(r,p,h,()=>Boolean(owner),${JSON.stringify(resolve('target/release/ai-game-player.exe'))})}));
ipcMain.handle('asset',wrap(r=>{calls.asset++;return owner.readAssetPreview(r)}));ipcMain.handle('read',wrap(r=>{calls.read++;return owner.readText(r)}));
ipcMain.handle('animation',wrap(async r=>{calls.animation++;const v=await requests.animationResource(owner,r,()=>true);responses.push({controller:v.controller?.version,guards:v.guards});return v}));
ipcMain.handle('model',wrap(r=>{calls.model++;return requests.resource(owner,r,()=>true,()=>{})}));ipcMain.handle('cancel',wrap(r=>{calls.cancel++;requests.cancel(owner,r)}));
w=new BrowserWindow({show:false,width:1280,height:720,useContentSize:true,focusable:false,skipTaskbar:true,webPreferences:{preload:${JSON.stringify(preload)},contextIsolation:true,backgroundThrottling:false}});
w.webContents.on('console-message',(_e,level,message)=>{if(level>=2)consoleErrors.push({level,message})});
await w.loadFile(${JSON.stringify(html)});w.showInactive();
off=owner.onRuntimePublication(update=>{calls.publications++;if(sent.length>=4096)throw Error('LIVE_PUBLICATION_OVERFLOW');sent.push({session:update.runtime.sessionId,generation:update.runtime.generation,sequence:update.runtime.sequence,tick:update.runtime.tick,renderKind:update.render.kind});w.webContents.send('runtime-publication',packRuntimeControllerPublication(update))},'immutable-transport');
const progress=()=>w.webContents.executeJavaScript('window.liveProgress()');let p;const deadline=Date.now()+240000;
while(!(p=await progress()).subscribed){if(Date.now()>deadline)throw Error('LIVE_SUBSCRIPTION_TIMEOUT');await delay(50)}
const started=performance.now();await owner.executeAsync('runtime.start',{ticks:1,seed:1501,continuous:true});
while(!(p=await progress()).ready){if(p.failure||Date.now()>deadline)throw Error('LIVE_FIRST_FRAME_FAILED '+JSON.stringify(p));await delay(50)}
writeFileSync(${JSON.stringify(join(output,'first.png'))},(await w.webContents.capturePage()).toPNG());const trace=await owner.executeNativeLive('runtime.read_trace',{components:[]});if(!trace.hostPid)throw Error('LIVE_RUNTIME_PID_MISSING');
const identities=[];for(const metric of app.getAppMetrics()){if(metric.pid)identities.push(await ownedProcessIdentity(metric.pid,'electron:'+metric.type.toLowerCase().replaceAll(' ','-')))}identities.push(await ownedProcessIdentity(trace.hostPid,'release:runtime'));save('identities',identities);
for(const milestone of[160,400,640,880,1200]){while((p=await progress()).frames<milestone||(milestone===1200&&p.tick<observations[0].completed.tick+640)){if(p.failure||p.truncated||Date.now()>deadline)throw Error('LIVE_PROGRESS_FAILED '+JSON.stringify(p));await delay(100)}const requested={...p,atMs:performance.now()-started};const os=await observeWindowProcesses(identities);const completed={...await progress(),atMs:performance.now()-started};observations.push({requested,completed,os,summary:summarizeWindowObservation(os)});save('observations',observations);}
while((p=await progress()).frames<1320||p.tick<720){if(p.failure||p.truncated||Date.now()>deadline)throw Error('LIVE_FINAL_PROGRESS_FAILED '+JSON.stringify(p));await delay(100)}
const profile=await w.webContents.executeJavaScript('window.liveFinish()');await owner.executeNativeLive('runtime.pause',{});const paused=await owner.executeNativeLive('runtime.read_trace',{components:[]});
writeFileSync(${JSON.stringify(join(output,'last.png'))},(await w.webContents.capturePage()).toPNG());const before={...calls},release=await w.webContents.executeJavaScript('window.liveRelease()');const closeStarted=performance.now();await owner.executeNativeLive('runtime.stop',{});const stopMs=performance.now()-closeStarted,afterRuntimeExit=await observeWindowProcesses([identities.at(-1)],false);
save('studio',{status:'PASS',profile,observations,identities,paused,sent,calls,before,release,responses,consoleErrors,stopMs,afterRuntimeExit,coldComposedReady:'NOT_RUN_PIXEL_ORACLE_REQUIRED',inputToPixel:'NOT_RUN',postCycleRssGrowth:'NOT_RUN'});off();owner.dispose();w.close();app.exit(0);
}catch(error){save('studio-failure',{status:'FAIL',error:String(error),stack:error.stack,calls,responses,consoleErrors,observations});off?.();try{await owner?.executeNativeLive('runtime.stop',{})}catch{}owner?.dispose();w?.close();app.exit(1)}});`);
 if(inputAnchor){
  const original=readFileSync(main,'utf8'),begin=original.indexOf('for(const milestone of[160'),end=original.indexOf('const profile=await w.webContents');assert(begin>=0&&end>begin);
  const probe=`const inputSamples=[],pixelCosts=[];const markerCapture=async()=>{const began=performance.now(),size=w.getContentBounds(),x=Math.round(${inputAnchor[0]}),y=Math.round(${inputAnchor[1]});if(size.width!==1280||size.height!==720||x<0||y<0||x>=size.width||y>=size.height)throw Error('INPUT_PIXEL_ANCHOR_INVALID');const image=await w.webContents.capturePage({x,y,width:1,height:1}),bitmap=image.toBitmap();if(image.getSize().width!==1||image.getSize().height!==1||bitmap.byteLength!==4)throw Error('INPUT_PIXEL_CAPTURE_SHAPE');const offset=0,b=bitmap[offset],g=bitmap[offset+1],r=bitmap[offset+2],maximum=Math.max(r,g,b),minimum=Math.min(r,g,b),chroma=maximum-minimum;let hue=0;if(chroma>0){if(maximum===r)hue=60*((g-b)/chroma);else if(maximum===g)hue=60*(2+(b-r)/chroma);else hue=60*(4+(r-g)/chroma);if(hue<0)hue+=360;}const sample={rgb:[r,g,b],hue,x,y,observerMs:performance.now()-began,visible:maximum>40&&chroma/maximum>.2};pixelCosts.push(sample.observerMs);return sample};
const pixelMatches=(sample,value)=>sample.visible&&(value?sample.hue>=180&&sample.hue<=240:sample.hue>=30&&sample.hue<=60);
const awaitPixel=async(value,timeout=2000)=>{const start=performance.now();let pixel;do{pixel=await markerCapture();if(pixelMatches(pixel,value))return pixel;if(performance.now()-start>timeout)throw Error('INPUT_COMPOSED_PIXEL_TIMEOUT '+JSON.stringify({value,pixel}));await delay(2)}while(true)};
const coldPixel=await awaitPixel(0,5000),launchUnix=Number(process.env.R15_FIXTURE_LAUNCH_UNIX_MS);if(!Number.isSafeInteger(launchUnix)||launchUnix<=0)throw Error('INPUT_LAUNCH_CLOCK_INVALID');const coldComposedReadyMs=Date.now()-launchUnix+1;
while((p=await progress()).tick<720){if(p.failure||p.truncated||Date.now()>deadline)throw Error('INPUT_WARM_PROGRESS_FAILED '+JSON.stringify(p));await delay(100)}
for(let index=0;index<120;index++){const value=index%2===0?1:0,began=performance.now(),ack=await owner.executeNativeLive('runtime.input',{action:'render:marker',value,source:'automation'}),ackMs=performance.now()-began,pixel=await awaitPixel(value),elapsedMs=performance.now()-began;inputSamples.push({index,value,ack,ackMs,pixel,elapsedMs});save('input-progress',{coldPixel,coldComposedReadyMs,inputSamples,pixelCosts});}
const inputPixel={scope:'Normal semantic automation command to verified capturePage composed marker hue; includes command/IPC/normal Tick/renderer/capture, not physical keyboard/DOM event/photon',coldPixel,coldComposedReadyMs,samples:inputSamples,pixelCosts};
`;
  const split=probe.indexOf('while((p=await progress()).tick<720)');assert(split>0);
  const first=`writeFileSync(${JSON.stringify(join(output,'first.png'))}`;
  const observed=original.slice(0,begin)+probe.slice(split)+original.slice(end);assert(observed.includes(first));
  writeFileSync(main,observed.replace(first,probe.slice(0,split)+first).replace("status:'PASS',profile,observations","status:'PASS',inputPixel,profile,observations"));
 }
 if(diagnostic){
  let body=readFileSync(main,'utf8');
  for(const[before,after]of[
   ["app.setPath('userData',",diagnostic.mainImport+"\napp.setPath('userData',"],
   ["owner=new StudioCommandRegistry",diagnostic.mainSetup+"\nconst epoch=()=>performance.timeOrigin+performance.now(),clockCalibration=[];\nowner=new StudioCommandRegistry"],
   ["const started=performance.now();await owner.executeAsync", "for(let i=0;i<3;i++){const before=epoch(),renderer=await w.webContents.executeJavaScript('performance.timeOrigin+performance.now()'),after=epoch();clockCalibration.push({before,renderer,after,uncertaintyMs:after-before});if(renderer<before-2||renderer>after+2)throw Error('INPUT_TIMELINE_CLOCK_BRACKET_INVALID');}\nconst started=performance.now();await owner.executeAsync"],
   ['renderKind:update.render.kind}', 'renderKind:update.render.kind,sentEpochMs:epoch()}'],
   ['began=performance.now(),ack=await owner.executeNativeLive', 'began=performance.now(),beganEpochMs=epoch(),ack=await owner.executeNativeLive'],
   ['ackMs=performance.now()-began,pixel=await awaitPixel', 'ackMs=performance.now()-began,ackEpochMs=epoch(),pixel=await awaitPixel'],
   ['inputSamples.push({index,value,ack,ackMs,pixel,elapsedMs})','inputSamples.push({index,value,ack,ackMs,pixel,elapsedMs,beganEpochMs,ackEpochMs,pixelEpochMs:epoch()})'],
   ["w.webContents.send('runtime-publication',packRuntimeControllerPublication(update))",diagnostic.sendBegin+"w.webContents.send('runtime-publication',packRuntimeControllerPublication(update));"+diagnostic.sendEnd],
   ["save('studio',{status:'PASS',",diagnostic.mainReport+"save('studio',{status:'PASS',clockCalibration,liveCostDiagnostic,"]
  ]){assert.equal(body.split(before).length,2,before);body=body.replace(before,after)}
  writeFileSync(main,body);
 }
 await build({entryPoints:[main],outfile:join(output,'main/main.mjs'),bundle:true,platform:'node',format:'esm',packages:'external',logLevel:'silent'});
 files.push(join(output,'renderer.js'),join(output,'renderer.css'),join(output,'main/main.mjs'),join(output,'import-preview-worker/worker.js'),join(output,'native-session-worker/worker.js'));
 const run=spawnSync(electron as unknown as string,[join(output,'main/main.mjs')],{encoding:'utf8',windowsHide:true,timeout:270000,maxBuffer:8*1024*1024,env:{...process.env,R15_FIXTURE_LAUNCH_UNIX_MS:String(Date.now())}});
 save('process.json',JSON.stringify({exit:run.status,error:run.error?.message,stdout:run.stdout,stderr:run.stderr}));
 for(const name of['studio.json','studio-failure.json','identities.json','observations.json','input-progress.json','main-cost.json','worker-cost.json','port-errors.jsonl','first.png','last.png']){const p=join(output,name);if(existsSync(p))files.push(p)}
 const failure=join(output,'studio-failure.json');assert(!existsSync(failure),existsSync(failure)?readFileSync(failure,'utf8'):'');assert.equal(run.status,0,run.stdout+run.stderr);assert(!run.error);
 return join(output,'studio.json');
}
