import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdirSync,mkdtempSync,readFileSync,readdirSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {build} from 'esbuild';
import {createControllerPerformanceProjectFixture} from './controller-performance-project-fixture.ts';
import {prepareNativePlayerPackage} from '../../studio/workspace/player-build-service.ts';
import {ownedProcessIdentity,observeWindowProcesses,summarizeWindowObservation,type OwnedProcess} from './window-process-observation.ts';
import {nativeRuntimeEvidenceSources} from '../r10/native-runtime-sources.ts';
import {referenceMachine} from './reference-machine.ts';
import {runEngineGate} from './evidence.ts';
import contract from '../../docs/design/R15-RENDER-ANIMATION-CONTRACT.json' with {type:'json'};

mkdirSync('artifacts/engine-functional/r15-controller-player-window-process',{recursive:true});
const out=mkdtempSync(resolve('artifacts/engine-functional/r15-controller-player-window-process/run-')),files:string[]=[];
const save=(name:string,value:unknown)=>{const p=join(out,name+'.json');writeFileSync(p,JSON.stringify(value,null,2));files.push(p);return p;};
const deps=await build({entryPoints:['scripts/engine/check-r15-controller-player-window-process.ts'],bundle:true,platform:'node',format:'esm',packages:'external',write:false,metafile:true,logLevel:'silent'});
const percentile=(values:number[],p:number)=>[...values].sort((a,b)=>a-b)[Math.ceil(values.length*p)-1]!;

