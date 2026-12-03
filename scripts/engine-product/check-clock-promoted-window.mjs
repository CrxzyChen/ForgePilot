/** Original sustained window with actual adapter and preserved composition flags. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const source=resolve('scripts/engine-product/check-studio-engine-profile.mjs');
const contract=resolve('docs/development/contracts/N08-CLOCK-PROMOTED-WINDOW.json');
const spec=JSON.parse(readFileSync(contract,'utf8'));
for(const[p,h]of Object.entries(spec.sourceHashes))assert.equal(hashFile(p),h,p);
let code=readFileSync(source,'utf8');
const probe=`(()=>{const c=document.querySelector('.game-runtime-editor .engine-viewport-webgl');const gl=c?.getContext('webgl2');if(!gl||gl.isContextLost())throw Error('NO_PROFILE_GL');const e=gl.getExtension('WEBGL_debug_renderer_info');return{renderer:e?gl.getParameter(e.UNMASKED_RENDERER_WEBGL):null,vendor:e?gl.getParameter(e.UNMASKED_VENDOR_WEBGL):null,version:gl.getParameter(gl.VERSION),attributes:gl.getContextAttributes(),backing:[gl.drawingBufferWidth,gl.drawingBufferHeight],dpi:devicePixelRatio};})()`;
const patches=[
 ["assert(modelReady,'ENGINE_PROFILE_COLD_RENDER_NOT_READY');",`assert(modelReady,'ENGINE_PROFILE_COLD_RENDER_NOT_READY');state.rendererHardware=await evaluate(${JSON.stringify(probe)});assert(state.rendererHardware.renderer);assert.deepEqual(state.rendererHardware.backing,[1280,720]);assert.equal(state.rendererHardware.dpi,1);assert.equal(state.rendererHardware.attributes.preserveDrawingBuffer,true);assert.equal(state.rendererHardware.attributes.desynchronized,false);`],
 ["'studio-engine-profile-window', 'CURRENT_ENGINE_LOAD_600_WARM_3600_MEASURED_NOT_FULL_QUALIFICATION'","'clock-promoted-window','ORDINARY4200_CALLBACKS_AND_COMMITS_NOT_FULL_FRAME_QUALIFICATION'"],
 ['[process.argv[1],import.meta.filename,',`[process.argv[1],import.meta.filename,${JSON.stringify(import.meta.filename)},${JSON.stringify(contract)},`],
];
const anchor='code = code.replace(/';assert.equal(code.split(anchor).length,2);
code=code.replace(anchor,patches.map(([a,b])=>`replace(${JSON.stringify(a)},${JSON.stringify(b)});`).join('\n')+'\n'+anchor);
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,p,_q,f)=>p+JSON.stringify(pathToFileURL(resolve(dirname(source),f)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/clock-promoted-window-adapter-')),generated=join(out,'capture.mjs');
writeFileSync(generated,code);
writeFileSync(join(out,'method.json'),JSON.stringify({source,sourceSha256:hashFile(source),contract,contractSha256:hashFile(contract),patches,generated,generatedSha256:hashFile(generated)},null,2));
await import(pathToFileURL(generated).href);
