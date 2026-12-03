import {resolve} from 'node:path';
/** Test-owned executor adapter; production request manager owns the shared queue. */
export const boundedPreviewFixtureExport=()=>`export{ModelImportPreviewRequests}from${JSON.stringify(resolve('studio/electron/model-import-preview-requests.ts').replaceAll('\\','/'))};`;
export function boundedPreviewFixtureHost(workerPath:string){
 const worker=JSON.stringify(workerPath);
 return `let animationLane=Promise.resolve();const previewRequests=new reader.ModelImportPreviewRequests(),resourceOwner={
readModelResourcePreview:(requestId,resourceId,expectedArtifactHash,options)=>reader.startModelResourcePreview({requestId,resourceId,expectedArtifactHash,kind:'resource-preview',projectRoot:root,inspectorExecutable:${JSON.stringify(resolve('target/debug/ai-game-player.exe'))}},{...options,workerUrl:pathToFileURL(${worker})}).result,
readAnimationResourcePreview:async(input,options)=>{const previous=animationLane;let release;animationLane=new Promise(r=>release=r);try{await previous;options.signal?.throwIfAborted();animationActive++;animationMaximum=Math.max(animationMaximum,animationActive);try{return await reader.startAnimationResourcePreview({...input,kind:'animation-resource-preview',projectRoot:root,inspectorExecutable:${JSON.stringify(resolve('target/debug/ai-game-player.exe'))}},{...options,workerUrl:pathToFileURL(${worker})}).result}finally{animationActive--}}finally{release()}}};
app.on('before-quit',()=>{for(const task of tasks.values())task.cancel()});`;
}