async function runWindow(path:string,repetition:number){
 const startedAt=performance.now(),startedUnixMs=Date.now(),child=spawn(resolve('target/release/ai-game-player.exe'),['--package',path,'--native-window-input-trace','--profile-frames','1320'],{windowsHide:true,stdio:['ignore','pipe','pipe']});
 assert(child.pid);let stdout='',stderr='',buffer='',presented=0,tick=0;const traces:any[]=[],observations:any[]=[],pending:Promise<void>[]=[];
 const milestones=new Set([160,400,640,880,1200]);let identity:OwnedProcess|undefined,firstPresentation:any,lastPresentation:any;
 const clock=()=>({frame:presented,tick,atMs:performance.now()-startedAt});
 child.stdout.setEncoding('utf8');child.stderr.setEncoding('utf8');
 child.stdout.on('data',(chunk:string)=>{stdout+=chunk;});
 child.stderr.on('data',(chunk:string)=>{stderr+=chunk;buffer+=chunk;for(;;){const i=buffer.indexOf('\n');if(i<0)break;const line=buffer.slice(0,i);buffer=buffer.slice(i+1);let event:any;try{event=JSON.parse(line);}catch{continue;}traces.push(event);if(event.stage==='present-submitted'){
  presented++;tick=event.tick;firstPresentation??=event;lastPresentation=event;
  if(milestones.has(presented)){
   const requested=clock();pending.push((async()=>{assert(identity,'Owned process identity was not captured before warm observation');const os=await observeWindowProcesses([identity]);const completed=clock();const summary=summarizeWindowObservation(os);observations.push({requested,completed,os,summary});})().catch(error=>{observations.push({requested,completed:clock(),error:String(error),summary:{processStatus:'NOT_RUN'}});}));
  }
 }} });
 const ended=new Promise<{code:number|null;signal:NodeJS.Signals|null;exitAtMs:number;exitUnixMs:number}>((resolveEnd,reject)=>{child.once('error',reject);child.once('close',(code,signal)=>resolveEnd({code,signal,exitAtMs:performance.now()-startedAt,exitUnixMs:Date.now()}));});
 const timeout=setTimeout(()=>{if(child.exitCode===null&&child.signalCode===null)child.kill();},180000);
 try{identity=await ownedProcessIdentity(child.pid,'release:player');const end=await ended;await Promise.all(pending);save('process-'+repetition,{identity,end,stdout,stderr,observations});assert.equal(end.code,0,stderr);assert.equal(end.signal,null);
  const r=JSON.parse(stdout);assert.equal(r.framesPresented,1320);assert.equal(r.drawableCount,672);assert(r.ticksExecuted>=720);assert.equal(r.completeFrameTimings.status,'MEASURED');assert.equal(r.completeFrameTimings.pendingCallbacks,0);assert(!traces.some(t=>t.stage==='trace-truncated'||t.failure||t.status==='failed'));
  assert(observations.length===5);observations.sort((a,b)=>a.requested.frame-b.requested.frame);assert(observations.every(o=>o.summary.processStatus==='MEASURED'));assert(observations[0].requested.tick>=120);assert(observations.at(-1).requested.tick>=720);
  const warm=observations[0],last=observations.at(-1),minTicks=last.requested.tick-warm.completed.tick,maxTicks=last.completed.tick-warm.requested.tick;
  const minFrames=last.requested.frame-warm.completed.frame,maxFrames=last.completed.frame-warm.requested.frame;
  assert(minTicks>=600&&maxTicks>=minTicks);assert(minFrames>=600&&maxFrames>=minFrames);
  const cpuDelta=last.summary.cpuMs-warm.summary.cpuMs;assert(cpuDelta>=0);const cpuPerTickInterval=[cpuDelta/maxTicks,cpuDelta/minTicks],cpuPerFrameInterval=[cpuDelta/maxFrames,cpuDelta/minFrames];
  const peakRssMiB=Math.max(...observations.map(o=>o.summary.peakRssUpperBoundBytes))/(1024*1024),warmGrowthMiB=(last.summary.rssBytes-warm.summary.rssBytes)/(1024*1024);
  const driverSamples=observations.flatMap(o=>o.summary.driverByProcess),allDriverMeasured=driverSamples.every(s=>s.driverStatus==='MEASURED');
  const allocationUpperBoundMiB=allDriverMeasured?Math.max(...driverSamples.map(s=>s.driverBytes['dedicated usage']+s.driverBytes['shared usage']))/(1024*1024):undefined;
  const afterExit=await observeWindowProcesses([identity],false);assert.equal(afterExit.processes[0].status,'NOT_RUN');assert.equal(afterExit.processes[0].rssBytes,undefined);assert.equal(r.controllerWindowConstruction.residentOutputsAfterClose,0);
  assert(firstPresentation&&lastPresentation);const closeUpperMs=end.exitUnixMs+1-Number(BigInt(lastPresentation.clockBridge.unixBeforeNs))/1e6;assert(closeUpperMs>=0);
  const rows=r.completeFrameTimings.rows.filter((row:any)=>row.sampled).slice(120,720);assert.equal(rows.length,600);const completeCpuP95=percentile(rows.map((row:any)=>row.hostCompletePresentationMs),.95);
  return{repetition,identity,totalActualPresentedFrames:r.framesPresented,actualSourceTicks:r.ticksExecuted,observations,afterExit,
   cpuDeltaMs:cpuDelta,sourceTickCountInterval:[minTicks,maxTicks],presentedFrameCountInterval:[minFrames,maxFrames],wholeProcessCpuMsPerTickInterval:cpuPerTickInterval,wholeProcessCpuMsPerFrameInterval:cpuPerFrameInterval,
   wholeProcessCpuPerTickVsParentBound:cpuPerTickInterval[1]<=contract.budgets.meanProcessCpuMsPerTick?'PASS':cpuPerTickInterval[0]>contract.budgets.meanProcessCpuMsPerTick?'FAIL':'NOT_RUN_OBSERVATION_BRACKET',
   cpuScope:'Whole owned Player process includes embedded simulation worker and window/renderer/resource threads. OS reads are bracketed by actual trace progress; interval bounds are conservative, no guessed observer subtraction. This includes more work than the independently measured Runtime process; failures are retained and do not replace that receipt.',
   completeCpuP95,completeFrameBudget:completeCpuP95<=contract.budgets.frameProcessingP95Ms?'PASS':'FAIL',peakRssMiB,warmGrowthMiB,rssBudget:peakRssMiB<=contract.budgets.playerPeakRssMiB?'PASS':'FAIL',warmGrowthBudget:warmGrowthMiB<=contract.budgets.warmRssGrowthMiB?'PASS':'FAIL',
   driverStatus:allDriverMeasured?'MEASURED':'NOT_RUN',allocationUpperBoundMiB,driverAllocationVsPayloadBound:allocationUpperBoundMiB===undefined?'NOT_RUN':allocationUpperBoundMiB<=contract.budgets.gpuPayloadMiB?'PASS':'FAIL',physicalGpuResidency:'NOT_RUN',
   firstPresentSubmittedMs:Number(BigInt(firstPresentation.clockBridge.unixAfterNs))/1e6-startedUnixMs,coldComposedReady:'NOT_RUN_ACTUAL_PIXEL_REQUIRED',lastPresentToActualExitedUpperMs:closeUpperMs,closeUpperBudget:closeUpperMs<=contract.budgets.closeMaxMs?'PASS':'FAIL',
   postCycleRssGrowth:'NOT_RUN_SAME_SURVIVING_PROCESS_REOPEN_REQUIRED',inputToPixel:'NOT_RUN',wholeParentQualification:'NOT_RUN',scope:'Actual reference machine/default Release Worker/Player surface source7/SDK2,672drawables.1320presentations preserve complete source720 journey and post-source720 samples. Five real OS group reads cover120warm source/600+sourceTicks and600+actualpresentations; driver allocation and payload/physical memory scopes remain distinct. No user process is measured or stopped.'};
 }finally{clearTimeout(timeout);if(child.exitCode===null&&child.signalCode===null){child.kill();await ended;}}
}

