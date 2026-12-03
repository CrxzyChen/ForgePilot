import assert from 'node:assert/strict';
import {createInputPublicationMilestones} from './input-publication-milestones.mjs';
import {runEngineGate} from '../engine/evidence.ts';
await runEngineGate('N08','engine-product-development/1','input-publication-milestones-observer','BOUNDED_SCALAR_PUBLICATION_DIAGNOSTIC',[
 {id:'inactive-owner-exact-candidate-lifetime-and-partial-boundary',run(){
  let clock=0,reads=0;const canvas={},other={},o=createInputPublicationMilestones(()=>{reads++;return clock++;});
  o.applied(1,1,1);o.frame(1,1);assert.equal(o.candidate(canvas,1,1),0);assert.equal(reads,0);assert.throws(()=>o.end(),/INACTIVE/);
  o.begin(canvas);assert.throws(()=>o.begin(canvas),/ACTIVE/);assert.equal(o.candidate(other,1,1),0);
  o.applied(2,3,1);o.frame(2,3);const id=o.candidate(canvas,2,3);o.ready(id,2,3);o.complete(canvas,id,2,3);o.publish(other,2,3,false);o.publish(canvas,2,3,false);o.publish(canvas,2,3,true);
  const partial=o.candidate(canvas,3,4),r=o.end();assert.equal(r.invalid,0);assert.equal(r.overflow,0);assert.deepEqual(r.rows.map(x=>x[0]),[1,2,3,4,5,6,6,3]);assert.equal(r.rows[5][4],id);assert.equal(r.rows[6][4],0);assert.deepEqual(r.open,[{id:partial,tick:3,sequence:4,ready:false}]);
  o.begin(canvas);assert.equal(o.end().rows.length,0);assert.equal(r.rows.length,8);return{inactiveClockReads:0,rows:r.rows,open:r.open,retired:r.retired};
 }},
 {id:'clock-identity-order-and-capacity-fail-closed-without-product-throws',run(){
  const canvas={};let time=0;const o=createInputPublicationMilestones(()=>time);o.begin(canvas);const id=o.candidate(canvas,2,3);o.complete(canvas,id,2,3);o.ready(id,9,3);o.ready(id,2,3);o.ready(id,2,3);time=-1;o.frame(2,3);time=NaN;o.frame(2,3);time=1;o.frame(-1,3);assert.equal(o.end().invalid,6);
  o.begin(canvas);for(let i=0;i<8193;i++)o.frame(i,i);const r=o.end();assert.equal(r.rows.length,8192);assert.equal(r.overflow,1);assert.equal(r.invalid,0);assert(r.retired);return{invalidControls:6,capacity:8192,overflow:r.overflow};
 }},
],[import.meta.filename,'scripts/engine-product/input-publication-milestones.mjs','docs/development/contracts/N08-INPUT-PUBLICATION-MILESTONES.json']);
