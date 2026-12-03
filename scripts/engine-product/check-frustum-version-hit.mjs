import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,writeFileSync} from 'node:fs';
import {dirname,join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {build,transform} from 'esbuild';
import {StudioPresentationMatrixCache,StudioPresentationFrustumCache} from '../../studio/electron/renderer/studio-presentation-numeric-cache.ts';
import {hashFile,runEngineGate} from '../engine/evidence.ts';
const contract='docs/development/contracts/N08-FRUSTUM-VERSION-HIT.json',spec=JSON.parse(readFileSync(contract,'utf8'));
const before=JSON.parse(readFileSync(spec.before,'utf8'));assert.equal(hashFile(before.snapshot),before.sha256);
const out=mkdtempSync(resolve('artifacts/engine-product/N08/frustum-version-hit-'));
let old=(await transform(readFileSync(before.snapshot,'utf8'),{loader:'ts',format:'esm',target:'esnext'})).code;
old=old.replace(/(from\s*|import\(\s*)(['"])(\.{1,2}\/[^'"]+)\2/g,(_m,prefix,_q,p)=>prefix+JSON.stringify(pathToFileURL(resolve(dirname(before.source),p)).href));
const original=join(out,'original.mjs');writeFileSync(original,old);const Old=await import(pathToFileURL(original).href);
const rendererSource=resolve('studio/electron/renderer/webgl3d-renderer.ts'),bundle=join(out,'renderer-oracle.mjs');
const deps=await build({stdin:{contents:readFileSync(rendererSource,'utf8')+'\nexport {multiply as originalMultiply};',resolveDir:dirname(rendererSource),sourcefile:'webgl3d-renderer.ts',loader:'ts'},outfile:bundle,bundle:true,format:'esm',platform:'node',packages:'external',metafile:true,logLevel:'silent'});
const {drawableModelMatrix,originalMultiply}=await import(pathToFileURL(bundle).href);
const fixture='artifacts/engine-product/N08/studio-engine-profile-prepared-MxxK0d/capture-0fXBTc/result.json';
const drawables=JSON.parse(readFileSync(fixture,'utf8')).initial.renderSnapshot.payload.drawables.filter(d=>d.space==='3d'&&!d.animation);assert.equal(drawables.length,1024);
const projection=new Float32Array([1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1]),bounds={min:[-.5,-.5,-.5],max:[.5,.5,.5]};
function fixtureCache(Matrix,Frustum){
 const matrices=new Matrix(drawableModelMatrix),frusta=new Frustum(originalMultiply),scratch=new Float32Array(16),rows=[];
 matrices.begin();frusta.begin();const main=frusta.projectionVersion('main',projection),shadow=frusta.projectionVersion('shadow',projection);
 for(const d of drawables){matrices.getInto(d.id,d,'world',d.worldMatrix,scratch);for(const[name,p]of [['main',main],['shadow',shadow]])rows.push({key:JSON.stringify([d.id,name]),p,m:matrices.version(d.id)});}
 const pass=check=>{frusta.begin();let visible=0;for(const row of rows){const actual=frusta.visibleProjected(row.key,bounds,row.p,row.m,'minus-one-to-one');if(check)assert.equal(actual,row.expected);else if(row.expected===undefined)row.expected=actual;visible+=Number(actual);}frusta.finish();return visible;};
 pass(false);matrices.finish();return{frusta,rows,pass};
}
const quantile=rows=>{const a=rows.toSorted((a,b)=>a-b);return{count:a.length,min:a[0],p50:a[Math.ceil(a.length*.5)-1],p95:a[Math.ceil(a.length*.95)-1],max:a.at(-1)};};
await runEngineGate('N08','engine-product-development/1','frustum-version-hit','EXACT_VALIDATED_HIT_WORK_NOT_FRAME_QUALIFICATION',[
 {id:'paired-isolated-2048-hit-frame-diagnostic-keeps-raw-samples',run(){
  const a=fixtureCache(Old.StudioPresentationMatrixCache,Old.StudioPresentationFrustumCache),b=fixtureCache(StudioPresentationMatrixCache,StudioPresentationFrustumCache);
  assert.deepEqual(a.rows.map(r=>r.expected),b.rows.map(r=>r.expected));
  for(let i=0;i<60;i++){assert.equal(a.pass(false),b.pass(false));}
  const samples=[];for(let i=0;i<30;i++){
   const row={};for(const[name,f]of i%2?[['current',b],['original',a]]:[['original',a],['current',b]]){const start=performance.now();let visible=0;for(let n=0;n<16;n++)visible+=f.pass(false);row[name]={msPerFrame:(performance.now()-start)/16,visible};}
   assert.equal(row.current.visible,row.original.visible);samples.push(row);
  }
  return{drawables:1024,consumers:2,warmFrames:60,samples,originalMs:quantile(samples.map(r=>r.original.msPerFrame)),currentMs:quantile(samples.map(r=>r.current.msPerFrame)),qualification:'NOT_RUN'};
 }},
 {id:'actual-static-main-shadow-hits-remove-only-token-lookups-and-retain-invalid-miss-rejection',run(){
  const results=[];
  for(const[name,Matrix,Frustum]of [['original',Old.StudioPresentationMatrixCache,Old.StudioPresentationFrustumCache],['current',StudioPresentationMatrixCache,StudioPresentationFrustumCache]]){
   const f=fixtureCache(Matrix,Frustum),tokens=new Set(f.rows.flatMap(r=>[r.p,r.m]));
   const get=Reflect.get(WeakMap.prototype,'get');let lookups=0;
   WeakMap.prototype.get=function(key){if(tokens.has(key))lookups++;return Reflect.apply(get,this,[key]);};
   try{for(let i=0;i<60;i++)f.pass(true);}finally{WeakMap.prototype.get=get;}
   assert.equal(lookups,name==='current'?0:245760);const report=f.frusta.report();assert.equal(report.prepared,0);assert.equal(report.reused,2048);assert.equal(report.entries,2048);assert(report.retainedBytesEstimate<=4*1024*1024);
   const first=f.rows[0];f.frusta.begin();for(const[p,m]of [[{},first.m],[first.p,{}],[{},{}]])assert.throws(()=>f.frusta.visibleProjected(first.key,bounds,p,m,'minus-one-to-one'),/VERSION_INVALID/);
   assert.equal(f.frusta.visibleProjected(first.key,bounds,first.p,first.m,'minus-one-to-one'),first.expected);f.frusta.finish();assert.equal(f.frusta.report().entries,1);
   f.frusta.clear();assert.equal(f.frusta.report().entries,0);assert.equal(f.frusta.report().retainedBytesEstimate,0);
   f.frusta.begin();assert.equal(f.frusta.visibleProjected(first.key,bounds,first.p,first.m,'minus-one-to-one'),first.expected);assert.equal(f.frusta.report().prepared,1);f.frusta.finish();
   results.push({name,lookups,warmFrames:60,report,foreignTokensRejected:3,pruned:2047,clearRecomputed:true});
  }
  assert.equal(results[0].report.retainedBytesEstimate,results[1].report.retainedBytesEstimate);return{results};
 }},
],['scripts/engine-product/check-frustum-version-hit.mjs','studio/electron/renderer/studio-presentation-numeric-cache.ts',rendererSource,contract,spec.before,before.snapshot,fixture,...Object.keys(deps.metafile.inputs).filter(p=>p!=='studio/electron/renderer/webgl3d-renderer.ts')],()=>[original,bundle]);
