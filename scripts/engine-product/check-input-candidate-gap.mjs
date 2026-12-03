import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {runEngineGate,hashFile} from '../engine/evidence.ts';
import {instrumentCandidateGap} from './input-candidate-gap-hooks.mjs';
import {createCandidateGapObserver} from './input-candidate-gap-observer.mjs';
const source=resolve('studio/electron/renderer/viewport-presentation-scheduler.ts'),out=mkdtempSync(resolve('artifacts/engine-product/N08/input-candidate-gap-check-'));
const scheduler=join(out,'scheduler.ts');writeFileSync(scheduler,instrumentCandidateGap('viewport-presentation-scheduler.ts',readFileSync(source,'utf8')).code);
for(const[name,gate]of [['check-viewport-scheduler-owner.mjs','candidate-gap-owner-parity'],['check-presentation-scheduler.mjs','candidate-gap-scheduler-parity']]){
 const path=resolve('scripts/engine-product',name);let code=readFileSync(path,'utf8');
 code=code.replaceAll("'../../studio/electron/renderer/viewport-presentation-scheduler.ts'",JSON.stringify(pathToFileURL(scheduler).href));
 code=code.replace("'viewport-scheduler-owner'",JSON.stringify(gate)).replace("'presentation-scheduler'",JSON.stringify(gate));
 code=code.replace('[import.meta.filename,','[import.meta.filename,'+JSON.stringify(scheduler)+','+JSON.stringify(path)+',');
 code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,p,_q,f)=>p+JSON.stringify(pathToFileURL(resolve(dirname(path),f)).href));
 const generated=join(out,name);writeFileSync(generated,code);writeFileSync(generated+'.derivation.json',JSON.stringify({source:path,sourceSha256:hashFile(path),scheduler,schedulerSha256:hashFile(scheduler),generated,generatedSha256:hashFile(generated)}));await import(pathToFileURL(generated).href);
}
await runEngineGate('N08','engine-product-development/1','candidate-gap-observer','SCALAR_FENCE_AND_SCHEDULER_OBSERVATION_NOT_PERFORMANCE',[
 {id:'inactive-owner-selection-fence-adoption-retirement-and-capacity',run(){
  let clockReads=0,time=1;const observer=createCandidateGapObserver(()=>{clockReads++;return time;}),canvas={},owner={},foreign={};
  observer.register(canvas,owner);observer.queued(owner,1,0);observer.submitted(canvas,{},1);assert.equal(clockReads,0);
  observer.begin(canvas);assert.equal(observer.queued(foreign,1,0),0);observer.canvasReason({},41);assert.equal(clockReads,0);
  const id=observer.queued(owner,5,4);observer.callback(6,id);observer.callback(7,id);const fence={};observer.submitted(canvas,fence,10);const poll=observer.pollStart(canvas,fence,10);observer.pollEnd(poll,true);observer.pollStart(canvas,fence,10);observer.pollEnd(poll,false);observer.canceled(canvas,{},9);
  const r=observer.end();assert.deepEqual(r.rows.map(x=>x[0]),[5,6,7,9,10,11,10,11,12,13]);assert.equal(r.invalid,0);assert(r.retired);const reads=clockReads;observer.callback(2,id);assert.equal(clockReads,reads);
  observer.begin(canvas);time=NaN;observer.reason(owner,21);time=1;for(let i=0;i<32769;i++)observer.reason(owner,24);const limited=observer.end();assert.equal(limited.invalid,1);assert.equal(limited.rows.length,32768);assert.equal(limited.overflow,1);return{inactiveClockReads:0,rows:r.rows.length,capacity:32768,overflow:1,invalidControls:1,retired:true};
 }},
 {id:'active-owner-preserves-two-preparations-and-raf-only-draw',async run(){
  const {createViewportPresentationOwner}=await import(pathToFileURL(scheduler).href);let id=0,time=0,draws=0,prepares=0;const frames=new Map(),tasks=new Map(),delays=[];
  const clock={frame:fn=>{frames.set(++id,fn);return id;},cancelFrame:i=>frames.delete(i),task:(fn,d)=>{tasks.set(++id,fn);delays.push(d);return id;},cancelTask:i=>tasks.delete(i)};
  const observer=createCandidateGapObserver(()=>time),canvas={},owner=createViewportPresentationOwner(clock);observer.register(canvas,owner.token);observer.begin(canvas);globalThis.__n08Gap=observer;
  const fire=map=>{const[i,fn]=map.entries().next().value;map.delete(i);time++;fn();};
  try{owner.install({draw:()=>draws++,needsFrame:()=>true,canPrepare:()=>true,prepare:()=>{prepares++;return'pending';},failed:()=>assert.fail()});owner.requestPreparation();fire(tasks);fire(tasks);assert.equal(draws,0);assert.equal(prepares,2);assert.deepEqual(delays,[0,4]);assert.equal(tasks.size,0);fire(frames);assert.equal(draws,1);owner.dispose();assert.equal(tasks.size+frames.size,0);}finally{delete globalThis.__n08Gap;}
  const r=observer.end();assert.equal(r.invalid,0);assert(r.rows.some(x=>x[0]===24));assert(r.rows.some(x=>x[0]===8));assert(r.rows.some(x=>x[0]===4));return{draws,prepares,delays,retired:true};
 }},
],[import.meta.filename,source,scheduler,'scripts/engine-product/input-candidate-gap-hooks.mjs','scripts/engine-product/input-candidate-gap-observer.mjs','docs/development/contracts/N08-INPUT-CANDIDATE-GAP.json']);
