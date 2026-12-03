import assert from 'node:assert/strict';
import {createAnimationStatePool} from './animation-state-pool-prototype.ts';
import {runEngineGate} from '../engine/evidence.ts';
const freeze=value=>{if(value&&typeof value==='object'){for(const child of Object.values(value))freeze(child);Object.freeze(value);}return value;};
await runEngineGate('N08','engine-product-development/1','animation-state-pool','ISOLATED_FROZEN_STATE_EXACTNESS_AND_BOUNDS',[
 {id:'tree-values-alias-fallback-and-admission-preservation',run(){
  const pool=createAnimationStatePool();let cases=0;
  for(const value of [{state:{speed:{numerator:1,denominator:2},enabled:true}},{array:[0,-0,null,undefined,'a']},{empty:{}}]){
   const first=freeze(value),copy=freeze(structuredClone(value));assert.equal(pool.intern(first),first);assert.equal(pool.intern(copy),first);assert.deepEqual(copy,first);cases++;
  }
  for(const [a,b] of [[{v:0},{v:-0}],[{v:undefined},{}],[{a:1,b:2},{b:2,a:1}],[{v:[undefined]},{v:[]}],[{state:{id:'actor:a'}},{state:{id:'actor:b'}}]])assert.notEqual(pool.intern(freeze(a)),pool.intern(freeze(b)));
  let reads=0;const getter=Object.freeze({get x(){reads++;return 1;}}),alias=Object.freeze({n:1}),cycle={};cycle.self=cycle;Object.freeze(cycle);
  const values=[{x:1},Object.freeze({nested:{x:1}}),getter,cycle,Object.freeze({a:alias,b:alias}),Object.freeze(Object.create(null)),Object.freeze({n:NaN}),Object.freeze({s:'x'.repeat(257)}),Object.freeze({[Symbol('s')]:1}),Object.freeze(Object.defineProperty({},'x',{value:1})),Object.freeze({x:()=>1}),freeze({a:{b:{c:{d:{e:1}}}}}),freeze({v:Array(2)}),freeze(Object.assign([1],{extra:2}))];
  for(const value of values)assert.equal(pool.intern(value),value);
  assert.equal(reads,0);return{hitCases:cases,distinctCases:5,fallbacks:values.length,getterReads:reads,aliasTreesRejected:true};
 }},
 {id:'eviction-clear-and-projection-isolation',run(){
  const pool=createAnimationStatePool(),first=freeze({id:'state0'});pool.intern(first);
  for(let i=1;i<2000;i++){pool.intern(freeze({id:'state'+i,speed:{numerator:i,denominator:1}}));assert(pool.work.entries<=128&&pool.work.bytes<=262144);}
  const copy=freeze({id:'state0'});assert.equal(pool.intern(copy),copy);assert.notEqual(copy,first);
  const other=createAnimationStatePool(),fresh=freeze({id:'state0'});assert.equal(other.intern(fresh),fresh);assert.notEqual(other.intern(fresh),pool.intern(fresh));
  pool.clear();assert.equal(pool.work.bytes,0);assert.equal(pool.work.entries,0);return{insertions:2000,bounded:true,cleared:true,independent:true};
 }},
],[import.meta.filename,'scripts/engine-product/animation-state-pool-prototype.ts','docs/development/contracts/N08-ANIMATION-STATE-POOL.json']);
