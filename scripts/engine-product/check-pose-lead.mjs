import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {runInNewContext} from 'node:vm';
import ts from 'typescript';
import {hashFile,runEngineGate} from '../engine/evidence.ts';
const manifestPath=resolve(process.argv[2]),manifest=JSON.parse(readFileSync(manifestPath,'utf8'));
for(const r of manifest.sources){assert.equal(hashFile(r.path),r.originalSha256);assert.equal(hashFile(r.candidate),r.sha256);}
const cadence=manifest.sources.find(r=>r.path.endsWith('selected-animation-cadence.ts')),controller=manifest.sources.find(r=>r.path.endsWith('webgl-controller-model-resource.ts'));
const {SelectedAnimationCadence}=await import(pathToFileURL(cadence.candidate).href);
const out=mkdtempSync(resolve('artifacts/engine-product/N08/pose-lead-check-'));
const original=resolve('scripts/engine/check-r15-selected-cadence-math.ts');let old=readFileSync(original,'utf8');
old=old.replace("'../../studio/engine-math/selected-animation-cadence.ts'",JSON.stringify(pathToFileURL(cadence.candidate).href));
old=old.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,p,_q,f)=>p+JSON.stringify(pathToFileURL(resolve(dirname(original),f)).href));
const originalCheck=join(out,'original-cases.ts');writeFileSync(originalCheck,old);await import(pathToFileURL(originalCheck).href);
const actors=(tick,count=32,distance=40)=>Array.from({length:count},(_,i)=>({actor:'animation-instance:actor-'+i,revision:'r1',distance,playing:true,tick}));
const prepared=()=>{const c=new SelectedAnimationCadence();let token;for(let f=0;f<4;f++){c.begin(f,actors(f));const next=c.prepareNext();if(next)token=next;c.commit();}assert(token);return{c,token};};
const source=readFileSync(controller.candidate,'utf8');const start=source.indexOf('type PreparedControllerMetadata='),end=source.indexOf('/** Explicit full-controller',start);assert(start>0&&end>start);
const helper=source.slice(start,end).replaceAll('export ','');
const factory=runInNewContext(ts.transpileModule(`(function(controllerModelsTransaction){const states=new WeakMap();${helper}return{preparedControllerModels,cancelPreparedControllerModels,queuePreparedControllerModels,startPreparedControllerModels,completePreparedControllerModels,clearWebGlControllerModels};})`,{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText);
await runEngineGate('N08','engine-product-development/1','pose-lead','SAMPLE_AGE_AND_SINGLE_DEFERRED_CANDIDATE_LIFETIME',[
 {id:'source-age-not-publication-age-never-exceeds-original-cadence',run(){
  let checks=0,accepted=0,staged=0;
  for(const distance of [15,40])for(const tickStep of [1,2,7]){
   const c=new SelectedAnimationCadence();let token;const sampledAt=new Map(),lastSource=new Map();
   for(let f=0;f<100;f++){
    const input=actors(f*tickStep,32,distance),decisions=c.begin(f,input);
    if(token){assert(c.acceptPrepared(token));accepted++;token=undefined;}
    for(const[id,d]of decisions){
     if(d.refresh){const sourceFrame=d.sampledTick/tickStep;assert(Number.isInteger(sourceFrame));assert(sourceFrame<=f);
      if(lastSource.has(id))assert(sourceFrame-lastSource.get(id)<=d.cadence);lastSource.set(id,sourceFrame);sampledAt.set(id,sourceFrame);}
     assert(f-sampledAt.get(id)<d.cadence);checks++;
    }
    const next=c.prepareNext();if(next){token=next;staged++;assert.equal(c.prepareNext(),undefined);}
    c.commit();for(const row of c.observations())assert.equal(row.poseFrame,sampledAt.get(row.actor));
   }
  }
  assert(accepted>100);return{checks,accepted,staged,sourceAgeBound:'cadence-1'};
 }},
 {id:'foreign-same-frame-expired-revision-distance-pause-and-actor-set-rejected',run(){
  let rejected=0;
  for(const change of [rows=>rows.map(r=>({...r,revision:'r2'})),rows=>rows.map(r=>({...r,distance:14})),rows=>rows.map(r=>({...r,playing:false})),rows=>rows.slice(1),rows=>[...rows,{...rows[0],actor:'animation-instance:new'}]]){
   const {c,token}=prepared();c.begin(4,change(actors(4)));assert.equal(c.acceptPrepared(token),false);c.discardPrepared();c.commit();rejected++;
  }
  const {c,token}=prepared();c.begin(7,actors(7));assert.equal(c.acceptPrepared(token),false);c.commit();rejected++;
  const same=new SelectedAnimationCadence();for(let f=0;f<3;f++){same.begin(f,actors(f));same.commit();}same.begin(3,actors(3));const current=same.prepareNext();assert(current);assert.equal(same.acceptPrepared(current),false);same.commit();rejected++;
  const other=prepared();other.c.begin(4,actors(4));assert.equal(other.c.acceptPrepared(token),false);assert(other.c.acceptPrepared(other.token));other.c.commit();rejected++;
  return{rejected};
 }},
 {id:'abort-clear-explicit-discard-full-rate-mixed-and-unchanged-clock',run(){
  for(const action of ['abort','clear','discardPrepared']){const{c,token}=prepared();c[action]();c.begin(4,actors(4));assert.equal(c.acceptPrepared(token),false);c.commit();}
  for(const distance of [0,14.9]){const c=new SelectedAnimationCadence();for(let f=0;f<10;f++){c.begin(f,actors(f,32,distance));assert.equal(c.prepareNext(),undefined);c.commit();}}
  for(const kind of ['mixed','unchanged']){const c=new SelectedAnimationCadence();for(let f=0;f<12;f++){const rows=actors(kind==='unchanged'?0:f);if(kind==='mixed')rows[0].distance=1;c.begin(f,rows);assert.equal(c.prepareNext(),undefined);c.commit();}}
  const c=new SelectedAnimationCadence(),max=Number.MAX_SAFE_INTEGER;c.begin(max-4,actors(0));c.commit();c.begin(max-1,actors(3));const token=c.prepareNext();assert(token);c.commit();c.begin(max,actors(4));assert(c.acceptPrepared(token));c.commit();assert(c.observations().every(r=>r.poseFrame===max-1));
  return{retirementModes:3,fullRateDistances:2,mixedAndClockCases:2,maxFrame:true};
 }},
 {id:'submission-is-deferred-budget-rechecked-once-cancellation-and-one-owner',run(){
  const events=[];function* core(...args){try{events.push(['submit',args[6]]);yield;events.push(['poll']);yield;events.push(['validated']);return new Map();}finally{events.push(['retired']);}}
  const h=factory(core),gl={},token={},meta={token,owner:{},scope:'s',inputRevision:undefined};let budget=100,reads=0;
  const args=[gl,[{decision:{refresh:true}}],{},'g','s',3,999];
  h.queuePreparedControllerModels(meta,()=>{reads++;return budget;},...args);assert.equal(reads,0);assert.equal(events.length,0);assert.throws(()=>h.queuePreparedControllerModels(meta,()=>1,...args),/QUEUE_INVALID/);
  events.push(['main-fence']);budget=80;h.startPreparedControllerModels(gl);h.startPreparedControllerModels(gl);assert.equal(reads,1);assert.deepEqual(events,[['main-fence'],['submit',80]]);
  const done=h.completePreparedControllerModels(gl,token);assert.equal(done.next().done,false);assert.equal(done.next().done,true);assert.equal(h.preparedControllerModels(gl),undefined);
  for(const started of [false,true]){events.length=0;h.queuePreparedControllerModels(meta,()=>budget,...args);if(started)h.startPreparedControllerModels(gl);h.cancelPreparedControllerModels(gl);assert.equal(h.preparedControllerModels(gl),undefined);assert.equal(events.filter(e=>e[0]==='retired').length,Number(started));}
  h.queuePreparedControllerModels(meta,()=>{throw Error('BUDGET_FAILED');},...args);assert.throws(()=>h.startPreparedControllerModels(gl),/BUDGET_FAILED/);assert.equal(h.preparedControllerModels(gl),undefined);
  return{budgetAtSubmission:80,singleCandidate:true,cancelBeforeAndAfterSubmission:true,failedBudgetRetires:true};
 }},
],[import.meta.filename,manifestPath,manifest.contract,...manifest.sources.flatMap(r=>[r.path,r.candidate])]);
