import assert from 'node:assert/strict';
import {readFileSync,mkdtempSync} from 'node:fs';
import {resolve,dirname,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {build} from 'esbuild';
import {runEngineGate,hashFile} from '../engine/evidence.ts';
import {createRuntimeRenderPayloadOwner,isPrivateRuntimeRenderData} from '../../studio/workspace/native-runtime-publication.ts';
const contract='docs/development/contracts/N08-PRIVATE-PATCH-INDEX.json',spec=JSON.parse(readFileSync(contract,'utf8'));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/private-patch-index-check-')),files=[],inputs=new Set([import.meta.filename,contract]);
const apis=[];
for(const before of [true,false]){
 const row=spec.sources[0];assert.equal(hashFile(row.snapshot),row.sha256);
 const output=join(out,before?'before.mjs':'current.mjs');
 const built=await build({stdin:{contents:readFileSync(before?row.snapshot:row.path,'utf8'),loader:'ts',resolveDir:dirname(row.path)},outfile:output,bundle:true,platform:'node',format:'esm',packages:'external',metafile:true,logLevel:'silent'});
 for(const p of Object.keys(built.metafile.inputs))if(p!=='<stdin>')inputs.add(p);
 inputs.add(row.snapshot);inputs.add(row.path);files.push(output);apis.push(await import(pathToFileURL(output).href));
}
const fixture='artifacts/engine-product/N08/studio-engine-profile-prepared-e1L459/capture-JzmXBs/result.json';inputs.add(fixture);
const rows=JSON.parse(readFileSync(fixture,'utf8')).initial.renderSnapshot.payload.drawables.filter(d=>d.space==='3d'&&d.worldMatrix?.length===16);assert.equal(rows.length,1152);
const identity={session:'session:index',revision:'0'.repeat(64),tick:1};
const patch=(changed=[],order)=>({activeSceneId:'scene:index',cameras:{changed:[]},drawables:{changed,...(order?{order}: {})},lights:{changed:[]},resources:{changed:[]}});
const full=items=>patch(items,items.map(v=>v.id));
function sequence(api,values){
 const own=createRuntimeRenderPayloadOwner('message-port-transfer/1');
 let current=api.applyNativeRenderPatchWithOwner(undefined,full(structuredClone(values)),identity,own,isPrivateRuntimeRenderData);
 // Instrumentation invokes the saved native methods with their original receiver.
 // eslint-disable-next-line typescript/unbound-method
 const result=[],map=Array.prototype.map,get=Map.prototype.get;
 let traversed=0,gets=0;const bases=new WeakSet();
 Array.prototype.map=function(fn,...args){if(bases.has(this))traversed+=this.length;return map.call(this,fn,...args);};
 Map.prototype.get=function(key){if(typeof key==='string'&&key.startsWith('index:'))gets++;return get.call(this,key);};
 try{
  for(let frame=0;frame<60;frame++){
   bases.add(current.drawables);
   const changed=values.slice(0,128).map((v,i)=>({...v,tint:[frame/100,i/1000,.2,1]}));
   const prior=current;current=api.applyNativeRenderPatchWithOwner(current,patch(changed),identity,own,isPrivateRuntimeRenderData);
   assert.equal(current.drawables.length,values.length);assert(Object.isFrozen(current.drawables));
   for(let i=128;i<values.length;i++)assert.equal(current.drawables[i],prior.drawables[i]);
   result.push(current.drawables);
  }
 }finally{Array.prototype.map=map;Map.prototype.get=get;}
 return{result,traversed,gets};
}
await runEngineGate('N08','engine-product-development/1','private-patch-index','PRIVATE_STABLE_LAYOUT_SPARSE_APPLY_AND_GENERIC_PARITY',[
 {id:'actual1152drawables-sixtyframes128updates-full-parity-and-lookup-work',run(){
  const data=rows.map((r,i)=>({...r,id:'index:'+i})),work=apis.map(api=>sequence(api,data));
  assert.deepEqual(work[0].result,work[1].result);assert.equal(work[0].traversed,1152*60);assert.equal(work[1].traversed,0);
  assert.equal(work[0].gets,1152*60);assert.equal(work[1].gets,128*60);
  return{frames:60,entries:1152,changed:128,originalCallbacks:work[0].traversed,currentCallbacks:work[1].traversed,originalLookups:work[0].gets,currentLookups:work[1].gets};
 }},
 {id:'last-duplicate-missing-id-reorder-add-remove-and-worker-private-default-parity',run(){
  const results=[];
  for(const api of apis){const own=createRuntimeRenderPayloadOwner('message-port-transfer/1');let p;
   const saved=[];for(const change of [full([{id:'a',value:0},{id:'b',value:1}]),patch([{id:'a',value:2},{id:'a',value:3},{id:'unknown',value:9}]),patch([{id:'c',value:4}],['b','c','a']),patch([],['c','a']),patch([{id:'a',value:-0}]),patch([])]){
    const prior=p;p=api.applyNativeRenderPatchWithOwner(p,structuredClone(change),identity,own,isPrivateRuntimeRenderData);
    if(!change.drawables.order&&!change.drawables.changed.length)assert.equal(p.drawables,prior.drawables);
    saved.push(p);
   }assert(Object.is(p.drawables[1].value,-0));results.push(saved);
   const plain=new api.NativeRenderDecoder(),privateDecoder=new api.NativeRenderDecoder('native-worker-transfer/1');
   for(const change of [full([{id:'a',value:0},{id:'b',value:1}]),patch([{id:'b',value:2}]),patch([{id:'a',value:3}]),patch([],['b','a'])]){plain.apply(structuredClone(change));privateDecoder.apply(structuredClone(change));assert.deepEqual(plain.payload,privateDecoder.payload);}
   privateDecoder.apply(null);assert.equal(privateDecoder.payload,undefined);
  }assert.deepEqual(results[0],results[1]);return{transitions:6,workerTransitions:4};
 }},
 {id:'generic-accessors-proxies-failure-isolation-unproven-entries-and-id-shape-fallback',run(){
  const results=[];
  for(const api of apis){let reads=0;const base=Object.freeze({activeSceneId:'scene:index',cameras:[],drawables:[{get id(){reads++;return'a';},value:1},{id:'a',value:2}],lights:[],resources:[]});
   const ordinary=api.applyNativeRenderPatch(base,patch([{id:'a',value:3}]),identity);assert.deepEqual(ordinary.drawables,[{id:'a',value:3},{id:'a',value:3}]);
   const own=createRuntimeRenderPayloadOwner('message-port-transfer/1');const p=api.applyNativeRenderPatchWithOwner(undefined,full([{id:'a',value:0}]),identity,own,isPrivateRuntimeRenderData);
   const snapshot=p;assert.throws(()=>api.applyNativeRenderPatchWithOwner(p,patch([{id:'a',value:1}]),identity,()=>{throw Error('OWN_FAILURE');},isPrivateRuntimeRenderData));assert.equal(p,snapshot);
   const mutableOwn=v=>v,claim=()=>true;let mutable=api.applyNativeRenderPatchWithOwner(undefined,full([{id:'a',value:0},{id:'b',value:1}]),identity,mutableOwn,claim);
   mutable.drawables[0].id='c';mutable=api.applyNativeRenderPatchWithOwner(mutable,patch([{id:'c',value:7}]),identity,mutableOwn,claim);assert.equal(mutable.drawables[0].value,7);
   const proxied=new Proxy({id:'a',value:3},{});const generic=api.applyNativeRenderPatch(base,patch([proxied]),identity);
   results.push({ordinary,generic,reads,mutable});
  }assert.deepEqual(results[0],results[1]);return{genericAndMutableParity:true,failedBaselinePreserved:true};
 }},
 {id:'unique-id-count-byte-cap-and-null-layout-remain-original-full-scan',run(){
  const cases=[Array.from({length:4097},(_,i)=>({id:'count:'+i})),Array.from({length:4096},(_,i)=>({id:'long:'+i+':'+'.'.repeat(80)})),[{id:'duplicate'},{id:'duplicate'}]];
  for(const data of cases){const results=[];for(const api of apis){const own=createRuntimeRenderPayloadOwner('message-port-transfer/1');let p=api.applyNativeRenderPatchWithOwner(undefined,full(data),identity,own,isPrivateRuntimeRenderData),calls=0;const map=Array.prototype.map;const bases=new WeakSet();
   Array.prototype.map=function(fn,...args){if(bases.has(this))calls+=this.length;return map.call(this,fn,...args);};
   try{for(let i=0;i<2;i++){bases.add(p.drawables);p=api.applyNativeRenderPatchWithOwner(p,patch([{id:data[0].id,value:i}]),identity,own,isPrivateRuntimeRenderData);}}finally{Array.prototype.map=map;}
   assert.equal(calls,data.length*2);results.push(p);
  }assert.deepEqual(results[0],results[1]);}return{fallbackShapes:3};
 }},
],[...inputs],()=>files);
