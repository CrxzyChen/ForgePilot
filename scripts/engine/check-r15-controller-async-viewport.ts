import assert from 'node:assert/strict';
import {mkdirSync,mkdtempSync,readFileSync,readdirSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {build} from 'esbuild';
import {createControllerAttachmentProjectFixture} from './controller-attachment-project-fixture.ts';
import {NativeProjectSession} from '../../studio/workspace/project-session-service.ts';
import {captureControllerViewport} from '../fixtures/controller-viewport-capture.ts';
import {nativeRuntimeEvidenceSources} from '../r10/native-runtime-sources.ts';
import {runEngineGate} from './evidence.ts';
import type {RuntimeRenderSnapshot} from '../../studio/contracts/runtime-session-protocol.ts';
mkdirSync('artifacts/engine-functional/r15-controller-async-viewport',{recursive:true});
const out=mkdtempSync(resolve('artifacts/engine-functional/r15-controller-async-viewport/run-')),files:string[]=[];
const deps=await build({entryPoints:['scripts/engine/check-r15-controller-async-viewport.ts','studio/electron/renderer/EngineViewport.tsx','studio/workspace/studio-command-registry.ts','studio/model/model-import-preview-worker.ts'],bundle:true,platform:'node',format:'esm',packages:'external',write:false,outdir:'unused-async-viewport',metafile:true,logLevel:'silent'});
await runEngineGate('R15','r15-render-animation/1','controller-async-viewport','NORMAL_VIEWPORT_ACTUAL_FOLLOWERS_PENDING_COMPOSED_FRAME_INPUT_DISPATCH_NOT_PERFORMANCE',[
 {id:'actual-source7-default-worker-paused-completion-retains-whole-composed-frame-before-full-validation',async run(){
  const f=createControllerAttachmentProjectFixture(out),host=await NativeProjectSession.open(f.root,resolve('target/debug/game-runtime.exe'),{render:true}),snapshots:RuntimeRenderSnapshot[]=[];
  try{snapshots.push(host.renderSnapshot(1,0)!);for(let tick=1;tick<=600;tick++){
    assert.equal((await host.advance([[]])).failure,null);if([121,135,241,300,301,331,421,480,600].includes(tick))snapshots.push(host.renderSnapshot(1,tick)!);
  }}finally{await host.close();}
  files.push(...readdirSync(f.root,{recursive:true,withFileTypes:true}).filter(e=>e.isFile()).map(e=>join(e.parentPath,e.name)));
  const reports=[];
  for(const existingNonPreservedContext of [false,true]){
  const captureOut=join(out,existingNonPreservedContext?'existing-context':'new-context');
  const raw=await captureControllerViewport(captureOut,f.root,snapshots,files,false,false,false,true,existingNonPreservedContext),r=JSON.parse(readFileSync(raw,'utf8'));
  assert.equal(r.samples.length,10);assert.deepEqual(r.samples.map((s:any)=>s.tick),snapshots.map(s=>s.tick));
  for(const sample of r.samples){assert.equal(sample.selected.gpu.residentDrawables,128);assert.equal(sample.selected.gpu.pendingOutputs,0);assert.equal(sample.selected.cadence.pendingActors,0);assert.equal(sample.selected.actors.length,32);assert.equal(sample.selected.context.preserveDrawingBuffer,!existingNonPreservedContext);assert.equal(sample.selected.context.retainedDefaultColourBytesEstimate,existingNonPreservedContext?0:1280*720*4);}
  const p=r.asyncProbe;assert(p.fences>=10);assert.equal(p.fences,p.deleted);assert.equal(p.ownedSyncs,0);assert.equal(p.blockingWaits,0);assert.equal(p.readbacksBeforeReady,0);assert.deepEqual(p.errors,[]);
  assert(p.delayedFences>=10);assert(p.forcedPending>=p.delayedFences*3);assert.equal(p.pendingWithoutFailure,p.forcedPending);assert(p.lastPublishedTickChecks>=27);assert(p.unchangedComposedFrames>=9);assert(p.inputDispatches>=10);
  assert.equal(r.samples.at(-1).selected.gpu.deformations,r.samples.at(-1).selected.gpu.batchValidatedOutputs,'Fault probe caused a hidden failed/canceled GPU transaction');
  assert.equal(r.release.owned,0);assert.deepEqual(r.before,r.after);assert.deepEqual(r.stable.before.work,r.stable.after.work);
  assert.equal(r.stable.before.selected.gpu.deformations,r.stable.after.selected.gpu.deformations);
  assert.equal(r.responses.length,4);assert(r.responses.every((v:any)=>v.controller==='native-controller-resource-preview/1'&&v.guards.length===9));
  reports.push({raw,existingNonPreservedContext,probe:p});
  }
  return{reports,sourceTicks:600,actualNormalFrames:20,actors:32,parts:128,followers:32,trackedAfterClose:0,scope:'Actual normal owner/workers and EngineViewport, new preserved and existing non-preserved contexts; injected readiness delays plus actual browser-composed PNG hashes and zero-timeout fences. Authoritative host stopped during capture, proving completion redraws need no Tick. Input dispatch is not input-to-photon latency; parent performance NOT_RUN.'};
 }}
],['scripts/engine/check-r15-controller-async-viewport.ts','scripts/fixtures/controller-viewport-capture.ts','docs/design/R15-CONTROLLER-STUDIO-ASYNC-CANDIDATE-CONTRACT.json','docs/design/R15-STUDIO-CONTEXT-RETENTION-CONTRACT.json',...Object.keys(deps.metafile!.inputs),...nativeRuntimeEvidenceSources(),'target/debug/game-runtime.exe','target/debug/kernelctl.exe','target/debug/ai-game-player.exe'],()=>{
  for(const entry of readdirSync(out,{recursive:true,withFileTypes:true}))if(entry.isFile()&&(entry.name.startsWith('probe-')&&entry.name.endsWith('.png')||entry.name==='studio-failure.json'))files.push(join(entry.parentPath,entry.name));return files;
});
