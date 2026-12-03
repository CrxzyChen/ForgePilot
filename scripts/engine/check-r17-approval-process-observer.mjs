// Private diagnostic controls; real child lifecycle is checked separately from synthetic boundaries.
import assert from 'node:assert/strict';
import {ChildProcess, spawn} from 'node:child_process';
import {EventEmitter} from 'node:events';
import {mkdirSync, mkdtempSync, writeFileSync} from 'node:fs';
import {join, resolve} from 'node:path';
import {hashFile} from './evidence.ts';

const base=resolve('artifacts/engine-functional/r17-ordinary-approval-phases');mkdirSync(base,{recursive:true});
const out=mkdtempSync(join(base,'observer-controls-')),cases=[];
let ApprovalProcessObserver;
try { ({ApprovalProcessObserver}=await import('./r17-approval-process-observer.mjs')); }
catch(error) { cases.push({id:'observer-module-available',status:'FAIL',error:String(error.stack??error),businessOperations:0}); }
const input=id=>({kind:'changeset-approval',requestId:id,changeId:'changeset:test',expectedProposalHash:'a'.repeat(64)});
const reply=i=>({type:'result',result:{kind:i.kind,requestId:i.requestId,prepared:{changeId:i.changeId,proposalHash:i.expectedProposalHash}}});
const complete=(child,i)=>{child.emit('message',{type:'progress',phase:'building'});child.emit('message',reply(i));child.emit('exit',0,null);child.emit('close',0,null);};
async function check(id,action){try{await action();cases.push({id,status:'PASS'});}catch(error){cases.push({id,status:'FAIL',error:String(error.stack??error)});}}
function send(child,...args){if(!Object.hasOwn(child,'send'))assert.equal(ChildProcess.prototype.spawn.call(child,{}),'spawn-sentinel');return child.send(...args);}
async function mock(action,forward=()=>true){
 const saved=ChildProcess.prototype.spawn;const spawn=function(){this.send=forward;return 'spawn-sentinel';};ChildProcess.prototype.spawn=spawn;const observer=new ApprovalProcessObserver();
 try {await action(observer);} finally {observer.dispose();assert.equal(ChildProcess.prototype.spawn,spawn);ChildProcess.prototype.spawn=saved;}
}
if(ApprovalProcessObserver){
 await check('spawn-hook-exact-receiver-arguments-return-and-error',async()=>{
  const saved=ChildProcess.prototype.spawn,child=new EventEmitter(),options={},sentinel={},failure=new Error('spawn failed');let throwing=false;
  const original=function(...args){assert.equal(this,child);assert.equal(args.length,1);assert.equal(args[0],options);if(throwing)throw failure;return sentinel;};
  ChildProcess.prototype.spawn=original;const observer=new ApprovalProcessObserver();
  try{assert.equal(ChildProcess.prototype.spawn.call(child,options),sentinel);throwing=true;assert.throws(()=>ChildProcess.prototype.spawn.call(child,options),e=>e===failure);}
  finally{observer.dispose();assert.equal(ChildProcess.prototype.spawn,original);ChildProcess.prototype.spawn=saved;}
 });
 await check('inactive-exact-receiver-arguments-return',async()=>{
  const child=new EventEmitter(),i=input('inactive'),handle={},options={},callback=()=>{},sentinel={};let calls=0;
  await mock(async observer=>{
   assert.equal(send(child,i,handle,options,callback),sentinel);assert.equal(calls,1);
   assert.equal(child.eventNames().length,0);
  },function(...args){calls++;assert.equal(this,child);assert.deepEqual(args,[i,handle,options,callback]);return sentinel;});
 });
 await check('selected-exact-forwarding-complete-and-listener-retirement',async()=>{
  const child=new EventEmitter();child.pid=123;const i=input('selected'),callback=()=>{},sentinel={};let received;
  const existing=()=>{};child.on('message',existing);
  await mock(async observer=>{
   const observed=await observer.run(()=>{const value=send(child,i,callback);complete(child,i);return value;});
   assert.equal(observed.value,sentinel);assert.equal(observed.threw,false);assert.equal(observed.observation.complete,true);
   assert.equal(observed.observation.records.length,1);assert.equal(observed.observation.records[0].requestId,i.requestId);
   assert.equal(child.listenerCount('message'),1);assert.equal(child.listeners('message')[0],existing);
   for(const event of ['exit','close','error'])assert.equal(child.listenerCount(event),0);
   assert.deepEqual(received,[i,callback]);
  },function(...args){assert.equal(this,child);received=args;return sentinel;});
 });
 await check('original-thrown-error-and-retired-listeners',async()=>{
  const failure=new Error('owned failure'),child=new EventEmitter();
  await mock(async observer=>{const o=await observer.run(()=>send(child,input('throw')));assert.equal(o.error,failure);assert.equal(o.threw,true);assert.equal(o.observation.complete,false);assert.equal(child.eventNames().length,0);},()=>{throw failure;});
 });
 await check('missing-close-remains-incomplete-and-late-events-cannot-mutate',async()=>{
  const child=new EventEmitter(),i=input('missing-close');
  await mock(async observer=>{const o=await observer.run(()=>send(child,i));assert.equal(o.observation.complete,false);const before=JSON.stringify(o);complete(child,i);assert.equal(JSON.stringify(o),before);assert.equal(child.eventNames().length,0);});
 });
 await check('malformed-identity-forwarded-but-not-accepted',async()=>{
  const child=new EventEmitter(),i={...input('bad'),requestId:'../bad'};let calls=0;
  await mock(async observer=>{const o=await observer.run(()=>{send(child,i);complete(child,i);});assert.equal(calls,1);assert.equal(o.observation.complete,false);assert.equal(o.observation.records[0].identityValid,false);},()=>{calls++;return true;});
 });
 await check('wrong-reply-identity-rejected',async()=>{
  const child=new EventEmitter(),i=input('mismatch');
  await mock(async observer=>{const o=await observer.run(()=>{send(child,i);child.emit('message',{type:'progress',phase:'building'});child.emit('message',reply(input('another')));child.emit('exit',0,null);child.emit('close',0,null);});assert.equal(o.observation.complete,false);assert.equal(o.observation.records[0].protocolValid,false);});
 });
 await check('close-before-exit-is-not-complete',async()=>{
  const child=new EventEmitter(),i=input('out-of-order');
  await mock(async observer=>{const o=await observer.run(()=>{send(child,i);child.emit('message',{type:'progress',phase:'building'});child.emit('message',reply(i));child.emit('close',0,null);child.emit('exit',0,null);});assert.equal(o.observation.complete,false);});
 });
 await check('unselected-message-is-forwarded-without-records',async()=>{
  const child=new EventEmitter(),message={kind:'unselected'},sentinel={};let called=false;
  await mock(async observer=>{const o=await observer.run(()=>send(child,message));assert.equal(o.value,sentinel);assert.equal(called,true);assert.deepEqual(o.observation.records,[]);assert.equal(child.eventNames().length,0);},function(value){assert.equal(this,child);assert.equal(value,message);called=true;return sentinel;});
 });
 await check('dispose-during-active-root-retires-listeners-and-stays-incomplete',async()=>{
  const child=new EventEmitter(),i=input('retired');let release;
  await mock(async observer=>{const pending=observer.run(async()=>{send(child,i);await new Promise(r=>{release=r;});});assert(child.listenerCount('message')>0);observer.dispose();assert.equal(child.eventNames().length,0);complete(child,i);release();const o=await pending;assert.equal(o.observation.retiredEarly,true);assert.equal(o.observation.complete,false);});
 });
 await check('record-and-event-overflow-stays-bounded',async()=>{
  await mock(async observer=>{const o=await observer.run(()=>{for(let n=0;n<5;n++){const child=new EventEmitter(),i=input('overflow'+n);send(child,i);for(let e=0;e<20;e++)child.emit('message',{type:'progress',phase:'building'});complete(child,i);}});assert.equal(o.observation.records.length,4);assert.equal(o.observation.droppedRecords,1);assert.equal(o.observation.complete,false);assert(o.observation.records.every(r=>r.events.length<=16&&r.droppedEvents>0));});
 });
 await check('concurrent-root-association-and-dispose',async()=>{
  await mock(async observer=>{
   let finish;const pending=new Promise(r=>{finish=r;});const firstChild=new EventEmitter(),secondChild=new EventEmitter();
   const first=observer.run(async()=>{const i=input('first');send(firstChild,i);await pending;complete(firstChild,i);return 'first';});
   const second=await observer.run(()=>{const i=input('second');send(secondChild,i);complete(secondChild,i);return 'second';});finish();const one=await first;
   assert.equal(one.observation.records[0].requestId,'first');assert.equal(second.observation.records[0].requestId,'second');assert(one.observation.complete&&second.observation.complete);
  });
 });
 await check('real-owned-process-normal-result-exit-and-close',async()=>{
  const observer=new ApprovalProcessObserver();let child;let timedOut=false;
  try{
   const o=await observer.run(async()=>{
    child=spawn(process.execPath,['-e',`process.once('message',i=>{process.send({type:'progress',phase:'building'});process.send({type:'result',result:{kind:i.kind,requestId:i.requestId,prepared:{changeId:i.changeId,proposalHash:i.expectedProposalHash}}},()=>process.disconnect());});`],{windowsHide:true,stdio:['ignore','ignore','pipe','ipc']});
    const done=new Promise((r,j)=>{child.once('error',j);child.once('close',(code,signal)=>{try{assert.equal(code,0);assert.equal(signal,null);r();}catch(e){j(e);}});});
    const timer=setTimeout(()=>{timedOut=true;child.kill();},10000);
    try{child.send(input('real-child'));await done;}finally{clearTimeout(timer);}
   });
   assert.equal(timedOut,false);assert.equal(o.threw,false,String(o.error));assert.equal(o.observation.complete,true);
   const r=o.observation.records[0];assert.equal(r.pid,child.pid);assert.equal(r.events.filter(e=>e.kind==='close').length,1);
   writeFileSync(join(out,'real-process.json'),JSON.stringify(o.observation,null,2)+'\n');
  }finally{observer.dispose();}
 });
}
const bindings=[process.argv[1],'docs/testing/R17-ORDINARY-APPROVAL-PHASES-v1.json'];if(ApprovalProcessObserver)bindings.push('scripts/engine/r17-approval-process-observer.mjs');
const report={status:cases.every(c=>c.status==='PASS')?'PASS':'FAIL',cases,failures:cases.filter(c=>c.status==='FAIL'),skips:[],bindings:bindings.map(p=>({path:resolve(p),sha256:hashFile(p)})),qualification:'NOT_RUN',formalAdmission:false};
writeFileSync(join(out,'record.json'),JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify({record:join(out,'record.json'),status:report.status,cases:cases.length,failures:report.failures.length}));process.exitCode=report.status==='PASS'?0:1;