await runEngineGate('R15','r15-render-animation/1','controller-player-window-process','ACTUAL_EXACT_PARENT_RELEASE_FULL720SOURCE_WHOLE_PROCESS_CPU_RSS_DRIVER_ALLOCATION_CLOSE_THREE_RUNS_PARENT_PENDING',[
 {id:'normal-source7-sdk2-default-release-player-full-process-counter-identities-and-original-parent-budgets-three-reference-machine-runs',async run(){
  const hardware=referenceMachine();assert.equal(hardware.id,contract.budgets.referenceMachineId);save('hardware',hardware);const f=createControllerPerformanceProjectFixture(out),compiled=prepareNativePlayerPackage(f.root,{id:'fixture:r15-player-window-process',name:'Player process observation',version:'1'},f.manifest.scene,'functional-r15');assert.equal(compiled.payload.runtime.native.version,'native-player/13');assert.equal(f.document.runtimeSource.roots.definition.socket.boneId,'bone:joint15');assert.equal(f.document.attachments.bindings.length,32);
  const path=join(f.root,'window-process.json');writeFileSync(path,JSON.stringify(compiled.payload));const measurements=[];for(let repetition=0;repetition<3;repetition++){const row=await runWindow(path,repetition);save('measurement-'+repetition,row);measurements.push(row);}
  files.push(...readdirSync(f.root,{recursive:true,withFileTypes:true}).filter(e=>e.isFile()).map(e=>join(e.parentPath,e.name)));
  return{measurements,budgetFailuresPreserved:measurements.reduce((sum,row)=>sum+[row.wholeProcessCpuPerTickVsParentBound,row.completeFrameBudget,row.rssBudget,row.warmGrowthBudget,row.driverAllocationVsPayloadBound,row.closeUpperBudget].filter(s=>s==='FAIL').length,0),formalP83_02:'NOT_RUN'};
 }}
],['scripts/engine/check-r15-controller-player-window-process.ts',...Object.keys(deps.metafile!.inputs),...nativeRuntimeEvidenceSources(),'target/release/ai-game-player.exe','target/release/game-runtime.exe','docs/design/R15-WINDOW-RESIDENCY-MEASUREMENT-CONTRACT.json','docs/design/R15-PLAYER-COMPLETE-FRAME-MEASUREMENT-CONTRACT.json','docs/design/R15-PLAYER-PROFILE-STARTUP-CONTRACT.json','docs/design/R15-PLAYER-RECOVERY-ACCOUNTING-CONTRACT.json','docs/design/R15-PLAYER-WORKER-COST-CONTRACT.json','docs/design/R15-PLAYER-SNAPSHOT-OWNERSHIP-CONTRACT.json','docs/design/R15-PLAYER-TYPED-POSE-HANDOFF-CONTRACT.json','docs/design/R15-RENDER-ANIMATION-CONTRACT.json'],()=>files);
