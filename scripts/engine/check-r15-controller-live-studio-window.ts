import assert from 'node:assert/strict';
import {mkdirSync,mkdtempSync,readFileSync,readdirSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {build} from 'esbuild';
import {createControllerPerformanceProjectFixture} from './controller-performance-project-fixture.ts';
import {captureLiveControllerViewport} from '../fixtures/controller-live-viewport-capture.ts';
import {nativeRuntimeEvidenceSources} from '../r10/native-runtime-sources.ts';
import {referenceMachine} from './reference-machine.ts';
import {runEngineGate} from './evidence.ts';
import contract from '../../docs/design/R15-RENDER-ANIMATION-CONTRACT.json' with {type:'json'};
mkdirSync('artifacts/engine-functional/r15-controller-live-studio-window',{recursive:true});
const out=mkdtempSync(resolve('artifacts/engine-functional/r15-controller-live-studio-window/run-')),files:string[]=[];
const deps=await build({entryPoints:['scripts/engine/check-r15-controller-live-studio-window.ts','studio/electron/renderer/EngineViewport.tsx','studio/workspace/runtime-publication-subscription.ts','studio/workspace/studio-command-registry.ts','studio/electron/model-import-preview-requests.ts','studio/electron/native-image-resource.ts','studio/model/model-import-preview-worker.ts','studio/workspace/runtime-session-worker.ts','scripts/engine/window-process-observation.ts'],bundle:true,platform:'node',format:'esm',packages:'external',write:false,outdir:'unused-live-studio-deps',metafile:true,logLevel:'silent'});
const percentile=(v:number[],p:number)=>[...v].sort((a,b)=>a-b)[Math.ceil(v.length*p)-1]!;
await runEngineGate('R15','r15-render-animation/1','controller-live-studio-window','ACTUAL_LIVE_NORMAL_RUNTIME_PUBLICATION_VIEWPORT_WHOLE_GROUP_DIAGNOSTIC_PARENT_PENDING',[
 {id:'normal-source7-sdk2-continuous-runtime-normal-publication-production-viewport-three-live-owned-process-groups',async run(){
 const hardware=referenceMachine();assert.equal(hardware.id,contract.budgets.referenceMachineId);assert.equal(contract.budgets.studioViewportPeakRssMiB,1536);const hp=join(out,'hardware.json');writeFileSync(hp,JSON.stringify(hardware));files.push(hp);const measurements=[];
 for(let repetition=0;repetition<3;repetition++){
  const rep=join(out,'rep-'+repetition);mkdirSync(rep);const f=createControllerPerformanceProjectFixture(rep);assert.equal(f.document.runtimeSource.roots.definition.socket.boneId,'bone:joint15');assert.equal(f.document.attachments.bindings.length,32);
  const dir=join(rep,'live');mkdirSync(dir);const raw=await captureLiveControllerViewport(dir,f.root,files),r=JSON.parse(readFileSync(raw,'utf8')),p=r.profile;
  assert.equal(r.status,'PASS');assert.equal(p.progress.truncated,false);assert(p.progress.tick>=720);assert(p.rows.length>=1320);assert.equal(p.rows.length,p.progress.frames);assert.equal(p.work.queries,0);
  assert(p.rows.every((v:any,i:number)=>v.frame===i+1&&Number.isSafeInteger(v.tick)&&v.tick>=0&&Number.isFinite(v.processingMs)&&v.processingMs>=v.handlerMs));
  assert.equal(p.observedCallbacks,p.rows.reduce((s:number,v:any)=>s+1+v.deferredCallbacks,0)+p.interrupted.reduce((s:number,v:any)=>s+v.callbacks,0));
  assert(Math.abs(p.observedCpuMs-p.rows.reduce((s:number,v:any)=>s+v.processingMs,0)-p.interrupted.reduce((s:number,v:any)=>s+v.cpuMs,0))<1e-6);
  assert(p.publications.some((v:any)=>v.tick===120));assert(p.publications.some((v:any)=>v.tick===480));assert(p.publications.some((v:any)=>v.tick>=720));
  const running=p.publications.filter((v:any)=>v.snapshotTick>0);assert(running.every((v:any,i:number)=>i===0||v.tick>=running[i-1].tick));
  assert.equal(r.responses.length,4);assert(r.responses.every((v:any)=>v.controller==='native-controller-resource-preview/1'&&v.guards.length===9));assert.equal(r.release.owned,0);assert.equal(r.afterRuntimeExit.processes[0].status,'NOT_RUN');assert.equal(r.afterRuntimeExit.processes[0].rssBytes,undefined);
  const rows=p.rows.slice(120,720);assert.equal(rows.length,600);const cpuP95=percentile(rows.map((v:any)=>v.processingMs),.95);
  const obs=r.observations;assert.equal(obs.length,5);assert(obs.every((o:any)=>o.summary.processStatus==='MEASURED'));const warm=obs[0],last=obs.at(-1);
  const minTicks=last.requested.tick-warm.completed.tick,maxTicks=last.completed.tick-warm.requested.tick,minFrames=last.requested.frames-warm.completed.frames,maxFrames=last.completed.frames-warm.requested.frames;
  assert(minTicks>=600&&maxTicks>=minTicks);assert(minFrames>=600&&maxFrames>=minFrames);
  const runtimeCpu=(o:any)=>o.os.processes.find((p:any)=>p.role==='release:runtime').cpuMs,delta=runtimeCpu(last)-runtimeCpu(warm),wholeDelta=last.summary.cpuMs-warm.summary.cpuMs;
  assert(delta>=0&&wholeDelta>=delta);const runtimeCpuInterval=[delta/maxTicks,delta/minTicks],wholeCpuInterval=[wholeDelta/maxTicks,wholeDelta/minTicks];
  const peakRssMiB=Math.max(...obs.map((o:any)=>o.summary.peakRssUpperBoundBytes))/1048576,warmGrowthMiB=(last.summary.rssBytes-warm.summary.rssBytes)/1048576;
  const row={repetition,raw,actualSourceTicks:p.progress.tick,actualPresentations:p.rows.length,frameTickRange:[rows[0].tick,rows.at(-1).tick],completeCpuP95:cpuP95,completeFrameBudget:cpuP95<=contract.budgets.frameProcessingP95Ms?'PASS':'FAIL',runtimeCpuInterval,runtimeCpuBudget:runtimeCpuInterval[1]<=contract.budgets.meanProcessCpuMsPerTick?'PASS':runtimeCpuInterval[0]>contract.budgets.meanProcessCpuMsPerTick?'FAIL':'NOT_RUN_OBSERVATION_BRACKET',wholeCpuInterval,peakRssMiB,warmGrowthMiB,rssBudget:peakRssMiB<=contract.budgets.studioViewportPeakRssMiB?'PASS':'FAIL',warmGrowthBudget:warmGrowthMiB<=contract.budgets.warmRssGrowthMiB?'PASS':'FAIL',stopMs:r.stopMs,closeBudget:r.stopMs<=contract.budgets.closeMaxMs?'PASS':'FAIL',ownedProcessRoles:r.identities.map((p:any)=>p.role),gpu:'NOT_RUN',inputToPixel:'NOT_RUN',coldComposedReady:r.coldComposedReady,postCycleRssGrowth:'NOT_RUN',wholeParentQualification:'NOT_RUN'};
  const mp=join(out,'measurement-'+repetition+'.json');writeFileSync(mp,JSON.stringify(row,null,2));files.push(mp);measurements.push(row);
  files.push(...readdirSync(f.root,{recursive:true,withFileTypes:true}).filter(e=>e.isFile()).map(e=>join(e.parentPath,e.name)));
 }
 return {measurements,budgetFailuresPreserved:measurements.reduce((s,m)=>s+[m.completeFrameBudget,m.runtimeCpuBudget,m.rssBudget,m.warmGrowthBudget,m.closeBudget].filter(v=>v==='FAIL').length,0),formalP83_02:'NOT_RUN'};
 }}
],['scripts/engine/check-r15-controller-live-studio-window.ts',...Object.keys(deps.metafile!.inputs),...nativeRuntimeEvidenceSources(),'target/release/game-runtime.exe','target/release/ai-game-player.exe','target/debug/kernelctl.exe','docs/design/R15-STUDIO-LIVE-WINDOW-MEASUREMENT-CONTRACT.json','docs/design/R15-STUDIO-LIVE-WINDOW-ENTRY-ADDENDUM.json','docs/design/R15-RENDER-ANIMATION-CONTRACT.json'],()=>files);
