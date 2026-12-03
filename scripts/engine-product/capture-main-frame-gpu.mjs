import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const source=resolve('scripts/engine-product/check-block128-promoted-window.mjs');let code=readFileSync(source,'utf8');
code=code.replace('N08-BLOCK128-PROMOTED-WINDOW.json','N08-MAIN-FRAME-GPU.json');
code=code.replace("'block128-promoted-window','BLOCK128_PROMOTED_ORDINARY_ORIGINAL4200_WINDOW'","'main-frame-gpu-window','ACTUAL128FOUR_GPU_INTERVALS_ORIGINAL4200_LIFECYCLE'");
const patches=[
 ["assert(await evaluate('window.__n08BeginDraws()')); await command('runtime.resume', { continuous: true });","assert(await evaluate('window.__n08BeginDraws()'));await evaluate('window.__n08MainGpu.start()');await command('runtime.resume', { continuous: true });"],
 ["      assert.notEqual(progress.status,'INVALID',JSON.stringify(progress));",`      if(!state.mainGpu){const gpu=await evaluate('window.__n08MainGpu.state()');assert(['COLLECTING','COMPLETE'].includes(gpu.status),JSON.stringify(gpu));if(gpu.status==='COMPLETE'){state.mainGpu=await evaluate('(()=>{window.__n08MainGpu.stop();return window.__n08MainGpu.report();})()');save('main-frame-gpu',state.mainGpu);assert.equal(state.mainGpu.frames,128);assert.equal(state.mainGpu.rows.length,128);assert.equal(state.mainGpu.created,512);assert.equal(state.mainGpu.deleted,512);assert.equal(state.mainGpu.live,0);assert.deepEqual(state.mainGpu.errors,[]);}}\n      assert.notEqual(progress.status,'INVALID',JSON.stringify(progress));`],
 ['if (progress.frames >= 160 && !state.runningProcesses)','if (progress.frames >= 160 && state.mainGpu && !state.runningProcesses)'],
 ["assert(captured, 'DRAW_CAPTURE_TIMEOUT');","assert(captured, 'DRAW_CAPTURE_TIMEOUT');assert.equal(state.mainGpu?.status,'COMPLETE');"],
 ['[process.argv[1],','[process.argv[1],'+JSON.stringify(import.meta.filename)+','],
];
const anchor='const out=mkdtempSync';assert.equal(code.split(anchor).length,2);code=code.replace(anchor,()=>patches.map(([a,b])=>`replace(${JSON.stringify(a)},${JSON.stringify(b)});`).join('\n')+'\n'+anchor);
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,p,_q,f)=>p+JSON.stringify(pathToFileURL(resolve(dirname(source),f)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/main-frame-gpu-capture-adapter-')),generated=join(out,'capture.mjs');
writeFileSync(generated,code);writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sourceSha256:hashFile(source),patches,generated,generatedSha256:hashFile(generated)},null,2));await import(pathToFileURL(generated).href);
