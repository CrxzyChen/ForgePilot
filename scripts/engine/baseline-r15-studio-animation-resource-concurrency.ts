import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runEngineGate } from './evidence.ts';
const path='artifacts/engine-functional/R15/studio-live-cost/run-ecSmmf/result.json';
await runEngineGate('R15','r15-render-animation/1','studio-animation-resource-concurrency-before','BASELINE',[
 {id:'four-actual-non-overlapping-resource-worker-intervals-before-renderer-concurrency',run(){
  const r=JSON.parse(readFileSync(path,'utf8'));assert.equal(r.status,'PASS');assert.deepEqual(r.skips,[]);
  const raw=r.cases[0].details.raw.replace('studio.json','main-cost.json'),cost=JSON.parse(readFileSync(raw,'utf8'));
  const rows=cost.stages['main.resource.animationWorker'].startup;assert.equal(rows.length,4);
  for(let i=1;i<rows.length;i++)assert(rows[i].startedAtMs>=rows[i-1].endedAtMs);
  const source=readFileSync('studio/electron/renderer/animation-resource-loader.ts','utf8');assert(source.includes('private active: Entry | null = null'));assert(source.includes('this.disposed || this.active ||'));
  return {actualIntervals:rows,actualColdObservedMs:r.cases[0].details.coldObservedMs,rendererConcurrency:1,ownerWorkerCapacity:2,ordinaryNumericQualification:'NOT_RUN_NEW_SOURCE'};
 }}],['scripts/engine/baseline-r15-studio-animation-resource-concurrency.ts','docs/design/R15-STUDIO-ANIMATION-RESOURCE-CONCURRENCY-CONTRACT.json',path,'artifacts/engine-functional/r15-studio-live-cost/run-I83oIb/live/main-cost.json','studio/electron/renderer/animation-resource-loader.ts','studio/electron/renderer/EngineViewport.tsx','studio/electron/model-import-preview-requests.ts','studio/workspace/studio-command-registry.ts']);
