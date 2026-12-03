import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runEngineGate,hashFile} from './evidence.ts';
const frameBaseline='artifacts/engine-functional/R15/studio-controller-number-wire-before/run-Wr43Yi/result.json';
const baseline=JSON.parse(readFileSync(frameBaseline,'utf8'));
const frames:string[]=baseline.cases[0].details.frames;
for(const p of frames)assert.equal(hashFile(p),baseline.hashes[p]);
await runEngineGate('R15','r15-render-animation/1','studio-controller-wire-reuse-before','BASELINE',[{
 id:'original-full-wire-validation-and-decoded-packet-reencoding',run(){
  const source=readFileSync('studio/presentation/native-controller-wire.ts','utf8');assert(!source.includes('decodedWires'));
  return{frames,originalFullDecoder:true,nativeBase64NotInstalled:true};
 }
}],['scripts/engine/baseline-r15-studio-controller-wire-reuse.ts','studio/presentation/native-controller-wire.ts','studio/resource-validation/native-controller-render.ts','studio/resource-validation/native-animation-pose.ts','docs/design/R15-STUDIO-CONTROLLER-WIRE-REUSE-CONTRACT.json',frameBaseline,...frames,'artifacts/engine-functional/R15/controller-studio-input-pixel/run-jtBVMK/result.json','artifacts/engine-functional/R15/studio-live-cost/run-I0NlmD/result.json','artifacts/engine-functional/R15/native-pose-f64-prototype/run-z2ynmO/result.json']);
