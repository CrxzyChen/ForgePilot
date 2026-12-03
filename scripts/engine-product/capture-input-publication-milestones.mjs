import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,dirname,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const source=resolve('scripts/engine-product/capture-input-diagnostics-off.mjs');let code=readFileSync(source,'utf8');const edits=[];
function replace(a,b){assert.equal(code.split(a).length,2,a);code=code.replace(a,b);edits.push({before:a,after:b});}
replace('assert.equal(method.edits.length,3);','assert.equal(method.edits.length,5);');
replace("['main.ts','main.tsx','workbench-runtime-store.ts']","['EngineViewport.tsx','main.ts','main.tsx','webgl3d-renderer.ts','workbench-runtime-store.ts']");
replace("'input-diagnostics-off','ORDINARY_INPUT_WITHOUT_OPTIONAL_STAGE_PROFILING_NARROW_UPPER_BOUND'","'input-publication-milestones','ALL120_SCALAR_MILESTONES_NOT_PERFORMANCE_QUALIFICATION'");
replace('state.optionalDiagnostics=await evaluate',`await evaluate('window.__n08Milestones.begin(document.querySelector(".game-runtime-editor .engine-viewport-webgl"))');state.optionalDiagnostics=await evaluate`);
replace("assert.equal(state.presentationInputTrace.overflow,0);}\",'');","assert.equal(state.presentationInputTrace.overflow,0);}\",\"if(index===119){state.publicationMilestones=await evaluate('window.__n08Milestones.end()');assert.equal(state.publicationMilestones.version,'n08-input-publication-milestones/1');assert.equal(state.publicationMilestones.overflow,0);assert.equal(state.publicationMilestones.invalid,0);assert(state.publicationMilestones.retired);}\");");
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,p,_q,f)=>p+JSON.stringify(pathToFileURL(resolve(dirname(source),f)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/input-milestones-capture-adapter-')),generated=join(out,'capture.mjs');writeFileSync(generated,code);
writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sourceSha256:hashFile(source),adapter:import.meta.filename,adapterSha256:hashFile(import.meta.filename),edits,generated,generatedSha256:hashFile(generated)},null,2));
await import(pathToFileURL(generated).href);
