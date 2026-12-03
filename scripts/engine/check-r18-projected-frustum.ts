import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {mkdtempSync,mkdirSync,readFileSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {StudioPresentationMatrixCache,StudioPresentationFrustumCache} from '../../studio/electron/renderer/studio-presentation-numeric-cache.ts';
import {conservativeFrustumVisible} from '../../studio/engine-math/conservative-frustum.ts';
import {runEngineGate,readJson} from './evidence.ts';
const baseline=process.argv.includes('--baseline'),source=resolve('studio/electron/renderer/webgl3d-renderer.ts');
mkdirSync('artifacts/engine-functional/r18-projected-frustum',{recursive:true});const out=mkdtempSync(resolve('artifacts/engine-functional/r18-projected-frustum/run-')),bundle=join(out,'oracle.mjs');
const built=await build({stdin:{contents:readFileSync(source,'utf8')+'\nexport {multiply as originalMultiply};',resolveDir:resolve('studio/electron/renderer'),sourcefile:'webgl3d-renderer.ts',loader:'ts'},outfile:bundle,bundle:true,format:'esm',platform:'node',packages:'external',metafile:true,logLevel:'silent'});
const {originalMultiply,drawableModelMatrix}=await import(pathToFileURL(bundle).href);
const fixture='artifacts/engine-functional/r18-studio-720p-collection/adapter-E8xr6y/capture-MIhM2n/result.json';
const drawables=(readJson(fixture) as any).initial.renderSnapshot.payload.drawables.filter((d:any)=>d.space==='3d'&&!d.animation);
assert.equal(drawables.length,1024);
const projection=new Float32Array([1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1]),bounds={min:[-.5,-.5,-.5],max:[.5,.5,.5]};
await runEngineGate('R18','r18-engine-qualification/1',baseline?'projected-frustum-before':'projected-frustum',baseline?'BASELINE':'EXACT_NUMERIC_REUSE_NOT_FRAME_QUALIFICATION',[
 {id:'actual-static-transforms-main-shadow-warm-work-and-original-visibility',run(){
  let multiplications=0;const multiply=(a:Float32Array,b:Float32Array)=>{multiplications++;return originalMultiply(a,b);};
  const matrices=new StudioPresentationMatrixCache(drawableModelMatrix),frusta=new (StudioPresentationFrustumCache as any)(multiply),scratch=new Float32Array(16);
  const results:boolean[][]=[];const work:number[]=[];
  for(let pass=0;pass<2;pass++){
   matrices.begin();frusta.begin();multiplications=0;const values:boolean[]=[];
   const main=baseline?undefined:frusta.projectionVersion('main',projection),shadow=baseline?undefined:frusta.projectionVersion('shadow',projection);
   for(const d of drawables){const model=matrices.getInto(d.id,d,'world',d.worldMatrix,scratch);
    for(const consumer of ['main','shadow']){const key=JSON.stringify([d.id,consumer]);const actual=baseline?frusta.visible(key,bounds,multiply(projection,model),'minus-one-to-one'):
      frusta.visibleProjected(key,bounds,consumer==='main'?main:shadow,(matrices as any).version(d.id),'minus-one-to-one');
     assert.equal(actual,conservativeFrustumVisible(bounds,originalMultiply(projection,model),'minus-one-to-one'));values.push(actual);}}
   matrices.finish();frusta.finish();results.push(values);work.push(multiplications);
  }
  assert.deepEqual(results[0],results[1]);assert.equal(work[0],drawables.length*2);
  if(!baseline)assert.equal(work[1],0);else assert.equal(work[1],drawables.length*2);
  return{actualDrawables:drawables.length,multiplications:work,oracleComparisons:drawables.length*4};
 }},
 ...baseline?[]:[
 {id:'exact-dirty-inputs-invalid-inputs-and-private-matrix-isolation',run(){
  const d=structuredClone(drawables[0]);d.worldMatrix=Array.from(projection);
  const matrices=new StudioPresentationMatrixCache(drawableModelMatrix),scratch=new Float32Array(16);
  let work=0;const frusta=new StudioPresentationFrustumCache((a,b)=>{work++;const v=originalMultiply(a,b);a.fill(999);b.fill(999);return v;});
  matrices.begin();frusta.begin();
  const model=()=>{matrices.getInto(d.id,d,'world',d.worldMatrix,scratch);return matrices.version(d.id)!;};
  let m=model(),p=frusta.projectionVersion('main',projection);const original=m;
  const check=(b=bounds,depth:'zero-to-one'|'minus-one-to-one'='minus-one-to-one',outline=0)=>{
   assert.equal(frusta.visibleProjected('main',b,p,m,depth,outline),conservativeFrustumVisible(b,originalMultiply(projection,drawableModelMatrix(d)),depth,outline));
  };
  check();check();assert.equal(work,1);scratch.fill(444);check();assert.equal(work,1);
  d.worldMatrix[12]+=1e-12;m=model();assert.notEqual(m,original);check();assert.equal(work,2);
  d.worldMatrix[12]=4;m=model();check();assert.equal(work,3);
  const camera=projection.slice();camera[12]=-4;p=frusta.projectionVersion('main',camera);
  assert.equal(frusta.visibleProjected('main',bounds,p,m,'minus-one-to-one'),true);assert.equal(work,4);
  camera.fill(333);assert.equal(frusta.visibleProjected('main',bounds,p,m,'minus-one-to-one'),true);assert.equal(work,4);
  p=frusta.projectionVersion('main',projection);check();assert.equal(work,5);
  check({min:[-5,-.5,-.5],max:bounds.max});check(bounds,'zero-to-one');check(bounds,'minus-one-to-one',.05);assert.equal(work,8);
  check();assert.equal(work,9);check();assert.equal(work,9);
  for(const bad of [NaN,Infinity,1e40]){const invalid=structuredClone(d);invalid.worldMatrix[0]=bad;assert.throws(()=>matrices.getInto(d.id,invalid,'world',invalid.worldMatrix,scratch));}
  for(const bad of [NaN,Infinity]){const invalid=projection.slice();invalid[0]=bad;assert.throws(()=>frusta.projectionVersion('main',invalid));}
  assert.throws(()=>frusta.projectionVersion('main',new Float32Array(15)));
  assert.throws(()=>frusta.projectionVersion('third' as 'main',projection));
  for(const bad of [{min:[NaN,0,0],max:[1,1,1]},{min:[0,0],max:[1,1,1]},{min:[2,0,0],max:[1,1,1]}])assert.throws(()=>frusta.visibleProjected('main',bad,p,m,'minus-one-to-one'));
  for(const bad of [NaN,Infinity,-.1])assert.throws(()=>frusta.visibleProjected('main',bounds,p,m,'minus-one-to-one',bad));
  assert.throws(()=>frusta.visibleProjected('main',bounds,{},m,'minus-one-to-one'));
  assert.throws(()=>frusta.visibleProjected('main',bounds,p,{},'minus-one-to-one'));
  assert.throws(()=>new StudioPresentationFrustumCache().visibleProjected('main',bounds,p,m,'minus-one-to-one'));
  const before=work;check();assert.equal(work,before); // Invalid misses cannot replace the valid row.
  frusta.visible('main',bounds,originalMultiply(projection,drawableModelMatrix(d)),'minus-one-to-one');check();assert.equal(work,before+1);
  return{exactF64Invalidation:true,changedModelCameraBoundsDepthOutline:true,invalidRejected:true,privateCopiesSurviveOutputAndCallbackMutation:true,legacyTransition:true};
 }},
 {id:'bounded-capacity-unretained-fallback-pruning-and-independent-generation',run(){
  const d=structuredClone(drawables[0]);d.worldMatrix=Array.from(projection);
  const matrices=new StudioPresentationMatrixCache(drawableModelMatrix),scratch=new Float32Array(16),frusta=new StudioPresentationFrustumCache(originalMultiply);
  matrices.begin();frusta.begin();const p=frusta.projectionVersion('main',projection);let first:object|undefined;
  for(let i=0;i<4200;i++){
   const key='d'+i,model=matrices.getInto(key,d,'world',d.worldMatrix,scratch),version=matrices.version(key);
   if(i===0)first=version;
   assert.equal(Boolean(version),i<4096);
   assert.equal(version?frusta.visibleProjected(key,bounds,p,version,'minus-one-to-one'):frusta.visible(key,bounds,originalMultiply(projection,model),'minus-one-to-one'),true);
  }
  assert.equal(matrices.report().entries,4096);assert(matrices.report().retainedBytesEstimate<=4*1024*1024);
  for(let i=4200;i<9000;i++)frusta.visibleProjected('d'+i,bounds,p,first!,'minus-one-to-one');
  assert(frusta.report().entries<=8192&&frusta.report().entries>=8000);assert(frusta.report().retainedBytesEstimate<=4*1024*1024);
  const next=new StudioPresentationMatrixCache(drawableModelMatrix);next.begin();next.getInto('d0',d,'world',d.worldMatrix,scratch);assert.notEqual(next.version('d0'),first);
  matrices.finish();frusta.finish();assert.equal(matrices.version('d0'),undefined);
  matrices.begin();matrices.finish();frusta.begin();frusta.finish();assert.equal(matrices.report().entries,0);assert.equal(frusta.report().entries,0);
  assert.equal(matrices.report().retainedBytesEstimate,0);assert.equal(frusta.report().retainedBytesEstimate,256);
  matrices.clear();frusta.clear();assert.equal(frusta.report().retainedBytesEstimate,0);
  assert.notEqual(frusta.projectionVersion('main',projection),p);frusta.clear();
  return{matrixRows:4096,frustumRowsLimit:8192,bytesLimit:4194304,unretainedFallbacks:104,retiredRows:0,clearBytes:0};
 }},
 ],
],['scripts/engine/check-r18-projected-frustum.ts','docs/testing/R18-PROJECTED-FRUSTUM-REUSE-v1.json',source,'studio/electron/renderer/studio-presentation-numeric-cache.ts',fixture,...Object.keys(built.metafile!.inputs).filter(p=>p!=='studio/electron/renderer/webgl3d-renderer.ts')],()=>[bundle]);
