/** Isolated matrix admission and demand-only numeric-cache attribution. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,dirname,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const source=resolve('scripts/engine-product/prepare-palette-visibility-parts.mjs');
let code=readFileSync(source,'utf8');const edits=[];
function replace(before,after){assert.equal(code.split(before).length,2,before);code=code.replace(before,after);edits.push({before,after});}
replace('N08-PALETTE-VISIBILITY-PARTS.json','N08-MATRIX-ADMISSION-PARTS.json');
const extraPatches={
 'studio/animation/native-controller-palette.ts':[
  ['function matrix(value:unknown,inverseScratch?:Float64Array):AnimationMatrix{','function matrix(value:unknown,inverseScratch?:Float64Array,probe?:{copy:number;inverse:number}):AnimationMatrix{\n  let stageStarted=probe?performance.now():0;'],
  ["  if(inverseScratch)invertAnimationMatrix(copy,'/matrix',inverseScratch);else invertAnimationMatrix(copy);","  if(probe){probe.copy+=performance.now()-stageStarted;stageStarted=performance.now();}\n  if(inverseScratch)invertAnimationMatrix(copy,'/matrix',inverseScratch);else invertAnimationMatrix(copy);\n  if(probe)probe.inverse+=performance.now()-stageStarted;"],
  ['    const measured:Record<string,number>=','    const matrixProbe=observe?{copy:0,inverse:0}:undefined;\n    const measured:Record<string,number>='],
  ['matrix(pose.boneWorlds[id],inverseScratch)','matrix(pose.boneWorlds[id],inverseScratch,matrixProbe)'],
  ['if(observe)for(const[name,ms]of Object.entries(measured))observe(name,ms);return frame;','if(observe){for(const[name,ms]of Object.entries(measured))observe(name,ms);observe("matrix_copy",matrixProbe!.copy);observe("matrix_inverse",matrixProbe!.inverse);}return frame;'],
 ],
 'studio/electron/renderer/studio-presentation-numeric-cache.ts':[
  ['function privateMatrixValues(values:readonly unknown[]):PrivateMatrixValues|undefined{',`let matrixProbe:undefined|{resolve:number;shape:number;prepare:number;resolves:number;shapes:number;repeated:number;prepares:number;seen:WeakSet<object>};
export function beginMatrixAdmissionProbe(){if(matrixProbe)throw Error('MATRIX_PROBE_ALREADY_ACTIVE');matrixProbe={resolve:0,shape:0,prepare:0,resolves:0,shapes:0,repeated:0,prepares:0,seen:new WeakSet()};}
export function endMatrixAdmissionProbe(){const p=matrixProbe;if(!p)throw Error('MATRIX_PROBE_NOT_ACTIVE');matrixProbe=undefined;return{costs:{resolve:p.resolve,shape:p.shape,prepare:p.prepare},counts:{resolves:p.resolves,shapes:p.shapes,repeated:p.repeated,prepares:p.prepares}};}
function privateMatrixValues(values:readonly unknown[]):PrivateMatrixValues|undefined{
 const p=matrixProbe;if(!p)return originalPrivateMatrixValues(values);p.shapes++;if(p.seen.has(values))p.repeated++;p.seen.add(values);const start=performance.now();try{return originalPrivateMatrixValues(values);}finally{p.shape+=performance.now()-start;}
}
function originalPrivateMatrixValues(values:readonly unknown[]):PrivateMatrixValues|undefined{`],
  ['    const matrix=this.prepare(input);this.prepared++;','    const preparationStarted=matrixProbe?performance.now():0;\n    const matrix=this.prepare(input);this.prepared++;\n    if(matrixProbe){matrixProbe.prepare+=performance.now()-preparationStarted;matrixProbe.prepares++;}'],
  ['  private resolve(key:string,input:T,kind:string,values:readonly unknown[]){',`  private resolve(key:string,input:T,kind:string,values:readonly unknown[]){
    const p=matrixProbe;if(!p)return this.originalResolve(key,input,kind,values);p.resolves++;const start=performance.now();try{return this.originalResolve(key,input,kind,values);}finally{p.resolve+=performance.now()-start;}
  }
  private originalResolve(key:string,input:T,kind:string,values:readonly unknown[]){`],
 ],
 'studio/electron/renderer/webgl3d-renderer.ts':[
  ['import {StudioPresentationMatrixCache,StudioPresentationFrustumCache}', 'import {StudioPresentationMatrixCache,StudioPresentationFrustumCache,beginMatrixAdmissionProbe,endMatrixAdmissionProbe}'],
  ['  const demand=snapshot.payload.controller?prepareWebGlControllerDemand(', '  const demand=(()=>{if(cpuPhases)beginMatrixAdmissionProbe();try{return snapshot.payload.controller?prepareWebGlControllerDemand('],
  ['},forceFull,numericOwner?.controllerBounds,cpuPhases):undefined;', '},forceFull,numericOwner?.controllerBounds,cpuPhases):undefined;}finally{if(cpuPhases){const matrixProbeResult=endMatrixAdmissionProbe();for(const[name,ms]of Object.entries(matrixProbeResult.costs))cpuPhases.cost("numeric_matrix_"+name,ms);for(const[name,n]of Object.entries(matrixProbeResult.counts))cpuPhases.count("numeric_matrix_"+name,n);}}})();'],
 ],
};
replace('replace("const extra=', 'for(const[path,extra]of Object.entries('+JSON.stringify(extraPatches)+')){(additions[path]??=[]).push(...extra);}\nreplace("const extra=');
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,p,_q,f)=>p+JSON.stringify(pathToFileURL(resolve(dirname(source),f)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/matrix-admission-part-adapter-')),generated=join(out,'prepare.mjs');
writeFileSync(generated,code);writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sourceSha256:hashFile(source),extraPatches,edits,generated,generatedSha256:hashFile(generated)},null,2));
await import(pathToFileURL(generated).href);
