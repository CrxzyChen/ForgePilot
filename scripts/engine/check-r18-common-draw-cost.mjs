import assert from 'node:assert/strict';
import {startCommonDrawCost,commonDrawCostStatus,commonDrawCostReport,beginCommonDrawCost} from './r18-common-draw-cost.ts';
import {runEngineGate} from './evidence.ts';
const canvas={},other={},snapshot=(tick=1)=>({tick,generation:1,sessionId:'session:test'});
await runEngineGate('R18','r18-engine-qualification/1','common-draw-cost-probe','PRIVATE_MEASUREMENT_PROBE_CONTROLS',[
 {id:'default-off-and-selection-capacity',run(){assert.equal(beginCommonDrawCost(canvas,snapshot()),undefined);for(const n of [0,4201,NaN,1.5])assert.throws(()=>startCommonDrawCost(canvas,n));}},
 {id:'pending-reuse-settle-once-detached-report',run(){startCommonDrawCost(canvas,2);assert.throws(()=>startCommonDrawCost(canvas,2));assert.equal(beginCommonDrawCost(other,snapshot()),undefined);const pending=beginCommonDrawCost(canvas,snapshot());pending.pending();pending.success(snapshot());const first=beginCommonDrawCost(canvas,snapshot());first.success(snapshot(),true);first.failed();beginCommonDrawCost(canvas,snapshot(2)).success(snapshot(2));const r=commonDrawCostReport();assert.equal(r.status,'CAPTURED');assert.equal(r.attempts,3);assert.equal(r.pending,1);assert.equal(r.rows[0].reused,true);r.rows[0].tick=99;assert.equal(commonDrawCostReport().rows[0].tick,1);assert.equal(beginCommonDrawCost(canvas,snapshot()),undefined);}},
 ...[
  ['future-drawn-tick',snapshot(1),snapshot(2)],
  ['foreign-session',snapshot(),{...snapshot(),sessionId:'session:other'}],
  ['foreign-generation',snapshot(),{...snapshot(),generation:2}],
  ['invalid-tick',snapshot(),{...snapshot(),tick:NaN}],
 ].map(([id,candidate,drawn])=>({id,run(){startCommonDrawCost(canvas,2);beginCommonDrawCost(canvas,candidate).success(drawn);assert.equal(commonDrawCostStatus().status,'INVALID');}})),
 {id:'retrograde-identity',run(){startCommonDrawCost(canvas,3);beginCommonDrawCost(canvas,snapshot(2)).success(snapshot(2));beginCommonDrawCost(canvas,snapshot(1)).success(snapshot(1));assert.equal(commonDrawCostStatus().status,'INVALID');}},
 {id:'failed-draw-never-a-frame',run(){startCommonDrawCost(canvas,2);beginCommonDrawCost(canvas,snapshot()).failed();assert.equal(commonDrawCostStatus().failure,'DRAW_FAILED');assert.equal(commonDrawCostStatus().count,0);}},
 {id:'attempt-bound-independent-of-success-count',run(){startCommonDrawCost(canvas,2);for(let i=0;i<43200;i++)beginCommonDrawCost(canvas,snapshot()).pending();assert.equal(beginCommonDrawCost(canvas,snapshot()),undefined);assert.equal(commonDrawCostStatus().failure,'ATTEMPT_CAPACITY');assert.equal(commonDrawCostStatus().count,0);}},
],[process.argv[1],'scripts/engine/r18-common-draw-cost.ts','docs/testing/R18-STUDIO-COLLECTOR-COST-v1.json']);
