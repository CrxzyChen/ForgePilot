import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';import {pathToFileURL} from 'node:url';
import {conservativeFrustumVisible} from '../../studio/engine-math/conservative-frustum.ts';
import {runEngineGate,hashFile} from './evidence.ts';
const before='artifacts/engine-functional/R15/presentation-scalar-loops-before/run-MwFN8r/result.json',baseline=JSON.parse(readFileSync(before,'utf8'));
assert.equal(baseline.status,'PASS');for(const k of ['failures','skips','changedInputs'])assert.deepEqual(baseline[k],[]);
for(const[p,h]of Object.entries(baseline.artifactHashes))assert.equal(hashFile(p),h,p);
const originalPath=baseline.cases[0].details.original,{conservativeFrustumVisible:original}=await import(pathToFileURL(originalPath).href) as typeof import('../../studio/engine-math/conservative-frustum.ts');
await runEngineGate('R15','r15-render-animation/1','presentation-scalar-loops','FROZEN_ORIGINAL_EIGHT_CORNER_ALGORITHM_EQUIVALENCE_NOT_PARENT_PERFORMANCE',[
 {id:'scalar-eight-corner-full-admission-original-errors-depth-outline-thresholds-and-overflow',run(){
  let seed=1501,cases=0,rejected=0;const random=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
  const compare=(bounds:{min:number[];max:number[]},matrix:number[]|Float32Array,depth:'zero-to-one'|'minus-one-to-one',outline=0)=>{let a,b,ea,eb;try{a=conservativeFrustumVisible(bounds,matrix,depth,outline);}catch(e){ea=String(e);}try{b=original(bounds,matrix,depth,outline);}catch(e){eb=String(e);}assert.equal(a,b);assert.equal(ea,eb);cases++;if(ea)rejected++;};
  const unit={min:[-.5,-.5,-.5],max:[.5,.5,.5]},identity=[1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1];
  for(let i=0;i<10000;i++){const min=Array.from({length:3},()=>random()*20-10),max=min.map(v=>v+random()*4),matrix=Array.from({length:16},()=>random()*4-2);for(const depth of ['zero-to-one','minus-one-to-one'] as const)compare({min,max},i%2?matrix:new Float32Array(matrix),depth,i%3?0:random());}
  for(const depth of ['zero-to-one','minus-one-to-one'] as const){
   for(let lane=0;lane<16;lane++)for(const bad of [NaN,Infinity,-Infinity,Number.MAX_VALUE,-Number.MAX_VALUE,-0]){const matrix=[...identity];matrix[lane]=bad;compare(unit,matrix,depth);}
   for(const name of ['min','max'] as const)for(let axis=0;axis<3;axis++)for(const bad of [NaN,Infinity,-Infinity,Number.MAX_VALUE,-Number.MAX_VALUE,-0]){const bounds=structuredClone(unit);bounds[name][axis]=bad;compare(bounds,identity,depth);}
   for(const delta of [-.00002,-.00001,-1e-12,-0,0,1e-12,.00001,.00002])for(let plane=0;plane<6;plane++){const matrix=[...identity];matrix[12+Math.floor(plane/2)]=(plane%2?-1:1)*(1.5+delta);compare(unit,matrix,depth);}
   for(const bad of [-1,NaN,Infinity,Number.MAX_VALUE])compare(unit,identity,depth,bad);
   compare({min:[0,0],max:[1,1,1]},identity,depth);compare(unit,identity.slice(1),depth);
   const sparse=new Array<number>(16);compare(unit,sparse,depth);
   const bounds=structuredClone(unit);delete bounds.min[0];compare(bounds,identity,depth);
  }
  assert(cases>20000);assert(rejected>90);
  return{cases,rejected,seed:1501,originalSource:originalPath,noEarlyVisibleReturn:true,retainedBytes:0,scope:'Exact frozen original algorithm/result/error comparison; cache and normal actual GPU/presentation checks separate. No parent performance acceptance.'};
 }}
],['scripts/engine/check-r15-presentation-scalar-loops.ts','docs/design/R15-PRESENTATION-SCALAR-LOOPS-CONTRACT.json','studio/engine-math/conservative-frustum.ts','studio/electron/renderer/studio-presentation-numeric-cache.ts',before,originalPath]);
