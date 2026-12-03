/** Preserve original window assertions and start bounded tracing only after warmup. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const contract=resolve('docs/development/contracts/N08-LIFECYCLE-PRESENTATION-TRANSITION.json');
const spec=JSON.parse(readFileSync(contract,'utf8'));
for(const[p,h]of Object.entries(spec.sourceHashes))assert.equal(hashFile(p),h,p);
const source=resolve('scripts/engine-product/check-studio-engine-profile.mjs');
const helper=resolve('scripts/engine-product/scheduler-state-browser-trace.mjs');
let code=readFileSync(source,'utf8');
const patches=[
 ["import assert from 'node:assert/strict';","import assert from 'node:assert/strict';\nimport {createCompleteFrameTrace} from "+JSON.stringify(pathToFileURL(helper).href)+";"],
 ['let child, terminal = false, exitPromise, cdp, normal = false;','let child, terminal = false, exitPromise, cdp, normal = false,completeFrameTrace;'],
 ['  let id = 0; const waiting = new Map();','  let id = 0; const waiting = new Map(),notifications=new Map();'],
 ['const value = JSON.parse(event.data), pending = waiting.get(value.id);',"const value=JSON.parse(event.data);if(value.method){notifications.get(value.method)?.(value.params);return;}const pending=waiting.get(value.id);"],
 ['  return { call(method, params = {})',"  return { on(method,listener){assert(!notifications.has(method));notifications.set(method,listener);return()=>notifications.delete(method);},call(method, params = {})"],
 ["      assert.notEqual(progress.status,'INVALID',JSON.stringify(progress));",`      if(progress.frames>=600&&!state.completeFrameStart){
        state.completeFrameStart={frames:progress.frames,nativeTick:progress.nativeTick};
        state.rendererHardware=await evaluate('(()=>{const gl=document.querySelector(".game-runtime-editor .engine-viewport-webgl").getContext("webgl2"),ext=gl.getExtension("WEBGL_debug_renderer_info");return{attributes:gl.getContextAttributes(),vendor:gl.getParameter(gl.VENDOR),renderer:gl.getParameter(gl.RENDERER),unmaskedVendor:ext?gl.getParameter(ext.UNMASKED_VENDOR_WEBGL):null,unmaskedRenderer:ext?gl.getParameter(ext.UNMASKED_RENDERER_WEBGL):null}})()');
        assert.equal(state.rendererHardware.attributes.preserveDrawingBuffer,true);assert.equal(state.rendererHardware.attributes.desynchronized,false);
        completeFrameTrace=createCompleteFrameTrace(cdp,evaluate,out);await completeFrameTrace.start();
      }
      if(state.completeFrameStart&&!state.completeFrameTrace){const gpu=await evaluate('window.__n08MainGpu.state()');assert(['COLLECTING','COMPLETE'].includes(gpu.status),JSON.stringify(gpu));if(gpu.status==='COMPLETE'){state.completeFrameTrace=await completeFrameTrace.stop();for(const name of ['complete-frame-config.json','complete-frame-trace.json','complete-frame-seal.json','main-frame-gpu.json'])artifacts.push(join(out,name));}}
      assert.notEqual(progress.status,'INVALID',JSON.stringify(progress));`],
 ["assert(captured, 'DRAW_CAPTURE_TIMEOUT');","assert(captured, 'DRAW_CAPTURE_TIMEOUT');assert.equal(state.completeFrameTrace?.status,'SEALED');"],
 ["'studio-engine-profile-window', 'CURRENT_ENGINE_LOAD_600_WARM_3600_MEASURED_NOT_FULL_QUALIFICATION'","'lifecycle-transition-window','ORDINARY_LIFECYCLE_CANDIDATE_WARM32_ORIGINAL4200_NOT_QUALIFICATION'"],
 ['[process.argv[1],import.meta.filename,',`[process.argv[1],import.meta.filename,${[import.meta.filename,helper,contract].map(p=>JSON.stringify(p)).join(',')},`],
];
patches.push(["const pauseStart=performance.now();state.finalPaused=await command('runtime.pause');", "state.transitionBeforePause=await evaluate('window.__n08Transition.report()');assert.equal(state.transitionBeforePause.pending,false);const pauseStart=performance.now();state.finalPaused=await command('runtime.pause');state.transitionAfterPause=await evaluate('window.__n08Transition.report()');assert.equal(state.transitionAfterPause.phase,'IDLE');assert.equal(state.transitionAfterPause.pending,false);"]);
patches.push(["assert(captured, 'DRAW_CAPTURE_TIMEOUT');assert.equal(state.completeFrameTrace?.status,'SEALED');",
 "assert(captured, 'DRAW_CAPTURE_TIMEOUT');assert.equal(state.completeFrameTrace?.status,'SEALED');state.transitionAtWindowEnd=await evaluate('window.__n08Transition.report()');assert.equal(state.transitionAtWindowEnd.phase,'SETTLED');assert(state.transitionAtWindowEnd.holds>0&&state.transitionAtWindowEnd.releases>0,'LIFECYCLE_TRANSITION_NOT_EXECUTED');"]);
const anchor='code = code.replace(/';assert.equal(code.split(anchor).length,2);
code=code.replace(anchor,patches.map(([a,b])=>`replace(${JSON.stringify(a)},${JSON.stringify(b)});`).join('\n')+'\n'+anchor);
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,
  (_m,p,_q,f)=>p+JSON.stringify(pathToFileURL(resolve(dirname(source),f)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/complete-frame-capture-adapter-')),generated=join(out,'capture.mjs');
writeFileSync(generated,code);writeFileSync(join(out,'method.json'),JSON.stringify({source,sourceSha256:hashFile(source),
 contract,contractSha256:hashFile(contract),patches,generated,generatedSha256:hashFile(generated)},null,2));
await import(pathToFileURL(generated).href);
