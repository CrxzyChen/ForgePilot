import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {build,transform} from 'esbuild';
import {StudioPresentationMatrixCache} from '../../studio/electron/renderer/studio-presentation-numeric-cache.ts';
import {createRuntimeRenderPayloadOwner} from '../../studio/workspace/native-runtime-publication.ts';
import {hashFile,runEngineGate} from '../engine/evidence.ts';
const baseline=process.argv.includes('--baseline'),contract='docs/development/contracts/N08-PRIVATE-NUMERIC-SNAPSHOT.json';
const spec=JSON.parse(readFileSync(contract,'utf8')),row=spec.sources[0];
assert.equal(hashFile(row.snapshot),row.sha256);
const out=mkdtempSync(resolve('artifacts/engine-product/N08/private-numeric-snapshot-check-'));
let code=(await transform(readFileSync(row.snapshot,'utf8'),{loader:'ts',format:'esm',target:'esnext'})).code;
code=code.replace(/(from\s*)(['"])(\.{1,2}\/[^'"]+)\2/g,(_m,prefix,_q,p)=>prefix+JSON.stringify(pathToFileURL(resolve(dirname(row.path),p)).href));
const oracle=join(out,'before.mjs');writeFileSync(oracle,code);
const Old=(await import(pathToFileURL(oracle).href)).StudioPresentationMatrixCache;
const Current=baseline?Old:StudioPresentationMatrixCache;
const renderer=join(out,'renderer.mjs');
await build({entryPoints:['studio/electron/renderer/webgl3d-renderer.ts'],outfile:renderer,bundle:true,format:'esm',platform:'node',packages:'external',logLevel:'silent'});
const {drawableModelMatrix:prepare}=await import(pathToFileURL(renderer).href);
const fixture='artifacts/engine-product/N08/studio-engine-profile-prepared-2Qo7BB/capture-tDLmGA/result.json';
const source=JSON.parse(readFileSync(fixture,'utf8')).initial.renderSnapshot.payload.drawables.filter(d=>d.space==='3d'&&d.worldMatrix?.length===16);
assert.equal(source.length,1152);
const own=value=>createRuntimeRenderPayloadOwner('message-port-transfer/1')(value);
const classes=[['before',Old],['current',Current]],raw=()=>structuredClone(source[0]);
const deps=await build({entryPoints:[import.meta.filename],bundle:true,platform:'node',format:'esm',packages:'external',write:false,metafile:true,logLevel:'silent'});
await runEngineGate('N08','engine-product-development/1',baseline?'private-numeric-snapshot-baseline':'private-numeric-snapshot','PRIVATE_NUMERIC_SNAPSHOT_WORK_AND_PARITY_NOT_LATENCY_QUALIFICATION',[
 {id:'actual1152-static-matrices-sixtyframes-exact-output-and-dereference-work',run(){
  const results=[];
  for(const[name,Cache]of classes){
   const inputs=own(structuredClone(source)),cache=new Cache(prepare),scratch=new Float32Array(16);
   cache.begin();for(const d of inputs)assert.deepEqual(cache.getInto(d.id,d,'world',d.worldMatrix,scratch),prepare(d));cache.finish();
   let dereferences=0,identities=0;const descriptor=Object.getOwnPropertyDescriptor(WeakRef.prototype,'deref'),deref=descriptor.value;
   try{
    WeakRef.prototype.deref=function(){dereferences++;return deref.call(this);};
    for(let frame=0;frame<60;frame++){
     cache.begin();for(const d of inputs){assert.deepEqual(cache.getInto(d.id,d,'world',d.worldMatrix,scratch),prepare(d));scratch.fill(99);}
     assert.equal(cache.report().prepared,0);assert.equal(cache.report().reused,1152);identities+=cache.report().identityReused;cache.finish();
    }
   }finally{Object.defineProperty(WeakRef.prototype,'deref',descriptor);}
   assert.equal(dereferences,name==='before'||baseline?69120:0);assert.equal(identities,69120);
   if(name==='current'&&!baseline)for(const d of inputs){const held=cache.rows.get(d.id);assert.equal(held.values,d.worldMatrix);assert.equal(held.privateValues,d.worldMatrix);}
   results.push({name,frames:60,matrices:1152,comparisons:69120,dereferences,identities,report:cache.report()});
  }
  assert.deepEqual(results[0].report,results[1].report);
  return{results,allOutputBytesEqual:true,numericStorageReplacesExistingCopy:!baseline};
 }},
 {id:'equal-replacement-mutation-signedzero-failures-and-nonnumeric-private-fallback',run(){
  let observations=0;
  const caches=classes.map(([,Cache])=>new Cache(prepare)),scratch=new Float32Array(16);
  const check=d=>{const values=caches.map(c=>Array.from(c.getInto(d.id,d,'world',d.worldMatrix,scratch)));assert.deepEqual(values[0],values[1]);assert.deepEqual(caches[0].report(),caches[1].report());observations++;};
  caches.forEach(c=>c.begin());const first=own(raw());check(first);check(first);
  const equal=own(raw());check(equal);check(equal);
  if(!baseline){assert.equal(caches[1].rows.get(equal.id).values,equal.worldMatrix);assert.equal(caches[1].rows.get(equal.id).privateValues,equal.worldMatrix);}
  for(const mode of ['mutable','frozen','accessor']){
   const d=raw();let reads=0;
   if(mode==='accessor'){const value=d.worldMatrix[12];Object.defineProperty(d.worldMatrix,12,{enumerable:true,get(){reads++;return value;}});}
   if(mode==='frozen')Object.freeze(d.worldMatrix);
   check(d);check(d);if(mode==='mutable'){d.worldMatrix[12]+=3;check(d);}if(mode==='accessor')assert(reads>1);
  }
  const zero=raw();zero.worldMatrix[1]=-0;check(own(zero));check(first);
  for(const value of [NaN,Infinity,1e40]){
   const d=raw();d.worldMatrix[0]=value;const owned=own(d),errors=[];
   for(const c of caches){try{c.getInto(d.id,owned,'world',owned.worldMatrix,scratch);assert.fail('invalid matrix accepted');}catch(e){errors.push(e.message);}}
   assert.equal(errors[0],errors[1]);assert.notEqual(errors[0],'invalid matrix accepted');check(first);
  }
  for(const[,Cache]of classes){
   const c=new Cache(()=>new Float32Array([1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1]));
   const d=own({values:[{nested:1},'string']});c.begin();c.getInto('mixed',d,'mixed',d.values,scratch);c.getInto('mixed',d,'mixed',d.values,scratch);
   assert(c.rows.get('mixed').privateValues instanceof WeakRef);assert.notEqual(c.rows.get('mixed').values,d.values);assert.equal(c.report().identityReused,1);
  }
  return{observations,nonnumericPrivateRemainsWeak:true,genericInputsDetached:true,failedPreparationPreservesOldRows:true};
 }},
 {id:'private-arrays-with-extra-hidden-symbol-sparse-accessor-or-prototype-state-stay-weak',run(){
  const modes=['extra','hidden','symbol','sparse-extra','accessor','prototype','iterator'];
  for(const[,Cache]of classes)for(const mode of modes){
   const values=[1,2,3],extra={retained:'must not be retained through numeric identity'};
   if(mode==='extra')values.extra=extra;
   if(mode==='hidden')Object.defineProperty(values,'extra',{value:extra});
   if(mode==='symbol')values[Symbol('extra')]=extra;
   if(mode==='sparse-extra'){Reflect.deleteProperty(values,'1');values.extra=extra;}
   if(mode==='accessor')Object.defineProperty(values,1,{enumerable:true,get:()=>2});
   if(mode==='prototype')Object.setPrototypeOf(values,Object.assign(Object.create(Array.prototype),{extra}));
   if(mode==='iterator')Object.defineProperty(values,Symbol.iterator,{value:function*(){yield 1;yield 2;yield 3;}});
   const d=own({values}),c=new Cache(()=>new Float32Array(16));c.begin();c.getInto('custom',d,'custom',values,new Float32Array(16));
   assert(c.rows.get('custom').privateValues instanceof WeakRef,mode);assert.notEqual(c.rows.get('custom').values,values);
   assert.deepEqual(c.rows.get('custom').values,[...values]);c.clear();assert.equal(c.report().entries,0);
  }
  return{modes,noAdditionalContainerStateRetained:true};
 }},
 {id:'same-capacity-pruning-clear-independent-generations-and-version-lifetime',run(){
  const reports=[];
  for(const[,Cache]of classes){const cache=new Cache(prepare),d=own(raw()),scratch=new Float32Array(16);cache.begin();
   for(let i=0;i<4100;i++)cache.getInto('drawable:snapshot-'+i,d,'world',d.worldMatrix,scratch);
   assert.equal(cache.report().entries,4096);assert(cache.report().retainedBytesEstimate<=4*1024*1024);assert.equal(cache.version('drawable:snapshot-4096'),undefined);reports.push(cache.report());
   const version=cache.version('drawable:snapshot-0');assert(version);cache.finish();assert.equal(cache.version('drawable:snapshot-0'),undefined);
   cache.begin();cache.getInto('drawable:snapshot-0',d,'world',d.worldMatrix,scratch);assert.equal(cache.version('drawable:snapshot-0'),version);cache.finish();assert.equal(cache.report().entries,1);
   cache.clear();assert.equal(cache.report().entries,0);assert.equal(cache.report().retainedBytesEstimate,0);cache.begin();cache.getInto('drawable:snapshot-0',d,'world',d.worldMatrix,scratch);assert.notEqual(cache.version('drawable:snapshot-0'),version);
   const independent=new Cache(prepare);assert.equal(independent.report().entries,0);
  }
  assert.deepEqual(reports[0],reports[1]);return{rows:4096,overflowUncached:4,identicalCharges:true,pruneClearAndGenerationIndependent:true};
 }},
],[...Object.keys(deps.metafile.inputs),fixture,contract,row.snapshot],()=>[oracle,renderer]);
