import assert from 'node:assert/strict';
import {mkdirSync,mkdtempSync,writeFileSync,readFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {ReviewDetailObserver,reviewDetailSync,reviewDetailAsync,reviewDetailWorker} from './r17-review-detail-observer.mjs';
import {projectReviewDetails,projections} from './r17-review-detail-projection.mjs';
import {hashFile} from './evidence.ts';
const controls=[],value={},error=new Error('original failure');
let selected=0;
function factory(input,options){
 if(options.costObservation)selected++;
 const cost={format:'preview-worker-cost/1',requestId:input.requestId,clock:'worker-monotonic-relative-ms',moduleStartMs:0,moduleEndMs:1,handlerStartMs:2,handlerEndMs:3,handlerStatus:input.fail?'FAILED':'SUCCEEDED'};
 const result=input.fail?Promise.reject(error):Promise.resolve(value);void result.catch(()=>{});
 return {result,closed:result.then(()=>{},()=>{}),cancel(){},...(options.costObservation?{workerCost:Promise.resolve(input.invalid?{}:cost)}:{})};
}
const originalPromise=Promise.resolve(value);assert.equal(reviewDetailAsync('default',()=>originalPromise),originalPromise);
const originalTask={};assert.equal(reviewDetailWorker((_input,options)=>{assert.equal(options.costObservation,undefined);return originalTask;},{requestId:'default'},{}),originalTask);assert.equal(selected,0);controls.push('unselected-promise-task-and-options-identity');
let observer=new ReviewDetailObserver();assert.equal(await observer.run(()=>reviewDetailSync('outer',()=>reviewDetailSync('inner',()=>value))),value);let snapshot=observer.snapshot();assert.equal(snapshot.complete,true);assert.deepEqual(snapshot.records.map(r=>r.parentId),[null,0]);controls.push('sync-value-and-nested-parents');
observer=new ReviewDetailObserver();await assert.rejects(observer.run(()=>reviewDetailAsync('failure',async()=>{throw error;})),e=>e===error);assert.equal(observer.snapshot().state,'FAILED');assert.equal(observer.snapshot().complete,true);controls.push('original-async-error');
for(const fail of [false,true]){
 observer=new ReviewDetailObserver();const action=async()=>{const task=reviewDetailWorker(factory,{requestId:'selected-'+fail,fail},{});try{return await task.result;}finally{await task.closed;}};
 if(fail)await assert.rejects(observer.run(action),e=>e===error);else assert.equal(await observer.run(action),value);
 snapshot=observer.snapshot();assert.equal(snapshot.complete,true);assert.equal(snapshot.records[0].worker.snapshot.handlerStatus,fail?'FAILED':'SUCCEEDED');assert.equal(snapshot.records[0].resultStatus,fail?'FAILED':'SUCCEEDED');controls.push('selected-worker-'+(fail?'failure':'success'));
}
observer=new ReviewDetailObserver();assert.equal(await observer.run(()=>reviewDetailWorker(factory,{requestId:'invalid',invalid:true},{}).result),value);assert.equal(observer.snapshot().complete,false);assert.equal(observer.snapshot().records[0].worker.status,'FAILED');controls.push('invalid-telemetry-never-complete-business-value-preserved');
observer=new ReviewDetailObserver();await observer.run(()=>{for(let i=0;i<130;i++)reviewDetailSync('bounded',()=>value);});snapshot=observer.snapshot();assert.equal(snapshot.records.length,128);assert.equal(snapshot.droppedRecords,2);assert.equal(snapshot.complete,false);controls.push('bounded-phase-records');
observer=new ReviewDetailObserver();const before=selected;await observer.run(()=>Promise.all(Array.from({length:6},(_,i)=>reviewDetailWorker(factory,{requestId:'bounded-'+i},{}).result)));snapshot=observer.snapshot();assert.equal(selected-before,4);assert.equal(snapshot.records.length,4);assert.equal(snapshot.droppedRecords,2);assert.equal(snapshot.complete,false);controls.push('bounded-worker-records-and-unselected-overflow');
observer=new ReviewDetailObserver();let finish;const pending=new Promise(r=>finish=r);await observer.run(()=>{void reviewDetailAsync('pending',()=>pending);});snapshot=observer.snapshot();assert.equal(snapshot.complete,false);finish(value);await pending;await Promise.resolve();assert.deepEqual(observer.snapshot(),snapshot);controls.push('late-settlement-retired');
for(const spec of projections){const source=readFileSync(spec.path,'utf8'),projected=projectReviewDetails(source,spec.path);assert.equal(projected.changes.length,spec.edits.length);assert(projected.changes.every(c=>c.count===1));assert.throws(()=>projectReviewDetails(source.replaceAll(spec.edits[0][0],''),spec.path));}controls.push('exact-projections-and-missing-match-rejection');
const base=resolve('artifacts/engine-functional/r17-review-full-lifecycle');mkdirSync(base,{recursive:true});const out=mkdtempSync(join(base,'controls-'));
const inputs=[process.argv[1],'scripts/engine/r17-review-detail-observer.mjs','scripts/engine/r17-review-detail-projection.mjs','studio/contracts/preview-worker-cost.ts',...projections.map(s=>s.path)];
const record={status:'SCOPED_PRIVATE_REVIEW_DETAIL_CONTROLS_VERIFIED',controls,bindings:Object.fromEntries(inputs.map(p=>[p,hashFile(p)])),qualification:'NOT_RUN',formalAdmission:false};writeFileSync(join(out,'record.json'),JSON.stringify(record,null,2)+'\n');console.log(JSON.stringify({record:join(out,'record.json'),controls:controls.length}));
