import assert from 'node:assert/strict';
import {readFileSync,mkdtempSync,cpSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {NativeSessionHost} from '../../studio/runtime-host/native-session-host.ts';
import {createHostPresentationDecoders} from '../../studio/presentation/host-presentation-decoders.ts';
import {hashFile,runEngineGate} from '../engine/evidence.ts';
const preparedPath=resolve('artifacts/engine-product/N08/studio-engine-profile-prepared-gRN920/prepared.json');
const prepared=JSON.parse(readFileSync(preparedPath,'utf8'));
assert.equal(hashFile(prepared.runtime.path),prepared.runtime.sha256);
const out=mkdtempSync(resolve('artifacts/engine-product/N08/deferred-render-retirement-')),root=join(out,'fixture');
cpSync(prepared.project,root,{recursive:true});
const options={render:true,seed:1801,componentObservation:'presentation-audio2-components/1',collectCommitLedger:true,
 compilerBackend:{imageInspectorExecutable:join(prepared.app,'target/debug/ai-game-player.exe'),uiFontPath:resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf')}};
const ports={workerUrl:new URL('../../studio/workspace/runtime-session-worker.ts',import.meta.url),decoders:createHostPresentationDecoders};
await runEngineGate('N08','engine-product-development/1','deferred-render-retirement','REAL_WORKER_REUSE_AND_INFLIGHT_CANCELLATION_NOT_PERFORMANCE_QUALIFICATION',[
 {id:'quiescent-close-drains-cut-and-reused-worker-cannot-replace-retained-snapshot',async run(){
  const first=await NativeSessionHost.open(root,prepared.runtime.path,options,ports);let second;
  try{
   await first.advanceSummary([[]],undefined,undefined,'next-publication/1');
   const snapshot=first.renderSnapshot(1,1),session=snapshot.sessionId;
   await first.close();assert.equal(first.commitLedger.afterTick,1);
   assert.equal(snapshot.payload.controller.observation.tick,1);
   const prior=structuredClone(snapshot);
   second=await NativeSessionHost.open(root,prepared.runtime.path,options,ports);
   assert.equal(second.tick,0);assert.notEqual(second.identity.session,session);
   await second.advanceSummary([[]],undefined,undefined,'next-publication/1');
   assert.equal(second.renderSnapshot(2,1).payload.controller.observation.tick,1);
   assert.deepEqual(snapshot,prior);
   return{firstClosedLedgerTick:1,reopenedTick:0,retainedPictureImmutable:true};
  }finally{await first.close('retire-compiler');await second?.close('retire-compiler');await NativeSessionHost.shutdownIdleWorkers();}
 }},
 {id:'terminal-close-cancels-pending-cut-and-inflight-request-without-resurrecting-worker',async run(){
  const host=await NativeSessionHost.open(root,prepared.runtime.path,{...options,collectCommitLedger:false},ports);
  try{
   await host.advanceSummary([[]],undefined,undefined,'next-publication/1');
   const snapshot=host.renderSnapshot(1,1);
   const pending=host.advanceSummary([[]],undefined,undefined,'next-publication/1');
   const rejected=assert.rejects(()=>pending,/closed/iu);
   await host.close('retire-compiler');await rejected;
   assert.throws(()=>snapshot.payload,/closed/iu);
   assert.deepEqual(host.residency,{worker:0,native:0,requests:0});
   return{pendingRequestRejected:true,cutCancelled:true,retired:host.residency,inflightAuthorityOutcome:'NOT_OBSERVED_NOT_CLAIMED_UNCOMMITTED'};
  }finally{await host.close('retire-compiler');}
 }},
], [import.meta.filename,'studio/runtime-host/deferred-render-cut.ts','studio/runtime-host/native-session-host.ts',preparedPath,prepared.runtime.path,
 'docs/development/contracts/N08-DEFERRED-HOST-RENDER.json']);
