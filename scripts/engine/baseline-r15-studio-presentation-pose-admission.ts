import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runEngineGate,hashFile} from './evidence.ts';
const reference='artifacts/engine-functional/R15/studio-controller-number-wire-before/run-Wr43Yi/result.json',original=JSON.parse(readFileSync(reference,'utf8')),frames:string[]=original.cases[0].details.frames;
for(const p of frames)assert.equal(hashFile(p),original.hashes[p]);
await runEngineGate('R15','r15-render-animation/1','studio-presentation-pose-admission-before','BASELINE',[{id:'original-eager-renderer-materialization-and-full-copy-before-full32actor-receipt',run(){
 const decoder=readFileSync('studio/presentation/native-controller-wire.ts','utf8');assert(decoder.includes('return ownNativeControllerRender({version:'));return{frames,rendererEagerOriginal:true,mutableCopyUnchanged:true,inputFailures:2};
}}],['scripts/engine/baseline-r15-studio-presentation-pose-admission.ts','docs/design/R15-STUDIO-PRESENTATION-POSE-ADMISSION-CONTRACT.json','studio/presentation/native-controller-wire.ts','studio/resource-validation/native-controller-render.ts','studio/resource-validation/native-controller-number-admission.ts','studio/resource-validation/native-animation-pose.ts','studio/workspace/native-runtime-controller-transport.ts','studio/presentation/native-controller-render-transport.ts',reference,...frames,'artifacts/engine-functional/R15/controller-studio-input-pixel/run-xVg348/result.json','artifacts/engine-functional/R15/studio-live-cost/run-FcTpD9/result.json']);
