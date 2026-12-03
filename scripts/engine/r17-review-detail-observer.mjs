// Private diagnostic composition; production entry points never import this module.
import {AsyncLocalStorage} from 'node:async_hooks';
import {PREVIEW_WORKER_COST_VERSION,parsePreviewWorkerCost} from '../../studio/contracts/preview-worker-cost.ts';
const storage=new AsyncLocalStorage();
function begin(phase){
 const context=storage.getStore(),state=context?.handle.state;
 if(!state)return null;
 if(state.records.length>=128||typeof phase!=='string'||phase.length>128){state.droppedRecords++;return null;}
 const row={id:state.records.length,parentId:context.parentId,phase,startedMs:performance.now(),endedMs:null,status:'RUNNING'};
 state.records.push(row);return{context,row};
}
function finish(entry,status){if(entry.context.handle.state){entry.row.status=status;entry.row.endedMs=performance.now();}}
function nested(entry,action){return storage.run({handle:entry.context.handle,parentId:entry.row.id},action);}
export function reviewDetailSync(phase,action){
 const entry=begin(phase);if(!entry)return action();
 try{const value=nested(entry,action);finish(entry,'SUCCEEDED');return value;}
 catch(error){finish(entry,'FAILED');throw error;}
}
export function reviewDetailAsync(phase,action){
 const entry=begin(phase);if(!entry)return action();
 try{return nested(entry,action).then(value=>{finish(entry,'SUCCEEDED');return value;},error=>{finish(entry,'FAILED');throw error;});}
 catch(error){finish(entry,'FAILED');throw error;}
}
export function reviewDetailWorker(factory,input,options){
 const state=storage.getStore()?.handle.state;
 if(state&&state.records.filter(r=>r.phase==='review-worker-lifecycle').length>=4){state.droppedRecords++;return factory(input,options);}
 const entry=begin('review-worker-lifecycle');if(!entry)return factory(input,options);
 const row=entry.row;row.requestId=input.requestId;row.worker={status:'PENDING'};row.resultStatus='PENDING';row.closedStatus='PENDING';
 let task;
 try{task=nested(entry,()=>factory(input,{...options,costObservation:PREVIEW_WORKER_COST_VERSION}));}
 catch(error){finish(entry,'FAILED');throw error;}
 const live=()=>!!entry.context.handle.state;
 const failure=error=>({code:typeof error?.code==='string'?error.code.slice(0,128):null,message:String(error?.message??error).slice(0,256)});
 void Promise.resolve(task.workerCost).then(value=>{
  if(!live())return;
  try{row.worker={status:'AVAILABLE',snapshot:parsePreviewWorkerCost(value,input.requestId,value?.handlerStatus==='SUCCEEDED')};}
  catch(error){row.worker={status:'FAILED',error:failure(error)};}
 },error=>{if(live())row.worker={status:'FAILED',error:failure(error)};});
 void task.result.then(()=>{if(live()){row.resultStatus='SUCCEEDED';row.resultSettledMs=performance.now();}},()=>{if(live()){row.resultStatus='FAILED';row.resultSettledMs=performance.now();}});
 void task.closed.then(()=>{if(live()){row.closedStatus='SUCCEEDED';finish(entry,'SUCCEEDED');}},()=>{if(live()){row.closedStatus='FAILED';finish(entry,'FAILED');}});
 return task;
}
export class ReviewDetailObserver{
 #state={records:[],droppedRecords:0};#used=false;#startedMs;#endedMs;#status='NOT_STARTED';
 async run(action){
  if(this.#used)throw Error('REVIEW_DETAIL_ALREADY_USED');this.#used=true;this.#startedMs=performance.now();this.#status='RUNNING';
  const handle={state:this.#state};
  try{const value=await storage.run({handle,parentId:null},action);this.#status='SUCCEEDED';return value;}
  catch(error){this.#status='FAILED';throw error;}
  finally{this.#endedMs=performance.now();handle.state=undefined;}
 }
 snapshot(){
  const complete=this.#used&&this.#status!=='RUNNING'&&this.#state.droppedRecords===0&&this.#state.records.every(r=>r.status!=='RUNNING'&&(r.phase!=='review-worker-lifecycle'||(r.worker.status==='AVAILABLE'&&r.resultStatus!=='PENDING'&&r.closedStatus!=='PENDING')));
  const result={format:'private-review-detail/1',state:this.#status,startedMs:this.#startedMs,endedMs:this.#endedMs,maxRecords:128,maxWorkerRecords:4,maxReturnedBytes:65536,...this.#state,complete,timing:'inclusive-main-wall-intervals-not-additive;worker-clock-independent'};
  if(Buffer.byteLength(JSON.stringify(result))>65536)throw Error('REVIEW_DETAIL_RETURN_CAPACITY');
  return structuredClone(result);
 }
}
