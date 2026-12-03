/** Withdrawn after ordinary input132.0286ms failure. Explicit frozen replay only. */
/** Ownership/error tests for the bounded temporary flush state. */
import assert from 'node:assert/strict';
import {mkdtempSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {build} from 'esbuild';
import {hashFile,runEngineGate} from '../engine/evidence.ts';
const archived="D:\\game-creator\\artifacts\\engine-product\\N08\\feedback-flush-candidate-cziyz2n9\\controller-gpu-candidate.ts";assert.equal(hashFile(archived),"f724e59f5a6758a5dd446453fe14fc8d51d7a5ee8cbf2073134f52c6f3dc0bfe");
const out=mkdtempSync(resolve('artifacts/engine-product/N08/feedback-flush-failures-')),bundle=join(out,'candidate.mjs');
await build({entryPoints:[archived],bundle:true,platform:'node',format:'esm',outfile:bundle,logLevel:'silent'});
const {ControllerGpuCandidate}=await import(pathToFileURL(bundle).href);
const cases=[];
for(const mode of ['ordinary','named','default-slot3','active','null-state','flush-throw','restore-throw','lost'])cases.push({id:mode,run(){
 const original=mode==='named'||['active','null-state','flush-throw','restore-throw'].includes(mode)?{}:null,generic={},empty={},indices=[null,null,null,mode==='default-slot3'?{}:null];let binding=original,buffer=generic,created=0,deleted=0,syncs=0,flushes=0,cancelled=0,published=0,activeQueries=0;
 const gl={TRANSFORM_FEEDBACK_BINDING:1,MAX_TRANSFORM_FEEDBACK_SEPARATE_ATTRIBS:2,TRANSFORM_FEEDBACK_ACTIVE:3,TRANSFORM_FEEDBACK_BUFFER_BINDING:4,TRANSFORM_FEEDBACK:5,TRANSFORM_FEEDBACK_BUFFER:6,SYNC_GPU_COMMANDS_COMPLETE:7,NO_ERROR:0,ALREADY_SIGNALED:8,
  getParameter(p){if(p===1)return binding;if(p===2)return 4;if(p===3){activeQueries++;return mode==='active';}if(p===4)return buffer;throw Error('Unknown query');},getIndexedParameter(p,i){assert.equal(p,4);return indices[i];},isContextLost:()=>mode==='lost',fenceSync(){syncs++;return{};},deleteSync(){syncs--;},createTransformFeedback(){created++;return mode==='null-state'?null:empty;},deleteTransformFeedback(v){assert.equal(v,empty);deleted++;},bindTransformFeedback(_p,v){if(mode==='active')throw Error('Active state must never be rebound');binding=v;if(mode==='restore-throw'&&v===original)throw Error('restore-fault');},bindBuffer(_p,v){buffer=v;},flush(){flushes++;assert.equal(binding,mode==='ordinary'||mode==='active'?original:empty);if(mode==='flush-throw')throw Error('flush-fault');},clientWaitSync(_s,flags,timeout){assert.equal(flags,0);assert.equal(timeout,0);return 8;},getError:()=>0};
 const create=()=>new ControllerGpuCandidate(gl,'test',{validateAndPublish(){published++;return 1;},cancel(){cancelled++;}});
 if(['null-state','flush-throw','restore-throw','lost'].includes(mode)){assert.throws(create,new RegExp({ 'null-state':'FLUSH_STATE_UNAVAILABLE','flush-throw':'flush-fault','restore-throw':'restore-fault',lost:'DEVICE_LOST'}[mode]));assert.equal(cancelled,1);assert.equal(published,0);}
 else{const c=create();assert.deepEqual(c.poll('test'),{status:'ready',value:1});c.cancel();assert.equal(published,1);assert.equal(cancelled,0);}
 assert.equal(syncs,0);assert.equal(binding,original);assert.equal(buffer,generic);assert.equal(deleted,created-(mode==='null-state'?1:0));if(mode==='ordinary'){assert.equal(created,0);assert.equal(activeQueries,0);}if(mode==='active')assert.equal(created,0);
 return{created,deleted,flushes,activeQueries,cancelled,published,syncs};
}});
await runEngineGate('N08','engine-product-development/1','feedback-flush-failures-replay','WITHDRAWN_FLUSH_GUARD_ERROR_OWNERSHIP_NOT_PRODUCTION',cases,[import.meta.filename,archived,'docs/development/contracts/N08-FEEDBACK-FLUSH-GUARD.json'],()=>[bundle]);
