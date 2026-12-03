import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdirSync,mkdtempSync,writeFileSync,readFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {build} from 'esbuild';
import electron from 'electron';
import {runEngineGate} from './evidence.ts';

mkdirSync('artifacts/engine-functional/r15-studio-skin-model-batch-gpu',{recursive:true});
const output=mkdtempSync(resolve('artifacts/engine-functional/r15-studio-skin-model-batch-gpu/run-'));
const files:string[]=[];
const save=(name:string,body:string)=>{const path=join(output,name);writeFileSync(path,body);files.push(path);return path;};
const pool=resolve('studio/electron/renderer/selected-skin-output-pool.ts').replaceAll('\\','/');
const skin=resolve('studio/electron/renderer/webgl-animation-skinner.ts').replaceAll('\\','/');
const model=resolve('studio/electron/renderer/selected-skin-model-resource.ts').replaceAll('\\','/');
const animated=resolve('studio/electron/renderer/webgl-animated-model-resource.ts').replaceAll('\\','/');
const frame=resolve('studio/animation/animation-frame-cache.ts').replaceAll('\\','/');
const palettes=resolve('studio/electron/renderer/selected-frame-palette-cache.ts').replaceAll('\\','/');
const renderer=save('renderer.ts',`import{SelectedSkinOutputPool}from${JSON.stringify(pool)};
import{WebGlSkinner}from${JSON.stringify(skin)};
import{selectedSkinModelsBatch,selectedSkinModelWork,retainSelectedSkinModels}from${JSON.stringify(model)};
import{prepareWebGlSelectedModels}from${JSON.stringify(animated)};
import{AnimationFrameCache}from${JSON.stringify(frame)};
import{SelectedFramePaletteCache}from${JSON.stringify(palettes)};
window.run=()=>{
const check=(value,message)=>{if(!value)throw Error(message)},reject=fn=>{let failed=false;try{fn()}catch{failed=true}check(failed,'Expected rejection')};
const gl=document.querySelector('canvas').getContext('webgl2');check(gl,'Actual WebGL2 unavailable');
const owned=new Set(),deleted=new Set();for(const kind of ['Buffer','Texture','VertexArray','TransformFeedback','Program','Shader']){const create=gl['create'+kind].bind(gl),remove=gl['delete'+kind].bind(gl);gl['create'+kind]=(...args)=>{const value=create(...args);if(value)owned.add(value);return value};gl['delete'+kind]=value=>{if(value){check(!deleted.has(value),'Double GPU deletion');deleted.add(value);owned.delete(value)}return remove(value)}}
const input=new Uint8Array(128),v=new DataView(input.buffer);for(const[slot,value]of [[0,1],[3,1],[6,1],[8,1],[11,1],[14,1],[20,1]])v.setFloat32(slot*4,value,true);
const palette=new Uint8Array(64),p=new DataView(palette.buffer);for(const slot of [0,5,10,15])p.setFloat32(slot*4,1,true);
const shift=x=>{const next=palette.slice();new DataView(next.buffer).setFloat32(48,x,true);return next};
const read=buffer=>{const old=gl.getParameter(gl.COPY_READ_BUFFER_BINDING),out=new Float32Array(16);try{gl.bindBuffer(gl.COPY_READ_BUFFER,buffer);gl.getBufferSubData(gl.COPY_READ_BUFFER,0,out);return Array.from(out)}finally{gl.bindBuffer(gl.COPY_READ_BUFFER,old)}};
const cases=[],identity=[1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1];
const pose={translation:[0,0,0],rotation:[0,0,0,1],scale:[1,1,1]};
const source={schemaVersion:'1.0.0',animationId:'animation:batch',ticksPerSecond:60,nodes:[],skeletons:[{id:'skeleton:batch',bones:[{id:'bone:batch',parentId:null,pose}]}],skins:[{id:'skin:batch',skeletonId:'skeleton:batch',meshResourceId:'resource:batch',meshPartId:'part:batch',bindMatrix:identity,bindings:[{boneId:'bone:batch',inverseBindMatrix:identity}],vertices:[]}],clips:[{id:'clip:batch',durationTicks:60,tracks:[{id:'track:batch',target:{kind:'bone',id:'bone:batch'},path:'translation',interpolation:'LINEAR',keys:[{id:'key:0',tick:0,value:[0,0,0]},{id:'key:1',tick:60,value:[1,0,0]}]}]}]};
const hash='a'.repeat(64),artifact='b'.repeat(64),meshBounds={min:[0,0,0],max:[1,1,1]};
const requests=Array.from({length:4},(_,i)=>{const partId='part:batch-'+i;
 const data={source,sourceHash:hash,artifactHash:artifact,revision:'revision:1',resourceId:'resource:batch',skinId:'skin:batch',parts:[{partId,vertexCount:1,vertexBytes:input,boneIds:['bone:batch']}]};
 return{drawableId:'test-drawable:'+i,tick:1,binding:{schemaVersion:'1.9.0',descriptorPath:null,sourcePath:'animations/batch.animation.json',sourceHash:hash,skinId:'skin:batch',state:{schemaVersion:'1.0.0',instanceId:'animation-instance:'+i,animationId:'animation:batch',clipId:'clip:batch',simulationTicksPerSecond:60,anchorTick:0,positionTick:i,speed:{numerator:1,denominator:1},playing:true,loop:true}},
 animation:{status:'ready',data},resource:{key:'model:'+i,resourceId:'resource:batch',expectedArtifactHash:artifact,data:{preview:{draw:{geometry:{meshes:[{partId,bounds:meshBounds}]}}}}},base:{parts:[{partId,count:1}],bounds:meshBounds}};
});
const allowance=256*1024*1024,initial=selectedSkinModelsBatch(gl,requests,allowance);
check(initial.size===4,'Initial entries missing');check(selectedSkinModelWork(gl).batchReadbacks===1,'Frame not batched');
const oldBuffers=requests.map(r=>initial.get(r.drawableId).parts[0].deformedBuffer),oldValues=oldBuffers.map(read);
const verifyOld=()=>{const held=selectedSkinModelsBatch(gl,requests,allowance);requests.forEach((r,i)=>{check(held.get(r.drawableId).parts[0].deformedBuffer===oldBuffers[i],'Failed transaction replaced old entry');check(JSON.stringify(read(oldBuffers[i]))===JSON.stringify(oldValues[i]),'Failed transaction mutated old GPU output')});check(selectedSkinModelWork(gl).residentUniqueOutputs===4,'Failed transaction leaked live rows')};
const rejectCode=(fn,code)=>{let error;try{fn()}catch(e){error=String(e)}check(error&&error.includes(code),'Wrong failure: '+error)};
const outer={...requests[0],decision:{refresh:false,cadence:4,sampledTick:1}},frameCache=new AnimationFrameCache(),paletteCache=new SelectedFramePaletteCache();
rejectCode(()=>prepareWebGlSelectedModels(gl,[{...outer,tick:-1}],frameCache,paletteCache,allowance),'Tick precedes');cases.push('currentClockCheckedBeforeHeldPose');
for(const request of [{...outer,decision:undefined},{...outer,resource:{...outer.resource,expectedArtifactHash:'c'.repeat(64)}},{...outer,animation:{...outer.animation,data:{...outer.animation.data,morph:{}}}},{...outer,animation:{...outer.animation,data:{...outer.animation.data,sourceHash:'c'.repeat(64)}}}])rejectCode(()=>prepareWebGlSelectedModels(gl,[request],frameCache,paletteCache,allowance),'NATIVE_ANIMATION_SELECTED_RESOURCE_OR_CAPABILITY_INVALID');verifyOld();cases.push('currentMetadataAndCapabilitiesBeforeHeldPose');
const unchanged=selectedSkinModelWork(gl);selectedSkinModelsBatch(gl,requests,allowance);check(selectedSkinModelWork(gl).readbacks===unchanged.readbacks,'Held entries repeated reads');cases.push('fourCurrentPlansSingleActualRead','heldZeroWork');
const before=selectedSkinModelWork(gl),bad=requests.map(r=>({...r,tick:2}));bad[3]={...bad[3],base:{parts:[{partId:'wrong',count:1}]}};reject(()=>selectedSkinModelsBatch(gl,bad,allowance));check(selectedSkinModelWork(gl).deformations===before.deformations,'Late invalid geometry issued GPU work');verifyOld();cases.push('allGeometryAdmissionBeforeGpu');
const next=requests.map(r=>({...r,tick:2})),originalRead=gl.getBufferSubData.bind(gl);gl.getBufferSubData=()=>{throw Error('Injected model read failure')};reject(()=>selectedSkinModelsBatch(gl,next,allowance));gl.getBufferSubData=originalRead;verifyOld();cases.push('readFailureKeepsAllOldEntries');
const broken=next.map(r=>({...r}));broken[3]={...broken[3],resource:{...broken[3].resource,data:{preview:{draw:{geometry:{get meshes(){throw Error('Injected derived bounds failure')}}}}}}};reject(()=>selectedSkinModelsBatch(gl,broken,allowance));verifyOld();cases.push('derivedBoundsFailureKeepsAllOldEntries');
const originalSet=Map.prototype.set;let occurrences=0;Map.prototype.set=function(key,value){if(key==='test-drawable:3'&&++occurrences===2)throw Error('Injected entry publication failure');return originalSet.call(this,key,value)};reject(()=>selectedSkinModelsBatch(gl,next,allowance));Map.prototype.set=originalSet;verifyOld();cases.push('publicationJournalRestoresAllOldEntries');
reject(()=>selectedSkinModelsBatch(gl,[requests[0],requests[0]],allowance));verifyOld();cases.push('duplicateDrawablesRejected');
reject(()=>selectedSkinModelsBatch(gl,next,1));verifyOld();cases.push('combinedViewportAllowanceBeforeAllocation');
const changed=selectedSkinModelsBatch(gl,next,allowance);requests.forEach((r,i)=>{check(changed.get(r.drawableId).parts[0].deformedBuffer!==oldBuffers[i],'Successful new pose missing');check(!gl.isBuffer(oldBuffers[i]),'Old sole lease survived commit')});check(selectedSkinModelWork(gl).residentUniqueOutputs===4,'Successful replacement grew history');cases.push('successPublishesAllThenReleasesOld');
retainSelectedSkinModels(gl,new Set([requests[0].drawableId]));check(selectedSkinModelWork(gl).residentDrawables===1&&selectedSkinModelWork(gl).residentInputKernels===1,'Removed actors retained kernels');retainSelectedSkinModels(gl,new Set());check(selectedSkinModelWork(gl).residentStagingGpuBytes===0&&owned.size===0,'Last actor release retained objects');cases.push('removedAndLastActorRelease');
selectedSkinModelsBatch(gl,requests,allowance);check(selectedSkinModelWork(gl).allocations===8,'Rebuild counters fabricated');retainSelectedSkinModels(gl,new Set());check(owned.size===0,'Rebuilt context leaked');cases.push('rebuildAndTeardown');
return{status:'PASS',actualDevice:gl.getParameter(gl.VERSION),work:selectedSkinModelWork(gl),cases,ownedAfterTeardown:owned.size,scope:'Private model frame transaction with actual GPU and original sampler; not host/parent acceptance'};


};`);
const deps=await build({entryPoints:[renderer],outfile:join(output,'renderer.js'),bundle:true,platform:'browser',metafile:true,logLevel:'silent'});
files.push(join(output,'renderer.js'));
const html=save('index.html','<canvas width="64" height="64"></canvas><script src="renderer.js"></script>');
const result=join(output,'gpu.json');
const main=save('main.cjs',`const{app,BrowserWindow}=require('electron'),fs=require('node:fs');app.setPath('userData',${JSON.stringify(join(output,'user-data'))});app.whenReady().then(async()=>{let w;try{w=new BrowserWindow({show:false,width:64,height:64,webPreferences:{backgroundThrottling:false}});await w.loadFile(${JSON.stringify(html)});fs.writeFileSync(${JSON.stringify(result)},JSON.stringify(await w.webContents.executeJavaScript('(()=>{try{return window.run()}catch(error){return {status:"FAIL",error:String(error),stack:error.stack}}})()')));w.close();app.exit(0)}catch(error){fs.writeFileSync(${JSON.stringify(result)},JSON.stringify({status:'FAIL',error:String(error)}));if(w)w.close();app.exit(1)}});`);
await runEngineGate('R15','r15-render-animation/1','studio-skin-model-batch-gpu','PRIVATE_REAL_WEBGL_SLICE_NOT_PARENT_ACCEPTANCE',[{
  id:'actual-immutable-output-sharing-errors-pressure-reference-pixels-and-release',run(){
    const run=spawnSync(electron as unknown as string,[main],{encoding:'utf8',windowsHide:true,timeout:120000,maxBuffer:8*1024*1024});
    save('process.json',JSON.stringify({exit:run.status,error:run.error?.message,stdout:run.stdout,stderr:run.stderr}));
    files.push(result);assert(!run.error);assert.equal(run.status,0,readFileSync(result,'utf8'));
    const receipt=JSON.parse(readFileSync(result,'utf8'));assert.equal(receipt.status,'PASS');assert.equal(receipt.cases.length,13);assert.equal(receipt.ownedAfterTeardown,0);return receipt;
  }
}],['scripts/engine/check-r15-studio-skin-model-batch-gpu.ts','docs/design/R15-SELECTED-STUDIO-SKIN-BATCH-CONTRACT.json',
  ...Object.keys(deps.metafile!.inputs).filter(path=>!path.startsWith('artifacts'))],()=>files);
