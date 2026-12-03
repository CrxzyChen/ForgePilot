/** Measure current demand stages and exact adjacent projection-product reuse. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const source=resolve('scripts/engine-product/prepare-animation-submit-stages.mjs');
const e='(globalThis as any).__n08Cadence',mark=i=>`${e}?.event('submit-demand',submitDemand,${i});`;
const demand=[
 [' const packet=packetFor(raw,session,tick),resource=',` const submitDemand=${e}?.next()??0;${mark(0)}const packet=packetFor(raw,session,tick),resource=`],
 [' let frames=demandFrames.get(raw);',mark(1)+' let frames=demandFrames.get(raw);'],
 [' const bounds=new Map<string,RenderBounds>()',mark(2)+' const bounds=new Map<string,RenderBounds>()'],
 [' for(const request of requests){const mask=test(',mark(3)+' for(const request of requests){const mask=test('],
 [' const result={frame,bounds,needed,work:',mark(4)+' const result={frame,bounds,needed,work:'],
];
const cache=[
 ['export class StudioPresentationFrustumCache{',`export class StudioPresentationFrustumCache{
  private diagnosticProducts=new Map<object,Float32Array>();
  private diagnosticCalls=0;private diagnosticReuses=0;private diagnosticDistinct=0;`],
 ['  begin(){this.visit={};this.prepared=0;this.reused=0;}',
  '  begin(){this.diagnosticProducts.clear();this.diagnosticCalls=0;this.diagnosticReuses=0;this.diagnosticDistinct=0;this.visit={};this.prepared=0;this.reused=0;}'],
 ['    const visible=conservativeFrustumVisible(bounds,this.multiply(left.slice(),right.slice()),depth,outline);',
  `    this.diagnosticCalls++;const previous=this.diagnosticProducts.get(projection);let same=!!previous;
    if(previous)for(let lane=0;lane<16;lane++)if(!Object.is(previous[lane],right[lane])){same=false;break;}
    if(same){this.diagnosticReuses++;if(previous!==right)this.diagnosticDistinct++;}
    if(this.diagnosticProducts.has(projection)||this.diagnosticProducts.size<2)this.diagnosticProducts.set(projection,right);
    const visible=conservativeFrustumVisible(bounds,this.multiply(left.slice(),right.slice()),depth,outline);`],
 ['  clear(){this.rows.clear();this.visit={};this.projections.clear();this.bytes=0;}',
  '  clear(){this.diagnosticProducts.clear();this.rows.clear();this.visit={};this.projections.clear();this.bytes=0;}'],
 ['  report(){return{prepared:this.prepared,reused:this.reused,entries:this.rows.size,retainedBytesEstimate:this.bytes+this.projections.size*256};}',
  '  report(){return{diagnosticCalls:this.diagnosticCalls,diagnosticReuses:this.diagnosticReuses,diagnosticDistinct:this.diagnosticDistinct,prepared:this.prepared,reused:this.reused,entries:this.rows.size,retainedBytesEstimate:this.bytes+this.projections.size*256};}'],
];
const renderer=[['  if(demand){',`  if(demand){
    const frustumDiagnostic=numericOwner?.frusta.report(),boundsDiagnostic=numericOwner?.controllerBounds.report();
    if(frustumDiagnostic){
      ${e}?.event('demand-frustum-work',submitRenderer,frustumDiagnostic.prepared,frustumDiagnostic.reused);
      ${e}?.event('demand-product-reuse',submitRenderer,frustumDiagnostic.diagnosticCalls,frustumDiagnostic.diagnosticReuses);
      ${e}?.event('demand-product-distinct',submitRenderer,frustumDiagnostic.diagnosticReuses,frustumDiagnostic.diagnosticDistinct);
    }
    if(boundsDiagnostic)${e}?.event('demand-bounds-work',submitRenderer,boundsDiagnostic.prepared,boundsDiagnostic.reused);
    ${e}?.event('demand-corner-work',submitRenderer,demand.work.parts,demand.work.jointCornerTransforms);`]];
let code=readFileSync(source,'utf8').replaceAll('N08-ANIMATION-SUBMIT-STAGES.json','N08-DEMAND-MATRIX-REUSE.json');
const anchor='for(const[file,rows]of Object.entries(patches))';assert.equal(code.split(anchor).length,2);
code=code.replace(anchor,()=>`patches['webgl-controller-model-resource.ts'].push(...${JSON.stringify(demand)});
patches['webgl3d-renderer.ts'].push(...${JSON.stringify(renderer)});
patches['studio-presentation-numeric-cache.ts']=${JSON.stringify(cache)};
${anchor}`);
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,p,_q,f)=>p+JSON.stringify(pathToFileURL(resolve(dirname(source),f)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/demand-matrix-reuse-build-adapter-')),generated=join(out,'prepare.mjs');
writeFileSync(generated,code);writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sourceSha256:hashFile(source),demand,cache,renderer,generated,generatedSha256:hashFile(generated)},null,2));
await import(pathToFileURL(generated).href);
