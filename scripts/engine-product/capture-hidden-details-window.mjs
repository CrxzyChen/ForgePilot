/** Original uninstrumented inputs; real details visibility check after timed input. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,dirname,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const source=resolve('scripts/engine-product/capture-input-diagnostics-off.mjs');let code=readFileSync(source,'utf8');
const probe=String.raw`(async()=>{
 const details=document.querySelector('#runtime-document-details'),canvas=document.querySelector('.game-runtime-editor .engine-viewport-webgl'),ui=document.querySelector('[data-game-ui]'),panel=document.querySelector('.player-diagnostic-panel'),toggle=document.querySelector('.runtime-preview-toggle');
 if(!(details instanceof HTMLElement)||!canvas||!ui||!panel||!(toggle instanceof HTMLButtonElement)||!details.hidden)throw Error('HIDDEN_DETAILS_INITIAL');
 const settle=()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
 const tick=()=>Number(details.querySelector('.runtime-summary-grid strong')?.textContent);
 const hiddenTick=tick();toggle.click();await settle();const revealedTick=tick();
 if(details.hidden||revealedTick!==window.__n08Tick)throw Error('HIDDEN_DETAILS_REVEAL_STALE');
 if(document.querySelector('.player-diagnostic-panel')!==panel||document.querySelector('.game-runtime-editor .engine-viewport-webgl')!==canvas||document.querySelector('[data-game-ui]')!==ui)throw Error('HIDDEN_DETAILS_REMOUNT');
 toggle.click();await settle();if(!details.hidden||document.querySelector('.player-diagnostic-panel')!==panel||document.querySelector('.game-runtime-editor .engine-viewport-webgl')!==canvas||document.querySelector('[data-game-ui]')!==ui)throw Error('HIDDEN_DETAILS_REHIDE_REMOUNT');
 return{hiddenTick,revealedTick,latestTick:window.__n08Tick,panelRetained:true,canvasRetained:true,nativeUiRetained:true,hiddenAgain:details.hidden};
})()`;
const before="state.pause={tick:state.finalRuntime.tick};";
const after=before+`state.hiddenDetailsWindow=await evaluate(${JSON.stringify(probe)});assert.equal(state.hiddenDetailsWindow.revealedTick,state.finalRuntime.tick);`;
const anchor="const out=mkdtempSync(resolve('artifacts/engine-product/N08/input-diagnostics-off-adapter-'))";assert.equal(code.split(anchor).length,2);
code=code.replace(anchor,'replace('+JSON.stringify(before)+','+JSON.stringify(after)+');\n'+anchor);
code=code.replace("'input-diagnostics-off','ORDINARY_INPUT_WITHOUT_OPTIONAL_STAGE_PROFILING_NARROW_UPPER_BOUND'","'hidden-details-ordinary','ORDINARY120_INPUT_THEN_DETAILS_VISIBILITY_NATIVE_UI_RETENTION'");
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,p,_q,f)=>p+JSON.stringify(pathToFileURL(resolve(dirname(source),f)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/hidden-details-window-adapter-')),generated=join(out,'capture.mjs');writeFileSync(generated,code);
writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sourceSha256:hashFile(source),probe,before,after,adapter:import.meta.filename,adapterSha256:hashFile(import.meta.filename),generated,generatedSha256:hashFile(generated)},null,2));await import(pathToFileURL(generated).href);
