// Explicit private diagnostics only. Never imported by production Studio.
import assert from 'node:assert/strict';
import {AsyncLocalStorage} from 'node:async_hooks';
import {ChildProcess} from 'node:child_process';

let installed;
const validId=value=>typeof value==='string'&&/^[a-zA-Z0-9_-]{1,128}$/u.test(value);
const bounded=value=>typeof value==='string'&&value.length<=128?value:null;

export class ApprovalProcessObserver {
 #storage=new AsyncLocalStorage();
 #roots=new Set();
 #originalSpawn;
 #spawn;
 #disposed=false;
 constructor(){
  assert(!installed,'Only one private approval process observer may be installed');
  this.#originalSpawn=ChildProcess.prototype.spawn;
  const owner=this,original=this.#originalSpawn;
  this.#spawn=function(...args){
   const value=Reflect.apply(original,this,args);
   const handle=owner.#storage.getStore();
   if(handle?.state&&typeof this.send==='function')owner.#wrap(this,handle);
   return value;
  };
  ChildProcess.prototype.spawn=this.#spawn;installed=this;
 }
 #wrap(child,handle){
  const state=handle.state;
  if(state.cleanups.length>=4){state.droppedRecords++;return;}
  const original=child.send,storage=this.#storage;
  let record;
  const listeners=[];
  const event=(kind,fields={})=>{
   if(!handle.state||!record)return;
   if(record.events.length>=16){record.droppedEvents++;return;}
   record.events.push({kind,receivedInMainMs:performance.now(),...fields});
  };
  const on=(name,listener)=>{child.on(name,listener);listeners.push([name,listener]);};
  const wrapped=function(...args){
   const input=args[0];
   if(!handle.state||input?.kind!=='changeset-approval')return Reflect.apply(original,this,args);
   if(storage.getStore()!==handle||this!==child||record){state.droppedRecords++;return Reflect.apply(original,this,args);}
   const identityValid=validId(input.requestId)&&typeof input.changeId==='string'&&input.changeId.length<=128&&/^changeset:/u.test(input.changeId)
    &&typeof input.expectedProposalHash==='string'&&/^[a-f0-9]{64}$/u.test(input.expectedProposalHash);
   record={id:state.records.length,requestId:bounded(input.requestId),changeId:bounded(input.changeId),proposalHash:bounded(input.expectedProposalHash),
    identityValid,protocolValid:true,pid:Number.isSafeInteger(child.pid)?child.pid:null,sendStatus:'RUNNING',events:[],droppedEvents:0};
   state.records.push(record);event('send-entry');
   on('message',message=>{
    try{
     if(message?.type==='progress'){event('progress',{phase:message.phase==='building'?'building':'UNEXPECTED'});if(message.phase!=='building')record.protocolValid=false;}
     else if(message?.type==='result'){
      const result=message.result;
      const matches=result?.kind==='changeset-approval'&&result.requestId===record.requestId&&result.prepared?.changeId===record.changeId&&result.prepared?.proposalHash===record.proposalHash;
      record.protocolValid&&=matches;event('result',{identityMatched:matches,requestId:bounded(result?.requestId),
       changeId:bounded(result?.prepared?.changeId),proposalHash:bounded(result?.prepared?.proposalHash)});
     }else{record.protocolValid=false;event(message?.type==='error'?'worker-error':'unexpected-message');}
    }catch{record.protocolValid=false;event('unreadable-message');}
   });
   on('exit',(code,signal)=>event('exit',{code,signal}));
   on('close',(code,signal)=>event('close',{code,signal}));
   try{const value=Reflect.apply(original,this,args);record.sendStatus='RETURNED';event('send-return');return value;}
   catch(error){record.sendStatus='THREW';event('send-throw');throw error;}
  };
  child.send=wrapped;
  state.cleanups.push(()=>{
   for(const [name,listener]of listeners)child.removeListener(name,listener);
   if(child.send===wrapped)child.send=original;
  });
 }
 async run(action){
  assert(!this.#disposed,'Private approval observer was disposed');
  const state={records:[],cleanups:[],droppedRecords:0,retiredEarly:false},handle={state};this.#roots.add(handle);
  const startedMs=performance.now();let value,error,threw=false;
  try{value=await this.#storage.run(handle,action);}catch(caught){error=caught;threw=true;}
  finally{this.#retire(handle);}
  const endedMs=performance.now();
  const complete=!threw&&!state.retiredEarly&&state.droppedRecords===0&&state.records.every(r=>{
   const count=kind=>r.events.filter(e=>e.kind===kind);
   const before=(first,second)=>r.events.findIndex(e=>e.kind===first)<r.events.findIndex(e=>e.kind===second);
   return r.identityValid&&r.protocolValid&&r.sendStatus==='RETURNED'&&r.droppedEvents===0
    &&count('send-entry').length===1&&count('send-return').length===1&&count('progress').length===1
    &&count('result').length===1&&count('exit').length===1&&count('close').length===1
    &&['exit','close'].every(kind=>count(kind)[0].code===0&&count(kind)[0].signal===null)
    &&r.events.every((e,i)=>Number.isFinite(e.receivedInMainMs)&&e.receivedInMainMs>=startedMs&&e.receivedInMainMs<=endedMs
      &&(i===0||e.receivedInMainMs>=r.events[i-1].receivedInMainMs))
    &&before('send-entry','send-return')&&before('send-return','progress')&&before('progress','result')
    &&before('result','close')&&before('exit','close');
  });
  return{value,error,threw,observation:structuredClone({startedMs,endedMs,complete,retiredEarly:state.retiredEarly,
   droppedRecords:state.droppedRecords,maxProcesses:4,maxEventsPerProcess:16,records:state.records,
   clock:'main-process-monotonic-receipt-time',spawnTimeMeasured:false,workerInternalTimeMeasured:false})};
 }
 #retire(handle){
  const state=handle.state;if(!state)return;
  handle.state=undefined;
  for(const cleanup of state.cleanups)cleanup();
  state.cleanups=[];this.#roots.delete(handle);
 }
 dispose(){
  if(this.#disposed)return;this.#disposed=true;
  for(const handle of this.#roots){handle.state.retiredEarly=true;this.#retire(handle);}
  if(ChildProcess.prototype.spawn===this.#spawn)ChildProcess.prototype.spawn=this.#originalSpawn;
  if(installed===this)installed=undefined;
 }
}
