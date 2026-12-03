/** Extend only the diagnostic timer span; no product source or polling changes. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const out=mkdtempSync(resolve('artifacts/engine-product/N08/whole-frame-gpu-build-adapter-'));
const source=resolve('scripts/engine-product/prepare-input-gpu-timing.mjs');let code=readFileSync(source,'utf8');const edits=[];
function replace(before,after){assert.equal(code.split(before).length,2,before);code=code.replace(before,after);edits.push({before,after});}
replace('N08-INPUT-GPU-TIMING.json','N08-WHOLE-FRAME-GPU-TIMING.json');
const rendererPatches=[
 ["cpuPhases?.resume();clearSurface();}","cpuPhases?.resume();gpuPass?.begin(snapshot.tick);clearSurface();}"],
 ["  gpuPass?.begin(snapshot.tick);","  if(!asyncIdentity)gpuPass?.begin(snapshot.tick);"],
 ["  gpuPass?.end();","  if(!asyncIdentity)gpuPass?.end();"],
 ["  input.animationBatch?.onStats?.({","  if(asyncIdentity)gpuPass?.end();input.animationBatch?.onStats?.({"]
];
const rendererAnchor="if(resolve(file)===resolve('studio/electron/renderer/webgl3d-renderer.ts')){\r\n const changes=[";
replace(" replace('const hook=`','const hook=`'+disposeHook);", " replace('const hook=`','const hook=`'+disposeHook);\n replace("+JSON.stringify(rendererAnchor)+","+JSON.stringify(rendererAnchor+rendererPatches.map(p=>JSON.stringify(p)).join(',')+',')+");");
const observerPatches=[
 ["      this.active = row;","      this.active = row;(globalThis as any).__n08FenceTrace?.event(20,row.frame,row.tick,0);"],
 ["    this.gl.endQuery(this.target); this.active = undefined; this.ended = row;","    this.gl.endQuery(this.target); this.active = undefined; this.ended = row;(globalThis as any).__n08FenceTrace?.event(21,row.frame,row.tick,0);"],
 ["    this.ended.submissions = submissions;","    (globalThis as any).__n08FenceTrace?.event(22,this.ended.frame,this.ended.tick,submissions);this.ended.submissions = submissions;"],
 ["OPT_IN_MAIN3D_GPU_TIME_NOT_TOTAL_FRAME_CPU_OR_SCANOUT","OPT_IN_ASYNC_SHADOW_MAIN_OVERLAY_COMPOSITE_NOT_BROWSER_OR_SCANOUT"]
];
const observerAnchor="if(resolve(file)===resolve('studio/electron/renderer/webgl-gpu-pass-observer.ts')){";
replace(observerAnchor,observerAnchor+'\n for(const[before,after]of '+JSON.stringify(observerPatches)+'){assert.equal(code.split(before).length,2,before);edits.push({path:resolve(file),before,after});code=code.replace(before,after);}\n');
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,p,_q,path)=>p+JSON.stringify(pathToFileURL(resolve(dirname(source),path)).href));
const generated=join(out,'prepare.mjs');writeFileSync(generated,code);
writeFileSync(join(out,'method.json'),JSON.stringify({source,sourceSha256:hashFile(source),wrapper:import.meta.filename,wrapperSha256:hashFile(import.meta.filename),generated,generatedSha256:hashFile(generated),edits,rendererPatches,observerPatches},null,2));
await import(pathToFileURL(generated).href);
