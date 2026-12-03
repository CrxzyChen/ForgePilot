import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {copyFileSync,mkdirSync,mkdtempSync,readdirSync,readFileSync,writeFileSync} from 'node:fs';
import {dirname,join,relative,resolve} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {build} from 'esbuild';
import {connectTaskClient,TASK_COST_VERSION as V1,TASK_WORKER_COST_VERSION as V2} from '../../studio/tasks/index.ts';
import {parseTaskCostSnapshot} from '../../studio/tasks/task-cost.ts';
import {startSharedComputation} from '../../studio/workspace/compute-client.ts';
import {computeProjectId} from '../../studio/runtime-host/compute-identity.ts';
import {r17SourceFiles} from './r17-authoring-fixture-v5.ts';
import {hashFile,readJson,runEngineGate} from './evidence.ts';
const preparedPath=process.argv[2],prepared=preparedPath?readJson(preparedPath):null;
if(prepared){assert.equal(resolve(process.execPath).toLowerCase(),resolve(prepared.runtimeExecutable).toLowerCase());assert(process.versions.electron);}
const mode=prepared?'bundled':'source',app=prepared?.applicationRoot??resolve('.');
const base=resolve('artifacts/engine-functional/r17-task-worker-cost');mkdirSync(base,{recursive:true});const out=mkdtempSync(join(base,mode+'-')),raw=join(out,'observations.json'),rows=[];
const flush=()=>writeFileSync(raw,JSON.stringify({mode,versions:process.versions,rows},null,2));flush();
const fixturePath='artifacts/engine-functional/r17-authoring-fixture-v5/prepared-rWVgmF/fixture.json',fixture=readJson(fixturePath);
const deps=await build({entryPoints:[process.argv[1],'studio/workspace/compute-service-host.ts','studio/workspace/changesets/preview-worker.ts'],platform:'node',format:'esm',bundle:true,packages:'external',write:false,outdir:join(out,'unused'),metafile:true,logLevel:'silent'});
const inputs=new Set([process.argv[1],process.execPath,fixturePath,'docs/design/R17-TASK-WORKER-COST-v2.json',...Object.keys(deps.metafile.inputs)]);
if(prepared){inputs.add(preparedPath);for(const[p,h]of Object.entries({...prepared.sources,...prepared.copied,...prepared.hashes})){assert.equal(hashFile(p),h,p);inputs.add(p);}}
else for(const name of ['game-runtime','kernelctl','ai-game-player','studio-compute-guard'])inputs.add(resolve('target/debug',name+'.exe'));
for(const seed of fixture.presets)for(const[p,h]of Object.entries(seed.sourceHashes)){assert.equal(hashFile(join(seed.root,p)),h);inputs.add(join(seed.root,p));}
const req=(root,requestId,extra={})=>({projectId:computeProjectId(root),generation:0,attempt:1,requestId,chain:'changeset',priority:'batch',timeoutMs:30000,...extra});
const source=root=>Object.fromEntries(r17SourceFiles(root).map(p=>[relative(root,p).replaceAll('\\','/'),hashFile(p)]));
const settle=p=>p.then(value=>({value}),error=>({error}));
const inputFor=(root,requestId,operations)=>({kind:'changeset-preview',projectRoot:root,kernelCliPath:join(app,'target/debug/kernelctl.exe'),inspectorExecutable:join(app,'target/debug/ai-game-player.exe'),requestId,proposal:{summary:'Neutral service worker phases',operations}});
const cases=fixture.presets.map(seed=>({id:seed.preset+'/'+mode+'-service-default-v1-v2-parity-and-worker-errors',async run(){
 const root=join(out,seed.preset,'project'),storage=join(out,seed.preset,'service');mkdirSync(storage,{recursive:true});for(const p of Object.keys(seed.sourceHashes)){const target=join(root,p);mkdirSync(dirname(target),{recursive:true});copyFileSync(join(seed.root,p),target);}
 const before=source(root),address=`\\\\.\\pipe\\r17-service-worker-${randomUUID()}`,token=randomUUID();
 const child=spawn(process.execPath,[prepared?join(app,'dist/electron/compute-service/host.js'):resolve('studio/workspace/compute-service-host.ts')],{windowsHide:true,stdio:['ignore','pipe','pipe','ipc'],env:{...process.env,ELECTRON_RUN_AS_NODE:'1'}});
 let stdout='',stderr='',exited=false,client;child.stdout.on('data',b=>stdout+=b);child.stderr.on('data',b=>stderr+=b);const exit=new Promise(r=>child.once('close',(code,signal)=>{exited=true;r({code,signal});}));
 try{await new Promise((yes,no)=>{const timer=setTimeout(()=>no(Error('startup timeout')),15000);child.once('error',e=>{clearTimeout(timer);no(e);});child.once('message',m=>{clearTimeout(timer);if(m.type==='ready')yes(m);else no(Error(JSON.stringify(m)));});child.send({endpoint:address,token,storageDirectory:storage});});client=await connectTaskClient(address,token);
 await assert.rejects(client.submit(req(root,randomUUID(),{chain:'animation'}),{},{costObservation:V2}),{code:'TASK_COST_UNAVAILABLE'});await client.ping();
 const files=[],errors=[];
 for(const kind of ['proposal','original-error'])for(const selection of [undefined,V1,V2]){const requestId=randomUUID(),operation=fixture.inputs.find(p=>p.preset===seed.preset).cycles[0].operations[7];const input=inputFor(root,requestId,kind==='proposal'?[operation]:[{command:'neutral.unsupported',input:{}}]);
 const row={preset:seed.preset,kind,selection:selection??'default',requestId,state:'STARTED',progress:[]};rows.push(row);flush();
 const task=await client.submit(req(root,requestId),input,{...(selection?{costObservation:selection}:{}),onProgress:p=>{row.progress.push(p);flush();}});const result=await settle(task.result),closed=await settle(task.closed);if(task.cost)row.cost=await task.cost;row.releaseConfirmed=!closed.error;row.state=result.error?'FAILED':'RESULT';if(result.error)row.error={code:result.error.code,message:result.error.message,details:result.error.details};flush();assert(!closed.error);
 if(kind==='proposal'){if(result.error)throw result.error;const value=result.value;assert.equal(value.requestId,requestId);assert.equal(value.kind,'changeset-preview');assert.equal(value.proposal.status,'awaitingApproval');assert.equal(value.proposal.approval,null);assert.equal(value.proposal.files.length,1);const f=value.proposal.files[0];assert.equal(f.beforeText,readFileSync(join(root,f.path),'utf8'));const expected=JSON.parse(f.beforeText);expected.objects.find(o=>o.id==='fixture:audio').components.find(c=>c.id==='fixture:audio-bus').data.volume=.75;assert.deepEqual(JSON.parse(f.afterText),expected);files.push(value.proposal.files);row.files=value.proposal.files;}
 else{assert(result.error);assert(result.error.code&&!result.error.code.startsWith('TASK_'));errors.push(row.error);}
 if(!selection)assert(!Object.hasOwn(task,'cost'));else{assert.equal(row.cost.format,selection);if(selection===V2){parseTaskCostSnapshot(row.cost,task.id,true,V2,requestId);assert.equal(row.cost.worker.state,'AVAILABLE');assert.equal(row.cost.worker.snapshot.handlerStatus,kind==='proposal'?'SUCCEEDED':'FAILED');}}
 assert.deepEqual(source(root),before);row.sourceUnchanged=true;const scratch=readdirSync(storage).filter(n=>n.startsWith('fp-compute-'));assert.equal(scratch.length,1);assert.deepEqual(readdirSync(join(storage,scratch[0])),['.owner.json']);row.scratchClean=true;flush();}
 assert.deepEqual(files[0],files[1]);assert.deepEqual(files[0],files[2]);assert.deepEqual(errors[0],errors[1]);assert.deepEqual(errors[0],errors[2]);
 client.close();await client.closed;const ended=await Promise.race([exit,delay(15000).then(()=>null)]);assert(ended);assert.equal(ended.code,0);rows.push({preset:seed.preset,kind:'service-exit',...ended});flush();return{realServiceProcess:true,defaultV1V2Previews:3,originalErrors:3,unsupportedChainRejectedBeforeAdmission:true,sourceAndCompleteFilesParity:true,scratchClean:true,normalExit:true};}
 finally{client?.close();if(!exited)child.kill();await exit;writeFileSync(join(storage,'stdout.log'),stdout);writeFileSync(join(storage,'stderr.log'),stderr);}
}}));
if(!prepared)cases.push({id:'ordinary-shared-entry-v2-selected-and-before-admission-cancel',async run(){
 process.env.AIGAME_COMPUTE_SERVICE_DIRECTORY=join(out,'shared');
 const seed=fixture.presets[0],root=join(out,seed.preset,'project'),requestId=randomUUID(),before=source(root);
 const cancelled=startSharedComputation(req(root,requestId),{},{costObservation:V2});cancelled.cancel();await assert.rejects(cancelled.result,{code:'TASK_CANCELLED'});await cancelled.closed;await assert.rejects(cancelled.cost,{code:'TASK_CANCELLED'});
 const task=startSharedComputation(req(root,requestId),inputFor(root,requestId,[fixture.inputs[0].cycles[0].operations[7]]),{costObservation:V2});const value=await task.result;await task.closed;const cost=await task.cost;assert.equal(cost.format,V2);assert.equal(cost.worker.state,'AVAILABLE');assert.equal(cost.service.complete,true);assert.equal(value.proposal.status,'awaitingApproval');assert.equal(value.proposal.approval,null);assert.deepEqual(source(root),before);rows.push({kind:'shared-entry',cost,files:value.proposal.files,sourceUnchanged:true});flush();return{cancelledBeforeAdmission:true,sharedSelectedWorkerAvailable:true};
}});
const watchdog=setTimeout(()=>{console.error('Service worker checker watchdog');process.exit(1);},180000);
try{const gate=await runEngineGate('R17','r17-studio-ai-delivery/1',mode+'-service-worker-cost','PRIVATE_SERVICE_WORKER_DELIVERY_NOT_GUI_OR_PERFORMANCE_QUALIFICATION',cases,[...inputs],()=>[raw]);console.log(JSON.stringify({gate:join(gate.output,'result.json'),raw:out,status:gate.report.status}));}finally{clearTimeout(watchdog);}
