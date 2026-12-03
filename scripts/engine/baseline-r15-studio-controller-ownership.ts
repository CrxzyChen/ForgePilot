import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runEngineGate} from './evidence.ts';
await runEngineGate('R15','r15-render-animation/1','studio-controller-ownership-before','BASELINE',[{id:'original-detached-controller-copy-at-both-decoder-and-viewport',run(){
 const bridge=readFileSync('studio/presentation/native-render-bridge.ts','utf8'),viewport=readFileSync('studio/electron/renderer/webgl-controller-model-resource.ts','utf8');
 assert(bridge.includes('copyNativeControllerRender(patch.controller)'));
 assert.equal(viewport.match(/copyNativeControllerRender\(raw\)/g)?.length,2);
 return{defaultMeasurement:'artifacts/engine-functional/R15/controller-studio-input-pixel/run-sz4BoM/result.json',diagnostic:'artifacts/engine-functional/R15/studio-live-cost/run-0xzQ2Z/result.json',scope:'Repeated trusted same-realm copy remains; cross-process packets are untrusted.'};
}}],['studio/resource-validation/native-controller-render.ts','studio/resource-validation/native-animation-pose.ts','studio/presentation/native-render-bridge.ts','studio/electron/renderer/webgl-controller-model-resource.ts','docs/design/R15-STUDIO-CONTROLLER-OWNERSHIP-CONTRACT.json','artifacts/engine-functional/R15/controller-studio-input-pixel/run-sz4BoM/result.json','artifacts/engine-functional/R15/studio-live-cost/run-0xzQ2Z/result.json']);
