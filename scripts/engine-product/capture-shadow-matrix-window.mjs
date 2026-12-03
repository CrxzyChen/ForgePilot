import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const source=resolve('artifacts/engine-product/N08/runtime-control-capture-adapter-Xf9qG8/capture.mjs');
const priorPath=resolve('artifacts/engine-functional/N08/runtime-control-window/run-RajwKn/result.json'),prior=JSON.parse(readFileSync(priorPath,'utf8'));
assert.equal(prior.status,'PASS');assert.deepEqual(prior.failures,[]);assert.deepEqual(prior.changedInputs,[]);assert.equal(hashFile(source),prior.hashes[source]);
const contract=resolve('docs/development/contracts/N08-SHADOW-MATRIX-WINDOW.json');
const out=mkdtempSync(resolve('artifacts/engine-product/N08/shadow-matrix-capture-adapter-'));
let code=readFileSync(source,'utf8');const edits=[];
function replace(before,after){assert.equal(code.split(before).length,2,before);code=code.replace(before,after);edits.push({before,after});}
replace("'runtime-control-window','ORDINARY_TOOLBAR_MENU_CONTROL_AND_GPU_DIAGNOSTIC_NOT_QUALIFICATION'","'shadow-matrix-window','ORDINARY_PRIVATE_SHADOW_MATRIX_WORK_AND_GPU_DIAGNOSTIC_NOT_QUALIFICATION'");
replace('async function command(name, args = {}) {',`function validateShadowWork(work){assert.equal(work.version,'n08-shadow-matrices/1');for(const key of ['borrowed','copied'])assert(Number.isSafeInteger(work[key])&&work[key]>=0&&work[key]<=1e9);}
async function command(name, args = {}) {`);
replace('state.warmup={tick:state.warmupPaused.tick,drained:true};',`state.warmup={tick:state.warmupPaused.tick,drained:true};state.shadowBefore=await evaluate('window.__n08ShadowMatrices.report()');validateShadowWork(state.shadowBefore);assert(state.shadowBefore.borrowed>0);saveState();`);
replace("state.finalPaused=await command('runtime.read_state');",`state.finalPaused=await command('runtime.read_state');state.shadowAfter=await evaluate('window.__n08ShadowMatrices.report()');validateShadowWork(state.shadowAfter);state.shadowWork={borrowed:state.shadowAfter.borrowed-state.shadowBefore.borrowed,copied:state.shadowAfter.copied-state.shadowBefore.copied};assert(state.shadowWork.borrowed>0);assert.equal(state.shadowWork.copied,0);saveState();`);
replace("state.measurement={status:'TIMELINE_CAPTURED',", "state.measurement={status:'SHADOW_MATRIX_WORK_AND_TIMELINE_CAPTURED',shadowWork:state.shadowWork,");
replace('[process.argv[1],import.meta.filename,','[process.argv[1],import.meta.filename,'+[import.meta.filename,source,priorPath,contract,resolve('docs/development/contracts/N08-SHADOW-MATRIX-BORROW.json'),resolve('scripts/engine-product/prepare-shadow-matrix-window.mjs')].map(p=>JSON.stringify(p)).join(',')+',');
const generated=join(out,'capture.mjs');writeFileSync(generated,code);
writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sourceSha256:hashFile(source),priorPath,priorSha256:hashFile(priorPath),contract,contractSha256:hashFile(contract),edits,generated,generatedSha256:hashFile(generated)},null,2));
await import(pathToFileURL(generated).href);
