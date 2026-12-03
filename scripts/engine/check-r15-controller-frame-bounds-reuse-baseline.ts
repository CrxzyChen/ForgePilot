import assert from 'node:assert/strict';import {existsSync,readFileSync} from 'node:fs';import {runEngineGate,hashFile} from './evidence.ts';
const measured='artifacts/engine-functional/R15/controller-async-short-frames/run-3T4H2z/result.json';
await runEngineGate('R15','r15-render-animation/1','controller-frame-bounds-reuse-before','BASELINE',[
 {id:'current-demand-recomputes-owned-frame-bounds-and-current-defaultCPU-over-budget',run(){
  assert.equal(existsSync('studio/electron/renderer/controller-frame-bounds-cache.ts'),false);
  const source=readFileSync('studio/electron/renderer/webgl-controller-model-resource.ts','utf8');assert(source.includes('.bounds.transformed(frame.packedPalette('));
  const r=JSON.parse(readFileSync(measured,'utf8'));assert.equal(r.status,'PASS');for(const k of ['failures','skips','changedInputs'])assert.deepEqual(r[k],[]);
  for(const[p,h]of Object.entries({...r.hashes,...r.artifactHashes}))assert.equal(hashFile(p),h,p);
  assert(r.cases[0].details.processingP95Ms>16.7);
  return{measured,processingP95Ms:r.cases[0].details.processingP95Ms,ownedPaletteAlreadyReusedButBoundsNotReused:true,scope:'Current default CPU and exact current demand-source baseline; frame-bounds cache absent. Not parent acceptance.'};
 }}
],['scripts/engine/check-r15-controller-frame-bounds-reuse-baseline.ts','docs/design/R15-CONTROLLER-FRAME-BOUNDS-REUSE-CONTRACT.json','studio/electron/renderer/webgl-controller-model-resource.ts',measured]);
