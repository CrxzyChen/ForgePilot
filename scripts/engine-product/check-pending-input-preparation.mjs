import assert from 'node:assert/strict';
import {createWorkbenchRuntimeStore} from '../../studio/electron/renderer/workbench-runtime-store.ts';
import {createViewportFrameSource} from '../../studio/electron/renderer/viewport-frame-source.ts';
import {NativeStudioInputAudit} from '../../studio/runtime-host/native-studio-input-audit.ts';
import {runEngineGate} from '../engine/evidence.ts';
await runEngineGate('N08','engine-product-development/1','pending-input-preparation','ADMITTED_INPUT_PREPARATION_HINT_NOT_PERFORMANCE',[
 {id:'acceptance-and-application-are-immediate-after-reliable-consumers',run(){
  const audit=new NativeStudioInputAudit(),tasks=new Map(),order=[];let serial=0;
  const initial={sessionId:'session:one',generation:1,status:'running',sequence:0,tick:0,nativeInput:audit.summary()};
  const s=createWorkbenchRuntimeStore(initial,{request:cb=>{tasks.set(++serial,cb);return serial;},cancel:id=>tasks.delete(id)});
  s.subscribe(()=>order.push('reliable'));s.subscribePresentation(()=>order.push('presentation'));
  s.publish({...initial,sequence:1});const stale=[...tasks.values()][0];
  const id=audit.accept(0,'input:move',1,'automation');s.publish({...initial,sequence:2,nativeInput:audit.summary()});
  assert.equal(tasks.size,0);assert.equal(s.getPresentationSnapshot().nativeInput.queued,1);
  stale();assert.equal(s.getPresentationSnapshot().sequence,2);
  audit.submit([id],0);s.publish({...initial,sequence:3,nativeInput:audit.summary()});assert.equal(tasks.size,1);
  audit.apply([id],0);s.publish({...initial,sequence:4,tick:1,nativeInput:audit.summary()});
  assert.equal(tasks.size,0);assert.equal(s.getPresentationSnapshot().nativeInput.applied,1);
  assert.deepEqual(order,['reliable','reliable','presentation','reliable','reliable','presentation']);
  assert.equal(s.publish({...initial,sequence:1,nativeInput:{...audit.summary(),accepted:100}}),false);
  return{acceptedImmediate:true,appliedImmediate:true,submittedCoalesced:true,staleRejected:true};
 }},
 {id:'pending-only-publication-is-atomic-without-content-invalidation-and-resets',run(){
  const initial={payload:Object.freeze({}),sessionId:'s',generation:1,tick:1,sequence:1};
  const source=createViewportFrameSource(initial),content=source.getContentSnapshot(),observed=[];let contents=0;
  source.subscribeContent(()=>contents++);source.subscribeFrames(()=>observed.push([source.getFrame().tick,source.getInputPending()]));
  source.publish(initial,true);assert.equal(source.getContentSnapshot(),content);
  source.publish({...initial,tick:2,sequence:2},false);assert.equal(contents,0);
  source.publish({...initial,generation:2},true);assert.equal(contents,1);
  source.publish({...initial,generation:2});assert.equal(source.getInputPending(),false);
  assert.deepEqual(observed,[[1,true],[2,false],[1,true],[1,false]]);
  return{contentChanges:contents,observed};
 }},
 {id:'foreign-audit-and-rejected-input-do-not-create-acceptance-boundary',run(){
  const audit=new NativeStudioInputAudit(),tasks=[];const initial={sessionId:'s',generation:1,status:'running',sequence:0,nativeInput:audit.summary()};
  const s=createWorkbenchRuntimeStore(initial,{request:cb=>{tasks.push(cb);return tasks.length;},cancel:()=>{}});s.subscribePresentation(()=>assert.fail('unexpected urgent notification'));
  audit.reject('invalid');s.publish({...initial,sequence:1,nativeInput:audit.summary()});
  const other=new NativeStudioInputAudit();other.accept(0,'input:move',1,'automation');s.publish({...initial,sequence:2,nativeInput:other.summary()});
  assert.equal(s.getPresentationSnapshot(),initial);assert.equal(tasks.length,1);return{otherAuditNotUrgent:true,rejectedNotUrgent:true};
 }},
],[import.meta.filename,'studio/electron/renderer/workbench-runtime-store.ts','studio/electron/renderer/viewport-frame-source.ts','studio/electron/renderer/EngineViewport.tsx','studio/electron/renderer/Workbench.tsx','docs/development/contracts/N08-PENDING-INPUT-PREPARATION.json']);
