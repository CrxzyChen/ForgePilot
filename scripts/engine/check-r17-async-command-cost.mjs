import assert from 'node:assert/strict';
import {WorkspaceCommandCostObserver as Observer,workspaceAsyncCostPhase as phase,workspaceSyncCostPhase as sync} from '../../studio/workspace/workspace-command-cost.ts';
const checks=[];
const check=async(id,run)=>{await run();checks.push(id);};
const deferred=()=>{let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b;});return{promise,resolve,reject};};
await check('default-original-promise-error-and-no-clock',async()=>{
 const expected={ok:true},promise=Promise.resolve(expected),originalError=new Error('same');const clock=Reflect.get(performance,'now');let reads=0;
 try{performance.now=()=>{reads++;return clock.call(performance);};assert.equal(phase('compute-result',()=>promise),promise);assert.throws(()=>phase('compute-result',()=>{throw originalError;}),e=>e===originalError);}finally{performance.now=clock;}
 assert.equal(reads,0);assert.equal(await promise,expected);
});
await check('v1-v2-new-phases-inactive',async()=>{
 for(const version of ['workspace-command-cost/1','workspace-command-cost/2']){
  const o=new Observer(version),promise=Promise.resolve(4);
  await o.run('history.undo',()=>{const clock=Reflect.get(performance,'now');let reads=0;try{performance.now=()=>{reads++;return clock.call(performance);};assert.equal(phase('compute-result',()=>promise),promise);assert.equal(sync('authoring-persist',()=>7),7);}finally{performance.now=clock;}assert.equal(reads,0);return promise;});
  assert.equal(o.snapshot().complete,true);assert.equal(o.snapshot().droppedRecords,0);assert.equal(o.snapshot().records.length,1);
  let called=false;const rejected=new Observer(version);await assert.rejects(rejected.run('change.propose',()=>{called=true;}),/WORKSPACE_COST_COMMAND/);assert.equal(called,false);
 }
});
await check('actual-settlement-nesting-and-detached-snapshot',async()=>{
 const o=new Observer('workspace-command-cost/3'),wait=deferred(),value={original:true};
 const done=o.run('change.propose',()=>phase('authoring-preview-request',async()=>{await wait.promise;return sync('registry-snapshot',()=>value);}));
 const pending=o.snapshot();assert.equal(pending.complete,false);assert.equal(pending.records[1].status,'RUNNING');assert.equal(pending.records[1].endMs,null);
 wait.resolve();assert.equal(await done,value);const s=o.snapshot();assert.equal(s.complete,true);assert.deepEqual(s.records.map(r=>r.parentId),[null,0,1]);
 for(const r of s.records){assert.equal(r.status,'SUCCEEDED');assert(r.startMs<=r.endMs);assert.equal(r.durationMs,r.endMs-r.startMs);if(r.parentId!==null){const parent=s.records[r.parentId];assert(parent.startMs<=r.startMs&&r.endMs<=parent.endMs);}}
 s.records[1].phase='corrupt';assert.equal(o.snapshot().records[1].phase,'authoring-preview-request');
 let called=false;await assert.rejects(o.run('change.propose',()=>{called=true;}),/WORKSPACE_COST_ALREADY_USED/);assert.equal(called,false);
});
await check('original-promise-rejection-and-synchronous-throw',async()=>{
 for(const synchronous of [false,true]){const o=new Observer('workspace-command-cost/3'),error=new Error('original');await assert.rejects(o.run('change.propose',()=>phase('authoring-preview-request',()=>{if(synchronous)throw error;return Promise.reject(error);})),e=>e===error);assert(o.snapshot().records.every(r=>r.status==='FAILED'));assert.equal(o.snapshot().complete,true);}
 const o=new Observer('workspace-command-cost/3'),error=new Error('synchronous');await o.run('change.propose',()=>{assert.throws(()=>phase('compute-submit',()=>{throw error;}),e=>e===error);return 1;});assert.equal(o.snapshot().records[1].status,'FAILED');assert.equal(o.snapshot().state,'SUCCEEDED');
});
await check('concurrent-ancestry-isolation',async()=>{
 const a=new Observer('workspace-command-cost/3'),b=new Observer('workspace-command-cost/3'),hold=deferred();
 const pending=a.run('change.propose',()=>phase('authoring-preview-request',async()=>{await hold.promise;return sync('registry-snapshot',()=>11);}));
 assert.equal(await b.run('change.review.file',()=>phase('review-worker-request',async()=>{await Promise.resolve();return 22;})),22);
 hold.resolve();assert.equal(await pending,11);assert.deepEqual(a.snapshot().records.map(r=>r.phase),['command','authoring-preview-request','registry-snapshot']);assert.deepEqual(b.snapshot().records.map(r=>r.phase),['command','review-worker-request']);
});
await check('unawaited-phase-is-incomplete-and-late-settlement-retired',async()=>{
 const o=new Observer('workspace-command-cost/3'),hold=deferred();/** @type {Promise<unknown>} */ let late=Promise.resolve();
 await o.run('change.propose',()=>{late=phase('compute-close',()=>hold.promise);return 3;});
 const before=o.snapshot();assert.equal(before.state,'SUCCEEDED');assert.equal(before.complete,false);assert.equal(before.records[1].status,'RUNNING');
 const clock=Reflect.get(performance,'now');let reads=0;try{performance.now=()=>{reads++;return clock.call(performance);};hold.resolve(8);assert.equal(await late,8);}finally{performance.now=clock;}
 assert.equal(reads,0);assert.deepEqual(o.snapshot(),before);
});
await check('late-context-new-phase-inactive',async()=>{
 const o=new Observer('workspace-command-cost/3'),hold=deferred();/** @type {Promise<unknown>} */ let late=Promise.resolve();
 await o.run('change.propose',()=>{late=hold.promise.then(()=>phase('compute-result',()=>Promise.resolve(4)));return 2;});
 const before=o.snapshot(),clock=Reflect.get(performance,'now');let reads=0;try{performance.now=()=>{reads++;return clock.call(performance);};hold.resolve();assert.equal(await late,4);}finally{performance.now=clock;}
 assert.equal(reads,0);assert.deepEqual(o.snapshot(),before);assert.equal(before.complete,true);
});
await check('overflow-keeps-all-actions-with-incomplete-evidence',async()=>{
 const o=new Observer('workspace-command-cost/3');let calls=0;await o.run('change.propose',async()=>{for(let i=0;i<200;i++)assert.equal(await phase('compute-result',()=>Promise.resolve(++calls)),i+1);});
 const s=o.snapshot();assert.equal(calls,200);assert.equal(s.records.length,128);assert.equal(s.droppedRecords,73);assert.equal(s.complete,false);assert(Buffer.byteLength(JSON.stringify(s))<=65536);
});
await check('unknown-async-and-misused-sync-phase-not-fabricated',async()=>{
 const o=new Observer('workspace-command-cost/3');let called=0;await o.run('change.propose',async()=>{await phase('unknown-phase',()=>Promise.resolve(++called));sync('authoring-preview-request',()=>++called);});assert.equal(called,2);assert.equal(o.snapshot().records.length,1);assert.equal(o.snapshot().droppedRecords,2);assert.equal(o.snapshot().complete,false);
});
await check('v3-retains-sync-build-and-authoring-persist',async()=>{
 const o=new Observer('workspace-command-cost/3');await o.run('build.windows',()=>sync('build-manifest-read',()=>sync('authoring-persist',()=>2)));assert.equal(o.snapshot().complete,true);assert.deepEqual(o.snapshot().records.map(r=>r.phase),['command','build-manifest-read','authoring-persist']);
});
console.log(JSON.stringify({gate:'R17 async command cost lifecycle',checks,result:'passed',qualification:'NOT_RUN',formalAdmission:false}));
