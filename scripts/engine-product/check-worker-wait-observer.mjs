import assert from 'node:assert/strict';
import {WorkerWaitObserver} from './worker-wait-observer.mjs';
import {runEngineGate} from '../engine/evidence.ts';
const make=()=>{let t=0;const o=new WorkerWaitObserver({clock:()=>t++,observeGc:false});o.workerThreadId=2;return o;};
await runEngineGate('N08','engine-product-development/1','worker-wait-observer','PRIVATE_WORKER_REQUEST_TICK_OWNER_AND_NATIVE_TAG_DIAGNOSTIC',[
 {id:'request-tag-joins-selected-native-command-only',run(){
  const o=make();assert.equal(o.nativeRequest({op:'advance',request:{expected_tick:10,ticks:1}}),0);
  o.beginRequest(7,10);assert.equal(o.nativeRequest({op:'observe'}),0);
  assert.equal(o.nativeRequest({op:'advance_controller',request:{advance:{expected_tick:10,ticks:1}}}),7);
  o.markRequest(7,44,300);o.identify({session:'s',revision:'r',next_tick:11});o.finishRequest(7);
  const r=o.sealWorker();assert.equal(r.threadId,2);assert.equal(r.requestId,0);assert.equal(r.activeOwner,0);
  assert.deepEqual(r.sessionIdentity,{session:'s',revision:'r'});assert.deepEqual(r.failures,[]);
  assert.deepEqual(r.rows.filter((_v,i)=>i%6===1),[30,40,44,39]);assert.equal(r.rows[17],300);
  return{events:4,nonAdvanceExcluded:true,exactIdTick:true};
 }},
 {id:'native-wrong-tick-and-stale-request-rejected',run(){
  const o=make();o.beginRequest(7,10);
  assert.equal(o.nativeRequest({op:'advance',request:{expected_tick:9,ticks:1}}),0);
  o.markRequest(6,44);assert.deepEqual(o.sealWorker().failures,['NATIVE_REQUEST_TICK','STALE_NATIVE_REQUEST']);
  return{negativeControls:2};
 }},
 {id:'overlap-and-session-owner-change-not-silently-joined',run(){
  const o=make();o.beginRequest(1,0);o.identify({session:'s',revision:'r',next_tick:1});o.beginRequest(2,1);
  o.identify({session:'other',revision:'r',next_tick:2});o.finishRequest(1);
  assert.deepEqual(o.sealWorker().failures,['WORKER_REQUEST_OVERLAP','WORKER_RESULT_OWNER_CHANGED','WORKER_FINISH_IDENTITY']);
  return{negativeControls:3};
 }},
],['scripts/engine-product/worker-wait-observer.mjs','scripts/engine-product/host-wait-observer.mjs',
 'scripts/engine-product/check-worker-wait-observer.mjs','docs/development/contracts/N08-WORKER-REPLY-PHASES.json']);
