import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {build,transform} from 'esbuild';
import * as Current from '../../studio/electron/renderer/studio-presentation-numeric-cache.ts';
import {hashFile,runEngineGate} from '../engine/evidence.ts';
const contract='docs/development/contracts/N08-NUMERIC-VISIT-EPOCH.json',spec=JSON.parse(readFileSync(contract,'utf8')),frozen=spec.sources[0];
assert.equal(hashFile(frozen.snapshot),frozen.sha256);
const out=mkdtempSync(resolve('artifacts/engine-product/N08/numeric-visit-epoch-check-')),original=join(out,'original.mjs');
let code=(await transform(readFileSync(frozen.snapshot,'utf8'),{loader:'ts',format:'esm',target:'esnext'})).code;
code=code.replace(/(from\s*|import\(\s*)(['"])(\.{1,2}\/[^'"]+)\2/g,(_m,prefix,_q,p)=>prefix+JSON.stringify(pathToFileURL(resolve(dirname(frozen.path),p)).href));
writeFileSync(original,code);const Old=await import(pathToFileURL(original).href);
const renderer='studio/electron/renderer/webgl3d-renderer.ts',bundle=join(out,'oracle.mjs');
const deps=await build({stdin:{contents:readFileSync(renderer,'utf8')+'\nexport {multiply as originalMultiply};',resolveDir:resolve(dirname(renderer)),loader:'ts'},bundle:true,platform:'node',format:'esm',packages:'external',outfile:bundle,metafile:true,logLevel:'silent'});
const {drawableModelMatrix,originalMultiply}=await import(pathToFileURL(bundle).href);
const fixture='artifacts/engine-product/N08/studio-engine-profile-prepared-MxxK0d/capture-0fXBTc/result.json';
const drawables=JSON.parse(readFileSync(fixture,'utf8')).initial.renderSnapshot.payload.drawables.filter(d=>d.space==='3d'&&!d.animation);assert.equal(drawables.length,1024);
const identity=new Float32Array([1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1]);
const bounds={min:[-.5,-.5,-.5],max:[.5,.5,.5]};
function setup(api){const matrix=new api.StudioPresentationMatrixCache(drawableModelMatrix),frusta=new api.StudioPresentationFrustumCache(originalMultiply),scratch=new Float32Array(16);return{matrix,frusta,scratch};}
function pass(f,repeats=1){
 f.matrix.begin();f.frusta.begin();const p=[f.frusta.projectionVersion('main',identity),f.frusta.projectionVersion('shadow',identity)];let visible=0;
 for(const d of drawables){for(let i=0;i<repeats;i++)f.matrix.getInto(d.id,d,'world',d.worldMatrix,f.scratch);
  for(let i=0;i<repeats;i++)assert(f.matrix.version(d.id));
  const m=f.matrix.version(d.id);for(let consumer=0;consumer<2;consumer++)for(let i=0;i<repeats;i++)visible+=Number(f.frusta.visibleProjected(d.id+'/'+consumer,bounds,p[consumer],m,'minus-one-to-one'));
 }
 f.matrix.finish();f.frusta.finish();return{visible,matrix:f.matrix.report(),frustum:f.frusta.report()};
}
function counted(fn){const add=Set.prototype.add,has=Set.prototype.has;let adds=0,reads=0;
 Set.prototype.add=function(v){adds++;return add.call(this,v);};Set.prototype.has=function(v){reads++;return has.call(this,v);};
 try{return{result:fn(),adds,reads};}finally{Set.prototype.add=add;Set.prototype.has=has;}
}
await runEngineGate('N08','engine-product-development/1','numeric-visit-epoch','EXACT_NUMERIC_CACHE_FRAME_LIFETIME_NOT_INPUT_QUALIFICATION',[
 {id:'actual1024drawables-main-shadow-value-report-parity-and-removed-set-work',run(){
  const a=setup(Old),b=setup(Current);assert.deepEqual(pass(a),pass(b));
  const work=[a,b].map(f=>counted(()=>{let last;for(let i=0;i<20;i++)last=pass(f,2);return last;}));
  assert.deepEqual(work[0].result,work[1].result);assert.equal(work[0].adds,122880);assert.equal(work[0].reads,122880);assert.equal(work[1].adds,0);assert.equal(work[1].reads,0);
  return{drawables:1024,frames:20,consumers:2,original:work[0],current:work[1]};
 }},
 {id:'matrix-version-begin-finish-clear-repeated-and-implicit-frame-lifetimes',run(){
  const d=drawables[0],rows=[];
  for(const api of [Old,Current]){
   const f=setup(api),states=[],observe=()=>states.push({version:Boolean(f.matrix.version(d.id)),report:f.matrix.report()});
   observe();f.matrix.getInto(d.id,d,'world',d.worldMatrix,f.scratch);const first=f.matrix.version(d.id);assert(first);observe();
   f.matrix.finish();assert.equal(f.matrix.version(d.id),undefined);observe();
   f.matrix.getInto(d.id,d,'world',d.worldMatrix,f.scratch);assert.equal(f.matrix.version(d.id),first);observe();
   f.matrix.begin();assert.equal(f.matrix.version(d.id),undefined);observe();
   f.matrix.begin();f.matrix.finish();assert.equal(f.matrix.report().entries,0);observe();
   f.matrix.getInto(d.id,d,'world',d.worldMatrix,f.scratch);assert.notEqual(f.matrix.version(d.id),first);f.matrix.finish();f.matrix.finish();observe();assert.equal(f.matrix.report().entries,0);
   f.matrix.clear();observe();rows.push(states);
  }
  assert.deepEqual(rows[1],rows[0]);return{observations:rows[0].length,implicitFramePreserved:true,repeatedFinishPrunes:true};
 }},
 {id:'changed-lanes-bounds-depth-outline-and-invalid-misses-preserve-lifetime',run(){
  const cases=[];
  for(const api of [Old,Current]){
   const f=setup(api),d=structuredClone(drawables[0]),results=[];f.matrix.begin();f.frusta.begin();
   const p=f.frusta.projectionVersion('main',identity);
   for(let step=0;step<12;step++){
    if(step===3)d.worldMatrix[12]+=1e-9;if(step===6)d.worldMatrix[12]=-0;
    f.matrix.getInto(d.id,d,'world',d.worldMatrix,f.scratch);const m=f.matrix.version(d.id);
    const b=structuredClone(bounds);if(step>=5)b.max[0]=step/10;
    results.push({matrix:Array.from(f.scratch),visible:f.frusta.visibleProjected('same',b,p,m,step%2?'zero-to-one':'minus-one-to-one',step%3*.01)});
   }
   f.frusta.begin();for(const [p2,m2]of [[{},f.matrix.version(d.id)],[p,{}]])assert.throws(()=>f.frusta.visibleProjected('same',bounds,p2,m2,'minus-one-to-one'),/VERSION_INVALID/);
   f.frusta.finish();assert.equal(f.frusta.report().entries,0);
   f.matrix.begin();const bad=structuredClone(d);bad.worldMatrix[3]=NaN;
   assert.throws(()=>f.matrix.getInto(d.id,bad,'world',bad.worldMatrix,f.scratch));f.matrix.finish();assert.equal(f.matrix.report().entries,0);
   f.matrix.clear();f.frusta.clear();cases.push({results,matrix:f.matrix.report(),frustum:f.frusta.report()});
  }
  assert.deepEqual(cases[0],cases[1]);return{comparisons:12,foreignTokensRejected:4,failedUnvisitedRowsRetired:true};
 }},
 {id:'row-capacity-byte-overflow-replacement-and-legacy-frustum-pruning',run(){
  const results=[];
  for(const api of [Old,Current]){
   const m=new api.StudioPresentationMatrixCache(()=>identity.slice()),f=new api.StudioPresentationFrustumCache(),scratch=new Float32Array(16);m.begin();f.begin();
   for(let i=0;i<4100;i++)m.getInto('m:'+i,{},'value',[i],scratch);
   for(let i=0;i<8200;i++)f.visible('f:'+i,bounds,identity,'minus-one-to-one');
   assert.equal(m.report().entries,4096);assert.equal(f.report().entries,8192);assert(m.report().retainedBytesEstimate<=4*1024*1024);assert(f.report().retainedBytesEstimate<=4*1024*1024);
   m.getInto('m:0',{},'value',new Array(600000).fill(1),scratch);assert.equal(m.version('m:0'),undefined);assert.equal(m.report().entries,4095);
   m.finish();f.finish();m.begin();f.begin();m.getInto('m:1',{},'value',[1],scratch);f.visible('f:1',bounds,identity,'minus-one-to-one');m.finish();f.finish();
   assert.equal(m.report().entries,1);assert.equal(f.report().entries,1);results.push({matrix:m.report(),frustum:f.report()});m.clear();f.clear();assert.equal(m.report().entries+f.report().entries,0);
  }
  assert.deepEqual(results[0],results[1]);return{matrixCapacity:4096,frustumCapacity:8192,oversizedReplacementRemoved:true,reports:results[0]};
 }},
 {id:'paired-isolated-full-numeric-consumer-cpu-diagnostic',run(){
  const fixtures=[setup(Old),setup(Current)];for(let i=0;i<20;i++)assert.deepEqual(pass(fixtures[0]),pass(fixtures[1]));
  const samples=[[],[]];for(let i=0;i<30;i++)for(const index of i%2?[1,0]:[0,1]){const start=performance.now();for(let n=0;n<8;n++)pass(fixtures[index]);samples[index].push((performance.now()-start)/8);}
  const stats=values=>{const a=values.toSorted((x,y)=>x-y);return{p50:(a[14]+a[15])/2,p95:a[28],maximum:a[29]};};return{samples,original:stats(samples[0]),current:stats(samples[1]),scope:'Local1024matrix+2048frustum consumer pass; no GPU/whole frame or input qualification.'};
 }},
],[import.meta.filename,contract,frozen.path,frozen.snapshot,fixture,renderer,...Object.keys(deps.metafile.inputs).filter(p=>p!=='<stdin>')],()=>[original,bundle]);
