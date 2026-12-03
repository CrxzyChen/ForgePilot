import assert from'node:assert/strict';import{readFileSync,writeFileSync,mkdirSync,mkdtempSync}from'node:fs';import{resolve,join,dirname}from'node:path';import{pathToFileURL}from'node:url';import{hashFile}from'./evidence.ts';
const baseline='artifacts/engine-functional/R15/owned-shadow-handoff-before/run-L9tPSY/result.json',b=JSON.parse(readFileSync(baseline,'utf8'));
assert.equal(b.status,'PASS');for(const k of['failures','skips','changedInputs'])assert.deepEqual(b[k],[]);
mkdirSync('artifacts/engine-functional/r15-owned-shadow-fixture',{recursive:true});const out=mkdtempSync(resolve('artifacts/engine-functional/r15-owned-shadow-fixture/run-'));
const originals=new Map<string,string>();
for(const p of['studio/electron/renderer/model-shadow-pass.ts','studio/electron/renderer/studio-primitive-instance-pool.ts']){
 const frozen=join(dirname(baseline),b.sourceSnapshots[p]);assert.equal(hashFile(frozen),b.hashes[p]);originals.set(p,readFileSync(frozen,'utf8'));
}
const original=join(out,'original-shadow.ts');writeFileSync(join(out,'studio-primitive-instance-pool.ts'),originals.get('studio/electron/renderer/studio-primitive-instance-pool.ts')!);
writeFileSync(original,originals.get('studio/electron/renderer/model-shadow-pass.ts')!.replace("from './primitive-group-serialization.ts'",'from '+JSON.stringify(resolve('studio/electron/renderer/primitive-group-serialization.ts').replaceAll('\\','/'))));
const fixture='scripts/engine/check-r15-studio-shadow-instancing-gpu.ts';let code=readFileSync(fixture,'utf8');
const replace=(a:string,z:string)=>{assert.equal(code.split(a).length,2,a);code=code.replace(a,z);};
replace('window.run=()=>{','import{ModelShadowPass as OriginalShadow}from'+JSON.stringify(original.replaceAll('\\','/'))+';\nwindow.run=()=>{');
replace('reference.dispose();selected.dispose();selected.dispose();',String.raw`
const frozen=new OriginalShadow(gl,256),ownedPass=new ModelShadowPass(gl,256);let ownedComparisons=0;
const parameter=gl.getParameter.bind(gl),enabled=gl.isEnabled.bind(gl);let queries=0;
gl.getParameter=(...a)=>{queries++;return parameter(...a)};gl.isEnabled=(...a)=>{queries++;return enabled(...a)};
const post=()=>check(parameter(gl.FRAMEBUFFER_BINDING)===null&&parameter(gl.DEPTH_WRITEMASK)===true&&parameter(gl.DEPTH_FUNC)===gl.LEQUAL&&parameter(gl.FRONT_FACE)===gl.CCW&&parameter(gl.CULL_FACE_MODE)===gl.BACK&&parameter(gl.ACTIVE_TEXTURE)===gl.TEXTURE0&&Array.from(parameter(gl.COLOR_WRITEMASK)).every(Boolean)&&enabled(gl.DEPTH_TEST)&&enabled(gl.CULL_FACE)&&!enabled(gl.BLEND)&&!enabled(gl.SCISSOR_TEST),'owned shadow handoff differs');
for(const rows of[casters,moved,mirrored,split,[],casters])for(const instancing of[false,true]){
 frozen.draw(identity,rows);const expectedOwned=sample(frozen.texture),q=queries;
 ownedPass.drawOwnedFrame(identity,rows,{instancing,gpuAllowance:16*1024*1024});
 check(queries-q<=ownedPass.instanceReport().residentBuffers,'owned shadow queried external pass state');post();
 check(equal(Array.from(expectedOwned),Array.from(sample(ownedPass.texture))),'frozen original owned shadow pixels differ');ownedComparisons++;
}
reject(()=>ownedPass.drawOwnedFrame(identity,[{...casters[0],matrix:[NaN,...identity.slice(1)]}],option));post();
reject(()=>ownedPass.drawOwnedFrame(identity,casters,{instancing:true,gpuAllowance:1}));post();
ownedPass.clearInstances();check(ownedPass.instanceReport().residentGpuBytes===0,'owned generation clear leaked');ownedPass.drawOwnedFrame(identity,casters,option);post();
frozen.dispose();ownedPass.dispose();reject(()=>ownedPass.drawOwnedFrame(identity,casters,option));
gl.getParameter=parameter;gl.isEnabled=enabled;
reference.dispose();selected.dispose();selected.dispose();`);
replace("return{status:'PASS',device:","return{status:'PASS',ownedComparisons,device:");
replace("'studio-shadow-instancing-gpu','PRIVATE_REAL_WEBGL_SLICE_NOT_PARENT_ACCEPTANCE'","'owned-shadow-handoff-gpu','FROZEN_ORIGINAL_ACTUAL_GPU_OWNER_HANDOFF_NOT_PARENT_PERFORMANCE'");
replace('assert.equal(receipt.status,\'PASS\');assert.equal(receipt.branches.length,14);','assert.equal(receipt.status,\'PASS\');assert.equal(receipt.ownedComparisons,12);assert.equal(receipt.branches.length,14);');
replace("['scripts/engine/check-r15-studio-shadow-instancing-gpu.ts','docs/design/R15-STUDIO-SHADOW-INSTANCING-CONTRACT.json',",JSON.stringify(['scripts/engine/check-r15-owned-shadow-handoff-gpu.ts',fixture,baseline,...Object.keys(b.sourceSnapshots).map(p=>join(dirname(baseline),b.sourceSnapshots[p])),'docs/design/R15-OWNED-SHADOW-HANDOFF-CONTRACT.json','studio/electron/renderer/webgl3d-renderer.ts']).slice(0,-1)+',');
for(const relative of['./evidence.ts'])code=code.replace('from '+JSON.stringify(relative),'from '+JSON.stringify(pathToFileURL(resolve('scripts/engine',relative)).href)).replace("from '"+relative+"'",'from '+JSON.stringify(pathToFileURL(resolve('scripts/engine',relative)).href));
const runner=join(out,'runner.ts');writeFileSync(runner,code);await import(pathToFileURL(runner).href);
