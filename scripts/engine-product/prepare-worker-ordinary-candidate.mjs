/** Reapply the prior integration to the current direct entry, with RAF and input semantics preserved. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {hashFile} from '../engine/evidence.ts';
const contract=resolve('docs/development/contracts/N08-WORKER-ORDINARY-EARLY-PREPARATION.json');
const spec=JSON.parse(readFileSync(contract,'utf8'));
const current=resolve('studio/electron/renderer/EngineViewport.tsx');
const oldBase=resolve('artifacts/engine-product/N08/render-worker-channel-before-u1h1066g/EngineViewport.tsx');
const oldWorker=resolve('artifacts/engine-product/N08/render-worker-rejected-integration-kq8v8wy5/EngineViewport.tsx');
assert.equal(hashFile(current),spec.sources.find(r=>r.path===current).sha256);
const prior=JSON.parse(readFileSync(resolve('artifacts/engine-product/N08/render-worker-rejected-integration-kq8v8wy5/snapshots.json'),'utf8'));
assert.equal(hashFile(oldWorker),prior.find(r=>r.path===current).sha256);
const normalize=s=>s.replaceAll('\r\n','\n');
const changes=[
 ['disposeWebGl3D, webGlNeedsAnimationPresentation }','disposeWebGl3D, webGlNeedsAnimationPresentation, webGlNeedsInputPresentation }'],
 ['  snapshot: RuntimeRenderSnapshot;\n  mode:', '  snapshot: RuntimeRenderSnapshot;\n  inputPresentationRevision?: string;\n  mode:'],
 ['createViewportFrameSource(props.snapshot)', 'createViewportFrameSource(props.snapshot, props.inputPresentationRevision)'],
 ['frameSource.publish(props.snapshot);', 'frameSource.publish(props.snapshot, props.inputPresentationRevision);'],
 ['  }, [objTargets]);', '  }, [objTargets, projectRoot]);'],
 ['    const presentationInput = (snapshot: RuntimeRenderSnapshot, width: number, height: number, ratio: number) => ({', '    const presentationInput = (snapshot: RuntimeRenderSnapshot, width: number, height: number, ratio: number) => ({\n      inputPresentationRevision: frameSource.getInputRevision(),'],
 ["        if (webGlCanvas.dataset.renderPending==='true') {", "        if (webGlCanvas.dataset.renderPending==='true' &&\n            !webGlNeedsInputPresentation(webGlCanvas, frameSource.getInputRevision())) {"],
];
const apply=(code,patches)=>{for(const[a,b]of patches){assert.equal(code.split(a).length,2,a);code=code.replace(a,()=>b);}return code;};
// This check makes every intervening direct-entry edit explicit and reviewable.
assert.equal(apply(normalize(readFileSync(oldBase,'utf8')),changes),normalize(readFileSync(current,'utf8')));
const extra=[
 ["    // Worker mode only dispatches a private render request here. Its bitmap\n    // consumer owns the separate RAF that publishes visible pixels and overlay.\n    const owner = createViewportPresentationOwner(workerMode ? {\n      frame: callback => window.setTimeout(callback, 0),\n      cancelFrame: handle => window.clearTimeout(handle),\n      task: (callback, delay) => window.setTimeout(callback, delay),\n      cancelTask: handle => window.clearTimeout(handle),\n    } : undefined);", '    const owner = createViewportPresentationOwner();'],
 ['new ViewportWorkerClient({canvas:webGlCanvas,', 'new ViewportWorkerClient({canvas:webGlCanvas,prepareBeforeAck:true,'],
 ['cycle.client.submit(snapshot,{width,height,pixelRatio:ratio,showBounds,weightBoneId,collectHitRegions:', 'cycle.client.submit(snapshot,{width,height,pixelRatio:ratio,inputPresentationRevision:frameSource.getInputRevision(),showBounds,weightBoneId,collectHitRegions:'],
];
const code=apply(apply(normalize(readFileSync(oldWorker,'utf8')),changes),extra);
const out=mkdtempSync(resolve('artifacts/engine-product/N08/worker-ordinary-candidate-')),candidate=join(out,'EngineViewport.tsx');writeFileSync(candidate,code);
const hashes=Object.fromEntries([import.meta.filename,contract,current,oldBase,oldWorker,...spec.sources.map(r=>r.snapshot)].map(p=>[p,hashFile(p)]));
const manifest=join(out,'manifest.json');writeFileSync(manifest,JSON.stringify({identity:'n08-worker-ordinary-candidate/1',candidate,sha256:hashFile(candidate),source:current,changes,extra,hashes,ordinaryAdopted:false,qualification:'NOT_RUN'},null,2));
console.log(JSON.stringify({manifest,candidate}));
