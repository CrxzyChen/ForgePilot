import assert from 'node:assert/strict';
import {projectClippedBounds,projectClippedBoxEdges} from '../../studio/electron/renderer/project-clipped-bounds.ts';
import {runEngineGate} from './evidence.ts';
// Preserve the original rectangle oracle over the unchanged edge algorithm.
function original(corners:number[][],width:number,height:number){
 const points=projectClippedBoxEdges(corners,width,height).flat();if(!points.length)return null;
 const xs=points.map(p=>p[0]),ys=points.map(p=>p[1]);
 const result={left:Math.max(0,Math.min(...xs)),top:Math.max(0,Math.min(...ys)),right:Math.min(width,Math.max(...xs)),bottom:Math.min(height,Math.max(...ys))};
 return result.left<result.right&&result.top<result.bottom?result:null;
}
await runEngineGate('R15','r15-render-animation/1','clipped-bounds-allocation','PURE_ORIGINAL_RECTANGLE_EQUIVALENCE_NOT_PARENT_PERFORMANCE',[
 {id:'unchanged-clipped-edge-oracle-versus-direct-rectangle-allocation',run(){
  let seed=1501,cases=0;const random=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
  const compare=(corners:number[][],width=1280,height=720)=>{const prior=corners.map(p=>[...p]);assert.deepEqual(projectClippedBounds(corners,width,height),original(corners,width,height));assert.deepEqual(corners,prior);cases++;};
  for(let i=0;i<10000;i++){
   const m=Array.from({length:16},()=>random()*8-4),perspective=i%2===0;
   const corners=Array.from({length:8},(_,corner)=>{const x=corner&1?.5:-.5,y=corner&2?.5:-.5,z=corner&4?.5:-.5;
    return Array.from({length:4},(_,axis)=>axis===3&&!perspective?1:m[axis]*x+m[4+axis]*y+m[8+axis]*z+m[12+axis]);});
   compare(corners,i%3?1280:1,i%5?720:1);
  }
  const box=Array.from({length:8},(_,i)=>[i&1?.5:-.5,i&2?.5:-.5,i&4?.5:-.5,1]);
  for(let corner=0;corner<8;corner++)for(let lane=0;lane<4;lane++)for(const value of [NaN,Infinity,-Infinity,Number.MAX_VALUE,-Number.MAX_VALUE,Number.MIN_VALUE,-0,0,1e-12,-1e-12]){const input=box.map(p=>[...p]);input[corner][lane]=value;compare(input);}
  for(const width of [0,-1,NaN,Infinity,Number.MAX_VALUE])for(const height of [0,-1,720,NaN,Number.MAX_VALUE])compare(box,width,height);
  compare(box.slice(1));compare([...box,[0,0,0,1]]);compare(box.map(p=>p.slice(1)));
  assert.equal(cases,10348);
  return{cases,seed:1501,originalEdgeAlgorithmUnchanged:true,callerMutation:false,retainedBytes:0,scope:'Independent original edge/materialized-rectangle oracle; no GPU/reference/input or performance qualification.'};
 }}
],['scripts/engine/check-r15-clipped-bounds-allocation.ts','studio/electron/renderer/project-clipped-bounds.ts','docs/design/R15-CLIPPED-BOUNDS-ALLOCATION-CONTRACT.json'],()=>[]);
