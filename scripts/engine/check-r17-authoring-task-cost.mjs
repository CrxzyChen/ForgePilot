import assert from 'node:assert/strict';
import {copyFileSync,mkdirSync,mkdtempSync,writeFileSync} from 'node:fs';
import {dirname,join,relative,resolve} from 'node:path';
import {randomUUID} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
import {build} from 'esbuild';
import {WorkspaceTaskCostObserver as Observer,workspaceTaskCostRequest as requestCost} from '../../studio/workspace/workspace-task-cost.ts';
import {WorkspaceCommandCostObserver as Phases} from '../../studio/workspace/workspace-command-cost.ts';
import {StudioCommandRegistry} from '../../studio/workspace/studio-command-registry.ts';
import {StudioChangeSetService} from '../../studio/workspace/changesets/index.ts';
import {startSharedComputation} from '../../studio/workspace/compute-client.ts';
import {r17SourceFiles} from './r17-authoring-fixture-v5.ts';
import {hashFile,readJson,runEngineGate} from './evidence.ts';
const V2='task-lifecycle-cost/2',V1='task-lifecycle-cost/1';
const base=resolve('artifacts/engine-functional/r17-authoring-task-cost');mkdirSync(base,{recursive:true});const out=mkdtempSync(join(base,'run-')),raw=join(out,'observations.json'),rows=[];
const flush=()=>writeFileSync(raw,JSON.stringify({versions:process.versions,rows},null,2));flush();
process.env.AIGAME_COMPUTE_SERVICE_DIRECTORY=join(out,'compute');process.env.TEMP=process.env.TMP=process.env.TMPDIR=join(out,'temp');mkdirSync(process.env.TEMP);
const contract='docs/design/R17-AUTHORING-TASK-COST-v1.json',fixturePath='artifacts/engine-functional/r17-authoring-fixture-v5/prepared-rWVgmF/fixture.json',fixture=readJson(fixturePath);
const deps=await build({entryPoints:[process.argv[1],'studio/workspace/compute-service-host.ts','studio/workspace/changesets/preview-worker.ts'],platform:'node',format:'esm',bundle:true,packages:'external',write:false,metafile:true,outdir:join(out,'unused'),logLevel:'silent'});
const inputs=[process.argv[1],process.execPath,contract,fixturePath,...Object.keys(deps.metafile.inputs),...['game-runtime','kernelctl','ai-game-player','studio-compute-guard'].map(n=>resolve('target/debug',n+'.exe'))];
for(const seed of fixture.presets)for(const[p,h]of Object.entries(seed.sourceHashes)){assert.equal(hashFile(join(seed.root,p)),h);inputs.push(join(seed.root,p));}
const deferred=()=>{let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b;});void promise.catch(()=>{});return{promise,resolve,reject};};
const observer=()=>new Observer('workspace-task-cost/1');
const dto=id=>({format:V2,taskId:'task:neutral:1',requestId:id,service:{format:V1,taskId:'task:neutral:1',clock:'service-monotonic-relative-ms',complete:true,admittedMs:0,dispatchMs:1,executorStartMs:2,executorReturnedMs:3,executorResultMs:4,executorResultStatus:'SUCCEEDED',stopMs:null,stopReason:null,terminalMs:5,terminal:'RELEASED',outcome:'SUCCEEDED'},worker:{state:'AVAILABLE',snapshot:{format:'preview-worker-cost/1',requestId:id,clock:'worker-monotonic-relative-ms',moduleStartMs:0,moduleEndMs:100,handlerStartMs:101,handlerEndMs:102,handlerStatus:'SUCCEEDED'}}});
const cases=[
{id:'off-no-clock-selection-or-promise-and-version-command-one-use',async run(){
 const clock=Reflect.get(performance,'now');let reads=0;try{performance.now=()=>{reads++;return 1;};assert.equal(requestCost('off'),undefined);assert.equal(reads,0);}finally{performance.now=clock;}
 assert.throws(()=>new Observer('wrong'));const o=observer();let called=false;await assert.rejects(o.run('build.windows',()=>{called=true;}));assert.equal(called,false);assert.equal(o.snapshot().state,'NOT_STARTED');const original={same:true};assert.equal(await o.run('change.propose',()=>original),original);await assert.rejects(o.run('change.propose',()=>{called=true;}));assert.equal(called,false);return{defaultClockReads:0,invalidCommandNotRun:true,originalValueIdentity:true};
}},
{id:'available-strict-detached-record-and-original-error',async run(){
 const o=observer(),original=Error('original');await assert.rejects(o.run('change.propose',async()=>{const selection=requestCost('one');assert.equal(selection.selection,V2);selection.attach(Promise.resolve(dto('one')));await delay(0);throw original;}),e=>e===original);
 const s=o.snapshot();assert.equal(s.state,'FAILED');assert.equal(s.complete,true);assert.equal(s.records[0].state,'AVAILABLE');assert.equal(s.records[0].snapshot.worker.snapshot.handlerEndMs,102);s.records[0].snapshot.worker.snapshot.moduleEndMs=0;assert.equal(o.snapshot().records[0].snapshot.worker.snapshot.moduleEndMs,100);rows.push({id:'available-error',sample:o.snapshot()});flush();return{originalErrorIdentity:true,independentClocks:true,detached:true};
}},
{id:'rejected-missing-invalid-and-explicit-v1-unavailability',async run(){
 for(const mode of ['rejected','missing','invalid','explicit','invalid-request']){const o=observer();await o.run('change.propose',async()=>{const selected=requestCost(mode==='invalid-request'?'x'.repeat(129):'one',mode==='explicit'?V1:undefined);if(mode==='explicit'||mode==='invalid-request')assert.equal(selected,undefined);else selected.attach(mode==='missing'?undefined:mode==='rejected'?Promise.reject(Error('private error data')):Promise.resolve(dto('wrong')));await delay(0);});const s=o.snapshot();assert.equal(s.records[0].state,'UNAVAILABLE');assert.equal(s.records[0].snapshot,null);assert.equal(s.records[0].reason,({rejected:'COST_REJECTED',missing:'MISSING_COST',invalid:'INVALID_DATA',explicit:'EXPLICIT_SELECTION','invalid-request':'INVALID_REQUEST'})[mode]);assert(!JSON.stringify(s).includes('private error data'));rows.push({id:mode,sample:s});}flush();return{unavailabilityModes:5,noErrorPayloadRetained:true};
}},
{id:'retired-pending-observation-and-late-context-cannot-mutate',async run(){
 const o=observer(),held=deferred();let later=Promise.resolve(requestCost('off')); await o.run('change.propose',()=>{requestCost('one').attach(held.promise);later=held.promise.then(()=>requestCost('late'));});const s=o.snapshot();assert.equal(s.complete,false);assert.equal(s.records[0].state,'PENDING');held.resolve(dto('one'));assert(later);assert.equal(await later,undefined);await delay(0);assert.deepEqual(o.snapshot(),s);rows.push({id:'retired',sample:s});flush();return{pendingExplicit:true,lateUnchanged:true};
}},
{id:'concurrent-nested-contexts-and-bounded-overflow',async run(){
 const a=observer(),b=observer(),child=observer(),held=deferred();const pending=a.run('change.propose',async()=>{await held.promise;requestCost('a').attach(Promise.resolve(dto('a')));await child.run('change.propose',async()=>{requestCost('child').attach(Promise.resolve(dto('child')));await delay(0);});requestCost('a2').attach(Promise.resolve(dto('a2')));await delay(0);});await b.run('change.propose',async()=>{requestCost('b').attach(Promise.resolve(dto('b')));await delay(0);});held.resolve();await pending;assert.deepEqual(a.snapshot().records.map(r=>r.requestId),['a','a2']);assert.deepEqual(b.snapshot().records.map(r=>r.requestId),['b']);assert.deepEqual(child.snapshot().records.map(r=>r.requestId),['child']);
 const bounded=observer();let actions=0;await bounded.run('change.propose',async()=>{for(let i=0;i<12;i++){const selected=requestCost('req-'+i);if(i<4){assert(selected);selected.attach(Promise.resolve(dto('req-'+i)));}else assert.equal(selected,undefined);actions++;}await delay(0);});const s=bounded.snapshot();assert.equal(actions,12);assert.equal(s.records.length,4);assert.equal(s.droppedRecords,8);assert.equal(s.complete,false);assert(Buffer.byteLength(JSON.stringify(s))<=32768);rows.push({id:'bounded',sample:s});flush();return{contexts:3,businessActions:12,records:4,dropped:8};
}},
];
const source=root=>Object.fromEntries(r17SourceFiles(root).map(p=>[relative(root,p).replaceAll('\\','/'),hashFile(p)]));
for(const seed of fixture.presets)cases.push({id:seed.preset+'/ordinary-proposal-composed-clocks-source-and-error-parity',async run(){
 const results=[];
 for(const selected of [false,true]){const root=join(out,seed.preset,String(selected));for(const p of Object.keys(seed.sourceHashes)){const target=join(root,p);mkdirSync(dirname(target),{recursive:true});copyFileSync(join(seed.root,p),target);}const options={projectRoot:root,kernelCliPath:resolve('target/debug/kernelctl.exe')},registry=new StudioCommandRegistry(options),changes=new StudioChangeSetService({...options,registry}),before=source(root),taskCost=observer(),phases=new Phases('workspace-command-cost/3');
 try{const action=()=>changes.propose({summary:'Neutral full authoring task attribution',operations:[fixture.inputs.find(p=>p.preset===seed.preset).cycles[0].operations[7]]});const value=selected?await taskCost.run('change.propose',()=>phases.run('change.propose',action)):await action();assert.equal(value.status,'awaitingApproval');assert.equal(value.approval,null);assert.deepEqual(source(root),before);const expected=JSON.parse(value.files[0].beforeText);expected.objects.find(o=>o.id==='fixture:audio').components.find(c=>c.id==='fixture:audio-bus').data.volume=.75;assert.deepEqual(JSON.parse(value.files[0].afterText),expected);assert.equal(changes.read(value.id).approval,null);
 const errorCost=observer();const fail=()=>changes.propose({summary:'Neutral original failure',operations:[{command:'neutral.unsupported',input:{}}]});let failure;try{if(selected)await errorCost.run('change.propose',fail);else await fail();assert.fail('Expected original error');}catch(e){assert(e.code);failure={code:e.code,message:e.message,details:e.details};}
 assert.deepEqual(source(root),before);const row={preset:seed.preset,selected,files:value.files,error:failure,sourceUnchanged:true};if(selected){row.cost=taskCost.snapshot();row.phases=phases.snapshot();row.errorCost=errorCost.snapshot();assert.equal(row.cost.complete,true);assert.equal(row.cost.records.length,1);assert.equal(row.cost.records[0].state,'AVAILABLE');assert.equal(row.cost.records[0].snapshot.worker.state,'AVAILABLE');assert.equal(row.phases.complete,true);assert(row.phases.records.some(r=>r.phase==='compute-result'));assert.equal(row.errorCost.state,'FAILED');assert.equal(row.errorCost.records[0].snapshot.worker.snapshot.handlerStatus,'FAILED');}results.push(row);rows.push(row);flush();}
 finally{registry.dispose();}}
 assert.deepEqual(results[0].files,results[1].files);assert.deepEqual(results[0].error,results[1].error);return{ordinaryDefaultObservedProposals:2,originalWorkerErrors:2,approvalRequired:true,completeFilesAndSourceParity:true,composedV3AndTaskV2:true};
}});
cases.push({id:'shared-entry-before-admission-cancel-explicit-v1-and-other-chain',async run(){
 const req=chain=>({projectId:'neutral',generation:0,attempt:1,requestId:randomUUID(),chain,priority:'batch',timeoutMs:30000});
 const o=observer();await o.run('change.propose',async()=>{const t=startSharedComputation(req('changeset'),{});assert(t.cost);t.cancel();await assert.rejects(t.result,{code:'TASK_CANCELLED'});await t.closed;await assert.rejects(t.cost,{code:'TASK_CANCELLED'});});assert.equal(o.snapshot().records[0].reason,'COST_REJECTED');
 const explicit=observer();await explicit.run('change.propose',async()=>{const t=startSharedComputation(req('changeset'),{},{costObservation:V1});await assert.rejects(t.result,{code:'CHANGESET_PREVIEW_INPUT'});await t.closed;await assert.rejects(t.cost,{code:'CHANGESET_PREVIEW_INPUT'});});assert.equal(explicit.snapshot().records[0].reason,'EXPLICIT_SELECTION');
 const other=observer();await other.run('change.propose',async()=>{const t=startSharedComputation(req('animation'),{});assert(!Object.hasOwn(t,'cost'));await assert.rejects(t.result);await t.closed;});assert.equal(other.snapshot().records.length,0);return{beforeAdmissionCancel:true,explicitV1Priority:true,otherChainUntouched:true};
}});
const watchdog=setTimeout(()=>{console.error('Authoring task cost watchdog');process.exit(1);},120000);
try{const gate=await runEngineGate('R17','r17-studio-ai-delivery/1','authoring-task-cost','PRIVATE_ORDINARY_AUTHORING_TASK_PHASE_DELIVERY_NOT_QUALIFICATION',cases,inputs,()=>[raw]);console.log(JSON.stringify({gate:join(gate.output,'result.json'),raw:out,status:gate.report.status}));}finally{clearTimeout(watchdog);}
