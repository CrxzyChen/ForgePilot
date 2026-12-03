import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const source=resolve('scripts/engine-product/capture-input-publication-milestones.mjs');let code=readFileSync(source,'utf8');const edits=[];
function replace(a,b){assert.equal(code.split(a).length,2,a);code=code.replace(a,b);edits.push({before:a,after:b});}
replace('method.edits.length,5','method.edits.length,11');

replace("'main.tsx','webgl3d-renderer.ts'","'main.tsx','runtime-control-service.ts','webgl3d-renderer.ts'");
replace("'input-publication-milestones','ALL120_SCALAR_MILESTONES_NOT_PERFORMANCE_QUALIFICATION'","'input-host-milestones','ALL120_HOST_AND_RENDERER_MILESTONES_NOT_PERFORMANCE_QUALIFICATION'");
const before="assert.deepEqual(state.retirement.alive, []); assert(!state.logOverflow); normal = true; state.status = 'PASS'; saveState();";
const after="assert.deepEqual(state.retirement.alive, []); assert(!state.logOverflow);const hostStagesPath=join(out,'input-host-stages.json');assert(existsSync(hostStagesPath));state.hostInputStages=read(hostStagesPath);assert.equal(state.hostInputStages.identity,'n08-input-host-stages/1');assert.equal(state.hostInputStages.overflow,0);assert.equal(state.hostInputStages.rows.length,720);assert.equal(state.hostInputStages.pid,read(join(out,'startup.json')).pid);assert.equal(state.hostInputStages.threadId,0);artifacts.push(hostStagesPath);normal = true; state.status = 'PASS'; saveState();";
const anchor='code=code.replace(/(^import';assert.equal(code.split(anchor).length,2);
const innerAnchor="const out=mkdtempSync(resolve('artifacts/engine-product/N08/input-diagnostics-off-adapter-'))";
const assertion='replace('+JSON.stringify(before)+','+JSON.stringify(after)+');\n'+innerAnchor;
code=code.replace(anchor,'replace(\'method.edits.map(r=>\',"[...new Map(method.edits.map(r=>[JSON.stringify(r),r])).values()].map(r=>");\n'+'replace('+JSON.stringify(innerAnchor)+','+JSON.stringify(assertion)+');\n'+anchor);
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,p,_q,f)=>p+JSON.stringify(pathToFileURL(resolve(dirname(source),f)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/input-host-milestones-capture-adapter-')),generated=join(out,'capture.mjs');writeFileSync(generated,code);
writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sourceSha256:hashFile(source),adapter:import.meta.filename,adapterSha256:hashFile(import.meta.filename),edits,hostRetirementAssertion:{before,after},generated,generatedSha256:hashFile(generated)},null,2));
await import(pathToFileURL(generated).href);
