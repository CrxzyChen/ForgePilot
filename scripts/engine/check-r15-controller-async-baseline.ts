import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {join} from 'node:path';
import {build} from 'esbuild';
import {SelectedSkinOutputPool} from '../../studio/electron/renderer/selected-skin-output-pool.ts';
import {runEngineGate,hashFile} from './evidence.ts';
const diagnostic='artifacts/r15-controller-phases-clUQRY/diagnostic.json',d=JSON.parse(readFileSync(diagnostic,'utf8')),actual=JSON.parse(readFileSync(d.report,'utf8'));
const deps=await build({entryPoints:['studio/electron/renderer/EngineViewport.tsx','studio/workspace/studio-command-registry.ts','studio/model/model-import-preview-worker.ts'],bundle:true,platform:'node',format:'esm',packages:'external',outdir:'unused-async-baseline-deps',write:false,metafile:true,logLevel:'silent'});
const walk=(dir:string)=>readdirSync(dir,{recursive:true,withFileTypes:true}).filter(e=>e.isFile()).map(e=>join(e.parentPath,e.name));
await runEngineGate('R15','r15-render-animation/1','controller-async-before','BASELINE',[{id:'actual-current-normal-full-readback-synchronous-pool-and-unavailable-deferred-candidate',run(){
 assert.equal(d.status,'MEASURED_DIAGNOSTIC_NOT_ACCEPTANCE');assert.equal(d.sourceHostSha256,hashFile('scripts/fixtures/controller-viewport-capture.ts'));
 assert.equal(d.frames,252);assert.equal(d.phaseSamples,128);assert(d.p95>16.7);assert(d.subcosts.selected_output_acquire>0);assert(d.methods.getError>0);assert(d.methods.getBufferSubData>0);
 assert.equal(actual.status,'PASS');assert.equal(actual.release.owned,0);assert.equal(actual.samples.length,64);assert.equal(actual.samples[0].tick,150);assert.equal(actual.samples.at(-1).tick,213);
 assert(actual.samples.every((s:any)=>s.selected.gpu.residentDrawables===128&&s.selected.cadence.residentActors===32));assert(actual.samples.at(-1).selected.gpu.batchReadbacks>0);
 assert.equal(typeof (SelectedSkinOutputPool.prototype as any).beginAsyncBatch,'undefined');
 return{diagnostic,report:d.report,sourceTicks:[150,213],actualPresentedFrames:252,frameP95Ms:d.p95,selectedOutputAcquireP95Ms:d.subcosts.selected_output_acquire,aggregateGetErrorP95Ms:d.methods.getError,actualFullReadbackP95Ms:d.methods.getBufferSubData,deferredCandidate:'UNAVAILABLE',scope:'Frozen current short diagnostic and synchronous API absence; not isolated parent reference/performance qualification. Full output validation remains required.'};
}}],['scripts/engine/check-r15-controller-async-baseline.ts','docs/design/R15-CONTROLLER-STUDIO-ASYNC-CANDIDATE-CONTRACT.json','scripts/fixtures/controller-viewport-capture.ts',...Object.keys(deps.metafile!.inputs),'target/release/game-runtime.exe','target/debug/ai-game-player.exe',diagnostic,d.report],()=>walk('artifacts/r15-controller-phases-clUQRY'));
