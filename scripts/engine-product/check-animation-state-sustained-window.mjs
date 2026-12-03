/** Bind the actual renderer adapter before the unchanged timed window. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const receipt=resolve('artifacts/engine-functional/N08/studio-engine-profile-window/run-pfDDS4/result.json');
const gate=JSON.parse(readFileSync(receipt,'utf8'));
const source=Object.keys(gate.hashes).find(p=>p.includes('engine-profile-collector-')&&p.endsWith('capture.mjs'));
assert(source);assert.equal(hashFile(source),gate.hashes[source]);
const contract=resolve('docs/development/contracts/N08-ANIMATION-STATE-SUSTAINED-WINDOW.json');
for(const[p,h]of Object.entries(JSON.parse(readFileSync(contract,'utf8')).sourceHashes))assert.equal(hashFile(p),h,p);
const hardware=resolve('artifacts/engine-product/N08/animation-state-sustained-hardware.json');
let code=readFileSync(source,'utf8');const edits=[];
function replace(before,after){assert.equal(code.split(before).length,2,before);code=code.replace(before,after);edits.push({before,after});}
const probe=String.raw`(()=>{const canvas=document.querySelector('.game-runtime-editor .engine-viewport-webgl');if(!(canvas instanceof HTMLCanvasElement))throw Error('PROFILE_GL_CANVAS_MISSING');const gl=canvas.getContext('webgl2');if(!gl||gl.isContextLost())throw Error('PROFILE_GL_CONTEXT_MISSING');const ext=gl.getExtension('WEBGL_debug_renderer_info');return{version:'n08-profile-renderer-hardware/1',renderer:gl.getParameter(gl.RENDERER),vendor:gl.getParameter(gl.VENDOR),api:gl.getParameter(gl.VERSION),shadingLanguage:gl.getParameter(gl.SHADING_LANGUAGE_VERSION),unmaskedRenderer:ext?gl.getParameter(ext.UNMASKED_RENDERER_WEBGL):null,unmaskedVendor:ext?gl.getParameter(ext.UNMASKED_VENDOR_WEBGL):null,attributes:gl.getContextAttributes(),backing:[gl.drawingBufferWidth,gl.drawingBufferHeight],dpi:devicePixelRatio,userAgent:navigator.userAgent,screen:{width:screen.width,height:screen.height,colorDepth:screen.colorDepth}}})()`;
const anchor="assert(modelReady,'ENGINE_PROFILE_COLD_RENDER_NOT_READY');";
replace(anchor,anchor+`state.rendererHardware=await evaluate(${JSON.stringify(probe)});assert.equal(state.rendererHardware.version,'n08-profile-renderer-hardware/1');assert.deepEqual(state.rendererHardware.backing,[1280,720]);assert.equal(state.rendererHardware.dpi,1);assert(state.rendererHardware.api.includes('WebGL 2.0'));assert(state.rendererHardware.unmaskedRenderer,'PROFILE_ACTUAL_ADAPTER_UNAVAILABLE');state.hardwareInventory=read(${JSON.stringify(hardware)});`);
replace("'studio-engine-profile-window', 'CURRENT_ENGINE_LOAD_600_WARM_3600_MEASURED_NOT_FULL_QUALIFICATION'", "'animation-state-sustained-window','ANIMATION_STATE_ORDINARY_ORIGINAL4200_WINDOW'");
replace('[process.argv[1],', '[process.argv[1],'+[import.meta.filename,receipt,source,contract,hardware].map(p=>JSON.stringify(p)).join(',')+',');
const out=mkdtempSync(resolve('artifacts/engine-product/N08/profile-hardware-collector-')),generated=join(out,'capture.mjs');
writeFileSync(generated,code);
writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sourceSha256:hashFile(source),receipt,contract,hardware,edits,generated,generatedSha256:hashFile(generated)},null,2));
await import(pathToFileURL(generated).href);
