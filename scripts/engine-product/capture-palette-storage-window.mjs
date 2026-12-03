import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const source=resolve('artifacts/engine-product/N08/runtime-control-capture-adapter-Xf9qG8/capture.mjs');
const priorPath=resolve('artifacts/engine-functional/N08/runtime-control-window/run-RajwKn/result.json'),prior=JSON.parse(readFileSync(priorPath,'utf8'));
assert.equal(prior.status,'PASS');assert.deepEqual(prior.failures,[]);assert.deepEqual(prior.changedInputs,[]);assert.equal(hashFile(source),prior.hashes[source]);
const contract=resolve('docs/development/contracts/N08-PALETTE-STORAGE-WINDOW.json');
const out=mkdtempSync(resolve('artifacts/engine-product/N08/palette-storage-capture-adapter-'));
let code=readFileSync(source,'utf8');const edits=[];
function replace(before,after){assert.equal(code.split(before).length,2,before);code=code.replace(before,after);edits.push({before,after});}
replace("'runtime-control-window','ORDINARY_TOOLBAR_MENU_CONTROL_AND_GPU_DIAGNOSTIC_NOT_QUALIFICATION'","'palette-storage-window','ORDINARY_FIXED_PALETTE_STORAGE_AND_GPU_DIAGNOSTIC_NOT_QUALIFICATION'");
replace('async function command(name, args = {}) {',`function validatePaletteWork(work){assert.equal(work.version,'n08-palette-storage-work/1');for(const key of ['storage','batch','direct']){assert(Number.isSafeInteger(work[key].calls)&&work[key].calls>=0&&work[key].calls<=1e9);assert(Number.isSafeInteger(work[key].bytes)&&work[key].bytes>=0);}}
async function command(name, args = {}) {`);
replace('state.warmup={tick:state.warmupPaused.tick,drained:true};',`state.warmup={tick:state.warmupPaused.tick,drained:true};state.paletteBefore=await evaluate('window.__n08PaletteStorage.report()');validatePaletteWork(state.paletteBefore);assert(state.paletteBefore.storage.calls>0);assert(state.paletteBefore.batch.calls>0);saveState();`);
replace("state.finalPaused=await command('runtime.read_state');",`state.finalPaused=await command('runtime.read_state');state.paletteAfter=await evaluate('window.__n08PaletteStorage.report()');validatePaletteWork(state.paletteAfter);state.paletteWork={};for(const key of ['storage','batch','direct']){state.paletteWork[key]={calls:state.paletteAfter[key].calls-state.paletteBefore[key].calls,bytes:state.paletteAfter[key].bytes-state.paletteBefore[key].bytes};assert(state.paletteWork[key].calls>=0&&state.paletteWork[key].bytes>=0);}assert.equal(state.paletteWork.storage.calls,0);assert.equal(state.paletteWork.storage.bytes,0);assert(state.paletteWork.batch.calls>0&&state.paletteWork.batch.bytes>0);saveState();`);
replace("state.measurement={status:'TIMELINE_CAPTURED',", "state.measurement={status:'PALETTE_WORK_AND_TIMELINE_CAPTURED',paletteWork:state.paletteWork,");
replace('[process.argv[1],import.meta.filename,','[process.argv[1],import.meta.filename,'+[import.meta.filename,source,priorPath,contract,resolve('docs/development/contracts/N08-PALETTE-STORAGE.json'),resolve('scripts/engine-product/prepare-palette-storage-window.mjs')].map(p=>JSON.stringify(p)).join(',')+',');
const generated=join(out,'capture.mjs');writeFileSync(generated,code);
writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sourceSha256:hashFile(source),priorPath,priorSha256:hashFile(priorPath),contract,contractSha256:hashFile(contract),edits,generated,generatedSha256:hashFile(generated)},null,2));
await import(pathToFileURL(generated).href);
