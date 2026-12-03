import assert from 'node:assert/strict';
import {mkdirSync,mkdtempSync,readFileSync,writeFileSync} from 'node:fs';
import {dirname,join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {build} from 'esbuild';
import {NativeProjectSession} from '../../studio/workspace/project-session-service.ts';
import {startAnimationResourcePreview} from '../../studio/model/model-import-preview-executor.ts';
import {hashFile,readJson,runEngineGate} from './evidence.ts';

const profilePath='docs/testing/R18-RESOURCE-WORKER-INTERRUPTION-v1.json',profile=readJson(profilePath);
assert.equal(hashFile(profile.sourceJourney.path),profile.sourceJourney.sha256);assert.equal(hashFile(profile.workerSource.path),profile.workerSource.sha256);
const seeds=readJson(profile.sourceJourney.path).filter(s=>profile.presets.includes(s.id));
const base=resolve('artifacts/engine-functional/r18-resource-worker-interruption');mkdirSync(base,{recursive:true});const out=mkdtempSync(join(base,'run-')),artifacts=[];
const inspector=resolve('target/debug/ai-game-player.exe'),font=resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf'),world=resolve('target/debug/game-runtime.exe');
const inputs=[process.argv[1],profilePath,profile.sourceJourney.path,profile.workerSource.path,inspector,font,world];
for(const seed of seeds)for(const[p,h]of Object.entries(seed.completedSource)){const path=join(seed.root,p);assert.equal(hashFile(path),h);inputs.push(path);}
const original=readFileSync(profile.workerSource.path,'utf8');
const relocated=original.replace(/(['"])(\.[^'"\n]+)\1/g,(_all,_quote,path)=>JSON.stringify(pathToFileURL(resolve(dirname(profile.workerSource.path),path)).href));
const needle='async (input:ImportWorkerInput) => {';assert.equal(relocated.split(needle).length,2);
const prefix=`import taskFs from 'node:fs';
import {resolve as taskResolve,sep as taskSep} from 'node:path';
import {syncBuiltinESMExports} from 'node:module';
import {createHash as taskHash} from 'node:crypto';
const actualRead=taskFs.readFileSync;
function armReadBoundary(input){
 let witnessed=false;const root=taskResolve(input.projectRoot);
 taskFs.readFileSync=function(...args){
  const value=actualRead.apply(this,args);
  if(!witnessed&&typeof args[0]==='string'&&taskResolve(args[0]).startsWith(root+taskSep)){
   witnessed=true;
   taskFs.writeFileSync(${JSON.stringify(out.replaceAll('\\','/'))}+'/'+input.requestId+'.json',JSON.stringify({requestId:input.requestId,pid:process.pid,path:taskResolve(args[0]),bytes:Buffer.byteLength(value),sha256:taskHash('sha256').update(value).digest('hex')}));
   process.send?.({type:'progress',phase:'reading'});
  }
  return value;
 };
 syncBuiltinESMExports();
}
`;
const worker=join(out,'observed-worker.ts');writeFileSync(worker,prefix+relocated.replace(needle,needle+'\n    armReadBoundary(input);'));inputs.push(worker);
const deps=await build({entryPoints:[process.argv[1],profile.workerSource.path],bundle:true,platform:'node',format:'esm',packages:'external',write:false,outdir:join(out,'unused'),metafile:true,logLevel:'silent'});
await runEngineGate('R18','r18-engine-qualification/1','resource-worker-interruption','ACTUAL_RESOURCE_READING_BOUNDARY_ABORT_AND_DEFAULT_WORKER_RECOVERY_NOT_QUALIFICATION',seeds.map(seed=>({id:seed.id,async run(){
 const backend={imageInspectorExecutable:inspector,uiFontPath:font};
 const host=await NativeProjectSession.open(seed.root,world,{render:true,compilerBackend:backend});let frame;
 try{frame=host.renderSnapshot(1,0);}finally{await host.close();}
 const part=frame.payload.controller.catalog.parts[0],binding=frame.payload.drawables.find(d=>d.asset?.id===part.resource).animation;
 const request={kind:'animation-resource-preview',projectRoot:seed.root,inspectorExecutable:inspector,uiFontPath:font,resourceId:part.resource,expectedArtifactHash:part.sourceHash,expectedSourceHash:part.animationHash,binding,controller:frame.payload.controller.catalog};
 const row={preset:seed.id,status:'FAIL',boundaryWitnesses:[],cancellations:[],recoveries:[]},tasks=[];
 try{
  for(let i=0;i<2;i++){
   const requestId=seed.id+'-reading-'+i,controller=new AbortController();
   const task=startAnimationResourcePreview({...request,requestId},{workerUrl:pathToFileURL(worker),signal:controller.signal,onProgress:phase=>{assert.equal(phase,'reading');const path=join(out,requestId+'.json'),witness=readJson(path);assert.equal(witness.requestId,requestId);assert(witness.bytes>0);assert.equal(hashFile(witness.path),witness.sha256);row.boundaryWitnesses.push(witness);artifacts.push(path);controller.abort();}});
   const result=task.result.then(value=>({status:'resolved',value}),error=>({status:'rejected',code:error.diagnostic?.code,message:error.message}));tasks.push({task,controller,result});
  }
  const busy=startAnimationResourcePreview({...request,requestId:seed.id+'-overflow'});
  await assert.rejects(busy.result,e=>e.diagnostic?.code==='MODEL_IMPORT_PREVIEW_BUSY');await busy.closed;row.busyRejected=true;
  for(const t of tasks){const result=await t.result;await t.task.closed;assert.equal(result.status,'rejected');assert.equal(result.code,'MODEL_IMPORT_PREVIEW_CANCELLED');row.cancellations.push({...result,closedConfirmed:true});}
  assert.equal(row.boundaryWitnesses.length,2);assert.equal(new Set(row.boundaryWitnesses.map(w=>w.pid)).size,2);
  const recovered=[0,1].map(i=>startAnimationResourcePreview({...request,requestId:seed.id+'-recovered-'+i}));
  const results=await Promise.all(recovered.map(t=>t.result));await Promise.all(recovered.map(t=>t.closed));
  for(const r of results){assert.equal(r.controller.actorIds.length,32);assert.equal(r.parts[0].vertexCount,384);assert.equal(r.resourceId,part.resource);assert.equal(r.artifactHash,part.sourceHash);assert.equal(r.sourceHash,part.animationHash);row.recoveries.push({requestId:r.requestId,resourceId:r.resourceId,actorCount:r.controller.actorIds.length,vertexCount:r.parts[0].vertexCount,defaultWorker:true,closedConfirmed:true});}
  for(const[p,h]of Object.entries(seed.completedSource))assert.equal(hashFile(join(seed.root,p)),h);row.sourcePreserved=true;row.status='PASS';
  return{realReadBoundaries:2,cancelledWorkersClosed:2,busyRejected:true,defaultWorkerRecoveries:2,sourcePreserved:true};
 }catch(error){row.error=String(error.stack??error);throw error;}
 finally{for(const t of tasks)t.controller.abort();await Promise.allSettled(tasks.map(t=>t.result));await Promise.allSettled(tasks.map(t=>t.task.closed));const path=join(out,seed.id+'-observations.json');writeFileSync(path,JSON.stringify(row,null,2)+'\n');artifacts.push(path);}
}})),[...inputs,...Object.keys(deps.metafile.inputs)],()=>artifacts);
