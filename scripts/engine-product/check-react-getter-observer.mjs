import assert from 'node:assert/strict';
import {createReactGetterObserver as createReactPhaseObserver} from './react-getter-observer.mjs';
import {runEngineGate} from '../engine/evidence.ts';
await runEngineGate('N08','engine-product-development/1','react-getter-observer','NESTED_DIAGNOSTIC_GETTER_OWNER_AND_LIFETIME',[
 {id:'nested-exclusive-no-double-count-and-inactive-no-clock',run(){let time=0,reads=0;const o=createReactPhaseObserver(()=>{reads++;return time;},['outer','inner']);assert.equal(o.enter('outer'),undefined);assert.equal(reads,0);o.begin();assert.equal(o.current(),undefined);const a=o.enter('outer');assert.equal(o.current(),'outer');time=2;const b=o.enter('inner');assert.equal(o.current(),'inner');time=5;o.leave('inner',b);assert.equal(o.current(),'outer');time=10;o.leave('outer',a);const r=o.end();assert.deepEqual(r.rows,{inner:{calls:1,totalMs:3,selfMs:3,maxMs:3},outer:{calls:1,totalMs:10,selfMs:7,maxMs:10}});assert.equal(r.invalid,0);assert.equal(r.pending,0);assert.equal(r.calls,2);o.begin();assert.deepEqual(o.end().rows,{});return{nestedInclusive:13,exclusive:10,inactiveClockReads:0};}},
 {id:'error-unwind-reentrancy-invalid-clock-owner-and-bounds-detected',run(){
  let time=0;const make=()=>createReactPhaseObserver(()=>time,['a']);
  const o=make();o.begin();assert.throws(()=>o.begin(),/ACTIVE/);const token=o.enter('a');try{throw Error('original');}catch(e){assert.equal(e.message,'original');}finally{time=1;o.leave('a',token);}assert.equal(o.end().pending,0);assert.throws(()=>o.end(),/NOT_ACTIVE/);
  for(const value of [-1,NaN,Infinity]){time=0;const x=make();x.begin();const t=x.enter('a');time=value;x.leave('a',t);assert.equal(x.end().invalid,1);}
  time=0;const x=make();x.begin();const t=x.enter('a');x.leave('wrong',t);assert.equal(x.end().invalid,1);
  const y=make();y.begin();assert.equal(y.enter('foreign'),undefined);const tokens=Array.from({length:32},()=>y.enter('a'));assert.equal(y.enter('a'),undefined);tokens.reverse().forEach(t=>y.leave('a',t));const r=y.end();assert.equal(r.overflow,2);assert.equal(r.pending,0);
  const z=make();z.begin();for(let i=0;i<200000;i++){const t=z.enter('a');z.leave('a',t);}assert.equal(z.enter('a'),undefined);assert.equal(z.end().overflow,1);
  return{negativeClockCases:3,foreignOwner:true,stackBound:32,callBound:200000,errorUnwind:true};
 }},
],[import.meta.filename,'scripts/engine-product/react-getter-observer.mjs','docs/development/contracts/N08-REACT-GETTER-WORK.json']);
