import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {build} from 'esbuild';
import {shadowCasterMatrix} from '../../studio/electron/renderer/shadow-caster-matrix.ts';
import {StudioPresentationMatrixCache,isPrivatePresentationMatrix} from '../../studio/electron/renderer/studio-presentation-numeric-cache.ts';
import {createRuntimeRenderPayloadOwner} from '../../studio/workspace/native-runtime-publication.ts';
import {runEngineGate} from '../engine/evidence.ts';
const contract='docs/development/contracts/N08-SHADOW-MATRIX-BORROW.json';
const fixture='artifacts/engine-product/N08/studio-engine-profile-prepared-gKB8A4/capture-h6z97a/result.json';
const raw=JSON.parse(readFileSync(fixture,'utf8')).initial.renderSnapshot.payload.drawables.filter(d=>d.space==='3d'&&d.worldMatrix?.length===16);
assert.equal(raw.length,1152);
const own=value=>createRuntimeRenderPayloadOwner('message-port-transfer/1')(value),prepare=d=>Float32Array.from(d.worldMatrix);
const deps=await build({entryPoints:[import.meta.filename],bundle:true,platform:'node',format:'esm',packages:'external',write:false,metafile:true,logLevel:'silent'});
await runEngineGate('N08','engine-product-development/1','shadow-matrix-borrow','PRIVATE_SYNC_MATRIX_BORROW_WORK_AND_ISOLATION_NOT_FRAME_QUALIFICATION',[
 {id:'actual-mixed-caster-lanes-and-copy-count',run(){
  const input=own(structuredClone(raw)),cache=new StudioPresentationMatrixCache(prepare),scratch=new Float32Array(16);cache.begin();
  const matrices=input.map(d=>cache.borrowPrivate(d.id,d,'world',d.worldMatrix,scratch));assert(matrices.every(isPrivatePresentationMatrix));
  let fields=0,copies=0;for(let frame=0;frame<60;frame++)for(const m of matrices){const old=Array.from(m),current=shadowCasterMatrix(m);assert.equal(current,m);if(current!==m)copies++;for(let i=0;i<16;i++){assert(Object.is(old[i],current[i]));fields++;}}
  const measure=fn=>{const start=performance.now();let sum=0;for(let frame=0;frame<16;frame++)for(const matrix of matrices)sum+=fn(matrix)[12];return{ms:(performance.now()-start)/16,sum};};
  const original=m=>Array.from(m);for(let i=0;i<5;i++){measure(original);measure(shadowCasterMatrix);}const samples=[];
  for(let i=0;i<30;i++){const pair={order:i%2?['current','original']:['original','current']};for(const name of pair.order)pair[name]=measure(name==='current'?shadowCasterMatrix:original);assert.equal(pair.current.sum,pair.original.sum);samples.push(pair);}
  const stats=name=>{const a=samples.map(s=>s[name].ms).sort((a,b)=>a-b);return{p50:a[14],p95:a[28],min:a[0],max:a.at(-1)};};
  return{drawables:1152,frames:60,fields,oldArrays:69120,currentArrays:copies,avoidedLaneCopies:1105920,originalMs:stats('original'),currentMs:stats('current'),samples,retainedBytes:cache.report().retainedBytesEstimate,qualification:'NOT_RUN'};
 }},
 {id:'unproven-scratch-overflow-generation-and-invalid-values-preserved',run(){
  const cache=new StudioPresentationMatrixCache(prepare),scratch=new Float32Array(16),input=own(structuredClone(raw[0]));cache.begin();
  const m=cache.borrowPrivate(input.id,input,'world',input.worldMatrix,scratch),borrowed=shadowCasterMatrix(m);assert.equal(borrowed,m);const expected=Array.from(m);
  for(const source of [scratch,new Float32Array(m),new Float64Array(m),Object.freeze(Array.from(m))]){const copy=shadowCasterMatrix(source);assert.notEqual(copy,source);assert.deepEqual(copy,Array.from(source));}
  scratch.set(m);const detached=shadowCasterMatrix(scratch);scratch.fill(97);assert.deepEqual(detached,expected);assert.deepEqual(Array.from(borrowed),expected);
  const generic=structuredClone(raw[0]);cache.borrowPrivate(generic.id,generic,'world',generic.worldMatrix,scratch);assert(!isPrivatePresentationMatrix(scratch));assert.notEqual(shadowCasterMatrix(scratch),scratch);
  cache.clear();assert.deepEqual(Array.from(borrowed),expected);
  const changed=own({...structuredClone(raw[0]),worldMatrix:raw[0].worldMatrix.map((v,i)=>i===12?v+1:v)});cache.begin();const changedMatrix=cache.borrowPrivate(changed.id,changed,'world',changed.worldMatrix,scratch);assert.notEqual(changedMatrix,m);assert.deepEqual(Array.from(borrowed),expected);
  cache.clear();cache.begin();let overflow;for(let i=0;i<4100;i++){const row=own({...structuredClone(raw[0]),id:'overflow:'+i});overflow=cache.borrowPrivate(row.id,row,'world',row.worldMatrix,scratch);}
  assert.equal(cache.report().entries,4096);assert(!isPrivatePresentationMatrix(overflow));const overflowCopy=shadowCasterMatrix(overflow);assert.notEqual(overflowCopy,overflow);overflow.fill(83);assert.deepEqual(overflowCopy,expected);
  const poison=new Float32Array([NaN,Infinity,-Infinity,-0]);const poisonCopy=shadowCasterMatrix(poison);assert.equal(poisonCopy.length,4);poisonCopy.forEach((v,i)=>assert(Object.is(v,poison[i])));
  return{unprovenCopied:true,scratchDetached:true,oldGenerationValid:true,overflowCopied:true,overflowInputs:4,invalidValuesNotHidden:true,retainedBytes:cache.report().retainedBytesEstimate};
 }}
],[...Object.keys(deps.metafile.inputs),contract,fixture]);
