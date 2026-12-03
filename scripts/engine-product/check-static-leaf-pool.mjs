import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {runEngineGate,hashFile} from '../engine/evidence.ts';
const record=resolve('artifacts/engine-product/N08/static-leaf-pool-candidate-r34nepjn/candidate.json'),spec=JSON.parse(readFileSync(record,'utf8'));
assert.equal(hashFile(spec.helper),spec.helperSha256);assert.equal(hashFile(spec.source),spec.sourceSha256);
const{createNativeStaticLeafPool}=await import(pathToFileURL(spec.helper).href);
await runEngineGate('N08','engine-product-development/1','static-leaf-pool','EXACT_IMMUTABLE_LEAF_SHARING_AND_BOUNDED_LIFETIME',[
 {id:'exact-data-shapes-and-rejected-fallbacks',run(){
  const pool=createNativeStaticLeafPool();let hits=0,fallbacks=0;
  for(const value of [[1,2,3,4],{mode:'pbr',roughness:.3,cutoff:-0,doubleSided:false},{x:undefined},{x:null}]){
   const a=Object.freeze(value),b=Object.freeze(structuredClone(value));assert.equal(pool.intern(a),a);assert.equal(pool.intern(b),a);assert.deepEqual(b,a);hits++;
  }
  const zero=Object.freeze({n:0}),negative=Object.freeze({n:-0});assert.notEqual(pool.intern(zero),pool.intern(negative));
  assert.notEqual(pool.intern(Object.freeze({a:1,b:2})),pool.intern(Object.freeze({b:2,a:1})));
  const values=[{},[1,2,3,4],Object.freeze([,1,2,3]),Object.freeze(Object.assign([1,2,3,4],{extra:0})),Object.freeze({x:{n:1}}),Object.freeze(Object.create(null)),Object.freeze({n:NaN}),Object.freeze({n:Infinity}),Object.freeze({x:'x'.repeat(129)}),Object.freeze({x:()=>1}),Object.freeze({[Symbol('s')]:1}),Object.freeze(Object.defineProperty({},'n',{value:1}))];
  let reads=0;values.push(Object.freeze({get x(){reads++;return 1;}}));
  for(const v of values){assert.equal(pool.intern(v),v);fallbacks++;}assert.equal(reads,0);
  return{hits,fallbacks,signedZero:true,keyOrder:true,getterReads:reads,callerMutation:false};
 }},
 {id:'eviction-capacity-clear-and-independent-projection',run(){
  const pool=createNativeStaticLeafPool(),first=Object.freeze({id:'v0'});pool.intern(first);
  for(let n=1;n<=1500;n++){pool.intern(Object.freeze({id:'v'+n}));assert(pool.work.entries<=256);assert(pool.work.bytes<=65536);}
  const fresh=Object.freeze({id:'v0'});assert.equal(pool.intern(fresh),fresh);assert.notEqual(fresh,first);
  const other=createNativeStaticLeafPool(),copy=Object.freeze({id:'v0'});assert.equal(other.intern(copy),copy);assert.notEqual(copy,pool.intern(copy));
  pool.clear();assert.equal(pool.work.entries,0);assert.equal(pool.work.bytes,0);return{insertions:1501,evicted:true,cleared:true,independentPools:true};
 }},
],[import.meta.filename,record,spec.helper,spec.candidate,spec.source,spec.contract]);
