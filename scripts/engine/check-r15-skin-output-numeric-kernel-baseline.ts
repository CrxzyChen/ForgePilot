import assert from 'node:assert/strict';
import {existsSync,readFileSync} from 'node:fs';
import {runEngineGate,hashFile} from './evidence.ts';
const measured='artifacts/engine-functional/R15/controller-async-short-frames/run-4kJ9Rh/result.json';
await runEngineGate('R15','r15-render-animation/1','skin-output-numeric-kernel-before','BASELINE',[
 {id:'original-full-inline-validation-and-current-completeCPU-over-budget',run(){
  assert.equal(existsSync('studio/electron/renderer/skin-output-numeric-kernel.ts'),false);
  const source=readFileSync('studio/electron/renderer/selected-skin-output-pool.ts','utf8');
  assert(source.includes('for(const offset of [4,8,12])'));assert(source.includes('for(let j=0;j<16;j++)if(!Number.isFinite(output[i+j]))'));
  const r=JSON.parse(readFileSync(measured,'utf8'));assert.equal(r.status,'PASS');assert.equal(r.cases.length,1);
  for(const key of ['failures','skips','changedInputs'])assert.deepEqual(r[key],[]);
  for(const[p,h]of Object.entries({...r.hashes,...r.artifactHashes}))assert.equal(hashFile(p),h,p);
  const d=r.cases[0].details;assert.equal(d.actualFrames,252);assert.equal(d.measuredFrames,132);assert(d.processingP95Ms>16.7);
  return{measured,processingP95Ms:d.processingP95Ms,originalFullValidation:true,scope:'Current source and actual completeCPU failure baseline; numeric kernel not yet implemented. No parent qualification.'};
 }}
],['scripts/engine/check-r15-skin-output-numeric-kernel-baseline.ts','docs/design/R15-SKIN-OUTPUT-NUMERIC-KERNEL-CONTRACT.json','studio/electron/renderer/selected-skin-output-pool.ts',measured],()=>[]);
