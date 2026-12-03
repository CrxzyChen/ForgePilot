import assert from 'node:assert/strict';
import {createAnimationStatePool} from '../../studio/presentation/native-animation-state-pool.ts';
import {runEngineGate} from '../engine/evidence.ts';
await runEngineGate('N08','engine-product-development/1','animation-state-byte-budget','CURRENT_HELPER_LOGICAL_BYTE_CAPACITY_AND_FALLBACK',[
 {id:'large-frozen-states-hit-byte-limit-before-entry-limit',run(){
  const pool=createAnimationStatePool(),make=id=>Object.freeze({id,fields:Object.freeze(Object.fromEntries(Array.from({length:20},(_,i)=>['key'+i,'x'.repeat(64)])))});
  const first=make('state:first');assert.equal(pool.intern(first),first);assert.equal(pool.intern(make('state:first')),first);
  for(let i=0;i<256;i++){
   const value=make('state:'+i);assert.equal(pool.intern(value),value);
   assert(pool.work.bytes<=262144&&pool.work.entries<=128);
  }
  assert(pool.work.entries>0&&pool.work.entries<128);
  const next=make('state:first');assert.equal(pool.intern(next),next);assert.notEqual(next,first);
  const capped=pool.work;pool.clear();assert.equal(pool.work.entries,0);assert.equal(pool.work.bytes,0);
  return{insertions:258,capped,byteCapEviction:true,cleared:true,scope:'Logical charged capacity, not measured heap bytes'};
 }},
 {id:'oversized-state-falls-back-without-retention',run(){
  const pool=createAnimationStatePool();
  const wide=Object.freeze(Object.fromEntries(Array.from({length:25},(_,i)=>['k'+i,i])));
  const strings=Object.freeze(Object.fromEntries(Array.from({length:12},(_,i)=>['k'+i,'x'.repeat(256)])));
  for(const value of [wide,strings])assert.equal(pool.intern(value),value);
  assert.equal(pool.work.entries,0);assert.equal(pool.work.bytes,0);
  return{oversizedFallbacks:2,retainedEntries:0};
 }},
],[import.meta.filename,'studio/presentation/native-animation-state-pool.ts','docs/development/contracts/N08-ANIMATION-STATE-CHANGES.json']);
