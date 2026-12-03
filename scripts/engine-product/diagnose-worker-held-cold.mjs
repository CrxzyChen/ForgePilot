/** Read-only cold-entry capture; intentionally never opens a timing window. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const source=resolve('scripts/engine-product/capture-worker-held-profile.mjs');let code=readFileSync(source,'utf8');
const original="const marker='const anchor=';";assert.equal(code.split(original).length,2);
const patch=["assert(modelReady,'ENGINE_PROFILE_COLD_RENDER_NOT_READY');", `state.coldDiagnostic=await evaluate('(()=>{const v=document.querySelector(".game-runtime-editor > .engine-viewport"),c=v?.querySelector(".engine-viewport-webgl");return{lifetimes:window.__n08WorkerLifetimes(),picture:window.__n08ViewportWorkerPicture(),viewport:v?{...v.dataset}:null,canvas:c?{...c.dataset,width:c.width,height:c.height}:null,status:v?.querySelector(".engine-model-resource-status")?.textContent??null}})()');state.coldDiagnostic.ready=modelReady;saveState();throw Error('COLD_DIAGNOSTIC_COMPLETE_NO_TIMING');`];
code=code.replace(original,()=>`patches.push(${JSON.stringify(patch)});\n${original}`);
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,p,_q,f)=>p+JSON.stringify(pathToFileURL(resolve(dirname(source),f)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/worker-held-cold-diagnostic-')),generated=join(out,'capture.mjs');writeFileSync(generated,code);writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sha256:hashFile(source),patch,generated,sha256Generated:hashFile(generated)},null,2));await import(pathToFileURL(generated).href);
