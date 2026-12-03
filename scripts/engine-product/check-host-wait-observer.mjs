import assert from 'node:assert/strict';
import {HostWaitObserver} from './host-wait-observer.mjs';
import {runEngineGate} from '../engine/evidence.ts';
await runEngineGate('N08','engine-product-development/1','host-wait-observer','DIAGNOSTIC_CLOCK_OWNERSHIP_CAPACITY_AND_SEAL_ONLY',[
 {id:'same-permit-phases-and-gc-start-duration-kept-separate-from-delivery',run(){
  let now=10;const o=new HostWaitObserver({clock:()=>now++,observeGc:false});
  const owner=o.newOwner();o.begin(owner,2,3);o.mark(10,100);o.mark(13);o.end(owner,2,3,true);
  o.recordGc({startTime:10.5,duration:.2,detail:{kind:1,flags:0}});
  const r=o.seal();assert.deepEqual(r.rows,[10,1,1,2,3,0,11,10,1,2,3,100,12,13,1,2,3,0,13,2,1,2,3,1]);
  assert.deepEqual(r.gc,[10.5,.2,1,0,14]);assert.equal(r.activeOwner,0);assert.deepEqual(r.failures,[]);
  o.event(99,1,0,0);o.recordGc({});assert.deepEqual(o.seal(),r);
  return{eventCount:4,gcDeliverySeparated:true,sealedStable:true};
 }},
 {id:'overflow-is-counted-without-overwriting-earlier-evidence',run(){
  const o=new HostWaitObserver({capacity:2,gcCapacity:1,observeGc:false});
  o.event(1,1,1,1);o.event(2,1,1,1);o.event(3,1,1,1);
  const gc={startTime:1,duration:2,detail:{kind:1,flags:0}};o.recordGc(gc);o.recordGc(gc);
  const r=o.seal();assert.equal(r.overflow,1);assert.equal(r.gcOverflow,1);assert.equal(r.rows.length,12);assert.equal(r.gc.length,5);
  return{overflow:r.overflow,gcOverflow:r.gcOverflow};
 }},
 {id:'overlapping-or-mismatched-owners-invalidate-causal-joins',run(){
  const o=new HostWaitObserver({observeGc:false});
  o.begin(o.newOwner(),1,1);o.begin(o.newOwner(),1,1);o.end(1,1,1,true);
  assert.deepEqual(o.seal().failures,['OVERLAPPING_ADVANCE','ADVANCE_OWNER_MISMATCH']);
  return{negativeControls:2};
 }},
],['scripts/engine-product/host-wait-observer.mjs','scripts/engine-product/check-host-wait-observer.mjs','docs/development/contracts/N08-HOST-WAIT-PHASES.json']);
