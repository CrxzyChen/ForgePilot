import assert from 'node:assert/strict';
import {mkdirSync,mkdtempSync,readFileSync,readdirSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {build} from 'esbuild';
import {createControllerPerformanceProjectFixture} from './controller-performance-project-fixture.ts';
import {captureControllerViewport} from '../fixtures/controller-viewport-capture.ts';
import {NativeProjectSession} from '../../studio/workspace/project-session-service.ts';
import type {RuntimeRenderSnapshot} from '../../studio/contracts/runtime-session-protocol.ts';
import {nativeRuntimeEvidenceSources} from '../r10/native-runtime-sources.ts';
import {referenceMachine} from './reference-machine.ts';
import {runEngineGate} from './evidence.ts';
import contract from '../../docs/design/R15-RENDER-ANIMATION-CONTRACT.json' with {type:'json'};

mkdirSync('artifacts/engine-functional/r15-controller-qualified-studio-frames',{recursive:true});
const out=mkdtempSync(resolve('artifacts/engine-functional/r15-controller-qualified-studio-frames/run-')),files:string[]=[];
const save=(name:string,value:unknown)=>{const p=join(out,name+'.json');writeFileSync(p,JSON.stringify(value,null,2));files.push(p);return p;};
const deps=await build({entryPoints:['scripts/engine/check-r15-controller-qualified-studio-frames.ts','studio/electron/renderer/EngineViewport.tsx',
 'studio/workspace/studio-command-registry.ts','studio/electron/model-import-preview-requests.ts','studio/model/model-import-preview-worker.ts'],
 bundle:true,platform:'node',format:'esm',packages:'external',write:false,outdir:'unused-controller-studio-frame-deps',metafile:true,logLevel:'silent'});
const percentile=(v:number[],p:number)=>[...v].sort((a,b)=>a-b)[Math.ceil(v.length*p)-1]!;
await runEngineGate('R15','r15-render-animation/1','controller-qualified-studio-frames','MEASURED_EXACT_JOINT15_ATTACHMENT2_NORMAL_SOURCE7_720TICKS_SEPARATE_CPU_GPU_THREE_RUNS_PARENT_PENDING',[
 {id:'normal-source7-release-runtime-default-owner-workers-production-viewport-three-reference-machine-frame-runs',async run(){
  const hardware=referenceMachine();assert.equal(hardware.id,contract.budgets.referenceMachineId);save('hardware',hardware);
  const measurements=[];
  for(let repetition=0;repetition<3;repetition++){
   const rep=join(out,'rep-'+repetition);mkdirSync(rep);
   const f=createControllerPerformanceProjectFixture(rep),host=await NativeProjectSession.open(f.root,resolve('target/release/game-runtime.exe'),{render:true,observeTiming:true});
   const snapshots:RuntimeRenderSnapshot[]=[],timings:number[]=[];
   try{
    snapshots.push(host.renderSnapshot(1,0)!);
    for(let tick=1;tick<=720;tick++){
     const result=await host.advance([[]]);assert.equal(result.failure,null);assert.equal(result.next_tick,tick);
     assert.equal(result.timing!.records.length,1);assert.equal(result.timing!.records[0].committed,true);
     timings.push(result.timing!.records[0].elapsed_ms);snapshots.push(host.renderSnapshot(1,tick)!);
    }
   }finally{await host.close();}
   files.push(...readdirSync(f.root,{recursive:true,withFileTypes:true}).filter(e=>e.isFile()).map(e=>join(e.parentPath,e.name)));
   save('simulation-'+repetition,{records:timings,warmTicks:120,measuredTicks:600,p95:percentile(timings.slice(120),.95),p99:percentile(timings.slice(120),.99),scope:'Actual opt-in Runtime Tick wall duration. Excludes host projection/IPC CPU and is not process-CPU mean or batch4/8 qualification.'});
   const observations=[];
   for(const mode of ['cpu','gpu'] as const){
    const dir=join(rep,mode);mkdirSync(dir);
    const raw=await captureControllerViewport(dir,f.root,snapshots,files,false,false,mode),r=JSON.parse(readFileSync(raw,'utf8'));
    assert.equal(r.samples.length,721);assert.equal(r.samples.at(-1).tick,720);
    assert.equal(r.responses.length,4);assert(r.responses.every((v:any)=>v.controller==='native-controller-resource-preview/1'&&v.guards.length===9));
    assert.deepEqual(r.before,r.after);assert.equal(r.release.owned,0);
    assert.deepEqual(r.stable.before.work,r.stable.after.work);assert.equal(r.stable.before.selected.gpu.deformations,r.stable.after.selected.gpu.deformations);
    const profile=r.frameProfile;assert.equal(profile.mode,mode);assert(profile.rows.length>=720);
    assert(profile.rows.every((v:any)=>Number.isFinite(v.handlerMs)&&v.handlerMs>=0&&Number.isSafeInteger(v.tick)&&v.tick>0));
    const rows=profile.rows.slice(120,720);assert.equal(rows.length,600);
    assert(profile.callbackRows.length>=profile.rows.length);assert(rows.every((v:any)=>Number.isFinite(v.processingMs)&&v.processingMs>=v.handlerMs&&Number.isSafeInteger(v.deferredCallbacks)&&v.deferredCallbacks>=0));
    const cpu=rows.map((v:any)=>v.processingMs);let gpuP95:number|undefined;
    if(mode==='cpu'){assert.equal(profile.gpu,undefined);assert.deepEqual(profile.queryWork,{created:0,deleted:0,polled:0,results:0});}
    else{
     assert.equal(profile.gpu.pending,0);assert.equal(profile.gpu.active,false);assert.equal(profile.gpu.samples.length,profile.rows.length);
     assert.deepEqual(profile.gpu.samples.map((v:any)=>v.tick),profile.rows.map((v:any)=>v.tick));
     const samples=profile.gpu.samples.slice(120,720);assert.equal(samples.length,600);
     const values=samples.map((v:any)=>v.milliseconds);assert(values.every((v:number)=>Number.isFinite(v)&&v>=0));gpuP95=percentile(values,.95);
     assert.equal(profile.queryWork.created,profile.queryWork.deleted);
    }
    const gaps=rows.slice(1).map((v:any,i:number)=>v.at-rows[i].at);
    observations.push({mode,raw,totalActualPresentedFrames:profile.rows.length,warmFrames:120,measuredFrames:600,frameTickRange:[rows[0].tick,rows.at(-1).tick],frameHandlerP95Ms:percentile(rows.map((v:any)=>v.handlerMs),.95),frameHandlerP99Ms:percentile(rows.map((v:any)=>v.handlerMs),.99),frameProcessingP95Ms:percentile(cpu,.95),frameProcessingP99Ms:percentile(cpu,.99),actualDeferredCallbacks:rows.reduce((sum:number,v:any)=>sum+v.deferredCallbacks,0),frameObserverP95Ms:percentile(rows.map((v:any)=>v.observerMs),.95),presentationGapP95Ms:percentile(gaps,.95),
     cpuBudget:mode==='cpu'?(percentile(cpu,.95)<=contract.budgets.frameProcessingP95Ms?'PASS':'FAIL'):'NOT_QUALIFIED_TIMER_ENABLED',gpuMainP95Ms:gpuP95,gpuBudget:gpuP95===undefined?'NOT_RUN':gpuP95<=contract.budgets.gpuMainPassP95Ms?'PASS':'FAIL',
     finalWork:r.samples.at(-1).selected,queryWork:profile.queryWork,scope:profile.scope});
   }
   const row={repetition,observations,actualCommittedTicks:720,fullPhysical480Restore:'SEPARATE_LIFECYCLE_EVIDENCE',rss:'NOT_RUN',inputToPixel:'NOT_RUN',wholeParentQualification:'NOT_RUN'};
   save('measurement-'+repetition,row);measurements.push(row);
  }
  return{measurements,formalP82_02:'NOT_RUN',budgetFailuresPreserved:measurements.flatMap(m=>m.observations).filter(o=>o.cpuBudget==='FAIL'||o.gpuBudget==='FAIL').length};
 }}
],['scripts/engine/check-r15-controller-qualified-studio-frames.ts',...Object.keys(deps.metafile!.inputs),...nativeRuntimeEvidenceSources(),
 'target/release/game-runtime.exe','target/debug/kernelctl.exe','target/debug/ai-game-player.exe','docs/design/R15-RENDER-ANIMATION-CONTRACT.json','docs/design/R15-CONTROLLER-STUDIO-HOST-CONTRACT.json'],()=>files);
