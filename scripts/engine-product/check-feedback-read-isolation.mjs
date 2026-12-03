/** Distinguish asynchronous fence completion from the following diagnostic read. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,dirname,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const source=resolve('scripts/engine-product/check-feedback-device-baseline.mjs');let code=readFileSync(source,'utf8');const edits=[];
const replace=(before,after)=>{assert.equal(code.split(before).length,2,before);code=code.replace(before,after);edits.push({before,after});};
replace("['none','bound','held-unbound','detached','linked-program','initialized']","['bound','read-isolated','fence-only']");
replace("'artifacts/engine-product/N08/feedback-device-baseline-'","'artifacts/engine-product/N08/feedback-read-isolation-'");
replace("'feedback-device-baseline','NO_ENGINE_OR_SUMMARY_CODE_INACTIVE_FOREIGN_TF_FENCE_DEVICE_BASELINE'","'feedback-read-isolation','NO_ENGINE_FENCE_COMPLETION_VERSUS_DIAGNOSTIC_BUFFER_MAPPING'");
replace('gl.getBufferSubData(gl.COPY_READ_BUFFER,0,copy);',"if(mode==='read-isolated'){gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK,null);gl.bindBuffer(gl.TRANSFORM_FEEDBACK_BUFFER,null);}if(mode!=='fence-only')gl.getBufferSubData(gl.COPY_READ_BUFFER,0,copy);if(mode==='read-isolated'){gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK,feedback);gl.bindBuffer(gl.TRANSFORM_FEEDBACK_BUFFER,dummy);}");
replace('mismatch=copy.findIndex((v,i)=>v!==data[i]);',"mismatch=mode==='fence-only'?null:copy.findIndex((v,i)=>v!==data[i]);");
replace("!lost&&mismatch<0?'PASS'","!lost&&(mismatch===null||mismatch<0)?'PASS'");
replace('device,polls,elapsed:',"device,polls,sourceBytesChecked:mode!=='fence-only',feedbackRestored:gl.getParameter(gl.TRANSFORM_FEEDBACK_BINDING)===feedback,elapsed:");
// Capture restoration before deleting the foreign object.
replace('gl.deleteSync(sync);',"const feedbackRestored=gl.getParameter(gl.TRANSFORM_FEEDBACK_BINDING)===feedback&&gl.getIndexedParameter(gl.TRANSFORM_FEEDBACK_BUFFER_BINDING,0)===dummy;gl.deleteSync(sync);");
replace('feedbackRestored:gl.getParameter(gl.TRANSFORM_FEEDBACK_BINDING)===feedback,','feedbackRestored,');
replace('[import.meta.filename,resolve(',`[import.meta.filename,${JSON.stringify(import.meta.filename)},${JSON.stringify(source)},resolve(`);
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,prefix,_q,p)=>prefix+JSON.stringify(pathToFileURL(resolve(dirname(source),p)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/feedback-read-adapter-')),generated=join(out,'check.mjs');writeFileSync(generated,code);writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sourceSha256:hashFile(source),edits,generated,generatedSha256:hashFile(generated)},null,2));await import(pathToFileURL(generated).href);
