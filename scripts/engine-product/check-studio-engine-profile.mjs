/** Preserve the ordinary window collector while selecting the full engine workload/window. */
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { hashFile } from '../engine/evidence.ts';

const source = resolve('scripts/engine-product/check-studio-window-clock.mjs');
const contract = resolve('docs/development/contracts/N08-ENGINE-PROFILE-WINDOW.json');
const out = mkdtempSync(resolve('artifacts/engine-product/N08/engine-profile-collector-'));
let code = readFileSync(source, 'utf8'); const edits = [];
function replace(before, after) { assert.equal(code.split(before).length, 2, before); code = code.replace(before, after); edits.push({ before, after }); }
replace("assert.equal(p.identity, 'n08-studio-window-clock-prepared/1');", "assert.equal(p.identity, 'n08-studio-engine-profile-prepared/1');assert.equal(p.profile.total,4200);assert.equal(p.profile.warmup,600);assert.equal(p.profile.measured,3600);assert.equal(p.profile.progressObserver,'existing-runtime-store-scalars');");
replace('inactiveWebglBacking:[c.width,c.height],', 'inactiveWebglBacking:[c.width,c.height],webgl:(()=>{const gl=c.getContext("webgl2");return gl?{lost:gl.isContextLost(),width:gl.drawingBufferWidth,height:gl.drawingBufferHeight}:null})(),');
const geometryStart = code.indexOf('function checkGeometry(g) {'), geometryEnd = code.indexOf('const p95 = ', geometryStart);
assert(geometryStart > 0 && geometryEnd > geometryStart);
replace(code.slice(geometryStart, geometryEnd), `function checkGeometry(g) {
  assert(g);assert.equal(g.dpi,1);assert.equal(g.ready,'ready');assert.deepEqual(g.inactiveWebglBacking,[1280,720]);assert.deepEqual(g.webgl,{lost:false,width:1280,height:720});
  assert(g.paints.length>0);for(const paint of g.paints){assert(paint.id);assert(paint.backing.every(n=>Number.isInteger(n)&&n>0));assert.deepEqual(paint.backing,paint.css.map(n=>Math.ceil(n*g.dpi)));}
  for(const r of [g.viewport,g.ui]){assert.equal(r.width,1280);assert.equal(r.height,720);assert(r.x>=0&&r.y>=0&&r.right<=g.inner[0]&&r.bottom<=g.inner[1]);}assert.equal(g.cornerVisible,true);
}
`);
replace('assert(times.has(120) && times.has(720)); const elapsed = times.get(720) - times.get(120);', 'assert(times.has(600) && times.has(4200)); const elapsed = times.get(4200) - times.get(600);');
replace('Array.from({ length: 600 }, (_, i) => Number(times.get(i + 121) - times.get(i + 120)) / 1e6)', 'Array.from({ length: 3600 }, (_, i) => Number(times.get(i + 601) - times.get(i + 600)) / 1e6)');
replace('assert.equal(draw.frames.length, 1320)', 'assert.equal(draw.frames.length, 4200)');
replace('const selected = draw.frames.slice(120, 720), cadence = selected.map((r, i) => r.drawStartMs - draw.frames[i + 119].drawStartMs);', `const selected = draw.frames.slice(600,4200), cadence=selected.map((r,i)=>r.drawStartMs-draw.frames[i+599].drawStartMs);
  const segments=Array.from({length:6},(_,i)=>{const first=600+i*600,last=first+600,elapsed=times.get(last)-times.get(first);assert(elapsed>BigInt(0));return{ticks:[first,last],intervals:600,elapsedNs:String(elapsed),commitsPerSecond:600e9/Number(elapsed)};});
  const costs=ledger.commits.slice(600,4200).map(r=>r.simulationMs);assert(costs.length===3600&&costs.every(n=>Number.isFinite(n)&&n>=0));`);
