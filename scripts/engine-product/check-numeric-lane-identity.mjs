import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,writeFileSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {build,transform} from 'esbuild';
import {StudioPresentationMatrixCache} from '../../studio/electron/renderer/studio-presentation-numeric-cache.ts';
import {createRuntimeRenderPayloadOwner} from '../../studio/workspace/native-runtime-publication.ts';
import {hashFile,runEngineGate} from '../engine/evidence.ts';
const contract='docs/development/contracts/N08-NUMERIC-LANE-IDENTITY.json';
const read=p=>JSON.parse(readFileSync(p,'utf8')),spec=read(contract),before=read(spec.before),row=before.sources[0];
assert.equal(hashFile(row.snapshot),row.sha256);
const out=mkdtempSync(resolve('artifacts/engine-product/N08/numeric-lane-identity-check-'));
let oldCode=(await transform(readFileSync(row.snapshot,'utf8'),{loader:'ts',format:'esm',target:'esnext'})).code;
oldCode=oldCode.replace(/(from\s*)(['"])(\.{1,2}\/[^'"]+)\2/g,(_m,prefix,_q,p)=>prefix+JSON.stringify(pathToFileURL(resolve(dirname(row.source),p)).href));
const oldPath=join(out,'before.mjs');writeFileSync(oldPath,oldCode);
const Old=(await import(pathToFileURL(oldPath).href)).StudioPresentationMatrixCache;
const oraclePath=join(out,'oracle.mjs');
const oracleBuild=await build({entryPoints:['studio/electron/renderer/webgl3d-renderer.ts'],outfile:oraclePath,bundle:true,format:'esm',platform:'node',packages:'external',metafile:true,logLevel:'silent'});
const {drawableModelMatrix:prepare}=await import(pathToFileURL(oraclePath).href);
const fixture='artifacts/engine-product/N08/studio-engine-profile-prepared-ubBBVw/capture-aCUlNP/result.json';
const drawables=read(fixture).initial.renderSnapshot.payload.drawables.filter(d=>d.space==='3d'&&d.worldMatrix?.length===16);assert.equal(drawables.length,1152);
const own=value=>createRuntimeRenderPayloadOwner('message-port-transfer/1')(value);
const raw=()=>structuredClone(drawables[0]);
const scratch=new Float32Array(16);
const deps=await build({entryPoints:[import.meta.filename],bundle:true,platform:'node',format:'esm',packages:'external',write:false,metafile:true,logLevel:'silent'});
await runEngineGate('N08','engine-product-development/1','numeric-lane-identity','EXACT_PRIVATE_NUMERIC_IDENTITY_NOT_FRAME_QUALIFICATION',[
 {id:'actual1152-private-drawables-sixty-frames-original-oracle-and-exact-comparison-work',run(){
  const inputs=own(structuredClone(drawables)),results=[];
  for(const[name,Cache]of [['before',Old],['current',StudioPresentationMatrixCache]]){
   const cache=new Cache(prepare);cache.begin();for(const d of inputs)assert.deepEqual(cache.getInto(d.id,d,'world',d.worldMatrix,scratch),prepare(d));cache.finish();
   let comparisons=0,hits=0;const objectIs=Object.is;
   for(let frame=0;frame<60;frame++){
    cache.begin();for(const d of inputs){let result;
     Object.is=(a,b)=>{comparisons++;return objectIs(a,b);};
     try{result=cache.getInto(d.id,d,'world',d.worldMatrix,scratch);}finally{Object.is=objectIs;}
     assert.deepEqual(result,prepare(d));result.fill(99);
    }cache.finish();assert.equal(cache.report().prepared,0);assert.equal(cache.report().reused,1152);hits+=cache.report().identityReused??0;
   }
   assert.equal(comparisons,name==='before'?1152*60*16:0);assert.equal(hits,name==='before'?0:1152*60);
   results.push({name,drawables:inputs.length,frames:60,comparisons,identityHits:hits});
  }return{results,originalMatrixOracle:true,copyIsolation:true};
 }},
 {id:'private-array-replacement-f64-signed-zero-kind-failures-and-recovery',run(){
  const cache=new StudioPresentationMatrixCache(prepare),old=new Old(prepare);let reads=0;
  const check=(d,kind='world')=>{const expected=old.getInto(d.id,d,kind,d.worldMatrix,new Float32Array(16));assert.deepEqual(cache.getInto(d.id,d,kind,d.worldMatrix,scratch),expected);reads++;};
  cache.begin();old.begin();const d=own(raw());check(d);check(d);assert.equal(cache.report().identityReused,1);
  const equal=own(raw());check(equal);assert.equal(cache.report().identityReused,1);check(equal);assert.equal(cache.report().identityReused,2);
  const tiny=raw();tiny.worldMatrix[12]+=1e-12;const tinyOwned=own(tiny),count=cache.report().prepared;check(tinyOwned);assert.equal(cache.report().prepared,count+1);
  const zero=raw();zero.worldMatrix[1]=-0;check(own(zero));check(d);check(d,'another-kind');assert.equal(cache.report().identityReused,2);
  const bads=[NaN,Infinity,1e40].map(n=>{const x=raw();x.worldMatrix[0]=n;return x;});
  const singular=raw();singular.worldMatrix[0]=singular.worldMatrix[1]=singular.worldMatrix[2]=0;bads.push(singular);
  for(const bad of bads){const p=own(bad);for(let attempt=0;attempt<2;attempt++){let error;try{old.getInto(p.id,p,'world',p.worldMatrix,scratch);}catch(e){error=e.message;}assert(error);assert.throws(()=>cache.getInto(p.id,p,'world',p.worldMatrix,scratch),e=>e.message===error);}}
  check(d);assert.throws(()=>cache.getInto(d.id,d,'world',d.worldMatrix,new Float32Array(15)),/STUDIO_MATRIX_OUTPUT_SHAPE/);
  const failed=new StudioPresentationMatrixCache(()=>{throw Error('EXPECTED_PREPARE_FAILURE');});for(let i=0;i<2;i++)assert.throws(()=>failed.getInto(d.id,d,'world',d.worldMatrix,scratch),/EXPECTED_PREPARE_FAILURE/);assert.equal(failed.report().entries,0);
  return{reads,invalidVariants:bads.length,repeatedRejections:bads.length*2,failedPreparationNotSeeded:true,distinctArraysCompared:true};
 }},
 {id:'unowned-mutable-frozen-and-accessor-lanes-never-establish-private-identity',run(){
  let getterReads=0;
  for(const mode of ['mutable','shallow-frozen','deep-frozen','getter']){
   const d=raw();if(mode==='getter'){let value=d.worldMatrix[12];Object.defineProperty(d.worldMatrix,12,{enumerable:true,get(){getterReads++;return value;},set(next){value=next;}});}
   if(mode==='deep-frozen')Object.freeze(d.worldMatrix);if(mode!=='mutable')Object.freeze(d);
   const cache=new StudioPresentationMatrixCache(prepare);cache.begin();for(let i=0;i<3;i++)assert.deepEqual(cache.getInto(d.id,d,'world',d.worldMatrix,scratch),prepare(d));
   if(mode!=='deep-frozen'){d.worldMatrix[12]+=2;assert.deepEqual(cache.getInto(d.id,d,'world',d.worldMatrix,scratch),prepare(d));assert.equal(cache.report().prepared,2);}
   assert.equal(cache.report().identityReused,0);
  }assert(getterReads>3);return{unownedModes:4,getterReads,noProvenanceFromFreeze:true};
 }},
 {id:'bounded-row-charge-removal-clear-independent-generation-and-uncached-overflow',run(){
  const cache=new StudioPresentationMatrixCache(prepare),d=own(raw());cache.begin();
  for(let i=0;i<4100;i++)cache.getInto('drawable:identity-'+i,d,'world',d.worldMatrix,scratch);
  assert.equal(cache.report().entries,4096);assert(cache.report().retainedBytesEstimate<=4*1024*1024);
  const prepared=cache.report().prepared;for(let i=0;i<2;i++)cache.getInto('drawable:identity-4099',d,'world',d.worldMatrix,scratch);assert.equal(cache.report().prepared,prepared+2);
  cache.finish();cache.begin();cache.getInto('drawable:identity-0',d,'world',d.worldMatrix,scratch);assert.equal(cache.report().identityReused,1);cache.finish();assert.equal(cache.report().entries,1);
  const old=new Old(prepare);old.begin();old.getInto('drawable:identity-0',d,'world',d.worldMatrix,scratch);assert.equal(cache.report().retainedBytesEstimate,old.report().retainedBytesEstimate+64);
  cache.clear();assert.equal(cache.report().retainedBytesEstimate,0);cache.begin();cache.getInto(d.id,d,'world',d.worldMatrix,scratch);assert.equal(cache.report().prepared,1);assert.equal(cache.report().identityReused,0);
  cache.begin();cache.finish();assert.equal(cache.report().entries,0);const next=new StudioPresentationMatrixCache(prepare);next.begin();next.getInto(d.id,d,'world',d.worldMatrix,scratch);assert.equal(next.report().identityReused,0);
  return{capacity:4096,additionalBytesPerRow:64,overflowReprepared:2,clearAndPrune:true,newGenerationIndependent:true};
 }}
],[...Object.keys(deps.metafile.inputs),...Object.keys(oracleBuild.metafile.inputs),contract,spec.before,row.snapshot,fixture],()=>[oldPath,oraclePath]);
