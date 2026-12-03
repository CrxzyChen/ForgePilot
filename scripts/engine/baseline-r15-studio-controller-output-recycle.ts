import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runEngineGate } from './evidence.ts';
const raw='artifacts/engine-functional/r15-controller-studio-input-pixel/run-x6namA/rep-0/live/studio.json';
await runEngineGate('R15','r15-render-animation/1','studio-controller-output-recycle-before','BASELINE',[
 {id:'actual-default49280output-allocations-before-private-unleased-recycle',run(){const r=JSON.parse(readFileSync(raw,'utf8')),g=r.profile.finalSelected.gpu;assert.equal(g.outputBufferAllocations,49280);assert.equal(g.deformations,49280);assert.equal(g.residentUniqueOutputs,128);assert.equal(g.batchValidatedOutputs,49280);assert.equal(r.release.owned,0);
  const source=readFileSync('studio/electron/renderer/selected-skin-output-pool.ts','utf8');assert(source.includes('this.gl.deleteBuffer(row.buffer); this.rowCount--'));return {raw,actualGpu:g,actualFrames:r.profile.rows.length,sourceTicks:r.profile.progress.tick,recycle:'NOT_IMPLEMENTED',numericPerformance:'NOT_RUN_NEW_SOURCE'};
 }}],['scripts/engine/baseline-r15-studio-controller-output-recycle.ts','docs/design/R15-STUDIO-CONTROLLER-OUTPUT-RECYCLE-CONTRACT.json',raw,'studio/electron/renderer/selected-skin-output-pool.ts','studio/electron/renderer/webgl-animation-skinner.ts','studio/electron/renderer/selected-skin-model-resource.ts','studio/electron/renderer/controller-gpu-candidate.ts']);
