import assert from 'node:assert/strict';
import {readFileSync,existsSync} from 'node:fs';
import {runEngineGate} from './evidence.ts';
const paths=['scripts/engine/check-r15-controller-qualified-studio-frames.ts','scripts/fixtures/controller-viewport-capture.ts','studio/workspace/studio-command-registry.ts','studio/workspace/runtime-control-service.ts','studio/workspace/native-runtime-publication.ts','studio/workspace/runtime-publication-subscription.ts','scripts/engine/window-process-observation.ts','docs/design/R15-STUDIO-LIVE-WINDOW-MEASUREMENT-CONTRACT.json','docs/design/R15-RENDER-ANIMATION-CONTRACT.json'];
await runEngineGate('R15','r15-render-animation/1','studio-live-window-before','BASELINE',[{id:'original-real-runtime-closed-before-isolated-viewport-replay-live-scope-not-run',run(){
 const source=readFileSync(paths[0],'utf8');assert(source.includes('snapshots.push(host.renderSnapshot'));assert(source.indexOf('await host.close()')<source.indexOf('await captureControllerViewport'));
 const capture=readFileSync(paths[1],'utf8');assert(capture.includes("ipcMain.handle('frame-next'"));assert(capture.includes("snapshots.forEach"));assert(!capture.includes('onRuntimePublication'));
 assert(!existsSync('scripts/fixtures/controller-live-viewport-capture.ts'));
 return {actualLiveWholeProcess:'NOT_RUN',originalReplayScope:'REAL_RUNTIME_THEN_SEPARATE_REAL_VIEWPORT',scope:'Freeze missing live fixture scope and original normal publication/control sources, not a fabricated numeric failure.'};
}}],paths);
