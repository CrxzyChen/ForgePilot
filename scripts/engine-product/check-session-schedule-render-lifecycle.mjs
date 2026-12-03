import assert from 'node:assert/strict';
import {readFileSync,mkdtempSync,cpSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {NativeStudioRuntime} from '../../studio/workspace/runtime-control-service.ts';
import {NativeSessionHost} from '../../studio/runtime-host/native-session-host.ts';
import {NativeRenderDecoder} from '../../studio/presentation/native-render-bridge.ts';
import {NativeSessionScheduler} from '../../studio/runtime-host/native-session-schedule.ts';
import {CommittedPublicationOwner} from '../../studio/workspace/committed-publication-owner.ts';
import {hashFile,runEngineGate} from '../engine/evidence.ts';
const preparedPath=resolve('artifacts/engine-product/N08/studio-engine-profile-prepared-Q2LIHk/prepared.json');
const original=JSON.parse(readFileSync(preparedPath,'utf8'));
const buildPath=resolve(process.argv[2]),built=JSON.parse(readFileSync(buildPath,'utf8'));
assert.equal(built.status,'PASS');for(const[p,h]of Object.entries({...built.hashes,...built.binaries}))assert.equal(hashFile(p),h,p);
const binary=Object.keys(built.binaries).find(p=>p.endsWith('game-runtime.exe'));assert(binary);
const prepared={...original,runtime:{path:binary,sha256:hashFile(binary)}};
assert.equal(hashFile(prepared.runtime.path),prepared.runtime.sha256);
const out=mkdtempSync(resolve('artifacts/engine-product/N08/session-schedule-render-lifecycle-'));
async function until(test,label){for(let i=0;i<600;i++){if(test())return;await delay(5);}throw Error(label);}
async function fixture(name,run){
 const root=join(out,name);cpSync(prepared.project,root,{recursive:true});
 const s={root,published:[],queued:[],posts:[],settled:[],held:[],applied:[],fail:false,stopClock:false};
 // oxlint-disable-next-line typescript/unbound-method -- Saved prototype methods are called with explicit receivers and restored in finally.
 const advance=NativeSessionHost.prototype.advanceSummary,apply=NativeRenderDecoder.prototype.apply,start=NativeSessionScheduler.prototype.start,publish=CommittedPublicationOwner.prototype.publish;
 NativeSessionHost.prototype.advanceSummary=function(...args){
  s.host=this;const tick=this.tick+args[0].length;s.posts.push({tick,mode:args[3],pending:s.owner?.work.pending??0});
  const pending=advance.apply(this,args);pending.then(()=>s.settled.push(tick),()=>s.settled.push(tick));return pending;
 };
 NativeRenderDecoder.prototype.apply=function(patch,identity){
  if(patch){s.applied.push({tick:identity.tick,posted:s.posts.at(-1)?.tick});
   if(s.fail){s.fail=false;const bad=structuredClone(patch);bad.baseSerial=-1;return apply.call(this,bad,identity);}}
  return apply.call(this,patch,identity);
 };
 NativeSessionScheduler.prototype.start=function(...args){s.clock=this;return start.apply(this,args);};
 CommittedPublicationOwner.prototype.publish=function(value,defer){
  s.owner=this;const result=publish.call(this,value,defer);
  if(defer){s.queued.push(value.tick);s.held.push(value);if(s.stopClock)s.clock.stop();}
  return result;
 };
 const compiler={imageInspectorExecutable:join(prepared.app,'target/debug/ai-game-player.exe'),uiFontPath:resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf')};
 const ledgers=[];
 const runtime=new NativeStudioRuntime(root,prepared.runtime.path,value=>s.published.push(structuredClone(value)),()=>{},compiler,()=>{},
  {version:'studio-commit-collection/1',retired:value=>ledgers.push(value)});
 try{return await run(runtime,s,ledgers);}
 finally{
  s.fail=false;await runtime.stop();
  NativeSessionHost.prototype.advanceSummary=advance;NativeRenderDecoder.prototype.apply=apply;NativeSessionScheduler.prototype.start=start;CommittedPublicationOwner.prototype.publish=publish;
  assert.equal(s.owner.work.pending,0);assert.equal(s.host.residency.native,0);assert.equal(s.host.residency.worker,0);
  assert(ledgers.length>0,'No retired authoritative ledger');
  for(const ledger of ledgers){
   assert(ledger,'Retirement dropped an authoritative ledger');
   assert.equal(ledger.closed,true);assert.equal(ledger.status,'COMPLETE');
   assert.equal(ledger.omitted,0);assert(ledger.commits.length>0);
  }
  for(const snapshot of s.held){const frame=snapshot.renderSnapshot;if(frame)assert.equal(frame.payload.controller.observation.tick,frame.tick);}
 }
}
const start=r=>r.execute('runtime.start',{ticks:1,continuous:false,seed:1801,recordInputs:false});
await runEngineGate('N08','engine-product-development/1','session-schedule-render-lifecycle','ORDINARY_NATIVE_STUDIO_CONTROL_LIFECYCLE_NOT_WINDOW_QUALIFICATION',[
 {id:'paced-wait-is-not-work-overrun-and-real-debt-preserves-input-until-manual-recovery',run:()=>fixture('paced-debt',async(r,s)=>{
  await start(r);await r.execute('runtime.resume',{});
  await until(()=>s.queued.length>=12,'steady paced ticks');
  assert(s.published.filter(v=>v.status==='running'&&v.tick>2).every(v=>!v.diagnostics.some(d=>d.code==='NATIVE_ADVANCE_OVER_BUDGET')));
  const actions=JSON.parse(readFileSync(join(s.root,'scripts/runtime.json'),'utf8')).input_actions;
  const action=Object.entries(actions).find(([,kind])=>kind==='number'||kind==='boolean')?.[0];assert(action);
  const input=r.queueInput({action,value:1});
  // Block only this test's control thread. Its posted native request may finish;
  // the following request must preserve >100ms debt and return queued input.
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,180);
  await until(()=>r.summary().status==='paused','native debt pause');
  const paused=await r.execute('runtime.read_trace',{});
  assert(paused.hostScheduleOverload.initialDebtNs>100_000_000);
  assert.equal(paused.inputAudit.applied,0);assert.equal(paused.pendingInputs,1);
  assert.equal(paused.observation.tick,input.tick);
  await assert.rejects(()=>r.execute('runtime.resume',{}),e=>e.code==='HOST_SCHEDULE_OVERLOAD_DEBT');
  for(let i=0;i<8;i++)await r.execute('runtime.step_tick',{});
  const recovered=await r.execute('runtime.read_trace',{});
  assert.equal(recovered.inputAudit.applied,1);assert.equal(recovered.pendingInputs,0);
  await r.execute('runtime.resume',{});await until(()=>r.summary().tick>recovered.tick,'resumed');
  await r.execute('runtime.pause',{});
  return{softWarningFromPacing:false,debtNs:paused.hostScheduleOverload.initialDebtNs,heldInputTick:input.tick,
   manualRepayment:8,appliedExactlyOnce:true,resumed:true};
 })},
 {id:'immediate-stop-joins-native-control-and-posted-tick-before-full-ledger-retirement',run:()=>fixture('immediate-stop',async(r,s,ledgers)=>{
  await start(r);await r.execute('runtime.resume',{});
  await r.stop();
  assert.equal(s.posts.length,s.settled.length);
  assert.equal(ledgers.length,1);assert(ledgers[0]);
  assert.equal(ledgers[0].commits.length,s.settled.length);
  return{posted:s.posts.length,settled:s.settled.length,ledgerCommits:ledgers[0].commits.length,closed:ledgers[0].closed};
 })},
 {id:'continuous-next-post-precedes-decode-pause-step-restart-immutable-snapshots',run:()=>fixture('controls',async(r,s)=>{
  await start(r);const before=r.summary();await r.execute('runtime.resume',{});
  await until(()=>s.queued.length>=10,'continuous');await r.execute('runtime.pause',{});
  const paused=r.summary();await delay(40);assert.equal(r.summary().tick,paused.tick);
  assert(s.applied.some(row=>row.tick>1&&row.posted===row.tick+1),'No overlapped main render admission');
  await r.execute('runtime.step_tick',{});assert.equal(r.summary().tick,paused.tick+1);
  assert.equal(s.posts.at(-1).mode,undefined);await r.stop();await start(r);
  assert.notEqual(r.summary().sessionId,before.sessionId);
  return{scheduled:s.queued.length,overlapped:s.applied.filter(row=>row.posted===row.tick+1).length,manualImmediate:true,pauseStable:true,restarted:true};
 })},
 {id:'input-bearing-tick-keeps-immediate-presentation-and-audit',run:()=>fixture('input',async(r,s)=>{
  await start(r);
  const actions=JSON.parse(readFileSync(join(s.root,'scripts/runtime.json'),'utf8')).input_actions;
  const action=Object.entries(actions).find(([,kind])=>kind==='number'||kind==='boolean')?.[0];assert(action);
  const input=r.queueInput({action,value:1});await r.execute('runtime.resume',{});
  await until(()=>s.published.some(v=>v.tick===input.tick+1),'input delivery');await r.execute('runtime.pause',{});
  assert.equal(s.posts.find(row=>row.tick===input.tick+1).mode,undefined);
  assert(!s.queued.includes(input.tick+1));const trace=await r.execute('runtime.read_trace',{});
  assert.equal(trace.inputAudit.applied,1);
  return{inputTick:input.tick,committedTick:input.tick+1,immediate:true,auditApplied:1};
 })},
 {id:'deferred-decoder-failure-after-next-dispatch-accounts-actual-commit-and-stops',run:()=>fixture('failure',async(r,s)=>{
  await start(r);await r.execute('runtime.resume',{});await until(()=>s.queued.length>=2,'queued');
  s.fail=true;await until(()=>r.summary().status==='failed','failed state');
  await until(()=>s.settled.length===s.posts.length,'inflight receipt');
  assert.equal(s.owner.work.pending,0);const failed=r.summary();
  assert.equal(failed.tick,s.posts.at(-1).tick);const count=s.posts.length;await delay(50);assert.equal(s.posts.length,count);
  assert.equal(failed.renderSnapshot,undefined);await assert.rejects(()=>r.execute('runtime.resume',{}),/failed|Restart/iu);
  // Failed retained cuts must stay errors; do not treat them as valid historical pictures.
  s.held=s.held.filter(value=>{try{void value.renderSnapshot?.payload;return true;}catch{return false;}});
  await r.stop();await start(r);
  return{knownCommit:failed.tick,postedAndSettled:count,noFurtherTicks:true,failedPictureUnavailable:true,restarted:true};
 })},
 {id:'fallback-materializes-without-following-tick-and-stop-drains',run:()=>fixture('fallback',async(r,s)=>{
  await start(r);s.stopClock=true;await r.execute('runtime.resume',{});
  await until(()=>s.queued.length>0,'queued');const tick=s.queued.at(-1);
  await until(()=>s.published.some(v=>v.tick===tick),'fallback');
  assert.equal(s.owner.work.fallbacks,1);assert.equal(s.posts.at(-1).tick,tick);
  await r.stop();const count=s.published.length;await delay(40);assert.equal(s.published.length,count);
  return{fallbackTick:tick,fallbacks:1,followingTickRequired:false,stopNoStalePublication:true};
 })},
], [import.meta.filename,'studio/runtime-host/deferred-render-cut.ts','studio/runtime-host/native-session-host.ts','studio/workspace/runtime-control-service.ts',
 'studio/workspace/committed-publication-owner.ts',prepared.runtime.path,preparedPath,buildPath,'studio/runtime-host/native-session-schedule.ts','studio/workspace/runtime-session-worker.ts','studio/runtime-host/native-project-session.ts','docs/development/contracts/N08-SESSION-SCHEDULE.json','docs/development/contracts/N08-SESSION-SCHEDULE-RETIREMENT.json','docs/development/contracts/N08-SESSION-SCHEDULE-PACING-DIAGNOSTIC.json','docs/development/contracts/N08-DEFERRED-HOST-RENDER.json']);
await NativeSessionHost.shutdownIdleWorkers();
