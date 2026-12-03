import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runEngineGate} from './evidence.ts';
await runEngineGate('R15','r15-render-animation/1','studio-tick-deadline-before','BASELINE',[{id:'original-busy-skipping-interval-and-current-actual-input-timeline',run(){
 const source=readFileSync('studio/workspace/runtime-control-service.ts','utf8');assert(source.includes('this.#timer = setInterval'));assert(source.includes("if (this.#busy || this.#status !== 'running') return"));
 const path='artifacts/engine-functional/R15/studio-live-cost/run-f5z1x4/result.json',r=JSON.parse(readFileSync(path,'utf8'));assert.equal(r.status,'PASS');return{path,timeline:r.cases[0].details.timelineSummaries,qualification:'DIAGNOSTIC_NOT_DEFAULT'};
}}],['studio/workspace/runtime-control-service.ts','docs/design/R15-STUDIO-TICK-DEADLINE-CONTRACT.json','artifacts/engine-functional/R15/studio-live-cost/run-f5z1x4/result.json']);
