import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';import {dirname,join} from 'node:path';
import {validateSkinOutputSegment} from '../../studio/electron/renderer/skin-output-numeric-kernel.ts';
import {runEngineGate,hashFile} from './evidence.ts';
const before='artifacts/engine-functional/R15/full-numeric-scalar-readback-before/run-TtX26H/result.json',b=JSON.parse(readFileSync(before,'utf8')),p='studio/electron/renderer/skin-output-numeric-kernel.ts';
assert.equal(b.status,'PASS');for(const k of ['failures','skips','changedInputs'])assert.deepEqual(b[k],[]);
const originalPath=join(dirname(before),b.sourceSnapshots[p]);assert.equal(hashFile(originalPath),b.hashes[p]);
const source=readFileSync(originalPath,'utf8'),body=source.slice(source.indexOf('max:[number,number,number]):void{')+'max:[number,number,number]):void{'.length).trim().replace(/}$/, '');
const original=new Function('output','start','end','morph','min','max',body) as typeof validateSkinOutputSegment;
await runEngineGate('R15','r15-render-animation/1','full-numeric-scalar-readback','FROZEN_ORIGINAL_FLOAT32_THRESHOLD_AND_FULL_FIELD_EQUIVALENCE',[{
 id:'exact-unit-and-orthogonality-float32-threshold-neighbours-finite-sentinel-partial-bounds',run(){
  const valid=()=>{const x=new Float32Array(16);for(const slot of [6,7,8,11,14])x[slot]=1;return x;};
  let cases=0,rejections=0;
  const compare=(input:Float32Array,morph=true,start=0,end=input.length)=>{
   const a:[number,number,number]=[Infinity,Infinity,Infinity],c:[number,number,number]=[Infinity,Infinity,Infinity],d:[number,number,number]=[-Infinity,-Infinity,-Infinity],e:[number,number,number]=[-Infinity,-Infinity,-Infinity];
   let actualError,originalError;try{validateSkinOutputSegment(input,start,end,morph,a,d);}catch(err){actualError=String(err);}
   try{original(input,start,end,morph,c,e);}catch(err){originalError=String(err);}
   assert.equal(actualError,originalError);assert.deepEqual(a,c);assert.deepEqual(d,e);cases++;if(actualError)rejections++;
  };
  for(const threshold of [Math.sqrt(1-1e-3),Math.sqrt(1+1e-3),1e-3,-1e-3]){
   const tmp=new Float32Array([threshold]),bits=new Uint32Array(tmp.buffer);
   const at=bits[0];
   for(let delta=-256;delta<=256;delta++){
    bits[0]=at+delta;
    for(const lane of [4,5,6,8,9,10,12,13,14]){
     const x=valid();if(lane<7)x.fill(0,4,7);else if(lane<11)x.fill(0,8,11);else x.fill(0,12,15);x[lane]=tmp[0];compare(x);
    }
    const x=valid();x[10]=tmp[0];compare(x); // n.t boundary while both lengths stay near one
   }
  }
  for(const morph of [false,true])for(let lane=0;lane<16;lane++)for(const v of [NaN,Infinity,-Infinity,0,-0,3.4028234663852886e38]){
   const x=new Float32Array(48);x.set(valid(),0);x.set(valid(),16);x.set(valid(),32);x[16+lane]=v;compare(x,morph);
  }
  for(const start of [0,16,32])for(const end of [16,32,48]){
   const x=new Float32Array(48);for(let i=0;i<48;i+=16)x.set(valid(),i);compare(x,true,start,end);
  }
  assert(cases>20000);assert(rejections>10000);
  return{cases,rejections,originalSourceHash:b.hashes[p],all16Lanes:true,thresholdRadiusBits:256,partialBoundsMutationIdentical:true};
 }
}],['scripts/engine/check-r15-full-numeric-scalar-readback.ts','docs/design/R15-FULL-NUMERIC-SCALAR-READBACK-CONTRACT.json',p,before,originalPath]);
