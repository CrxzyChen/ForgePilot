import assert from 'node:assert/strict';
import {mkdirSync,mkdtempSync,readdirSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {MessageChannel} from 'node:worker_threads';
import {build} from 'esbuild';
import {NativeSessionHost} from '../../studio/workspace/session-host-service.ts';
import {RuntimePublicationEncoder,applyRuntimePublication,createRuntimeRenderPayloadOwner} from '../../studio/workspace/native-runtime-publication.ts';
import {packRuntimeControllerPublication} from '../../studio/workspace/native-runtime-controller-transport.ts';
import {createControllerPerformanceProjectFixture} from './controller-performance-project-fixture.ts';
import {hashFile,readJson,runEngineGate} from './evidence.ts';

const frozenPath=resolve('artifacts/engine-functional/r18-render-transfer-ownership/baseline-38UGPB/frozen.json'),frozen=readJson(frozenPath);
assert.equal(hashFile(frozen.oracle.path),frozen.oracle.sha256);const original=await import(pathToFileURL(frozen.oracle.path).href);
const root=resolve('artifacts/engine-functional/r18-render-transfer-ownership');mkdirSync(root,{recursive:true});const out=mkdtempSync(join(root,'controller-')),files=[];
const deps=await build({entryPoints:[process.argv[1]],bundle:true,platform:'node',format:'esm',packages:'external',write:false,metafile:true});
const transfer=async value=>{const{port1,port2}=new MessageChannel();try{return await new Promise((yes,no)=>{port2.once('message',yes);port2.once('messageerror',no);port1.postMessage(value);});}finally{port1.close();port2.close();}};
const freezeCheck=o=>{if(o&&typeof o==='object'){assert(Object.isFrozen(o));for(const v of Object.values(o))freezeCheck(v);}};
let savedDelta,savedBase;
await runEngineGate('R18','r18-render-transfer-ownership/1','render-transfer-controller','CURRENT_NATIVE_CONTROLLER_REAL_MESSAGE_PORT_NOT_WINDOW_QUALIFICATION',[
 {id:'current32actor96tick-full-delta-reuse-reset-stop-original-oracle',async run(){
  const fixture=createControllerPerformanceProjectFixture(out),host=await NativeSessionHost.open(fixture.root,resolve('target/release/game-runtime.exe'),{render:true});
  const encoder=new RuntimePublicationEncoder('immutable-transport'),own=createRuntimeRenderPayloadOwner('message-port-transfer/1'),oldOwn=original.createRuntimeRenderPayloadOwner();let before,after,sequence=0,generation=1,count=0;const kinds={};
  const summary=()=>({status:'running',sessionId:host.identity.session,executionRevision:host.identity.revision,tick:host.tick,generation,sequence,seed:1501,durationMs:null,stateHash:null,renderSnapshot:host.renderSnapshot(generation,sequence)});
  async function compare(runtime){const packet=packRuntimeControllerPublication(encoder.encode(runtime));const received=await transfer(packet);if(packet.render.kind==='delta'&&!savedDelta){savedDelta=structuredClone(packet);savedBase=after;}
   before=original.applyRuntimePublication(before,structuredClone(packet));after=applyRuntimePublication(after,received);
   if(before.renderSnapshot)before={...before,renderSnapshot:{...before.renderSnapshot,payload:oldOwn(before.renderSnapshot.payload)}};
   if(after.renderSnapshot){after={...after,renderSnapshot:{...after.renderSnapshot,payload:own(after.renderSnapshot.payload)}};freezeCheck(after.renderSnapshot.payload);}
   assert.deepEqual(after,before);assert.deepEqual(after,structuredClone(runtime));kinds[packet.render.kind]=(kinds[packet.render.kind]??0)+1;count++;}
  try{await compare(summary());for(let tick=1;tick<=96;tick++){assert.equal((await host.advance([[]])).failure,null);sequence++;await compare(summary());}
   generation++;sequence++;await compare(summary());sequence++;await compare(summary());await compare({status:'stopped',tick:0,seed:1501,durationMs:null,stateHash:null,renderSnapshot:undefined});
   assert(kinds.delta>=96&&kinds.replace>=3&&kinds.reuse>=1);
   files.push(...readdirSync(fixture.root,{recursive:true,withFileTypes:true}).filter(e=>e.isFile()).map(e=>join(e.parentPath,e.name)));
   return{ticks:96,actors:32,parts:128,messages:count,kinds,materialChangeTick:90,completeSnapshotOracle:true};
  }finally{await host.close();await NativeSessionHost.shutdownIdleWorkers();}
 }},
 {id:'current-controller-malformed-stream-preserves-baseline',async run(){assert(savedDelta&&savedBase);const oldBase=structuredClone(savedBase),mutations=[w=>w.extra=true,w=>delete w.controller,w=>w.render.baseSequence++,w=>w.runtime.sessionId='session:wrong',w=>w.runtime.executionRevision='wrong',w=>w.runtime.tick++,w=>w.render.snapshot.tick++,w=>w.controller.observation.actors[31].committedTick++,w=>w.controller.observation.actors[31].morphBaseHash='a'.repeat(64),w=>new DataView(w.controller.values).setFloat64(w.controller.values.byteLength-8,NaN,true),w=>w.controller.values=w.controller.values.slice(0,-1)];
  for(const mutate of mutations){const bad=structuredClone(savedDelta);mutate(bad);const received=await transfer(bad);assert.throws(()=>applyRuntimePublication(savedBase,received));assert.throws(()=>original.applyRuntimePublication(oldBase,structuredClone(bad)));assert.deepEqual(savedBase,oldBase);}
  const own=createRuntimeRenderPayloadOwner('message-port-transfer/1'),fresh=applyRuntimePublication(savedBase,await transfer(savedDelta));freezeCheck(own(fresh.renderSnapshot.payload));return{rejected:mutations.length,oldBaselineStable:true,validDeltaAfterRejections:true};
 }}
],[process.argv[1],frozenPath,frozen.oracle.path,...Object.keys(deps.metafile.inputs),'target/release/game-runtime.exe'],()=>files);