replace('drawCallbacks: 1320, reusedPixels:', 'drawCallbacks: 4200, segments, simulationP95Ms:p95(costs), profile:p.profile, reusedPixels:');
replace('ticks: [120, 720], intervals: 600, elapsedNs: String(elapsed), commitsPerSecond: 600e9', 'ticks: [600, 4200], intervals: 3600, elapsedNs: String(elapsed), commitsPerSecond: 3600e9');
replace('callbacks: [121, 720], samples: 600', 'callbacks: [601, 4200], samples: 3600');
replace("'studio-window-commit-clock', 'ACTUAL_ORDINARY_WINDOW_CALLBACK_AND_COMMIT_BASELINE_NOT_PRESENTATION_QUALIFICATION'", "'studio-engine-profile-window', 'CURRENT_ENGINE_LOAD_600_WARM_3600_MEASURED_NOT_FULL_QUALIFICATION'");
replace("id: 'ordinary-mixed-1320-draws-native-clock-and-normal-retirement'", "id: 'ordinary-'+p.profile.preset+'-4200-draws-current-native-clock-and-normal-retirement'");
replace('window.aiGameStudio.workspace.onRuntimeState(s=>{window.__n08Tick=s.tick;});', '');
replace("{ ticks: 1, continuous: false }", "{ ticks: 1, continuous: false,seed:p.profile.seed,recordInputs:false }");
replace('assert.deepEqual(state.initial.renderSnapshot.payload.drawables.filter(row => row.visible), []);', 'assert(state.initial.renderSnapshot.payload.drawables.some(row=>row.visible));');
replace('state.beforeGeometry = await evaluate(geometry); checkGeometry(state.beforeGeometry);', `state.beforeGeometry=await evaluate(geometry);
    state.renderReadiness=await evaluate('(()=>{const v=document.querySelector(".game-runtime-editor > .engine-viewport"),s=v?.querySelector(".engine-model-resource-status"),c=v?.querySelector(".engine-viewport-webgl");return{status:s?.textContent?.slice(0,8192)??null,retry:!!s?.querySelector("button"),canvas:c?{...c.dataset}:null,visibility:document.visibilityState}})()');
    const readinessImage=await cdp.call('Page.captureScreenshot',{format:'png'}),readinessPath=join(out,'readiness.png');writeFileSync(readinessPath,Buffer.from(readinessImage.data,'base64'));artifacts.push(readinessPath);
    state.initialGeometry=state.beforeGeometry;state.coldReadiness=[];const coldStart=performance.now();let modelReady=false;
    while(performance.now()-coldStart<30000){const sample=await evaluate('(()=>{const v=document.querySelector(".game-runtime-editor > .engine-viewport"),c=v?.querySelector(".engine-viewport-webgl"),s=v?.querySelector(".engine-model-resource-status");return{tick:c?.dataset.renderTick,pending:c?.dataset.renderPending,backing:c?[c.width,c.height]:null,status:s?.textContent?.slice(0,8192)??null,retry:!!s?.querySelector("button")}})()');state.coldReadiness.push({elapsedMs:performance.now()-coldStart,...sample});if(sample.tick===String(state.initial.tick)&&sample.pending!=='true'&&sample.backing[0]===1280&&sample.backing[1]===720){modelReady=true;break;}await delay(200);}
    assert(modelReady,'ENGINE_PROFILE_COLD_RENDER_NOT_READY');state.beforeGeometry=await evaluate(geometry);checkGeometry(state.beforeGeometry);`);
replace("window.__n08Audio().liveCursors===32&&window.__n08Audio().contexts.every(s=>s===\"running\")", "window.__n08Audio().liveCursors===1&&window.__n08Audio().contexts.every(s=>s===\"running\")");
replace('failure:r.failure,nativeTick:window.__n08Tick', 'failure:r.failure,nativeTick:window.__n08Tick,runtimeStatus:window.__n08RuntimeStatus');
replace("assert.notEqual(progress.status, 'INVALID', JSON.stringify(progress));", `assert.notEqual(progress.status,'INVALID',JSON.stringify(progress));
      if(progress.runtimeStatus!=='running'){
        state.failedRuntime=await command('runtime.read_state');state.partialDraws=await evaluate('window.__n08Draws.report()');
        const picture=await cdp.call('Page.captureScreenshot',{format:'png'}),file=join(out,'failure.png');writeFileSync(file,Buffer.from(picture.data,'base64'));artifacts.push(file);saveState();
      }
      assert.equal(progress.runtimeStatus,'running',JSON.stringify(progress));`);
replace('progress.nativeTick >= 1320', 'progress.nativeTick >= 4200');
replace('assert.equal(state.runningGeometry.audio.liveCursors, 32);', 'assert.equal(state.runningGeometry.audio.liveCursors,1);');
replace("state.finalPaused = await command('runtime.pause');", "const pauseStart=performance.now();state.finalPaused=await command('runtime.pause');state.pause={roundTripMs:performance.now()-pauseStart,tick:state.finalPaused.tick};assert.equal(state.finalPaused.status,'paused');await delay(150);state.pause.afterHold=await evaluate('({tick:window.__n08Tick,status:window.__n08RuntimeStatus})');assert.equal(state.pause.afterHold.status,'paused');assert.equal(state.pause.afterHold.tick,state.pause.tick);");
replace('assert.deepEqual(state.finalPaused.renderSnapshot.payload.drawables.filter(row => row.visible), []);', 'assert(state.finalPaused.renderSnapshot.payload.drawables.some(row=>row.visible));');
replace('normalExit: true, observedOwners:', 'pause:state.pause, normalExit: true, observedOwners:');
replace("[process.argv[1], preparedPath, probe,", `[process.argv[1],import.meta.filename,${JSON.stringify(source)},${JSON.stringify(contract)},'docs/development/contracts/N08-ENGINE-PROFILE-RENDER-READINESS.json','docs/development/contracts/N08-ENGINE-PROFILE-COLD-READINESS.json','docs/development/contracts/N08-ENGINE-PROFILE-SCALAR-OBSERVER.json',preparedPath,probe,`);
replace("'docs/development/contracts/N08-ENGINE-PROFILE-SCALAR-OBSERVER.json',preparedPath", "'docs/development/contracts/N08-ENGINE-PROFILE-SCALAR-OBSERVER.json','docs/development/contracts/N08-ENGINE-PROFILE-FAILURE-STATE.json',preparedPath");
code = code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm, (_m, prefix, _q, path) => prefix + JSON.stringify(pathToFileURL(resolve(dirname(source), path)).href));
const generated = join(out, 'capture.mjs'); writeFileSync(generated, code);
writeFileSync(join(out, 'derivation.json'), JSON.stringify({ source, sha256: hashFile(source), contract, contractSha256: hashFile(contract), edits, generated, generatedSha256: hashFile(generated), scope: 'Original ownership, clock, retirement and12 corruption assertions preserved. Full4200 callback/commit window and exact original engine source; no qualification claim.' }, null, 2));
await import(pathToFileURL(generated).href);
