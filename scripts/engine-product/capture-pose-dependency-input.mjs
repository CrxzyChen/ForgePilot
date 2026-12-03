/** Keep every original120 input/pixel assertion and observe actual cancellation. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const source=resolve('scripts/engine-product/capture-block128-promoted.mjs');let code=readFileSync(source,'utf8');
const changes=[];const patch=(a,b)=>{assert.equal(code.split(a).length,2,a);code=code.replace(a,()=>b);changes.push([a,b]);};
patch("'block128-production','ORDINARY120_PRODUCTION_BLOCK128_FULL_UPPER_BOUND'","'pose-dependency-input','ORDINARY120_POSE_DEPENDENCY_FULL_INPUT_PIXEL_AND_LIFETIME'");
const methodContract=resolve('docs/development/contracts/N08-POSE-DEPENDENCY-INPUT-BUILD-METHOD.json'),methods=JSON.parse(readFileSync(methodContract,'utf8')).methods;
const oldShape="assert.deepEqual(method.edits.map(r=>r.path.replaceAll('\\\\','/').split('/').at(-1)).sort(),['main.ts','main.tsx','workbench-runtime-store.ts']);";
const newShape="assert.deepEqual(method.edits.map(r=>r.path.replaceAll('\\\\','/').split('/').at(-1)).sort(),['controller-gpu-candidate.ts','main.ts','main.tsx','selected-animation-cadence.ts','selected-skin-output-pool.ts','webgl-controller-model-resource.ts','webgl3d-renderer.ts','workbench-runtime-store.ts']);";
const admit="assert.equal(method.edits.length,8);const expected="+JSON.stringify(methods)+"[method.path];assert(expected);assert.equal(hashFile(method.path),expected);";
patch("let code=readFileSync(source,'utf8');","let code=readFileSync(source,'utf8');\n"+
 `assert.equal(code.split('assert.equal(method.edits.length,3);').length,2);code=code.replace('assert.equal(method.edits.length,3);',${JSON.stringify(admit)});\n`+
 `assert.equal(code.split(${JSON.stringify(oldShape)}).length,2);code=code.replace(${JSON.stringify(oldShape)},${JSON.stringify(newShape)});\n`);
const extra=[
 ["state.coldPixel=await pixel('marker-cold');saveState();assert(match(state.coldPixel,0),'COLD_COMPOSED_MARKER_NOT_GOLD');","state.coldPixel=await pixel('marker-cold');saveState();assert(match(state.coldPixel,0),'COLD_COMPOSED_MARKER_NOT_GOLD');await evaluate('window.__n08CadenceBegin();window.__n08LeadBegin()');"],
 ["    state.finalRuntime=await command('runtime.read_state');","    state.poseLead=await evaluate('window.__n08LeadReport()');state.poseLeadCadence=await evaluate('window.__n08CadenceEnd()');assert.equal(state.poseLead.errors,0);assert.equal(state.poseLead.overflow,0);assert(state.poseLead.maxActive<=1);\n    state.finalRuntime=await command('runtime.read_state');"],
 ["state.audioClosed=await evaluate('window.__n08Audio()');","state.poseLeadAfterStop=await evaluate('window.__n08LeadLifetime()');assert.equal(state.poseLeadAfterStop.active,0);assert.equal(state.poseLeadAfterStop.errors,0);state.audioClosed=await evaluate('window.__n08Audio()');"],
];
patch("const anchor='const out=mkdtempSync';",`patches.push(...${JSON.stringify(extra)});\nconst anchor='const out=mkdtempSync';`);
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,p,_q,f)=>p+JSON.stringify(pathToFileURL(resolve(dirname(source),f)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/pose-dependency-input-adapter-')),generated=join(out,'capture.mjs');writeFileSync(generated,code);writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sha256:hashFile(source),changes,generated,generatedSha256:hashFile(generated)},null,2));await import(pathToFileURL(generated).href);
