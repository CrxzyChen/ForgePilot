/** Preserve the original 4200-draw gate; read actual Worker context only for Worker canvases. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const source=resolve('scripts/engine-product/check-studio-engine-profile.mjs'),contract=resolve('docs/development/contracts/N08-WORKER-ORDINARY-EARLY-PREPARATION.json');
let code=readFileSync(source,'utf8');
const patches=[
 ["assert(state.runningProcesses.nativeIdentities.some(r => r.args.includes('--host-schedule')), 'SCHEDULER_PROCESS_NOT_OBSERVED'); assert(state.runningProcesses.nativeIdentities.some(r => !r.args.includes('--host-schedule')), 'EXECUTION_PROCESS_NOT_OBSERVED');", "assert.equal(state.runningProcesses.nativeIdentities.length,1,'ONE_NATIVE_OWNER');assert(state.runningProcesses.nativeIdentities[0].args.includes('--run-loop'),'AUTONOMOUS_RUN_LOOP_REQUIRED');"],
 ["'studio-engine-profile-window'","'worker-ordinary-profile-window'"],
 ['const gl=c.getContext("webgl2");return gl?{lost:gl.isContextLost(),width:gl.drawingBufferWidth,height:gl.drawingBufferHeight}:null', 'const worker=c.dataset.renderWorker==="true",gl=worker?null:c.getContext("webgl2"),context=worker?window.__n08ViewportWorkerPicture()?.context:null;return context?{lost:context.lost,width:context.width,height:context.height}:gl?{lost:gl.isContextLost(),width:gl.drawingBufferWidth,height:gl.drawingBufferHeight}:null'],
 ["assert(await evaluate('window.__n08BeginDraws()')); await command('runtime.resume', { continuous: true });",`state.rendererBefore=await evaluate('(()=>{const c=document.querySelector(".game-runtime-editor .engine-viewport-webgl"),worker=c.dataset.renderWorker==="true";return{worker,attributes:worker?window.__n08ViewportWorkerPicture()?.context.attributes:c.getContext("webgl2").getContextAttributes(),lifetimes:window.__n08WorkerLifetimes()}})()');assert.equal(state.rendererBefore.worker,p.profile.rendererBackend==='worker');assert(state.rendererBefore.attributes.preserveDrawingBuffer&&!state.rendererBefore.attributes.desynchronized);
    assert(await evaluate('window.__n08BeginDraws()')); await command('runtime.resume', { continuous: true });`],
 ["assert(captured, 'DRAW_CAPTURE_TIMEOUT');", "assert(captured, 'DRAW_CAPTURE_TIMEOUT');state.workerLifetimes=await evaluate('window.__n08WorkerLifetimes()');"],
 ["state.audioClosed = await evaluate('window.__n08Audio()');", "await wait('(()=>{const rows=window.__n08WorkerLifetimes();return rows.filter(r=>r.phase===\"started\").every(s=>rows.some(e=>e.phase===\"retired\"&&e.epoch===s.epoch));})()');state.workerAfterStop=await evaluate('window.__n08WorkerLifetimes()');assert(state.workerAfterStop.filter(r=>r.phase==='retired').every(r=>!r.forced&&r.reply.resources.bytes===0&&r.reply.images.bytes===0));state.audioClosed = await evaluate('window.__n08Audio()');"],
];
const anchor='code = code.replace(/(^import';assert.equal(code.split(anchor).length,2);
code=code.replace(anchor,patches.map(([a,b])=>`replace(${JSON.stringify(a)},${JSON.stringify(b)});`).join('\n')+`\nreplace("[process.argv[1],import.meta.filename,",${JSON.stringify("[process.argv[1],import.meta.filename,"+[import.meta.filename,source,contract].map(p=>JSON.stringify(p)).join(',')+',')});\n`+anchor);
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,p,_q,f)=>p+JSON.stringify(pathToFileURL(resolve(dirname(source),f)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/worker-ordinary-profile-capture-')),generated=join(out,'capture.mjs');writeFileSync(generated,code);
writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sourceSha256:hashFile(source),contract,patches,generated,generatedSha256:hashFile(generated)},null,2));
await import(pathToFileURL(generated).href);
