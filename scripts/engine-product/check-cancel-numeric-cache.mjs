/** Isolated cancellation cache candidate; exact values, lifetime and budget checks. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {transform} from 'esbuild';
import * as Original from '../../studio/electron/renderer/studio-presentation-numeric-cache.ts';
import {hashFile,runEngineGate} from '../engine/evidence.ts';
const manifest=resolve(process.argv[2]),spec=JSON.parse(readFileSync(manifest,'utf8')),source=spec.sources.find(r=>r.path.endsWith('studio-presentation-numeric-cache.ts'));
for(const r of spec.sources){assert.equal(hashFile(r.path),r.originalSha256);assert.equal(hashFile(r.candidate),r.sha256);}
const out=mkdtempSync(resolve('artifacts/engine-product/N08/cancel-numeric-unit-')),candidateModule=join(out,'candidate.mjs');
let code=(await transform(readFileSync(source.candidate,'utf8'),{loader:'ts',format:'esm',target:'esnext'})).code;
code=code.replace(/(from\s*)(['"])(\.{1,2}\/[^'"]+)\2/g,(_m,p,_q,f)=>p+JSON.stringify(pathToFileURL(resolve(dirname(source.path),f)).href));writeFileSync(candidateModule,code);const Candidate=await import(pathToFileURL(candidateModule).href);
const fixture='artifacts/engine-product/N08/input-capture-page-prepared-HjP9Me/capture-CI5fXj/result.json';
const drawables=JSON.parse(readFileSync(fixture,'utf8')).initial.renderSnapshot.payload.drawables.filter(d=>d.space==='3d'&&d.worldMatrix?.length===16);assert.equal(drawables.length,1152);
const prepare=d=>{assert.equal(d.worldMatrix.length,16);assert(d.worldMatrix.every(Number.isFinite));return Float32Array.from(d.worldMatrix);};
const identity=new Float32Array([1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1]),bounds={min:[-.5,-.5,-.5],max:[.5,.5,.5]};
const make=api=>({matrix:new api.StudioPresentationMatrixCache(prepare),frusta:new api.StudioPresentationFrustumCache()});
const frame=(s,inputs)=>{s.matrix.begin();s.frusta.begin();const scratch=new Float32Array(16),rows=[];for(const d of inputs){s.matrix.getInto(d.id,d,'world',d.worldMatrix,scratch);rows.push({bits:Array.from(new Uint32Array(scratch.buffer)),visible:s.frusta.visible(d.id,bounds,scratch,'minus-one-to-one')});}return rows;};
await runEngineGate('N08','engine-product-development/1','cancel-numeric-cache','ISOLATED_EXACT_NUMERIC_CANCELLATION_NO_PRODUCT_PROMOTION',[
 {id:'actual1152rows-repeated-cancel-replacement-exact-values-and-work',run(){
   const a=make(Original),b=make(Candidate);let avoided=0,comparisons=0;
   assert.deepEqual(frame(a,drawables),frame(b,drawables));a.matrix.finish();a.frusta.finish();b.matrix.finish();b.frusta.finish();
   for(let round=0;round<20;round++){
     const changed=structuredClone(drawables);for(let i=0;i<128;i++)changed[i].worldMatrix[12]+=round*.001;
     assert.deepEqual(frame(a,changed.slice(0,128)),frame(b,changed.slice(0,128)));
     a.matrix.clear();a.frusta.clear();b.matrix.cancelFrame();b.frusta.cancelFrame();
     assert.equal(b.matrix.version(changed[0].id),undefined);assert.equal(b.matrix.report().entries,1152);
     assert.deepEqual(frame(a,changed),frame(b,changed));comparisons+=1152*17;avoided+=a.matrix.report().prepared-b.matrix.report().prepared;
     assert.equal(a.matrix.report().prepared,1152);assert.equal(b.matrix.report().prepared,0);
     a.matrix.finish();a.frusta.finish();b.matrix.finish();b.frusta.finish();
   }
   return{frames:20,rows:1152,scalarComparisons:comparisons,avoidedMatrixPreparations:avoided};
 }},
 {id:'changed-lanes-signed-zero-invalid-input-and-explicit-clear',run(){
   const a=make(Original),b=make(Candidate),d=structuredClone(drawables[0]);
   for(const value of [0,-0,1e-9,2,3]){d.worldMatrix[12]=value;assert.deepEqual(frame(a,[d]),frame(b,[d]));a.matrix.clear();b.matrix.cancelFrame();assert.equal(b.matrix.version(d.id),undefined);}
   d.worldMatrix[3]=NaN;for(const s of [a,b]){assert.throws(()=>frame(s,[d]));s.matrix.clear();s.frusta.clear();assert.equal(s.matrix.report().entries+s.frusta.report().entries,0);}
   return{changedValues:5,invalidRejected:2,clearRetiresAll:true};
 }},
 {id:'cancel-stamp-does-not-promote-or-prune-and-normal-finish-still-prunes',run(){
   const b=make(Candidate);frame(b,drawables.slice(0,2));const version=b.matrix.version(drawables[0].id);assert(version);
   b.matrix.cancelFrame();b.frusta.cancelFrame();assert.equal(b.matrix.version(drawables[0].id),undefined);assert.equal(b.matrix.report().entries,2);
   frame(b,[drawables[0]]);assert.equal(b.matrix.version(drawables[0].id),version);b.matrix.finish();b.frusta.finish();assert.equal(b.matrix.report().entries,1);assert.equal(b.frusta.report().entries,1);
   b.matrix.cancelFrame();b.matrix.cancelFrame();assert.equal(b.matrix.report().entries,1);b.matrix.begin();b.matrix.finish();assert.equal(b.matrix.report().entries,0);
   return{versionInvisibleAfterCancel:true,exactVersionReusedAfterRead:true,normalPruningPreserved:true};
 }},
 {id:'repeated-cancellation-preserves-hard-row-and-byte-bounds',run(){
   const b=make(Candidate),scratch=new Float32Array(16),d=drawables[0];
   for(let i=0;i<9000;i++){b.matrix.begin();b.frusta.begin();b.matrix.getInto('matrix:'+i,d,'world',d.worldMatrix,scratch);b.frusta.visible('frustum:'+i,bounds,identity,'minus-one-to-one');b.matrix.cancelFrame();b.frusta.cancelFrame();}
   assert.equal(b.matrix.report().entries,4096);assert.equal(b.frusta.report().entries,8192);assert(b.matrix.report().retainedBytesEstimate<=4194304&&b.frusta.report().retainedBytesEstimate<=4194304);
   b.matrix.clear();b.frusta.clear();assert.equal(b.matrix.report().entries+b.frusta.report().entries,0);return{cancellations:9000,matrixCapacity:4096,frustumCapacity:8192};
 }},
],[import.meta.filename,manifest,fixture,...spec.sources.flatMap(r=>[r.path,r.candidate]),'docs/development/contracts/N08-CANCEL-NUMERIC-CACHE.json'],()=>[candidateModule]);
