import assert from 'node:assert/strict';
import {mkdirSync,mkdtempSync,readFileSync,readdirSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {spawnSync} from 'node:child_process';
import {build} from 'esbuild';
import {createControllerPerformanceProjectFixture} from './controller-performance-project-fixture.ts';
import {prepareNativePlayerPackage} from '../../studio/workspace/player-build-service.ts';
import {nativeRuntimeEvidenceSources} from '../r10/native-runtime-sources.ts';
import {referenceMachine} from './reference-machine.ts';
import {runEngineGate} from './evidence.ts';
import contract from '../../docs/design/R15-RENDER-ANIMATION-CONTRACT.json' with {type:'json'};

mkdirSync('artifacts/engine-functional/r15-controller-source720-player-frames',{recursive:true});
const out=mkdtempSync(resolve('artifacts/engine-functional/r15-controller-source720-player-frames/run-')),files:string[]=[];
const save=(name:string,value:unknown)=>{const path=join(out,name+'.json');writeFileSync(path,JSON.stringify(value,null,2));files.push(path);return path;};
const deps=await build({entryPoints:['scripts/engine/check-r15-controller-source720-player-frames.ts'],bundle:true,platform:'node',format:'esm',packages:'external',write:false,metafile:true,logLevel:'silent'});
const percentile=(values:number[],p:number)=>[...values].sort((a,b)=>a-b)[Math.ceil(values.length*p)-1]!;
await runEngineGate('R15','r15-render-animation/1','controller-source720-player-frames','MEASURED_EXACT_JOINT15_ATTACHMENT2_FULL720SOURCE_RELEASE960PRESENTATIONS120WARM600_COMPLETE_FRAME_THREE_RUNS_PARENT_PENDING',[
 {id:'normal-source7-sdk2-compiler13-default-release-worker-player-full720-source-ticks-exact672drawables-960presentations-three-reference-machine-runs',run(){
  const hardware=referenceMachine();assert.equal(hardware.id,contract.budgets.referenceMachineId);save('hardware',hardware);
  const f=createControllerPerformanceProjectFixture(out),compiled=prepareNativePlayerPackage(f.root,{id:'fixture:r15-controller-complete-frames',name:'Controller complete frames',version:'1'},f.manifest.scene,'functional-r15');
  assert.equal(compiled.payload.sdkVersion,'game-sdk/2');assert.equal(compiled.payload.runtime.native.version,'native-player/13');assert.equal(compiled.animationClosure.files.length,7);
  assert.equal(f.document.version,'native-animation-controller/2');assert.equal(f.document.attachments.bindings.length,32);
  assert(f.document.attachments.bindings.every(b=>b.socketId==='socket:hand'));
  assert.equal(f.document.runtimeSource.roots.definition.socket.boneId,'bone:joint15');
  const packagePath=join(f.root,'frames.json');writeFileSync(packagePath,JSON.stringify(compiled.payload));const measurements=[];
  for(let repetition=0;repetition<3;repetition++){
   const c=spawnSync(resolve('target/release/ai-game-player.exe'),['--package',packagePath,'--native-window-input-trace','--profile-frames','960'],{encoding:'utf8',windowsHide:true,timeout:180000,maxBuffer:64*1024*1024});
   save('process-'+repetition,{exit:c.status,error:c.error?.message,stdout:c.stdout,stderr:c.stderr});assert(!c.error);assert.equal(c.status,0,c.stderr);
   const reports=c.stdout.split(/\r?\n/u).filter(line=>line.startsWith('{')).map(line=>JSON.parse(line)),r=reports.find(r=>r.kind==='ai-game-player/window-smoke');assert(r);assert.equal(r.framesPresented,960);assert.equal(r.drawableCount,672);assert(r.ticksExecuted>=720);save('receipt-'+repetition,r);
   const traces=c.stderr.split(/\r?\n/u).flatMap(line=>{try{return[JSON.parse(line)];}catch{return[];}});assert(!traces.some(t=>t.stage==='trace-truncated'||t.failure||t.status==='failed'));
   const allPresentations=traces.filter(t=>t.stage==='present-submitted'),startupPresentations=allPresentations.length-r.frameTimings.length;
   assert(startupPresentations===0||startupPresentations===1);assert(allPresentations.slice(0,startupPresentations).every(t=>t.tick===0));
   const presentations=allPresentations.slice(startupPresentations);assert.equal(presentations.length,960);assert.deepEqual(presentations.map(t=>t.tick),r.frameTimings.map((row:any)=>row.tick));
   const profile=r.completeFrameTimings;assert.equal(profile.version,'player-complete-frame-profile/1');assert.equal(profile.status,'MEASURED');assert.equal(profile.pendingCallbacks,0);assert.equal(profile.pendingCpuMs,0);assert.equal(profile.boundaries.close,1);
   assert.equal(profile.completedPresentations,allPresentations.length);assert.deepEqual(profile.rows.map((row:any)=>row.tick),allPresentations.map(t=>t.tick));
   const sampled=profile.rows.filter((row:any)=>row.sampled);assert.equal(sampled.length,960);assert.deepEqual(sampled.map((row:any)=>row.tick),r.frameTimings.map((row:any)=>row.tick));
   for(let i=0;i<sampled.length;i++){
    const row=sampled[i];assert.equal(row.deviceGeneration,1);assert.equal(row.capture,false);assert.equal(row.source.revision.length,64);assert(row.source.session.startsWith('session:'));assert.equal(row.source.scene,f.scene.id);
    assert(Number.isFinite(row.hostCompletePresentationMs)&&row.hostCompletePresentationMs>=r.frameTimings[i].hostRenderMs);
    assert(Number.isSafeInteger(row.hostCallbacks)&&row.hostCallbacks>=1);assert.equal(row.hostDeferredCallbacks,row.hostCallbacks-1);assert(row.firstObservedTick<=row.lastObservedTick);assert.equal(row.lastObservedTick,row.tick);
   }
   const callbacks=profile.rows.reduce((sum:number,row:any)=>sum+row.hostCallbacks,0)+profile.discards.reduce((sum:number,row:any)=>sum+row.observedCallbacks,0);assert.equal(callbacks,profile.observedCallbacks);
   const completedMs=profile.rows.reduce((sum:number,row:any)=>sum+row.hostCompletePresentationMs,0),discardedMs=profile.discards.reduce((sum:number,row:any)=>sum+row.observedCpuMs,0);
   assert(Math.abs(completedMs-profile.completedCpuMs)<1e-6);assert(Math.abs(discardedMs-profile.discardedCpuMs)<1e-6);assert(Math.abs(profile.completedCpuMs+profile.discardedCpuMs-profile.observedCpuMs)<1e-6);
   const ended=traces.find(t=>t.stage==='window-loop-ended');assert(ended);assert.deepEqual(ended.details.completeFrameTimings,profile);
   const rows=sampled.slice(120,720);assert.equal(rows.length,600);const cpu=rows.map((row:any)=>row.hostCompletePresentationMs),successfulCpu=r.frameTimings.slice(120,720).map((row:any)=>row.hostRenderMs);
   assert.equal(r.gpuFrameTimings.status,'MEASURED');assert.equal(r.gpuFrameTimings.readback,'AFTER_WINDOW_LOOP');assert.equal(r.gpuFrameTimings.samples.length,960);
   const gpuRows=r.gpuFrameTimings.samples.slice(120,720);assert.deepEqual(gpuRows.map((row:any)=>row.frame),Array.from({length:600},(_,i)=>i+121));const gpu=gpuRows.map((row:any)=>row.renderPassMs);assert(gpu.every((v:number)=>Number.isFinite(v)&&v>=0));
   const controller=r.controllerWindowConstruction;assert(controller);assert.equal(controller.presentation.forcedFullReference,false);assert.equal(controller.presentation.work.coldVertexUploads,4);assert.equal(controller.presentation.work.coldDeltaUploads,4);assert.equal(controller.presentation.work.hotVertexUploads,0);assert.equal(controller.resources.actualSourceReads,1);assert.equal(controller.resources.actualMeshReads,4);assert.equal(controller.runtimeWork.moduleCompilations,1);assert.equal(controller.residentOutputsAfterClose,0);
   assert(controller.passes.mainSubmissions>0);assert(controller.passes.shadowSubmissions>0);assert(controller.presentation.work.gpuPayloadBytes<=contract.budgets.gpuPayloadMiB*1024*1024);assert.equal(r.staticMeshResources.animationReadWork.physicalReads,0);
   assert.equal(controller.runtimeWork.posePacketMaterializations,0);
   const gaps=presentations.slice(121,720).map((row:any,index:number)=>(row.atMicros-presentations[120+index].atMicros)/1000),cpuP95=percentile(cpu,.95),gpuP95=percentile(gpu,.95);
   const row={repetition,totalActualPresentedFrames:960,warmFrames:120,measuredFrames:600,actualSourceTicks:r.ticksExecuted,frameTickRange:[rows[0].tick,rows.at(-1).tick],startupPresentations,
    completeFrameCpuP95Ms:cpuP95,completeFrameCpuP99Ms:percentile(cpu,.99),successfulCallbackCpuP95Ms:percentile(successfulCpu,.95),actualDeferredCallbacks:rows.reduce((sum:number,row:any)=>sum+row.hostDeferredCallbacks,0),
    gpuMainPassP95Ms:gpuP95,presentSubmissionGapP95Ms:percentile(gaps,.95),frameProcessingBudget:cpuP95<=contract.budgets.frameProcessingP95Ms?'PASS':'FAIL',gpuMainPassBudget:gpuP95<=contract.budgets.gpuMainPassP95Ms?'PASS':'FAIL',
    controller,adapter:r.staticMeshResources.adapter,source720TickCovered:r.ticksExecuted>=720,
    simulationTiming:r.stepTimingScope,fullPhysical480Restore:'QUALIFIED_BY_SEPARATE_LIFECYCLE_NOT_THIS_WINDOW_RUN',rss:'NOT_RUN',inputToPixel:'NOT_RUN',coldCloseLatency:'NOT_RUN',wholeParentQualification:'NOT_RUN',
    scope:'Actual exact parent source7/SDK2/compiler13 normal Release Worker/PlayerApp/wgpu surface,32joint15followers and672drawables.960actualpresentations,atleast720sourceTicks;first120warm+600consecutiveactualframe samples (remaining240presentations retained, not silently omitted). Preserved old success rows plus all observed deferred CPU; optional main GPU timestamps enabled. Startup/GPU sample offsets explicit; sourceTick journey not inferred from presentation count. Worker/processCPU,totalGPU,photon/scanout,stable60FPS,whole memory/cold/close remain separate.'};
   save('measurement-'+repetition,row);measurements.push(row);
  }
  files.push(...readdirSync(f.root,{recursive:true,withFileTypes:true}).filter(e=>e.isFile()).map(e=>join(e.parentPath,e.name)));
  return{measurements,budgetFailuresPreserved:measurements.filter(row=>row.frameProcessingBudget==='FAIL'||row.gpuMainPassBudget==='FAIL').length,formalP83_02:'NOT_RUN'};
 }}
],['scripts/engine/check-r15-controller-source720-player-frames.ts',...Object.keys(deps.metafile!.inputs),...nativeRuntimeEvidenceSources(),'target/release/ai-game-player.exe','target/release/game-runtime.exe','target/debug/ai-game-player.exe','docs/design/R15-RENDER-ANIMATION-CONTRACT.json','docs/design/R15-PLAYER-COMPLETE-FRAME-MEASUREMENT-CONTRACT.json','docs/design/R15-CONTROLLER-PLAYER-CONTRACT.json'],()=>files);
