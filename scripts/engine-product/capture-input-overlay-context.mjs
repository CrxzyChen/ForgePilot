import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const gatePath=resolve('artifacts/engine-functional/N08/input-parallel-observer/run-gTGb40/result.json'),gate=JSON.parse(readFileSync(gatePath,'utf8'));
const source=Object.keys(gate.hashes).find(p=>p.includes('input-parallel-capture-adapter-')&&p.endsWith('capture.mjs'));assert(source);assert.equal(hashFile(source),gate.hashes[source]);const contract=resolve('docs/development/contracts/N08-LOW-LATENCY-OVERLAY-CONTEXT.json');let code=readFileSync(source,'utf8');const edits=[];
function replace(before,after){assert.equal(code.split(before).length,2,before);code=code.replace(before,after);edits.push({before,after});}
replace("'input-parallel-observer','ORDINARY_INPUT_COMPOSED_PIXEL_PARALLEL_READS_NOT_PHYSICAL_QUALIFICATION'","'input-overlay-context','ORDINARY_INPUT_BOTH_CONTEXT_HINTS_COMPOSED_PIXEL_NOT_PHYSICAL_QUALIFICATION'");
replace("state.inputRendererTimes=[];await evaluate('window.__n08FenceTrace.begin()');",`state.inputRendererTimes=[];state.webglContext=await evaluate('document.querySelector(".game-runtime-editor .engine-viewport-webgl").getContext("webgl2").getContextAttributes()');state.overlayContext=await evaluate('document.querySelector(".game-runtime-editor .engine-viewport-overlay").getContext("2d").getContextAttributes()');await evaluate('window.__n08FenceTrace.begin()');`);
replace('[process.argv[1],import.meta.filename,','[process.argv[1],import.meta.filename,'+[import.meta.filename,source,gatePath,contract].map(p=>JSON.stringify(p)).join(',')+',');
const out=mkdtempSync(resolve('artifacts/engine-product/N08/input-overlay-context-adapter-')),generated=join(out,'capture.mjs');writeFileSync(generated,code);writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sourceSha256:hashFile(source),contract,contractSha256:hashFile(contract),edits,generated,generatedSha256:hashFile(generated)},null,2));await import(pathToFileURL(generated).href);
