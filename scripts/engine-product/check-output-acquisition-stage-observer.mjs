import assert from 'node:assert/strict';
import {OutputAcquisitionStageObserver} from './output-acquisition-stage-observer.ts';
let at=0;const o=new OutputAcquisitionStageObserver(()=>at);
assert.equal(o.begin(1),undefined);o.start();const t=o.begin(128);at=3;o.mark(t,'request_admission');at=5;o.pause(t);at=15;o.resume(t);at=19;o.mark(t,'certificate_read');at=20;o.finish(t,true);
let r=o.report();assert.deepEqual(r.rows[0],{id:1,requests:128,completed:true,reused:false,elapsedMs:20,activeMs:10,waitMs:10,phases:{request_admission:3,yield_overhead:2,certificate_read:4,publish_cleanup:1}});
assert.throws(()=>o.finish(t,true));assert.throws(()=>o.start());
for(let i=0;i<140;i++){const q=o.begin(2);at++;o.finish(q,true,true);}
const pending=o.begin(3);at++;o.pause(pending);at+=10;r=o.stop();assert.equal(r.rows.length,128);assert.equal(r.evicted,13);assert.equal(r.begun,142);assert.equal(r.active.length,1);assert.equal(o.begin(3),undefined);
o.finish(pending,false);r=o.report();assert.equal(r.failed,1);assert.equal(r.active.length,0);assert.equal(r.evicted,14);assert(r.rows.at(-1).waitMs===10);
const bad=new OutputAcquisitionStageObserver(()=>at);bad.start();const q=bad.begin(1);assert.throws(()=>bad.resume(q));at--;assert.throws(()=>bad.mark(q,'bad'));
console.log(JSON.stringify({status:'PASS',checks:['disabled','disjoint-clock-conservation','double-finish','double-start','bounded128','incomplete-explicit','stop-blocks-new','cancel-during-wait','invalid-resume','backward-clock']}));
