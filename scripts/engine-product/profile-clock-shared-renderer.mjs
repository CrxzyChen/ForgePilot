/** Diagnose current renderer work after a successful native clock window. */
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,writeFileSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const template=resolve('scripts/engine-product/profile-studio-engine-renderer.mjs');
const receipt=resolve('artifacts/engine-functional/N08/studio-engine-profile-window/run-u1rwdR/result.json');
const collector=resolve('artifacts/engine-product/N08/engine-profile-collector-yNFjn2/capture.mjs');
const contract=resolve('docs/development/contracts/N08-CLOCK-SHARED-RENDERER-CPU.json');
const out=mkdtempSync(resolve('artifacts/engine-product/N08/clock-shared-renderer-adapter-'));
let code=readFileSync(template,'utf8');const edits=[];
function replace(before,after){assert.equal(code.split(before).length,2,before);code=code.replace(before,after);edits.push({before,after});}
replace("resolve('artifacts/engine-product/N08/engine-profile-collector-ocgUNJ/capture.mjs')",JSON.stringify(collector));
replace("resolve('artifacts/engine-functional/N08/studio-engine-profile-window/run-fTP9TR/result.json')",JSON.stringify(receipt));
replace("assert.equal(failed.status,'FAIL');","assert.equal(failed.status,'PASS');assert.equal(failed.cases.length,1);assert.deepEqual(failed.failures,[]);assert.deepEqual(failed.skips,[]);");
replace("resolve('docs/development/contracts/N08-ENGINE-PROFILE-CURRENT-RENDERER.json')",JSON.stringify(contract));
replace("await cdp.call('Profiler.enable');",`await command('runtime.resume',{continuous:true});await wait('window.__n08Tick>=600||window.__n08RuntimeStatus!=="running"',30);state.profileWarmup=await evaluate('({tick:window.__n08Tick,status:window.__n08RuntimeStatus})');assert.equal(state.profileWarmup.status,'running');assert(state.profileWarmup.tick>=600);
    state.actualGraphics=await evaluate('(()=>{const c=document.querySelector(".game-runtime-editor .engine-viewport-webgl"),g=c.getContext("webgl2"),d=g.getExtension("WEBGL_debug_renderer_info");return{vendor:g.getParameter(g.VENDOR),renderer:g.getParameter(g.RENDERER),version:g.getParameter(g.VERSION),unmaskedRenderer:d?g.getParameter(d.UNMASKED_RENDERER_WEBGL):null,lost:g.isContextLost(),backing:[g.drawingBufferWidth,g.drawingBufferHeight]}})()');await cdp.call('Profiler.enable');`);
replace("state.profileStartedAt=performance.now();assert(await evaluate('window.__n08BeginDraws()'));await command('runtime.resume',{continuous:true});", "state.profileStartedAt=performance.now();assert(await evaluate('window.__n08BeginDraws()'));");
replace('const generated=join(out,',`code=code.replace('[process.argv[1],import.meta.filename,','[process.argv[1],import.meta.filename,'+${JSON.stringify([template,import.meta.filename].map(p=>JSON.stringify(p)).join(',')+',')});
const generated=join(out,`);
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,prefix,_q,p)=>prefix+JSON.stringify(pathToFileURL(resolve(dirname(template),p)).href));
const generated=join(out,'profile.mjs');writeFileSync(generated,code);
writeFileSync(join(out,'derivation.json'),JSON.stringify({template,templateSha256:hashFile(template),collector,collectorSha256:hashFile(collector),receipt,receiptSha256:hashFile(receipt),contract,contractSha256:hashFile(contract),edits,generated,generatedSha256:hashFile(generated)},null,2));
await import(pathToFileURL(generated).href);
