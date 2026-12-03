import assert from 'node:assert/strict';
import {primitiveGroupSerialization,shadowGroupSerialization} from '../../studio/electron/renderer/primitive-group-serialization.ts';
import {runEngineGate} from './evidence.ts';
const original=(values:unknown[])=>JSON.stringify(values,(_,v)=>Object.is(v,-0)?{negativeZero:true}:v);
const result=(fn:()=>unknown)=>{try{return {value:fn()};}catch(e){return {error:(e as Error).name};}};
await runEngineGate('R15','r15-render-animation/1','primitive-group-serialization','EXACT_ORIGINAL_GROUP_KEY_BYTES_NOT_PARENT_PERFORMANCE',[{
 id:'original-main-shadow-scalar-key-bytes-signed-zero-material-order-fallback-and-exceptions',run(){
  let seed=1501;const random=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/2**32;};
  let comparisons=0;
  const main=(a:unknown,t:unknown,m:unknown,r:unknown,mirror:boolean)=>{
   assert.deepEqual(result(()=>primitiveGroupSerialization(a,t,m,r,mirror)),result(()=>original([a,t,m,r,mirror])));comparisons++;};
  const shadow=(values:[unknown,unknown,unknown,unknown,unknown,unknown,unknown])=>{
   assert.deepEqual(result(()=>shadowGroupSerialization(...values)),result(()=>original(values)));comparisons++;};
  const material={mode:'pbr',alpha:'opaque',cutoff:0,metallic:0,roughness:.5,doubleSided:false};
  for(let i=0;i<12000;i++){
   const m={...material,mode:i%2?'pbr':'toon',cutoff:random(),metallic:random(),roughness:random(),doubleSided:Boolean(i%2)};
   const ordered=i%2?Object.fromEntries(Object.entries(m).reverse()):m;
   main(null,null,ordered,random(),Boolean(i%2));
   shadow([i,i%3,i%37,random(),-1,Boolean(i%2),Boolean(i%3)]);
  }
  for(const value of [0,-0,NaN,Infinity,-Infinity,undefined,null,'x',true,false,BigInt(1),Symbol('x'),()=>0,{}]){
   main(null,null,null,value,false);shadow([0,1,3,value,-1,false,true]);
   for(const field of ['mode','alpha','cutoff','metallic','roughness','doubleSided']){
    main(null,null,{...material,[field]:value},.5,true);
   }
  }
  const texture={id:'image:one',kind:'image',sourceHash:'a'.repeat(64),projectPath:'textures/one.png'};
  for(let i=0;i<12000;i++){
   const asset={id:'mesh:one',kind:'mesh',sourceHash:'a'.repeat(64),projectPath:'models/one.obj',...(i%2?{derivedHash:'b'.repeat(64),variant:'triangles'}:{})};
   const image=i%3?null:Object.fromEntries(Object.entries(texture).reverse());
   const m={...material,cutoff:i%2?-0:0,metallic:random(),roughness:random()};
   main(Object.fromEntries(i%2?Object.entries(asset).reverse():Object.entries(asset)),image,m,random(),Boolean(i%2));
  }
  for(const extra of [
   {...texture,extra:-0},{...texture,extra:{nested:-0}},
   {...texture,toJSON(){return {value:-0};}},
   Object.fromEntries(Array.from({length:17},(_,i)=>['field'+i,i])),
   Object.defineProperty({...texture},'sourceHash',{enumerable:true,get(){return 'b'.repeat(64);}})
  ])main(extra,extra,material,0,false);
  main({id:'model:one',kind:'model',sourceHash:'a'.repeat(64),projectPath:'models/one.obj'},texture,{...material,normalTexture:texture},.5,true);
  for(const extra of [{...material,extra:-0},{...material,extra:{lane:-0}},{...material,toJSON(){return {lane:-0};}},Object.assign(Object.create(null),material)]){
   main(null,null,extra,0,false);
  }
  const circular:any={...material};circular.self=circular;main(null,null,circular,0,false);
  let accessed=0;
  const getter=()=>Object.defineProperty({...material},'roughness',{enumerable:true,get(){accessed++;return -.0;}});
  const left=getter();assert.equal(primitiveGroupSerialization(null,null,left,0,false),original([null,null,getter(),0,false]));assert.equal(accessed,2);comparisons++;
  return {comparisons,seed:1501,originalByteEquality:true,lateSignedZero:true,originalExceptions:true,noRetainedState:true};
 }
}],['scripts/engine/check-r15-primitive-group-serialization.ts','docs/design/R15-PRIMITIVE-GROUP-SERIALIZATION-CONTRACT.json','docs/design/R15-FLAT-RECORD-GROUP-SERIALIZATION-CONTRACT.json','studio/electron/renderer/primitive-group-serialization.ts','studio/electron/renderer/webgl3d-renderer.ts','studio/electron/renderer/model-shadow-pass.ts']);
