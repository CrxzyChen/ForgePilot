import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const source=resolve('scripts/engine-product/capture-cadence-phases.mjs');let code=readFileSync(source,'utf8');
const patches=[
 ["// Patches are appended", "insertion.push([\"const pauseStart=performance.now();\", \"state.sustained={requestedMs:300000,samples:[]};const sustainedStart=performance.now();\\n    while(performance.now()-sustainedStart<state.sustained.requestedMs){\\n      const sample=await evaluate('({tick:window.__n08Tick,status:window.__n08RuntimeStatus,renderTick:Number(document.querySelector(\\\".game-runtime-editor .engine-viewport-webgl\\\")?.dataset.renderTick)})');\\n      state.sustained.samples.push({elapsedMs:performance.now()-sustainedStart,...sample});\\n      if(sample.status!=='running'){state.failedRuntime=await command('runtime.read_state');saveState();}\\n      assert.equal(sample.status,'running','SUSTAINED_RUNTIME_STOPPED');await delay(500);\\n    }\\n    state.sustained.elapsedMs=performance.now()-sustainedStart;\\n    assert(state.sustained.samples.length<=602);assert(state.sustained.samples.at(-1).tick>state.sustained.samples[0].tick+10000);\\n    assert(state.sustained.samples.at(-1).renderTick>state.sustained.samples[0].renderTick+10000);\\n    const pauseStart=performance.now();\"]);\n// Patches are appended"],
 ["'cadence-phases-window'","'pose-dependency-sustained-diagnostic'"],
 ["await evaluate('window.__n08CadenceBegin()');", "await evaluate('window.__n08CadenceBegin();window.__n08LeadBegin()');"],
 ['assert.equal(state.cadencePhases.frames.length,602);',"assert.equal(state.cadencePhases.frames.length,602);state.poseLead=await evaluate('window.__n08LeadReport()');assert.equal(state.poseLead.errors,0);assert.equal(state.poseLead.overflow,0);assert(state.poseLead.maxActive<=1);"],
 ['// Patches are appended',`insertion.push(["state.audioClosed = await evaluate('window.__n08Audio()');","state.poseLeadAfterStop=await evaluate('window.__n08LeadLifetime()');assert.equal(state.poseLeadAfterStop.active,0);assert.equal(state.poseLeadAfterStop.errors,0);state.audioClosed = await evaluate('window.__n08Audio()');"]);\n// Patches are appended`],
 ['N08/cadence-phases-capture-','N08/pose-dependency-sustained-capture-'],
];
for(const[a,b]of patches){assert.equal(code.split(a).length,2,a);code=code.replace(a,()=>b);}
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,p,_q,f)=>p+JSON.stringify(pathToFileURL(resolve(dirname(source),f)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/pose-dependency-sustained-capture-adapter-')),generated=join(out,'capture.mjs');writeFileSync(generated,code);writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sha256:hashFile(source),patches,generated,generatedSha256:hashFile(generated)},null,2));await import(pathToFileURL(generated).href);
