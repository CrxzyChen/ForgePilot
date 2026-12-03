/** Reuse the exact prior event schema with a current build and an explicit warm boundary. */
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,writeFileSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const mode=process.argv.splice(2,1)[0];assert(['prepare','capture'].includes(mode));
const template=resolve('scripts/engine-product/'+(mode==='prepare'?'prepare-early-candidate-timeline.mjs':'capture-early-candidate-timeline.mjs'));
const contract=resolve('docs/development/contracts/N08-CURRENT-PRESENTATION-TIMELINE.json');
const out=mkdtempSync(resolve('artifacts/engine-product/N08/current-presentation-timeline-'));
let code=readFileSync(template,'utf8');const edits=[];
function replace(before,after){assert.equal(code.split(before).length,2,before);code=code.replace(before,after);edits.push({before,after});}
replace("resolve('docs/development/contracts/N08-EARLY-CANDIDATE-TIMELINE.json')",JSON.stringify(contract));
if(mode==='capture'){
 replace("assert.equal(failed.status,'FAIL');","assert.equal(failed.status,'PASS');assert.deepEqual(failed.skips,[]);assert.deepEqual(failed.failures,[]);");
 const start="await evaluate('window.__n08FenceTrace.begin()');assert(await evaluate('window.__n08BeginDraws()'));await command('runtime.resume',{continuous:true});";
 const warmup=`state.warmupResumed=await command('runtime.resume',{continuous:true});assert.equal(state.warmupResumed.status,'running');await wait('window.__n08Tick>=600||window.__n08RuntimeStatus!=="running"',30);state.warmupRuntime=await command('runtime.read_state');saveState();assert.equal(state.warmupRuntime.status,'running',JSON.stringify(state.warmupRuntime.hostScheduleOverload));state.warmupPaused=await command('runtime.pause');assert(state.warmupPaused.tick>=600);await wait('document.querySelector(".game-runtime-editor .engine-viewport-webgl")?.dataset.renderTick===String(window.__n08Tick)&&document.querySelector(".game-runtime-editor .engine-viewport-webgl")?.dataset.renderPending!=="true"',30);state.warmup={tick:state.warmupPaused.tick,drained:true};`;
 replace(JSON.stringify(start),JSON.stringify(warmup+start));
}
// Preparation already binds its generated adapter; capture also binds the source adapter.
if(mode==='capture'){
 const marker='[import.meta.filename,source,contract,failedPath]';
 replace(marker,'[import.meta.filename,source,contract,failedPath,'+[template,import.meta.filename].map(p=>JSON.stringify(p.replaceAll('\\','/'))).join(',')+']');
}
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,prefix,_q,p)=>prefix+JSON.stringify(pathToFileURL(resolve(dirname(template),p)).href));
const generated=join(out,mode+'.mjs');writeFileSync(generated,code);
writeFileSync(join(out,'derivation.json'),JSON.stringify({template,templateSha256:hashFile(template),contract,contractSha256:hashFile(contract),mode,edits,generated,generatedSha256:hashFile(generated)},null,2));
await import(pathToFileURL(generated).href);
