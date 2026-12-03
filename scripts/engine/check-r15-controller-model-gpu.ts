import assert from 'node:assert/strict';
import {mkdirSync,mkdtempSync,readFileSync,writeFileSync} from 'node:fs';
import {dirname,join,resolve} from 'node:path';
import {spawnSync} from 'node:child_process';
import {build} from 'esbuild';
import electron from 'electron';
import {currentControllerProjectEvidence} from './controller-project-evidence.ts';
import {buildAnimationResourcePreview} from '../../studio/animation/animation-resource-preview.ts';
import {buildModelResourcePreview} from '../../studio/model/model-resource-preview.ts';
import {runEngineGate} from './evidence.ts';
const actual=currentControllerProjectEvidence();
const sourcePath=actual.files[2]!,root=dirname(dirname(sourcePath)),catalog=actual.journey.catalog;
mkdirSync('artifacts/engine-functional/r15-controller-model-gpu',{recursive:true});
const out=mkdtempSync(resolve('artifacts/engine-functional/r15-controller-model-gpu/run-')),files:string[]=[];
const save=(name:string,value:string)=>{const path=join(out,name);writeFileSync(path,value);files.push(path);return path;};
const data=catalog.parts.map((p:any,i:number)=>{
  const binding={schemaVersion:'1.9.0',descriptorPath:null,sourcePath:p.animationPath,sourceHash:p.animationHash,skinId:p.skinId,
    state:{schemaVersion:'1.0.0',instanceId:actual.journey.samples[0].actors[0].instance,animationId:actual.source.animationId,clipId:'clip:idle',
      anchorTick:0,positionTick:0,simulationTicksPerSecond:60,speed:{numerator:1,denominator:1},playing:true,loop:true}};
  const input={requestId:'controller-model-'+i,projectRoot:root,inspectorExecutable:resolve('target/debug/ai-game-player.exe'),
    resourceId:p.resource,expectedArtifactHash:p.sourceHash};
  const animation=buildAnimationResourcePreview({...input,kind:'animation-resource-preview',expectedSourceHash:p.animationHash,binding}),resource=buildModelResourcePreview({...input,kind:'resource-preview'});
  assert.equal(animation.parts.length,1);assert.equal(animation.parts[0]!.vertexCount,384);
  assert.deepEqual(animation.parts[0]!.renderVertexIds,actual.controller.runtimeSource.deformations.morph.cornerIds.slice(p.firstCorner,p.firstCorner+384));
  return{binding,animation:{...animation,parts:animation.parts.map(part=>({...part,vertexBytes:[...part.vertexBytes]}))},resource};
});
const coldDeps=await build({entryPoints:['scripts/engine/check-r15-controller-model-gpu.ts'],bundle:true,platform:'node',format:'esm',packages:'external',write:false,metafile:true,logLevel:'silent'});
const gpuDeps=await build({entryPoints:['studio/electron/renderer/selected-skin-model-resource.ts','studio/animation/animation-morph-gpu-input.ts','studio/animation/native-controller-bounds.ts'],bundle:true,
  platform:'browser',write:false,outdir:'unused-controller-gpu-evidence',metafile:true,logLevel:'silent'});
