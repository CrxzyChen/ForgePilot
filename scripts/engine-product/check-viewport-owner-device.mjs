import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {build} from 'esbuild';
import {captureControllerViewport} from '../fixtures/controller-viewport-capture.ts';
import {hashFile,runEngineGate} from '../engine/evidence.ts';
const read=p=>JSON.parse(readFileSync(p,'utf8'));
const overlapPath='artifacts/engine-functional/R15/studio-controller-prewarm/run-oAVJZm/result.json',overlap=read(overlapPath);
assert.equal(overlap.status,'PASS');const baselinePath=overlap.cases[0].details.path,baseline=read(baselinePath);assert.equal(baseline.status,'PASS');
for(const [p,h] of Object.entries(baseline.artifactHashes))assert.equal(hashFile(p),h,p);
const out=mkdtempSync(resolve('artifacts/engine-product/N08/viewport-owner-device-')),files=[];
const deps=await build({entryPoints:[import.meta.filename,'studio/electron/renderer/EngineViewport.tsx','studio/model/model-import-preview-worker.ts'],bundle:true,platform:'node',format:'esm',packages:'external',write:false,outdir:join(out,'unused'),metafile:true,logLevel:'silent'});
await runEngineGate('N08','engine-product-development/1','viewport-owner-device','ACTUAL_RESIZE_DEVICE_REBUILD_AND_RETIRED_OWNER_NOT_PERFORMANCE',baseline.cases[0].details.reports.map(reference=>({
  id:reference.existingNonPreservedContext?'existing-non-preserved-context':'new-preserved-context',async run(){
    const folder=dirname(reference.raw),root=join(dirname(folder),'render-animation-4');
    const frames=[0,1].map(i=>join(folder,`frame-${i}.json`));for(const p of frames)assert.equal(hashFile(p),baseline.artifactHashes[p],p);
    const dir=join(out,reference.existingNonPreservedContext?'existing':'preserved');
    const raw=await captureControllerViewport(dir,root,frames.map(read),files,true,false,false,true,reference.existingNonPreservedContext),r=read(raw),p=r.asyncProbe;
    assert.equal(r.lifecycle.resized.width,640);assert.equal(r.lifecycle.resized.height,360);assert.equal(r.lifecycle.returned.width,1280);assert.equal(r.lifecycle.returned.height,720);
    assert(r.lifecycle.device.actualDeviceLost&&r.lifecycle.device.actualDeviceRestored);assert.deepEqual(r.lifecycle.beforeCalls,r.lifecycle.afterCalls);
    assert(readFileSync(join(dir,'before-device.png')).equals(readFileSync(join(dir,'after-device.png'))));
    assert.equal(p.fences,p.deleted);assert.equal(p.ownedSyncs,0);assert.equal(p.blockingWaits,0);assert.equal(p.readbacksBeforeReady,0);assert.deepEqual(p.errors,[]);assert.equal(p.pendingWithoutFailure,p.forcedPending);assert(p.inputDispatches>=2);assert.equal(r.release.owned,0);
    return{raw,probe:p,lifecycle:r.lifecycle,trackedAfterClose:0,devicePixelsIdentical:true};
  },
})),[import.meta.filename,overlapPath,baselinePath,'docs/development/contracts/N08-VIEWPORT-CONTINUATION-OWNER.json',...Object.keys(deps.metafile.inputs).map(p=>resolve(p))],()=>files);
