/** Add existing bounded GPU observers to the current ordinary input timeline. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const contract=resolve('docs/development/contracts/N08-INPUT-GPU-TIMING.json');
const out=mkdtempSync(resolve('artifacts/engine-product/N08/input-gpu-timing-build-adapter-')),records=[];
function derive(name,source,edit){let code=readFileSync(source,'utf8');const edits=[];
 const replace=(before,after)=>{assert.equal(code.split(before).length,2,before);code=code.replace(before,after);edits.push({before,after});};edit(replace);
 code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,prefix,_q,p)=>prefix+JSON.stringify(pathToFileURL(resolve(dirname(source),p)).href));
 const generated=join(out,name+'.mjs');writeFileSync(generated,code);records.push({source,sourceSha256:hashFile(source),edits,generated,generatedSha256:hashFile(generated)});return generated;
}
const disposeHook=`
if(resolve(file)===resolve('studio/electron/renderer/webgl-gpu-pass-observer.ts')){
 const before='this.samples = []; this.disposed = true; }',after='this.samples = []; this.disposed = true; (globalThis as any).__n08MainGpuRetirement={created:this.created,deleted:this.deleted,pending:this.pending.length,active:Boolean(this.active||this.ended),disposed:this.disposed}; }';
 assert.equal(code.split(before).length,2);edits.push({path:resolve(file),before,after});return code.replace(before,after);
}
`;
const mainAppend=`
import {observeWebGlGpuPass,webGlGpuPassTimes} from ${JSON.stringify(resolve('studio/electron/renderer/webgl3d-renderer.ts').replaceAll('\\','/'))};
{const trace=(globalThis as any).__n08FenceTrace,begin=trace.begin,end=trace.end,report=trace.report;let main:any,stopped=false;
const canvas=()=>{const c=document.querySelector('.game-runtime-editor .engine-viewport-webgl');if(!(c instanceof HTMLCanvasElement))throw Error('N08_GPU_MAIN_CANVAS');return c;};
trace.begin=()=>{observeWebGlGpuPass(canvas());begin();};
trace.end=()=>{if(stopped)return;stopped=true;end();main=webGlGpuPassTimes(canvas());observeWebGlGpuPass(canvas(),false);};
trace.report=()=>({...report(),mainGpu:main,mainGpuRetirement:(globalThis as any).__n08MainGpuRetirement});}
`;
const early=derive('early',resolve('scripts/engine-product/prepare-early-candidate-timeline.mjs'),replace=>{
 replace('const hook=`','const hook=`'+disposeHook);
 replace('end:()=>{enabled=false;}}});}', 'end:()=>{enabled=false;}}});}'+mainAppend);
});
const ordinary=derive('ordinary',resolve('scripts/engine-product/prepare-draw-backpressure-timeline.mjs'),replace=>{
 replace("const early = derive('early', resolve('scripts/engine-product/prepare-early-candidate-timeline.mjs'),", "const early = derive('early', "+JSON.stringify(early)+",");
});
writeFileSync(join(out,'derivation.json'),JSON.stringify({contract,contractSha256:hashFile(contract),script:import.meta.filename,scriptSha256:hashFile(import.meta.filename),records},null,2));
await import(pathToFileURL(ordinary).href);
