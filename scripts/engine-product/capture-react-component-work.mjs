/** Original120 inputs plus bounded component and DOM work diagnostics. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,dirname,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const source=resolve('scripts/engine-product/capture-input-diagnostics-off.mjs');
let code=readFileSync(source,'utf8');const edits=[];
function replace(a,b){assert.equal(code.split(a).length,2,a);code=code.replace(a,b);edits.push({before:a,after:b});}
replace('assert.equal(method.edits.length,3);','assert.equal(method.edits.length,8);');
replace("['main.ts','main.tsx','workbench-runtime-store.ts']","['EngineViewport.tsx','PlayerDiagnosticPanel.tsx','Workbench.tsx','WorkbenchRuntimeDetails.tsx','WorkbenchRuntimeView.tsx','main.ts','main.tsx','workbench-runtime-store.ts']");
replace("'input-diagnostics-off','ORDINARY_INPUT_WITHOUT_OPTIONAL_STAGE_PROFILING_NARROW_UPPER_BOUND'","'react-component-work','FULL120_COMPONENT_BODIES_AND_DOM_MUTATIONS_DIAGNOSTIC'");
replace('state.optionalDiagnostics=await evaluate',"await evaluate('window.__n08ReactWork.begin()');state.optionalDiagnostics=await evaluate");
replace("assert.equal(state.presentationInputTrace.overflow,0);}\",'');","assert.equal(state.presentationInputTrace.overflow,0);}\",\"if(index===119){state.reactWork=await evaluate('window.__n08ReactWork.end()');assert.equal(state.reactWork.version,'n08-react-component-work/1');assert.equal(state.reactWork.overflow,0);assert(state.reactWork.retired);}\");");
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,p,_q,f)=>p+JSON.stringify(pathToFileURL(resolve(dirname(source),f)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/react-component-capture-adapter-')),generated=join(out,'capture.mjs');writeFileSync(generated,code);
writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sourceSha256:hashFile(source),adapter:import.meta.filename,adapterSha256:hashFile(import.meta.filename),edits,generated,generatedSha256:hashFile(generated)},null,2));
await import(pathToFileURL(generated).href);
