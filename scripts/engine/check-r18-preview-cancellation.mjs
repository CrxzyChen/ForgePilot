import assert from 'node:assert/strict';
import {mkdirSync,mkdtempSync,writeFileSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {build} from 'esbuild';
import {StudioCommandRegistry} from '../../studio/workspace/studio-command-registry.ts';
import {NativeProjectSession} from '../../studio/workspace/project-session-service.ts';
import {ModelImportPreviewRequests} from '../../studio/electron/model-import-preview-requests.ts';
import {hashFile,readJson,runEngineGate} from './evidence.ts';
const profilePath='docs/testing/R18-PREVIEW-CANCELLATION-BASELINE-v1.json',profile=readJson(profilePath);
const seeds=readJson(profile.source).filter(r=>profile.presets.includes(r.id));
const base=resolve('artifacts/engine-functional/r18-preview-cancellation');mkdirSync(base,{recursive:true});const out=mkdtempSync(join(base,'run-')),artifacts=[];
const backend={imageInspectorExecutable:resolve('target/debug/ai-game-player.exe'),uiFontPath:resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf')};
const inputs=seeds.flatMap(r=>Object.entries(r.completedSource).map(([p,h])=>{const file=join(r.root,p);assert.equal(hashFile(file),h);return file;}));
const deps=await build({entryPoints:[process.argv[1],'studio/model/model-import-preview-worker.ts'],bundle:true,platform:'node',format:'esm',packages:'external',write:false,outdir:join(out,'unused'),metafile:true,logLevel:'silent'});
const deferred=()=>{let release;const promise=new Promise(r=>{release=r;});return{promise,release};};
await runEngineGate('R18','r18-engine-qualification/1','preview-cancellation','ACTUAL_RESOURCE_WITH_CONTROLLED_DELIVERY_DELAY_NOT_WORKER_INTERRUPT_OR_FULL_CASE',seeds.map(seed=>({id:seed.id,async run(){
 const host=await NativeProjectSession.open(seed.root,resolve('target/debug/game-runtime.exe'),{render:true,compilerBackend:backend});let frame;
 try{frame=host.renderSnapshot(1,0);}finally{await host.close();}
 const part=frame.payload.controller.catalog.parts[0],binding=frame.payload.drawables.find(d=>d.asset?.id===part.resource).animation;
 const request={resourceId:part.resource,expectedArtifactHash:part.sourceHash,expectedSourceHash:part.animationHash,binding,controller:frame.payload.controller.catalog};
 const registry=new StudioCommandRegistry({projectRoot:seed.root,kernelCliPath:resolve('target/debug/kernelctl.exe'),playerExecutablePath:backend.imageInspectorExecutable,uiFontPath:backend.uiFontPath},'memory');
 const requests=new ModelImportPreviewRequests(),hold=deferred(),ready=deferred();let current=true,calls=0,completed=0,timer;
 const row={preset:seed.id,scope:profile.scope};const pending=[];
 const owner={async readAnimationResourcePreview(input,options){calls++;const result=await registry.readAnimationResourcePreview(input,options);completed++;if(completed===2)ready.release();await hold.promise;return result;}};
 const enqueue=id=>{const value=requests.animationResource(owner,{...request,requestId:id},()=>current).then(v=>({status:'resolved',value:v}),e=>({status:'rejected',code:e.diagnostic?.code,message:e.message}));pending.push(value);return value;};
 const rejected=async(p,message)=>{const r=await p;assert.equal(r.status,'rejected');assert.equal(r.code,'MODEL_IMPORT_PREVIEW_REQUEST');assert.match(r.message,message);return r;};
 try{
  for(let i=0;i<16;i++)void enqueue('queue-'+i);
  await Promise.race([ready.promise,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Actual resource preparation did not complete')),profile.limits.observerTimeoutMs);})]);clearTimeout(timer);
  assert.equal(calls,2);assert.equal(completed,2);
  row.overload=await rejected(enqueue('overflow'),/queue is full/u);row.duplicate=await rejected(enqueue('queue-0'),/already active/u);
  assert.equal(requests.cancel({},'queue-0'),false);assert.equal(requests.cancel(owner,'queue-2'),true);row.queuedCancel=await rejected(pending[2],/cancelled/u);assert.equal(calls,2);
  void enqueue('replacement');current=false;
  for(let i=0;i<16;i++)requests.cancel(owner,'queue-'+i);assert.equal(requests.cancel(owner,'replacement'),true);
  hold.release();const outcomes=await Promise.all(pending);assert(outcomes.every(r=>r.status==='rejected'));assert.equal(calls,2);row.rejected=outcomes.map(({status,code,message})=>({status,code,message}));
  current=true;const recovered=await Promise.all(['queue-0','queue-1'].map(id=>requests.animationResource(owner,{...request,requestId:id},()=>current)));
  assert.equal(calls,4);assert.equal(completed,4);for(const data of recovered){assert.equal(data.controller.actorIds.length,32);assert.equal(data.parts[0].vertexCount,384);assert.equal(data.resourceId,part.resource);}
  assert.equal(requests.cancel(owner,'queue-0'),false);assert.equal(requests.cancel(owner,'replacement'),false);
  for(const [p,h]of Object.entries(seed.completedSource))assert.equal(hashFile(join(seed.root,p)),h);
  row.status='PASS';row.calls=calls;row.completed=completed;row.sourcePreserved=true;row.recoveryResults=2;
  return{capacity:16,concurrency:2,queuedCancellation:true,retiredResultsRejected:true,foreignCancellationRejected:true,actualPreparations:4,recoveryResults:2,sourcePreserved:true};
 }catch(error){row.status='FAIL';row.error=String(error.stack??error);throw error;}
 finally{clearTimeout(timer);current=false;for(let i=0;i<16;i++)requests.cancel(owner,'queue-'+i);requests.cancel(owner,'replacement');hold.release();await Promise.allSettled(pending);registry.dispose();const path=join(out,seed.id+'.json');writeFileSync(path,JSON.stringify(row,null,2));artifacts.push(path);}
}})),[process.argv[1],profilePath,profile.source,...inputs,...Object.keys(deps.metafile.inputs),'target/debug/game-runtime.exe',backend.imageInspectorExecutable,backend.uiFontPath],()=>artifacts);
