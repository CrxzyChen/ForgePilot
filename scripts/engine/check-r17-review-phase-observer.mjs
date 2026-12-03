import assert from 'node:assert/strict';
import {mkdirSync,mkdtempSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {ReviewPhaseObserver} from './r17-review-phase-observer.mjs';
import {hashFile} from './evidence.ts';
const observer=new ReviewPhaseObserver(), sentinel={}, rejection=new Error('owned error');
class Sample {
  inner(value){assert.equal(this,instance);return value;}
  outer(value){return this.inner(value);}
  async success(value){return this.inner(value);}
  async failure(){throw rejection;}
  syncFailure(){throw rejection;}
  pending(value){return value;}
}
const instance=new Sample(),original=Sample.prototype.inner;
for(const [name,async] of [['inner',false],['outer',false],['success',true],['failure',true],['syncFailure',false],['pending',true]])observer.wrap(Sample.prototype,name,async);
const controls=[];
assert.equal(instance.inner(sentinel),sentinel);const promise=Promise.resolve(sentinel);assert.equal(instance.pending(promise),promise);controls.push('unobserved-value-and-promise-identity');
let result=await observer.run(()=>instance.outer(sentinel));assert.equal(result.value,sentinel);assert.equal(result.threw,false);assert.equal(result.observation.complete,true);assert.deepEqual(result.observation.records.map(r=>r.parentId),[null,0]);controls.push('nested-sync-receiver-result-and-parent');
result=await observer.run(()=>instance.success(sentinel));assert.equal(result.value,sentinel);assert.equal(result.observation.complete,true);assert.deepEqual(result.observation.records.map(r=>r.method),['success','inner']);controls.push('async-result-and-parent');
for(const method of ['failure','syncFailure']){result=await observer.run(()=>instance[method]());assert.equal(result.error,rejection);assert.equal(result.threw,true);assert.equal(result.observation.complete,true);assert.equal(result.observation.records[0].status,'FAILED');controls.push(method+'-identity');}
result=await observer.run(()=>{for(let i=0;i<130;i++)instance.inner(sentinel);});assert.equal(result.observation.records.length,128);assert.equal(result.observation.droppedRecords,2);assert.equal(result.observation.complete,false);controls.push('bounded-overflow-explicit');
let settle;const pending=new Promise(r=>settle=r);result=await observer.run(()=>{void instance.pending(pending);});assert.equal(result.observation.complete,false);const before=JSON.stringify(result.observation);settle();await pending;await Promise.resolve();assert.equal(JSON.stringify(result.observation),before);controls.push('unfinished-and-late-settlement-explicit');
observer.dispose();assert.equal(Sample.prototype.inner,original);controls.push('prototype-restored');
const base=resolve('artifacts/engine-functional/r17-review-tail-phases');mkdirSync(base,{recursive:true});const out=mkdtempSync(join(base,'observer-controls-'));
const record={status:'SCOPED_PRIVATE_OBSERVER_CONTROLS_VERIFIED',controls,bindings:Object.fromEntries([process.argv[1],'scripts/engine/r17-review-phase-observer.mjs'].map(p=>[p,hashFile(p)])),qualification:'NOT_RUN',formalAdmission:false};writeFileSync(join(out,'record.json'),JSON.stringify(record,null,2)+'\n');console.log(JSON.stringify({record:join(out,'record.json'),controls:controls.length}));
