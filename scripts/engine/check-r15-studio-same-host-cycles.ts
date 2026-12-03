import assert from 'node:assert/strict';
import {mkdirSync,mkdtempSync,readFileSync,readdirSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {build} from 'esbuild';
import {captureControllerStudioCycles} from '../fixtures/controller-studio-cycle-capture.ts';
import {createControllerPerformanceProjectFixture} from './controller-performance-project-fixture.ts';
import {referenceMachine} from './reference-machine.ts';
import {nativeRuntimeEvidenceSources} from '../r10/native-runtime-sources.ts';
import {runEngineGate,hashFile} from './evidence.ts';
import contract from '../../docs/design/R15-RENDER-ANIMATION-CONTRACT.json' with {type:'json'};
const baselinePath='artifacts/engine-functional/R15/studio-same-host-cycles-before/run-8FUYhd/result.json',baseline=JSON.parse(readFileSync(baselinePath,'utf8')),harness='scripts/fixtures/controller-live-viewport-capture.ts';assert.equal(hashFile(harness),baseline.hashes[harness]);
mkdirSync('artifacts/engine-functional/r15-studio-same-host-cycles',{recursive:true});const out=mkdtempSync(resolve('artifacts/engine-functional/r15-studio-same-host-cycles/run-')),files:string[]=[];
const deps=await build({entryPoints:['scripts/engine/check-r15-studio-same-host-cycles.ts',harness,'studio/electron/renderer/EngineViewport.tsx','studio/workspace/runtime-publication-subscription.ts','studio/workspace/studio-command-registry.ts','studio/model/model-import-preview-worker.ts','studio/workspace/runtime-session-worker.ts','studio/electron/model-import-preview-requests.ts','studio/electron/native-image-resource.ts'],bundle:true,platform:'node',format:'esm',packages:'external',write:false,outdir:'unused-cycle-deps',metafile:true,logLevel:'silent'});
await runEngineGate('R15','r15-render-animation/1','studio-same-host-cycles','ACTUAL_SAME_SURVIVING_STUDIO_HOST_THREE_FULL_REOPEN_CYCLES_THREE_RUNS_RSS_NOT_WHOLE_PARENT',[
 {id:'default512static32controller-three-surviving-host-reopen-rss-growth-gpu-release-native-exit-and-identity-runs',async run(){
  assert.equal(referenceMachine().id,contract.budgets.referenceMachineId);const measurements=[];
  for(let repetition=0;repetition<3;repetition++){
   const dir=join(out,'rep-'+repetition);mkdirSync(dir);const f=createControllerPerformanceProjectFixture(dir),raw=await captureControllerStudioCycles(join(dir,'window'),f.root,files),r=JSON.parse(readFileSync(raw,'utf8'));
   assert.equal(r.status,'PASS');assert.equal(r.cycles.length,3);assert.equal(r.release.owned,0);assert(r.sent.length<4096);assert(r.responses.length>=4);assert(r.responses.every((v:any)=>v.controller==='native-controller-resource-preview/1'&&v.guards.length===9));
   const sessions=new Set(),expected=r.survivors.map((p:any)=>({pid:p.pid,startUtcTicks:p.startUtcTicks,role:p.role}));assert(expected.some((p:any)=>p.role==='electron:tab'));assert(expected.some((p:any)=>p.role==='electron:browser'));
   const rows=[r.baseline,...r.cycles];for(const row of rows){assert(row.full.tick>=720&&row.full.localPresentations>=720);assert.equal(row.full.status,'running');assert(row.full.viewportMounted);const identity=row.full.session+'/'+row.full.generation;assert(!sessions.has(identity));sessions.add(identity);assert.equal(row.idle.gpuObjects,0);assert.equal(row.idle.viewportMounted,false);assert.equal(row.idle.status,'stopped');assert.equal(row.summary.processStatus,'MEASURED');assert.deepEqual(row.os.processes.map((p:any)=>({pid:p.pid,startUtcTicks:p.startUtcTicks,role:p.role})),expected);assert.equal(row.afterRuntimeExit.processes[0].status,'NOT_RUN');assert.equal(row.afterRuntimeExit.processes[0].rssBytes,undefined);}
   const baselineRssMiB=r.baseline.summary.rssBytes/1048576,cycles=r.cycles.map((c:any)=>({index:c.index,sourceTicks:c.full.tick,actualPresentations:c.full.localPresentations,session:c.full.session,postRssMiB:c.summary.rssBytes/1048576,growthMiB:(c.summary.rssBytes-r.baseline.summary.rssBytes)/1048576,growthBudget:(c.summary.rssBytes-r.baseline.summary.rssBytes)/1048576<=contract.budgets.postCycleRssGrowthMiB?'PASS':'FAIL',stopCommandMs:c.stopCommandMs,releasedMs:c.releasedMs,gpuAfterStop:0,nativeAfterStop:'CONFIRMED_ABSENT',survivingPidBirthsUnchanged:true}));
   measurements.push({repetition,raw,baselineRssMiB,cycles,scope:r.scope});files.push(...readdirSync(f.root,{recursive:true,withFileTypes:true}).filter(e=>e.isFile()).map(e=>join(e.parentPath,e.name)));const progress=join(dir,'window','cycle-progress.json');files.push(progress);
  }
  return{measurements,budgetFailuresPreserved:measurements.flatMap(m=>m.cycles).filter(c=>c.growthBudget==='FAIL').length,playerSameHost:'NOT_RUN',wholeParent:'NOT_RUN'};
 }}
],['scripts/engine/check-r15-studio-same-host-cycles.ts','scripts/fixtures/controller-studio-cycle-capture.ts',...Object.keys(deps.metafile!.inputs),...nativeRuntimeEvidenceSources(),'target/release/game-runtime.exe','target/release/ai-game-player.exe','target/debug/kernelctl.exe','docs/design/R15-STUDIO-SAME-HOST-CYCLE-MEASUREMENT-CONTRACT.json','docs/design/R15-RENDER-ANIMATION-CONTRACT.json',baselinePath],()=>files);
