import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const source=resolve('scripts/engine-product/capture-cadence-phases.mjs');let code=readFileSync(source,'utf8');
const patches=[
 ["'cadence-phases-window'","'pose-dependency-stages-diagnostic'"],
 ["await evaluate('window.__n08CadenceBegin()');", "await evaluate('window.__n08CadenceBegin();window.__n08LeadBegin()');"],
 ['assert.equal(state.cadencePhases.frames.length,602);',"assert.equal(state.cadencePhases.frames.length,602);state.poseLead=await evaluate('window.__n08LeadReport()');assert.equal(state.poseLead.errors,0);assert.equal(state.poseLead.overflow,0);assert(state.poseLead.maxActive<=1);"],
 ['// Patches are appended',`insertion.push(["state.audioClosed = await evaluate('window.__n08Audio()');","state.poseLeadAfterStop=await evaluate('window.__n08LeadLifetime()');assert.equal(state.poseLeadAfterStop.active,0);assert.equal(state.poseLeadAfterStop.errors,0);state.audioClosed = await evaluate('window.__n08Audio()');"]);\n// Patches are appended`],
 ['N08/cadence-phases-capture-','N08/pose-dependency-stages-capture-'],
];
for(const[a,b]of patches){assert.equal(code.split(a).length,2,a);code=code.replace(a,()=>b);}
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,p,_q,f)=>p+JSON.stringify(pathToFileURL(resolve(dirname(source),f)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/pose-dependency-stages-capture-adapter-')),generated=join(out,'capture.mjs');writeFileSync(generated,code);writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sha256:hashFile(source),patches,generated,generatedSha256:hashFile(generated)},null,2));await import(pathToFileURL(generated).href);
