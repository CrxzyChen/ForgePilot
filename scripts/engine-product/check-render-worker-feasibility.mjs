import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync,readdirSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {build} from 'esbuild';
import {runEngineGate,hashFile} from '../engine/evidence.ts';
import {createControllerAttachmentProjectFixture} from '../engine/controller-attachment-project-fixture.ts';
import {NativeProjectSession} from '../../studio/workspace/project-session-service.ts';

const contract=resolve('docs/development/contracts/N08-RENDER-WORKER-FEASIBILITY.json');
const spec=JSON.parse(readFileSync(contract,'utf8'));
for(const row of spec.sources)assert.equal(hashFile(row.path),row.sha256);
const out=mkdtempSync(resolve('artifacts/engine-product/N08/render-worker-feasibility-'));
const source=resolve('scripts/fixtures/controller-viewport-capture.ts'),probe=resolve('scripts/engine-product/render-worker-probe.ts');
const worker=join(out,'worker.ts');
writeFileSync(worker,`import{createRenderWorkerProbe}from ${JSON.stringify(probe.replaceAll('\\','/'))};
let instance,detachedPixels=0;onmessage=async({data})=>{try{let result;
if(data.op==='draw'){if(!instance){const canvas=new OffscreenCanvas(1280,720);canvas.dataset={};instance=createRenderWorkerProbe(canvas);}result=await instance.draw(data.input);postMessage({id:data.id,result},[result.pixels]);if(result.pixels.byteLength!==0)throw Error('PROBE_OUTPUT_NOT_DETACHED');detachedPixels++;return;}
if(data.op==='close'){result={...instance.close(),detachedPixels};instance=undefined;postMessage({id:data.id,result});return;}throw Error('PROBE_COMMAND');
}catch(error){postMessage({id:data.id,error:String(error),stack:error.stack});}};`);
const workerBundle=join(out,'worker.js');
const workerBuild=await build({entryPoints:[worker],outfile:workerBundle,bundle:true,platform:'browser',metafile:true,logLevel:'silent'});
const append=`
import{createRenderWorkerProbe}from ${JSON.stringify(probe.replaceAll('\\','/'))};
const n08Rows=[],n08WorkerUrl=URL.createObjectURL(new Blob([${JSON.stringify(readFileSync(workerBundle,'utf8'))}],{type:'text/javascript'}));
const n08Worker=new Worker(n08WorkerUrl);URL.revokeObjectURL(n08WorkerUrl);
const n08Canvas=document.createElement('canvas'),n08Direct=createRenderWorkerProbe(n08Canvas);
let n08Pending,n08Sequence=0,n08Terminated=false;
const n08Send=(op,input)=>new Promise((resolve,reject)=>{if(n08Pending)throw Error('PROBE_REQUEST_BOUND');const id=++n08Sequence,timer=setTimeout(()=>{n08Pending=undefined;reject(Error('PROBE_WORKER_TIMEOUT'));},30000);n08Pending={id,timer,resolve,reject};n08Worker.postMessage({id,op,input});});
n08Worker.onmessage=({data})=>{const pending=n08Pending;if(!pending||pending.id!==data.id)throw Error('PROBE_REPLY_IDENTITY');n08Pending=undefined;clearTimeout(pending.timer);data.error?pending.reject(Error(data.error+' '+data.stack)):pending.resolve(data.result);};
n08Worker.onerror=event=>{if(n08Pending){const p=n08Pending;n08Pending=undefined;clearTimeout(p.timer);p.reject(Error(event.message));}};
const n08NormalDraw=window.drawNext;
window.drawNext=async()=>{const result=await n08NormalDraw(),input=globalThis.__n08Last3dInput;
if(!input||input.snapshot.tick!==result.tick)throw Error('PROBE_CURRENT_FRAME_IDENTITY');
if(input.images?.size)throw Error('PROBE_HTML_IMAGES_UNSUPPORTED');
const {canvas,presentationOwner,presentationEpoch,drawSelected2dOverlay,animationBatch,...rest}=input;
const data={...rest,animationBatch:animationBatch?{enabled:animationBatch.enabled}:undefined,
modelResources:input.modelResources?.map(r=>({key:r.key,status:r.status,resourceId:r.resourceId,expectedArtifactHash:r.expectedArtifactHash,message:r.message,data:r.data,textures:r.textures?{bindings:r.textures.bindings}:undefined})),
animationResources:input.animationResources?.map(r=>({key:r.key,status:r.status,resourceId:r.resourceId,expectedArtifactHash:r.expectedArtifactHash,message:r.message,data:r.data,controller:r.controller,binding:r.binding,constraints:r.constraints,morph:r.morph,animationLod:r.animationLod,boneLod:r.boneLod}))};
const directInput=structuredClone(data),sendStart=performance.now();
const remote=await n08Send('draw',data),workerRoundtripMs=performance.now()-sendStart,direct=await n08Direct.draw(directInput);
const a=new Uint8Array(direct.pixels),b=new Uint8Array(remote.pixels);if(a.length!==b.length)throw Error('PROBE_PIXEL_LENGTH');
for(let i=0;i<a.length;i++)if(a[i]!==b[i])throw Error('PROBE_PIXEL_MISMATCH:'+i+':'+a[i]+':'+b[i]);
const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',a))).map(v=>v.toString(16).padStart(2,'0')).join('');
delete direct.pixels;delete remote.pixels;
n08Rows.push({tick:input.snapshot.tick,drawables:input.snapshot.payload.drawables.length,actors:input.snapshot.payload.controller.observation.actors.length,
pixelBytes:a.length,pixelSha256:digest,allPixelsEqual:true,omitted2dOverlay:typeof drawSelected2dOverlay==='function',htmlImages:input.images?.size??0,
modelResources:data.modelResources.length,animationResources:data.animationResources.length,direct,remote,workerRoundtripMs});return result;};
const n08NormalRelease=window.release;
window.release=async()=>{try{const remote=await n08Send('close'),direct=n08Direct.close();
if(remote.owned||direct.owned||remote.detachedPixels!==3||n08Rows.length!==3)throw Error('PROBE_RETIREMENT');
window.__n08WorkerResult={rows:n08Rows,remote,direct,requests:n08Sequence,pending:0,terminated:true,scope:'3D-only actualrenderer Worker feasibility; no ordinary entry orinput timing qualification'};
}finally{n08Worker.terminate();n08Terminated=true;if(n08Pending){clearTimeout(n08Pending.timer);n08Pending=undefined;}}
if(!n08Terminated)throw Error('PROBE_TERMINATION');return n08NormalRelease();};
`;
let code=readFileSync(source,'utf8');const edits=[];
const replace=(before,after)=>{assert.equal(code.split(before).length,2,before);code=code.replace(before,after);edits.push({before,after});};
replace('  if(existingNonPreservedContext){',`  writeFileSync(renderer,readFileSync(renderer,'utf8')+${JSON.stringify(append)});
  if(existingNonPreservedContext){`);
