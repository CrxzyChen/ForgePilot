import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {build,transform} from 'esbuild';
import {StudioFrameMatrixCache as Current} from '../../studio/electron/renderer/studio-frame-matrix-cache.ts';
import {StudioPresentationMatrixCache} from '../../studio/electron/renderer/studio-presentation-numeric-cache.ts';
import {createRuntimeRenderPayloadOwner} from '../../studio/workspace/native-runtime-publication.ts';
import {hashFile,runEngineGate} from '../engine/evidence.ts';
const contract='docs/development/contracts/N08-FRAME-MATRIX-ROW.json',spec=JSON.parse(readFileSync(contract,'utf8')),frozen=spec.sources[0];
assert.equal(hashFile(frozen.snapshot),frozen.sha256);
const out=mkdtempSync(resolve('artifacts/engine-product/N08/frame-matrix-row-check-')),original=join(out,'original.mjs');
let code=(await transform(readFileSync(frozen.snapshot,'utf8'),{loader:'ts',format:'esm',target:'esnext'})).code;
code=code.replace(/(from\s*|import\(\s*)(['"])(\.{1,2}\/[^'"]+)\2/g,(_m,prefix,_q,p)=>prefix+JSON.stringify(pathToFileURL(resolve(dirname(frozen.path),p)).href));
writeFileSync(original,code);const {StudioFrameMatrixCache:Old}=await import(pathToFileURL(original).href);
const fixture='artifacts/engine-product/N08/studio-engine-profile-prepared-e1L459/capture-JzmXBs/result.json';
const raw=JSON.parse(readFileSync(fixture,'utf8')).initial.renderSnapshot.payload.drawables.filter(d=>d.space==='3d'&&d.worldMatrix?.length===16);assert.equal(raw.length,1152);
const own=value=>createRuntimeRenderPayloadOwner('message-port-transfer/1')(value),inputs=Array.from({length:6},()=>own(structuredClone(raw)));
const prepare=d=>{if(d.worldMatrix.length!==16||!d.worldMatrix.every(Number.isFinite))throw Error('MATRIX_INVALID');return Float32Array.from(d.worldMatrix);};
function setup(Frame){return{Frame,numeric:new StudioPresentationMatrixCache(prepare),scratch:new Float32Array(16)};}
function pass(f,values,verify=false){const frame=new f.Frame(prepare);f.numeric.begin();const resolver=d=>f.numeric.borrowPrivate(d.id,d,'world',d.worldMatrix,f.scratch);let checksum=0;
 for(let consumer=0;consumer<8;consumer++)for(const d of values){const m=frame.borrowPrivate(d,resolver);if(verify)assert.deepEqual(m,prepare(d));checksum+=m[0]+m[12];}
 f.numeric.finish();return{checksum,frame:frame.report(),numeric:f.numeric.report()};
}
function count(fn){const set=Map.prototype.set,has=WeakSet.prototype.has;let emptyBorrowArrays=0,borrowRows=0,weakSetReads=0;
 Map.prototype.set=function(k,v){if(v?.borrow&&v.matrix instanceof Float32Array){borrowRows++;if(Array.isArray(v.values)&&v.values.length===0)emptyBorrowArrays++;}return set.call(this,k,v);};
 WeakSet.prototype.has=function(k){weakSetReads++;return has.call(this,k);};
 try{return{results:fn(),emptyBorrowArrays,borrowRows,weakSetReads};}finally{Map.prototype.set=set;WeakSet.prototype.has=has;}
}
const deps=await build({entryPoints:[import.meta.filename],bundle:true,platform:'node',format:'esm',packages:'external',write:false,metafile:true,logLevel:'silent'});
await runEngineGate('N08','engine-product-development/1','frame-matrix-row','EXACT_FRAME_ROW_OWNERSHIP_WORK_AND_LOCAL_CPU_NOT_INPUT_QUALIFICATION',[
 {id:'actual1152mixed-sixframes-eightconsumers-exact-values-reports-and-observed-row-work',run(){
  const work=[Old,Current].map(Frame=>{const f=setup(Frame);return count(()=>inputs.map(v=>pass(f,v,true)));});
  assert.deepEqual(work[0].results,work[1].results);assert.equal(work[0].emptyBorrowArrays,1152*6);assert.equal(work[1].emptyBorrowArrays,0);assert.equal(work[0].borrowRows,1152*6);assert.equal(work[1].borrowRows,1152*6);assert.equal(work[0].weakSetReads-work[1].weakSetReads,1152*6*7);
  return{work,removedEmptyArrays:6912,removedWeakSetReads:48384,frameRowsUnchanged:true};
 }},
 {id:'same-id-distinct-input-resolver-replacement-interleaving-mutation-failures-and-byte-cap-parity',run(){
  const results=[];for(const Frame of [Old,Current]){
   const frame=new Frame(prepare),first=own(structuredClone(raw[0])),second=own({...structuredClone(raw[0]),worldMatrix:raw[0].worldMatrix.map((v,i)=>i===12?v+7:v)}),generic=structuredClone(raw[0]),scratch=new Float32Array(16),observations=[];let calls=0;
   const resolve=d=>{calls++;scratch.set(prepare(d));return scratch;},other=d=>{calls++;return prepare(d);};
   const observe=(input,resolver)=>{const value=frame.borrowPrivate(input,resolver);observations.push({matrix:Array.from(value),report:frame.report(),calls});return value;};
   const a=observe(first,resolve);scratch.fill(99);assert.deepEqual(a,prepare(first));observe(first,resolve);observe(second,resolve);observe(first,resolve);observe(first,other);observe(first,resolve);
   const copy=frame.get(first,'world',first.worldMatrix);copy.fill(123);observe(first,resolve);const output=new Float32Array(16);frame.getInto(first,'world',first.worldMatrix,output);output.fill(234);observe(first,resolve);
   observe(generic,resolve);generic.worldMatrix[12]+=9;observe(generic,resolve);assert.equal(frame.report().entries,2);
   for(const fail of [()=>{throw Error('FAILED');},()=>new Float32Array(15)]){assert.throws(()=>frame.borrowPrivate(first,fail));observe(first,resolve);}
   const before=frame.report();const large=Array(530000).fill(0);frame.get(first,'oversized',large);assert.deepEqual(frame.report(),{...before,prepared:before.prepared+1});observe(first,resolve);
   const signed=structuredClone(generic);signed.worldMatrix[0]=-0;const neg=frame.get(signed,'world',signed.worldMatrix);assert(Object.is(neg[0],-0));signed.worldMatrix[0]=0;assert(Object.is(frame.get(signed,'world',signed.worldMatrix)[0],0));
   results.push({observations,report:frame.report(),calls});
  }assert.deepEqual(results[0],results[1]);return{comparisons:results[0].observations.length,report:results[0].report,exactReports:true};
 }},
 {id:'forty-alternating-isolated-pairs-full-eight-consumer-frame-cost',run(){
  const fixtures=[setup(Old),setup(Current)],samples=[[],[]];for(let n=0;n<30;n++)for(const f of fixtures)pass(f,inputs[n%6]);
  for(let n=0;n<40;n++)for(const i of n%2?[1,0]:[0,1]){const start=performance.now();let checksum=0;for(let r=0;r<8;r++)checksum+=pass(fixtures[i],inputs[r%6]).checksum;samples[i].push((performance.now()-start)/8);assert(Number.isFinite(checksum));}
  const stats=values=>{const a=values.toSorted((x,y)=>x-y);return{p50:(a[19]+a[20])/2,p95:a[37],maximum:a[39]};};return{samples,before:stats(samples[0]),current:stats(samples[1]),drawables:1152,consumers:8,scope:'Isolated frame+numeric CPU only; unchanged GPU/input qualification.'};
 }}
],[import.meta.filename,contract,frozen.snapshot,fixture,...Object.keys(deps.metafile.inputs)],()=>[original]);
