import assert from 'node:assert/strict';
import {validateSkinOutputSegment} from '../../studio/electron/renderer/skin-output-numeric-kernel.ts';
import {runEngineGate} from './evidence.ts';
// Independent preserved original loop: do not delegate oracle to production.
function original(output:Float32Array,start:number,end:number,morph:boolean,min:number[],max:number[]){
 for(let i=start;i<end;i+=16){
  if(output[i+7]!==1)throw Error('动画变形产生退化切线框架。');
  if(morph){
   for(let j=0;j<16;j++)if(!Number.isFinite(output[i+j]))throw Error('动画变形方向无效。');
   for(const offset of [4,8,12]){const x=output[i+offset],y=output[i+offset+1],z=output[i+offset+2];if(Math.abs(x*x+y*y+z*z-1)>1e-3)throw Error('动画变形方向无效。');}
   if(Math.abs(output[i+4]*output[i+8]+output[i+5]*output[i+9]+output[i+6]*output[i+10])>1e-3||Math.abs(output[i+11])!==1)throw Error('动画变形方向无效。');
  }
  for(let axis=0;axis<3;axis++){const value=output[i+axis];if(!Number.isFinite(value))throw Error('动画变形坐标无效。');min[axis]=Math.min(min[axis],value);max[axis]=Math.max(max[axis],value);}
 }
}
await runEngineGate('R15','r15-render-animation/1','skin-output-numeric-kernel','INTERNAL_NUMERIC_EQUIVALENCE_NOT_PARENT_PERFORMANCE',[
 {id:'full-original-numeric-validation-errors-and-unpublished-bound-mutation-order',run(){
  const data=new Float32Array(1536*16);for(let i=0;i<1536;i++){const at=i*16;data[at]=Math.sin(i);data[at+1]=i%2?-0:0;data[at+2]=i/100;for(const slot of [6,7,8,11,14])data[at+slot]=1;}
  let comparisons=0,rejections=0;
  const compare=(input:Float32Array,morph:boolean,start=0,end=input.length)=>{
   const a:[number,number,number]=[Infinity,Infinity,Infinity],b:[number,number,number]=[-Infinity,-Infinity,-Infinity],c=[...a],d=[...b];let errorA,errorB;
   try{validateSkinOutputSegment(input,start,end,morph,a,b);}catch(e){errorA=String(e);}
   try{original(input,start,end,morph,c,d);}catch(e){errorB=String(e);}
   assert.equal(errorA,errorB);assert.deepEqual(a,c);assert.deepEqual(b,d);comparisons++;if(errorA)rejections++;
  };
  for(const morph of [false,true]){compare(data,morph);compare(data,morph,16,32);compare(data,morph,32,32);
   for(const vertex of [0,17,1535])for(let lane=0;lane<16;lane++)for(const bad of [NaN,Infinity,-Infinity]){const input=data.slice();input[vertex*16+lane]=bad;compare(input,morph);}
   for(const [lane,bad]of [[7,0],[4,1],[8,0],[11,.5],[14,0],[15,NaN]]){const input=data.slice();input[17*16+lane]=bad;compare(input,morph);}
   const parallel=data.slice();parallel[17*16+4]=1;parallel[17*16+6]=0;compare(parallel,morph);
   const negative=data.slice();negative[11]=-1;compare(negative,morph);
  }
  assert(comparisons>=300);assert(rejections>=180);
  return{comparisons,rejections,originalThresholds:true,all16FieldsPoisoned:true,signedZeroAndPartialBoundsPreserved:true,retainedBytes:0,scope:'Independent original-loop numeric equivalence. Actual GPU, normal viewport and parent performance require separate evidence.'};
 }}
],['scripts/engine/check-r15-skin-output-numeric-kernel.ts','studio/electron/renderer/skin-output-numeric-kernel.ts','studio/electron/renderer/selected-skin-output-pool.ts','docs/design/R15-SKIN-OUTPUT-NUMERIC-KERNEL-CONTRACT.json'],()=>[]);
