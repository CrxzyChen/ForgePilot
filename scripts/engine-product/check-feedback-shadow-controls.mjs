/** Test whether pending Chromium READ-buffer shadow work is the foreign-state trigger. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,dirname,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const source=resolve('scripts/engine-product/check-feedback-device-baseline.mjs');let code=readFileSync(source,'utf8');const edits=[];
const replace=(before,after)=>{assert.equal(code.split(before).length,2,before);code=code.replace(before,after);edits.push({before,after});};
replace("['none','bound','held-unbound','detached','linked-program','initialized']","['bound','draw-hint','cpu-filled','pre-read']");
replace("'artifacts/engine-product/N08/feedback-device-baseline-'","'artifacts/engine-product/N08/feedback-shadow-controls-'");
replace("'feedback-device-baseline','NO_ENGINE_OR_SUMMARY_CODE_INACTIVE_FOREIGN_TF_FENCE_DEVICE_BASELINE'","'feedback-shadow-controls','NO_ENGINE_FOREIGN_READ_BUFFER_ALLOCATION_AND_SHADOW_CONTROLS'");
replace('gl.bufferData(gl.ARRAY_BUFFER,128,gl.DYNAMIC_READ);',"gl.bufferData(gl.ARRAY_BUFFER,mode==='cpu-filled'?new Uint8Array(128):128,mode==='draw-hint'?gl.DYNAMIC_DRAW:gl.DYNAMIC_READ);if(mode==='pre-read'){gl.getBufferSubData(gl.ARRAY_BUFFER,0,new Uint8Array(128));}");
replace('[import.meta.filename,resolve(',`[import.meta.filename,${JSON.stringify(import.meta.filename)},${JSON.stringify(source)},resolve(`);
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,prefix,_q,p)=>prefix+JSON.stringify(pathToFileURL(resolve(dirname(source),p)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/feedback-shadow-adapter-')),generated=join(out,'check.mjs');writeFileSync(generated,code);writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sourceSha256:hashFile(source),edits,generated,generatedSha256:hashFile(generated)},null,2));await import(pathToFileURL(generated).href);
