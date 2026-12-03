import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runEngineGate} from './evidence.ts';
await runEngineGate('R15','r15-render-animation/1','studio-worker-controller-wire-before','BASELINE',[{id:'current-object-worker-full-controller-publication-and-calibrated-stage-receipts',run(){
 const source=readFileSync('studio/workspace/runtime-session-worker.ts','utf8');assert(source.includes('render: renderEncoder.encode(session.renderSnapshot(0, 0)?.payload)'));assert(!source.includes('packNativeControllerRenderPatch'));
 for(const p of ['artifacts/engine-functional/R15/controller-studio-input-pixel/run-TH529A/result.json','artifacts/engine-functional/R15/studio-live-cost/run-EBiawI/result.json'])assert.equal(JSON.parse(readFileSync(p,'utf8')).status,'PASS');
 return{ordinaryWorkerObjectWire:true,inputNumericFailures:3,fullFrameCpuPasses:3,calibratedDiagnostic:'EBiawI',scope:'Nested async gap is not exclusive CPU attribution.'};
}}],['studio/workspace/runtime-session-worker.ts','studio/presentation/native-render-bridge.ts','studio/contracts/host-presentation.ts','studio/contracts/session-data.ts','studio/presentation/native-controller-wire.ts','docs/design/R15-STUDIO-WORKER-CONTROLLER-WIRE-CONTRACT.json','artifacts/engine-functional/R15/controller-studio-input-pixel/run-TH529A/result.json','artifacts/engine-functional/R15/studio-live-cost/run-EBiawI/result.json']);
