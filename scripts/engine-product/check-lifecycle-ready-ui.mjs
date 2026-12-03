/** Reuse only owned-window startup/retirement; this is a distinct lifecycle gate. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const source=resolve('scripts/engine-product/check-studio-window-clock.mjs');
const helper=resolve('scripts/engine-product/lifecycle-transition-ui-drained-probe.mjs');
const contract=resolve('docs/development/contracts/N08-LIFECYCLE-READY-PRESENTATION.json');
let code=readFileSync(source,'utf8');const edits=[];
const patch=(a,b)=>{assert.equal(code.split(a).length,2,a);code=code.replace(a,()=>b);edits.push({before:a,after:b});};
patch("import assert from 'node:assert/strict';","import assert from 'node:assert/strict';\nimport {runLifecycleProbe} from "+JSON.stringify(pathToFileURL(helper).href)+";");
patch("'n08-studio-window-clock-prepared/1'","'n08-studio-engine-profile-prepared/1'");
const begin=code.indexOf('const geometry ='),end=code.indexOf("await runEngineGate(",begin);
assert(begin>0&&end>begin);patch(code.slice(begin,end),'');
patch("'studio-window-commit-clock', 'ACTUAL_ORDINARY_WINDOW_CALLBACK_AND_COMMIT_BASELINE_NOT_PRESENTATION_QUALIFICATION'",
 "'lifecycle-ready-ui', 'ACTUAL_WORKBENCH_NATIVE_LIFECYCLE_NOT_PERFORMANCE_QUALIFICATION'");
patch("'ordinary-mixed-1320-draws-native-clock-and-normal-retirement'","'input-pause-resume-hidden-restart-context-stop-real-entry'");
// Keep the ordinary AudioContext balance observer, then replace the workload
// measurement section with lifecycle scenarios; original performance gate stays intact.
const start=code.indexOf("    state.initial = await command("),finish=code.indexOf('    for (const [file, h] of Object.entries(p.projectHashes))',start);
assert(start>0&&finish>start);
patch(code.slice(start,finish),`    state.lifecycle=await runLifecycleProbe({evaluate,command,wait,cdp,delay,
      snapshot:()=>{state.runningProcesses=snapshot();saveState();return state.runningProcesses;},
      record:cases=>{state.lifecyclePartial=cases;saveState();}});
    assert.equal(state.lifecycle.cases.length,7);
    await wait('!document.querySelector("[data-game-ui]")&&window.__n08Audio().contexts.length===0');
    state.audioClosed=await evaluate('window.__n08Audio()');assert.equal(state.audioClosed.liveCursors,0);assert.equal(state.audioClosed.starts,state.audioClosed.stops);
    const picture=await cdp.call('Page.captureScreenshot',{format:'png'}),picturePath=join(out,'workbench.png');
    writeFileSync(picturePath,Buffer.from(picture.data,'base64'));artifacts.push(picturePath);
    state.measurement={lifecycleCases:state.lifecycle.cases.length,qualification:'NOT_RUN'};
    state.negativeControls=[];
`);
patch('[process.argv[1], preparedPath, probe,','[process.argv[1], preparedPath, probe,'+[import.meta.filename,source,helper,contract].map(p=>JSON.stringify(p)).join(',')+',');
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,
 (_m,p,_q,f)=>p+JSON.stringify(pathToFileURL(resolve(dirname(source),f)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/lifecycle-transition-ui-adapter-')),generated=join(out,'check.mjs');
writeFileSync(generated,code);writeFileSync(join(out,'method.json'),JSON.stringify({
 source,sourceSha256:hashFile(source),helper,helperSha256:hashFile(helper),contract,contractSha256:hashFile(contract),
 edits,generated,generatedSha256:hashFile(generated)},null,2));
await import(pathToFileURL(generated).href);
