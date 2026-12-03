import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,writeFileSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const contract='docs/development/contracts/N08-SHADOW-MATRIX-BORROW.json',spec=JSON.parse(readFileSync(contract,'utf8')),before=JSON.parse(readFileSync(spec.before,'utf8'));
const row=before.files.find(r=>r.source.endsWith('model-shadow-pass.ts'));assert.equal(hashFile(row.snapshot),row.sha256);
const out=mkdtempSync(resolve('artifacts/engine-product/N08/shadow-matrix-gpu-')),modulePath=p=>JSON.stringify(resolve(p).replaceAll('\\','/'));
const frozen=join(out,'original-shadow.ts');writeFileSync(frozen,readFileSync(row.snapshot,'utf8').replace(/from\s*(['"])(\.[^'"]+)\1/gu,(_,q,p)=>'from '+modulePath(resolve(dirname(row.source),p))));
const fixture='scripts/engine/check-r15-studio-shadow-instancing-gpu.ts';let code=readFileSync(fixture,'utf8');
function replace(a,b){assert.equal(code.split(a).length,2,a);code=code.replace(a,b);}
replace('window.run=()=>{',`import {ModelShadowPass as Original} from ${modulePath(frozen)};
import {shadowCasterMatrix} from ${modulePath('studio/electron/renderer/shadow-caster-matrix.ts')};
import {StudioPresentationMatrixCache,isPrivatePresentationMatrix} from ${modulePath('studio/electron/renderer/studio-presentation-numeric-cache.ts')};
import {createRuntimeRenderPayloadOwner} from ${modulePath('studio/workspace/native-runtime-publication.ts')};
window.run=()=>{`);
replace('reference.dispose();selected.dispose();selected.dispose();',`
const original=new Original(gl,256),borrowPass=new ModelShadowPass(gl,256),numeric=new StudioPresentationMatrixCache(input=>new Float32Array(input.matrix)),scratch=new Float32Array(16),own=createRuntimeRenderPayloadOwner('message-port-transfer/1');let borrowComparisons=0,pixelsCompared=0;
for(const rows of [casters,moved,mirrored,split,[],casters])for(const instancing of [false,true])for(const ownedMode of [false,true]){
 numeric.begin();const typed=rows.map((r,i)=>{const input=own({matrix:Array.from(new Float32Array(r.matrix))});const matrix=numeric.borrowPrivate('caster:'+i,input,'world',input.matrix,scratch);check(isPrivatePresentationMatrix(matrix),'Missing matrix provenance');return{...r,matrix:shadowCasterMatrix(matrix)};});
 const old=typed.map(r=>({...r,matrix:Array.from(r.matrix)})),options={instancing,gpuAllowance:16*1024*1024};original.draw(identity,old,options);const expected=sample(original.texture),before=state();
 if(ownedMode)borrowPass.drawOwnedFrame(identity,typed,options);else{borrowPass.draw(identity,typed,options);check(equal(before,state()),'Borrowed generic state differs');}
 const actual=sample(borrowPass.texture);check(equal(Array.from(expected),Array.from(actual)),'Frozen original borrowed depth differs');pixelsCompared+=actual.length;borrowComparisons++;numeric.finish();
}
for(const matrix of [new Float32Array(15),new Float32Array([NaN,...identity.slice(1)]),new Float32Array([Infinity,...identity.slice(1)])])reject(()=>borrowPass.drawOwnedFrame(identity,[{...casters[0],matrix:shadowCasterMatrix(matrix)}],option));
numeric.clear();original.dispose();borrowPass.dispose();
reference.dispose();selected.dispose();selected.dispose();`);
replace("return{status:'PASS',device:","return{status:'PASS',borrowComparisons,pixelsCompared,device:");
replace("'R15','r15-render-animation/1','studio-shadow-instancing-gpu','PRIVATE_REAL_WEBGL_SLICE_NOT_PARENT_ACCEPTANCE'","'N08','engine-product-development/1','shadow-matrix-borrow-gpu','FROZEN_ORIGINAL_BORROWED_MATRIX_GPU_DEPTH_NOT_FRAME_QUALIFICATION'");
replace("assert.equal(receipt.status,'PASS');assert.equal(receipt.branches.length,14);","assert.equal(receipt.status,'PASS');assert.equal(receipt.borrowComparisons,24);assert.equal(receipt.pixelsCompared,24*64*64*4);assert.equal(receipt.branches.length,14);");
replace("['scripts/engine/check-r15-studio-shadow-instancing-gpu.ts','docs/design/R15-STUDIO-SHADOW-INSTANCING-CONTRACT.json',",'['+[import.meta.filename,fixture,contract,spec.before,row.snapshot,frozen,'studio/electron/renderer/webgl3d-renderer.ts'].map(p=>JSON.stringify(p)).join(',')+',');
code=code.replace("from './evidence.ts'",'from '+JSON.stringify(pathToFileURL(resolve('scripts/engine/evidence.ts')).href));
const runner=join(out,'runner.ts');writeFileSync(runner,code);await import(pathToFileURL(runner).href);
