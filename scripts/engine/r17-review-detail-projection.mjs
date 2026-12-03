// Only the separate diagnostic Vite build installs this transform.
import assert from 'node:assert/strict';
import {resolve} from 'node:path';
export const projections=[
 {path:'studio/workspace/studio-command-registry.ts',edits:[
  ['() => startChangeSetFileReviewWorker({',"() => reviewDetailWorker(startChangeSetFileReviewWorker, {"]]},
 {path:'studio/workspace/changesets/index.ts',edits:[
  ['fingerprintChangeSetSource(this.#root)',"reviewDetailSync('approval-source-fingerprint', () => fingerprintChangeSetSource(this.#root))"],
  ['captureChangeSetAssetSource(this.#root, project)',"reviewDetailSync('approval-source-copy', () => captureChangeSetAssetSource(this.#root, project))"],
  ['captureChangeSetAssetSource(project)',"reviewDetailSync('approval-candidate-snapshot', () => captureChangeSetAssetSource(project))"],
  ['captured.readSelected(changedPaths)',"reviewDetailSync('approval-before-read', () => captured.readSelected(changedPaths))"],
  ['candidate.readSelected(changedPaths)',"reviewDetailSync('approval-after-read', () => candidate.readSelected(changedPaths))"],
  ['removePreviewScratch(temporary)',"reviewDetailSync('approval-preview-cleanup', () => removePreviewScratch(temporary))"]]},
 {path:'studio/workspace/changesets/preview-executor.ts',edits:[
  ['rm(previewDirectory, {',"reviewDetailAsync('review-worker-scratch-cleanup', () => rm(previewDirectory, {"],
  ['retryDelay: 50,\n    }),','retryDelay: 50,\n    })),']]}
];
export function projectReviewDetails(source,path){
 const spec=projections.find(p=>resolve(p.path)===resolve(path));if(!spec)return null;
 let code=source.replaceAll('\r\n','\n');const changes=[];
 for(const[before,after]of spec.edits){const count=code.split(before).length-1;assert.equal(count,1,'Exact private projection match: '+path+' / '+before);code=code.replace(before,after);changes.push({before,after,count});}
 code='import {reviewDetailSync,reviewDetailAsync,reviewDetailWorker} from '+JSON.stringify(resolve('scripts/engine/r17-review-detail-observer.mjs').replaceAll('\\','/'))+';\n'+code;
 return{code,changes};
}
