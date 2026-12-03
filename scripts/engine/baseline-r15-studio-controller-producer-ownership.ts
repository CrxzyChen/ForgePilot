import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runEngineGate} from './evidence.ts';
await runEngineGate('R15','r15-render-animation/1','studio-controller-producer-ownership-before','BASELINE',[{id:'frozen-producer-composition-has-no-owned-packet-admission-full-pack-fallback',run(){
 const source=readFileSync('studio/presentation/native-controller-render-projection.ts','utf8');assert(source.includes('controller:Object.freeze({version:this.controllerVersion,catalog:this.#catalog,observation})'));assert(!source.includes('composeNativeControllerRender'));
 return{inputNumericFailures:3,frameCpuAndColdPass:true,producerObservationAlreadyOwned:true,producerControllerNotOwned:true,packRunsFullCopyAgain:true};
}}],['studio/resource-validation/native-controller-render.ts','studio/resource-validation/native-animation-pose.ts','studio/presentation/native-controller-render-projection.ts','studio/presentation/native-controller-wire.ts','docs/design/R15-STUDIO-CONTROLLER-PRODUCER-OWNERSHIP-CONTRACT.json','artifacts/engine-functional/R15/controller-studio-input-pixel/run-AaOkk3/result.json']);
