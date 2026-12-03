import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const source=resolve('artifacts/engine-product/N08/bounds-version-capture-adapter-AhVTbx/capture.mjs'),priorPath=resolve('artifacts/engine-functional/N08/bounds-version-window/run-5cLDwR/result.json');
const prior=JSON.parse(readFileSync(priorPath,'utf8'));assert.equal(prior.status,'FAIL');assert.equal(hashFile(source),prior.hashes[source]);assert.deepEqual(prior.changedInputs,[]);
let code=readFileSync(source,'utf8');const edits=[];
function replace(before,after){assert.equal(code.split(before).length,2,before);code=code.replace(before,after);edits.push({before,after});}
replace("'bounds-version-window','ORDINARY_PRIVATE_BOUNDS_VERSION_WORK_AND_GPU_DIAGNOSTIC_NOT_QUALIFICATION'","'cold-schedule-stages','ORDINARY_COLD_SCHEDULE_STAGES_OVERLOADS_RETAINED'");
const contract=resolve('docs/development/contracts/N08-COLD-SCHEDULE-STAGES.json');
replace('[process.argv[1],import.meta.filename,','[process.argv[1],import.meta.filename,'+[import.meta.filename,source,priorPath,contract,resolve('scripts/engine-product/prepare-cold-schedule-stages.mjs')].map(p=>JSON.stringify(p)).join(',')+',');
const out=mkdtempSync(resolve('artifacts/engine-product/N08/cold-schedule-capture-adapter-')),generated=join(out,'capture.mjs');writeFileSync(generated,code);
writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sourceSha256:hashFile(source),contract,contractSha256:hashFile(contract),edits,generated,generatedSha256:hashFile(generated)},null,2));
await import(pathToFileURL(generated).href);
