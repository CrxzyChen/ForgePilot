import assert from 'node:assert/strict';
import {existsSync,mkdirSync,mkdtempSync,readFileSync,readdirSync,statSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import map from '../../docs/design/R15-CLOSING-ACCEPTANCE-MAP.json' with {type:'json'};
import contract from '../../docs/design/R15-RENDER-ANIMATION-CONTRACT.json' with {type:'json'};
import plan from '../../docs/design/ENGINE-FUNCTIONAL-PLAN.json' with {type:'json'};
import timingExclusions from '../../docs/testing/ENGINE-TIMING-EXCLUSIONS.json' with {type:'json'};
import {hashFile,runEngineGate} from './evidence.ts';
import {verifyEngineReceipt,type EngineReceipt} from './engine-receipt.ts';
import {verifiedRustRegression,rustInputs} from '../r10/architecture-rust-regression.ts';
import {retainedRustAssertions} from './rust-preservation.ts';
import {validateFrameworkSources} from '../r10/architecture-guard.ts';
import {referenceMachine} from './reference-machine.ts';

const out=mkdtempSync((mkdirSync('artifacts/engine-functional/r15-closing',{recursive:true}),resolve('artifacts/engine-functional/r15-closing/run-')));
const files:string[]=[],loaded=new Map<string,EngineReceipt>(),hashes=new Map<string,string>();
function raw(name:string,data:unknown){const p=join(out,name+'.json');writeFileSync(p,JSON.stringify(data,null,2)+'\n');files.push(p);return p;}
function latest(task:string){const root=join('artifacts/engine-functional/R15',task);assert(existsSync(root),'Missing '+task);const paths=readdirSync(root).map(n=>join(root,n,'result.json')).filter(existsSync).sort((a,b)=>statSync(b).mtimeMs-statSync(a).mtimeMs);assert(paths.length,'Missing report '+task);return paths[0]!;}
const tasks=[...map.prerequisites,...map.originalProofs.map(p=>p.task),...Object.keys(map.performanceProofs)];
const paths=Object.fromEntries(tasks.map(t=>[t,latest(t)]));
const digest=(p:string)=>{if(!hashes.has(p))hashes.set(p,hashFile(p));return hashes.get(p)!;};
const inputs=new Set(['scripts/engine/check-p83-acceptance.ts','docs/design/R15-CLOSING-ACCEPTANCE-MAP.json','docs/design/R15-RENDER-ANIMATION-CONTRACT.json','docs/testing/ENGINE-TIMING-EXCLUSIONS.json',...rustInputs()]);
for(const p of Object.values(paths)){inputs.add(p);const r=JSON.parse(readFileSync(p,'utf8')) as EngineReceipt;if(r.scope!=='BASELINE')for(const f of Object.keys(r.hashes))inputs.add(f);}
function current(task:string,expected?:string[]){
 assert(!timingExclusions.excluded.some(e=>resolve(e.receipt)===resolve(paths[task]!)),'Timing isolation exclusion: '+paths[task]);
 if(!loaded.has(task)){
  const r=JSON.parse(readFileSync(paths[task]!,'utf8')) as EngineReceipt;
  assert.equal(r.task,task);assert.equal(r.identity,contract.identity);assert.equal(r.status,'PASS',task);
  assert.deepEqual(r.failures,[]);assert.deepEqual(r.skips,[]);assert.deepEqual(r.changedInputs,[]);assert(r.cases.every(c=>c.status==='PASS'));
  assert.equal(new Set(r.cases.map(c=>c.id)).size,r.cases.length);assert(Object.keys(r.hashes).length>0);
  if(r.scope==='BASELINE')verifyEngineReceipt(paths[task]!,contract.identity);
  else for(const[p,h]of Object.entries(r.hashes))assert.equal(digest(p),h,'Stale '+task+': '+p);
  for(const[p,h]of Object.entries(r.artifactHashes))assert.equal(digest(p),h,'Changed artifact '+task+': '+p);
  files.push(paths[task]!,...Object.keys(r.artifactHashes));loaded.set(task,r);
 }
 const r=loaded.get(task)!;if(expected)assert.deepEqual(r.cases.map(c=>c.id),expected,task+' original identities');return r;
}
function proof(task:string){const r=current(task,(map.performanceCases as Record<string,string[]>)[task]);assert.equal(r.cases.length,(map.performanceProofs as Record<string,number>)[task],task);return r;}
function detail(task:string,index=0):any{return proof(task).cases[index]!.details;}
function rows(task:string):any[]{const result=detail(task).measurements;assert.equal(result.length,3,task);return result;}
const numericFailures:Array<{label:string;value:number;budget:number}>=[];
function upper(value:number,budget:number,label:string){if(!(Number.isFinite(value)&&value>=0&&value<=budget))numericFailures.push({label,value,budget});}
function growth(value:number,budget:number,label:string){if(!(Number.isFinite(value)&&value<=budget))numericFailures.push({label,value,budget});}
const b=contract.budgets;
await runEngineGate('R15',contract.identity,'P83-02','ACCEPTANCE',[
 {id:'P83-02-C1',run(){
  const prerequisite=map.prerequisites.map(t=>{const r=current(t,[1,2,3,4].map(n=>t+'-C'+n));return{task:t,path:paths[t],cases:r.cases.map(c=>c.id),scope:r.scope};});
  const original=map.originalProofs.map(p=>{const r=current(p.task,p.cases);assert.equal(r.scope==='BASELINE',false);return{task:p.task,path:paths[p.task],original:p.originalReceipt,cases:r.cases.map(c=>c.id)};});
  assert.equal(prerequisite.length,5);assert.equal(original.length,31);
  return{report:raw('functional-coverage',{prerequisite,original}),requiredPrerequisiteCases:20,originalCommands:31,originalCases:original.reduce((n,r)=>n+r.cases.length,0),failures:0,requiredSkips:0,baseline:'Provenance only; not functionality or performance'};
 }},
 {id:'P83-02-C2',run(){
  numericFailures.length=0;
  assert.equal(referenceMachine().id,b.referenceMachineId);
  const runtime=proof('controller-runtime-process');assert.deepEqual(runtime.cases.map(c=>(c.details as any).batch),[1,4,8]);
  for(const c of runtime.cases){const m=(c.details as any).measurements;assert.equal(m.length,6);for(const r of m){assert.equal(r.committedTicks,720);assert.equal(r.warmTicks,120);assert.equal(r.measuredTicks,600);upper(r.meanProcessCpuMsPerTick,b.meanProcessCpuMsPerTick,'RuntimeCPU');upper(r.peakRssMiB,b.runtimePeakRssMiB,'RuntimeRSS');growth(r.warmRssGrowthMiB,b.warmRssGrowthMiB,'Runtime warm');if(r.observeTiming){upper(r.simulationP95Ms,b.simulationP95Ms,'simulationP95');upper(r.simulationP99Ms,b.simulationP99Ms,'simulationP99');}assert.equal(r.work.module_compilations,1);assert.equal(r.processAfterClose,'ABSENT');}}
  const studio=rows('controller-qualified-studio-frames');for(const r of studio){assert.equal(r.actualCommittedTicks,720);assert.deepEqual(r.observations.map((o:any)=>o.mode),['cpu','gpu']);for(const o of r.observations){assert.equal(o.warmFrames,120);assert.equal(o.measuredFrames,600);assert(o.totalActualPresentedFrames>=720);assert.equal(o.finalWork.cadence.residentActors,32);assert.equal(o.finalWork.gpu.residentDrawables,128);upper(o.finalWork.gpu.residentGpuPayloadBytes,b.gpuPayloadMiB*1048576,'Studio ownedGPU');upper(o.finalWork.gpu.residentStagingGpuBytes,16*1048576,'Studio staging');if(o.mode==='cpu')upper(o.frameProcessingP95Ms,b.frameProcessingP95Ms,'Studio completeCPU');else upper(o.gpuMainP95Ms,b.gpuMainPassP95Ms,'Studio mainGPU');}}
  const player=rows('controller-qualified-player-frames');for(const r of player){assert.equal(r.warmFrames,120);assert.equal(r.measuredFrames,600);upper(r.completeFrameCpuP95Ms,b.frameProcessingP95Ms,'Player completeCPU');upper(r.gpuMainPassP95Ms,b.gpuMainPassP95Ms,'Player mainGPU');upper(r.controller.presentation.work.gpuPayloadBytes,b.gpuPayloadMiB*1048576,'Player ownedGPU');assert.equal(r.controller.presentation.work.hotVertexUploads,0);assert.equal(r.controller.runtimeWork.moduleCompilations,1);assert.equal(r.controller.residentOutputsAfterClose,0);}
  const live=rows('studio-process-counter-window');for(const r of live){assert(r.actualSourceTicks>=720&&r.actualPresentations>=720);upper(r.completeCpuP95,b.frameProcessingP95Ms,'liveStudio CPU');upper(r.runtimeCpuInterval[1],b.meanProcessCpuMsPerTick,'liveRuntime CPU upper');upper(r.peakRssMiB,b.studioViewportPeakRssMiB,'Studio groupRSS');growth(r.warmGrowthMiB,b.warmRssGrowthMiB,'Studio warm');upper(r.stopMs,b.closeMaxMs,'Studio stop');}
  const window=rows('controller-player-window-process');for(const r of window){assert(r.actualSourceTicks>=720);assert.equal(r.totalActualPresentedFrames,1320);upper(r.completeCpuP95,b.frameProcessingP95Ms,'full720source Player CPU');upper(r.peakRssMiB,b.playerPeakRssMiB,'Player RSS');growth(r.warmGrowthMiB,b.warmRssGrowthMiB,'Player warm');upper(r.lastPresentToActualExitedUpperMs,b.closeMaxMs,'Player exit');}
  const input:Record<string,unknown>={};for(const t of ['controller-studio-input-pixel','controller-player-input-pixel']){const m=rows(t);for(const r of m){assert(r.actualSourceTicks>=720);upper(r.inputP95Ms,b.inputToComposedPixelP95Ms,t+' input');upper(r.coldComposedReadyMs,b.coldReadyMaxMs,t+' cold');upper(r.stopMs??r.closeMs,b.closeMaxMs,t+' close');}input[t]=m;}
  const studioCycles=rows('studio-same-host-cycles');for(const r of studioCycles){assert.equal(r.cycles.length,3);for(const c of r.cycles){assert(c.sourceTicks>=720&&c.actualPresentations>=720);assert.equal(c.gpuAfterStop,0);assert.equal(c.survivingPidBirthsUnchanged,true);growth(c.growthMiB,b.postCycleRssGrowthMiB,'Studio sameprocess growth');}}
  const playerCycles=proof('player-same-process-cycles').cases.slice(1).map(c=>c.details as any);assert.equal(playerCycles.length,3);for(const r of playerCycles){assert.equal(r.cycles.length,3);for(const c of r.cycles){assert(c.sourceTicks>=720);assert.equal(c.actualPresentations,1320);assert.equal(c.pidBirthUnchanged,true);assert.equal(c.residentControllerOutputsAfterClose,0);growth(c.growthMiB,b.postCycleRssGrowthMiB,'Player sameprocess growth');}}
  const color=proof('software-backend-images'),shadow=proof('software-shadow-masks');let comparisons=0,masks=0;
  for(const c of color.cases){const d=c.details as any;assert.equal(d.results.length,2);for(const r of d.results){upper(r.channelRmse,b.pixelComparison.channelRmseMax,'independent color');upper(r.largeErrorFraction,b.pixelComparison.largeErrorFractionMax,'large error');assert(r.silhouetteIou>=b.pixelComparison.silhouetteIouMin);comparisons++;}}
  for(const c of shadow.cases.slice(1)){const d=c.details as any;assert.equal(d.results.length,2);for(const r of d.results){assert.equal(r.thresholdLinear,.5);assert(r.shadowIou>=b.pixelComparison.shadowIouMin);masks++;}}assert.equal(comparisons,20);assert.equal(masks,20);
  const report=raw('numeric-budgets',{runtime:runtime.cases.map(c=>c.details),studio,player,live,window,input,studioCycles,playerCycles,comparisons,masks,numericFailures});
  assert.deepEqual(numericFailures,[],'All frozen numeric failures preserved in '+report);
  return{report,budgetScope:map.budgets,diagnosticFailures:window.map(r=>({repetition:r.repetition,wholeProcessCpu:r.wholeProcessCpuPerTickVsParentBound,driverAllocation:r.driverAllocationVsPayloadBound})),laterRound:map.excluded};
 }},
 {id:'P83-02-C3',run(){
  for(const p of map.originalProofs)current(p.task,p.cases);for(const t of Object.keys(map.performanceProofs))proof(t);
  const rust=verifiedRustRegression();assert.equal(rust.ignored.length,112);assert.equal(rust.baselineCoverage.length,261);assert(rust.runs.some((r:any)=>r.cases.some((c:any)=>c.name.endsWith('::animation_pose_port_cancelled_nonfailed_execution_is_cancelled_and_failed_session_stays_failed')&&c.status==='ok')));
  const preservation=retainedRustAssertions();assert.equal(preservation.originalTests,677);
  const retained=['artifacts/engine-functional/R15/controller-player-input-pixel/run-h9MRMg/result.json','artifacts/engine-functional/R15/cancelled-pose-before/run-Mqm4PH/result.json'];for(const p of retained){assert(existsSync(p));files.push(p);}assert.equal(JSON.parse(readFileSync(retained[0]!,'utf8')).status,'FAIL');
  return{report:raw('provenance',{selection:paths,rust:rust.report,ignored:rust.ignored,retained,originalSourceAssertions:preservation}),currentRust:rust.report,originalIgnored:'112 UNACCEPTED',staticPreservation:'Not a device execution PASS',noSourceOrBinaryRelabeling:true};
 }},
 {id:'P83-02-C4',run(){
  const framework=validateFrameworkSources();const round=plan.rounds.find(r=>r.code==='R15')!;assert.equal(round.identity,contract.identity);assert(round.documents.every(d=>existsSync(d.path)));assert.equal(round.fixedTaskCount,6);assert.equal(round.fixedCaseCount,24);
  const integration=current('P83-01',[1,2,3,4].map(n=>'P83-01-C'+n));const matrix={selection:{sdk:'game-sdk/2',project:'game-project/9',source:'native-animation-source/7',render:'native-render/1',controller:'native-animation-controller/2',compiledPlayer:'native-player/13;14 explicit scene catalog'},engine:{proof:paths['P82-02'],scope:'Frozen native render/controller/constraint/attachment subsets'},compiler:{proof:paths['controller-project-admission'],scope:'Strict selected source/pins/fields and negative admission'},guest:{proof:paths['P83-01'],scope:'Existing permissioned SDK field and animation operations'},studio:{proof:paths['studio-process-counter-window'],scope:'Actual ordinary Worker/publication/resource/EngineViewport path'},player:{proof:paths['controller-player-window-process'],scope:'Independent actual compiled default Release surface'},authoring:{proof:paths['P83-01'],cases:integration.cases.map(c=>c.id),scope:'Human/MCP approved semantic writes and installed template knowledge; R17 full AI workflow separate'},excluded:map.excluded,ownerAccepted:false};
  return{report:raw('delivery-matrix',{matrix,framework,documents:round.documents}),ownerConfirmation:'SEPARATE_NOT_INFERRED',publication:'NOT_REQUESTED',statusUpdate:'Only after this receipt passes; runner does not mutate roadmap or claim owner acceptance'};
 }}
],[...inputs],()=>[...new Set(files)]);
