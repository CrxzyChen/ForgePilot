import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runEngineGate } from './evidence.ts';
const receipt='artifacts/engine-functional/R15/studio-live-cost/run-frzah4/result.json';
await runEngineGate('R15','r15-render-animation/1','studio-render-publication-delta-before','BASELINE',[
 {id:'actual-live-full-payload-copy-cost-before-internal-delta-construction',run(){
  const r=JSON.parse(readFileSync(receipt,'utf8'));assert.equal(r.status,'PASS');assert.equal(r.cases.length,1);assert.deepEqual(r.skips,[]);
  const stage=r.cases[0].details.summaries.find((s:any)=>s.stage==='main.publication.encode');assert.equal(stage.rows,600);assert(stage.meanMs>0);
  const source=readFileSync('studio/workspace/native-runtime-publication.ts','utf8');assert(source.includes('snapshot: structuredClone(snapshot)'));assert(!source.includes("kind: 'delta'"));
  return {receipt,stage,actualDefaultInput:'artifacts/engine-functional/R15/controller-studio-input-pixel/run-5i3Kqt/result.json',defaultPerformance:'NOT_RUN_NEW_SOURCE',delta:'NOT_IMPLEMENTED'};
 }}],['scripts/engine/baseline-r15-studio-render-publication-delta.ts','docs/design/R15-STUDIO-RENDER-PUBLICATION-DELTA-CONTRACT.json',receipt,'studio/workspace/native-runtime-publication.ts','studio/presentation/native-render-bridge.ts','studio/workspace/runtime-publication-subscription.ts','studio/resource-validation/native-controller-render.ts']);
