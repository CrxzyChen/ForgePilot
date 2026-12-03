import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {ownedProcessIdentity,observeWindowProcesses,validateWindowObservation,summarizeWindowObservation,type OwnedProcess,type WindowObservation} from './window-process-observation.ts';
import {runEngineGate} from './evidence.ts';

await runEngineGate('R15','r15-render-animation/1','window-process-observation','ACTUAL_OWNED_NODE_COUNTER_IDENTITY_AND_DETACHED_NEGATIVE_VALIDATION_NOT_GAME_WINDOW_QUALIFICATION',[
 {id:'addressed-counter-groups-preserve-unknown-error-reused-pid-and-clock-invalidity-without-fabricated-zero',run(){
  const owned:OwnedProcess[]=[{pid:123,startUtcTicks:'639266000000000001',role:'unit:player'},{pid:124,startUtcTicks:'639266000000000002',role:'unit:gpu'}];
  const r:WindowObservation={version:'owned-window-os-observation/1',observerWallMs:5,processes:owned.map(p=>({...p,status:'MEASURED',observedUtcBefore:'639266000000000003',observedUtcAfter:'639266000000000004',cpuMs:2,rssBytes:1024,peakRssBytes:2048,privateBytes:4096})),driver:{status:'MEASURED',rows:owned.flatMap(p=>['dedicated usage','shared usage','local usage','non local usage','total committed'].map((name,i)=>{const instance=`pid_${p.pid}_luid_0x00000000_0x00012345_phys_0`;return{path:['reference','gpu process memory('+instance+')',name].join(String.fromCharCode(92)),instance,pid:p.pid,status:0,bytes:i+1,timestampUtc:'639266000000000005',startUtcTicks:p.startUtcTicks,identityValidated:true};}))}};
  validateWindowObservation(r,owned);const sum=summarizeWindowObservation(r);assert.equal(sum.cpuMs,4);assert.equal(sum.rssBytes,2048);assert.equal(sum.peakRssUpperBoundBytes,4096);assert(sum.driverByProcess.every(p=>p.driverStatus==='MEASURED'));assert.equal(sum.physicalGpuResidency,'NOT_RUN');
  let rejected=0;for(const change of[(v:WindowObservation)=>{v.processes[1].pid=123;},(v:WindowObservation)=>{v.processes[0].startUtcTicks='639266000000000007';},(v:WindowObservation)=>{v.processes[0].rssBytes=-1;},(v:WindowObservation)=>{v.processes[0].cpuMs=NaN;},(v:WindowObservation)=>{v.processes[0].observedUtcAfter='639266000000000001';},(v:WindowObservation)=>{v.driver.rows[0].pid=999;},(v:WindowObservation)=>{v.driver.rows[0].bytes=-1;},(v:WindowObservation)=>{v.driver.rows.push(v.driver.rows[0]);},(v:WindowObservation)=>{v.driver.rows[0].startUtcTicks='639266000000000007';},(v:WindowObservation)=>{v.processes[0].status='NOT_RUN';v.processes[0].error='missing';},(v:WindowObservation)=>{v.driver.status='NOT_RUN';}]){
   const bad=structuredClone(r);change(bad);assert.throws(()=>validateWindowObservation(bad,owned),/OWNED_WINDOW/);rejected++;
  }
  for(const change of[(v:WindowObservation)=>{v.driver.rows.pop();},(v:WindowObservation)=>{v.driver.rows[5].status=1;},(v:WindowObservation)=>{v.driver.rows[5].identityValidated=false;}]){const missing=structuredClone(r);change(missing);validateWindowObservation(missing,owned);const s=summarizeWindowObservation(missing);assert.equal(s.driverByProcess[1].driverStatus,'NOT_RUN');assert.equal(s.driverByProcess[1].driverBytes,undefined);}
  const missing=structuredClone(r);missing.processes[0]={...owned[0],status:'NOT_RUN',error:'process exited',observedUtcBefore:'639266000000000003',observedUtcAfter:'639266000000000004'};validateWindowObservation(missing,owned);assert.equal(summarizeWindowObservation(missing).rssBytes,undefined);assert.equal(summarizeWindowObservation(missing).driverByProcess[0].driverStatus,'NOT_RUN');
  return{rejected,unknownCases:4,scope:'Detached unit data verifies addresses, validation and missing-value policy only. These values are not actual GPU/RSS or budget evidence.'};
 }},
 {id:'actual-test-owned-process-start-cpu-rss-and-after-exit-read-preserve-not-run',async run(){
  const child=spawn(process.execPath,['-e',"const bytes=Buffer.alloc(8*1024*1024,17);console.log('READY');setInterval(()=>{if(bytes[0]!==17)throw Error('fixture memory changed')},1000)"],{windowsHide:true,stdio:['ignore','pipe','pipe']});
  const closed=once(child,'exit');let identity:OwnedProcess|undefined;
  try{
   const [chunk]=await once(child.stdout,'data');assert(String(chunk).includes('READY'));assert(child.pid);identity=await ownedProcessIdentity(child.pid,'test:owned-node');
   const actual=await observeWindowProcesses([identity]);assert.equal(actual.processes[0].status,'MEASURED');assert(actual.processes[0].rssBytes!>8*1024*1024);assert(actual.processes[0].peakRssBytes!>=actual.processes[0].rssBytes!);assert.equal(summarizeWindowObservation(actual).processStatus,'MEASURED');
   const forged={...identity,startUtcTicks:(BigInt(identity.startUtcTicks)+BigInt(1)).toString()},wrong=await observeWindowProcesses([forged],false);assert.equal(wrong.processes[0].status,'NOT_RUN');assert.match(wrong.processes[0].error!,/START_IDENTITY_CHANGED/);assert.equal(wrong.processes[0].cpuMs,undefined);assert.equal(summarizeWindowObservation(wrong).rssBytes,undefined);
   child.kill();await closed;const afterExit=await observeWindowProcesses([identity],false);assert.equal(afterExit.processes[0].status,'NOT_RUN');assert.equal(afterExit.processes[0].rssBytes,undefined);assert.equal(summarizeWindowObservation(afterExit).cpuMs,undefined);
   return{identity,actual,forgedIdentity:wrong,afterExit,gameWindowQualification:'NOT_RUN',scope:'Real OS process CPU/RSS and read-only driver query for this test-owned Node child only. Node has no GPU workload; missing rows remain NOT_RUN, not zero game allocation. No user app was admitted or stopped.'};
  }finally{if(child.exitCode===null&&child.signalCode===null){child.kill();await closed;}}
 }}
],['scripts/engine/check-r15-window-process-observation.ts','scripts/engine/window-process-observation.ts','docs/design/R15-WINDOW-RESIDENCY-MEASUREMENT-CONTRACT.json','docs/testing/R15-WINDOW-MEMORY-MEASUREMENT-NOTES.md']);
