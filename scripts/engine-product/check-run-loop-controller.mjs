import assert from 'node:assert/strict';
import {cpSync,mkdtempSync,readFileSync,writeFileSync,readdirSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {build} from 'esbuild';
import {NativeStudioRuntime} from '../../studio/workspace/runtime-control-service.ts';
import {NativeRuntimeOwnerHost} from '../../studio/workspace/runtime-owner-host.ts';
import {NativeSessionHost} from '../../studio/workspace/session-host-service.ts';
import {NativeSessionHost as HostImplementation} from '../../studio/runtime-host/native-session-host.ts';
import {NativeProjectSession} from '../../studio/workspace/project-session-service.ts';
import {readNativeInputLog} from '../../studio/runtime-host/native-input-recording.ts';
import {ProjectManager} from '../../studio/project/project-manager.ts';
import {StudioCommandRegistry} from '../../studio/workspace/studio-command-registry.ts';
import {hashFile,runEngineGate} from '../engine/evidence.ts';

const read=p=>JSON.parse(readFileSync(p,'utf8'));
const buildPath=resolve(process.argv[2]),built=read(buildPath);assert.equal(built.status,'PASS');
for(const[p,h]of Object.entries({...built.hashes,...built.binaries}))assert.equal(hashFile(p),h,p);
const executable=Object.keys(built.binaries).find(p=>p.endsWith('game-runtime.exe'));assert(executable);
const output=mkdtempSync(resolve('artifacts/engine-product/N08/run-loop-controller-'));
const files=dir=>readdirSync(dir,{withFileTypes:true}).flatMap(e=>e.isDirectory()?files(join(dir,e.name)):[join(dir,e.name)]);
const deps=await build({entryPoints:[import.meta.filename],bundle:true,platform:'node',format:'esm',packages:'external',write:false,metafile:true,logLevel:'silent'});
const keys=[{object:'fixture:actor',component:'instance:transform'}];
const until=async predicate=>{for(let i=0;i<1000;i++){if(predicate())return;await delay(5);}throw Error('Expected controller state did not arrive.');};
function fixture(name,persistence){
  const parent=join(output,name),manager=new ProjectManager({templateRoot:resolve('templates'),storageDirectory:join(parent,'settings'),engineVersion:'test'});
  const project=manager.createProject({parentDirectory:parent,directoryName:'project',name,preset:'empty-2d',initializeGit:false});manager.closeProject();
  cpSync(resolve('fixtures/r10/native-render-2d'),project.root,{recursive:true});
  const path=join(project.root,'scripts/runtime.json'),manifest=read(path);manifest.input_actions['input:control']='number';
  if(persistence)manifest.persistence='native-persistence-mailbox/1';writeFileSync(path,JSON.stringify(manifest));
  writeFileSync(join(project.root,'input/actions.json'),JSON.stringify({schemaVersion:'1.0.0',actions:[{id:'input:move',bindings:['ArrowRight']},{id:'input:control',bindings:['KeyL']}]}));
  writeFileSync(join(project.root,'scripts/movement.ts'),`export const movement={onFixedUpdate(ctx){
    const state=ctx.getState()??{},control=ctx.readInput('input:control')??0;
    ${persistence?`if(state.request)ctx.takePersistenceResult(state.request);let request=null;
    if(ctx.tick===0)request=ctx.requestSave('campaign');
    if(control===1&&state.control!==control)request=ctx.requestLoad('campaign');
    if(control===3&&state.control!==control)request=ctx.requestSave('again');
    ctx.setState({control,request});`:''}
    if(control===2)throw Error('INJECTED_GUEST_FAILURE');
    ctx.writeField('fixture:actor','instance:transform','/position/x',(ctx.readInput('input:move')??0)+ctx.tick);
  }};`);
  return project.root;
}
async function open(name,worker=false,persistence=false){
  const root=fixture(name,persistence),publications=[],ledgers=[],Type=worker?NativeRuntimeOwnerHost:NativeStudioRuntime;
  const runtime=new Type(root,executable,value=>publications.push(structuredClone(value)),undefined,undefined,undefined,
    {version:'studio-commit-collection/1',retired:report=>ledgers.push(report)},0,{version:'native-run-loop/1'});
  return{root,runtime,publications,ledgers,worker};
}
const start=(s,record=false)=>s.runtime.execute('runtime.start',{ticks:1,continuous:false,...(record?{recordInputs:true}:{})});
const trace=s=>s.runtime.execute('runtime.read_trace',{});
async function close(s){await s.runtime.stop();if(s.worker)await s.runtime.dispose();}
const cases=[];
for(const worker of [false,true]){
  const label=worker?'owner-worker':'controller';
  cases.push({id:label+'-native-input-recording-observation-stop-and-reopen',async run(){
    const s=await open(label+'-record',worker);try{
      await start(s,true);assert.equal(s.runtime.summary().tick,1);assert.equal(s.runtime.summary().status,'paused');
      const a=await s.runtime.queueInputAsync({action:'input:move',value:7,tick:4});
      const b=await s.runtime.queueInputAsync({action:'input:move',value:3,tick:2});
      const observed=await s.runtime.execute('runtime.read_trace',{components:keys});assert.equal(observed.observation.tick,1);
      const current=s.runtime.summary();await s.runtime.execute('runtime.advance_ticks',{sessionId:current.sessionId,generation:current.generation,expectedTick:current.tick,ticks:5});
      const before=await s.runtime.execute('runtime.read_trace',{components:keys});assert.equal(before.inputAudit.applied,2);
      assert.deepEqual(before.inputAudit.events.filter(e=>e.stage==='applied').map(e=>[e.sequence,e.tick]),[[b.inputSequence,2],[a.inputSequence,4]]);
      const id=s.runtime.summary();const exported=await s.runtime.execute('runtime.export_input_log',{sessionId:id.sessionId,generation:id.generation,expectedTick:id.tick});
      const {log}=readNativeInputLog(s.root,exported.inputLogId);assert.deepEqual(log.recipe.inputs.map(i=>[i.tick,i.value]),[[2,3],[4,7]]);
      const replay=await NativeProjectSession.open(s.root,executable,{seed:log.recipe.seed,observe:true});try{
        for(let tick=0;tick<log.recipe.ticks;tick++)await replay.advance([log.recipe.inputs.filter(i=>i.tick===tick).map(({tick:_tick,...input})=>input)]);
        assert.deepEqual(replay.observe(keys).components,before.observation.components);
      }finally{await replay.close();}
      await s.runtime.execute('runtime.resume',{});await until(()=>s.runtime.summary().tick>=15||s.runtime.summary().status==='failed');
      assert.equal(s.runtime.summary().status,'running');await s.runtime.execute('runtime.pause',{});
      const paused=s.runtime.summary().tick;await delay(40);assert.equal(s.runtime.summary().tick,paused);
      const pending=await s.runtime.queueInputAsync({action:'input:move',value:9,tick:paused+10});
      await s.runtime.stop();const stopped=await trace(s);assert.equal(stopped.inputAudit.cancelled,1);assert.equal(stopped.inputAudit.unconfirmed,0);
      assert(stopped.inputAudit.events.some(e=>e.stage==='cancelled'&&e.sequence===pending.inputSequence));
      assert.equal(s.ledgers.at(-1).status,'COMPLETE');await start(s);assert.notEqual(s.runtime.summary().sessionId,id.sessionId);
      return{recordedInputs:2,replayEqual:true,observationPreservedTargets:true,confirmedStopCancellation:1,reopened:true};
    }finally{await close(s);}
  }});
  cases.push({id:label+'-continuous-persistence-replacement-and-physical-release',async run(){
    const s=await open(label+'-save',worker,true);try{
      await start(s);assert.equal(s.runtime.summary().tick,1);
      await s.runtime.queueInputAsync({action:'input:move',value:1,source:'keyboard'});
      await s.runtime.execute('runtime.resume',{});await until(()=>s.runtime.summary().tick>=8||s.runtime.summary().status==='failed');
      await s.runtime.execute('runtime.pause',{});const generation=s.runtime.summary().generation;
      await s.runtime.queueInputAsync({action:'input:control',value:1});
      const old=await s.runtime.queueInputAsync({action:'input:move',value:9,tick:s.runtime.summary().tick+8});
      await s.runtime.execute('runtime.resume',{});await until(()=>s.runtime.summary().generation>generation||s.runtime.summary().status==='failed');
      assert.notEqual(s.runtime.summary().status,'failed');await s.runtime.execute('runtime.pause',{});
      const changed=await trace(s);assert(changed.inputAudit.events.some(e=>e.stage==='cancelled'&&e.sequence===old.inputSequence));
      assert.equal(changed.streamPersistence.status,'replaced');assert(changed.restoreInputs.synchronized.length>0);
      await s.runtime.queueInputAsync({action:'input:move',value:0,source:'keyboard'});
      await s.runtime.execute('runtime.step_tick',{});const final=await trace(s);assert.equal(final.inputAudit.unconfirmed,0);
      return{saved:true,worldReplaced:true,physicalStateSynchronized:true,releaseApplied:true};
    }finally{await close(s);}
  }});
  cases.push({id:label+'-failed-guest-retains-uncommitted-input-until-confirmed-stop',async run(){
    const s=await open(label+'-failure',worker);try{
      await start(s);const input=await s.runtime.queueInputAsync({action:'input:control',value:2});
      await s.runtime.execute('runtime.resume',{});await until(()=>s.runtime.summary().status==='failed');
      const failed=await trace(s);assert.equal(failed.tick,input.tick);assert.equal(failed.inputAudit.applied,0);
      await assert.rejects(s.runtime.execute('runtime.resume',{}));await s.runtime.stop();
      const stopped=await trace(s);assert.equal(stopped.inputAudit.cancelled,1);assert.equal(stopped.inputAudit.unconfirmed,0);
      return{failedTickNotCommitted:true,knownPendingInputCancelledAtStop:true};
    }finally{await close(s);}
  }});
}
cases.push({id:'native-release-reserve-survives-full-regular-mailbox',async run(){
  const s=await open('release-capacity');try{
    await start(s);await s.runtime.queueInputAsync({action:'input:move',value:1,source:'keyboard'});await s.runtime.execute('runtime.step_tick',{});
    for(let i=0;i<256;i++)await s.runtime.queueInputAsync({action:'input:move',value:i});
    await assert.rejects(s.runtime.queueInputAsync({action:'input:move',value:5}),e=>e.code==='NATIVE_INPUT_QUEUE_LIMIT');
    const release=await s.runtime.queueInputAsync({action:'input:move',value:0,source:'keyboard'});
    assert.equal(release.tick,s.runtime.summary().tick+1);
    await s.runtime.execute('runtime.step_tick',{});await s.runtime.execute('runtime.step_tick',{});
    const t=await trace(s);assert.equal(t.inputAudit.applied,258);assert.equal(t.nativeStream.pendingInputs,0);
    assert.equal(s.runtime.summary().nativeInputPolicy.version,'native-studio-input-queue/3');
    return{regularCapacity:256,releaseReserveUsed:true,noDroppedInputs:true};
  }finally{await close(s);}
}});
cases.push({id:'input-and-stop-race-drains-accepted-native-receipts-before-audit-retirement',async run(){
  for(let n=0;n<4;n++){
    const s=await open('stop-race-'+n);try{
      await start(s);await s.runtime.execute('runtime.resume',{});
      const input=s.runtime.queueInputAsync({action:'input:move',value:n});const stop=s.runtime.stop();
      const [accepted,retired]=await Promise.allSettled([input,stop]);assert.equal(retired.status,'fulfilled');
      const t=await trace(s);assert.equal(t.inputAudit.unconfirmed,0);
      if(accepted.status==='fulfilled')assert.equal(t.inputAudit.applied+t.inputAudit.cancelled,1);
      assert.equal(s.ledgers.at(-1).status,'COMPLETE');
    }finally{await close(s);}
  }
  return{races:4,allAcceptedAccounted:true};
}});
cases.push({id:'manual-scene-switch-cancels-native-future-input-and-synchronizes-held-key',async run(){
  const s=await open('manual-scene');try{
    const manifest=read(join(s.root,'scripts/runtime.json'));writeFileSync(join(s.root,'scripts/next.json'),JSON.stringify(manifest));
    writeFileSync(join(s.root,'scripts/scenes.json'),JSON.stringify({version:'native-scene-catalog/1',scenes:{'fixture:next':{manifest:'scripts/next.json'}}}));
    await start(s);await s.runtime.queueInputAsync({action:'input:move',value:1,source:'keyboard'});await s.runtime.execute('runtime.step_tick',{});
    const old=await s.runtime.queueInputAsync({action:'input:move',value:9,tick:8}),before=s.runtime.summary();
    const switched=await s.runtime.execute('runtime.switch_scene',{sceneId:'fixture:next',sessionId:before.sessionId,generation:before.generation,expectedTick:before.tick});
    assert.equal(switched.transition.status,'switched');assert.equal(s.runtime.summary().tick,0);
    const after=await trace(s);assert(after.inputAudit.events.some(e=>e.stage==='cancelled'&&e.sequence===old.inputSequence));
    assert.deepEqual(after.restoreInputs.synchronized.map(i=>i.value),[1]);
    await s.runtime.execute('runtime.step_tick',{});assert.equal((await trace(s)).inputAudit.unconfirmed,0);
    return{newWorldStartsAtZero:true,cancelledOldInput:true,heldKeyApplied:true};
  }finally{await close(s);}
}});
cases.push({id:'lost-input-acceptance-remains-unconfirmed-and-restart-joins-real-process-retirement',async run(){
  const s=await open('unknown-input');
  // oxlint-disable-next-line typescript/unbound-method -- Invoked with the host as explicit this and restored in finally.
  const original=HostImplementation.prototype.queueRunLoopInput;
  try{
    await start(s);const pid=(await trace(s)).hostPid;
    HostImplementation.prototype.queueRunLoopInput=async function(...args){await original.apply(this,args);process.kill(this.pid);throw Error('INJECTED_LOST_ACCEPTANCE');};
    await assert.rejects(s.runtime.queueInputAsync({action:'input:move',value:1}),/INJECTED_LOST_ACCEPTANCE/);
    let stopFailure;try{await s.runtime.stop();}catch(error){stopFailure=String(error);await s.runtime.stop();}
    const stopped=await trace(s);
    assert.equal(stopped.inputAudit.rejected,0);assert.equal(stopped.nativeStream.unconfirmedAdmissions,1);
    assert.throws(()=>process.kill(pid,0),/ESRCH/);
    HostImplementation.prototype.queueRunLoopInput=original;await start(s);assert.equal(s.runtime.summary().status,'paused');
    return{unknownAdmission:1,notFalselyRejected:true,realProcessGone:true,restarted:true,stopFailure:stopFailure??null};
  }finally{HostImplementation.prototype.queueRunLoopInput=original;await close(s);}
}});
cases.push({id:'physical-release-during-save-boundary-is-retained-and-applied-after-host-io',async run(){
  const s=await open('release-during-save',false,true);
  // oxlint-disable-next-line typescript/unbound-method -- Invoked with explicit this and restored in finally.
  const original=HostImplementation.prototype.serviceRunLoopPersistence;
  let release,entered;const gate=new Promise(r=>release=r),reached=new Promise(r=>entered=r);
  try{
    await start(s);await s.runtime.queueInputAsync({action:'input:move',value:1,source:'keyboard'});await s.runtime.execute('runtime.step_tick',{});
    HostImplementation.prototype.serviceRunLoopPersistence=async function(...args){const result=await original.apply(this,args);entered();await gate;return result;};
    await s.runtime.queueInputAsync({action:'input:control',value:3});
    const step=s.runtime.execute('runtime.step_tick',{});void step.catch(()=>{});
    await Promise.race([reached,step.then(()=>{throw Error('Missing save interception.');})]);
    await assert.rejects(s.runtime.queueInputAsync({action:'input:move',value:0,source:'keyboard'}),e=>e.details?.releaseControl?.status==='deferred');
    release();await step;await s.runtime.execute('runtime.step_tick',{});
    const t=await trace(s);assert.equal(t.nativeReleaseControl.pending,0);assert.equal(t.nativeReleaseControl.deferred,1);
    const last=t.inputAudit.events.filter(e=>e.stage==='accepted').at(-1);assert.equal(last.value,0);
    assert(t.inputAudit.events.some(e=>e.stage==='applied'&&e.sequence===last.sequence));
    return{deferredRelease:1,appliedAfterSave:true,noStuckKey:true};
  }finally{release();HostImplementation.prototype.serviceRunLoopPersistence=original;await close(s);}
}});
cases.push({id:'ordinary-registry-selects-autonomous-owner-and-rejects-stale-input',async run(){
  const root=fixture('registry',false),registry=new StudioCommandRegistry({projectRoot:root,runtimeOwner:'studio-runtime-owner/1',
    runtimeExecution:'native-run-loop/1',kernelCliPath:resolve('target/debug/kernelctl.exe'),worldRuntimePath:executable,
    playerExecutablePath:resolve('target/debug/ai-game-player.exe'),uiFontPath:resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf')});
  try{
    await registry.executeNativeLive('runtime.run',{continuous:false,ticks:1});
    const first=await registry.executeNativeLive('runtime.read_state',{});
    assert.equal(first.nativeInputPolicy.version,'native-studio-input-queue/3');
    const accepted=await registry.queueRuntimeInputAsync({action:'input:move',value:2},{projectRoot:root,sessionId:first.sessionId,generation:first.generation});
    await registry.executeNativeLive('runtime.step_tick',{});
    const t=await registry.executeNativeLive('runtime.read_trace',{});assert.equal(t.inputAudit.applied,1);assert.equal(t.tick,accepted.tick+1);
    await registry.executeNativeLive('runtime.restart',{continuous:false,ticks:1});
    await assert.rejects(registry.queueRuntimeInputAsync({action:'input:move',value:3},{projectRoot:root,sessionId:first.sessionId,generation:first.generation}),e=>e.code==='WORKSPACE_RUNTIME_INPUT_STALE');
    await registry.executeNativeLive('runtime.stop',{});
    return{ordinaryRegistry:true,nativeAdmissionPolicy:3,staleGenerationRejected:true};
  }finally{registry.dispose();await delay(100);}
}});
cases.push({id:'invalid-editor-observation-does-not-pause-or-retire-live-simulation',async run(){
  const s=await open('invalid-observation');try{
    await start(s);await s.runtime.execute('runtime.resume',{});
    await assert.rejects(s.runtime.execute('runtime.read_trace',{components:[{object:'bad',component:'bad'}]}),e=>e.code==='NATIVE_OBSERVATION_INPUT');
    assert.equal(s.runtime.summary().status,'running');await until(()=>s.runtime.summary().tick>=5);
    await s.runtime.execute('runtime.pause',{});return{rejectedBeforeBoundary:true,simulationContinued:true};
  }finally{await close(s);}
}});
cases.push({id:'stop-during-editor-observation-joins-cancellation-and-reopens',async run(){
  const s=await open('observe-stop');
  // oxlint-disable-next-line typescript/unbound-method -- Invoked with explicit this and restored in finally.
  const original=HostImplementation.prototype.observeNative;
  let release,entered;const gate=new Promise(r=>release=r),reached=new Promise(r=>entered=r);
  let observing,stopping;
  try{
    await start(s);await s.runtime.queueInputAsync({action:'input:move',value:1,tick:20});
    HostImplementation.prototype.observeNative=async function(...args){entered();await gate;return original.apply(this,args);};
    observing=s.runtime.execute('runtime.read_trace',{components:[{object:'fixture:actor',component:'instance:transform'}]});void observing.catch(()=>{});
    await Promise.race([reached,observing.then(()=>{throw Error('Missing observation interception.');})]);
    stopping=s.runtime.stop();void stopping.catch(()=>{});
    await delay(25);release();
    await assert.rejects(observing,e=>['RUNTIME_SESSION_STALE','NATIVE_LIFECYCLE_CLOSED'].includes(e.code));
    await stopping;const t=await trace(s);
    assert.equal(t.inputAudit.cancelled,1);assert.equal(t.inputAudit.unconfirmed,0);assert.equal(t.nativeStream.pendingInputs,0);
    HostImplementation.prototype.observeNative=original;await start(s);assert.equal(s.runtime.summary().status,'paused');
    return{confirmedCancellation:1,unconfirmed:0,reopened:true};
  }finally{release();HostImplementation.prototype.observeNative=original;await Promise.allSettled([observing,stopping]);await close(s);}
}});
cases.push({id:'stop-during-observation-readmission-accounts-both-native-and-cold-cancellations',async run(){
  const s=await open('readmit-stop');
  // oxlint-disable-next-line typescript/unbound-method -- Invoked with explicit this and restored in finally.
  const original=HostImplementation.prototype.queueRunLoopInput;
  let release,entered;const gate=new Promise(r=>release=r),reached=new Promise(r=>entered=r);
  let observing,stopping;
  try{
    await start(s);for(let i=0;i<3;i++)await s.runtime.queueInputAsync({action:'input:move',value:i,tick:20+i});
    HostImplementation.prototype.queueRunLoopInput=async function(...args){const result=await original.apply(this,args);entered();await gate;return result;};
    observing=s.runtime.execute('runtime.read_trace',{components:[{object:'fixture:actor',component:'instance:transform'}]});void observing.catch(()=>{});
    await Promise.race([reached,observing.then(()=>{throw Error('Missing re-admission interception.');})]);
    stopping=s.runtime.stop();void stopping.catch(()=>{});await delay(25);release();
    await assert.rejects(observing,e=>e.code==='NATIVE_LIFECYCLE_CLOSED');await stopping;
    const t=await trace(s);assert.equal(t.inputAudit.cancelled,3);assert.equal(t.inputAudit.unconfirmed,0);
    assert.equal(t.nativeStream.pendingInputs,0);assert.equal(t.nativeStream.ordinary,0);
    HostImplementation.prototype.queueRunLoopInput=original;await start(s);assert.equal(s.runtime.summary().status,'paused');
    return{nativeRetirementCancellation:1,coldCancellation:2,unconfirmed:0,reopened:true};
  }finally{release();HostImplementation.prototype.queueRunLoopInput=original;await Promise.allSettled([observing,stopping]);await close(s);}
}});
try{
  await runEngineGate('N08','engine-product-development/1','run-loop-controller','BASELINE',cases.map(c=>({...c,async run(){
    console.log('START '+c.id);try{const value=await c.run();console.log('PASS '+c.id);return value;}catch(error){console.log('FAIL '+c.id+' '+String(error));throw error;}
  }})),[...Object.keys(deps.metafile.inputs).map(p=>resolve(p)),buildPath,executable,
    resolve('studio/workspace/runtime-owner-worker.ts'),resolve('studio/workspace/runtime-session-worker.ts'),
    resolve('docs/development/contracts/N08-RUN-LOOP-CONTROLLER.json'),
    resolve('docs/development/contracts/N08-RUN-LOOP-OBSERVATION-RETIREMENT.json')],()=>files(output));
}finally{await NativeSessionHost.shutdownIdleWorkers();}
