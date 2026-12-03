import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const source=resolve('artifacts/engine-product/N08/controller-gpu-capture-adapter-W7QzVp/capture.mjs');
const priorPath=resolve('artifacts/engine-functional/N08/early-candidate-timeline/run-zwdJK6/result.json'),prior=JSON.parse(readFileSync(priorPath,'utf8'));
assert.equal(prior.status,'FAIL');assert.deepEqual(prior.changedInputs,[]);assert.equal(hashFile(source),prior.hashes[source]);
const contract=resolve('docs/development/contracts/N08-RUNTIME-CONTROL-WINDOW.json');
const out=mkdtempSync(resolve('artifacts/engine-product/N08/runtime-control-capture-adapter-'));
let code=readFileSync(source,'utf8');const edits=[];
function replace(before,after){assert.equal(code.split(before).length,2,before);code=code.replace(before,after);edits.push({before,after});}
replace('async function command(name, args = {}) {',`let uiPauses=0;const controlActions=[];
async function command(name, args = {}) {
 if(name==='runtime.pause'||name==='runtime.resume'){
  const selector=name==='runtime.pause'?'.titlebar-run button[title="暂停"]':'.titlebar-run button[title="继续游戏"]';
  const menu=name==='runtime.pause'&&++uiPauses===2;
  if(menu){await click('.main-menu button','运行');await click('.main-menu-popup button','暂停');}
  else await evaluate('(()=>{const b=document.querySelector('+JSON.stringify(selector)+');if(!b)throw Error("CONTROL_BUTTON_MISSING");b.click();})()');
  await wait('window.__n08RuntimeStatus==='+JSON.stringify(name==='runtime.pause'?'paused':'running'),10);
  const receipt=await evaluate('({tick:window.__n08Tick,status:window.__n08RuntimeStatus})');controlActions.push({command:name,entry:menu?'menu':'toolbar',...receipt});
  if(name==='runtime.resume')return receipt;
  const paused=await command('runtime.read_state');assert.equal(paused.status,'paused');assert.equal(paused.hostScheduleOverload,undefined);return paused;
 }
`);
replace("state.warmupRuntime=await command('runtime.read_state');", "state.warmupRuntime=await evaluate('({tick:window.__n08Tick,status:window.__n08RuntimeStatus})');");
replace("    state.profileRuntime=await command('runtime.read_state');", "    state.beforeFinalPause=await evaluate('({tick:window.__n08Tick,status:window.__n08RuntimeStatus})');assert.equal(state.beforeFinalPause.status,'running');await command('runtime.pause');state.profileRuntime=await command('runtime.read_state');assert.equal(state.profileRuntime.hostScheduleOverload,undefined);");
replace("state.finalPaused=await command('runtime.pause');", "state.finalPaused=await command('runtime.read_state');state.controlActions=controlActions;assert(controlActions.some(r=>r.entry==='menu'&&r.command==='runtime.pause'));assert.equal(controlActions.filter(r=>r.command==='runtime.resume').length,2);");
replace('state.pause={roundTripMs:performance.now()-pauseStart,','state.pause={pausedStateReadRoundTripMs:performance.now()-pauseStart,');
replace("'early-candidate-timeline','ORDINARY_FENCE_TIMELINE_DIAGNOSTIC_NOT_QUALIFICATION'", "'runtime-control-window','ORDINARY_TOOLBAR_MENU_CONTROL_AND_GPU_DIAGNOSTIC_NOT_QUALIFICATION'");
replace('[process.argv[1],import.meta.filename,','[process.argv[1],import.meta.filename,'+[import.meta.filename,source,priorPath,contract,resolve('docs/development/contracts/N08-RUNTIME-CONTROL-ACK.json')].map(p=>JSON.stringify(p)).join(',')+',');
const generated=join(out,'capture.mjs');writeFileSync(generated,code);
writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sourceSha256:hashFile(source),priorPath,priorSha256:hashFile(priorPath),contract,contractSha256:hashFile(contract),edits,generated,generatedSha256:hashFile(generated)},null,2));
await import(pathToFileURL(generated).href);
