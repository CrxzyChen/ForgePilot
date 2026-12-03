import assert from'node:assert/strict';import{readFileSync}from'node:fs';import{dirname,join}from'node:path';
import{exactPresentationNumericLanes}from'../../studio/electron/renderer/studio-presentation-numeric-cache.ts';
import{runEngineGate,hashFile}from'./evidence.ts';
const before='artifacts/engine-functional/R15/exact-numeric-lane-dispatch-before/run-owod8F/result.json',p='studio/electron/renderer/studio-presentation-numeric-cache.ts',b=JSON.parse(readFileSync(before,'utf8')),originalPath=join(dirname(before),b.sourceSnapshots[p]);
assert.equal(b.status,'PASS');for(const k of['failures','skips','changedInputs'])assert.deepEqual(b[k],[]);assert.equal(hashFile(originalPath),b.hashes[p]);
const originalSource=readFileSync(originalPath,'utf8'),body=originalSource.match(/const equal=\(a:readonly unknown\[\],b:ArrayLike<unknown>\)=>\{([\s\S]*?)\};/)![1];
const original=new Function('a','b',body)as typeof exactPresentationNumericLanes;
await runEngineGate('R15','r15-render-animation/1','exact-numeric-lane-dispatch','FROZEN_ORIGINAL_EXACT_LANE_COMPARISON_NOT_PARENT_PERFORMANCE',[{id:'three-sixteen-other-lengths-every-late-f64-change-nonfinite-signed-zero-and-shape',run(){
 let seed=1501,cases=0;const random=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return(seed/2**32-.5)*20;};
 const compare=(a:readonly unknown[],b:ArrayLike<unknown>)=>{assert.equal(exactPresentationNumericLanes(a,b),original(a,b));cases++;};
 for(let sample=0;sample<1000;sample++)for(const size of[0,1,3,9,16,17]){
  const a=Array.from({length:size},random);compare(a,[...a]);compare(a,new Float32Array(a));compare(a,new Float64Array(a));
  for(let lane=0;lane<size;lane++)for(const value of[a[lane]+1e-12,0,-0,NaN,Infinity,-Infinity,undefined,'0']){
   const changed:unknown[]=[...a];changed[lane]=value;compare(a,changed);compare(changed,[...changed]);
  }
 }
 for(const size of[3,16]){const sparse=new Array(size);compare(sparse,[...sparse]);compare(sparse,new Float32Array(size));
  for(const other of[[],[0],new Array(size-1),new Array(size+1),{length:size},{length:'16'},{length:undefined}])compare(sparse,other as ArrayLike<unknown>);
 }
 assert(cases>500000);return{cases,seed:1501,allLateLanes:true,rawF64:true,originalObjectIsSemantics:true,storageAndCapacityUnchanged:true};
}}],['scripts/engine/check-r15-exact-numeric-lane-dispatch.ts','docs/design/R15-EXACT-NUMERIC-LANE-DISPATCH-CONTRACT.json',p,before,originalPath]);
