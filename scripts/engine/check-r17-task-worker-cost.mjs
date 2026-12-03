import assert from 'node:assert/strict';
import {createServer} from 'node:net';
import {randomUUID} from 'node:crypto';
import {mkdirSync,mkdtempSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {build} from 'esbuild';
import {TaskCoordinator,connectTaskClient,serveTasks,TASK_COST_VERSION,TASK_WORKER_COST_VERSION as V2} from '../../studio/tasks/index.ts';
import {parseTaskCostSnapshot} from '../../studio/tasks/task-cost.ts';
import {readTaskFrames,writeTaskFrame} from '../../studio/tasks/transport.ts';
import {runEngineGate} from './evidence.ts';
const base=resolve('artifacts/engine-functional/r17-task-worker-cost');mkdirSync(base,{recursive:true});
const out=mkdtempSync(join(base,'unit-')),raw=join(out,'observations.json'),rows=[];
const record=row=>{rows.push(row);writeFileSync(raw,JSON.stringify(rows,null,2));};record({scope:'controlled-lifecycle-and-wire'});
const deps=await build({entryPoints:[process.argv[1]],platform:'node',format:'esm',bundle:true,packages:'external',write:false,metafile:true,logLevel:'silent'});
const inputs=[process.argv[1],process.execPath,'docs/design/R17-TASK-WORKER-COST-v2.json',...Object.keys(deps.metafile.inputs)];
const deferred=()=>{let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b;});void promise.catch(()=>{});return{promise,resolve,reject};};
const settle=p=>p.then(value=>({value}),error=>({error}));
const req=(extra={})=>({projectId:'neutral',generation:0,attempt:1,requestId:randomUUID(),chain:'changeset',priority:'batch',timeoutMs:3000,...extra});
const dto=(id,status='SUCCEEDED')=>({format:'preview-worker-cost/1',requestId:id,clock:'worker-monotonic-relative-ms',moduleStartMs:0,moduleEndMs:100000,handlerStartMs:100001,handlerEndMs:100002,handlerStatus:status});
const immediate=()=>({result:Promise.resolve(42),closed:Promise.resolve(),cancel(){}});
const endpoint=()=>`\\\\.\\pipe\\r17-task-worker-${randomUUID()}`;
const snapshot=(t,r,released=true)=>parseTaskCostSnapshot(t.costSnapshot(),t.id,released,V2,r.requestId);
const cases=[
{id:'worker-result-does-not-release-slot-and-clocks-remain-independent',async run(){
 const c=new TaskCoordinator(),o=c.openOwner(),r=req(),value=deferred(),close=deferred(),worker=deferred();
 const t=o.submit(r,()=>({result:value.promise,closed:close.promise,workerCost:worker.promise,cancel(){}}),undefined,V2);
 try{await delay(0);worker.resolve(dto(r.requestId));value.resolve({original:42});await delay(0);assert.equal(t.costSnapshot().worker.state,'AVAILABLE');assert.equal(t.costSnapshot().service.terminal,'RUNNING');assert.equal(c.snapshot().length,1);close.resolve();assert.deepEqual(await t.result,{original:42});await t.closed;const s=snapshot(t,r);assert.equal(s.worker.state,'AVAILABLE');assert(s.worker.snapshot.handlerEndMs>s.service.terminalMs);assert.equal(s.service.complete,true);s.worker.snapshot.moduleEndMs=0;assert.equal(t.costSnapshot().worker.snapshot.moduleEndMs,100000);s.service.taskId='changed';assert.equal(t.costSnapshot().service.taskId,t.id);record({id:'independent-clocks',sample:snapshot(t,r)});return{slotHeldUntilClose:true,detachedBothClocks:true};}
 finally{close.resolve();value.resolve(42);o.close();c.close();}
}},
{id:'missing-rejected-invalid-inconsistent-and-late-worker-observations',async run(){
 const c=new TaskCoordinator(),o=c.openOwner();
 try{for(const mode of ['missing','rejected','invalid','inconsistent','late']){const r=req(),late=deferred(),original=Error('original failure');const wc=mode==='missing'?undefined:mode==='rejected'?Promise.reject(original):mode==='invalid'?Promise.resolve({...dto(r.requestId),requestId:'other'}):mode==='inconsistent'?Promise.resolve(dto(r.requestId,'FAILED')):late.promise;
 const t=o.submit(r,()=>({...immediate(),...(wc?{workerCost:wc}:{})}),undefined,V2);assert.equal(await t.result,42);await t.closed;const s=snapshot(t,r);assert.equal(s.worker.state,({missing:'UNAVAILABLE',rejected:'NO_RESPONSE',invalid:'INVALID',inconsistent:'INVALID',late:'NO_RESPONSE'})[mode]);assert.equal(s.worker.snapshot,null);late.resolve(dto(r.requestId));await delay(0);assert.deepEqual(t.costSnapshot(),s);record({id:mode,sample:s});}
 const r=req(),error=Object.assign(Error('original'),{code:'ORIGINAL'}),t=o.submit(r,()=>({result:Promise.reject(error),closed:Promise.resolve(),workerCost:Promise.resolve(dto(r.requestId,'FAILED')),cancel(){}}),undefined,V2);assert.equal((await settle(t.result)).error,error);await t.closed;assert.equal(snapshot(t,r).worker.snapshot.handlerStatus,'FAILED');return{explicitUnavailableStates:5,lateImmutable:true,originalErrorIdentity:true};}
 finally{o.close();c.close();}
}},
{id:'queued-cancellation-running-timeout-and-unconfirmed-release',async run(){
 const c=new TaskCoordinator(),o=c.openOwner(),a=deferred(),b=deferred();const blockers=[a,b].map(d=>o.submit(req(),()=>({result:d.promise,closed:d.promise,cancel(){}})));
 try{const r=req(),t=o.submit(r,()=>{throw Error('must not start');},undefined,V2),result=settle(t.result);t.cancel();assert.equal((await result).error.code,'TASK_CANCELLED');await t.closed;assert.equal(snapshot(t,r).worker.state,'NOT_STARTED');record({id:'queued-cancel',sample:snapshot(t,r)});
 a.resolve(1);b.resolve(1);await Promise.all(blockers.map(t=>t.closed));
 for(const mode of ['cancel','timeout','unconfirmed']){const r=req({timeoutMs:mode==='timeout'?25:3000}),end=deferred(),worker=deferred(),t=o.submit(r,()=>({result:end.promise,closed:end.promise,workerCost:worker.promise,cancel(){}}),undefined,V2),result=settle(t.result),closed=settle(t.closed);await delay(0);
 if(mode==='cancel')t.cancel();else if(mode==='unconfirmed')end.reject(Error('close failed'));
 const failure=await result;assert.equal(failure.error.code,mode==='cancel'?'TASK_CANCELLED':mode==='timeout'?'TASK_TIMEOUT':'TASK_RELEASE_UNCONFIRMED');assert.equal(c.snapshot().length,1);
 if(mode!=='unconfirmed')end.resolve(42);await closed;const s=snapshot(t,r,mode!=='unconfirmed');assert.equal(s.worker.state,'NO_RESPONSE');worker.resolve(dto(r.requestId));await delay(0);assert.deepEqual(t.costSnapshot(),s);record({id:mode,sample:s});}
 return{queuedNotStarted:true,cancelAndTimeoutHoldSlot:true,unconfirmedRetainsCapacity:true,lateImmutable:true};}
 finally{a.resolve(1);b.resolve(1);o.close();c.close();}
}},
{id:'strict-nested-shape-identities-status-and-bound-validation',async run(){
 const c=new TaskCoordinator(),o=c.openOwner(),r=req(),t=o.submit(r,()=>({...immediate(),workerCost:Promise.resolve(dto(r.requestId))}),undefined,V2);await t.result;await t.closed;const s=snapshot(t,r);o.close();c.close();
 const mutations=[v=>v.format=TASK_COST_VERSION,v=>v.taskId='wrong',v=>v.requestId='wrong',v=>v.extra=1,v=>v.service.taskId='wrong',v=>v.service.complete=false,v=>v.service.clock='worker-monotonic-relative-ms',v=>v.worker.state='NOT_STARTED',v=>v.worker.state=['AVAILABLE'],v=>v.worker.snapshot=null,v=>v.worker.extra=1,v=>v.worker.snapshot.requestId='wrong',v=>v.worker.snapshot.handlerStatus='FAILED',v=>v.worker.snapshot.handlerEndMs=-1,v=>v.worker.snapshot.extra='x'.repeat(4096)];
 for(const mutate of mutations){const v=structuredClone(s);mutate(v);assert.throws(()=>parseTaskCostSnapshot(v,t.id,true,V2,r.requestId));}record({id:'negative-shapes',count:mutations.length});return{negativeShapes:mutations.length};
}},
{id:'real-wire-negotiates-v2-and-preserves-original-business-error',async run(){
 const c=new TaskCoordinator(),address=endpoint(),token=randomUUID(),selections=[];
 const service=await serveTasks({endpoint:address,token,coordinator:c,costVersions:[TASK_COST_VERSION,V2],authorize(_r,_p,v){selections.push(v);},execute(r,p,v){return{result:p==='failure'?Promise.reject(Object.assign(Error('original'),{code:'ORIGINAL'})):Promise.resolve(p),closed:Promise.resolve(),cancel(){},...(v===V2?{workerCost:Promise.resolve(dto(r.requestId,p==='failure'?'FAILED':'SUCCEEDED'))}:{})};},error:e=>({code:e.code??'ERROR',message:e.message})});const client=await connectTaskClient(address,token);
 try{for(const mode of ['default',TASK_COST_VERSION,V2])for(const p of [42,'failure']){const r=req(),t=await client.submit(r,p,mode==='default'?undefined:{costObservation:mode}),result=await settle(t.result);if(p===42)assert.equal(result.value,42);else assert.equal(result.error.code,'ORIGINAL');await t.closed;if(mode==='default')assert(!Object.hasOwn(t,'cost'));else{const s=await t.cost;assert.equal(s.format,mode);if(mode===V2){assert.equal(s.worker.state,'AVAILABLE');assert.equal(s.requestId,r.requestId);}record({id:'wire',mode,p,sample:s});}}assert.deepEqual(selections,[undefined,undefined,TASK_COST_VERSION,TASK_COST_VERSION,V2,V2]);return{wireTasks:6,defaultV1V2:true};}
 finally{client.close();await client.closed;await service.close();c.close();}
}},
{id:'unsupported-version-and-malformed-release-never-confirm-closure',async run(){
 for(const mode of ['old','missing','mismatch','unsolicited']){const address=endpoint();let submits=0;const server=createServer(socket=>{socket.on('error',()=>{});readTaskFrames(socket,m=>{if(m.type==='hello')writeTaskFrame(socket,{type:'ready',version:1,costObservation:mode==='old'?[TASK_COST_VERSION]:[V2]});else if(m.type==='submit'){submits++;writeTaskFrame(socket,{type:'reply',call:m.call,value:{id:'task:fake:1'}});writeTaskFrame(socket,{type:'result',id:'task:fake:1',ok:true,value:42});writeTaskFrame(socket,{type:'released',id:'task:fake:1',ok:true,...(mode==='missing'?{}:{cost:{format:V2,taskId:'other',requestId:m.request.requestId,service:{},worker:{state:'AVAILABLE',snapshot:dto(m.request.requestId)}}})});}});});await new Promise(r=>server.listen(address,r));const client=await connectTaskClient(address,randomUUID());
 try{if(mode==='old'){await assert.rejects(client.submit(req(),42,{costObservation:V2}),{code:'TASK_COST_UNAVAILABLE'});assert.equal(submits,0);}else{const t=await client.submit(req(),42,mode==='unsolicited'?undefined:{costObservation:V2});await assert.rejects(t.closed,{code:'TASK_TRANSPORT_PROTOCOL'});if(t.cost)await assert.rejects(t.cost,{code:'TASK_TRANSPORT_PROTOCOL'});}}
 finally{client.close();await client.closed;await new Promise(r=>server.close(r));}}return{unsupportedSubmissions:0,malformedReleases:3};
}},
];
const watchdog=setTimeout(()=>{console.error('Task worker cost watchdog');process.exit(1);},90000);
try{const gate=await runEngineGate('R17','r17-studio-ai-delivery/1','task-worker-cost','SCOPED_LIFECYCLE_AND_WIRE_NOT_PERFORMANCE_QUALIFICATION',cases,inputs,()=>[raw]);console.log(JSON.stringify({gate:join(gate.output,'result.json'),raw:out,status:gate.report.status}));}finally{clearTimeout(watchdog);}
