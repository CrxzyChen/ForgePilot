/** Further identify which inactive binding makes Chromium's deferred READ mapping fail. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,dirname,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const source=resolve('scripts/engine-product/check-feedback-device-baseline.mjs');let code=readFileSync(source,'utf8');const edits=[];
const replace=(before,after)=>{assert.equal(code.split(before).length,2,before);code=code.replace(before,after);edits.push({before,after});};
replace("['none','bound','held-unbound','detached','linked-program','initialized']","['generic-null','object-null','poll-unbound','drain-before-bind']");
replace("'artifacts/engine-product/N08/feedback-device-baseline-'","'artifacts/engine-product/N08/feedback-binding-controls-'");
replace("'feedback-device-baseline','NO_ENGINE_OR_SUMMARY_CODE_INACTIVE_FOREIGN_TF_FENCE_DEVICE_BASELINE'","'feedback-binding-controls','NO_ENGINE_GENERIC_INDEXED_AND_POLL_SCOPE_CONTROLS'");
replace("if(mode!=='none'){",`if(mode==='drain-before-bind'){const warm=gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE,0);gl.flush();const deadline=performance.now()+5000;while(true){const state=gl.clientWaitSync(warm,0,0);if(state===gl.ALREADY_SIGNALED||state===gl.CONDITION_SATISFIED)break;if(state!==gl.TIMEOUT_EXPIRED||performance.now()>deadline)throw Error('Warm fence:'+state);await new Promise(r=>setTimeout(r,0));}gl.deleteSync(warm);}if(mode!=='none'){`);
replace('const setupError=gl.getError();',"if(mode==='generic-null')gl.bindBuffer(gl.TRANSFORM_FEEDBACK_BUFFER,null);if(mode==='object-null')gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK,null);const setupError=gl.getError();");
replace('const status=gl.clientWaitSync(sync,0,0);',"if(mode==='poll-unbound'){gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK,null);gl.bindBuffer(gl.TRANSFORM_FEEDBACK_BUFFER,null);}const status=gl.clientWaitSync(sync,0,0);if(mode==='poll-unbound'){gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK,feedback);gl.bindBuffer(gl.TRANSFORM_FEEDBACK_BUFFER,dummy);}");
replace('[import.meta.filename,resolve(',`[import.meta.filename,${JSON.stringify(import.meta.filename)},${JSON.stringify(source)},resolve(`);
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,prefix,_q,p)=>prefix+JSON.stringify(pathToFileURL(resolve(dirname(source),p)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/feedback-binding-adapter-')),generated=join(out,'check.mjs');writeFileSync(generated,code);writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sourceSha256:hashFile(source),edits,generated,generatedSha256:hashFile(generated)},null,2));await import(pathToFileURL(generated).href);
