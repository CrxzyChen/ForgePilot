import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdirSync,mkdtempSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {createControllerPerformanceProjectFixture} from './controller-performance-project-fixture.ts';
import {prepareNativePlayerPackage} from '../../studio/workspace/player-build-service.ts';
import {ownedProcessIdentity,type OwnedProcess} from './window-process-observation.ts';
import {observeOwnedThreads,threadCpuDeltas,validateThreadObservation,type ThreadObservation} from './window-thread-observation.ts';
import {runEngineGate} from './evidence.ts';
import {nativeRuntimeEvidenceSources} from '../r10/native-runtime-sources.ts';

mkdirSync('artifacts/engine-functional/r15-player-thread-attribution',{recursive:true});
const out=mkdtempSync(resolve('artifacts/engine-functional/r15-player-thread-attribution/run-')),files:string[]=[];
const save=(name:string,value:unknown)=>{const p=join(out,name+'.json');writeFileSync(p,JSON.stringify(value,null,2));files.push(p);};
await runEngineGate('R15','r15-render-animation/1','player-thread-attribution','READ_ONLY_OWNED_RELEASE_PLAYER_THREAD_CPU_ATTRIBUTION_NOT_BUDGET_ACCEPTANCE',[
 {id:'thread-identities-counter-errors-and-unknown-values-never-become-zero',run(){
  const identity={pid:10,startUtcTicks:'639266000000000001',role:'unit:thread'},first:ThreadObservation={version:'owned-window-threads/1',identity,status:'MEASURED',beforeUtc:'639266000000000002',afterUtc:'639266000000000003',cpuMs:10,threads:[{tid:11,status:'MEASURED',startFileTime:'134354000000000001',cpuMs:3,name:'native-simulation'}]};
  const last=structuredClone(first);last.cpuMs=16;last.threads[0].cpuMs=8;
  assert.equal(threadCpuDeltas(first,last).rows[0].cpuMs,5);
  for(const mutate of[(r:ThreadObservation)=>{r.identity.pid=12;},(r:ThreadObservation)=>{r.threads[0].cpuMs=-1;},(r:ThreadObservation)=>{r.threads.push(r.threads[0]);},(r:ThreadObservation)=>{r.threads[0].status='NOT_RUN';r.threads[0].error='exit';},(r:ThreadObservation)=>{r.afterUtc='639266000000000000';}]){const bad=structuredClone(first);mutate(bad);assert.throws(()=>validateThreadObservation(bad,identity),/OWNED_THREAD/);}
  const reused=structuredClone(last);reused.threads[0].startFileTime='134354000000000007';assert.equal(threadCpuDeltas(first,reused).rows[0].status,'NOT_RUN');assert.equal(threadCpuDeltas(first,reused).rows[0].cpuMs,undefined);
  return{negativeCases:6,scope:'Detached identity/counter validation only'};
 }},
 {id:'actual-default-release-player-parent-workload-owned-threads-cpu-attribution',async run(){
  const f=createControllerPerformanceProjectFixture(out),compiled=prepareNativePlayerPackage(f.root,{id:'fixture:r15-thread-attribution',name:'Thread attribution',version:'1'},f.manifest.scene,'functional-r15');const path=join(f.root,'thread-window.json');writeFileSync(path,JSON.stringify(compiled.payload));files.push(path);
  const started=performance.now(),child=spawn(resolve('target/release/ai-game-player.exe'),['--package',path,'--native-window-input-trace','--profile-frames','1600'],{windowsHide:true,stdio:['ignore','pipe','pipe']});assert(child.pid);
  let identity:OwnedProcess|undefined,stdout='',stderr='',buffer='',frame=0,tick=0;const reads:any[]=[],pending:Promise<void>[]=[];
  const clock=()=>({frame,tick,atMs:performance.now()-started});child.stdout.setEncoding('utf8');child.stderr.setEncoding('utf8');child.stdout.on('data',s=>{stdout+=s;});
  child.stderr.on('data',(s:string)=>{stderr+=s;buffer+=s;for(;;){const i=buffer.indexOf('\n');if(i<0)break;const line=buffer.slice(0,i);buffer=buffer.slice(i+1);let e:any;try{e=JSON.parse(line);}catch{continue;}if(e.stage!=='present-submitted')continue;frame++;tick=e.tick;if(frame===160||frame===1000){const requested=clock();pending.push((async()=>{assert(identity);const observation=await observeOwnedThreads(identity);reads.push({requested,completed:clock(),observation});})().catch(error=>{reads.push({requested,error:String(error)});}));}}});
  const ended=new Promise<number|null>((resolveEnd,reject)=>{child.once('error',reject);child.once('close',resolveEnd);});const timeout=setTimeout(()=>{if(child.exitCode===null&&child.signalCode===null)child.kill();},180000);
  try{identity=await ownedProcessIdentity(child.pid,'release:thread-player');const code=await ended;await Promise.all(pending);save('raw',{identity,code,stdout,stderr,reads});assert.equal(code,0);assert.equal(reads.length,2);reads.sort((a,b)=>a.requested.frame-b.requested.frame);assert(reads.every(r=>r.observation?.status==='MEASURED'),JSON.stringify(reads));
   const r=JSON.parse(stdout);assert.equal(r.framesPresented,1600);assert(r.ticksExecuted>=720);assert.equal(r.drawableCount,672);assert.equal(r.completeFrameTimings.status,'MEASURED');
   const delta=threadCpuDeltas(reads[0].observation,reads[1].observation);assert.equal(delta.status,'MEASURED');assert(delta.rows.some(t=>t.name==='native-simulation'&&t.status==='MEASURED'&&t.cpuMs!>0));
   const afterExit=await observeOwnedThreads(identity);assert.equal(afterExit.status,'NOT_RUN');assert.equal(afterExit.cpuMs,undefined);save('attribution',{reads,delta,afterExit,actualFrames:r.framesPresented,sourceTicks:r.ticksExecuted,frameCpuLedger:r.completeFrameTimings.totalObservedCpuMs});
   return{reads,delta,afterExit,actualFrames:r.framesPresented,sourceTicks:r.ticksExecuted,qualification:'NOT_RUN',scope:'Actual own Release window and frozen parent workload. Read-only OS CPU attribution identifies native-simulation by its actual description, with PID/thread-birth identities. This is diagnosis, not fixed-interval budget acceptance.'};
  }finally{clearTimeout(timeout);if(child.exitCode===null&&child.signalCode===null){child.kill();await ended;}}
 }}
],['scripts/engine/check-r15-player-thread-attribution.ts','scripts/engine/window-thread-observation.ts','scripts/engine/window-process-observation.ts','scripts/engine/controller-performance-project-fixture.ts',...nativeRuntimeEvidenceSources(),'target/release/ai-game-player.exe','docs/design/R15-RENDER-ANIMATION-CONTRACT.json'],()=>files);
