import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {validateSkinOutputSegment as current} from '../../studio/electron/renderer/skin-output-numeric-kernel.ts';
import {hashFile,runEngineGate} from '../engine/evidence.ts';
const contract='docs/development/contracts/N08-FLOAT32-FINITE-SUM.json',spec=JSON.parse(readFileSync(contract,'utf8'));
assert.equal(hashFile(spec.snapshot),spec.sha256);
const original=(await import(pathToFileURL(resolve(spec.snapshot)).href)).validateSkinOutputSegment;
let seed=0x1802;
function data(vertices){const a=new Float32Array(vertices*16);for(let i=0;i<vertices;i++){
  for(let axis=0;axis<3;axis++){seed=(Math.imul(seed,1664525)+1013904223)>>>0;a[i*16+axis]=i%31===0?-0:(seed/4294967296-.5)*100;}
  for(const slot of [6,7,8,11,14])a[i*16+slot]=1;
}return a;}
const stats=values=>{const a=values.toSorted((x,y)=>x-y);return{count:a.length,p50:a[Math.ceil(a.length*.5)-1],p95:a[Math.ceil(a.length*.95)-1],max:a.at(-1)};};
await runEngineGate('N08','engine-product-development/1','float32-finite-sum','ALL_FLOAT32_LANES_EQUIVALENT_AND_PAIRED_CPU_DIAGNOSTIC_NOT_QUALIFICATION',[
 {id:'all-lane-poison-extremes-alias-ranges-and-partial-bounds-match-original',run(){
  let comparisons=0,rejections=0;
  const compare=(a,start=0,end=a.length,morph=true,aliased=false)=>{
    const before=Buffer.from(a.buffer.slice(0)),lo=[Infinity,Infinity,Infinity],refLo=[Infinity,Infinity,Infinity],hi=aliased?lo:[-Infinity,-Infinity,-Infinity],refHi=aliased?refLo:[-Infinity,-Infinity,-Infinity];
    let error,refError;try{current(a,start,end,morph,lo,hi);}catch(e){error=String(e);}
    try{original(a,start,end,morph,refLo,refHi);}catch(e){refError=String(e);}
    assert.equal(error,refError);assert.deepEqual(lo,refLo);assert.deepEqual(hi,refHi);assert.deepEqual(Buffer.from(a.buffer),before);comparisons++;if(error)rejections++;
  };
  const max=3.4028234663852886e38,sub=1.401298464324817e-45;
  for(const morph of [false,true])for(const alias of [false,true])for(const vertices of [1,3,17]){
    const a=data(vertices);compare(a,0,a.length,morph,alias);
    for(let lane=0;lane<16;lane++)for(const bad of [NaN,Infinity,-Infinity,0,-0,max,-max,sub,-sub]){
      const poisoned=a.slice();poisoned[(vertices-1)*16+lane]=bad;compare(poisoned,0,a.length,morph,alias);
    }
    for(let first=0;first<16;first++)for(let second=first+1;second<16;second++){
      const mixed=a.slice();mixed[(vertices-1)*16+first]=Infinity;mixed[(vertices-1)*16+second]=-Infinity;compare(mixed,0,a.length,morph,alias);
    }
    compare(a,16,a.length,morph,alias);compare(a,a.length,a.length,morph,alias);
  }
  for(const value of [max,-max,sub,-sub]){
    const a=data(3);for(let i=0;i<a.length;i+=16)for(const lane of [0,1,2,3,15])a[i+lane]=value;
    compare(a);a[1]=-value;compare(a);
  }
  assert(comparisons>3000&&rejections>1000);return{comparisons,rejections,all16Lanes:true,mixedInfinityPairs:true,partialBoundsIdentical:true};
 }},
 {id:'paired-representative128output-batches-keep-raw-timing-no-qualification',run(){
   const a=data(128*384),lo=[Infinity,Infinity,Infinity],hi=[-Infinity,-Infinity,-Infinity];
   const run=fn=>{for(let row=0;row<128;row++){lo.fill(Infinity);hi.fill(-Infinity);fn(a,row*384*16,(row+1)*384*16,true,lo,hi);}return lo[0]+hi[0];};
   for(let i=0;i<50;i++)assert.equal(run(original),run(current));
   const samples=[];for(let i=0;i<40;i++){
     const row={};for(const[name,fn]of i%2?[['current',current],['original',original]]:[['original',original],['current',current]]){
       const at=performance.now();let checksum=0;for(let n=0;n<8;n++)checksum+=run(fn);row[name]={ms:(performance.now()-at)/8,checksum};
     }assert.equal(row.current.checksum,row.original.checksum);samples.push(row);
   }
   return{bytes:a.byteLength,outputs:128,vertices:49152,warmPairs:50,samples,original:stats(samples.map(r=>r.original.ms)),current:stats(samples.map(r=>r.current.ms)),qualification:'NOT_RUN'};
 }},
],[import.meta.filename,contract,spec.source,spec.snapshot]);
