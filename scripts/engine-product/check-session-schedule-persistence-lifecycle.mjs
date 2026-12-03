import assert from 'node:assert/strict';
import {cpSync, mkdtempSync, readFileSync, writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {NativeStudioRuntime} from '../../studio/workspace/runtime-control-service.ts';
import {CommittedPublicationOwner} from '../../studio/workspace/committed-publication-owner.ts';
import {NativeSessionHost} from '../../studio/runtime-host/native-session-host.ts';
import {NativeSessionScheduler} from '../../studio/runtime-host/native-session-schedule.ts';
import {ProjectManager} from '../../studio/project/project-manager.ts';
import {hashFile,runEngineGate} from '../engine/evidence.ts';
const output=mkdtempSync(resolve('artifacts/engine-product/N08/session-schedule-persistence-lifecycle-'));
const buildPath=resolve(process.argv[2]),built=JSON.parse(readFileSync(buildPath,'utf8'));
assert.equal(built.status,'PASS');for(const[p,h]of Object.entries({...built.hashes,...built.binaries}))assert.equal(hashFile(p),h,p);
const binary=Object.keys(built.binaries).find(p=>p.endsWith('game-runtime.exe'));assert(binary);
const cases=[];
async function until(test,message){for(let i=0;i<500;i++){if(test())return;await delay(5);}throw Error(message);}
async function fixture(name,run){
 const parent=join(output,name), manager=new ProjectManager({templateRoot:resolve('templates'),storageDirectory:join(parent,'settings'),engineVersion:'test'});
 const project=manager.createProject({parentDirectory:parent,directoryName:'project',name,preset:'empty-2d',initializeGit:false});manager.closeProject();
 cpSync(resolve('fixtures/r10/native-render-2d'),project.root,{recursive:true});
 const path=join(project.root,'scripts/runtime.json'),manifest=JSON.parse(readFileSync(path,'utf8'));
 manifest.persistence='native-persistence-mailbox/1';manifest.input_actions['input:load']='number';writeFileSync(path,JSON.stringify(manifest));
 writeFileSync(join(project.root,'input/actions.json'),JSON.stringify({schemaVersion:'1.0.0',actions:[{id:'input:move',bindings:['ArrowRight']},{id:'input:load',bindings:['KeyL']}]}));
 writeFileSync(join(project.root,'scripts/movement.ts'),`export const movement={onFixedUpdate(ctx){if(ctx.tick===0)ctx.setState({save:ctx.requestSave('campaign')});if(ctx.tick>=1&&ctx.readInput('input:load')===1)ctx.requestLoad('campaign');if(ctx.readInput('input:load')===2)throw Error('INJECTED_GUEST_FAILURE');ctx.writeField('fixture:actor','instance:transform','/position/x',ctx.tick);}};`);
 const state={delivered:[],held:[],pending:[],posts:[],settled:[],fault:false,throws:0,stopClock:false,clock:undefined,owner:undefined,latestRequested:-1};
 // oxlint-disable-next-line typescript/unbound-method -- Each saved method is invoked with explicit this and restored in finally.
 const publish=CommittedPublicationOwner.prototype.publish,start=NativeSessionScheduler.prototype.start,advance=NativeSessionHost.prototype.advancePersistent;
 CommittedPublicationOwner.prototype.publish=function(value,defer){state.owner=this;const result=publish.call(this,value,defer);if(defer){state.pending.push(value);state.held.push({ref:value,copy:structuredClone(value)});if(state.stopClock)state.clock.stop();}return result;};
 NativeSessionScheduler.prototype.start=function(...args){state.clock=this;return start.apply(this,args);};
 NativeSessionHost.prototype.advancePersistent=function(frames,...args){const tick=this.tick+frames.length;state.latestRequested=tick;state.posts.push({tick,pending:state.owner?.work.pending??0});const promise=advance.call(this,frames,...args);promise.then(()=>state.settled.push(tick),()=>state.settled.push(tick));return promise;};
 const runtime=new NativeStudioRuntime(project.root,binary,value=>{if(state.fault&&(state.fault==='always'||value.tick<state.latestRequested)&&value.status!=='stopped'){state.throws++;if(state.fault!=='always')state.fault=false;throw Error('INJECTED_PUBLICATION_FAILURE');}state.delivered.push(structuredClone(value));});
 try {return await run(runtime,state);}
 finally {state.fault=false;await runtime.stop();CommittedPublicationOwner.prototype.publish=publish;NativeSessionScheduler.prototype.start=start;NativeSessionHost.prototype.advancePersistent=advance;for(const row of state.held)assert.deepEqual(row.ref,row.copy,'held committed summary mutated');for(let i=1;i<state.delivered.length;i++)assert(state.delivered[i].sequence>state.delivered[i-1].sequence,'publication ordering');assert.equal(state.owner.work.pending,0);}
}
const start=r=>r.execute('runtime.start',{ticks:1,continuous:false});
cases.push({id:'continuous-pause-manual-stop-reopen-immutable-snapshots',run:()=>fixture('controls',async(r,s)=>{
 await start(r);const first=r.summary();assert.equal(first.tick,1);assert(s.delivered.some(v=>v.tick===1));
 await r.execute('runtime.resume',{});await until(()=>s.pending.length>=8,'scheduled publication');await r.execute('runtime.pause',{});const paused=r.summary();assert.equal(paused.status,'paused');assert.equal(s.owner.work.pending,0);await delay(40);assert.equal(r.summary().tick,paused.tick);
 await r.execute('runtime.step_tick',{});assert.equal(r.summary().tick,paused.tick+1);assert.equal(s.delivered.at(-1).tick,paused.tick+1);const count=s.pending.length;await r.execute('runtime.resume',{});await until(()=>s.pending.length>count,'resume pending');await r.stop();const stopped=s.delivered.length;await delay(40);assert.equal(s.delivered.length,stopped);await start(r);assert(r.summary().generation>first.generation);assert.notEqual(r.summary().sessionId,first.sessionId);assert(s.posts.some(p=>p.pending===1),'next RPC dispatch must precede previous publication');return{scheduled:s.pending.length,postBeforeDrain:s.posts.filter(p=>p.pending===1).length,manualImmediate:true,stopTailDrained:true,reopened:true,immutableSnapshots:s.held.length};})});
cases.push({id:'scheduled-input-effect-is-immediate-without-following-tick-dispatch',run:()=>fixture('input-priority',async(r,s)=>{
 await start(r);await r.execute('runtime.resume',{});await until(()=>s.pending.length>=3,'warm scheduled publication');await r.execute('runtime.pause',{});const receipt=r.queueInput({action:'input:move',value:1});await r.execute('runtime.resume',{});await until(()=>s.delivered.some(v=>v.tick===receipt.tick+1),'input effect delivered');await r.execute('runtime.pause',{});assert(!s.pending.some(v=>v.tick===receipt.tick+1),'input commit was deferred');const trace=await r.execute('runtime.read_trace',{});assert.equal(trace.inputAudit.applied,1);return{targetTick:receipt.tick,visibleCommit:receipt.tick+1,deferred:false,applied:1};})});
cases.push({id:'continuous-sdk-save-restore-generation-boundary-and-failed-guest',run:()=>fixture('persistence',async(r,s)=>{
 await start(r);await r.execute('runtime.resume',{});await until(()=>s.pending.length>=5,'save committed');await r.execute('runtime.pause',{});const before=r.summary();r.queueInput({action:'input:load',value:1});await r.execute('runtime.resume',{});await until(()=>r.summary().generation>before.generation,'load replacement');await r.execute('runtime.pause',{});const after=r.summary();assert(after.generation>before.generation);const trace=await r.execute('runtime.read_trace',{});assert(trace.restoreInputs);assert.equal(s.owner.work.pending,0);r.queueInput({action:'input:load',value:2});await r.execute('runtime.resume',{});await until(()=>r.summary().status==='failed','guest failure');assert.equal(s.owner.work.pending,0);await assert.rejects(()=>r.execute('runtime.resume',{}),/failed|Restart/iu);return{savedAndRestored:true,oldGeneration:before.generation,newGeneration:after.generation,guestFailureStops:true,immutableSnapshots:s.held.length};})});
cases.push({id:'consumer-failure-after-next-post-awaits-real-commit-and-clears-busy',run:()=>fixture('posted-failure',async(r,s)=>{
 await start(r);await r.execute('runtime.resume',{});await until(()=>s.pending.length>=2,'pending before failure');s.fault=true;await until(()=>s.throws===1,'post-before-failure');await until(()=>s.settled.length===s.posts.length,'all actual replies settled');await delay(20);assert.equal(r.summary().status,'failed');assert(s.posts.some(p=>p.pending===1));assert.equal(s.owner.work.pending,0);const tick=r.summary().tick;assert.equal(tick,s.posts.at(-1).tick);await r.stop();await start(r);return{throws:s.throws,settled:s.settled.length,posted:s.posts.length,committedBeforeFailure:tick,reopened:true};})});
cases.push({id:'fallback-consumer-failure-remains-observable-with-no-retry-or-uncaught',run:()=>fixture('fallback-failure',async(r,s)=>{
 await start(r);s.stopClock=true;await r.execute('runtime.resume',{});await until(()=>s.pending.length>0,'fallback pending');s.fault='always';await until(()=>r.summary().status==='failed','fallback failure');assert.equal(s.owner.work.pending,0);assert.equal(s.owner.work.fallbacks,1);assert.equal(s.throws,2,'one failed value and one failed notification');const throws=s.throws;await delay(40);assert.equal(s.throws,throws);return{fallbacks:1,failedDelivery:1,failedNotification:1,noRetry:true};})});
cases.push({id:'stop-retires-even-when-pending-publication-consumer-throws',run:()=>fixture('stop-failure',async(r,s)=>{
 await start(r);s.stopClock=true;await r.execute('runtime.resume',{});await until(()=>s.pending.length>0,'stop pending');s.fault='always';await assert.rejects(()=>r.stop(),/INJECTED_PUBLICATION_FAILURE/u);assert.equal(r.summary().status,'stopped');assert.equal(s.owner.work.pending,0);s.fault=false;await start(r);return{stopErrorReported:true,reopenedAfterConfirmedRetirement:true};})});
await runEngineGate('N08','engine-product-development/1','session-schedule-persistence-lifecycle','REAL_NATIVE_STUDIO_LIFECYCLE_NOT_PERFORMANCE_QUALIFICATION',cases,[import.meta.filename,'studio/workspace/runtime-control-service.ts','studio/workspace/committed-publication-owner.ts','studio/runtime-host/native-session-host.ts','studio/runtime-host/native-session-schedule.ts',binary,buildPath,'studio/workspace/runtime-session-worker.ts','studio/runtime-host/native-project-session.ts','docs/development/contracts/N08-SESSION-SCHEDULE.json','docs/development/contracts/N08-PRODUCTION-PUBLICATION-OVERLAP.json','docs/development/contracts/N08-INPUT-PUBLICATION-PRIORITY.json']);


await NativeSessionHost.shutdownIdleWorkers();
