import assert from'node:assert/strict';import{createHash}from'node:crypto';import{build}from'esbuild';import{mkdirSync,mkdtempSync,writeFileSync,readdirSync,readFileSync}from'node:fs';import{join,resolve}from'node:path';import{spawnSync}from'node:child_process';
import{createControllerPerformanceProjectFixture}from'./controller-performance-project-fixture.ts';import{NativeProjectSession}from'../../studio/workspace/project-session-service.ts';
import{PlayerSaveStore}from'../../studio/runtime-host/player-save-store.ts';
import{referenceMachine,processObservation}from'./reference-machine.ts';import{runEngineGate}from'./evidence.ts';import{nativeRuntimeEvidenceSources}from'../r10/native-runtime-sources.ts';
import type{RuntimeRenderSnapshot}from'../../studio/contracts/runtime-session-protocol.ts';
import contract from'../../docs/design/R15-RENDER-ANIMATION-CONTRACT.json'with{type:'json'};
mkdirSync('artifacts/engine-functional/r15-controller-runtime-process',{recursive:true});const out=mkdtempSync(resolve('artifacts/engine-functional/r15-controller-runtime-process/run-')),files:string[]=[];
const save=(name:string,value:unknown)=>{const p=join(out,name+'.json');writeFileSync(p,JSON.stringify(value,null,2));files.push(p);return p;};
const deps=await build({entryPoints:['scripts/engine/check-r15-controller-runtime-process.ts'],bundle:true,platform:'node',format:'esm',packages:'external',write:false,metafile:true,logLevel:'silent'});
const percentile=(a:number[],p:number)=>[...a].sort((x,y)=>x-y)[Math.ceil(a.length*p)-1]!;
const normalized=(payload:RuntimeRenderSnapshot['payload'])=>{const value=structuredClone(payload);if(value.controller)delete(value.controller.observation as Partial<typeof value.controller.observation>).session;return value;};
const baselineSave='artifacts/engine-functional/r15-controller-runtime-process/run-kFcQJn/saves-1-0-false/final.json';
const baselineEnvelope=JSON.parse(readFileSync(baselineSave,'utf8'));assert.equal(createHash('sha256').update(JSON.stringify([1,baselineEnvelope.gameId,baselineEnvelope.dataVersion,baselineEnvelope.payload])).digest('hex'),baselineEnvelope.sha256);
const baselineBytes=Buffer.from(JSON.parse(baselineEnvelope.payload).checkpoint.base64,'base64');assert.equal(baselineBytes.subarray(0,8).toString(),'AIGEXEC1');
assert(baselineBytes.subarray(16,48).equals(createHash('sha256').update('native-physics-execution-save/1').update(baselineBytes.subarray(8,16)).update(baselineBytes.subarray(48)).digest()));
const baselineCheckpoint=JSON.parse(baselineBytes.subarray(48,48+baselineBytes.readUInt32LE(8)).toString()).components;
const fields=(c:any)=>({version:c.version,tick:c.tick,objects:c.objects,components:c.components,state:c.state,object_metadata:c.object_metadata});
const expectedCheckpoint:unknown=fields(baselineCheckpoint);let expectedPayload:unknown;
const hardware=referenceMachine();assert.equal(hardware.id,contract.budgets.referenceMachineId);save('hardware',hardware);
await runEngineGate('R15','r15-render-animation/1','controller-runtime-process','ACTUAL_RELEASE_PROCESS_CPU_RSS_BATCH1_4_8_THREE_REPETITIONS_PARTIAL_PARENT_NOT_WINDOW_QUALIFICATION',[1,4,8].map(batch=>({id:'normal-source7-720tick-render-consumer-release-batch-'+batch+'-process-budget-and-timing-equivalence',async run(){
 const measurements=[];
 for(let repetition=0;repetition<3;repetition++)for(const observeTiming of[false,true]){
  const f=createControllerPerformanceProjectFixture(join(out,'batch-'+batch+'-rep-'+repetition+'-timing-'+observeTiming)),start=performance.now();
  const host=await NativeProjectSession.open(f.root,resolve('target/release/game-runtime.exe'),{render:true,observeTiming}),coldReadyMs=performance.now()-start;assert(host.pid);const pid=host.pid;
  const memory=[{tick:0,...processObservation(pid)}],timings:number[]=[];let warm:ReturnType<typeof processObservation>|undefined,end:ReturnType<typeof processObservation>|undefined,last:any,checkpoint:any,final:RuntimeRenderSnapshot['payload'];
  const sourceBefore=host.sourceWork;
  try{
   for(let tick=0;tick<720;tick+=batch){
    const r=await host.advance(Array.from({length:batch},()=>[]));assert.equal(r.failure,null);assert.equal(r.next_tick,tick+batch);assert.equal(r.ticks.length,batch);assert.equal(r.work.module_compilations,1);last=r;
    if(observeTiming){assert.equal(r.timing?.records.length,batch);assert(r.timing!.records.every(row=>row.committed));if(tick>=120)timings.push(...r.timing!.records.map(row=>row.elapsed_ms));}
    else assert.equal(r.timing,undefined);
    if((tick+batch)%120===0){const row=processObservation(pid);memory.push({tick:tick+batch,...row});if(tick+batch===120)warm=row;if(tick+batch===720)end=row;}
   }
   assert(warm&&end);assert.equal(host.tick,720);assert.deepEqual(host.sourceWork,sourceBefore);
   final=normalized(host.renderSnapshot(1,720)!.payload);assert.equal(final.drawables.length,672);assert.equal(final.controller?.observation.actors.length,32);
   save('raw-process-'+batch+'-'+repetition+'-'+observeTiming,{memory,timings,work:last.work});
   const store=new PlayerSaveStore(join(out,'saves-'+batch+'-'+repetition+'-'+observeTiming),'controller-runtime-process');assert.equal((await host.savePersistent(store,'final')).status,'saved');
   const saved:any=store.read('final');assert.equal(saved.status,'loaded');assert.equal(saved.dataVersion,3);const transfer=saved.data.checkpoint;assert.equal(transfer.version,'native-physics-transfer/1');
   const bytes=Buffer.from(transfer.base64,'base64');assert.equal(bytes.subarray(0,8).toString(),'AIGEXEC1');const metadata=bytes.readUInt32LE(8),solver=bytes.readUInt32LE(12);assert(solver>0);assert.equal(bytes.length,48+metadata+solver);
   assert(bytes.subarray(16,48).equals(createHash('sha256').update('native-physics-execution-save/1').update(bytes.subarray(8,16)).update(bytes.subarray(48)).digest()));
   checkpoint=JSON.parse(bytes.subarray(48,48+metadata).toString()).components;assert.equal(checkpoint.tick,720);assert(Array.isArray(checkpoint.components)&&checkpoint.components.length>0);assert(checkpoint.state.systems['render:system'].eventCount>=224);
   files.push(...readdirSync(join(out,'saves-'+batch+'-'+repetition+'-'+observeTiming),{recursive:true,withFileTypes:true}).filter(e=>e.isFile()).map(e=>join(e.parentPath,e.name)));
   assert.deepEqual(fields(checkpoint),expectedCheckpoint,'Authoritative final state differs from original pre-admission failure run');
   if(expectedPayload===undefined)expectedPayload=final;else assert.deepEqual(final,expectedPayload);
  }finally{const closing=performance.now();await host.close();const closeMs=performance.now()-closing;save('close-'+batch+'-'+repetition+'-'+observeTiming,{pid,closeMs,transport:host.transportResidency,observation:host.observationWork});}
  const closed=spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',"if(Get-Process -Id "+pid+" -ErrorAction SilentlyContinue){exit 1}else{exit 0}"],{encoding:'utf8',windowsHide:true,timeout:10000});assert.equal(closed.status,0,'Runtime process retained after close');
  const meanCpu=(end!.cpuMs-warm!.cpuMs)/600,peak=Math.max(...memory.map(m=>m.peakRssBytes))/1024/1024,growth=Math.max(...memory.filter(m=>m.tick>=120).map(m=>m.rssBytes-warm!.rssBytes))/1024/1024;
  const row={batch,repetition,observeTiming,committedTicks:720,warmTicks:120,measuredTicks:600,coldReadyMs,meanProcessCpuMsPerTick:meanCpu,processCpuBudget:meanCpu<=contract.budgets.meanProcessCpuMsPerTick?'PASS':'FAIL',peakRssMiB:peak,peakRssBudget:peak<=contract.budgets.runtimePeakRssMiB?'PASS':'FAIL',warmRssGrowthMiB:growth,warmGrowthBudget:growth<=contract.budgets.warmRssGrowthMiB?'PASS':'FAIL',memory,timings,simulationP95Ms:timings.length?percentile(timings,.95):null,simulationP99Ms:timings.length?percentile(timings,.99):null,simulationBudget:observeTiming?(percentile(timings,.95)<=contract.budgets.simulationP95Ms&&percentile(timings,.99)<=contract.budgets.simulationP99Ms?'PASS':'FAIL'):'NOT_RUN_TIMING_OFF',processAfterClose:'ABSENT',work:last.work,sourceBefore,checkpointScope:'Complete component/script checkpoint and final detached32pose672drawable values match across timing and batch modes; not solver serialization or restore evidence.',scope:'Exact Release Runtime child CPU includes normal render-consumer pose-observation requests. Timing-off CPU is ordinary; timing-on wall Tick records separate. OS process peak working set plus120Tick resident samples. Excludes TS host CPU, Studio/Player whole process, input/window/VRAM/post-cycle qualification.'};
  save('measurement-'+batch+'-'+repetition+'-'+observeTiming,row);measurements.push(row);files.push(...readdirSync(f.root,{recursive:true,withFileTypes:true}).filter(e=>e.isFile()).map(e=>join(e.parentPath,e.name)));
 }
 const failures=measurements.filter(r=>r.processCpuBudget==='FAIL'||r.peakRssBudget==='FAIL'||r.warmGrowthBudget==='FAIL'||r.simulationBudget==='FAIL').map(r=>({batch:r.batch,repetition:r.repetition,observeTiming:r.observeTiming,cpu:r.meanProcessCpuMsPerTick,rss:r.peakRssMiB,growth:r.warmRssGrowthMiB,p95:r.simulationP95Ms,p99:r.simulationP99Ms}));assert.deepEqual(failures,[],'Actual Runtime CPU/RSS/observed Tick budget failures preserved in raw measurements');
 return{measurements,actualSourceTicks:4320,batch,timingDefaultStateEquality:'EXACT',runtimeProcessesAfterClose:0,wholeParentQualification:'NOT_RUN'};
}})),['scripts/engine/check-r15-controller-runtime-process.ts',baselineSave,...Object.keys(deps.metafile!.inputs),...nativeRuntimeEvidenceSources(),'target/release/game-runtime.exe','target/debug/ai-game-player.exe','docs/design/R15-RENDER-ANIMATION-CONTRACT.json','docs/design/R15-ADMITTED-CONTROLLER-TRACK-CONTRACT.json','docs/design/R15-ADMITTED-RETARGET-CONTRACT.json','docs/design/R15-TYPED-PROCESS-REPLY-CONTRACT.json','docs/design/R15-ADMITTED-POSE-HIERARCHY-CONTRACT.json','docs/design/R15-SOURCE-SAMPLE-CACHE-CONTRACT.json','docs/design/R15-ADMITTED-OVERRIDE-LAYER-CONTRACT.json'],()=>files);
