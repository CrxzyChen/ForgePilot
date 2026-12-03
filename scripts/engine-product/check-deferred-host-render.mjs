import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync,cpSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {build} from 'esbuild';
import {DeferredRenderCut} from '../../studio/runtime-host/deferred-render-cut.ts';
import {NativeSessionHost} from '../../studio/runtime-host/native-session-host.ts';
import {createHostPresentationDecoders} from '../../studio/presentation/host-presentation-decoders.ts';
import {packNativeControllerRender} from '../../studio/presentation/native-controller-wire.ts';
import {PlayerSaveStore} from '../../studio/runtime-host/player-save-store.ts';
import {hashFile,runEngineGate} from '../engine/evidence.ts';
const preparedPath=resolve('artifacts/engine-product/N08/studio-engine-profile-prepared-tIrgTV/prepared.json');
const prepared=JSON.parse(readFileSync(preparedPath,'utf8'));
for(const[p,h]of Object.entries(prepared.projectHashes))assert.equal(hashFile(p),h,p);
assert.equal(hashFile(prepared.runtime.path),prepared.runtime.sha256);
const out=mkdtempSync(resolve('artifacts/engine-product/N08/deferred-render-check-'));
const root=join(out,'fixture');cpSync(prepared.project,root,{recursive:true});
const files=[],options={render:true,seed:1801,componentObservation:'presentation-audio2-components/1',collectCommitLedger:true,
 persistence:{root:join(out,'saves'),gameId:'fixture:deferred-render'},
 compilerBackend:{imageInspectorExecutable:join(prepared.app,'target/debug/ai-game-player.exe'),uiFontPath:resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf')}};
const workerUrl=new URL('../../studio/workspace/runtime-session-worker.ts',import.meta.url);
const normalize=value=>{
 const owned=structuredClone(value);
 function visit(v){if(!v||typeof v!=='object'||v instanceof ArrayBuffer||ArrayBuffer.isView(v))return;
  for(const key of Object.keys(v)){if(['session','sessionId'].includes(key))v[key]='session:comparison';else visit(v[key]);}}
 visit(owned);return owned;
};
async function open(extra={}){
 const work={applied:0,ms:0,fail:false};
 const host=await NativeSessionHost.open(root,prepared.runtime.path,{...options,...extra},{workerUrl,decoders(){
  const decoders=createHostPresentationDecoders(),apply=decoders.render.apply.bind(decoders.render);
  decoders.render.apply=(patch,identity)=>{
   if(patch){work.applied++;const started=performance.now();try{
    if(work.fail){work.fail=false;const bad=structuredClone(patch);bad.baseSerial=-1;return apply(bad,identity);}
    return apply(patch,identity);
   }finally{work.ms+=performance.now()-started;}}
   return apply(patch,identity);
  };return decoders;
 }});
 work.applied=0;work.ms=0;return{host,work};
}
const dependencies=await build({entryPoints:[import.meta.filename,workerUrl.pathname.slice(1)],bundle:true,platform:'node',format:'esm',packages:'external',write:false,outdir:join(out,'unused'),metafile:true,logLevel:'silent'});
await runEngineGate('N08','engine-product-development/1','deferred-host-render','REAL_WORKER_ORDERED_POSTCOMMIT_PRESENTATION_NOT_PERFORMANCE_QUALIFICATION',[
 {id:'single-cut-immutable-retention-once-only-failure-and-cancellation',run(){
  let calls=0;const value=Object.freeze({tick:1}),cut=new DeferredRenderCut(()=>{calls++;return value;});
  assert.equal(calls,0);assert.equal(cut.read(),value);assert.equal(cut.read(),value);assert.equal(calls,1);
  cut.cancel(Error('late'));assert.equal(cut.read(),value);
  const failure=Error('failed'),bad=new DeferredRenderCut(()=>{calls++;throw failure;});
  for(let i=0;i<2;i++)assert.throws(()=>bad.read(),e=>e===failure);assert.equal(calls,2);
  const cancelled=new DeferredRenderCut(()=>{throw Error('resurrected');});cancelled.cancel(failure);
  assert.throws(()=>cancelled.read(),e=>e===failure);
  const nested=new DeferredRenderCut(()=>nested.read());assert.throws(()=>nested.read(),/REENTRANT/u);
  return{materializations:2,successfulReads:3,failureNotRetried:true,cancelledNotExecuted:true,reentrancyRejected:true};
 }},
 {id:'paired1200-real-worker-full-state-f64-ui-audio-equivalence-and-critical-work',async run(){
  const sessions=[],rows=[];
  try{
   sessions.push(await open(),await open());
   for(let tick=1;tick<=1200;tick++){
    const replies=[],durations=[],applyCalls=[];
    for(const i of tick%2?[0,1]:[1,0]){
     const {host,work}=sessions[i],before=work.applied,started=performance.now();
     replies[i]=await host.advanceSummary([[]],undefined,undefined,i?'next-publication/1':undefined);
     durations[i]=performance.now()-started;applyCalls[i]=work.applied-before;
    }
    assert.deepEqual(applyCalls,[1,0]);
    const summaries=replies.map(({timing:_timing,...v})=>normalize(v));assert.deepEqual(summaries[0],summaries[1]);
    const frames=sessions.map(({host})=>host.renderSnapshot(1,tick));
    assert.equal(frames[1].tick,tick);
    assert.deepEqual(normalize(frames[0]),normalize(frames[1]));
    const wires=frames.map(f=>packNativeControllerRender(f.payload.controller));
    assert.deepEqual(new Uint8Array(wires[0].values),new Uint8Array(wires[1].values));
    assert.deepEqual(normalize(sessions[0].host.audioSnapshot()),normalize(sessions[1].host.audioSnapshot()));
    assert.deepEqual(normalize(sessions[0].host.takeUiStateChanges()),normalize(sessions[1].host.takeUiStateChanges()));
    assert.equal(sessions[1].work.applied,tick);
    rows.push({tick,first:tick%2?'baseline':'candidate',receiptMs:durations});
   }
   await sessions[0].host.savePersistent('baseline');await sessions[1].host.savePersistent('candidate');
   const store=new PlayerSaveStore(options.persistence.root,options.persistence.gameId);
   assert.equal(store.read('baseline').dataVersion,3);assert.deepEqual(store.read('baseline'),store.read('candidate'));
   files.push(join(out,'saves/baseline.json'),join(out,'saves/candidate.json'));
  }finally{for(const {host}of sessions)await host.close('retire-compiler');}
  assert(sessions.every(({host})=>Object.values(host.residency).every(n=>n===0)));
  const measured=rows.slice(600),mean=i=>measured.reduce((n,r)=>n+r.receiptMs[i],0)/measured.length;
  const summary={samples:600,meanReceiptMs:[mean(0),mean(1)],applyMs:sessions.map(s=>s.work.ms),retiredSessions:2};
  const file=join(out,'paired.json');writeFileSync(file,JSON.stringify({summary,rows},null,2));files.push(file);
  return{ticks:1200,fullF64FramesEqual:1200,criticalRenderApplications:[1200,0],summary};
 }},
 {id:'unconsumed-cut-drains-before-next-reply-and-retained-snapshot-never-reads-new-frame',async run(){
  const {host,work}=await open();
  try{
   await host.advanceSummary([[]],undefined,undefined,'next-publication/1');
   const first=host.renderSnapshot(1,1);assert.equal(work.applied,0);
   await host.advanceSummary([[]],undefined,undefined,'next-publication/1');
   assert.equal(work.applied,1);assert.equal(first.payload.controller.observation.tick,1);
   const second=host.renderSnapshot(1,2);assert.equal(second.payload.controller.observation.tick,2);
   assert.equal(work.applied,2);assert.equal(first.payload.controller.observation.tick,1);
   await assert.rejects(()=>host.advanceSummary([[{action:'input:bad'}]],undefined,undefined,'next-publication/1'),/input-free/u);
   await assert.rejects(()=>host.advanceSummary([[],[]],undefined,undefined,'next-publication/1'),/input-free/u);
  }finally{await host.close('retire-compiler');}
  return{boundedPending:1,orderedTicks:[1,2],retainedFrameImmutable:true,invalidSelectionsRejected:2,retired:host.residency};
 }},
 {id:'delayed-malformed-packet-retains-already-issued-native-receipt-and-blocks-further-ticks',async run(){
  const {host,work}=await open();
  try{
   await host.advanceSummary([[]],undefined,undefined,'next-publication/1');
   const bad=host.renderSnapshot(1,1);work.fail=true;
   const next=host.advanceSummary([[]],undefined,undefined,'next-publication/1');
   assert.throws(()=>bad.payload,/Invalid deferred/u);
   const committed=await next;assert.equal(committed.next_tick,2);assert.equal(host.tick,2);
   assert(host.presentationFailure);assert.equal(host.renderSnapshot(1,2),undefined);
   await assert.rejects(()=>host.advanceSummary([[]]),/Invalid deferred/u);
   assert.throws(()=>bad.payload,/Invalid deferred/u);
  }finally{await host.close('retire-compiler');}
  assert.equal(host.commitLedger.afterTick,2);assert.equal(host.commitLedger.commits.length,2);assert.equal(host.commitLedger.status,'COMPLETE');
  return{knownCommittedTicks:2,nextReceiptPreserved:true,furtherAdvancementRejected:true,ledgerComplete:true,retired:host.residency};
 }},
 {id:'drain-detected-failure-remains-observable-and-close-cancels-unconsumed-snapshot',async run(){
  const {host,work}=await open();
  try{
   await host.advanceSummary([[]],undefined,undefined,'next-publication/1');work.fail=true;
   const committed=await host.advanceSummary([[]],undefined,undefined,'next-publication/1');
   assert.equal(committed.next_tick,2);assert(host.presentationFailure);
   await assert.rejects(()=>host.advanceSummary([[]]),/Invalid deferred/u);
  }finally{await host.close('retire-compiler');}
  const second=await open({collectCommitLedger:false});let snapshot;
  try{await second.host.advanceSummary([[]],undefined,undefined,'next-publication/1');snapshot=second.host.renderSnapshot(1,1);}
  finally{await second.host.close('retire-compiler');}
  assert.equal(second.work.applied,0);assert.throws(()=>snapshot.payload,/closed/iu);
  return{drainFailureObserved:true,unconsumedCancelled:true,materializationAfterClose:0,retiredSessions:2};
 }},
], [...Object.keys(dependencies.metafile.inputs),preparedPath,...Object.keys(prepared.projectHashes),prepared.runtime.path,
 options.compilerBackend.imageInspectorExecutable,options.compilerBackend.uiFontPath,'docs/development/contracts/N08-DEFERRED-HOST-RENDER.json'],()=>files);
await NativeSessionHost.shutdownIdleWorkers();
