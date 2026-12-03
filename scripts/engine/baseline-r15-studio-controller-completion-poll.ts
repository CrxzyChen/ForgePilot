import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runEngineGate} from './evidence.ts';
await runEngineGate('R15','r15-render-animation/1','studio-controller-completion-poll-before','BASELINE',[{id:'original-RAF-only-existing-candidate-completion-and-whole-image-references',run(){
 const source=readFileSync('studio/electron/renderer/EngineViewport.tsx','utf8');assert(!source.includes('pollControllerPresentation'));
 return{mandatoryGpuSubmissionYield:true,originalWholeImageRunner:'scripts/engine/check-r15-studio-controller-prewarm.ts',historicalPrewarmStillRemoved:true};
}}],['scripts/engine/baseline-r15-studio-controller-completion-poll.ts','docs/design/R15-STUDIO-CONTROLLER-COMPLETION-POLL-CONTRACT.json','studio/electron/renderer/EngineViewport.tsx','studio/electron/renderer/webgl3d-renderer.ts','studio/electron/renderer/selected-skin-model-resource.ts','scripts/fixtures/controller-viewport-capture.ts','scripts/fixtures/controller-live-viewport-capture.ts','scripts/engine/check-r15-studio-controller-prewarm.ts','artifacts/engine-functional/R15/studio-controller-prewarm-pixels-before/run-Hfuis8/result.json','artifacts/engine-functional/R15/studio-controller-prewarm-original-overlap/run-dFhYre/result.json']);
