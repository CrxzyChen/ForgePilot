import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync } from 'node:fs';
import { resolve, join, dirname } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { packNativeControllerRender } from '../../studio/presentation/native-controller-wire.ts';
import * as current from '../../studio/resource-validation/native-controller-render.ts';
import { hashFile, runEngineGate } from '../engine/evidence.ts';
const contract='docs/development/contracts/N08-OWNED-LABEL-ADMISSION.json',spec=JSON.parse(readFileSync(contract,'utf8')),before=JSON.parse(readFileSync(spec.before,'utf8'));
const source='studio/resource-validation/native-controller-number-admission.ts',snapshot=before.sources.find(r=>r.source===source);assert.equal(hashFile(snapshot.snapshot),snapshot.sha256);
const out=mkdtempSync(resolve('artifacts/engine-product/N08/owned-label-check-')),oracle=join(out,'before.mjs');
await build({entryPoints:['studio/resource-validation/native-controller-render.ts'],bundle:true,platform:'node',format:'esm',packages:'external',outfile:oracle,logLevel:'silent',plugins:[{name:'frozen-number-admission',setup(api){api.onLoad({filter:/native-controller-number-admission\.ts$/},args=>args.path===resolve(source)?{contents:readFileSync(snapshot.snapshot,'utf8'),loader:'ts',resolveDir:resolve(dirname(source))}:undefined);}}]});
const old=await import(pathToFileURL(oracle).href);
const fixture='artifacts/engine-product/N08/studio-engine-profile-prepared-e1L459/capture-JzmXBs/result.json',raw=JSON.parse(readFileSync(fixture,'utf8'));
const wires=[raw.initial,raw.finalPaused].map(r=>packNativeControllerRender(r.renderSnapshot.payload.controller));
const arrays=m=>m.observation.actors.flatMap(a=>[a.boneIds,a.nodeIds,a.poseIds,a.morphIds]);
const candidate=(m,w)=>({...w,catalog:m.catalog,observation:{...w.observation,actors:m.observation.actors.map(a=>({...a,committedTick:w.observation.tick}))},values:w.values.slice(0)});
function countArrays(tracked,run){
  const NativeSet=globalThis.Set,iterator=Array.prototype[Symbol.iterator];let sets=0,iterations=0;
  globalThis.Set=class extends NativeSet{constructor(values){if(tracked.has(values))sets++;super(values);}};
  Array.prototype[Symbol.iterator]=function(){if(tracked.has(this))iterations++;return iterator.call(this);};
  try{return{value:run(),counts:{sets,iterations}};}finally{globalThis.Set=NativeSet;Array.prototype[Symbol.iterator]=iterator;}
}
const deps=await build({entryPoints:[import.meta.filename],bundle:true,platform:'node',format:'esm',packages:'external',write:false,metafile:true,logLevel:'silent'});
await runEngineGate('N08','engine-product-development/1','owned-label-admission','EXACT_LABEL_WORK_AND_ORIGINAL_ADMISSION_NOT_WINDOW_QUALIFICATION',[
 {id:'actual32actor-owned-metadata-six-admissions-original-values-without-repeated-set-and-copy',run(){
  const results=[];
  for(const[name,api]of [['before',old],['current',current]]){
   const seed=api.ownTransferredEncodedNativeControllerRender(structuredClone(wires[0])),metadata=api.ownedNativeControllerWireMetadata(seed),tracked=new Set(arrays(metadata));
   const inputs=Array.from({length:6},(_,i)=>candidate(metadata,wires[i%2]));
   const measured=countArrays(tracked,()=>inputs.map(w=>api.ownTransferredEncodedNativeControllerRender(w)));
   assert.equal(measured.counts.sets,name==='before'?768:0);assert.equal(measured.counts.iterations,name==='before'?2304:768);
   for(const [i,owned]of measured.value.entries()){assert.equal(inputs[i].values.byteLength,0);assert.deepEqual(new Uint8Array(api.copyOwnedNativeControllerWire(owned).values),new Uint8Array(wires[i%2].values));assert.deepEqual(owned,current.ownEncodedNativeControllerRender(wires[i%2]));}
   results.push({name,actors:32,admissions:6,...measured.counts});
  }return{results,fullValuesEqual:true,transferredOnce:true};
 }},
 {id:'generic-caller-arrays-still-copy-iterate-and-remain-independent',run(){
  const counts=[];
  for(const[name,api]of [['before',old],['current',current]]){
   const input=structuredClone(wires[0]),tracked=new Set(arrays(input));
   const measured=countArrays(tracked,()=>api.ownEncodedNativeControllerRender(input));
   assert.equal(measured.counts.sets,128);assert.equal(measured.counts.iterations,256);
   const metadata=api.ownedNativeControllerWireMetadata(measured.value);assert.notEqual(metadata.observation.actors[0].boneIds,input.observation.actors[0].boneIds);
   input.observation.actors[0].boneIds[0]='bone:changed';new DataView(input.values).setFloat64(0,NaN,true);
   assert.deepEqual(new Uint8Array(api.copyOwnedNativeControllerWire(measured.value).values),new Uint8Array(wires[0].values));
   counts.push({name,...measured.counts});
  }return{counts,callerBuffersAndLabelsIsolated:true};
 }},
 {id:'owned-length-domain-fresh-duplicate-numeric-and-late-pin-failures-match-original',run(){
  let rejected=0;
  for(const api of [old,current]){
   const stable=api.ownEncodedNativeControllerRender(wires[0]),metadata=api.ownedNativeControllerWireMetadata(stable);
   for(const change of [w=>w.observation.actors[0].boneIds=metadata.observation.actors[0].nodeIds,w=>w.observation.actors[0].poseIds=metadata.observation.actors[0].boneIds,w=>{w.observation.actors[0].boneIds=[...w.observation.actors[0].boneIds];w.observation.actors[0].boneIds[1]=w.observation.actors[0].boneIds[0];},w=>new DataView(w.values).setFloat64(w.values.byteLength-8,NaN,true),w=>w.observation.actors[31].morphBaseHash='a'.repeat(64)]){
    const bad=candidate(metadata,wires[0]);change(bad);assert.throws(()=>api.ownTransferredEncodedNativeControllerRender(bad));assert.deepEqual(new Uint8Array(api.copyOwnedNativeControllerWire(stable).values),new Uint8Array(wires[0].values));rejected++;
   }
   const custom=structuredClone(wires[0]),labels=custom.observation.actors[0].boneIds,original=[...labels];let calls=0;
   Object.defineProperty(labels,Symbol.iterator,{value:function*(){calls++;yield* original;}});
   api.ownEncodedNativeControllerRender(custom);assert.equal(calls,2);
  }return{rejected,customCallerIteratorCalls:2,priorOwnedValuesPreserved:true};
 }},
],[...Object.keys(deps.metafile.inputs),fixture,contract,spec.before,snapshot.snapshot],()=>[oracle]);
