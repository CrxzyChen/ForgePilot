import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {appendFileSync,mkdirSync,mkdtempSync,readFileSync,readdirSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {build} from 'esbuild';
import {createControllerPerformanceProjectFixture} from './controller-performance-project-fixture.ts';
import {prepareNativePlayerPackage} from '../../studio/workspace/player-build-service.ts';
import {ownedProcessIdentity,observeWindowProcesses,summarizeWindowObservation,type OwnedProcess} from './window-process-observation.ts';
import {nativeRuntimeEvidenceSources} from '../r10/native-runtime-sources.ts';
import {referenceMachine} from './reference-machine.ts';
import {hashFile,runEngineGate} from './evidence.ts';
import contract from '../../docs/design/R15-RENDER-ANIMATION-CONTRACT.json' with {type:'json'};
const generated=resolve('artifacts/engine-functional/r15-player-cycle-observer/v5'),receiptPath=join(generated,'source-diff.json'),sourceReceipt=JSON.parse(readFileSync(receiptPath,'utf8'));
const player=resolve('target/release/ai-game-player-cycle-observer.exe');
mkdirSync('artifacts/engine-functional/r15-player-same-process-cycles',{recursive:true});const out=mkdtempSync(resolve('artifacts/engine-functional/r15-player-same-process-cycles/run-')),files:string[]=[];
const deps=await build({entryPoints:['scripts/engine/check-r15-player-same-process-cycles.ts'],bundle:true,platform:'node',format:'esm',packages:'external',write:false,metafile:true,logLevel:'silent'});
function verifySources(){for(const[p,h]of Object.entries(sourceReceipt.originalHashes))assert.equal(hashFile(p),h);for(const[p,h]of Object.entries(sourceReceipt.generatedHashes))if(!p.endsWith('Cargo.lock'))assert.equal(hashFile(p),h);assert.equal(sourceReceipt.reverseByteEquality,true);assert.equal(sourceReceipt.changes.length,5);return{sourceReceipt:receiptPath,resolvedDiagnosticLock:hashFile(join(generated,'Cargo.lock')),binary:hashFile(player),originalPlayer:hashFile('target/release/ai-game-player.exe'),shaderRoute:sourceReceipt.allShaders};}
const delay=(ms:number)=>new Promise(r=>setTimeout(r,ms));
async function runCycles(packagePath:string,dir:string){
 const child=spawn(player,['--package',packagePath,'--native-window-input-trace','--profile-frames','1320'],{windowsHide:true,stdio:['pipe','pipe','pipe']});assert(child.pid);
 const stdoutPath=join(dir,'stdout.jsonl'),stderrPath=join(dir,'stderr.jsonl');writeFileSync(stdoutPath,'');writeFileSync(stderrPath,'');files.push(stdoutPath,stderrPath);
 let identity:OwnedProcess|undefined,stdoutBuffer='',stderrBuffer='',stdoutBytes=0,stderrBytes=0,nextIdle=0,tracePresented=0,traceClosed=0,truncated=false,handlerError:unknown;
 const receipts:any[]=[],observations:any[]=[],pending:Promise<void>[]=[];
 const fail=(e:unknown)=>{handlerError??=e;if(child.exitCode===null&&child.signalCode===null)child.kill();};
 child.stdout.setEncoding('utf8');child.stderr.setEncoding('utf8');
 child.stdout.on('data',(chunk:string)=>{try{stdoutBytes+=Buffer.byteLength(chunk);assert(stdoutBytes<=64*1024*1024);appendFileSync(stdoutPath,chunk);stdoutBuffer+=chunk;for(;;){const index=stdoutBuffer.indexOf('\n');if(index<0)break;const line=stdoutBuffer.slice(0,index);stdoutBuffer=stdoutBuffer.slice(index+1);if(!line.startsWith('{'))continue;const r=JSON.parse(line);if(r.kind==='ai-game-player/window-smoke'){const path=join(dir,'session-'+receipts.length+'.json');writeFileSync(path,JSON.stringify(r));files.push(path);receipts.push({path,r});}}}catch(e){fail(e)}});
 child.stderr.on('data',(chunk:string)=>{try{stderrBytes+=Buffer.byteLength(chunk);assert(stderrBytes<=64*1024*1024);appendFileSync(stderrPath,chunk);stderrBuffer+=chunk;for(;;){const index=stderrBuffer.indexOf('\n');if(index<0)break;const line=stderrBuffer.slice(0,index);stderrBuffer=stderrBuffer.slice(index+1);let e:any;try{e=JSON.parse(line)}catch{continue}
  if(e.stage==='trace-truncated'||e.failure||e.status==='failed')truncated=true;
  if(e.stage==='present-submitted')tracePresented++;
  if(e.stage==='window-loop-ended'){assert(!e.details.failure);traceClosed++;}
  if(e.kind==='player-cycle-idle/1'){
   const cycle=nextIdle++;assert.equal(e.cycle,cycle);assert.equal(e.pid,child.pid);assert.equal(e.normalRunReturned,true);assert.equal(e.idleWaitMs,500);
   const observed=pending.length;assert.equal(observed,cycle);pending.push((async()=>{
    for(let wait=0;receipts.length<=cycle&&wait<400;wait++)await delay(5);assert(receipts.length>cycle,'Normal receipt not received');assert(identity,'Owned identity missing');
    const entry=receipts[cycle]!,r=entry.r;assert.equal(r.framesPresented,1320);assert(r.ticksExecuted>=720);assert.equal(r.drawableCount,672);assert.equal(r.capturedGpuFrame,false);assert.equal(r.controllerWindowConstruction.residentOutputsAfterClose,0);assert.equal(r.completeFrameTimings.pendingCallbacks,0);assert.equal(r.completeFrameTimings.boundaries.close,1);
    assert.equal(r.controllerWindowConstruction.resources.actualSourceReads,1);assert.equal(r.controllerWindowConstruction.resources.actualMeshReads,4);assert.equal(r.controllerWindowConstruction.presentation.work.hotVertexUploads,0);assert.equal(r.controllerWindowConstruction.runtimeWork.moduleCompilations,1);
    const os=await observeWindowProcesses([identity],false),summary=summarizeWindowObservation(os);assert.equal(summary.processStatus,'MEASURED');assert.equal(os.processes[0]!.pid,child.pid);assert.equal(os.processes[0]!.startUtcTicks,identity.startUtcTicks);
    const row={cycle,normalReceipt:entry.path,actualPresentations:r.framesPresented,sourceTicks:r.ticksExecuted,residentControllerOutputsAfterClose:0,normalRunReturned:true,os,summary};observations.push(row);const path=join(dir,'idle-'+cycle+'.json');writeFileSync(path,JSON.stringify(row));files.push(path);
    child.stdin.write(JSON.stringify({command:'continue',cycle})+'\n');
   })().catch(fail));
  }
 }}catch(e){fail(e)}});
 const ended=new Promise<{code:number|null;signal:NodeJS.Signals|null}>((resolveEnd,reject)=>{child.once('error',reject);child.once('close',(code,signal)=>resolveEnd({code,signal}));});const timer=setTimeout(()=>fail(Error('PLAYER_CYCLE_OBSERVER_TIMEOUT')),300000);
 try{identity=await ownedProcessIdentity(child.pid,'release:player-cycle');const end=await ended;await Promise.all(pending);assert(!handlerError,String(handlerError));assert.equal(end.code,0);assert.equal(end.signal,null);assert.equal(truncated,false);assert.equal(receipts.length,4);assert.equal(observations.length,4);assert.equal(traceClosed,4);assert(tracePresented>=4*1320);assert.equal(nextIdle,4);
  const baseline=observations[0],baselineRssMiB=baseline.summary.rssBytes/1048576,cycles=observations.slice(1).map(o=>({cycle:o.cycle,sourceTicks:o.sourceTicks,actualPresentations:o.actualPresentations,postRssMiB:o.summary.rssBytes/1048576,growthMiB:(o.summary.rssBytes-baseline.summary.rssBytes)/1048576,growthBudget:(o.summary.rssBytes-baseline.summary.rssBytes)/1048576<=contract.budgets.postCycleRssGrowthMiB?'PASS':'FAIL',pidBirthUnchanged:true,residentControllerOutputsAfterClose:0,normalRunReturned:true}));
  const afterExit=await observeWindowProcesses([identity],false);assert.equal(afterExit.processes[0]!.status,'NOT_RUN');assert.equal(afterExit.processes[0]!.rssBytes,undefined);const result={identity,baselineRssMiB,cycles,observations,tracePresented,traceClosed,afterExit,driver:'NOT_RUN',performance:'NOT_RUN',scope:'Same surviving artifact host uses original normal Player admission/Worker/PlayerApp surface/resources/close with a surviving Windows event loop; four full1320presentation sessions. Diagnostic event-loop wrapper is not the shipped entry point.'};const path=join(dir,'measurement.json');writeFileSync(path,JSON.stringify(result,null,2));files.push(path);
  assert(cycles.every(c=>c.growthBudget==='PASS'),JSON.stringify(cycles));return result;
 }finally{clearTimeout(timer);if(child.exitCode===null&&child.signalCode===null){child.kill();await ended;}}
}
await runEngineGate('R15','r15-render-animation/1','player-same-process-cycles','ACTUAL_THREE_SURVIVING_PLAYER_PROCESS_NINE_FULL_REOPEN_RSS_GROWTH_QUALIFICATION',[
 {id:'diagnostic-source-reversal-original-dependencies-shaders-and-player-unchanged',run:verifySources},
 ...[0,1,2].map(repetition=>({id:'same-surviving-player-full-parent-three-reopens-repetition-'+repetition,async run(){assert.equal(referenceMachine().id,contract.budgets.referenceMachineId);const dir=join(out,'rep-'+repetition);mkdirSync(dir);const f=createControllerPerformanceProjectFixture(dir);assert.equal(f.document.runtimeSource.roots.definition.socket.boneId,'bone:joint15');assert.equal(f.document.attachments.bindings.length,32);const compiled=prepareNativePlayerPackage(f.root,{id:'fixture:r15-player-cycle',name:'Player cycle observation',version:'1'},f.manifest.scene,'functional-r15');assert.equal(compiled.payload.runtime.native.version,'native-player/13');const path=join(f.root,'cycles.json');writeFileSync(path,JSON.stringify(compiled.payload));const result=await runCycles(path,dir);files.push(...readdirSync(f.root,{recursive:true,withFileTypes:true}).filter(e=>e.isFile()).map(e=>join(e.parentPath,e.name)));console.log('Measured Player surviving process repetition '+repetition+'; three original RSS budgets PASS');return{repetition,...result};}}))
],['scripts/engine/check-r15-player-same-process-cycles.ts','scripts/engine/prepare-player-cycle-observer.ts','docs/design/R15-CURRENT-GPU-PAYLOAD-SCOPE-OBSERVER-ROUTING-ADDENDUM.json','docs/design/R12-BORROWED-SNAPSHOT-OBSERVER-ROUTING-ADDENDUM.json',...Object.keys(deps.metafile!.inputs),...nativeRuntimeEvidenceSources(),player,'target/release/ai-game-player.exe',receiptPath,...Object.keys(sourceReceipt.generatedHashes),'docs/design/R15-PLAYER-SAME-PROCESS-CYCLE-CONTRACT.json','docs/design/R15-RENDER-ANIMATION-CONTRACT.json','artifacts/engine-functional/R15/player-same-process-cycles-before/run-G8uQAp/result.json'],()=>files);
