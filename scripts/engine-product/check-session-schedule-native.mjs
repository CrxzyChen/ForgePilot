import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {NativeRuntimeClient} from '../../studio/runtime-host/adapters/native-runtime-client.ts';
import {SESSION_SCHEDULE,sessionScheduleDebt} from '../../studio/runtime-host/native-session-schedule.ts';
import {hashFile,runEngineGate} from '../engine/evidence.ts';
const buildPath=resolve(process.argv[2]),built=JSON.parse(readFileSync(buildPath,'utf8'));
assert.equal(built.status,'PASS');
for(const[p,h]of Object.entries({...built.hashes,...built.binaries}))assert.equal(hashFile(p),h,p);
const executable=Object.keys(built.binaries).find(p=>p.endsWith('game-runtime.exe'));assert(executable);
const open={op:'open',input_actions:{'fixture:input':'number'},project_revision:'a'.repeat(64),
 registry:{schemaVersion:'2.0.0-alpha.1',components:[]},objects:[],components:[],modules:[],systems:[],seed:123};
async function fixture(run){
 const client=new NativeRuntimeClient({projectRoot:resolve('.'),executable});
 const identity=await client.request(open);
 const command=(tick,sequence=tick,scheduled=true)=>({op:'advance',...(scheduled?{schedule:SESSION_SCHEDULE}:{}),request:{
  protocol:'native-session/6',session:identity.session,revision:identity.revision,sequence,expected_tick:tick,ticks:1,inputs:[[]]}});
 const control=(action,overrides={})=>client.request({op:'host_schedule',version:SESSION_SCHEDULE,
  session:identity.session,revision:identity.revision,action,...overrides});
 const observe=tick=>client.request({op:'observe_components',request:{version:'native-component-observation/1',
  session:identity.session,revision:identity.revision,expected_tick:tick,components:[]}});
 try{return await run({client,identity,command,control,observe});}finally{await client.dispose();await client.closed;}
}
await runEngineGate('N08','engine-product-development/1','session-schedule-native','REAL_PRIVATE_PROTOCOL_ADMISSION_AND_SHARED_CLOCK',[
 {id:'clock-free-default-and-versioned-single-tick-admission-with-no-extra-rpc',run:()=>fixture(async({client,command,control})=>{
  await client.request(command(0,0,false));
  await assert.rejects(()=>client.request(command(1)),e=>e.code==='HOST_SCHEDULE_NOT_STARTED');
  await assert.rejects(()=>control({op:'resume'},{version:'foreign'}),e=>e.code==='HOST_SCHEDULE_VERSION');
  await control({op:'resume'});
  const wrong=command(1);wrong.request.ticks=2;wrong.request.inputs=[[],[]];
  await assert.rejects(()=>client.request(wrong),e=>e.code==='HOST_SCHEDULE_SINGLE_TICK');
  await assert.rejects(()=>client.request({...command(1),schedule:'foreign'}),e=>e.code==='HOST_SCHEDULE_VERSION');
  const before=client.work.dispatchedRequests;
  const result=await client.request(command(1));assert.equal(result.next_tick,2);
  assert.equal(client.work.dispatchedRequests-before,1);
  await assert.rejects(()=>client.request(command(1)),e=>e.code==='SDK_SEQUENCE_CONFLICT');
  const next=await client.request(command(2));assert.equal(next.next_tick,3);
  return{defaultUntimed:true,scheduledRpc:1,rejectedControls:5,staleTimedRetryDidNotConsumeNextPermit:true};
 })},
 {id:'pause-behind-posted-tick-manual-and-resume-preserve-authority',run:()=>fixture(async({client,command,control,observe})=>{
  await control({op:'resume'});
  const posted=client.request(command(0));const paused=control({op:'pause'});
  assert.equal((await posted).next_tick,1);await paused;await delay(50);await observe(1);
  await assert.rejects(()=>client.request(command(1)),e=>e.code==='HOST_SCHEDULE_NOT_DUE');
  const manual=await client.request(command(1,1,false));assert.equal(manual.next_tick,2);
  await control({op:'manual',ticks:1});await control({op:'resume'});
  assert.equal((await client.request(command(2))).next_tick,3);
  return{postedTicksBeforePause:1,pauseStable:true,manualAndResume:true};
 })},
 {id:'overload-retains-world-and-input-recipe-until-explicit-debt-repayment',run:()=>fixture(async({client,command,control,observe})=>{
  await control({op:'resume'});await delay(160);
  const input=command(0);input.request.inputs=[[{action:'fixture:input',phase:'value',value:1}]];
  let debt;
  await assert.rejects(()=>client.request(input),e=>{debt=sessionScheduleDebt(e);return debt>100_000_000;});
  await observe(0);
  await assert.rejects(()=>control({op:'resume'}),e=>sessionScheduleDebt(e)===debt);
  const steps=Math.min(8,Math.ceil((debt-100_000_000)/16_666_667));
  for(let i=0;i<steps;i++){await client.request(command(i,i,false));await control({op:'manual',ticks:1});}
  await control({op:'resume'});
  input.request.sequence=steps;input.request.expected_tick=steps;
  assert.equal((await client.request(input)).next_tick,steps+1);
  return{debtNs:debt,manualRepaymentTicks:steps,worldUnchangedOnOverload:true,originalInputDelivered:true};
 })},
 {id:'control-identity-closed-session-failed-clock-and-explicit-reset',run:()=>fixture(async({client,identity,command,control,observe})=>{
  await assert.rejects(()=>control({op:'resume'},{session:'session:foreign'}),e=>e.code==='SDK_SESSION_IDENTITY_CONFLICT');
  await assert.rejects(()=>control({op:'manual',ticks:9}),e=>e.code==='HOST_SCHEDULE_MANUAL_LIMIT');
  await control({op:'resume'});await control({op:'fail'});
  await assert.rejects(()=>client.request(command(0)),e=>e.code==='HOST_SCHEDULE_FAILED');await observe(0);
  await control({op:'reset'});await control({op:'resume'});await client.request(command(0));
  await client.request({op:'close',session:identity.session,revision:identity.revision});
  await assert.rejects(()=>control({op:'resume'}),e=>e.code==='SDK_SESSION_IDENTITY_CONFLICT');
  return{staleIdentityRejected:true,manualLimit:true,failedClockBlockedWorld:true,explicitReset:true,closedRejected:true};
 })},
],[import.meta.filename,buildPath,executable,'studio/runtime-host/native-session-schedule.ts',
 'studio/runtime-host/adapters/native-runtime-client.ts','docs/development/contracts/N08-SESSION-SCHEDULE.json']);
