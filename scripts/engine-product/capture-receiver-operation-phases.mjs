/** Original full120 input assertions with explicitly enabled receiver scopes. */
import assert from 'node:assert/strict';import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,dirname,join} from 'node:path';import {pathToFileURL} from 'node:url';import {hashFile} from '../engine/evidence.ts';
const source=resolve('scripts/engine-product/capture-input-diagnostics-off.mjs'),contract=resolve('docs/development/contracts/N08-RECEIVER-OPERATION-PHASES.json');let code=readFileSync(source,'utf8');const edits=[];
function replace(before,after){assert.equal(code.split(before).length,2,before);code=code.replace(before,after);edits.push({before,after});}
replace('assert.equal(method.edits.length,3);','assert.equal(method.edits.length,64);assert.equal(new Set(method.edits.map(r=>JSON.stringify([r.path,r.before,r.after]))).size,17);');
replace("assert.deepEqual(method.edits.map(r=>r.path.replaceAll('\\\\','/').split('/').at(-1)).sort(),['main.ts','main.tsx','workbench-runtime-store.ts']);","assert.deepEqual([...new Set(method.edits.map(r=>r.path.replaceAll('\\\\','/').split('/').at(-1)))].sort(),['main.ts','main.tsx','native-controller-render.ts','native-runtime-publication.ts','runtime-publication-port.ts','runtime-publication-subscription.ts','workbench-runtime-store.ts']);");
replace("'input-diagnostics-off','ORDINARY_INPUT_WITHOUT_OPTIONAL_STAGE_PROFILING_NARROW_UPPER_BOUND'","'receiver-operation-phases','FULL120_RECEIVER_OPERATION_SCOPES_DIAGNOSTIC'");
const anchor="const out=mkdtempSync(resolve('artifacts/engine-product/N08/input-diagnostics-off-adapter-'))";
const patches=[
 ["    const count=state.inputMode==='manual'?4:120;","    await evaluate('window.__n08ReceiverPhases.start()');\n    const count=state.inputMode==='manual'?4:120;"],
 ["    if(state.inputMode==='continuous')await command('runtime.pause');","    state.receiverPhases=await evaluate('window.__n08ReceiverPhases.stop()');assert(state.receiverPhases.rows.length>0&&state.receiverPhases.rows.length<=8192&&!state.receiverPhases.active);const phasePath=join(out,'receiver-phases.json');writeFileSync(phasePath,JSON.stringify(state.receiverPhases,null,2));artifacts.push(phasePath);\n    if(state.inputMode==='continuous')await command('runtime.pause');"],
 ["state.optionalStageReports='NOT_ENABLED'","state.optionalStageReports='RECEIVER_PHASES_ONLY'"],
 ['[process.argv[1],import.meta.filename,','[process.argv[1],import.meta.filename,'+JSON.stringify(contract)+','],
];
replace(anchor,patches.map(([a,b])=>'replace('+JSON.stringify(a)+','+JSON.stringify(b)+');').join('\n')+'\n'+anchor);
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,p,_q,f)=>p+JSON.stringify(pathToFileURL(resolve(dirname(source),f)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/receiver-operation-capture-')),generated=join(out,'capture.mjs');writeFileSync(generated,code);writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sourceSha256:hashFile(source),contract,edits,patches,generated,generatedSha256:hashFile(generated)},null,2));await import(pathToFileURL(generated).href);
