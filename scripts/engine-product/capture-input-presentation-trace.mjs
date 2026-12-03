import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const gatePath=resolve('artifacts/engine-functional/N08/input-capture-page/run-N7E2PX/result.json'),gate=JSON.parse(readFileSync(gatePath,'utf8'));
const source=Object.keys(gate.hashes).find(p=>p.includes('input-page-capture-adapter-')&&p.endsWith('capture.mjs'));assert(source);assert.equal(hashFile(source),gate.hashes[source]);const contract=resolve('docs/development/contracts/N08-INPUT-PRESENTATION-TRACE.json');let code=readFileSync(source,'utf8');const edits=[];
function replace(before,after){assert.equal(code.split(before).length,2,before);code=code.replace(before,after);edits.push({before,after});}
replace("'input-capture-page','WORKBENCH_INPUT_COMPOSITED_PAGE_PIXEL_NOT_PHYSICAL_QUALIFICATION'","'input-presentation-trace','ORDINARY_INPUT_PRESENTATION_TRACE_COMPOSED_PIXEL_NOT_PHYSICAL_QUALIFICATION'");
replace("const result=await evaluate('window.aiGameStudio.workspace.runtimeInput('+JSON.stringify(args)+','+JSON.stringify(inputIdentity)+')');",`const measured=await evaluate('(async()=>{const started=performance.now();const result=await window.aiGameStudio.workspace.runtimeInput('+JSON.stringify(args)+','+JSON.stringify(inputIdentity)+');return{started,ended:performance.now(),result};})()');
  state.inputRendererTimes.push({started:measured.started,ended:measured.ended,tick:measured.result.value?.tick});const result=measured.result;`);
replace("    const count=state.inputMode==='manual'?4:120;","    state.inputRendererTimes=[];await evaluate('window.__n08FenceTrace.begin()');\n    const count=state.inputMode==='manual'?4:120;");
replace("assert.equal(row.after.resourceError,null);saveState();", "assert.equal(row.after.resourceError,null);if(index===19){state.presentationInputTrace=await evaluate('(()=>{window.__n08FenceTrace.end();return window.__n08FenceTrace.report();})()');assert.equal(state.presentationInputTrace.overflow,0);}saveState();");
replace('    try{state.diagnosticFailure=', '    mainCdp?.close();mainCdp=undefined;\n    try{state.diagnosticFailure=');
replace('[process.argv[1],import.meta.filename,','[process.argv[1],import.meta.filename,'+[import.meta.filename,source,gatePath,contract].map(p=>JSON.stringify(p)).join(',')+',');
const out=mkdtempSync(resolve('artifacts/engine-product/N08/input-presentation-capture-adapter-')),generated=join(out,'capture.mjs');writeFileSync(generated,code);writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sourceSha256:hashFile(source),contract,contractSha256:hashFile(contract),edits,generated,generatedSha256:hashFile(generated)},null,2));await import(pathToFileURL(generated).href);