await runEngineGate('R15','r15-render-animation/1','controller-model-gpu','FULL_COMPILER_RESOURCE_TO_PRIVATE_MODEL_GPU_PARTIAL_NOT_ACCEPTED',[
  {id:'actual-controller3-source7-four-glb-corner-resources-and-owned-pose-frame-to-real-gpu-model-transaction',async run(){
    const modulePath=(p:string)=>JSON.stringify(resolve(p).replaceAll('\\','/'));
    const renderer=save('renderer.ts',`import{NativeControllerPalettePlan}from${modulePath('studio/animation/native-controller-palette.ts')};
import{compileNativeControllerMorphGpuInput,nativeControllerMorphGpuPart}from${modulePath('studio/animation/native-controller-morph-gpu.ts')};
import{compileAnimationMorphGpuInput}from${modulePath('studio/animation/animation-morph-gpu-input.ts')};
import{selectedSkinModelsBatch,selectedSkinModelWork,retainSelectedSkinModels}from${modulePath('studio/electron/renderer/selected-skin-model-resource.ts')};
import{WebGlSkinner}from${modulePath('studio/electron/renderer/webgl-animation-skinner.ts')};
import{NativeControllerBounds}from${modulePath('studio/animation/native-controller-bounds.ts')};
const data=${JSON.stringify(data)},samples=${JSON.stringify(actual.journey.samples)},source=${JSON.stringify(actual.source)},catalog=${JSON.stringify(catalog)},profile=${JSON.stringify(actual.controller.runtimeSource.deformations.morph)};
window.run=()=>{const check=(v,m)=>{if(!v)throw Error(m)},reject=fn=>{let failed=false;try{fn()}catch{failed=true}check(failed,'Expected rejection')},gl=document.querySelector('canvas').getContext('webgl2');check(gl,'No actual WebGL2');
const owned=new Set();for(const kind of ['Buffer','Texture','VertexArray','TransformFeedback','Program','Shader']){const create=gl['create'+kind].bind(gl),remove=gl['delete'+kind].bind(gl);gl['create'+kind]=(...args)=>{const value=create(...args);if(value)owned.add(value);return value};gl['delete'+kind]=value=>{owned.delete(value);return remove(value)}}
const pins={poseSourceHash:catalog.poseSourceHash,constraintHash:catalog.constraintHash,morphHash:catalog.morphHash,baseHash:catalog.baseHash,targetIds:['morph:lift','morph:spread']},plan=new NativeControllerPalettePlan(source.skins,samples[0].actors.map(p=>p.instance),pins);
check(plan.report().compatibleGroups===1,'Lost compatible palette grouping');
const packed=compileNativeControllerMorphGpuInput(profile,catalog.morphHash,catalog.baseHash),morphs=catalog.parts.map(p=>nativeControllerMorphGpuPart(packed,p.firstCorner,p.cornerCount));
data.forEach(d=>{d.animation.parts.forEach(p=>p.vertexBytes=new Uint8Array(p.vertexBytes));d.animation.source=source});
const base=new Uint8Array(1536*128);data.forEach((d,i)=>base.set(d.animation.parts[0].vertexBytes,i*384*128));
const legacy=compileAnimationMorphGpuInput({schemaVersion:'1.0.0',id:'morph-set:controller-reference',animationId:source.animationId,meshResourceId:'mesh:controller-base',meshPartId:'part:controller-base',meshSourceHash:catalog.baseHash,tracks:[],
targets:profile.targets.map(t=>({...t,deltas:t.deltas.map(d=>({...d,normal:d.normal??undefined,tangent:d.tangent??undefined}))}))});
const references=data.map(d=>new WebGlSkinner(gl,d.animation.parts[0].vertexBytes,16));
const conservative=data.map((d,part)=>new NativeControllerBounds(d.animation.parts[0].vertexBytes,morphs[part]));
let activePath=false,hotVertexUploads=0,coldMorphUploads=0;const sub=gl.bufferSubData.bind(gl),image=gl.texImage2D.bind(gl);gl.bufferSubData=(...a)=>{if(activePath)hotVertexUploads++;return sub(...a)};gl.texImage2D=(...a)=>{if(activePath&&a[3]===6)coldMorphUploads++;return image(...a)};
const read=buffer=>{const old=gl.getParameter(gl.COPY_READ_BUFFER_BINDING),out=new Float32Array(384*16);try{gl.bindBuffer(gl.COPY_READ_BUFFER,buffer);gl.getBufferSubData(gl.COPY_READ_BUFFER,0,out);return out}finally{gl.bindBuffer(gl.COPY_READ_BUFFER,old)}};
const allowance=256*1024*1024;
const requests=(frame,sample)=>sample.actors.flatMap((pose,actor)=>data.map((d,part)=>({drawableId:'actor-part:a'+actor+'-p'+part,tick:sample.tick,
 binding:{...d.binding,state:{...d.binding.state,instanceId:pose.instance}},animation:{status:'ready',data:d.animation},
 resource:{key:'controller-mesh:'+part,resourceId:d.resource.resourceId,expectedArtifactHash:d.resource.artifactHash,data:d.resource},
 base:{parts:d.animation.parts.map(p=>({partId:p.partId,count:p.vertexCount})),bounds:d.resource.preview.draw.geometry.meshes[0].bounds},
 frameCache:{sample(){throw Error('Controller resampled a clip')}},paletteFrame:{playbackPackedPalette(){throw Error('Controller used basic palette')}},
 controller:{catalog,frame,instance:pose.instance,morphInput:morphs[part]}})));
let results,lastRequests,maxError=0,fields=0,conservativePositionFields=0;const frames=[];
for(const sample of samples){const frame=plan.prepare(sample.actors,sample.tick),req=requests(frame,sample);activePath=true;results=selectedSkinModelsBatch(gl,req,allowance);activePath=false;
check(results.size===128,'Lost material partitions');const work=selectedSkinModelWork(gl);check(work.residentInputKernels===4&&work.residentUniqueOutputs===128,'Unbounded controller model history');
for(let actor=0;actor<32;actor++){const pose=sample.actors[actor],cpu=legacy(base,profile.cornerIds,pose.deformation.morphWeights);for(let part=0;part<4;part++){
 const r=results.get('actor-part:a'+actor+'-p'+part),palette=frame.packedPalette(pose.instance,data[part].binding.skinId);references[part].update(palette,cpu.subarray(part*384*128,(part+1)*384*128));
 const expected=references[part].read(),actual=read(r.parts[0].deformedBuffer);for(let i=0;i<actual.length;i++){const error=Math.abs(actual[i]-expected[i]);check(Number.isFinite(actual[i])&&error<3e-5,'Controller model GPU mismatch '+i);maxError=Math.max(maxError,error);fields++;}
 const bounds=conservative[part].transformed(palette).bounds;for(let corner=0;corner<384;corner++)for(let axis=0;axis<3;axis++){const position=actual[corner*16+axis];check(position>=bounds.min[axis]&&position<=bounds.max[axis],'Conservative bound excluded actual controller GPU position');conservativePositionFields++;}
}}
const before=selectedSkinModelWork(gl);activePath=true;const held=selectedSkinModelsBatch(gl,req,allowance);activePath=false;check(selectedSkinModelWork(gl).deformations===before.deformations,'Held frame repeated skin work');
for(const[id,result]of held)check(result.parts[0].deformedBuffer===results.get(id).parts[0].deformedBuffer,'Held compatible controller output replaced');
frames.push({tick:sample.tick,palette:frame.report(),gpu:work});lastRequests=req;
}
check(fields===10*32*1536*16,'Incomplete geometry comparisons');check(hotVertexUploads===0&&coldMorphUploads===4,'Hot geometry uploads or input rebuild');
check(conservativePositionFields===10*32*1536*3,'Incomplete conservative containment comparisons');
const oldBuffers=lastRequests.map(r=>results.get(r.drawableId).parts[0].deformedBuffer),oldValues=oldBuffers.map(read),verify=()=>oldBuffers.forEach((b,i)=>check(JSON.stringify(Array.from(read(b)))===JSON.stringify(Array.from(oldValues[i])),'Old model output modified'));
const cases=[];for(let mode=0;mode<6;mode++){const bad=lastRequests.map(r=>({...r,controller:{...r.controller}})),r=bad[127];
if(mode===0)r.controller.instance='animation-instance:foreign';if(mode===1)r.controller.catalog={...catalog,morphHash:'f'.repeat(64)};if(mode===2)r.tick--;
if(mode===3)r.controller.frame=Object.freeze({...r.controller.frame});if(mode===4)r.controller.morphInput=Object.freeze({...r.controller.morphInput});if(mode===5)r.animation={...r.animation,data:{...r.animation.data,artifactHash:'f'.repeat(64)}};
const work=selectedSkinModelWork(gl);reject(()=>selectedSkinModelsBatch(gl,bad,allowance));check(selectedSkinModelWork(gl).deformations===work.deformations,'Late invalid model issued GPU work');verify();cases.push('lateInvalidModel'+mode);}
const alternate=structuredClone(samples[samples.length-1]);alternate.actors[0].boneWorlds['bone:joint0'][12]+=.125;
const changed=requests(plan.prepare(alternate.actors,alternate.tick),alternate);reject(()=>selectedSkinModelsBatch(gl,changed,1));verify();cases.push('budgetKeepsOldModelEntries');
const originalRead=gl.getBufferSubData.bind(gl);gl.getBufferSubData=()=>{throw Error('Injected model GPU read failure')};reject(()=>selectedSkinModelsBatch(gl,changed,allowance));gl.getBufferSubData=originalRead;verify();cases.push('lateGpuReadKeepsOldModelEntries');
activePath=true;const updated=selectedSkinModelsBatch(gl,changed,allowance);activePath=false;check(updated.get(changed[0].drawableId).parts[0].deformedBuffer!==oldBuffers[0],'Different owned sameTick frame reused stale model');cases.push('differentSameTickFrameIsNotHeld');
// Private neutral affine/sign injection; no authoritative Runtime/World mutation.
let affineMorphGpuFields=0,affineMorphPositionFields=0;const affineMorphVariants=[];
for(let mode=0;mode<2;mode++){
 const sample=structuredClone(samples[samples.length-1]),scale=mode===0?[-.3,2,4]:[2,-.5,3];
 for(const pose of sample.actors){pose.deformation.morphWeights['morph:lift']=mode===0?-1:1;pose.deformation.morphWeights['morph:spread']=mode===0?1:-1;
  for(const m of Object.values(pose.boneWorlds)){for(let column=0;column<4;column++)for(let axis=0;axis<3;axis++)m[column*4+axis]*=scale[axis];m[12]+=.25;m[13]-=.5;}
 }
 const frame=plan.prepare(sample.actors,sample.tick),result=selectedSkinModelsBatch(gl,requests(frame,sample),allowance);
 for(let actor=0;actor<32;actor++){
  const pose=sample.actors[actor],cpu=legacy(base,profile.cornerIds,pose.deformation.morphWeights);
  for(let part=0;part<4;part++){
   const palette=frame.packedPalette(pose.instance,data[part].binding.skinId);references[part].update(palette,cpu.subarray(part*384*128,(part+1)*384*128));
   const expected=references[part].read(),actual=read(result.get('actor-part:a'+actor+'-p'+part).parts[0].deformedBuffer),bounds=conservative[part].transformed(palette).bounds;
   for(let i=0;i<actual.length;i++){check(Number.isFinite(actual[i])&&Math.abs(actual[i]-expected[i])<3e-5,'Reflected/nonuniform full-sign GPU mismatch');affineMorphGpuFields++;}
   for(let corner=0;corner<384;corner++)for(let axis=0;axis<3;axis++){const p=actual[corner*16+axis];check(p>=bounds.min[axis]&&p<=bounds.max[axis],'Reflected/nonuniform full-sign GPU position outside conservative box');affineMorphPositionFields++;}
  }
 }affineMorphVariants.push({scale,morphWeights:[mode===0?-1:1,mode===0?1:-1],actors:32,parts:128});
}
check(affineMorphGpuFields===2*32*1536*16&&affineMorphPositionFields===2*32*1536*3,'Incomplete affine/sign actual GPU coverage');
retainSelectedSkinModels(gl,new Set());references.forEach(r=>r.dispose());const finalWork=selectedSkinModelWork(gl);check(finalWork.residentUniqueOutputs===0&&finalWork.residentInputKernels===0&&finalWork.residentGpuPayloadBytes===0,'Controller resources retained after last release');check(owned.size===0,'Actual GPU object leaks');check(gl.getError()===gl.NO_ERROR,'Actual WebGL error');
return{status:'PASS',actors:32,parts:4,cornersPerActor:1536,actualEpochs:10,vertexFieldsCompared:fields,conservativePositionFields,affineMorphGpuFields,affineMorphPositionFields,affineMorphVariants,maxError,coldMorphUploadsBeforeNegatives:4,hotVertexUploads,negativeAndOwnershipCases:cases,frames,ownedAfterClose:owned.size,
scope:'Actual compiled project resources and committed process DTOs to private model GPU transaction and conservative position containment. Normal hosts are verified by separate receipts; parent performance remains unqualified'};};`);
    const deps=await build({entryPoints:[renderer],outfile:join(out,'renderer.js'),bundle:true,platform:'browser',metafile:true,logLevel:'silent'});files.push(join(out,'renderer.js'));
    const html=save('index.html','<canvas width="64" height="64"></canvas><script src="renderer.js"></script>'),result=join(out,'gpu.json');
    const main=save('main.cjs',`const{app,BrowserWindow}=require('electron'),fs=require('node:fs');app.setPath('userData',${JSON.stringify(join(out,'user-data'))});app.whenReady().then(async()=>{let w;try{w=new BrowserWindow({show:false,focusable:false,webPreferences:{backgroundThrottling:false}});await w.loadFile(${JSON.stringify(html)});fs.writeFileSync(${JSON.stringify(result)},JSON.stringify(await w.webContents.executeJavaScript('(()=>{try{return window.run()}catch(e){return{status:"FAIL",error:String(e),stack:e.stack}}})()')));w.destroy();app.exit(0)}catch(e){fs.writeFileSync(${JSON.stringify(result)},JSON.stringify({status:'FAIL',error:String(e)}));w?.destroy();app.exit(1)}});`);
    const child=spawnSync(electron as unknown as string,[main],{encoding:'utf8',windowsHide:true,timeout:120000,maxBuffer:4*1024*1024});save('process.json',JSON.stringify({exit:child.status,error:child.error?.message,stdout:child.stdout,stderr:child.stderr}));files.push(result);
    assert(!child.error);assert.equal(child.status,0);const proof=JSON.parse(readFileSync(result,'utf8'));assert.equal(proof.status,'PASS',JSON.stringify(proof));assert.equal(proof.vertexFieldsCompared,10*32*1536*16);
    assert.equal(proof.negativeAndOwnershipCases.length,9);return proof;
  }}
],['scripts/engine/check-r15-controller-model-gpu.ts','scripts/engine/controller-project-evidence.ts','scripts/engine/controller-project-resource-fixture.ts','scripts/engine/evidence.ts',
  'studio/animation/native-controller-palette.ts','studio/animation/native-controller-morph-gpu.ts','studio/electron/renderer/selected-skin-model-resource.ts',
  'studio/electron/renderer/selected-skin-output-pool.ts','studio/electron/renderer/webgl-animation-skinner.ts','studio/animation/animation-morph-gpu-input.ts',
  'studio/animation/animation-resource-preview.ts','studio/model/model-resource-preview.ts','docs/design/R15-CONTROLLER-PALETTE-CONTRACT.json',
  ...Object.keys(coldDeps.metafile!.inputs),...Object.keys(gpuDeps.metafile!.inputs),...actual.files],()=>files);
