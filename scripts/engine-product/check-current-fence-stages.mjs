import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {build} from 'esbuild';
import {runEngineGate,hashFile} from '../engine/evidence.ts';
import {createFenceStageObserver,instrumentFenceStages} from './input-fence-stages.mjs';
const source=resolve('studio/electron/renderer/controller-gpu-candidate.ts'),out=mkdtempSync(resolve('artifacts/engine-product/N08/current-fence-stages-check-')),target=join(out,'candidate.ts');
writeFileSync(target,instrumentFenceStages(readFileSync(source,'utf8')).code);
const originalTest=resolve('scripts/engine-product/check-draw-fence-idle.mjs');let code=readFileSync(originalTest,'utf8');
code=code.replace("entryPoints:['studio/electron/renderer/controller-gpu-candidate.ts']",'entryPoints:['+JSON.stringify(target)+']').replace("'draw-fence-idle'","'fence-stages-original-idle'").replace('[import.meta.filename,','[import.meta.filename,'+JSON.stringify(target)+','+JSON.stringify(originalTest)+',');
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,p,_q,f)=>p+JSON.stringify(pathToFileURL(resolve(dirname(originalTest),f)).href));
const generated=join(out,'original-idle.mjs');writeFileSync(generated,code);await import(pathToFileURL(generated).href);
const classes=[];
for(const [name,path]of [['original',source],['instrumented',target]]){const bundle=join(out,name+'.mjs');await build({entryPoints:[path],bundle:true,platform:'node',format:'esm',outfile:bundle,logLevel:'silent'});classes.push((await import(pathToFileURL(bundle).href)).ControllerGpuCandidate);}
await runEngineGate('N08','engine-product-development/1','current-fence-stages-observer','EXISTING_FENCE_CALL_PARITY_AND_BOUNDED_OBSERVER',[
 {id:'active-original-query-results-errors-cleanup-identical',run(){
  const results=[];
  for(const scenario of ['ready','pending-ready','wait-failed','validation-failed','cancel']){
   const arms=[];
   for(const [index,Candidate]of classes.entries()){
    const canvas={},calls=[];let tick=0,status=scenario==='pending-ready'?4:scenario==='wait-failed'?9:2;
    const observer=createFenceStageObserver(()=>++tick);observer.begin(canvas);if(index)globalThis.__n08FenceStages=observer;
    const gl={canvas,SYNC_GPU_COMMANDS_COMPLETE:1,ALREADY_SIGNALED:2,CONDITION_SATISFIED:3,TIMEOUT_EXPIRED:4,NO_ERROR:0,isContextLost:()=>false,fenceSync:()=>{calls.push('fence');return{};},flush:()=>calls.push('flush'),deleteSync:()=>calls.push('delete'),getError:()=>{calls.push('error');return 0;},clientWaitSync:(_sync,flags,timeout)=>{assert.equal(flags,0);assert.equal(timeout,0);calls.push('wait');return status;}};
    const candidate=new Candidate(gl,'scope/1/42',{validateAndPublish(){calls.push('validate');if(scenario==='validation-failed')throw Error('injected-validation');return 7;},cancel(){calls.push('cancel');}},()=>0);let result,error;
    try{if(scenario!=='cancel'){result=candidate.poll('scope/1/42');if(scenario==='pending-ready'){assert.equal(result.status,'pending');status=2;result=candidate.poll('scope/1/42');}}}catch(e){error=e.message;}finally{candidate.cancel();delete globalThis.__n08FenceStages;}
    const report=observer.end();assert.equal(report.invalid+report.overflow,0);if(index){assert(report.rows.length>0);assert.equal(report.fences.length,1);assert(!report.fences[0].leftCensored);}arms.push({calls,result,error});
   }
   assert.deepEqual(arms[0],arms[1]);results.push({scenario,...arms[0]});
  }
  return{scenarios:results,extraGlCalls:0};
 }},
 {id:'inactive-foreign-canvas-boundaries-capacity-and-clock-rejection',run(){
  let reads=0,time=1;const observer=createFenceStageObserver(()=>{reads++;return time;}),canvas={},key={};observer.event(canvas,key,'a',1);assert.equal(reads,0);observer.begin(canvas);observer.event({},key,'a',1);assert.equal(reads,0);observer.event(canvas,key,'scope/1/1',2);time=0;observer.event(canvas,key,'scope/1/1',3,1);time=1;const r=observer.end();assert(r.fences[0].leftCensored);assert.equal(r.invalid,1);assert(r.retired);const before=reads;observer.event(canvas,key,'a',6);assert.equal(reads,before);
  observer.begin(canvas);for(let n=0;n<65537;n++)observer.event(canvas,key,'scope/1/1',2);const full=observer.end();assert.equal(full.rows.length,65536);assert.equal(full.overflow,1);
  observer.begin(canvas);observer.event(canvas,{},'a'.repeat(1048577)+'/1/1',1);const text=observer.end();assert.equal(text.overflow,1);assert.equal(text.fences.length,0);
  observer.begin(canvas);for(let n=0;n<4097;n++)observer.event(canvas,{},'scope/1/'+n,1);const ids=observer.end();assert.equal(ids.fences.length,4096);assert.equal(ids.overflow,1);return{inactiveReads:0,rowCapacity:65536,identityCapacity:4096,textBudget:1048576,leftCensored:true,retired:true};
 }},
 {id:'full-resource-scope-interned-once-with-exact-sequence-tick-and-kind',run(){
  const canvas={},observer=createFenceStageObserver(()=>1),scope='scope/resources/'+ 'x'.repeat(12000);observer.begin(canvas);
  for(let tick=1;tick<=1000;tick++)for(const main of [false,true])observer.event(canvas,{},scope+'/7/'+tick+(main?'/draw':''),1);
  const r=observer.end();assert.equal(r.overflow+r.invalid,0);assert.equal(r.scopes.length,1);assert.equal(r.scopes[0],scope);assert.equal(r.characters,scope.length);assert.equal(r.fences.length,2000);
  for(const [index,f]of r.fences.entries()){assert.equal(f.scope,0);assert.equal(f.sequence,7);assert.equal(f.tick,Math.floor(index/2)+1);assert.equal(f.main,index%2===1);}
  return{fences:2000,uniqueScopes:1,characters:r.characters,exactMetadata:true};
 }},
],[import.meta.filename,source,target,originalTest,'scripts/engine-product/input-fence-stages.mjs','docs/development/contracts/N08-CURRENT-FENCE-STAGES-v2.json'],()=>[generated,join(out,'original.mjs'),join(out,'instrumented.mjs')]);
writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sourceSha256:hashFile(source),target,targetSha256:hashFile(target),originalTest,originalTestSha256:hashFile(originalTest),generated,generatedSha256:hashFile(generated)}));
