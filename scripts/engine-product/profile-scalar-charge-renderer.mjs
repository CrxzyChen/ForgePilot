/** Bind the existing renderer sampler to explicit current ordinary evidence. */
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,writeFileSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
assert.equal(process.argv.length,5,'Expected prepared.json, failed window gate, generated collector');
const receipt=resolve(process.argv[3]),collector=resolve(process.argv[4]);
const source=resolve('scripts/engine-product/profile-studio-engine-renderer.mjs');
const contract=resolve('docs/development/contracts/N08-SCALAR-CHARGE-RENDERER-CPU.json');
const out=mkdtempSync(resolve('artifacts/engine-product/N08/scalar-charge-renderer-adapter-'));
let code=readFileSync(source,'utf8');
function replace(before,after){assert.equal(code.split(before).length,2,before);code=code.replace(before,after);}
replace("resolve('artifacts/engine-product/N08/engine-profile-collector-ocgUNJ/capture.mjs')",JSON.stringify(collector));
replace("resolve('artifacts/engine-functional/N08/studio-engine-profile-window/run-fTP9TR/result.json')",JSON.stringify(receipt));
replace("resolve('docs/development/contracts/N08-ENGINE-PROFILE-CURRENT-RENDERER.json')",JSON.stringify(contract));
const graphics="(()=>{const canvas=document.querySelector('.game-runtime-editor > .engine-viewport .engine-viewport-webgl'),gl=canvas?.getContext('webgl2');if(!gl)return{status:'UNAVAILABLE'};const debug=gl.getExtension('WEBGL_debug_renderer_info');return{status:'MEASURED',vendor:gl.getParameter(gl.VENDOR),renderer:gl.getParameter(gl.RENDERER),version:gl.getParameter(gl.VERSION),shadingLanguage:gl.getParameter(gl.SHADING_LANGUAGE_VERSION),unmaskedVendor:debug?gl.getParameter(debug.UNMASKED_VENDOR_WEBGL):null,unmaskedRenderer:debug?gl.getParameter(debug.UNMASKED_RENDERER_WEBGL):null,lost:gl.isContextLost(),backing:[gl.drawingBufferWidth,gl.drawingBufferHeight]};})()";
replace("await cdp.call('Profiler.enable');",`state.actualGraphics=await evaluate(${JSON.stringify(graphics)});await cdp.call('Profiler.enable');`);
replace('const generated=join(out,',`code=code.replace('[process.argv[1],import.meta.filename,','[process.argv[1],import.meta.filename,'+${JSON.stringify([source,import.meta.filename].map(p=>JSON.stringify(p)).join(',')+',')});
const generated=join(out,`);
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,prefix,_q,p)=>prefix+JSON.stringify(pathToFileURL(resolve(dirname(source),p)).href));
const generated=join(out,'profile.mjs');writeFileSync(generated,code);
writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sourceSha256:hashFile(source),collector,collectorSha256:hashFile(collector),receipt,receiptSha256:hashFile(receipt),contract,contractSha256:hashFile(contract),generated,generatedSha256:hashFile(generated),graphics},null,2));
await import(pathToFileURL(generated).href);
