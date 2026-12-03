import assert from 'node:assert/strict';
import {mkdirSync,mkdtempSync,copyFileSync,writeFileSync,readFileSync,readdirSync} from 'node:fs';
import {dirname,join,relative,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import childProcess from 'node:child_process';
import {syncBuiltinESMExports} from 'node:module';
import {build} from 'esbuild';
import {startPreviewProcess} from '../../studio/runtime-host/adapters/preview-process.ts';
import {PREVIEW_WORKER_COST_VERSION,markPreviewWorkerModulesReady,beginPreviewWorkerHandler,finishPreviewWorkerHandler,parsePreviewWorkerCost} from '../../studio/runtime-host/adapters/preview-worker-cost.ts';
import {startChangeSetPreviewWorker,startChangeSetFileReviewWorker} from '../../studio/workspace/changesets/preview-executor.ts';
import {StudioCommandRegistry} from '../../studio/workspace/studio-command-registry.ts';
import {StudioChangeSetService} from '../../studio/workspace/changesets/index.ts';
import {r17SourceFiles} from './r17-authoring-fixture-v5.ts';
import {hashFile,readJson,runEngineGate} from './evidence.ts';
const base=resolve('artifacts/engine-functional/r17-preview-worker-cost');mkdirSync(base,{recursive:true});const out=mkdtempSync(join(base,'run-'));
process.env.TEMP=process.env.TMP=process.env.TMPDIR=join(out,'temp');mkdirSync(process.env.TEMP);process.env.AIGAME_COMPUTE_SERVICE_DIRECTORY=join(out,'compute');
const fixturePath='artifacts/engine-functional/r17-authoring-fixture-v5/prepared-rWVgmF/fixture.json',fixture=readJson(fixturePath),contractPath='docs/design/R17-PREVIEW-WORKER-COST-v1.json';
const rows=[],raw=join(out,'observations.json'),artifacts=[raw],flush=()=>writeFileSync(raw,JSON.stringify(rows,null,2));flush();
const deps=await build({entryPoints:[process.argv[1],'studio/workspace/changesets/preview-worker.ts','studio/workspace/compute-service-host.ts'],bundle:true,platform:'node',format:'esm',packages:'external',write:false,metafile:true,outdir:join(out,'unused'),logLevel:'silent'});
const inputs=new Set([process.argv[1],fixturePath,contractPath,process.execPath,...Object.keys(deps.metafile.inputs),...['kernelctl','game-runtime','ai-game-player','studio-compute-guard'].map(n=>resolve('target/debug',n+'.exe'))]);
for(const s of fixture.presets)for(const[p,h]of Object.entries(s.sourceHashes)){assert.equal(hashFile(join(s.root,p)),h);inputs.add(join(s.root,p));}
const source=root=>Object.fromEntries(r17SourceFiles(root).map(p=>[relative(root,p).replaceAll('\\','/'),hashFile(p)]));
const fixtureWorker=join(out,'controlled.mjs'),helper=pathToFileURL(resolve('studio/runtime-host/adapters/preview-worker-cost.ts')).href;
writeFileSync(fixtureWorker,`import{markPreviewWorkerModulesReady,beginPreviewWorkerHandler,finishPreviewWorkerHandler}from ${JSON.stringify(helper)};
await new Promise(r=>setTimeout(r,35));
process.once('message',async input=>{beginPreviewWorkerHandler();if(input.mode==='busy'){process.send({type:'progress',phase:'building'});setInterval(()=>{},1000);return;}
await new Promise(r=>setTimeout(r,25));let cost=finishPreviewWorkerHandler(input.requestId,input.mode!=='error');
if(input.mode==='missing')cost=undefined;if(input.mode==='wrong'&&cost)cost.requestId='wrong';
if(input.mode==='unsolicited')cost={unexpected:true};if(input.mode==='exit'){process.exitCode=1;process.disconnect();return;}
const response=input.mode==='error'?{type:'error',error:{code:'ORIGINAL_FAILURE',message:'original worker error'}}:{type:'result',result:{requestId:input.requestId,value:42}};
process.send({...response,...(cost?{workerCost:cost}:{})},()=>process.disconnect());});
markPreviewWorkerModulesReady();`);artifacts.push(fixtureWorker);
const options={workerUrl:pathToFileURL(fixtureWorker),validInput:true,matches:r=>r.value===42,error:(suffix,message)=>Object.assign(Error(message),{code:'FIXTURE_'+suffix}),decodeError:r=>r.error?.code==='ORIGINAL_FAILURE'?Object.assign(Error(r.error.message),{code:r.error.code}):undefined};
const selected={costObservation:PREVIEW_WORKER_COST_VERSION};
const settle=p=>p.then(value=>({ok:true,value}),error=>({ok:false,error}));
const cases=[{id:'default-no-clocks-and-strict-shape',async run(){
 const clock=Reflect.get(performance,'now');let reads=0;try{performance.now=()=>{reads++;return clock.call(performance);};markPreviewWorkerModulesReady();beginPreviewWorkerHandler();assert.equal(finishPreviewWorkerHandler('off',true),undefined);assert.equal(reads,0);}finally{performance.now=clock;}
 const v={format:PREVIEW_WORKER_COST_VERSION,requestId:'one',clock:'worker-monotonic-relative-ms',moduleStartMs:0,moduleEndMs:1,handlerStartMs:2,handlerEndMs:3,handlerStatus:'SUCCEEDED'};
 const copy=parsePreviewWorkerCost(v,'one',true);copy.handlerEndMs=9;assert.equal(v.handlerEndMs,3);
 for(const bad of [null,{}, {...v,requestId:'wrong'},{...v,handlerStartMs:.5},{...v,handlerEndMs:Infinity},{...v,handlerStatus:'FAILED'},{...v,moduleStartMs:1},{...v,extra:1},{...v,clock:['worker-monotonic-relative-ms']}])assert.throws(()=>parsePreviewWorkerCost(bad,'one',true));return{defaultClockReads:0,rejectedShapes:9};
}}, {id:'real-preload-module-handler-and-error-boundaries',async run(){
 const normal=startPreviewProcess({requestId:'normal',mode:'ok'},options);assert(!Object.hasOwn(normal,'workerCost'));assert.equal((await normal.result).value,42);await normal.closed;
 for(const mode of ['ok','error']){const task=startPreviewProcess({requestId:mode,mode},{...options,...selected});const result=await settle(task.result);await task.closed;const cost=await task.workerCost;assert.equal(cost.requestId,mode);assert(cost.moduleEndMs>=30);assert(cost.handlerEndMs-cost.handlerStartMs>=20);assert.equal(cost.handlerStatus,mode==='ok'?'SUCCEEDED':'FAILED');if(mode==='ok')assert.equal(result.value.value,42);else assert.equal(result.error.code,'ORIGINAL_FAILURE');rows.push({id:'controlled',mode,cost});flush();}return{realStaticEvaluationDelay:true,realHandlerDelay:true,originalError:true};
}}, {id:'missing-malformed-cancel-timeout-exit-and-invalid-selection',async run(){
 for(const[mode,extra,code]of [['missing',selected,'FIXTURE_PROTOCOL'],['wrong',selected,'FIXTURE_PROTOCOL'],['unsolicited',{},'FIXTURE_PROTOCOL'],['exit',selected,'FIXTURE_PROCESS_FAILED'],['busy',{...selected,timeoutMs:100},'FIXTURE_TIMEOUT'],['ok',{costObservation:'wrong'},'FIXTURE_INVALID'],['ok',{...selected,signal:AbortSignal.abort()},'FIXTURE_CANCELLED']]){const task=startPreviewProcess({requestId:'failure',mode},{...options,...extra}),result=await settle(task.result);assert.equal(result.error.code,code);await task.closed;if(task.workerCost)await assert.rejects(task.workerCost,{code});}
 const abort=new AbortController();const task=startPreviewProcess({requestId:'cancel-running',mode:'busy'},{...options,...selected,signal:abort.signal,onProgress:()=>abort.abort()});await assert.rejects(task.result,{code:'FIXTURE_CANCELLED'});await task.closed;await assert.rejects(task.workerCost,{code:'FIXTURE_CANCELLED'});return{failurePaths:8,noFabricatedCost:true};
}}, {id:'selected-spawn-failure-preserves-error-and-cache-release',async run(){
 const originalSpawn=childProcess.spawn;let release,closed=false,releases=0;const barrier=new Promise(r=>{release=r;});
 childProcess.spawn=()=>{throw Error('controlled process creation failure');};syncBuiltinESMExports();
 try{const task=startPreviewProcess({requestId:'spawn-failure',mode:'ok'},{...options,...selected,compileCache:{lease:()=>({directory:out,release:()=>{releases++;return barrier;}})}});void task.closed.then(()=>{closed=true;});const failure=await settle(task.result),costFailure=await settle(task.workerCost);assert.equal(failure.error.code,'FIXTURE_START_FAILED');assert.equal(costFailure.error,failure.error);assert.equal(task.started,false);assert.equal(closed,false);release();await task.closed;assert.equal(releases,1);assert.equal(closed,true);return{originalErrorIdentity:true,noWorkerStarted:true,waitsForCacheLeaseRelease:true};}
 finally{release();childProcess.spawn=originalSpawn;syncBuiltinESMExports();}
}}];
for(const seed of fixture.presets)cases.push({id:seed.preset+'/real-source-preview-and-file-review',async run(){
 const root=join(out,seed.preset);for(const p of Object.keys(seed.sourceHashes)){const dst=join(root,p);mkdirSync(dirname(dst),{recursive:true});copyFileSync(join(seed.root,p),dst);}const before=source(root),proposal={summary:'Neutral worker phase intervals',operations:[fixture.inputs.find(p=>p.preset===seed.preset).cycles[0].operations[7]]},baseInput={projectRoot:root,kernelCliPath:resolve('target/debug/kernelctl.exe'),inspectorExecutable:resolve('target/debug/ai-game-player.exe')},values=[];
 for(const observed of [false,true]){const requestId=seed.preset+'-'+String(observed),task=startChangeSetPreviewWorker({...baseInput,kind:'changeset-preview',requestId,proposal},observed?selected:{}),value=await task.result;await task.closed;assert.equal(value.proposal.status,'awaitingApproval');assert.equal(value.proposal.approval,null);assert.deepEqual(source(root),before);const f=value.proposal.files[0];assert.equal(f.beforeText,readFileSync(join(root,f.path),'utf8'));const expected=JSON.parse(f.beforeText);expected.objects.find(o=>o.id==='fixture:audio').components.find(c=>c.id==='fixture:audio-bus').data.volume=.75;assert.deepEqual(JSON.parse(f.afterText),expected);values.push(value.proposal.files);if(observed){const cost=await task.workerCost;assert.equal(cost.requestId,requestId);assert.equal(cost.handlerStatus,'SUCCEEDED');rows.push({id:'source-preview',preset:seed.preset,cost,files:value.proposal.files});}else assert(!Object.hasOwn(task,'workerCost'));flush();}assert.deepEqual(values[0],values[1]);
 const registry=new StudioCommandRegistry({projectRoot:root,kernelCliPath:baseInput.kernelCliPath}),changes=new StudioChangeSetService({projectRoot:root,kernelCliPath:baseInput.kernelCliPath,registry,defaultReviewProtocol:'changeset-review/2'});
 try{const stored=await changes.propose(proposal),args={id:stored.id,proposalHash:stored.proposalHash,path:stored.files[0].path},task=startChangeSetFileReviewWorker({...baseInput,kind:'changeset-file-review',requestId:seed.preset+'-review',review:args},selected),value=await task.result;await task.closed;const cost=await task.workerCost;assert.equal(cost.handlerStatus,'SUCCEEDED');assert.equal(value.review.before.text,stored.files[0].beforeText);assert.equal(value.review.after.text,stored.files[0].afterText);assert.equal(value.review.before.nextOffset,null);assert.equal(value.review.after.nextOffset,null);assert.equal(changes.read(stored.id).approval,null);assert.deepEqual(source(root),before);rows.push({id:'source-review',preset:seed.preset,cost});flush();}finally{registry.dispose();}
 assert.deepEqual(readdirSync(process.env.TEMP).filter(n=>n.startsWith('aigame-changeset-preview-')),[]);return{defaultObservedProposalParity:true,exactSourceAndFieldDelta:true,realFileReview:true,scratchRetired:true};
}});
const gate=await runEngineGate('R17','r17-studio-ai-delivery/1','preview-worker-cost','SCOPED_EXACT_WORKER_WALL_PHASES_NOT_QUALIFICATION',cases,[...inputs],()=>artifacts);
console.log(JSON.stringify({gate:join(gate.output,'result.json'),raw:out,status:gate.report.status}));
