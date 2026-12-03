import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runEngineGate,hashFile} from './evidence.ts';
const measurement='artifacts/engine-functional/R15/controller-live-studio-window/run-shyNHa/result.json',r=JSON.parse(readFileSync(measurement,'utf8'));assert.equal(r.status,'PASS');assert.deepEqual(r.changedInputs,[]);assert.deepEqual(r.skips,[]);for(const[p,h]of Object.entries(r.artifactHashes))assert.equal(hashFile(p),h);
await runEngineGate('R15','r15-render-animation/1','studio-same-host-cycles-before','BASELINE',[{id:'normal-three-window-rss-cpu-scope-does-not-establish-surviving-host-reopen-growth',run(){
 assert.equal(r.cases[0].details.measurements.length,3);assert(r.cases[0].details.measurements.every((m:any)=>m.postCycleRssGrowth==='NOT_RUN'));assert(!readFileSync('scripts/fixtures/controller-live-viewport-capture.ts','utf8').includes('liveCycleProgress'));return{measurement,repetitions:3,postCycleGrowth:'NOT_IMPLEMENTED_NOT_MEASURED'};
}}],['scripts/engine/baseline-r15-studio-same-host-cycles.ts','docs/design/R15-STUDIO-SAME-HOST-CYCLE-MEASUREMENT-CONTRACT.json','scripts/fixtures/controller-live-viewport-capture.ts','scripts/engine/check-r15-controller-live-studio-window.ts','scripts/engine/window-process-observation.ts',measurement]);
