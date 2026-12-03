import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createViewportPresentationScheduler} from '../../studio/electron/renderer/viewport-presentation-scheduler.ts';
import {runEngineGate,hashFile} from '../engine/evidence.ts';
const contract=resolve('docs/development/contracts/N08-THIRD-PREPARATION-CHECK.json'),spec=JSON.parse(readFileSync(contract,'utf8'));
const source=resolve('scripts/engine-product/check-viewport-scheduler-owner.mjs'),out=mkdtempSync(resolve('artifacts/engine-product/N08/third-precheck-unit-'));
for(const row of spec.sources)assert.equal(hashFile(row.snapshot),row.sha256);
const replace=(code,before,after)=>{assert.equal(code.split(before).length,2,before);return code.replace(before,after);};
for(const frozen of [true,false]){
  const label=frozen?'before':'candidate';let code=readFileSync(source,'utf8');
  code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,prefix,_q,p)=>{
    const original=resolve(dirname(source),p),snapshot=frozen?spec.sources.find(row=>resolve(row.path)===original)?.snapshot:undefined;
    return prefix+JSON.stringify(pathToFileURL(snapshot??original).href);
  });
  code=replace(code,"'viewport-scheduler-owner','COMMITTED_CONTENT_CALLBACK_LIFETIME_NOT_PERFORMANCE'",`'third-precheck-owner-${label}','EXPLICIT_TWO_VS_THREE_ATTEMPT_CONTENT_LIFETIME'`);
  if(!frozen){
    const boundary='    assert.equal(c.tasks.size,0);assert.equal(c.frames.size,1);assert.equal(c.cancelled(),0);';
    code=replace(code,boundary,"    assert.equal(c.tasks.values().next().value.delay,4);const release602=release;release=owner.install(callbacks(603));release602();c.task();assert.deepEqual(preparations,[601,602,603]);\n"+boundary);
    code=replace(code,'contentInstalls:602','contentInstalls:603');
    code=replace(code,'preparationLimitPreserved:2','preparationLimitPreserved:3');
  }
  code=replace(code,'[import.meta.filename,','[import.meta.filename,'+[import.meta.filename,source,contract,...spec.sources.map(row=>row.snapshot)].map(p=>JSON.stringify(p)).join(',')+',');
  const generated=join(out,label+'.mjs');writeFileSync(generated,code);await import(pathToFileURL(generated).href);
}
function clock(){
  const frames=new Map(),tasks=new Map();let serial=0;
  const api={frame:fn=>{const id=++serial;frames.set(id,fn);return id;},cancelFrame:id=>frames.delete(id),task:(fn,delay)=>{const id=++serial;tasks.set(id,{fn,delay});return id;},cancelTask:id=>tasks.delete(id)};
  return{api,frames,tasks,fireFrame(){assert.equal(frames.size,1);const[id,fn]=frames.entries().next().value;frames.delete(id);fn();},fireTask(){assert.equal(tasks.size,1);const[id,row]=tasks.entries().next().value;tasks.delete(id);row.fn();return row.delay;}};
}
await runEngineGate('N08','engine-product-development/1','third-precheck-bounds','THREE_ATTEMPTS_NO_TASK_PUBLICATION_CANCEL_ERROR_AND_RAF_RESET',[
  {id:'1000-publications-share-three-attempts-one-task-one-raf',run(){const c=clock();let prepares=0,draws=0;const s=createViewportPresentationScheduler({draw:()=>draws++,needsFrame:()=>true,canPrepare:()=>true,prepare:()=>{prepares++;return'pending';},failed:()=>assert.fail()},c.api);
    const delays=[];for(let i=0;i<1000;i++){s.requestPreparation();assert.equal(c.frames.size,1);assert(c.tasks.size<=1);if(c.tasks.size)delays.push(c.fireTask());}
    assert.equal(prepares,3);assert.equal(draws,0);assert.deepEqual(delays,[0,4,4]);assert.equal(c.tasks.size,0);
    c.fireFrame();assert.equal(draws,1);assert.equal(c.frames.size,1);assert.equal(c.tasks.size,1);assert.equal(c.fireTask(),0);assert.equal(prepares,4);s.dispose();assert.equal(c.tasks.size+c.frames.size,0);return{publications:1000,preparesBeforeRaf:3,taskDraws:0,delays};}},
  {id:'ready-idle-and-unavailable-stop-without-consuming-more-tasks',run(){for(const state of ['ready','idle']){const c=clock();let calls=0;const s=createViewportPresentationScheduler({draw:()=>assert.fail(),needsFrame:()=>false,canPrepare:()=>true,prepare:()=>{calls++;return state;},failed:()=>assert.fail()},c.api);s.requestPreparation();c.fireTask();assert.equal(calls,1);assert.equal(c.tasks.size,0);s.dispose();}
    const c=clock(),s=createViewportPresentationScheduler({draw:()=>{},needsFrame:()=>false,canPrepare:()=>false,prepare:()=>assert.fail(),failed:()=>assert.fail()},c.api);s.requestPreparation();assert.equal(c.tasks.size,0);s.dispose();return{readyStops:true,idleStops:true,unavailableNoTask:true};}},
  {id:'third-attempt-error-and-raf-cancelled-task-retire',run(){const c=clock();let calls=0,failures=0,available=true;const s=createViewportPresentationScheduler({draw:()=>{},needsFrame:()=>true,canPrepare:()=>available,prepare:()=>{if(++calls===3)throw Error('third-attempt');return'pending';},failed:e=>{assert.match(String(e),/third-attempt/);failures++;available=false;}},c.api);s.requestPreparation();c.fireTask();c.fireTask();c.fireTask();assert.equal(failures,1);assert.equal(c.tasks.size,0);s.requestPreparation();assert.equal(c.tasks.size,0);s.dispose();
    const d=clock();let draws=0,prepares=0;const t=createViewportPresentationScheduler({draw:()=>draws++,needsFrame:()=>true,canPrepare:()=>true,prepare:()=>{prepares++;return'pending';},failed:()=>assert.fail()},d.api);t.requestPreparation();d.fireTask();d.fireTask();assert.equal(d.tasks.size,1);d.fireFrame();assert.equal(draws,1);assert.equal(d.tasks.size,1);assert.equal(d.fireTask(),0);assert.equal(prepares,3);const stale=[...d.frames.values(),...[...d.tasks.values()].map(row=>row.fn)];t.dispose();for(const fn of stale)fn();assert.equal(draws,1);assert.equal(prepares,3);assert.equal(d.frames.size+d.tasks.size,0);return{thirdErrorOnce:true,rafCancelsThirdAndResets:true,disposedStaleNoops:true};}},
],[import.meta.filename,source,contract,'studio/electron/renderer/viewport-presentation-scheduler.ts',...spec.sources.map(row=>row.snapshot)]);
