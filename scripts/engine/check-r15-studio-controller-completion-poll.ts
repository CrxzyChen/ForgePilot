import assert from 'node:assert/strict';
import {mkdirSync,mkdtempSync,readFileSync} from 'node:fs';
import {join,dirname,resolve} from 'node:path';
import {spawnSync} from 'node:child_process';
import {build} from 'esbuild';
import {captureControllerViewport} from '../fixtures/controller-viewport-capture.ts';
import {runEngineGate,hashFile} from './evidence.ts';
const originalPath='artifacts/engine-functional/R15/studio-controller-prewarm-before/run-fr4SlR/result.json',original=JSON.parse(readFileSync(originalPath,'utf8'));
const oldCases=JSON.parse(readFileSync(original.cases[0].details.path,'utf8'));
const resourceReferencePath='artifacts/engine-functional/R15/studio-controller-prewarm-pixels-before/run-Hfuis8/result.json';
const resourceReference=JSON.parse(readFileSync(resourceReferencePath,'utf8'));
mkdirSync('artifacts/engine-functional/r15-completion-poll',{recursive:true});const out=mkdtempSync(resolve('artifacts/engine-functional/r15-completion-poll/run-')),files:string[]=[];
const deps=await build({entryPoints:['scripts/engine/check-r15-studio-controller-completion-poll.ts','studio/electron/renderer/EngineViewport.tsx','studio/model/model-import-preview-worker.ts'],bundle:true,platform:'node',format:'esm',packages:'external',write:false,outdir:'unused-completion-deps',metafile:true,logLevel:'silent'});
await runEngineGate('R15','r15-render-animation/1','studio-controller-completion-poll','CONSTRUCTION_ORIGINAL_IMAGES_AND_ONE_TIMER_LIFECYCLE_NOT_PERFORMANCE',[
 {id:'all-original-async-and-overlap121135-whole-image-identities-and-assertions',run(){
  const child=spawnSync(process.execPath,['scripts/engine/check-r15-studio-controller-prewarm.ts'],{encoding:'utf8',windowsHide:true,timeout:120000,maxBuffer:4*1024*1024});assert.equal(child.status,0,child.stdout+child.stderr);
  const directory=child.stdout.match(/D:\\game-creator\\artifacts\\[^\r\n]+/)?.[0]?.trim();assert(directory);const path=join(directory,'result.json'),r=JSON.parse(readFileSync(path,'utf8'));assert.equal(r.status,'PASS');assert.deepEqual(r.skips,[]);assert.deepEqual(r.changedInputs,[]);for(const[p,h]of Object.entries(r.artifactHashes))assert.equal(hashFile(p),h);
  return{path,originalCases:r.cases.map((c:any)=>({id:c.id,details:c.details})),originalAssertionsUnchanged:true};
 }},
 {id:'actual-two-context-resize-device-and-close-one-outstanding-completion-and-no-new-candidate',async run(){
  const reports=[];
  for(const reference of original.cases[0].details.reports){
   const root=resourceReference.cases[0].details.reports.find((r:any)=>r.existingNonPreservedContext===reference.existingNonPreservedContext)?.root;assert.equal(typeof root,'string');
   const snapshots=[0,1,2].map(i=>{const path=join(dirname(reference.raw),'frame-'+i+'.json');assert.equal(hashFile(path),oldCases.artifactHashes[path]);return JSON.parse(readFileSync(path,'utf8'));});
   const dir=join(out,reference.existingNonPreservedContext?'existing':'preserved');const raw=await captureControllerViewport(dir,root,snapshots,files,true,false,false,true,reference.existingNonPreservedContext),r=JSON.parse(readFileSync(raw,'utf8')),p=r.asyncProbe;
   assert(p.completionScheduled>0);assert(p.completionFired>0);assert.equal(p.peakCompletionPending,1);assert.equal(p.completionPending,0);assert.equal(p.completionScheduled,p.completionFired+p.completionCanceled);assert.equal(p.completionNewFence,0);
   assert.equal(p.blockingWaits,0);assert.equal(p.readbacksBeforeReady,0);assert.equal(p.fences,p.deleted);assert.equal(p.ownedSyncs,0);assert.deepEqual(p.errors,[]);assert.equal(p.pendingWithoutFailure,p.forcedPending);assert(p.inputDispatches>=3);
   assert.equal(r.release.owned,0);assert.deepEqual(r.before,r.after);assert.deepEqual(r.stable.before.work,r.stable.after.work);assert(r.lifecycle.device.actualDeviceLost);assert(r.lifecycle.device.actualDeviceRestored);
   assert(readFileSync(join(dir,'before-device.png')).equals(readFileSync(join(dir,'after-device.png'))),'Real device restoration changed complete frame');
   reports.push({raw,probe:p,lifecycle:r.lifecycle,trackedAfterClose:r.release.owned});
  }
  return{reports,scope:'Actual ordinary component and workers; injected readiness/real device loss, both context modes. Diagnostic compositor synchronization retains original whole images; endpoint timing independent.'};
 }}
],['scripts/engine/check-r15-studio-controller-completion-poll.ts',...Object.keys(deps.metafile!.inputs),originalPath,original.cases[0].details.path,resourceReferencePath,'docs/design/R15-STUDIO-CONTROLLER-COMPLETION-POLL-CONTRACT.json','docs/design/R15-STUDIO-COMPLETION-COMPOSED-CAPTURE-ADDENDUM.json','artifacts/engine-functional/R15/studio-controller-completion-poll-before/run-1g1PRA/result.json','target/debug/game-runtime.exe','target/debug/kernelctl.exe','target/debug/ai-game-player.exe'],()=>files);
