import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,cpSync,mkdtempSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {Worker} from 'node:worker_threads';
import {NativeRuntimeOwnerHost} from '../../studio/workspace/runtime-owner-host.ts';
import {StudioCommandRegistry} from '../../studio/workspace/studio-command-registry.ts';
import {ProjectManager} from '../../studio/project/project-manager.ts';
import {hashFile,runEngineGate} from '../engine/evidence.ts';
const preparedPath=resolve('artifacts/engine-product/N08/studio-engine-profile-prepared-I0rO5p/prepared.json');
const p=JSON.parse(readFileSync(preparedPath,'utf8'));
assert.equal(hashFile(p.runtime.path),p.runtime.sha256);
const out=mkdtempSync(resolve('artifacts/engine-product/N08/runtime-owner-lifecycle-'));
const artifacts=[];
async function fixture(name,run) {
 const root=join(out,name);cpSync(p.project,root,{recursive:true});
 const updates=[],ledgers=[];
 const runtime=new NativeRuntimeOwnerHost(root,p.runtime.path,v=>updates.push(v),()=>{},
  {imageInspectorExecutable:join(p.app,'target/debug/ai-game-player.exe'),uiFontPath:resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf')},
  ()=>{}, {version:'studio-commit-collection/1',retired:v=>ledgers.push(v)});
 try{return await run(runtime,{root,updates,ledgers});}
 finally{await runtime.dispose();assert(ledgers.length>0);for(const l of ledgers){assert(l);assert.equal(l.status,'COMPLETE');assert(l.closed);assert.equal(l.omitted,0);}}
}
await runEngineGate('N08','engine-product-development/1','runtime-owner-lifecycle','REAL_CONTROL_WORKER_INPUT_AND_RETIREMENT_NOT_WINDOW_QUALIFICATION',[
 {id:'release-reserve-overflow-fails-closed-and-retirement-bypasses-command-credit',run:()=>fixture('release-overflow',async(r,s)=>{
  await r.execute('runtime.start',{continuous:false,ticks:1,seed:1801});
  const actions=JSON.parse(readFileSync(join(s.root,'scripts/runtime.json'),'utf8')).input_actions;
  const action=Object.entries(actions).find(([,kind])=>kind==='number'||kind==='boolean')?.[0];assert(action);
  const trace=await r.execute('runtime.read_trace',{});
  await r.queueInputAsync({action,value:1,source:'keyboard'});await r.execute('runtime.step_tick',{});
  const burst=Array.from({length:257},()=>r.queueInputAsync({action,value:0,source:'keyboard'}));
  const results=await Promise.allSettled(burst);
  assert(results.every(v=>v.status==='rejected'&&v.reason.code==='RUNTIME_OWNER_RELEASE_LIMIT'));
  assert.equal(r.summary().status,'failed');
  await r.dispose();
  assert.throws(()=>process.kill(trace.hostPid,0),e=>e.code==='ESRCH');
  return{reserve:256,overflow:257,failedClosed:true,nativeRetired:true};
 })},
 {id:'retirement-has-credit-when-ordinary-command-mailbox-is-full',run:()=>fixture('retirement-credit',async(r)=>{
  await r.execute('runtime.start',{continuous:false,ticks:1,seed:1801});
  const requests=Array.from({length:16},()=>r.readSummary());
  await Promise.resolve(); // Let all requests claim credit without receiving replies.
  const retirement=r.dispose();
  const results=await Promise.allSettled([...requests,retirement]);
  assert(results.slice(0,16).every(v=>v.status==='fulfilled'));
  assert.equal(results.at(-1).status,'fulfilled',JSON.stringify(results.at(-1)));
  return{commands:16,retired:true};
 })},
 {id:'physical-release-reaches-native-barrier-when-command-mailbox-is-full',run:()=>fixture('release',async(r,s)=>{
  await r.execute('runtime.start',{continuous:false,ticks:1,seed:1801});
  const actions=JSON.parse(readFileSync(join(s.root,'scripts/runtime.json'),'utf8')).input_actions;
  const action=Object.entries(actions).find(([,kind])=>kind==='number'||kind==='boolean')?.[0];assert(action);
  await r.queueInputAsync({action,value:1,source:'keyboard'});await r.execute('runtime.step_tick',{});
  const reads=Array.from({length:16},()=>r.readSummary());
  const released=r.queueInputAsync({action,value:0,source:'keyboard'});
  const results=await Promise.allSettled([...reads,released]);
  assert.equal(results.at(-1).status,'fulfilled',JSON.stringify(results.at(-1)));
  await r.execute('runtime.step_tick',{});
  await r.queueInputAsync({action,value:1,source:'keyboard'});await r.execute('runtime.step_tick',{});
  for(let i=0;i<256;i++)await r.queueInputAsync({action,value:1,source:'automation'});
  const busy=Array.from({length:16},()=>r.readSummary());
  const deferred=r.queueInputAsync({action,value:0,source:'keyboard'});
  const queued=await Promise.allSettled([...busy,deferred]);
  assert.equal(queued.at(-1).status,'rejected');
  assert.equal(queued.at(-1).reason.code,'NATIVE_INPUT_QUEUE_LIMIT');
  assert.equal(queued.at(-1).reason.details.releaseControl.status,'deferred');
  await r.execute('runtime.step_tick',{});await r.execute('runtime.step_tick',{});
  const final=await r.readSummary();
  assert.equal(final.nativeReleaseControl.pending,0);assert.equal(final.nativeReleaseControl.queued,1);
  assert.equal(final.nativeInput.accepted,260);assert.equal(final.nativeInput.applied,260);
  return{commands:16,releaseDelivered:true,nativeFull:256,deferred:1,applied:260};
 })},
 {id:'main180ms-stall-does-not-stop-authoritative-ticks-and-input-applies-once',run:()=>fixture('stall',async(r,s)=>{
  await r.execute('runtime.start',{continuous:false,ticks:1,seed:1801});
  const initial=await r.readSummary();
  const actions=JSON.parse(readFileSync(join(s.root,'scripts/runtime.json'),'utf8')).input_actions;
  const action=Object.entries(actions).find(([,kind])=>kind==='number'||kind==='boolean')?.[0];assert(action);
  const input=await r.queueInputAsync({action,value:1,tick:initial.tick+5},
   {sessionId:initial.sessionId,generation:initial.generation});
  await r.execute('runtime.resume',{});
  const before=await r.execute('runtime.read_trace',{});
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,180);
  const after=await r.execute('runtime.read_trace',{});
  assert.equal(after.status,'running');assert(after.tick-before.tick>=8,`Only ${after.tick-before.tick} ticks during main stall`);
  assert.equal(after.inputAudit.applied,1);assert.equal(after.pendingInputs,0);
  assert(after.tick>input.tick);
  await r.execute('runtime.pause',{});const paused=await r.readSummary();await delay(40);
  assert.equal((await r.readSummary()).tick,paused.tick);
  return{before:before.tick,after:after.tick,advanced:after.tick-before.tick,acceptedInputTick:input.tick,applied:after.inputAudit.applied,pauseStable:true};
 })},
 {id:'pause-step-restart-stale-input-held-projection-and-complete-ledgers',run:()=>fixture('lifecycle',async(r,s)=>{
  await r.execute('runtime.start',{continuous:false,ticks:1,seed:1801});
  const first=await r.readSummary(),held=s.updates.at(-1),heldTick=held.tick;
  await r.execute('runtime.step_tick',{});assert.equal((await r.readSummary()).tick,first.tick+1);
  await r.execute('runtime.resume',{});await delay(80);await r.execute('runtime.pause',{});
  const paused=await r.readSummary();assert(paused.tick>first.tick+1);assert.equal(held.tick,heldTick);
  if(held.renderSnapshot?.payload.controller)assert.equal(held.renderSnapshot.payload.controller.observation.tick,heldTick);
  await r.execute('runtime.restart',{continuous:false,ticks:1,seed:1801});
  const restarted=await r.readSummary();assert.notEqual(restarted.sessionId,first.sessionId);assert(restarted.generation>first.generation);
  await assert.rejects(()=>r.queueInputAsync({action:'input:stale',value:1},{sessionId:first.sessionId,generation:first.generation}),e=>e.code==='WORKSPACE_RUNTIME_INPUT_STALE');
  await r.stop();assert.equal((await r.readSummary()).status,'stopped');assert.equal(s.ledgers.length,2);
  return{oldSession:first.sessionId,newSession:restarted.sessionId,staleRejected:true,heldTick,ledgers:2};
 })},
 {id:'bounded-publication-credit-fails-closed-and-retires-native-owner',run:()=>fixture('credit',async(r,s)=>{
  await r.execute('runtime.start',{continuous:false,ticks:1,seed:1801});
  const trace=await r.execute('runtime.read_trace',{});
  await r.execute('runtime.resume',{});
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,1400);
  for(let i=0;i<400&&r.summary().status!=='failed';i++)await delay(5);
  assert.equal(r.summary().status,'failed');
  assert.equal(r.summary().diagnostics[0].code,'RUNTIME_OWNER_PUBLICATION_LIMIT');
  await assert.rejects(()=>r.execute('runtime.resume',{}),e=>e.code==='RUNTIME_OWNER_PUBLICATION_LIMIT');
  assert.equal(s.ledgers.length,1);
  let alive=true;for(let i=0;i<300&&alive;i++){try{process.kill(trace.hostPid,0);}catch(e){assert.equal(e.code,'ESRCH');alive=false;}if(alive)await delay(10);}
  assert.equal(alive,false,'Retired native owner remains alive');
  return{terminal:r.summary().diagnostics[0].code,nativeRetired:true,ledger:s.ledgers[0].status};
 })},
 {id:'abrupt-control-worker-exit-invalidates-owner-and-native-pipe-retires',run:async()=>{
  const root=join(out,'crash');cpSync(p.project,root,{recursive:true});let worker;
  const original=Worker.prototype.postMessage;
  Worker.prototype.postMessage=function(message,...args){if(message?.version==='studio-runtime-owner/1'&&message.kind==='request')worker=this;return original.call(this,message,...args);};
  const r=new NativeRuntimeOwnerHost(root,p.runtime.path,()=>{},()=>{},
   {imageInspectorExecutable:join(p.app,'target/debug/ai-game-player.exe'),uiFontPath:resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf')});
  try {
   await r.execute('runtime.start',{continuous:false,ticks:1,seed:1801});
   const trace=await r.execute('runtime.read_trace',{});assert(worker);
   Worker.prototype.postMessage=original;
   await r.execute('runtime.resume',{});
   const pending=r.execute('runtime.read_trace',{});void pending.catch(()=>{});
   await worker.terminate();
   await pending.catch(e=>assert.equal(e.code,'RUNTIME_OWNER_EXITED'));
   assert.equal(r.summary().status,'failed');assert.equal(r.summary().diagnostics[0].code,'RUNTIME_OWNER_EXITED');
   let alive=true;for(let i=0;i<300&&alive;i++){try{process.kill(trace.hostPid,0);}catch(e){assert.equal(e.code,'ESRCH');alive=false;}if(alive)await delay(10);}
   assert.equal(alive,false,'Native child survived its owner/pipe lease');
   return{failed:true,nativeRetired:true,ledger:'UNAVAILABLE_AFTER_ABRUPT_EXIT_NOT_CLAIMED_COMPLETE'};
  } finally {Worker.prototype.postMessage=original;await r.dispose().catch(()=>{});}
 }},
 {id:'ordinary-registry-async-input-and-owner-crash-restart-monotonic-generation',run:async()=>{
  const root=join(out,'registry');cpSync(p.project,root,{recursive:true});let worker;
  const original=Worker.prototype.postMessage;
  Worker.prototype.postMessage=function(message,...args){if(message?.version==='studio-runtime-owner/1'&&message.kind==='request')worker=this;return original.call(this,message,...args);};
  const registry=new StudioCommandRegistry({projectRoot:root,runtimeOwner:'studio-runtime-owner/1',
   kernelCliPath:join(p.app,'target/debug/kernelctl.exe'),worldRuntimePath:p.runtime.path,
   playerExecutablePath:join(p.app,'target/debug/ai-game-player.exe'),uiFontPath:resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf')});
  try{
   await registry.executeAsync('runtime.start',{continuous:false,ticks:1,seed:1801});
   const first=registry.snapshot().runtime;assert(worker);
   Worker.prototype.postMessage=original;
   const actions=JSON.parse(readFileSync(join(root,'scripts/runtime.json'),'utf8')).input_actions;
   const action=Object.entries(actions).find(([,kind])=>kind==='number'||kind==='boolean')?.[0];assert(action);
   const input=await registry.queueRuntimeInputAsync({action,value:1},{projectRoot:root,sessionId:first.sessionId,generation:first.generation});
   assert.equal(input.tick,first.tick);await registry.executeAsync('runtime.step_tick',{});
   await worker.terminate();assert.equal(registry.snapshot().runtime.status,'failed');
   await registry.executeAsync('runtime.stop',{});assert.equal(registry.snapshot().runtime.status,'stopped');
   Worker.prototype.postMessage=function(message,...args){if(message?.version==='studio-runtime-owner/1'&&message.kind==='request')worker=this;return original.call(this,message,...args);};
   await registry.executeAsync('runtime.start',{continuous:false,ticks:1,seed:1801});
   Worker.prototype.postMessage=original;
   await worker.terminate();assert.equal(registry.snapshot().runtime.status,'failed');
   await registry.executeAsync('runtime.restart',{continuous:false,ticks:1,seed:1801});
   const next=registry.snapshot().runtime;assert.notEqual(next.sessionId,first.sessionId);assert(next.generation>first.generation);
   await assert.rejects(()=>registry.queueRuntimeInputAsync({action,value:1},{projectRoot:root,sessionId:first.sessionId,generation:first.generation}),e=>e.code==='WORKSPACE_RUNTIME_INPUT_STALE');
   await registry.executeAsync('runtime.stop',{});
   return{inputTick:input.tick,oldGeneration:first.generation,newGeneration:next.generation,restarted:true};
  }finally{Worker.prototype.postMessage=original;registry.dispose();await delay(100);}
 }},
 {id:'worker-owned-sdk-save-load-generation-and-guest-failure-preserve-original-semantics',run:async()=>{
  const parent=join(out,'persistence'),manager=new ProjectManager({templateRoot:resolve('templates'),storageDirectory:join(parent,'settings'),engineVersion:'test'});
  const project=manager.createProject({parentDirectory:parent,directoryName:'project',name:'Worker persistence',preset:'empty-2d',initializeGit:false});manager.closeProject();
  cpSync(resolve('fixtures/r10/native-render-2d'),project.root,{recursive:true});
  const path=join(project.root,'scripts/runtime.json'),manifest=JSON.parse(readFileSync(path,'utf8'));
  manifest.persistence='native-persistence-mailbox/1';manifest.input_actions['input:load']='number';writeFileSync(path,JSON.stringify(manifest));
  writeFileSync(join(project.root,'input/actions.json'),JSON.stringify({schemaVersion:'1.0.0',actions:[{id:'input:move',bindings:['ArrowRight']},{id:'input:load',bindings:['KeyL']}]}));
  writeFileSync(join(project.root,'scripts/movement.ts'),`export const movement={onFixedUpdate(ctx){if(ctx.tick===0)ctx.setState({save:ctx.requestSave('campaign')});if(ctx.tick>=1&&ctx.readInput('input:load')===1)ctx.requestLoad('campaign');if(ctx.readInput('input:load')===2)throw Error('INJECTED_GUEST_FAILURE');ctx.writeField('fixture:actor','instance:transform','/position/x',ctx.tick);}};`);
  const ledgers=[],r=new NativeRuntimeOwnerHost(project.root,p.runtime.path,()=>{},()=>{},undefined,()=>{},
   {version:'studio-commit-collection/1',retired:v=>ledgers.push(v)});
  try{
   await r.execute('runtime.start',{continuous:false,ticks:1});await r.execute('runtime.resume',{});
   for(let i=0;i<300&&r.summary().tick<8;i++)await delay(5);
   await r.execute('runtime.pause',{});const before=await r.readSummary();assert(before.tick>=8);
   await r.queueInputAsync({action:'input:load',value:1});await r.execute('runtime.resume',{});
   for(let i=0;i<300&&r.summary().generation===before.generation;i++)await delay(5);
   await r.execute('runtime.pause',{});const after=await r.readSummary();assert(after.generation>before.generation);
   const trace=await r.execute('runtime.read_trace',{});assert(trace.restoreInputs);
   await r.queueInputAsync({action:'input:load',value:2});await r.execute('runtime.resume',{});
   for(let i=0;i<300&&r.summary().status!=='failed';i++)await delay(5);
   assert.equal(r.summary().status,'failed');await assert.rejects(()=>r.execute('runtime.resume',{}),/failed|Restart/iu);
   await r.execute('runtime.restart',{continuous:false,ticks:1});
   assert.equal(r.summary().status,'paused');
   return{savedAndRestored:true,oldGeneration:before.generation,newGeneration:after.generation,guestFailureStopped:true,restarted:true};
  }finally{
   await r.dispose();const ledgerPath=join(parent,'ledgers.json');writeFileSync(ledgerPath,JSON.stringify(ledgers,null,2));artifacts.push(ledgerPath);
   assert.equal(ledgers.length,2);
   assert.equal(ledgers[0].status,'INVALID');assert.equal(ledgers[0].failure,'WORLD_RESTORED');
   assert.equal(ledgers[1].status,'COMPLETE');assert.equal(ledgers[1].failure,null);
   for(const l of ledgers){assert(l.closed);assert.equal(l.omitted,0);}
  }
 }},
 {id:'ui2-real-delivery-ack-and-abort-cross-owner-boundary',run:async()=>{
  const root=join(out,'ui2');cpSync(p.project,root,{recursive:true});
  const held=[];let immediate=false;
  const r=new NativeRuntimeOwnerHost(root,p.runtime.path,()=>{},()=>{},
   {imageInspectorExecutable:join(p.app,'target/debug/ai-game-player.exe'),uiFontPath:resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf')},
   (value,signal)=>immediate?undefined:new Promise((resolve,reject)=>{
    held.push({value,signal,resolve});signal.addEventListener('abort',()=>reject(Error('DELIVERY_ABORTED')),{once:true});
   }));
  try{
   await r.execute('runtime.start',{continuous:false,ticks:1,seed:1801});
   const catalog=await r.execute('runtime.ui.documents',{});assert.equal(catalog.version,'native-ui-catalog/5');assert(catalog.documents.length);
   let done=false;
   const opening=r.execute('runtime.ui.open_document',{id:catalog.documents[0].id,viewport:[1280,720]}).finally(()=>{done=true;});
   void opening.catch(()=>{});
   for(let i=0;i<1000&&!held.length;i++)await delay(5);
   assert(held.length);await delay(40);assert.equal(done,false,'UI acknowledged before downstream receipt');
   await r.stop();await assert.rejects(()=>opening);
   assert(held[0].signal.aborted,'Retirement did not abort downstream UI delivery');
   immediate=true;await r.execute('runtime.start',{continuous:false,ticks:1,seed:1801});
   const opened=await r.execute('runtime.ui.open_document',{id:catalog.documents[0].id,viewport:[1280,720]});
   assert.equal(opened.version,'native-ui-view/2');
   await r.execute('runtime.ui.close',{token:opened.token});
   return{ackWaitsForConsumer:true,abortPropagated:true,reopenedAndDelivered:true};
  }finally{immediate=true;for(const h of held)h.resolve();await r.dispose();}
 }},
], [import.meta.filename,preparedPath,p.runtime.path,'docs/development/contracts/N08-RUNTIME-OWNER-WORKER.json','docs/development/contracts/N08-RUNTIME-OWNER-RETIREMENT.json','docs/development/contracts/N08-RUNTIME-OWNER-RESTORE-LEDGER.json','docs/development/contracts/N08-RUNTIME-OWNER-RELEASE-CREDIT.json',
 'studio/workspace/runtime-owner-protocol.ts','studio/workspace/runtime-owner-host.ts','studio/workspace/runtime-owner-worker.ts',
 'studio/workspace/runtime-control-service.ts','studio/workspace/session-host-service.ts','studio/workspace/studio-command-registry.ts'],()=>artifacts);
