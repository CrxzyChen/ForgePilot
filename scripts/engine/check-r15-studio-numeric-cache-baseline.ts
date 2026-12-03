import assert from'node:assert/strict';import{existsSync,readFileSync}from'node:fs';
import{runEngineGate,hashFile}from'./evidence.ts';
const measured='artifacts/engine-functional/R15/controller-async-short-frames/run-vKViCN/result.json',diagnostic='artifacts/r15-controller-phases-kT3qmP/diagnostic.json',raw=JSON.parse(readFileSync(measured,'utf8'));
await runEngineGate('R15','r15-render-animation/1','studio-numeric-cache-before','BASELINE',[
 {id:'current-default-totalCPU-failure-and-frame-local-recomputation-before-context-cache',run(){
  assert.equal(raw.status,'PASS');assert.deepEqual(raw.failures,[]);assert.deepEqual(raw.skips,[]);assert.deepEqual(raw.changedInputs,[]);
  for(const[p,h]of Object.entries({...raw.hashes,...raw.artifactHashes}))assert.equal(hashFile(p),h,p);
  const m=raw.cases[0].details;assert.equal(m.actualFrames,252);assert.equal(m.warmFrames,120);assert.equal(m.measuredFrames,132);assert.equal(m.processingP95Ms,33.5);assert(m.processingP95Ms>16.7);
  const d=JSON.parse(readFileSync(diagnostic,'utf8'));assert.equal(d.work.model_matrices_prepared,672);
  assert.equal(existsSync('studio/electron/renderer/studio-presentation-numeric-cache.ts'),false);
  assert(readFileSync('studio/electron/renderer/webgl3d-renderer.ts','utf8').includes('const matrixFrame = new StudioFrameMatrixCache('));
  return{measurement:measured,diagnostic,scope:'Actual current short default-path CPU and measured per-frame672 matrix recomputations; context cache absent. This freezes failure evidence, not parent performance acceptance.'};
 }}
],['scripts/engine/check-r15-studio-numeric-cache-baseline.ts','docs/design/R15-STUDIO-PRESENTATION-NUMERIC-CACHE-CONTRACT.json',...Object.keys(raw.hashes),'studio/electron/renderer/studio-frame-matrix-cache.ts','studio/engine-math/conservative-frustum.ts',measured,diagnostic],()=>[...Object.keys(raw.artifactHashes)]);
