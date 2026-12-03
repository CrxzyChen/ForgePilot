import assert from 'node:assert/strict';
import {createShadowDepthReuseObserver} from './shadow-depth-reuse-observer.ts';
import {runEngineGate} from '../engine/evidence.ts';
const identity=[1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1];
const fixture=()=>({buffer:{},deformedBuffer:{},diagnosticDepthVersion:Object.freeze({}),deformedByteOffset:0,
 count:3,vertexStride:44,texture:{},alpha:1,cutoff:-1,doubleSided:false,matrix:[...identity]});
await runEngineGate('N08','engine-product-development/1','shadow-depth-reuse-observer','DIAGNOSTIC_SIGNATURE_AND_BOUNDS_ONLY',[
 {id:'exact-ordered-content-signature-invalidates-every-observed-field',run(){
  const row=fixture(),pairs=[['buffer',{}],['deformedBuffer',{}],['diagnosticDepthVersion',Object.freeze({})],
   ['deformedByteOffset',64],['count',6],['vertexStride',24],['texture',{}],['alpha',.5],['cutoff',.5],['doubleSided',true]];
  let controls=0;
  for(const[field,value]of pairs){const observer=createShadowDepthReuseObserver();observer.begin();observer.add(identity,[row]);observer.add(identity,[{...row,matrix:[...identity]}]);observer.add(identity,[{...row,[field]:value}]);const r=observer.report();assert.equal(r.equalFrames,1);assert.equal(r.comparisons,2);assert.equal(Object.values(r.changes).reduce((a,b)=>a+b,0),1);controls++;}
  for(let i=0;i<16;i++){const observer=createShadowDepthReuseObserver();observer.begin();observer.add(identity,[row]);const matrix=[...identity];matrix[i]=matrix[i]===0?-0:matrix[i]+.1;observer.add(identity,[{...row,matrix}]);assert.equal(observer.report().changes['model-matrix'],1);controls++;}
  const observer=createShadowDepthReuseObserver();observer.begin();observer.add(identity,[row]);const light=[...identity];light[0]=2;observer.add(light,[row]);observer.add(light,[]);const r=observer.report();assert.deepEqual(r.changes,{'light-matrix':1,'caster-count':1});assert.equal(r.retainedFrames,1);
  const ordered=createShadowDepthReuseObserver(),other=fixture();ordered.begin();ordered.add(identity,[row,other]);ordered.add(identity,[other,row]);const order=ordered.report();assert.equal(order.equalFrames,0);assert.equal(order.comparisons,1);assert.equal(order.changes.buffer,1);
  return{fieldControls:controls+3};
 }},
 {id:'diagnostic-capacity-invalid-values-missing-version-and-stop',run(){
  const row=fixture();let rejected=0;
  for(const invalid of [{...row,diagnosticDepthVersion:undefined},{...row,diagnosticDepthVersion:{}},{...row,count:Infinity},{...row,matrix:identity.slice(1)}]){const observer=createShadowDepthReuseObserver();observer.begin();assert.throws(()=>observer.add(identity,[invalid]));rejected++;}
  const observer=createShadowDepthReuseObserver();observer.begin();assert.throws(()=>observer.begin());assert.throws(()=>observer.add(identity,Array(4097).fill(row)));observer.add(identity,Array(4096).fill(row));const r=observer.report();assert(r.retainedBytesEstimate<r.boundBytes);assert.equal(r.maximumCasters,4096);observer.add(identity,[]);assert.equal(observer.report().frames,1);
  const capped=createShadowDepthReuseObserver();capped.begin();for(let i=0;i<8192;i++)capped.add(identity,[]);assert.throws(()=>capped.add(identity,[]));assert.equal(capped.report().frames,8192);
  return{rejected:rejected+3,largestRetainedBytes:r.retainedBytesEstimate,retainedFrames:1};
 }},
],['scripts/engine-product/check-shadow-depth-reuse-observer.mjs','scripts/engine-product/shadow-depth-reuse-observer.ts','docs/development/contracts/N08-SHADOW-DEPTH-REUSE-CENSUS.json']);
