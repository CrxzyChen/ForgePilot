import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {resolve,dirname,join} from 'node:path';
import {build} from 'esbuild';
import {runEngineGate,hashFile} from '../engine/evidence.ts';
import {ViewportWorkerResourceOwner,ViewportWorkerFrameOwner,ViewportWorkerFrameEncoder} from '../../studio/electron/renderer/viewport-worker-content.ts';
import {NativeRenderDecoder} from '../../studio/presentation/native-render-bridge.ts';
import {nativeWorkerRenderBuffer} from '../../studio/presentation/native-worker-controller-layout.ts';
import {isPrivateRuntimeRenderData} from '../../studio/workspace/native-runtime-publication.ts';
const fixtureReceipt=resolve('artifacts/engine-functional/N08/render-worker-resident/run-gfg4ck/result.json');
const receipt=JSON.parse(readFileSync(fixtureReceipt,'utf8'));
const first=Object.keys(receipt.artifactHashes).find(p=>p.endsWith('viewport\\frame-0.json'));
assert(first);const paths=[0,1,2].map(i=>join(dirname(first),`frame-${i}.json`));
for(const path of paths)assert.equal(hashFile(path),receipt.artifactHashes[path]);
const frames=paths.map(p=>JSON.parse(readFileSync(p,'utf8')));
const identity={session:frames[0].sessionId,revision:frames[0].payload.controller.observation.revision,generation:frames[0].generation};
const packet=revision=>({version:'viewport-worker-resources/1',revision,models:[],animations:[],assetSources:{}});
const setup=()=>{const resources=new ViewportWorkerResourceOwner();resources.install(packet(1));return {resources,encoder:new ViewportWorkerFrameEncoder(identity),owner:new ViewportWorkerFrameOwner(identity)};};
const transfer=frame=>{const buffer=nativeWorkerRenderBuffer(frame.render);const result=structuredClone(frame,buffer?{transfer:[buffer]}:undefined);if(buffer)assert.equal(buffer.byteLength,0);return result;};
const deps=await build({entryPoints:[import.meta.filename],bundle:true,platform:'node',format:'esm',packages:'external',write:false,metafile:true,logLevel:'silent'});
await runEngineGate('N08','engine-product-development/1','render-worker-content','PRIVATE_FRAME_ADMISSION_AND_RESOURCE_LIFETIME_NOT_ORDINARY_INTEGRATION',[
 {id:'actual-threeframes-fullvalue-originaldecoder-parity-detachment-and-private-stable-row',run(){
  const {resources,encoder,owner}=setup(),original=new NativeRenderDecoder('native-worker-transfer/1');let detached=0;
  for(const input of frames){const frame=encoder.encode(input,1),reference=structuredClone(frame);original.apply(reference.render,{session:identity.session,revision:identity.revision,tick:input.tick});const received=transfer(frame),buffer=nativeWorkerRenderBuffer(received.render),actual=owner.accept(received,resources);assert.equal(buffer.byteLength,0);detached++;assert.deepEqual(actual,input);assert.deepEqual(actual.payload,original.payload);assert(isPrivateRuntimeRenderData(actual.payload.drawables[0]));}
  const staticSetup=setup(),first=staticSetup.owner.accept(transfer(staticSetup.encoder.encode(frames[0],1)),staticSetup.resources);
  const same={...frames[0],sequence:frames[0].sequence+1},delivery=staticSetup.encoder.encode(same,1);assert.equal(delivery.render,undefined);
  const next=staticSetup.owner.accept(transfer(delivery),staticSetup.resources);assert.equal(next.payload,first.payload);assert.equal(next.payload.drawables[0],first.payload.drawables[0]);
  owner.dispose();resources.dispose();staticSetup.owner.dispose();staticSetup.resources.dispose();
  assert.throws(()=>new NativeRenderDecoder('uninstalled-transfer/1'),/NATIVE_CONTROLLER_RENDER_TRANSPORT_INVALID/);
  return{actualFrames:3,actors:32,detachedTwicePerFrame:detached,fullValueParity:true,stablePrivateRow:true};
 }},
 {id:'replay-stale-generation-resource-tick-shape-and-late-numeric-failure-poison-owner',run(){
  const cases=[];
  for(const [name,mutate] of [
   ['replay-serial',f=>{f.serial=1;}],['stale-generation',f=>{f.identity.generation++;}],
   ['wrong-resource-revision',f=>{f.resourceRevision=2;}],['negative-tick',f=>{f.snapshot.tick=-1;}],
   ['duplicate-sequence',f=>{f.snapshot.sequence=0;}],['extra-field',f=>{f.extra=true;}],
   ['extra-header-field',f=>{f.snapshot.extra=true;}],['extra-identity-field',f=>{f.identity.extra=true;}],
   ['wrong-protocol',f=>{f.snapshot.protocolVersion='uninstalled';}],
   ['missing-new-controller',f=>{f.render=undefined;}],
   ['late-nan',f=>{const b=nativeWorkerRenderBuffer(f.render);new DataView(b).setFloat64(b.byteLength-8,NaN,true);}],
  ]){
   const {resources,encoder,owner}=setup(),baseline=owner.accept(transfer(encoder.encode(frames[0],1)),resources),before=JSON.stringify(baseline);
   const frame=transfer(encoder.encode(frames[1],1));mutate(frame);let error;
   try{owner.accept(frame,resources);}catch(e){error=e.message;}assert(error,name);
   assert.deepEqual(owner.work,{frames:1,tick:0,failedOrClosed:true});assert.equal(JSON.stringify(baseline),before);
   assert.throws(()=>owner.accept(transfer(encoder.encode(frames[2],1)),resources),/VIEWPORT_WORKER_FRAME_CLOSED/);
   assert.equal(resources.work.revision,1);resources.dispose();cases.push({name,error});
  }
  return{cases,originalSnapshotPreserved:true,noContinuationAfterFailure:true};
 }},
 {id:'resource-replacement-bound-failure-preserves-old-revision-and-idempotent-dispose',run(){
  const owner=new ViewportWorkerResourceOwner();owner.install(packet(1));const first=owner.current(1);
  assert.throws(()=>owner.install({...packet(2),assetSources:{tooLarge:'x'.repeat(64*1024*1024)}}),/VIEWPORT_WORKER_RESOURCE_BOUND/);
  assert.equal(owner.current(1),first);assert.throws(()=>owner.install({...packet(2),extra:1}),/VIEWPORT_WORKER_FIELDS/);
  owner.install(packet(2));assert.throws(()=>owner.current(1),/VIEWPORT_WORKER_RESOURCE_REVISION/);assert.notEqual(owner.current(2),first);
  owner.dispose();owner.dispose();assert.equal(owner.work.bytes,0);assert.equal(owner.work.models,0);assert.equal(owner.work.animations,0);
  assert.throws(()=>owner.current(2),/VIEWPORT_WORKER_RESOURCE_REVISION/);assert.throws(()=>owner.install(packet(3)),/VIEWPORT_WORKER_CLOSED/);
  return{revisions:2,overBudgetRejected:true,previousPreservedUntilValidReplacement:true,disposedBytes:0};
 }},
],[import.meta.filename,'docs/development/contracts/N08-RENDER-WORKER-RESIDENT-TRANSPORT.json',fixtureReceipt,...paths,...Object.keys(deps.metafile.inputs)]);
