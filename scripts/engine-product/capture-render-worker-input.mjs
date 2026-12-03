/** Original input assertions, reading the context from the actual rendering realm. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const source=resolve('scripts/engine-product/capture-input-diagnostics-off.mjs');
const prepared=JSON.parse(readFileSync(resolve(process.argv[2]),'utf8'));assert(['worker','direct'].includes(prepared.profile.rendererBackend));
const contract=resolve('docs/development/contracts/N08-RENDER-WORKER-INPUT.json');
let code=readFileSync(source,'utf8');const edits=[];
const oldGeometry='webgl:(()=>{const gl=c.getContext("webgl2");return gl?{lost:gl.isContextLost(),width:gl.drawingBufferWidth,height:gl.drawingBufferHeight}:null})()';
const newGeometry='webgl:(()=>{if(c.dataset.renderWorker==="true"){const p=window.__n08ViewportWorkerPicture();return p?{lost:p.context.lost,width:p.context.width,height:p.context.height}:null;}const gl=c.getContext("webgl2");return gl?{lost:gl.isContextLost(),width:gl.drawingBufferWidth,height:gl.drawingBufferHeight}:null})()';
const oldAttributes='document.querySelector(".game-runtime-editor .engine-viewport-webgl").getContext("webgl2").getContextAttributes()';
const newAttributes='(()=>{const c=document.querySelector(".game-runtime-editor .engine-viewport-webgl");return c.dataset.renderWorker==="true"?window.__n08ViewportWorkerPicture().context.attributes:c.getContext("webgl2").getContextAttributes();})()';
const inject=`
replace(${JSON.stringify(oldGeometry)},${JSON.stringify(newGeometry)});
replace(${JSON.stringify(oldAttributes)},${JSON.stringify(newAttributes)});
replace('    state.inputRendererTimes=[];', ${JSON.stringify("    state.rendererBackend=await evaluate('document.querySelector(\".game-runtime-editor .engine-viewport-webgl\").dataset.renderWorker===\"true\"?\"worker\":\"direct\"');assert.equal(state.rendererBackend,p.profile.rendererBackend);\n    state.inputRendererTimes=[];")});
replace("'input-diagnostics-off','ORDINARY_INPUT_WITHOUT_OPTIONAL_STAGE_PROFILING_NARROW_UPPER_BOUND'", "'input-render-worker','ORDINARY_RENDERER_REALM_INPUT_WITH_ORIGINAL_CAPTURE_ASSERTIONS'");
replace('[process.argv[1],import.meta.filename,','[process.argv[1],import.meta.filename,'+${JSON.stringify(JSON.stringify(contract)+','+JSON.stringify(import.meta.filename)+',')});
`;
const before="const out=mkdtempSync(resolve('artifacts/engine-product/N08/input-diagnostics-off-adapter-'))";assert.equal(code.split(before).length,2);
code=code.replace(before,inject+'\n'+before);edits.push({before,after:inject+'\n'+before});
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,prefix,_q,p)=>prefix+JSON.stringify(pathToFileURL(resolve(dirname(source),p)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/render-worker-input-adapter-')),generated=join(out,'capture.mjs');writeFileSync(generated,code);
writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sha256:hashFile(source),contract,edits,generated,generatedSha256:hashFile(generated)},null,2));
await import(pathToFileURL(generated).href);
