/** Original assertions unchanged; add failure location and new framebuffer tracking. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,dirname,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const source=resolve('scripts/engine-product/check-instanced-output.mjs');let code=readFileSync(source,'utf8');const edits=[];
const replace=(before,after)=>{assert.equal(code.split(before).length,2,before);code=code.replace(before,after);edits.push({before,after});};
replace("check(partialFields===256*1535*16", "for(const lease of partialLeases){const previous=gl.getParameter(gl.COPY_READ_BUFFER_BINDING);try{gl.bindBuffer(gl.COPY_READ_BUFFER,lease.buffer);check(gl.getBufferParameter(gl.COPY_READ_BUFFER,gl.BUFFER_USAGE)===gl.DYNAMIC_READ,'Capacity fallback must keep READ');}finally{gl.bindBuffer(gl.COPY_READ_BUFFER,previous);}}check(partialPool.report().residentCertificateGpuBytes===0,'Oversized candidate allocated proof');check(partialFields===256*1535*16");
replace('rangeBefore.residentGpuPayloadBytes-1','rangeBefore.residentGpuPayloadBytes-(rangeBefore.residentCertificateGpuBytes??0)-1');
replace("replace('owned.delete(v);return d(v)'",`replace("check(error,'Expected rejection')","check(error,'Expected rejection '+String(fn))");\nreplace("'Program','Shader','Sync']","'Program','Shader','Sync','Framebuffer']");\nreplace('owned.delete(v);return d(v)'`);
replace("'controller-instanced-output','ACTUAL_RANGE_OUTPUTS_FULL_VALIDATION_AND_OWNERSHIP_NOT_INPUT_QUALIFICATION'","'morph-ordinary-original-pool','ORIGINAL_RANGE_OUTPUT_ASSERTIONS_WITH_MORPH_CERTIFICATE_AND_FRAMEBUFFER_OWNERSHIP'");
replace('[import.meta.filename,source,contract,spec.originalAsyncTest.snapshot]',`[import.meta.filename,source,contract,spec.originalAsyncTest.snapshot,${JSON.stringify(source)},${JSON.stringify(import.meta.filename)}]`);
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,prefix,_q,p)=>prefix+JSON.stringify(pathToFileURL(resolve(dirname(source),p)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/gpu-morph-original-pool-adapter-')),generated=join(out,'check.mjs');writeFileSync(generated,code);writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sourceSha256:hashFile(source),edits,generated,generatedSha256:hashFile(generated)},null,2));await import(pathToFileURL(generated).href);
