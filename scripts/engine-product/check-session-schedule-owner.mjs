import assert from 'node:assert/strict';
import {setTimeout as delay} from 'node:timers/promises';
import {NativeSessionScheduler,sessionScheduleDebt} from '../../studio/runtime-host/native-session-schedule.ts';
import {ProjectError} from '../../studio/contracts/project.ts';
import {runEngineGate} from '../engine/evidence.ts';
const deferred=()=>{let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b;});return{promise,resolve,reject};};
async function until(test){for(let i=0;i<100;i++){if(test())return;await delay(1);}throw Error('Condition not reached');}
await runEngineGate('N08','engine-product-development/1','session-schedule-owner','ONE_REQUEST_PIPELINE_CONTROL_FAILURE_AND_RETIREMENT',[
 {id:'pause-joins-one-posted-request-and-never-spins-when-admission-refuses',async run(){
  const calls=[],first=deferred();let advances=0,failures=0;
  const owner={async scheduleControl(a){calls.push(a.op);}};
  const clock=new NativeSessionScheduler(()=>owner,()=>{advances++;return first.promise;},()=>failures++,()=>assert.fail('overload'));
  await clock.start();await until(()=>advances===1);await delay(20);assert.equal(advances,1);
  clock.stop();const closed=clock.close();first.resolve(true);await closed;
  assert.deepEqual(calls,['resume','pause']);assert.equal(advances,1);assert.equal(failures,0);
  const stopped=new NativeSessionScheduler(()=>owner,async()=>{advances++;return false;},()=>failures++,()=>assert.fail('overload'));
  await stopped.start();await until(()=>calls.at(-1)==='pause');await delay(10);
  assert.equal(advances,2);await stopped.close();return{onePosted:1,refusedAdmission:1,noBusySpin:true};
 }},
 {id:'overload-is-nonterminal-and-control-recovery-is-not-poisoned',async run(){
  const debt=new ProjectError('HOST_SCHEDULE_OVERLOAD_DEBT','150000001',{code:'HOST_SCHEDULE_OVERLOAD_DEBT',detail:'150000001'});
  const calls=[];let advances=0,overloads=0,failures=0;const next=deferred();
  const clock=new NativeSessionScheduler(()=>({async scheduleControl(a){calls.push(a);}}),async()=>{
   if(++advances===1)throw debt;return next.promise;
  },()=>failures++,d=>{assert.equal(d,150000001);overloads++;});
  await clock.start();await until(()=>overloads===1);await clock.manual(4);await clock.start();
  await until(()=>advances===2);clock.stop();next.resolve(true);await clock.close();
  assert.equal(failures,0);assert(calls.some(a=>a.op==='manual'&&a.ticks===4));
  for(const e of [Error('HOST_SCHEDULE_OVERLOAD_DEBT'),new ProjectError('HOST_SCHEDULE_OVERLOAD_DEBT','x'),
   new ProjectError('HOST_SCHEDULE_OVERLOAD_DEBT','1',{code:'HOST_SCHEDULE_OVERLOAD_DEBT',detail:'100000000'}),
   new ProjectError('HOST_SCHEDULE_OVERLOAD_DEBT','1',{code:'HOST_SCHEDULE_OVERLOAD_DEBT',detail:'Infinity'})])assert.equal(sessionScheduleDebt(e),undefined);
  return{preservedOverload:1,recovery:true,malformedDebtRejections:4};
 }},
 {id:'terminal-failure-is-reported-once-and-reopen-has-no-old-callback',async run(){
  let advances=0,failures=0;const calls=[];const first=deferred();
  const owner={async scheduleControl(a){calls.push(a.op);}};
  const clock=new NativeSessionScheduler(()=>owner,()=>{advances++;return first.promise;},()=>{failures++;clock.stop();},()=>assert.fail('overload'));
  await clock.start();await until(()=>advances===1);first.reject(Error('INJECTED'));
  await until(()=>failures===1);await delay(10);assert.equal(failures,1);
  await assert.rejects(()=>clock.start(),/HOST_SCHEDULE_FAILED/);await clock.close();
  clock.advance=async()=>false;await clock.start();await until(()=>calls.at(-1)==='pause');await clock.close();
  assert.equal(failures,1);return{reported:1,recursiveFailure:false,reopened:true};
 }},
 {id:'replacement-resume-inside-inflight-callback-keeps-a-single-loop',async run(){
  const calls=[];let advances=0,failures=0;const second=deferred();
  const clock=new NativeSessionScheduler(()=>({async scheduleControl(a){calls.push(a.op);}}),async()=>{
   advances++;if(advances===1){clock.reset();await clock.start();return true;}return second.promise;
  },()=>failures++,()=>assert.fail('overload'));
  await clock.start();await until(()=>advances===2);await delay(10);assert.equal(advances,2);
  clock.stop();second.resolve(true);await clock.close();assert.equal(failures,0);
  assert.deepEqual(calls.slice(0,4),['resume','pause','reset','resume']);return{singleLoop:true,resetOrdered:true};
 }},
],[import.meta.filename,'studio/runtime-host/native-session-schedule.ts','docs/development/contracts/N08-SESSION-SCHEDULE.json']);
