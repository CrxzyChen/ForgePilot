import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {spawn,spawnSync} from 'node:child_process';
import {mkdirSync,mkdtempSync,writeFileSync} from 'node:fs';
import {NativeHostClock} from '../../studio/runtime-host/native-host-clock.ts';
import {ContinuousTickScheduler} from '../../studio/workspace/continuous-tick-scheduler.ts';
import {runEngineGate} from './evidence.ts';

const executable=resolve('target/debug/studio-host-clock.exe');
const fixtureSource='scripts/engine/fixtures/host-clock-invalid-helper.rs';
const fixtureBase=resolve('artifacts/engine-functional/r16-host-clock-invalid-peer');mkdirSync(fixtureBase,{recursive:true});
const fixtureDir=mkdtempSync(fixtureBase+'/run-'),fixture=fixtureDir+'/peer.exe';
const build=spawnSync('rustc',['--edition=2024',fixtureSource,'-o',fixture],{windowsHide:true,encoding:'utf8'});
writeFileSync(fixtureDir+'/build.json',JSON.stringify({exit:build.status,stdout:build.stdout,stderr:build.stderr},null,2));assert.equal(build.status,0,build.stderr);
const absent=(pid:number|null)=>{if(pid===null)return;assert.throws(()=>process.kill(pid,0));};
function harness(path=executable){
 const errors:Error[]=[];let failure!:(e:Error)=>void;
 const failed=new Promise<Error>(yes=>failure=yes);
 const clock=new NativeHostClock(path,e=>{errors.push(e);failure(e);});
 return {clock,errors,failed};
}
await runEngineGate('R16','r16-game-ui-audio/1','host-clock-transport','CONSTRUCTION_NOT_STUDIO_INTEGRATION',[
 {id:'real-clock-preserves120ordered-scheduler-dispatches-and-minimum-period',async run(){
  const h=harness(),starts:number[]=[];let done!:()=>void;const finished=new Promise<void>(yes=>done=yes);
  const scheduler=new ContinuousTickScheduler(async()=>{starts.push(performance.now());if(starts.length===120){scheduler.stop();done();}},h.clock);
  scheduler.start();const pid=h.clock.residency.pid;
  try{await Promise.race([finished,h.failed.then(e=>{throw e;})]);assert.equal(starts.length,120);
   const deltas=starts.slice(1).map((t,i)=>t-starts[i]!);assert(deltas.every(t=>t>=1000/60));assert.deepEqual(h.errors,[]);
   return{starts,deltas,meanIntervalMs:deltas.reduce((a,b)=>a+b,0)/deltas.length,parallelAdvances:0};
  }finally{scheduler.stop();await h.clock.close();absent(pid);assert.equal(h.clock.residency.childProcesses,0);}
 }},
 {id:'cancelled-inflight-reply-cannot-dispatch-and-rearm-is-bounded',async run(){
  const h=harness();let stale=0,fresh=0;
  await new Promise<void>(yes=>h.clock.schedule(1,yes));
  const cancel=h.clock.schedule(80,()=>{stale++;});cancel();
  assert.equal(h.clock.residency.outstandingRequests,1);
  const done=new Promise<void>(yes=>h.clock.schedule(1,()=>{fresh++;yes();}));
  assert.throws(()=>h.clock.schedule(1,()=>{}),/PENDING_LIMIT/);
  try{await Promise.race([done,h.failed.then(e=>{throw e;})]);assert.equal(stale,0);assert.equal(fresh,1);assert.deepEqual(h.errors,[]);
   return{staleCallbacks:stale,freshCallbacks:fresh,requestBound:1};
  }finally{const pid=h.clock.residency.pid;await h.clock.close();absent(pid);}
 }},
 {id:'close-and-immediate-restart-await-real-old-child-exit',async run(){
  const h=harness();let stale=0;await new Promise<void>(yes=>h.clock.schedule(1,yes));h.clock.schedule(100,()=>{stale++;});const oldPid=h.clock.residency.pid;const closing=h.clock.close();
  const done=new Promise<void>(yes=>h.clock.schedule(1,yes));
  await closing;absent(oldPid);await Promise.race([done,h.failed.then(e=>{throw e;})]);
  const newPid=h.clock.residency.pid;assert.notEqual(newPid,oldPid);assert.equal(stale,0);
  await h.clock.close();absent(newPid);assert.deepEqual(h.errors,[]);return{oldPid,newPid,staleCallbacks:0,retiredBoth:true};
 }},
 {id:'missing-executable-fails-explicitly-without-callback-or-fallback',async run(){
  const h=harness(resolve('artifacts/missing-r16-host-clock.exe'));let callbacks=0;h.clock.schedule(1,()=>{callbacks++;});
  const error=await h.failed;await h.clock.close();assert.match(error.message,/SPAWN_FAILED/);assert.equal(callbacks,0);assert.equal(h.errors.length,1);
  assert.equal(h.clock.residency.childProcesses,0);return{code:error.message,callbacks};
 }},
 {id:'unexpected-real-helper-exit-retires-and-reports-one-failure',async run(){
  const h=harness();await new Promise<void>(yes=>h.clock.schedule(1,yes));const pid=h.clock.residency.pid;assert(pid);
  process.kill(pid);const error=await h.failed;await h.clock.close();absent(pid);assert.match(error.message,/EXITED/);assert.equal(h.errors.length,1);
  return{code:error.message,pid,retired:true};
 }},
 {id:'real-invalid-peer-response-and-readiness-timeout-cannot-dispatch',async run(){
  const rows=[];const previous=process.env.R16_HOST_CLOCK_INVALID_PEER;
  try{for(const mode of ['invalid-json','wrong-version','wrong-id','oversized','no-ready']){
   process.env.R16_HOST_CLOCK_INVALID_PEER=mode;
   const h=harness(fixture);let callbacks=0;h.clock.schedule(1,()=>{callbacks++;});const pid=h.clock.residency.pid;
   const error=await h.failed;await h.clock.close();absent(pid);assert.equal(callbacks,0);assert.equal(h.errors.length,1);
   const expected=mode==='oversized'?'REPLY_LIMIT':mode==='no-ready'?'READY_TIMEOUT':mode==='wrong-id'?'REPLY_IDENTITY':'REPLY_INVALID';
   assert.equal(error.message,'NATIVE_HOST_CLOCK_'+expected);rows.push({mode,code:error.message,callbacks,pid,retired:true});
  }}finally{if(previous===undefined)delete process.env.R16_HOST_CLOCK_INVALID_PEER;else process.env.R16_HOST_CLOCK_INVALID_PEER=previous;}
  return{rows};
 }},
 {id:'abrupt-owner-exit-closes-pipe-and-retires-native-helper',async run(){
  const code=`import {NativeHostClock} from './studio/runtime-host/native-host-clock.ts';const clock=new NativeHostClock(${JSON.stringify(executable)},e=>{console.error(e);process.exit(1)});clock.schedule(1,()=>console.log(JSON.stringify({pid:clock.residency.pid})));`;
  const owner=spawn(process.execPath,['--input-type=module','-e',code],{windowsHide:true,stdio:['pipe','pipe','pipe']});
  let text='',stderr='';owner.stderr.on('data',b=>stderr+=b);
  const closed=new Promise<void>((yes,no)=>{owner.once('error',no);owner.once('close',()=>yes());});
  const pid=await new Promise<number>((yes,no)=>{owner.stdout.on('data',b=>{text+=b;if(text.includes('\n'))yes(JSON.parse(text.trim()).pid);});owner.once('error',no);owner.once('exit',()=>{if(!text.includes('\n'))no(Error(stderr));});});
  owner.kill();await closed;
  let retired=false;
  for(let i=0;i<100;i++){try{process.kill(pid,0);}catch{retired=true;break;}await new Promise(yes=>setTimeout(yes,20));}
  if(!retired)process.kill(pid);
  assert(retired,'Native clock survived abrupt owner exit');return{ownerPid:owner.pid,helperPid:pid,actualRetirement:true};
 }},
],['scripts/engine/check-r16-host-clock-transport.ts','studio/runtime-host/native-host-clock.ts','studio/workspace/continuous-tick-scheduler.ts','docs/design/R16-HOST-CLOCK-CONTRACT.json','studio/runtime-host/native-clock/src/main.rs','studio/runtime-host/native-clock/Cargo.toml','Cargo.lock',executable,fixtureSource,fixture,fixtureDir+'/build.json']);
