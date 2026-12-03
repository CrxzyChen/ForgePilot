import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,dirname,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const source=resolve('scripts/engine-product/capture-input-diagnostics-off.mjs');let code=readFileSync(source,'utf8');const edits=[];
function replace(a,b){assert.equal(code.split(a).length,2,a);code=code.replace(a,b);edits.push({before:a,after:b});}
replace('assert.equal(method.edits.length,3);','assert.equal(method.edits.length,4);');
replace("['main.ts','main.tsx','workbench-runtime-store.ts']","['main.ts','main.tsx','studio-presentation-numeric-cache.ts','workbench-runtime-store.ts']");
replace("'input-diagnostics-off','ORDINARY_INPUT_WITHOUT_OPTIONAL_STAGE_PROFILING_NARROW_UPPER_BOUND'","'frustum-product-census','EXACT_PER_FRAME_PROJECTION_MODEL_MISS_IDENTITY_COUNTS'");
replace('state.optionalDiagnostics=await evaluate',"await evaluate('window.__n08ProductCensus.start()');state.optionalDiagnostics=await evaluate");
replace("assert.equal(state.presentationInputTrace.overflow,0);}\",'');","assert.equal(state.presentationInputTrace.overflow,0);}\",\"if(index===119){state.productCensus=await evaluate('window.__n08ProductCensus.end()');assert.equal(state.productCensus.version,'n08-frustum-product-census/1');assert.equal(state.productCensus.overflow,0);assert.equal(state.productCensus.misses,state.productCensus.unique+state.productCensus.repeated);assert(state.productCensus.retired);}\");");
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,p,_q,f)=>p+JSON.stringify(pathToFileURL(resolve(dirname(source),f)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/react-phase-capture-adapter-')),generated=join(out,'capture.mjs');writeFileSync(generated,code);
writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sourceSha256:hashFile(source),adapter:import.meta.filename,adapterSha256:hashFile(import.meta.filename),edits,generated,generatedSha256:hashFile(generated)},null,2));
await import(pathToFileURL(generated).href);
