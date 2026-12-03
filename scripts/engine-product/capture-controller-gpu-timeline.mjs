/** Preserve primary diagnostic failures together with authoritative runtime/query state. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const source=resolve('artifacts/engine-product/N08/fence-timeline-capture-adapter-ZYKafu/capture.mjs');
const priorPath=resolve('artifacts/engine-functional/N08/early-candidate-timeline/run-Tyd273/result.json'),prior=JSON.parse(readFileSync(priorPath,'utf8'));
assert.equal(prior.status,'FAIL');assert.deepEqual(prior.changedInputs,[]);assert.equal(hashFile(source),prior.hashes[source]);
const out=mkdtempSync(resolve('artifacts/engine-product/N08/controller-gpu-capture-adapter-'));
let code=readFileSync(source,'utf8');const edits=[];
function replace(before,after){assert.equal(code.split(before).length,2,before);code=code.replace(before,after);edits.push({before,after});}
const expression=`(()=>{const c=document.querySelector('.game-runtime-editor .engine-viewport-webgl'),t=window.__n08FenceTrace;let trace;if(t){if(t.report().gpu?.status!=='NOT_STARTED')t.end();trace=t.report();}return{tick:window.__n08Tick,runtimeStatus:window.__n08RuntimeStatus,canvas:c?{...c.dataset}:null,audio:window.__n08Audio?.(),resourceStatus:document.querySelector('.game-runtime-editor .engine-model-resource-status')?.textContent,trace}})()`;
replace("} catch (error) { state.status = 'FAIL';",` } catch (error) {
    try{state.diagnosticFailure=await evaluate(${JSON.stringify(expression)});}catch(observationError){state.failureObservationError=String(observationError);}
    try{state.failedRuntime=await command('runtime.read_state');}catch(runtimeError){state.failureRuntimeError=String(runtimeError);}
    state.status = 'FAIL';`);
replace('[process.argv[1],import.meta.filename,','[process.argv[1],import.meta.filename,'+[import.meta.filename,source,priorPath].map(p=>JSON.stringify(p)).join(',')+',');
const generated=join(out,'capture.mjs');writeFileSync(generated,code);
writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sourceSha256:hashFile(source),priorPath,priorSha256:hashFile(priorPath),edits,generated,generatedSha256:hashFile(generated)},null,2));
await import(pathToFileURL(generated).href);
