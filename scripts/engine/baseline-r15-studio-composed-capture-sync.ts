import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runEngineGate} from './evidence.ts';
const failure='artifacts/engine-functional/R15/studio-controller-prewarm/run-mi7xKz/result.json';
await runEngineGate('R15','r15-render-animation/1','studio-composed-capture-sync-before','BASELINE',[{id:'actual-publishing-callback-capture-race-preserves-frozen-tick0-versus121-hashes',run(){
 const r=JSON.parse(readFileSync(failure,'utf8'));assert.equal(r.status,'FAIL');assert(r.failures.some((f:any)=>f.error.includes('c3d21a32324f8f0f4ac219a4b8801db685147b0e71b8a465f5fc123437ec6b00')));assert(!readFileSync('studio/electron/renderer/EngineViewport.tsx','utf8').includes('pollControllerPresentation'));
 return{failure,productionCompletionTimerAbsent:true,reference121Unchanged:'95dee5753f390b1fabde3137974747867ce08bda79e0d8dc7ae6a7271da4886c'};
}}],['scripts/engine/baseline-r15-studio-composed-capture-sync.ts','scripts/fixtures/controller-viewport-capture.ts','scripts/engine/check-r15-studio-controller-prewarm.ts','studio/electron/renderer/EngineViewport.tsx','studio/electron/renderer/webgl3d-renderer.ts','docs/design/R15-STUDIO-COMPOSED-CAPTURE-SYNC-CONTRACT.json',failure,'artifacts/engine-functional/R15/studio-controller-prewarm-original-overlap/run-dFhYre/result.json']);
