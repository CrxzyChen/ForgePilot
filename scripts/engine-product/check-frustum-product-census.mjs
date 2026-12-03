import assert from 'node:assert/strict';
import {createFrustumProductCensus} from './frustum-product-census.mjs';
import {runEngineGate} from '../engine/evidence.ts';
await runEngineGate('N08','engine-product-development/1','frustum-product-observer','BOUNDED_IDENTITY_COUNTS_WITHOUT_CALL_CLOCKS',[
 {id:'exact-pair-owner-frame-and-start-end-lifetime',run(){
  const c=createFrustumProductCensus(),owner={},other={},p={},m={};
  c.miss(owner,p,m);assert.throws(()=>c.end(),/INACTIVE/);c.start();assert.throws(()=>c.start(),/ACTIVE/);
  c.begin(owner);c.miss(owner,p,m);c.miss(owner,p,m);c.miss(owner,{},m);c.miss(other,p,m);c.finish(owner);c.begin(owner);c.miss(owner,p,m);
  const result=c.end();assert.deepEqual(result,{version:'n08-frustum-product-census/1',frames:3,misses:5,unique:4,repeated:1,overflow:0,maxPairs:2,retired:true});
  c.start();assert.equal(c.end().misses,0);return result;
 }},
 {id:'pair-capacity-is-explicit-and-repeat-still-recognized',run(){
  const c=createFrustumProductCensus(),o={},p={},first={};c.start();c.begin(o);c.miss(o,p,first);
  for(let i=1;i<8193;i++)c.miss(o,p,{});c.miss(o,p,first);
  const result=c.end();assert.equal(result.unique,8192);assert.equal(result.overflow,1);assert.equal(result.maxPairs,8192);assert.equal(result.repeated,1);assert.equal(result.misses,8194);
  return result;
 }},
],[import.meta.filename,'scripts/engine-product/frustum-product-census.mjs','docs/development/contracts/N08-FRUSTUM-PRODUCT-CENSUS.json']);
