import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const gatePath=resolve('artifacts/engine-functional/N08/input-presentation-trace/run-EEJqnm/result.json'),gate=JSON.parse(readFileSync(gatePath,'utf8'));
const source=Object.keys(gate.hashes).find(p=>p.includes('input-presentation-capture-adapter-')&&p.endsWith('capture.mjs'));assert(source);assert.equal(hashFile(source),gate.hashes[source]);const contract=resolve('docs/development/contracts/N08-INPUT-PARALLEL-OBSERVATION.json');let code=readFileSync(source,'utf8');const edits=[];
function replace(before,after){assert.equal(code.split(before).length,2,before);code=code.replace(before,after);edits.push({before,after});}
replace("'input-presentation-trace','ORDINARY_INPUT_PRESENTATION_TRACE_COMPOSED_PIXEL_NOT_PHYSICAL_QUALIFICATION'","'input-parallel-observer','ORDINARY_INPUT_COMPOSED_PIXEL_PARALLEL_READS_NOT_PHYSICAL_QUALIFICATION'");
replace("const sample=await pixel('input-'+index+'-attempt-'+attempt);row.attempts.push(sample);", "const [sample,runtimeStatus]=await Promise.all([pixel('input-'+index+'-attempt-'+attempt),evaluate('window.__n08RuntimeStatus')]);row.attempts.push(sample);assert.equal(runtimeStatus,state.inputMode==='manual'?'paused':'running','INPUT_RUNTIME_STOPPED');");
replace("const status=await evaluate('window.__n08RuntimeStatus');assert.equal(status,state.inputMode==='manual'?'paused':'running','INPUT_RUNTIME_STOPPED');await delay(2);",'await delay(2);');
replace('[process.argv[1],import.meta.filename,','[process.argv[1],import.meta.filename,'+[import.meta.filename,source,gatePath,contract].map(p=>JSON.stringify(p)).join(',')+',');
const out=mkdtempSync(resolve('artifacts/engine-product/N08/input-parallel-capture-adapter-')),generated=join(out,'capture.mjs');writeFileSync(generated,code);writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sourceSha256:hashFile(source),contract,contractSha256:hashFile(contract),edits,generated,generatedSha256:hashFile(generated)},null,2));await import(pathToFileURL(generated).href);
