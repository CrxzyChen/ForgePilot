/** Private diagnostic observer in one session Worker; no cross-clock timestamps. */
import {writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {threadId} from 'node:worker_threads';
import {HostWaitObserver} from './host-wait-observer.mjs';

export class WorkerWaitObserver extends HostWaitObserver{
 constructor(options={}){
  super({capacity:196608,...options});this.requestId=0;this.beforeTick=0;
  this.identity=undefined;this.file=undefined;this.workerThreadId=threadId;
 }
 beginRequest(id,tick){
  if(this.requestId)this.fail('WORKER_REQUEST_OVERLAP');
  if(!Number.isSafeInteger(id)||id<=0||!Number.isSafeInteger(tick)||tick<0)this.fail('WORKER_REQUEST_IDENTITY');
  this.requestId=id;this.beforeTick=tick;this.owner=this.workerThreadId;this.epoch=1;this.permit=id;
  this.mark(30,tick);
 }
 identify(value){
  if(typeof value?.session!=='string'||typeof value?.revision!=='string'||value.next_tick!==this.beforeTick+1){
   this.fail('WORKER_RESULT_IDENTITY');return;
  }
  if(!this.identity)this.identity={session:value.session,revision:value.revision};
  else if(this.identity.session!==value.session||this.identity.revision!==value.revision)this.fail('WORKER_RESULT_OWNER_CHANGED');
 }
 finishRequest(id){
  if(this.requestId!==id)this.fail('WORKER_FINISH_IDENTITY');
  this.mark(39);this.requestId=0;this.owner=0;this.epoch=0;this.permit=0;
 }
 nativeRequest(command){
  if(!this.requestId||!['advance','advance_controller'].includes(command?.op))return 0;
  const request=command.op==='advance_controller'?command.request?.advance:command.request;
  if(request?.expected_tick!==this.beforeTick||request?.ticks!==1){this.fail('NATIVE_REQUEST_TICK');return 0;}
  this.mark(40);return this.requestId;
 }
 markRequest(id,kind,value=0){
  if(!id)return;
  if(id!==this.requestId){this.fail('STALE_NATIVE_REQUEST');return;}
  this.mark(kind,value);
 }
 sealWorker(){
  return{...super.seal(),identity:'n08-worker-reply-phases/1',threadId:this.workerThreadId,
   requestId:this.requestId,sessionIdentity:this.identity};
 }
 sealToFile(){
  if(this.file)return this.file;
  const output=process.env.N08_WINDOW_OUTPUT;
  if(!output)throw Error('WORKER_DIAGNOSTIC_OUTPUT_MISSING');
  this.file=join(output,`worker-wait-${this.workerThreadId}.json`);
  writeFileSync(this.file,JSON.stringify(this.sealWorker()),{flag:'wx'});
  return this.file;
 }
}
