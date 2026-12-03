import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const gatePath=resolve('artifacts/engine-functional/N08/input-game-picking/run-a7lYZv/result.json');
const gate=JSON.parse(readFileSync(gatePath,'utf8'));
const source=Object.keys(gate.hashes).find(p=>p.includes('input-game-picking-adapter-')&&p.endsWith('capture.mjs'));
assert(source);assert.equal(hashFile(source),gate.hashes[source]);
const contract=resolve('docs/development/contracts/N08-INPUT-TAIL-TRACE.json');
let code=readFileSync(source,'utf8');const edits=[];
function replace(before,after){assert.equal(code.split(before).length,2,before);code=code.replace(before,after);edits.push({before,after});}
replace("'input-game-picking','ORDINARY_GAME_INPUT_WITHOUT_UNUSED_EDITOR_PICKING_NOT_PHYSICAL_QUALIFICATION'","'input-tail-trace','ALL120_INPUT_STAGE_DIAGNOSTIC_NOT_PERFORMANCE_QUALIFICATION'");
replace('if(index===19){state.presentationInputTrace=', 'if(index===119){state.presentationInputTrace=');
replace('[process.argv[1],import.meta.filename,','[process.argv[1],import.meta.filename,'+[import.meta.filename,source,gatePath,contract].map(p=>JSON.stringify(p)).join(',')+',');
const out=mkdtempSync(resolve('artifacts/engine-product/N08/input-tail-trace-adapter-')),generated=join(out,'capture.mjs');
writeFileSync(generated,code);
writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sourceSha256:hashFile(source),contract,contractSha256:hashFile(contract),edits,generated,generatedSha256:hashFile(generated)},null,2));
await import(pathToFileURL(generated).href);
