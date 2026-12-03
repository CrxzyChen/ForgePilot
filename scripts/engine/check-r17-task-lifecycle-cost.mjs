import assert from 'node:assert/strict';
import {createServer} from 'node:net';
import {spawn} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {copyFileSync,mkdirSync,mkdtempSync,writeFileSync} from 'node:fs';
import {dirname,join,relative,resolve} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {build} from 'esbuild';
import {TaskCoordinator,connectTaskClient,serveTasks,TASK_COST_VERSION} from '../../studio/tasks/index.ts';
import {parseTaskCostSnapshot} from '../../studio/tasks/task-cost.ts';
import {readTaskFrames,writeTaskFrame} from '../../studio/tasks/transport.ts';
import {computeProjectId} from '../../studio/runtime-host/compute-identity.ts';
import {startSharedComputation} from '../../studio/workspace/compute-client.ts';
import {r17SourceFiles} from './r17-authoring-fixture-v5.ts';
import {hashFile,readJson,runEngineGate} from './evidence.ts';

const base=resolve('artifacts/engine-functional/r17-task-lifecycle-cost');mkdirSync(base,{recursive:true});const out=mkdtempSync(join(base,'run-'));
const raw=join(out,'observations.json'),rows=[],artifacts=[raw];
const flush=()=>writeFileSync(raw,JSON.stringify(rows,null,2));flush();
const contract='docs/design/R17-TASK-LIFECYCLE-COST-v1.json',fixturePath='artifacts/engine-functional/r17-authoring-fixture-v5/prepared-rWVgmF/fixture.json',fixture=readJson(fixturePath);
const deps=await build({entryPoints:[process.argv[1],'studio/workspace/compute-service-host.ts','studio/workspace/changesets/preview-worker.ts'],platform:'node',format:'esm',bundle:true,packages:'external',write:false,outdir:join(out,'unused'),metafile:true,logLevel:'silent'});
const inputs=new Set([process.argv[1],contract,fixturePath,process.execPath,...Object.keys(deps.metafile.inputs),...['game-runtime','kernelctl','ai-game-player','studio-compute-guard'].map(n=>resolve('target/debug',n+'.exe'))]);
for(const seed of fixture.presets)for(const[p,h]of Object.entries(seed.sourceHashes)){assert.equal(hashFile(join(seed.root,p)),h);inputs.add(join(seed.root,p));}
const endpoint=()=>`\\\\.\\pipe\\r17-task-cost-${randomUUID()}`;
const request=(extra={})=>({projectId:'neutral',generation:0,attempt:1,requestId:randomUUID(),chain:'changeset',priority:'batch',timeoutMs:3000,...extra});
const deferred=()=>{let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b;});void promise.catch(()=>{});return{promise,resolve,reject};};
const settle=p=>p.then(value=>({ok:true,value}),error=>({ok:false,error}));
const tick=()=>delay(0);
const immediate=()=>({result:Promise.resolve(42),closed:Promise.resolve(),cancel(){}});
const costOf=task=>parseTaskCostSnapshot(task.costSnapshot(),task.id,true);
const cases=[
{id:'default-no-collector-or-extra-clock-and-invalid-selection',async run(){
 const c=new TaskCoordinator(),o=c.openOwner(),clock=Reflect.get(performance,'now');let reads=0;
 try{performance.now=()=>{reads++;return 100;};const t=o.submit(request(),immediate);assert(!Object.hasOwn(t,'costSnapshot'));assert.equal(await t.result,42);await t.closed;assert.equal(reads,4);let starts=0;assert.throws(()=>o.submit(request(),()=>{starts++;return immediate();},undefined,'wrong'),{code:'TASK_COST_SELECTION_INVALID'});assert.equal(starts,0);assert.equal(reads,4);return{defaultClockReads:reads,collectorAbsent:true};}
 finally{performance.now=clock;o.close();c.close();}
}},
{id:'actual-queue-dispatch-result-close-and-detached-snapshot',async run(){
 const c=new TaskCoordinator(),o=c.openOwner(),a=deferred(),b=deferred(),result=deferred(),close=deferred();
 const blockers=[a,b].map(d=>o.submit(request(),()=>({result:d.promise,closed:d.promise.then(()=>{}),cancel(){}})));
 const task=o.submit(request(),()=>({result:result.promise,closed:close.promise,cancel(){}}),undefined,TASK_COST_VERSION);
 try{await tick();assert.equal(c.snapshot().find(t=>t.id===task.id).status,'queued');assert.equal(task.costSnapshot().dispatchMs,null);a.resolve(1);await blockers[0].closed;await tick();assert.equal(c.snapshot().find(t=>t.id===task.id).status,'running');const running=task.costSnapshot();assert(running.dispatchMs>0);assert(running.executorReturnedMs>=running.executorStartMs);assert.equal(running.executorResultMs,null);
 result.resolve({identity:'original'});await tick();const produced=task.costSnapshot();assert(produced.executorResultMs!==null);assert.equal(produced.terminal,'RUNNING');assert(c.snapshot().some(t=>t.id===task.id));close.resolve();assert.deepEqual(await task.result,{identity:'original'});await task.closed;const s=costOf(task);assert.equal(s.outcome,'SUCCEEDED');s.taskId='changed';assert.equal(task.costSnapshot().taskId,task.id);rows.push({id:'queue',sample:task.costSnapshot()});flush();return{queueObservedBeforeDispatch:true,resultBeforeClose:true};}
 finally{a.resolve(1);b.resolve(1);result.resolve(1);close.resolve();await Promise.all(blockers.map(t=>t.closed));o.close();c.close();}
}},
{id:'queued-and-running-cancellation-timeout-and-factory-throw',async run(){
 const c=new TaskCoordinator(),o=c.openOwner(),a=deferred(),b=deferred();const blockers=[a,b].map(d=>o.submit(request(),()=>({result:d.promise,closed:d.promise.then(()=>{}),cancel(){}})));
 try{const queued=o.submit(request(),()=>{throw Error('must not start');},undefined,TASK_COST_VERSION),q=settle(queued.result);queued.cancel();assert.equal((await q).error.code,'TASK_CANCELLED');await queued.closed;const qs=costOf(queued);assert.equal(qs.terminal,'REMOVED_BEFORE_START');assert.equal(qs.executorStartMs,null);
 const timeout=o.submit(request({timeoutMs:25}),immediate,undefined,TASK_COST_VERSION);const ts=await settle(timeout.result);assert.equal(ts.error.code,'TASK_TIMEOUT');await timeout.closed;assert.equal(costOf(timeout).stopReason,'timeout');
 a.resolve(1);b.resolve(1);await Promise.all(blockers.map(t=>t.closed));const original=Error('factory error'),bad=o.submit(request(),()=>{throw original;},undefined,TASK_COST_VERSION);assert.equal((await settle(bad.result)).error,original);await bad.closed;const bs=costOf(bad);assert.equal(bs.executorReturnedMs,null);assert.equal(bs.executorResultMs,null);assert.equal(bs.outcome,'FAILED');
 const end=deferred(),running=o.submit(request(),()=>({result:end.promise,closed:end.promise.then(()=>{}),cancel(){}}),undefined,TASK_COST_VERSION),rp=settle(running.result);await tick();running.cancel();assert.equal((await rp).error.code,'TASK_CANCELLED');assert.equal(running.costSnapshot().terminal,'RUNNING');assert(c.snapshot().some(t=>t.id===running.id));end.resolve(7);await running.closed;const rs=costOf(running);assert.equal(rs.outcome,'CANCELLED');assert.equal(rs.executorResultStatus,'SUCCEEDED');rows.push({id:'stops',queued:qs,timeout:costOf(timeout),factory:bs,running:rs});flush();return{queuedRemovedWithoutExecutor:true,runningRetainsSlotUntilClose:true,factoryErrorIdentity:true,deadlinePreserved:true};}
 finally{a.resolve(1);b.resolve(1);o.close();c.close();}
}},
{id:'unconfirmed-release-retains-slot-and-terminal-record',async run(){
 const c=new TaskCoordinator(),o=c.openOwner(),value=deferred(),closed=deferred(),failure=Error('release unconfirmed');
 const task=o.submit(request(),()=>({result:value.promise,closed:closed.promise,cancel(){}}),undefined,TASK_COST_VERSION),result=settle(task.result),release=settle(task.closed);
 await tick();closed.reject(failure);assert.equal((await release).error,failure);assert.equal((await result).error.code,'TASK_RELEASE_UNCONFIRMED');const s=parseTaskCostSnapshot(task.costSnapshot(),task.id,false);assert.equal(s.complete,false);assert.equal(c.snapshot().length,1);value.resolve(42);await tick();assert.deepEqual(task.costSnapshot(),s);o.close();c.close();rows.push({id:'unconfirmed',sample:s});flush();return{capacityRetained:true,lateResultDoesNotMutate:true};
}},
{id:'real-transport-default-selected-failure-and-pre-admission-rejection',async run(){
 const c=new TaskCoordinator(),address=endpoint(),token=randomUUID();let authorized=0;
 const service=await serveTasks({endpoint:address,token,coordinator:c,authorize(){authorized++;},execute(_r,p){return{result:p==='failure'?Promise.reject(Object.assign(Error('original failure'),{code:'ORIGINAL'})):Promise.resolve(p),closed:Promise.resolve(),cancel(){}};},error:e=>({code:e.code??'ERROR',message:e.message})});const client=await connectTaskClient(address,token);
 try{for(const selection of [undefined,TASK_COST_VERSION])for(const payload of [42,'failure']){const t=await client.submit(request(),payload,selection?{costObservation:selection}:undefined);const result=await settle(t.result);await t.closed;if(payload===42)assert.equal(result.value,42);else assert.equal(result.error.code,'ORIGINAL');if(selection){const s=await t.cost;assert.equal(s.outcome,payload===42?'SUCCEEDED':'FAILED');rows.push({id:'wire',payload,sample:s});}else assert(!Object.hasOwn(t,'cost'));}const before=authorized;await assert.rejects(client.submit(request(),42,{costObservation:'wrong'}),{code:'TASK_COST_SELECTION_INVALID'});assert.equal(authorized,before);await client.ping();flush();return{selected:2,default:2,originalFailureCode:true};}
 finally{client.close();await client.closed;await service.close();c.close();}
}},
{id:'wire-capability-refusal-and-invalid-release-cost',async run(){
 const valid={format:TASK_COST_VERSION,taskId:'task:fake:1',clock:'service-monotonic-relative-ms',complete:true,admittedMs:0,dispatchMs:1,executorStartMs:2,executorReturnedMs:3,executorResultMs:4,executorResultStatus:'SUCCEEDED',stopMs:null,stopReason:null,terminalMs:5,terminal:'RELEASED',outcome:'SUCCEEDED'};
 const invalid=[undefined,{...valid,taskId:'wrong'},{...valid,terminalMs:-1},{...valid,dispatchMs:4},{...valid,executorResultMs:null},{...valid,complete:false},{...valid,extra:1},{...valid,stopReason:'cancelled'},{...valid,terminal:'REMOVED_BEFORE_START'},{...valid,executorResultStatus:'FAILED'},{...valid,outcome:['SUCCEEDED']},{...valid,terminal:['RELEASED']}];
 for(const v of invalid)assert.throws(()=>parseTaskCostSnapshot(v,valid.taskId,true));
 for(const mode of ['old','missing','mismatch','unsolicited']){const address=endpoint();let submits=0;const server=createServer(socket=>{socket.on('error',()=>{});readTaskFrames(socket,m=>{if(m.type==='hello')writeTaskFrame(socket,{type:'ready',version:1,...(mode==='old'?{}:{costObservation:[TASK_COST_VERSION]})});else if(m.type==='submit'){submits++;writeTaskFrame(socket,{type:'reply',call:m.call,value:{id:valid.taskId}});writeTaskFrame(socket,{type:'result',id:valid.taskId,ok:true,value:42});writeTaskFrame(socket,{type:'released',id:valid.taskId,ok:true,...(mode==='missing'?{}:{cost:mode==='mismatch'?{...valid,taskId:'wrong'}:valid})});}});});await new Promise(r=>server.listen(address,r));const client=await connectTaskClient(address,randomUUID());
 try{if(mode==='old'){await assert.rejects(client.submit(request(),42,{costObservation:TASK_COST_VERSION}),{code:'TASK_COST_UNAVAILABLE'});assert.equal(submits,0);}else{const task=await client.submit(request(),42,mode==='unsolicited'?undefined:{costObservation:TASK_COST_VERSION});await assert.rejects(task.closed,{code:'TASK_TRANSPORT_PROTOCOL'});if(task.cost)await assert.rejects(task.cost,{code:'TASK_TRANSPORT_PROTOCOL'});}}
 finally{client.close();await client.closed;await new Promise(r=>server.close(r));}}
 return{invalidSnapshots:invalid.length,wireFailures:3,unsupportedServiceSubmissions:0};
}},
{id:'real-service-process-and-changeset-worker-three-presets',async run(){
 const address=endpoint(),token=randomUUID(),storage=join(out,'service'),temp=join(out,'temp');mkdirSync(storage);mkdirSync(temp);
 const child=spawn(process.execPath,[resolve('studio/workspace/compute-service-host.ts')],{windowsHide:true,stdio:['ignore','pipe','pipe','ipc'],env:{...process.env,TEMP:temp,TMP:temp,TMPDIR:temp,ELECTRON_RUN_AS_NODE:'1'}});let stdout='',stderr='';child.stdout.on('data',b=>{stdout+=b;});child.stderr.on('data',b=>{stderr+=b;});
 const exit=new Promise(r=>child.once('exit',(code,signal)=>r({code,signal})));let exited=false;void exit.then(()=>{exited=true;});let client;
 try{await new Promise((yes,no)=>{const timer=setTimeout(()=>no(Error('service startup timeout')),15000);child.once('error',e=>{clearTimeout(timer);no(e);});child.once('message',m=>{clearTimeout(timer);if(m.type==='ready')yes(m);else no(Error(JSON.stringify(m)));});child.send({endpoint:address,token,storageDirectory:storage});});client=await connectTaskClient(address,token);
 for(const seed of fixture.presets){const root=join(out,seed.preset);for(const p of Object.keys(seed.sourceHashes)){const dst=join(root,p);mkdirSync(dirname(dst),{recursive:true});copyFileSync(join(seed.root,p),dst);}const source=()=>Object.fromEntries(r17SourceFiles(root).map(p=>[relative(root,p).replaceAll('\\','/'),hashFile(p)])),before=source(),outputs=[];
 for(const selected of [false,true]){const requestId=randomUUID(),input={kind:'changeset-preview',projectRoot:root,kernelCliPath:resolve('target/debug/kernelctl.exe'),inspectorExecutable:resolve('target/debug/ai-game-player.exe'),requestId,proposal:{summary:'Neutral task lifecycle',operations:[fixture.inputs.find(p=>p.preset===seed.preset).cycles[0].operations[7]]}};const progress=[],attempt={id:'real-adapter-attempt',preset:seed.preset,selected,requestId,progress,state:'STARTED'};rows.push(attempt);flush();const task=await client.submit(request({projectId:computeProjectId(root),requestId,timeoutMs:30000}),input,{...(selected?{costObservation:TASK_COST_VERSION}:{}),onProgress:p=>{progress.push(p);flush();}});const completed=await settle(task.result);const released=await settle(task.closed);attempt.state=completed.ok?'RESULT':'FAILED';attempt.releaseConfirmed=released.ok;if(task.cost)attempt.cost=await settle(task.cost);if(!completed.ok)attempt.error={code:completed.error.code,message:completed.error.message};flush();if(!completed.ok)throw completed.error;assert(released.ok);const value=completed.value;assert.equal(value.kind,'changeset-preview');assert.equal(value.requestId,requestId);assert.equal(value.proposal.status,'awaitingApproval');assert.equal(value.proposal.approval,null);assert.deepEqual(source(),before);const files=value.proposal.files;assert.equal(files.length,1);const initial=JSON.parse(files[0].beforeText),after=JSON.parse(files[0].afterText),expected=structuredClone(initial);expected.objects.find(o=>o.id==='fixture:audio').components.find(c=>c.id==='fixture:audio-bus').data.volume=.75;assert.deepEqual(after,expected);outputs.push(files);rows.push({id:'real-adapter',preset:seed.preset,selected,sourceUnchanged:true,files,...(selected?{sample:await task.cost}:{})});flush();}assert.deepEqual(outputs[0],outputs[1]);}
 client.close();await client.closed;const ended=await Promise.race([exit,delay(15000).then(()=>null)]);assert(ended,'service did not exit after clients closed');assert.equal(ended.code,0);rows.push({id:'service-exit',...ended});flush();return{presets:3,realProcesses:true,defaultAndObservedPreviews:6,sourceParity:true,normalExit:true};}
 finally{client?.close();if(!exited)child.kill();await exit;for(const[name,text]of [['stdout',stdout],['stderr',stderr]]){const p=join(out,'service-'+name+'.log');writeFileSync(p,text);artifacts.push(p);}}
}},
{id:'shared-computation-entry-selection-cancellation-and-real-preview',async run(){
 process.env.AIGAME_COMPUTE_SERVICE_DIRECTORY=join(out,'shared-service');
 process.env.TEMP=process.env.TMP=process.env.TMPDIR=join(out,'shared-temp');mkdirSync(process.env.TEMP);
 const invalid=startSharedComputation(request(),{}, {costObservation:'wrong'});await assert.rejects(invalid.result,{code:'TASK_COST_SELECTION_INVALID'});await invalid.closed;assert(!Object.hasOwn(invalid,'cost'));
 const cancelled=startSharedComputation(request(),{}, {costObservation:TASK_COST_VERSION});cancelled.cancel();await assert.rejects(cancelled.result,{code:'TASK_CANCELLED'});await cancelled.closed;await assert.rejects(cancelled.cost,{code:'TASK_CANCELLED'});
 for(const selected of [false,true]){const bad=startSharedComputation(request(),{},selected?{costObservation:TASK_COST_VERSION}:undefined);const failure=await settle(bad.result);assert.equal(failure.error.code,'CHANGESET_PREVIEW_INPUT');await bad.closed;if(selected)await assert.rejects(bad.cost,{code:'CHANGESET_PREVIEW_INPUT'});else assert(!Object.hasOwn(bad,'cost'));}
 const seed=fixture.presets[0],root=join(out,seed.preset),requestId=randomUUID(),before=Object.fromEntries(r17SourceFiles(root).map(p=>[p,hashFile(p)]));
 const input={kind:'changeset-preview',projectRoot:root,kernelCliPath:resolve('target/debug/kernelctl.exe'),inspectorExecutable:resolve('target/debug/ai-game-player.exe'),requestId,proposal:{summary:'Neutral selected shared computation',operations:[fixture.inputs.find(p=>p.preset===seed.preset).cycles[0].operations[7]]}};
 const task=startSharedComputation(request({requestId,projectId:computeProjectId(root),timeoutMs:30000}),input,{costObservation:TASK_COST_VERSION});const value=await task.result;await task.closed;const cost=await task.cost;assert.equal(cost.terminal,'RELEASED');assert.equal(cost.complete,true);assert.equal(value.proposal.status,'awaitingApproval');assert.equal(value.proposal.approval,null);for(const[p,h]of Object.entries(before))assert.equal(hashFile(p),h);rows.push({id:'shared-entry',sample:cost,sourceUnchanged:true,proposal:value.proposal});flush();return{invalidSelectionRejected:true,cancelledBeforeAdmission:true,defaultAndObservedOriginalAdmissionError:true,realSelectedPreview:true};
}},
];
// The production coordinator deliberately unrefs its timer; the test process
// owns a bounded watchdog while awaiting a queued timeout with no live worker.
const watchdog=setTimeout(()=>{console.error('Task-cost checker watchdog');process.exit(1);},90000);
try{const gate=await runEngineGate('R17','r17-studio-ai-delivery/1','task-lifecycle-cost','SCOPED_PRIVATE_SERVICE_LIFECYCLE_NOT_PERFORMANCE_QUALIFICATION',cases,[...inputs],()=>artifacts);
console.log(JSON.stringify({gate:join(gate.output,'result.json'),raw:out,status:gate.report.status}));}finally{clearTimeout(watchdog);}
