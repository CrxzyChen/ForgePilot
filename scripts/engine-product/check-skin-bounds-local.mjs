import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
// Rejected prototype retained for reproducibility; production was restored.
import {validateSkinOutputSegment as current} from '../../artifacts/engine-product/N08/skin-bounds-local-rejected.ts';
import {hashFile,runEngineGate} from '../engine/evidence.ts';
const contract='docs/development/contracts/N08-SKIN-BOUNDS-LOCAL.json',spec=JSON.parse(readFileSync(contract,'utf8'));
const before=JSON.parse(readFileSync(spec.before,'utf8'));assert.equal(hashFile(before.snapshot),before.sha256);
const original=(await import(pathToFileURL(resolve(before.snapshot)).href)).validateSkinOutputSegment;
let seed=0x1801;
function data(vertices){const a=new Float32Array(vertices*16);for(let i=0;i<vertices;i++){
 for(let axis=0;axis<3;axis++){seed=(Math.imul(seed,1664525)+1013904223)>>>0;a[i*16+axis]=i%31===0?-0:(seed/4294967296-.5)*100;}
 for(const slot of [6,7,8,11,14])a[i*16+slot]=1;
 }return a;}
const quantile=rows=>{const sorted=rows.toSorted((a,b)=>a-b);return{count:rows.length,min:sorted[0],p50:sorted[Math.ceil(sorted.length*.5)-1],p95:sorted[Math.ceil(sorted.length*.95)-1],max:sorted.at(-1)};};
await runEngineGate('N08','engine-product-development/1','skin-bounds-local','EXACT_NUMERIC_BOUNDS_AND_ISOLATED_WORK_DIAGNOSTIC_NOT_FRAME_QUALIFICATION',[
 {id:'current-frozen-kernel-matches-poison-partial-bounds-signed-zero-alias-and-segments',run(){
  let comparisons=0,rejections=0;
  const compare=(a,start,end,morph,aliased,initial)=>{
   const saved=Buffer.from(a.buffer.slice(0));const aMin=[...initial],bMin=[...initial],aMax=aliased?aMin:initial.map(v=>-v),bMax=aliased?bMin:initial.map(v=>-v);
   let actualError,expectedError;try{current(a,start,end,morph,aMin,aMax);}catch(e){actualError=String(e);}
   try{original(a,start,end,morph,bMin,bMax);}catch(e){expectedError=String(e);}
   assert.equal(actualError,expectedError);assert.deepEqual(aMin,bMin);assert.deepEqual(aMax,bMax);assert.deepEqual(Buffer.from(a.buffer),saved);comparisons++;if(actualError)rejections++;
  };
  for(const vertices of [1,3,17,384])for(const aliased of [false,true])for(const morph of [false,true]){
   const a=data(vertices);for(const initial of [[Infinity,Infinity,Infinity],[0,-0,0],[-50,50,NaN]]){
    for(const[start,end]of [[0,a.length],[16,a.length],[a.length,a.length],[16,0]])compare(a,start,end,morph,aliased,initial);
    for(let lane=0;lane<16;lane++)for(const bad of [NaN,Infinity,-Infinity,-0]){
     const poison=a.slice();poison[(vertices-1)*16+lane]=bad;compare(poison,0,poison.length,morph,aliased,initial);
    }
   }
  }
  assert(comparisons>3000&&rejections>1000);return{comparisons,rejections,alias:true,inputUnchanged:true,partialBoundsIdentical:true};
 }},
 {id:'paired-128output-3MiB-kernel-diagnostic-keeps-raw-samples-no-speed-qualification',run(){
  const a=data(128*384),bounds=[Infinity,Infinity,Infinity],maximum=[-Infinity,-Infinity,-Infinity];
  const run=fn=>{for(let row=0;row<128;row++){bounds.fill(Infinity);maximum.fill(-Infinity);fn(a,row*384*16,(row+1)*384*16,true,bounds,maximum);}return bounds[0]+maximum[0];};
  for(let i=0;i<50;i++){assert.equal(run(current),run(original));}
  const samples=[];for(let i=0;i<30;i++){
   const values={};for(const[name,fn]of i%2?[['current',current],['original',original]]:[['original',original],['current',current]]){
    const start=performance.now();let sum=0;for(let n=0;n<8;n++)sum+=run(fn);values[name]={millisecondsPerBatch:(performance.now()-start)/8,sum};
   }assert.equal(values.current.sum,values.original.sum);samples.push(values);
  }
  return{bytes:a.byteLength,outputs:128,vertices:49152,warmPairs:50,samples,
   originalMilliseconds:quantile(samples.map(r=>r.original.millisecondsPerBatch)),currentMilliseconds:quantile(samples.map(r=>r.current.millisecondsPerBatch)),qualification:'NOT_RUN'};
 }},
 {id:'successful-private-bound-stores-fall-to-six-per-segment-empty-range-no-touch',run(){
  const a=data(128*384),counts={};
  for(const[name,fn]of [['original',original],['current',current]]){
   let writes=0;const bounds=()=>new Proxy([Infinity,Infinity,Infinity],{set(target,key,value){writes++;return Reflect.set(target,key,value);}});
   for(let row=0;row<128;row++){const lo=bounds(),hi=bounds();hi[0]=hi[1]=hi[2]=-Infinity;writes-=3;fn(a,row*384*16,(row+1)*384*16,true,lo,hi);}
   counts[name]=writes;
  }
  assert.equal(counts.original,294912);assert.equal(counts.current,768);
  const untouchable=new Proxy([],{get(){throw Error('empty-read');},set(){throw Error('empty-write');}});current(a,16,16,true,untouchable,untouchable);current(a,16,0,false,untouchable,untouchable);
  return{boundWrites:counts,verticesStillValidated:49152,emptyRangeUntouched:true};
 }},
],['scripts/engine-product/check-skin-bounds-local.mjs','artifacts/engine-product/N08/skin-bounds-local-rejected.ts',contract,spec.before,before.snapshot]);
