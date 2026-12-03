import assert from 'node:assert/strict';
import {mkdirSync,mkdtempSync,readdirSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {build} from 'esbuild';
import {NativeSessionHost} from '../../studio/workspace/session-host-service.ts';
import {RuntimePublicationEncoder,applyRuntimePublication} from '../../studio/workspace/native-runtime-publication.ts';
import {packRuntimeControllerPublication,type RuntimeControllerPublication} from '../../studio/workspace/native-runtime-controller-transport.ts';
import {subscribeRuntimePublications} from '../../studio/workspace/runtime-publication-subscription.ts';
import type {RuntimeSessionSummary} from '../../studio/workspace/workspace-types.ts';
import {createControllerPerformanceProjectFixture} from './controller-performance-project-fixture.ts';
import {nativeRuntimeEvidenceSources} from '../r10/native-runtime-sources.ts';
import {runEngineGate} from './evidence.ts';
mkdirSync('artifacts/engine-functional/r15-controller-wire-delivery',{recursive:true});
const output=mkdtempSync(resolve('artifacts/engine-functional/r15-controller-wire-delivery/run-')),files:string[]=[];
const deps=await build({entryPoints:['scripts/engine/check-r15-studio-controller-wire-delivery.ts'],bundle:true,platform:'node',format:'esm',packages:'external',write:false,metafile:true,logLevel:'silent'});
let full:RuntimeControllerPublication,delta:RuntimeControllerPublication,base:RuntimeSessionSummary;
await runEngineGate('R15','r15-render-animation/1','studio-controller-wire-delivery','CONSTRUCTION',[
 {id:'ordinary-worker-full32actor96tick-wire-reconstructs-original-every-field-material90-reset-reuse-refresh-stop',async run(){
  const fixture=createControllerPerformanceProjectFixture(output),host=await NativeSessionHost.open(fixture.root,resolve('target/release/game-runtime.exe'),{render:true});
  const encoder=new RuntimePublicationEncoder('immutable-transport'),ordinary=new RuntimePublicationEncoder();let sequence=0,generation=1,previous:RuntimeSessionSummary|undefined,old:RuntimeSessionSummary|undefined,packed=0;
  const summary=():RuntimeSessionSummary=>({status:'running',sessionId:host.identity!.session as `session:${string}`,executionRevision:host.identity!.revision,tick:host.tick,generation,sequence,seed:1501,durationMs:null,stateHash:null,renderSnapshot:host.renderSnapshot(generation,sequence)});
  const compare=(runtime:RuntimeSessionSummary)=>{const canonical=encoder.encode(runtime),original=ordinary.encode(runtime),wire=packRuntimeControllerPublication(canonical);assert.deepEqual(canonical,original);
   old=applyRuntimePublication(old,structuredClone(original));const next=applyRuntimePublication(previous,structuredClone(wire));assert.deepEqual(next,old);assert.deepEqual(next,structuredClone(runtime));
   if(wire.version==='runtime-controller-publication/1'){packed++;assert(Object.isFrozen(wire));assert(!Object.hasOwn(wire.render.kind==='delta'?wire.render.patch:wire.render.kind==='replace'?wire.render.snapshot!.payload:{},'controller'));
    if(!full)full=structuredClone(wire);else if(!delta&&wire.render.kind==='delta'){delta=structuredClone(wire);base=previous!;}
   }else assert.equal(wire,canonical);
   previous=next;return wire;
  };
  try{compare(summary());for(let tick=1;tick<=96;tick++){assert.equal((await host.advance([[]])).failure,null);sequence++;compare(summary());}
   generation++;sequence++;const reset=compare(summary());assert.equal(reset.render.kind,'replace');sequence++;assert.equal(compare(summary()).render.kind,'reuse');
   const refresh=packRuntimeControllerPublication(new RuntimePublicationEncoder('immutable-transport').encode(summary()));assert.equal(refresh.render.kind,'replace');assert.deepEqual(applyRuntimePublication(undefined,structuredClone(refresh)),structuredClone(summary()));
   compare({status:'stopped',tick:0,seed:1501,durationMs:null,stateHash:null,renderSnapshot:undefined});assert.equal(packed,98);
   files.push(...readdirSync(fixture.root,{recursive:true,withFileTypes:true}).filter(e=>e.isFile()).map(e=>join(e.parentPath,e.name)));
   return{ticks:96,actors:32,parts:128,materialTick:90,packedDeliveries:packed,completeCanonicalValues:true,localMutableModeUnchanged:true,resetReuseRefreshStop:true};
  }finally{await host.close();await NativeSessionHost.shutdownIdleWorkers();}
 }},
 {id:'malformed-envelope-late-controller-identity-base-audio-and-refresh-retain-atomic-old-state',async run(){assert(full);assert(delta);assert(base);let accepted=base,rejected=0;
  const mutations:Array<(w:any)=>void>=[w=>w.extra=true,w=>delete w.controller,w=>w.publicationVersion='unknown',w=>w.publicationVersion='runtime-publication/2',w=>w.render.kind='reuse',
   w=>w.render.patch.controller={},w=>w.render.baseSequence++,w=>w.runtime.sessionId='session:wrong',w=>w.runtime.executionRevision='wrong',w=>w.runtime.tick++,w=>w.render.snapshot.tick++,
   w=>w.controller.observation.actors[31].committedTick++,w=>w.controller.observation.actors[31].morphBaseHash='a'.repeat(64),w=>new DataView(w.controller.values).setFloat64(w.controller.values.byteLength-8,NaN,true),w=>w.controller.values=w.controller.values.slice(0,-1)];
  for(const [index,mutate]of mutations.entries()){const bad=structuredClone(delta);mutate(bad);assert.throws(()=>{accepted=applyRuntimePublication(accepted,bad)},'mutation '+index);assert.equal(accepted,base);rejected++;}
  const badFull=structuredClone(full);badFull.runtime.executionRevision='wrong';assert.throws(()=>applyRuntimePublication(undefined,badFull));rejected++;
  const badVersion=structuredClone(delta) as any;badVersion.version='runtime-controller-publication/2';assert.throws(()=>applyRuntimePublication(base,badVersion));rejected++;
  let receive!:(u:any)=>void,refreshCalls=0,published=0;let release!:(v?:unknown)=>void;const refresh=()=>{refreshCalls++;return new Promise(r=>release=r)};
  const off=subscribeRuntimePublications(f=>{receive=f;return()=>{}},refresh,()=>published++);assert.equal(refreshCalls,1);
  receive(structuredClone(full));assert.equal(published,1);release();await new Promise(r=>setImmediate(r));
  receive(badVersion);receive(badVersion);assert.equal(published,1);assert.equal(refreshCalls,2);receive(structuredClone(delta));assert.equal(published,1);
  receive(structuredClone(full));assert.equal(published,2);release();await new Promise(r=>setImmediate(r));off();receive(structuredClone(delta));assert.equal(published,2);
  return{rejected,oldAcceptedSnapshotRetained:true,singleFlightRefresh:true,missingBaseSuppressed:true,closedObserverSuppressed:true};
 }}
],['scripts/engine/check-r15-studio-controller-wire-delivery.ts',...Object.keys(deps.metafile!.inputs),'studio/electron/main.ts','studio/electron/preload.ts','studio/electron/contracts.ts','scripts/fixtures/controller-live-viewport-capture.ts','scripts/fixtures/controller-live-cost-diagnostic.ts','docs/design/R15-STUDIO-CONTROLLER-WIRE-DELIVERY-CONTRACT.json','artifacts/engine-functional/R15/studio-controller-wire-delivery-before/run-eByeLt/result.json',...nativeRuntimeEvidenceSources(),'target/release/game-runtime.exe'],()=>files);
