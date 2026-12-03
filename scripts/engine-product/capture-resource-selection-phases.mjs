/** Original120 input collection with bounded nested update diagnostics. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,dirname,join,basename} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const contract=resolve('docs/development/contracts/N08-RESOURCE-SELECTION-PHASES.json'),spec=JSON.parse(readFileSync(contract,'utf8'));
for(const[p,h]of Object.entries(spec.sourceHashes))assert.equal(hashFile(p),h,p);
const source=resolve('scripts/engine-product/capture-input-diagnostics-off.mjs');let code=readFileSync(source,'utf8');const edits=[];
function replace(a,b){assert.equal(code.split(a).length,2,a);code=code.replace(a,b);edits.push({before:a,after:b});}
const expected=['main.ts','main.tsx','workbench-runtime-store.ts',...spec.targets.map(t=>basename(t.path))].sort((a,b)=>a<b?-1:a>b?1:0);
replace('assert.equal(method.edits.length,3);','assert.equal(method.edits.length,'+expected.length+');');
replace("['main.ts','main.tsx','workbench-runtime-store.ts']",JSON.stringify(expected));
replace("'input-diagnostics-off','ORDINARY_INPUT_WITHOUT_OPTIONAL_STAGE_PROFILING_NARROW_UPPER_BOUND'","'resource-selection-phases','FULL120_RESOURCE_SELECTION_NESTED_WALL_DIAGNOSTIC'");
replace('state.optionalDiagnostics=await evaluate',"await evaluate('window.__n08ReactPhases.begin()');state.optionalDiagnostics=await evaluate");
replace("assert.equal(state.presentationInputTrace.overflow,0);}\",'');","assert.equal(state.presentationInputTrace.overflow,0);}\",\"if(index===119){state.reactUpdatePhases=await evaluate('window.__n08ReactPhases.end()');assert.equal(state.reactUpdatePhases.version,'n08-react-update-phases/1');assert(state.reactUpdatePhases.retired);}\");");
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,p,_q,f)=>p+JSON.stringify(pathToFileURL(resolve(dirname(source),f)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/resource-selection-capture-adapter-')),generated=join(out,'capture.mjs');writeFileSync(generated,code);
writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sourceSha256:hashFile(source),contract,contractSha256:hashFile(contract),edits,generated,generatedSha256:hashFile(generated)},null,2));await import(pathToFileURL(generated).href);
