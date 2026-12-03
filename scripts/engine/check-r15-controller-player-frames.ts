import assert from 'node:assert/strict';
import {mkdirSync,mkdtempSync,readFileSync,readdirSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {spawnSync} from 'node:child_process';
import {build} from 'esbuild';
import {createControllerProjectFixture} from './controller-project-fixture.ts';
import {prepareNativePlayerPackage} from '../../studio/workspace/player-build-service.ts';
import {nativeRuntimeEvidenceSources} from '../r10/native-runtime-sources.ts';
import {referenceMachine} from './reference-machine.ts';
import {runEngineGate} from './evidence.ts';
import contract from '../../docs/design/R15-RENDER-ANIMATION-CONTRACT.json' with {type:'json'};
mkdirSync('artifacts/engine-functional/r15-controller-player-frames',{recursive:true});
const out=mkdtempSync(resolve('artifacts/engine-functional/r15-controller-player-frames/run-')),files:string[]=[];
const save=(name:string,value:unknown)=>{const path=join(out,name+'.json');writeFileSync(path,JSON.stringify(value,null,2));files.push(path);return path;};
const deps=await build({entryPoints:['scripts/engine/check-r15-controller-player-frames.ts'],bundle:true,platform:'node',format:'esm',packages:'external',write:false,metafile:true,logLevel:'silent'});
const percentile=(values:number[],p:number)=>[...values].sort((a,b)=>a-b)[Math.ceil(values.length*p)-1]!;
await runEngineGate('R15','r15-render-animation/1','controller-player-frames','MEASURED_NORMAL_FULL_CONTROLLER_RELEASE120WARM600FRAME_THREE_RUNS_BUDGET_FAILURES_RECORDED_PARENT_PENDING',[
 {id:'normal-compiler13-default-release-player-full512_32x4-controller720presentations-three-reference-machine-runs',run(){
  const hardware=referenceMachine();assert.equal(hardware.id,contract.budgets.referenceMachineId);save('hardware',hardware);
  const f=createControllerProjectFixture(out),compiled=prepareNativePlayerPackage(f.root,{id:'fixture:r15-controller-frames',name:'Controller frames',version:'1'},f.manifest.scene,'functional-r15');assert.equal(compiled.payload.runtime.native.version,'native-player/13');
  const packagePath=join(f.root,'frames.json');writeFileSync(packagePath,JSON.stringify(compiled.payload));const measurements=[];
  for(let repetition=0;repetition<3;repetition++){
   const c=spawnSync(resolve('target/release/ai-game-player.exe'),['--package',packagePath,'--native-window-input-trace','--profile-frames','720'],{encoding:'utf8',windowsHide:true,timeout:180000,maxBuffer:64*1024*1024});
   save('process-'+repetition,{exit:c.status,error:c.error?.message,stdout:c.stdout,stderr:c.stderr});assert(!c.error);assert.equal(c.status,0,c.stderr);
   const reports=c.stdout.split(/\r?\n/u).filter(line=>line.startsWith('{')).map(line=>JSON.parse(line)),r=reports.find(r=>r.kind==='ai-game-player/window-smoke');assert(r);assert.equal(r.framesPresented,720);assert.equal(r.drawableCount,640);assert(r.ticksExecuted>0);
   save('receipt-'+repetition,r);
   const traces=c.stderr.split(/\r?\n/u).flatMap(line=>{try{return[JSON.parse(line)];}catch{return[];}});assert(!traces.some(t=>t.stage==='trace-truncated'||t.failure||t.status==='failed'));
   const allPresentations=traces.filter(t=>t.stage==='present-submitted');
   // The normal window may compose Tick0 before the asynchronous start receipt.
   // CPU frame accounting starts only after that receipt; GPU timestamps begin
   // at the first actual composition. Preserve both intervals explicitly.
   const startupPresentations=allPresentations.length-r.frameTimings.length;
   assert(startupPresentations===0||startupPresentations===1);
   assert(allPresentations.slice(0,startupPresentations).every(t=>t.tick===0));
   const presentations=allPresentations.slice(startupPresentations);assert.equal(presentations.length,720);
   assert.deepEqual(presentations.map(t=>t.tick),r.frameTimings.map((row:any)=>row.tick));
   const rows=r.frameTimings.slice(120,720);assert.equal(rows.length,600);const cpu=rows.map((row:any)=>row.hostRenderMs);assert(cpu.every((v:number)=>Number.isFinite(v)&&v>=0));
   assert.equal(r.gpuFrameTimings.status,'MEASURED');assert.equal(r.gpuFrameTimings.readback,'AFTER_WINDOW_LOOP');assert.equal(r.gpuFrameTimings.samples.length,720);
   const gpuRows=r.gpuFrameTimings.samples.slice(120,720);assert.deepEqual(gpuRows.map((row:any)=>row.frame),Array.from({length:600},(_,i)=>i+121));const gpu=gpuRows.map((row:any)=>row.renderPassMs);assert(gpu.every((v:number)=>Number.isFinite(v)&&v>=0));
   const controller=r.controllerWindowConstruction;assert(controller);assert.equal(controller.presentation.forcedFullReference,false);assert.equal(controller.presentation.work.coldVertexUploads,4);assert.equal(controller.presentation.work.coldDeltaUploads,4);assert.equal(controller.presentation.work.hotVertexUploads,0);assert.equal(controller.resources.actualSourceReads,1);assert.equal(controller.resources.actualMeshReads,4);assert.equal(controller.runtimeWork.moduleCompilations,1);assert.equal(controller.residentOutputsAfterClose,0);
   assert(controller.passes.mainSubmissions>0);assert(controller.passes.shadowSubmissions>0);assert(controller.presentation.work.gpuPayloadBytes<=contract.budgets.gpuPayloadMiB*1024*1024);assert.equal(r.staticMeshResources.animationReadWork.physicalReads,0);
   const gaps=presentations.slice(121,720).map((row:any,index:number)=>(row.atMicros-presentations[120+index].atMicros)/1000);
   const row={repetition,warmFrames:120,measuredFrames:600,actualSourceTicks:r.ticksExecuted,frameTickRange:[rows[0].tick,rows.at(-1).tick],startupPresentations,gpuFrameTickRange:[allPresentations[120].tick,allPresentations[719].tick],frameHandlerP95Ms:percentile(cpu,.95),frameHandlerP99Ms:percentile(cpu,.99),gpuMainPassP95Ms:percentile(gpu,.95),presentSubmissionGapP95Ms:percentile(gaps,.95),frameProcessingBudget:percentile(cpu,.95)<=contract.budgets.frameProcessingP95Ms?'PASS':'FAIL',gpuMainPassBudget:percentile(gpu,.95)<=contract.budgets.gpuMainPassP95Ms?'PASS':'FAIL',controller,adapter:r.staticMeshResources.adapter,source600TickCovered:r.ticksExecuted>=600,
    simulationTiming:r.stepTimingScope,fullPhysical480Restore:'QUALIFIED_BY_SEPARATE_LIFECYCLE_NOT_THIS_WINDOW_RUN',rss:'NOT_RUN',inputToPixel:'NOT_RUN',coldCloseLatency:'NOT_RUN',wholeParentQualification:'NOT_RUN',scope:'Normal source7 SDK2 compiler13/default Release Worker/PlayerApp/wgpu surface. Exact720 successful presentations,120warm+600sample; includes ordinary handler acquire/present and main GPU timestamps, not solver CPU, total GPU, photon/scanout or stable60FPS qualification.'};
   save('measurement-'+repetition,row);measurements.push(row);
  }
  files.push(...readdirSync(f.root,{recursive:true,withFileTypes:true}).filter(e=>e.isFile()).map(e=>join(e.parentPath,e.name)));
  return{measurements,budgetsAllPass:measurements.every(row=>row.frameProcessingBudget==='PASS'&&row.gpuMainPassBudget==='PASS'),formalP82_02:'NOT_RUN'};
 }}
],['scripts/engine/check-r15-controller-player-frames.ts',...Object.keys(deps.metafile!.inputs),...nativeRuntimeEvidenceSources(),'target/release/ai-game-player.exe','target/release/game-runtime.exe','target/debug/ai-game-player.exe','docs/design/R15-RENDER-ANIMATION-CONTRACT.json','docs/design/R15-CONTROLLER-PLAYER-CONTRACT.json'],()=>files);
