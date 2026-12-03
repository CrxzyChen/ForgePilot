/** Additional settled-foreign-state coverage; original pending READ state remains failed. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,dirname,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const source=resolve('scripts/engine-product/check-gpu-output-raster-summary.mjs');let code=readFileSync(source,'utf8');const edits=[];
const replace=(before,after)=>{assert.equal(code.split(before).length,2,before);code=code.replace(before,after);edits.push({before,after});};
replace("'gpu-output-raster-summary','ACTUAL_INTEGER_FRAMEBUFFER_OUTPUT_VALIDATION_FEASIBILITY_NOT_PRODUCTION'","'gpu-output-raster-settled-state','FULL_NUMERIC_AND_STATE_ASSERTIONS_WITH_ALREADY_COMPLETED_FOREIGN_READ_STORAGE'");
replace('gpu-raster-summary-feasibility-','gpu-raster-settled-feasibility-');
replace('return{contents:text.replace(from,to)',`const marker="gl.bufferData(gl.ARRAY_BUFFER,128,gl.DYNAMIC_READ);gl.bindVertexArray(vao)";assert.equal(text.split(marker).length,2);text=text.replace(marker,"gl.bufferData(gl.ARRAY_BUFFER,128,gl.DYNAMIC_READ);await wait(new ControllerGpuCandidate(gl,'foreign-fixture-drain',{validateAndPublish:()=>true,cancel:()=>{}}),'foreign-fixture-drain');gl.bindVertexArray(vao)");return{contents:text.replace(from,to)`);
replace('[import.meta.filename,source,contract]',`[import.meta.filename,source,contract,${JSON.stringify(source)},${JSON.stringify(import.meta.filename)},${JSON.stringify(resolve('artifacts/engine-functional/N08/feedback-binding-controls/run-nOGfet/result.json'))}]`);
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,prefix,_q,p)=>prefix+JSON.stringify(pathToFileURL(resolve(dirname(source),p)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/gpu-raster-settled-adapter-')),generated=join(out,'check.mjs');writeFileSync(generated,code);writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sourceSha256:hashFile(source),scope:'External128B READ-buffer initialization fence completed BEFORE installing unchanged foreign object/indexed/generic/copy/pack/unpack/VAO/framebuffer states. Every original state/source-byte/numeric/lifecycle assertion retained. This does not fix or waive the pending-READ-buffer platform baseline failure; production remains unchanged.',edits,generated,generatedSha256:hashFile(generated)},null,2));await import(pathToFileURL(generated).href);