const plugin="...(frozenRenderer?{plugins:[{name:'frozen-original-presentation-reference',setup(api){api.onResolve({filter:/webgl3d-renderer\\.ts$/},()=>({path:resolve(frozenRenderer)}))}}]}:{})";
replace(plugin,`plugins:[{name:'capture-current-3d-input',setup(api){api.onLoad({filter:/webgl3d-renderer\\.ts$/},args=>{let contents=readFileSync(args.path,'utf8');const before='  nextPresentations.delete(input.canvas);';assert.equal(contents.split(before).length,2);contents=contents.replace(before,'  (globalThis as any).__n08Last3dInput=input;'+before);return{contents,loader:'ts',resolveDir:resolve('studio/electron/renderer')};});}}]`);
replace("{status:'PASS',samples,stable,before,after,lifecycle,release,responses}","{status:'PASS',samples,stable,before,after,lifecycle,release,responses,workerProbe:await w.webContents.executeJavaScript('window.__n08WorkerResult')}");
replace("samples.push(await w.webContents.executeJavaScript('window.drawNext()'));", "{const sample=await w.webContents.executeJavaScript('window.drawNext().catch(e=>({probeError:{name:e.name,message:e.message,stack:e.stack,text:String(e)}}))');if(sample.probeError)throw Error(JSON.stringify(sample.probeError));samples.push(sample);}");
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,prefix,_q,p)=>prefix+JSON.stringify(pathToFileURL(resolve(dirname(source),p)).href));
const generated=join(out,'capture.ts');writeFileSync(generated,code);
writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sha256:hashFile(source),edits,generated,generatedSha256:hashFile(generated)},null,2));
const capture=(await import(pathToFileURL(generated).href)).captureControllerViewport;
const deps=await build({entryPoints:['studio/electron/renderer/EngineViewport.tsx','studio/workspace/studio-command-registry.ts','studio/model/model-import-preview-worker.ts'],bundle:true,platform:'node',format:'esm',packages:'external',write:false,outdir:'unused-render-worker-feasibility',metafile:true,logLevel:'silent'});
const files=[];
await runEngineGate('N08','engine-product-development/1','render-worker-feasibility','ACTUAL_FULL3D_WORKER_PIXELS_NOT_ORDINARY_INTEGRATION',[
 {id:'actual32actor128part-threeframes-complete3d-pixels-and-worker-gpu-retirement',async run(){
  const fixture=createControllerAttachmentProjectFixture(out),host=await NativeProjectSession.open(fixture.root,resolve('target/debug/game-runtime.exe'),{render:true}),snapshots=[];
  try{snapshots.push(host.renderSnapshot(1,0));for(let tick=1;tick<=135;tick++){assert.equal((await host.advance([[]])).failure,null);if(tick===121||tick===135)snapshots.push(host.renderSnapshot(1,tick));}}finally{await host.close();}
  const resultPath=await capture(join(out,'viewport'),fixture.root,snapshots,files);
  const result=JSON.parse(readFileSync(resultPath,'utf8'));assert.equal(result.status,'PASS');assert.equal(result.release.owned,0);
  const probe=result.workerProbe;assert.equal(probe.rows.length,3);assert.equal(probe.remote.owned,0);assert.equal(probe.direct.owned,0);assert.equal(probe.pending,0);assert(probe.terminated);
  for(const row of probe.rows){assert.equal(row.actors,32);assert.equal(row.pixelBytes,1280*720*4);assert(row.allPixelsEqual);assert.equal(row.remote.thread,'worker');assert.equal(row.direct.thread,'renderer');
   for(const value of [row.remote,row.direct]){assert.equal(value.work.gpu.residentDrawables,128);assert(value.work.gpu.certificateSubmissions>0);assert(value.work.gpu.certifiedOutputs>0);assert.equal(value.work.gpu.pendingOutputs,0);assert.equal(value.attributes.desynchronized,false);assert.equal(value.attributes.preserveDrawingBuffer,true);}}
  return probe;
 }}
],[import.meta.filename,source,probe,contract,...Object.keys(deps.metafile.inputs),...Object.keys(workerBuild.metafile.inputs),'target/debug/game-runtime.exe','target/debug/kernelctl.exe','target/debug/ai-game-player.exe'],()=>{
 for(const e of readdirSync(out,{recursive:true,withFileTypes:true}))if(e.isFile()&&!e.parentPath.includes('user-data'))files.push(join(e.parentPath,e.name));return [...new Set(files)];
});
