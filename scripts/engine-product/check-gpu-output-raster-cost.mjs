/** Separate normal-state cost experiment. Does not replace the failed state gate. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,dirname,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const source=resolve('scripts/engine-product/check-gpu-output-raster-summary.mjs');
const failure=resolve('artifacts/engine-functional/N08/gpu-summary-feedback-control/run-zbzTGh/result.json');
let code=readFileSync(source,'utf8');const edits=[];
const replace=(before,after)=>{assert.equal(code.split(before).length,2,before);code=code.replace(before,after);edits.push({before,after});};
replace("'gpu-output-raster-summary','ACTUAL_INTEGER_FRAMEBUFFER_OUTPUT_VALIDATION_FEASIBILITY_NOT_PRODUCTION'","'gpu-output-raster-cost','NORMAL_STATE_NUMERIC_AND_COST_ONLY_FOREIGN_STATE_GATE_STILL_FAILED'");
replace("gpu-raster-summary-feasibility-","gpu-raster-cost-feasibility-");
replace("return{contents:text.replace(from,to)",`const begin=text.indexOf('// Deliberately populate unrelated GL state'),end=text.indexOf('// The ordinary skinning shader',begin);assert(begin>0&&end>begin);text=text.slice(0,begin)+text.slice(end);assert(text.includes('foreignStateRestored:true'));text=text.replace('foreignStateRestored:true','foreignStateRestored:false');return{contents:text.replace(from,to)`);
replace('[import.meta.filename,source,contract]',`[import.meta.filename,source,contract,${JSON.stringify(source)},${JSON.stringify(import.meta.filename)},${JSON.stringify(failure)}]`);
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,prefix,_q,p)=>prefix+JSON.stringify(pathToFileURL(resolve(dirname(source),p)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/gpu-raster-cost-adapter-')),generated=join(out,'check.mjs');
writeFileSync(generated,code);writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sourceSha256:hashFile(source),failure,failureSha256:hashFile(failure),scope:'ONLY_NORMAL_STATE_COST: original foreign-state failure is retained, never production qualification; numeric assertions and original paired actual-skinning measurements unchanged.',edits,generated,generatedSha256:hashFile(generated)},null,2));
await import(pathToFileURL(generated).href);
