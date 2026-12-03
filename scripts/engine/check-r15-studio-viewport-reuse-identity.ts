import assert from 'node:assert/strict';
import {mkdirSync,mkdtempSync,readFileSync} from 'node:fs';
import {dirname,join,resolve} from 'node:path';
import {spawnSync} from 'node:child_process';
import {build} from 'esbuild';
import {captureControllerViewport} from '../fixtures/controller-viewport-capture.ts';
import {runEngineGate,hashFile} from './evidence.ts';
const baselinePath='artifacts/engine-functional/R15/studio-viewport-reuse-identity-before/run-P67xEE/result.json',baseline=JSON.parse(readFileSync(baselinePath,'utf8'));
const originalPath='artifacts/engine-functional/R15/studio-controller-prewarm-before/run-fr4SlR/result.json',original=JSON.parse(readFileSync(originalPath,'utf8')),oldCases=JSON.parse(readFileSync(original.cases[0].details.path,'utf8'));
const resourceReferencePath='artifacts/engine-functional/R15/studio-controller-prewarm-pixels-before/run-Hfuis8/result.json',resources=JSON.parse(readFileSync(resourceReferencePath,'utf8'));
mkdirSync('artifacts/engine-functional/r15-viewport-reuse-identity',{recursive:true});const out=mkdtempSync(resolve('artifacts/engine-functional/r15-viewport-reuse-identity/run-')),files:string[]=[];
const deps=await build({entryPoints:['scripts/engine/check-r15-studio-viewport-reuse-identity.ts','studio/electron/renderer/EngineViewport.tsx','studio/model/model-import-preview-worker.ts'],bundle:true,platform:'node',format:'esm',packages:'external',write:false,outdir:'unused-viewport-reuse-deps',metafile:true,logLevel:'silent'});
await runEngineGate('R15','r15-render-animation/1','studio-viewport-reuse-identity','CONSTRUCTION_ACTUAL_UNCHANGED_IMAGE_AND_NO_STATUS_ONLY_DRAW_NOT_PERFORMANCE',[
 {id:'all-original-async-and-overlap121135-images-and-assertions-retained',run(){
  const child=spawnSync(process.execPath,['scripts/engine/check-r15-studio-controller-prewarm.ts'],{encoding:'utf8',windowsHide:true,timeout:120000,maxBuffer:4*1024*1024});assert.equal(child.status,0,child.stdout+child.stderr);
  const directory=child.stdout.match(/D:\\game-creator\\artifacts\\[^\r\n]+/)?.[0]?.trim();assert(directory);const path=join(directory,'result.json'),r=JSON.parse(readFileSync(path,'utf8'));assert.equal(r.status,'PASS');assert.deepEqual(r.changedInputs,[]);assert.deepEqual(r.skips,[]);for(const[p,h]of Object.entries(r.artifactHashes))assert.equal(hashFile(p),h);
  return{path,cases:r.cases.map((c:any)=>({id:c.id,details:c.details})),originalAssertionsUnchanged:true};
 }},
 {id:'two-context-twelve-sequence-updates-no-new-draw-exact-image-clone-invalidation-resize-and-real-device',async run(){
  const reports=[];
  for(const reference of original.cases[0].details.reports){
   const root=resources.cases[0].details.reports.find((r:any)=>r.existingNonPreservedContext===reference.existingNonPreservedContext)?.root;assert.equal(typeof root,'string');
   const snapshots=[0,1,2].map(i=>{const path=join(dirname(reference.raw),'frame-'+i+'.json');assert.equal(hashFile(path),oldCases.artifactHashes[path]);return JSON.parse(readFileSync(path,'utf8'));});
   const dir=join(out,reference.existingNonPreservedContext?'existing':'preserved'),raw=await captureControllerViewport(dir,root,snapshots,files,true,false,false,true,reference.existingNonPreservedContext,false,undefined,true),r=JSON.parse(readFileSync(raw,'utf8'));
   assert.equal(r.samples.length,3);assert.deepEqual(r.samples.map((s:any)=>s.tick),[0,121,135]);
   const a=r.stable.before.selected.cadence.presentedFrames,b=r.stable.after.selected.cadence.presentedFrames;assert.equal(a,b,'Status-only sequence reuse scheduled full draw');
   assert.equal(r.stable.before.selected.gpu.deformations,r.stable.after.selected.gpu.deformations);assert.deepEqual(r.stable.before.work,r.stable.after.work);
   assert(readFileSync(join(dir,'stable-before.png')).equals(readFileSync(join(dir,'stable-after.png'))),'Status-only sequence reuse changed complete composed image');
   assert(r.clonePresentation.after.selected.cadence.presentedFrames>r.clonePresentation.before.selected.cadence.presentedFrames,'IPC-like cloned payload incorrectly reused old identity');
   assert(r.lifecycle.device.actualDeviceLost);assert(r.lifecycle.device.actualDeviceRestored);assert(readFileSync(join(dir,'before-device.png')).equals(readFileSync(join(dir,'after-device.png'))));
   assert.equal(r.release.owned,0);assert.deepEqual(r.asyncProbe.errors,[]);assert.equal(r.asyncProbe.blockingWaits,0);assert.equal(r.asyncProbe.readbacksBeforeReady,0);assert.equal(r.asyncProbe.fences,r.asyncProbe.deleted);
   const old=baseline.cases[0].details.reports.find((p:any)=>p.path===reference.raw);assert(old&&old.redundantPresentations===22);
   reports.push({raw,statusOnlyUpdates:12,originalRedundantPresentations:old.redundantPresentations,currentRedundantPresentations:b-a,wholeImageBefore:hashFile(join(dir,'stable-before.png')),wholeImageAfter:hashFile(join(dir,'stable-after.png')),clonedPayloadPresented:true,realDeviceRestored:true,trackedAfterClose:0});
  }return{reports,scope:'Actual ordinary renderer/workers, no skipped Tick/payload or owner publication. Original exact captures and pending-input assertions retained; CPU/input qualification independent.'};
 }}
],['scripts/engine/check-r15-studio-viewport-reuse-identity.ts',...Object.keys(deps.metafile!.inputs),baselinePath,originalPath,original.cases[0].details.path,resourceReferencePath,'docs/design/R15-STUDIO-VIEWPORT-REUSE-IDENTITY-CONTRACT.json','target/debug/game-runtime.exe','target/debug/kernelctl.exe','target/debug/ai-game-player.exe'],()=>files);
