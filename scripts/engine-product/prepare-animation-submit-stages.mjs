/** Instrument only existing synchronous submission boundaries, in a private build. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const source=resolve('scripts/engine-product/prepare-cadence-window.mjs');
const contract=resolve('docs/development/contracts/N08-ANIMATION-SUBMIT-STAGES.json');
const e='(globalThis as any).__n08Cadence';
const marker=(kind,id,index)=>`${e}?.event('${kind}',${id},${index});`;
const begin=(kind,id)=>`const ${id}=${e}?.next()??0;${marker(kind,id,0)}`;
const patches={
 'webgl3d-renderer.ts':[
  ['function* drawWebGl3DTransaction(input:WebGl3DInput,asyncIdentity?:string):Generator<PresentationYield,WebGlHitRegion[],void>{',
   'function* drawWebGl3DTransaction(input:WebGl3DInput,asyncIdentity?:string):Generator<PresentationYield,WebGlHitRegion[],void>{'+begin('submit-renderer','submitRenderer')],
  ['  const pixelWidth = Math.max(1, Math.round(width * pixelRatio));',marker('submit-renderer','submitRenderer',1)+'  const pixelWidth = Math.max(1, Math.round(width * pixelRatio));'],
  ['  const matrixFrame = new StudioFrameMatrixCache',marker('submit-renderer','submitRenderer',2)+'  const matrixFrame = new StudioFrameMatrixCache'],
  ['  const camera =\n',marker('submit-renderer','submitRenderer',3)+'  const camera =\n'],
  ['  const otherResourceBytes = assertViewportResourceBudget(',marker('submit-renderer','submitRenderer',4)+'  const otherResourceBytes = assertViewportResourceBudget('],
  ['  const requests:SelectedAnimatedModelRequest[]=[];',marker('submit-renderer','submitRenderer',5)+'  const requests:SelectedAnimatedModelRequest[]=[];'],
  ['  const animationBytes = (selectedActive',marker('submit-renderer','submitRenderer',6)+'  const animationBytes = (selectedActive'],
  ['    const prepared=snapshot.payload.controller',marker('submit-renderer','submitRenderer',7)+'    const prepared=snapshot.payload.controller'],
 ],
 'webgl-controller-model-resource.ts':[
  ['  let packet=packets.get(raw);',begin('submit-controller','submitController')+'  let packet=packets.get(raw);'],
  ['  const plans:SelectedSkinModelRequest[]=requests.map(request=>{',marker('submit-controller','submitController',1)+'  const plans:SelectedSkinModelRequest[]=requests.map(request=>{'],
  ['  const result=yield* selectedSkinModelsTransaction',marker('submit-controller','submitController',2)+'  const result=yield* selectedSkinModelsTransaction'],
 ],
 'selected-skin-model-resource.ts':[
  ['  if(requests.length>4096)throw Error',begin('submit-model','submitModel')+'  if(requests.length>4096)throw Error'],
  ['  const state=plans[0]?.state;',marker('submit-model','submitModel',1)+'  const state=plans[0]?.state;'],
  ['    const candidate=state.pool.beginAsyncInstancedBatch',marker('submit-model','submitModel',2)+'    const candidate=state.pool.beginAsyncInstancedBatch'],
 ],
 'selected-skin-output-pool.ts':[
  ['    if(this.disposed)throw Error(\'SELECTED_SKIN_POOL_DISPOSED\');\n    if(!Number.isFinite(gpuAllowance)',
   begin('submit-pool','submitPool')+'    if(this.disposed)throw Error(\'SELECTED_SKIN_POOL_DISPOSED\');\n    if(!Number.isFinite(gpuAllowance)'],
  ['    let existingGrowth=0;',marker('submit-pool','submitPool',1)+'    let existingGrowth=0;'],
  ['    const certificateMetadata=pending.length*64;',marker('submit-pool','submitPool',2)+'    const certificateMetadata=pending.length*64;'],
  ['      if(pending.some(row=>row.plan.morph)){',marker('submit-pool','submitPool',3)+'      if(pending.some(row=>row.plan.morph)){'],
  ['      if(deferred&&needed){',marker('submit-pool','submitPool',4)+'      if(deferred&&needed){'],
  ['      if(certificate){\n        certificate.enqueue',marker('submit-pool','submitPool',5)+'      if(certificate){\n        certificate.enqueue'],
  ['      if(deferred){this.pendingPayload=',marker('submit-pool','submitPool',6)+'      if(deferred){this.pendingPayload='],
 ],
};
for(const[file,rows]of Object.entries(patches)){if(readFileSync(resolve('studio/electron/renderer',file),'utf8').includes('\r\n'))for(const row of rows){row[0]=row[0].replaceAll('\n','\r\n');row[1]=row[1].replaceAll('\n','\r\n');}}
let code=readFileSync(source,'utf8').replace('N08-CADENCE-BROWSER-WINDOW.json','N08-ANIMATION-SUBMIT-STAGES.json');
const anchor='const hook=';assert.equal(code.split(anchor).length,2);
code=code.replace(anchor,()=>`for(const[file,rows]of Object.entries(${JSON.stringify(patches)})){(patches[file]??=[]).push(...rows);}\n`+anchor);
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,p,_q,f)=>p+JSON.stringify(pathToFileURL(resolve(dirname(source),f)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/animation-submit-stage-adapter-')),generated=join(out,'prepare.mjs');
writeFileSync(generated,code);writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sourceSha256:hashFile(source),contract,patches,generated,generatedSha256:hashFile(generated)},null,2));
await import(pathToFileURL(generated).href);
