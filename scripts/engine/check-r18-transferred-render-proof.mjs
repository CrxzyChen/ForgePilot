import assert from 'node:assert/strict';
import {MessageChannel} from 'node:worker_threads';
import {mkdirSync,mkdtempSync,writeFileSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {NativeRenderEncoder,NativeRenderDecoder,isTransferredNativeRenderData} from '../../studio/presentation/native-render-bridge.ts';
import {packNativeControllerRenderPatch} from '../../studio/presentation/native-controller-render-transport.ts';
import {createHostPresentationDecoders} from '../../studio/presentation/host-presentation-decoders.ts';
import {RuntimePublicationEncoder,applyRuntimePublication} from '../../studio/workspace/native-runtime-publication.ts';
import {readJson,hashFile,runEngineGate} from './evidence.ts';

const baseline=process.argv.includes('--baseline');
const basis='artifacts/engine-functional/R15/studio-controller-wire-reuse-before/run-AMGPUz/result.json';
const source=readJson(basis),paths=source.cases[0].details.frames;
const frames=paths.map(p=>{assert.equal(hashFile(p),source.hashes[p]);return readJson(p);});
const base=resolve('artifacts/engine-functional/r18-transferred-render-proof');mkdirSync(base,{recursive:true});
const out=mkdtempSync(join(base,baseline?'baseline-':'checks-')),raw=join(out,'observations.json'),rows=[];
const save=()=>writeFileSync(raw,JSON.stringify(rows,null,2)+'\n');save();
async function transferred(value){const{port1,port2}=new MessageChannel();try{const pending=new Promise(resolve=>port2.once('message',resolve));port1.postMessage(value,[value.controller.values]);assert.equal(value.controller.values.byteLength,0);return await pending;}finally{port1.close();port2.close();}}
function records(payload){const nodes=new WeakSet();function add(value){if(!value||typeof value!=='object'||nodes.has(value))return;nodes.add(value);for(const c of Object.values(value))add(c);}for(const key of ['cameras','drawables','lights','resources'])for(const value of payload[key])add(value);return nodes;}
function summary(frame,payload,sequence=1,generation=1){const o=payload.controller.observation;return{status:'running',sessionId:o.session,executionRevision:o.revision,generation,sequence,tick:o.tick,seed:1501,durationMs:null,stateHash:null,renderSnapshot:{...frame,sessionId:o.session,generation,sequence,payload}};}
await runEngineGate('R18','r18-engine-qualification/1',baseline?'transferred-render-proof-baseline':'transferred-render-proof',baseline?'BASELINE':'TRANSFERRED_GRAPH_WORK_AND_SEMANTICS_NOT_QUALIFICATION',[
{id:'six-actual32actor-transferred-records-preserve-full-values-with-zero-publication-retraversal',async run(){
 let total=0;
 for(const frame of frames){
  const wire=packNativeControllerRenderPatch(new NativeRenderEncoder().encode(frame.payload));
  const received=await transferred(wire),generic=new NativeRenderDecoder(),owner=createHostPresentationDecoders().render;
  generic.apply(structuredClone(received),frame.payload.controller.observation);owner.apply(received,frame.payload.controller.observation);
  assert.deepEqual(owner.payload,generic.payload);const nodes=records(owner.payload),ownKeys=Reflect.ownKeys;let visits=0;
  Reflect.ownKeys=value=>{if(nodes.has(value))visits++;return ownKeys(value);};
  let update;const runtime=summary(frame,owner.payload);
  try{update=new RuntimePublicationEncoder('immutable-transport').encode(runtime);}finally{Reflect.ownKeys=ownKeys;}
  assert.deepEqual(update,new RuntimePublicationEncoder().encode(runtime));
  assert.deepEqual(applyRuntimePublication(undefined,structuredClone(update)),structuredClone(runtime));
  assert.equal(received.controller.values.byteLength,0);total+=visits;rows.push({tick:frame.tick,drawables:owner.payload.drawables.length,actors:32,entryGraphPublicationTraversals:visits});save();
 }
 assert.equal(total,0,'TRANSFERRED_FROZEN_ENTRIES_MUST_NOT_BE_REPROVEN');return{captures:frames.length,actors:32,entryGraphPublicationTraversals:total};
}},
{id:'generic-decoder-still-does-not-grant-transfer-proof',run(){
 const frame=frames[0],decoder=new NativeRenderDecoder();decoder.apply(new NativeRenderEncoder().encode(structuredClone(frame.payload)),frame.payload.controller.observation);
 const nodes=records(decoder.payload),ownKeys=Reflect.ownKeys;let visits=0;
 Reflect.ownKeys=value=>{if(nodes.has(value))visits++;return ownKeys(value);};
 try{new RuntimePublicationEncoder('immutable-transport').encode(summary(frame,decoder.payload));}finally{Reflect.ownKeys=ownKeys;}
 assert(visits>0);rows.push({genericEntryTraversals:visits});save();return{genericEntryTraversals:visits};
}},
{id:'incremental-change-reorder-removal-refresh-reset-and-sender-isolation',async run(){
 const frame=frames[0],sourcePayload=structuredClone(frame.payload),e=new NativeRenderEncoder(),d=createHostPresentationDecoders().render,g=new NativeRenderDecoder(),publication=new RuntimePublicationEncoder('immutable-transport');
 const variants=[sourcePayload];
 const moved=structuredClone(sourcePayload.drawables[0]);moved.worldMatrix[12]+=2;moved.transform3d.position[0]+=2;
 variants.push({...sourcePayload,drawables:[moved,...sourcePayload.drawables.slice(1)]});
 variants.push({...variants.at(-1),drawables:[...variants.at(-1).drawables].reverse()});
 variants.push({...variants.at(-1),drawables:variants.at(-1).drawables.slice(1)});
 variants.push({...variants.at(-1),drawables:[]});variants.push(sourcePayload);
 let previous,sequence=0,retained;
 for(const payload of variants){
  const wire=packNativeControllerRenderPatch(e.encode(payload)),received=await transferred(wire);
  g.apply(structuredClone(received),payload.controller.observation);d.apply(received,payload.controller.observation);
  assert.deepEqual(d.payload,g.payload);const expected=structuredClone(payload);
  for(const item of d.payload.drawables){assert(isTransferredNativeRenderData(item));assert(Object.isFrozen(item));assert(Object.isFrozen(item.worldMatrix));}
  const runtime=summary(frame,d.payload,++sequence),update=publication.encode(runtime);
  previous=applyRuntimePublication(previous,structuredClone(update));assert.deepEqual(previous,structuredClone(runtime));assert.deepEqual(d.payload,expected);
  if(sequence===1){retained=d.payload;const saved=d.payload.drawables[0].worldMatrix[12];wire.patch.drawables.changed[0].worldMatrix[12]+=7;assert.equal(d.payload.drawables[0].worldMatrix[12],saved);wire.patch.drawables.changed[0].worldMatrix[12]-=7;}
 }
 const runtime=summary(frame,d.payload,++sequence,2);assert.equal(publication.encode(runtime).render.kind,'replace');
 const reused=publication.encode(summary(frame,d.payload,++sequence,2));assert.equal(reused.render.kind,'reuse');
 const refresh=new RuntimePublicationEncoder('immutable-transport').encode(runtime);assert.equal(refresh.render.kind,'replace');
 d.apply(undefined);assert(d.payload);d.apply(null);assert.equal(d.payload,undefined);assert(isTransferredNativeRenderData(retained.drawables[0]));
 const other=createHostPresentationDecoders().render;assert.equal(other.payload,undefined);
 rows.push({incrementalVariants:variants.length,senderMutationIsolated:true,resetRefreshReuse:true,clearReleasedPayload:true});save();return rows.at(-1);
}},
{id:'failed-controller-identity-and-cyclic-entry-preserve-accepted-baseline-and-owner-recovers',async run(){
 const frame=frames[0],wire=()=>packNativeControllerRenderPatch(new NativeRenderEncoder().encode(frame.payload));
 const d=createHostPresentationDecoders().render;d.apply(await transferred(wire()),frame.payload.controller.observation);const previous=d.payload;
 const badController=await transferred(wire());new DataView(badController.controller.values).setFloat64(badController.controller.values.byteLength-8,NaN,true);
 assert.throws(()=>d.apply(badController,frame.payload.controller.observation));assert.equal(d.payload,previous);
 const badIdentity=await transferred(wire());assert.throws(()=>d.apply(badIdentity,{...frame.payload.controller.observation,tick:frame.tick+1}));assert.equal(d.payload,previous);
 const cycle=await transferred(wire());const item=cycle.patch.drawables.changed[0];item.cycle=item;
 assert.throws(()=>d.apply(cycle,frame.payload.controller.observation),/NATIVE_RENDER_TRANSFER_CYCLE/);assert.equal(d.payload,previous);assert(!isTransferredNativeRenderData(item));
 const exotic=await transferred(wire());exotic.patch.drawables.changed[0].extra=new Date(0);
 assert.throws(()=>d.apply(exotic,frame.payload.controller.observation),/NATIVE_RENDER_TRANSFER_DTO/);assert.equal(d.payload,previous);
 d.apply(await transferred(wire()),frame.payload.controller.observation);assert.deepEqual(d.payload,previous);
 rows.push({failures:4,previousPayloadRetained:true,failedRootNotProven:true,recovery:true});save();return rows.at(-1);
}}
], [process.argv[1],basis,...paths,'docs/testing/R18-TRANSFERRED-RENDER-PROOF-v1.json',
 'studio/presentation/native-render-bridge.ts','studio/presentation/native-controller-render-transport.ts',
 'studio/workspace/native-runtime-publication.ts','studio/resource-validation/native-controller-render.ts',
 'studio/resource-validation/native-controller-number-admission.ts','studio/presentation/host-presentation-decoders.ts'],()=>[raw]);
