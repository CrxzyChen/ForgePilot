import assert from'node:assert/strict';import{mkdirSync,mkdtempSync,readFileSync,readdirSync}from'node:fs';import{join,resolve,dirname}from'node:path';import{pathToFileURL}from'node:url';import{build}from'esbuild';
import{RuntimePublicationEncoder,applyRuntimePublication,type RuntimePublication}from'../../studio/workspace/native-runtime-publication.ts';
import{isOwnedNativeControllerRender}from'../../studio/resource-validation/native-controller-render.ts';
import{NativeSessionHost}from'../../studio/workspace/session-host-service.ts';import{createControllerPerformanceProjectFixture}from'./controller-performance-project-fixture.ts';
import type{RuntimeSessionSummary}from'../../studio/workspace/workspace-types.ts';import{nativeRuntimeEvidenceSources}from'../r10/native-runtime-sources.ts';import{runEngineGate,hashFile}from'./evidence.ts';
const baselinePath='artifacts/engine-functional/R15/studio-immutable-transport-before/run-7hkz34/result.json',baseline=JSON.parse(readFileSync(baselinePath,'utf8')),original='studio/workspace/native-runtime-publication.ts',source=join(dirname(baselinePath),baseline.sourceSnapshots[original]);assert.equal(hashFile(source),baseline.hashes[original]);
mkdirSync('artifacts/engine-functional/r15-immutable-transport',{recursive:true});const out=mkdtempSync(resolve('artifacts/engine-functional/r15-immutable-transport/run-')),files:string[]=[],oracle=join(out,'original.mjs');
await build({stdin:{contents:readFileSync(source,'utf8'),resolveDir:resolve(dirname(original)),sourcefile:'native-runtime-publication.ts',loader:'ts'},bundle:true,platform:'node',format:'esm',packages:'external',outfile:oracle,logLevel:'silent'});files.push(oracle);const old=await import(pathToFileURL(oracle).href);
function deepFrozen(value:unknown){if(!value||typeof value!=='object')return;assert(Object.isFrozen(value));for(const child of Object.values(value))deepFrozen(child);}
let example:RuntimeSessionSummary;
await runEngineGate('R15','r15-render-animation/1','studio-immutable-transport','CONSTRUCTION',[
{id:'real96tick-main-worker-payload-exact-original-wire-and-material90-reset-reuse-refresh',async run(){
 const f=createControllerPerformanceProjectFixture(out),host=await NativeSessionHost.open(f.root,resolve('target/release/game-runtime.exe'),{render:true});const legacy=new old.RuntimePublicationEncoder(),mutable=new RuntimePublicationEncoder(),transport=new RuntimePublicationEncoder('immutable-transport');let sequence=0,generation=1,previous:RuntimeSessionSummary|undefined;let largeClones=0,sharedControllers=0;
 const clone=globalThis.structuredClone;
 const summary=():RuntimeSessionSummary=>({status:'running',sessionId:host.identity!.session as `session:${string}`,executionRevision:host.identity!.revision,tick:host.tick,generation,sequence,seed:1501,durationMs:null,stateHash:null,renderSnapshot:host.renderSnapshot(generation,sequence)});
 const compare=(runtime:RuntimeSessionSummary)=>{const original=legacy.encode(runtime),ordinary=mutable.encode(runtime);assert.deepEqual(ordinary,original);globalThis.structuredClone=((value:any,options:any)=>{if(value?.controller||value?.payload?.controller)largeClones++;return clone(value,options);})as typeof clone;
  let update:RuntimePublication;try{update=transport.encode(runtime);}finally{globalThis.structuredClone=clone;}
  assert.deepEqual(update!,original);deepFrozen(update!);const wire=clone(update!),decoded=applyRuntimePublication(previous,wire);assert.deepEqual(decoded,clone(runtime));previous=decoded;
  const controller=update!.render.kind==='delta'?update!.render.patch.controller:update!.render.kind==='replace'?update!.render.snapshot?.payload.controller:undefined;
  if(controller){assert.equal(controller,runtime.renderSnapshot!.payload.controller);assert(isOwnedNativeControllerRender(controller));sharedControllers++;assert.throws(()=>Object.assign(controller,{version:'bad'}),TypeError);}
  const oldController=ordinary.render.kind==='delta'?ordinary.render.patch.controller:ordinary.render.kind==='replace'?ordinary.render.snapshot?.payload.controller:undefined;
  if(oldController){assert.notEqual(oldController,controller);Object.assign(oldController,{version:'bad'});assert.equal(runtime.renderSnapshot!.payload.controller!.version,'native-controller-render/1');}
  return update!;
 };
 try{compare(summary());for(let tick=1;tick<=96;tick++){assert.equal((await host.advance([[]])).failure,null);sequence++;compare(summary());}
  example=summary();generation++;sequence++;assert.equal(compare(summary()).render.kind,'replace');sequence++;assert.equal(compare(summary()).render.kind,'reuse');
  const refreshed=new RuntimePublicationEncoder('immutable-transport').encode(summary()),originalRefresh=new old.RuntimePublicationEncoder().encode(summary());assert.equal(refreshed.render.kind,'replace');assert.deepEqual(refreshed,originalRefresh);deepFrozen(refreshed);
  sequence++;compare({status:'stopped',tick:0,seed:1501,durationMs:null,stateHash:null,renderSnapshot:undefined});assert.equal(largeClones,0);assert.equal(sharedControllers,98);
  files.push(...readdirSync(f.root,{recursive:true,withFileTypes:true}).filter(e=>e.isFile()).map(e=>join(e.parentPath,e.name)));
  return{ticks:96,materialChangeTick:90,actors:32,parts:128,sharedControllers,largeRenderClones:largeClones,originalWireExact:true,ordinaryCopiesMutable:true,resetReuseRefreshStop:true};
 }finally{globalThis.structuredClone=clone;await host.close();await NativeSessionHost.shutdownIdleWorkers();}
}},
{id:'mutable-and-shallow-frozen-input-detachment-and-no-stale-original-cache',run(){assert(example);let generations=0;
 for(const shallow of [false,true]){const runtime=structuredClone(example),snapshot=runtime.renderSnapshot!,payload=snapshot.payload,controller=payload.controller!,before=structuredClone(runtime);
  if(shallow){Object.freeze(controller);Object.freeze(payload);Object.freeze(snapshot);}
  const encoder=new RuntimePublicationEncoder('immutable-transport'),update=encoder.encode(runtime);assert.equal(update.render.kind,'replace');if(update.render.kind!=='replace')throw Error('replace missing');deepFrozen(update);
  assert.deepEqual(update,new old.RuntimePublicationEncoder().encode(before));assert.notEqual(update.render.snapshot!.payload.controller,controller);
  controller.observation.actors[31]!.socketWorld[12]=345;runtime.tick++;assert.deepEqual(update.render.snapshot,before.renderSnapshot);
  const fresh=encoder.encode({...runtime,generation:runtime.generation!+1});assert.equal(fresh.render.kind,'replace');if(fresh.render.kind!=='replace')throw Error('reset missing');assert.equal(fresh.render.snapshot!.payload.controller!.observation.actors[31]!.socketWorld[12],345);assert.equal(Object.isFrozen(controller.observation.actors[31]!.socketWorld),false);generations++;
 }
 assert.throws(()=>new RuntimePublicationEncoder('fake' as any));return{generations,shallowFrozenNeverTrusted:true,callerRemainsMutable:true,previousOutputStable:true};
}}],['scripts/engine/check-r15-studio-immutable-transport.ts',original,'studio/resource-validation/native-controller-render.ts','studio/presentation/native-render-bridge.ts','studio/workspace/studio-command-registry.ts','studio/electron/main.ts','scripts/fixtures/controller-live-viewport-capture.ts',baselinePath,source,'docs/design/R15-STUDIO-IMMUTABLE-TRANSPORT-CONTRACT.json',...nativeRuntimeEvidenceSources(),'target/release/game-runtime.exe'],()=>files);
