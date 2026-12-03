import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync,readFileSync,writeFileSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {build} from 'esbuild';
import electron from 'electron';
import {hashFile,runEngineGate} from '../engine/evidence.ts';
const contract='docs/development/contracts/N08-PALETTE-STORAGE.json',spec=JSON.parse(readFileSync(contract,'utf8')),before=JSON.parse(readFileSync(spec.before,'utf8'));
assert.equal(hashFile(before.snapshot),before.sha256);
const out=mkdtempSync(resolve('artifacts/engine-product/N08/palette-storage-')),files=[];
const save=(name,text)=>{const p=join(out,name);writeFileSync(p,text);files.push(p);return p;};
const modulePath=p=>JSON.stringify(resolve(p).replaceAll('\\','/'));
const renderer=save('renderer.ts',`import {WebGlSkinner as Current} from ${modulePath('studio/electron/renderer/webgl-animation-skinner.ts')};
import {WebGlSkinner as Original} from ${modulePath(before.snapshot)};
import {SelectedSkinOutputPool} from ${modulePath('studio/electron/renderer/selected-skin-output-pool.ts')};
window.run=()=>{
 const check=(v,m)=>{if(!v)throw Error(m)},reject=fn=>{try{fn()}catch(e){return String(e)}throw Error('Expected rejection')};
 const gl=document.querySelector('canvas').getContext('webgl2');check(gl,'WebGL2 required');
 const owned=new Set(),deleted=new Set();
 for(const kind of ['Buffer','Texture','VertexArray','TransformFeedback','Program','Shader']){
  const create=gl['create'+kind].bind(gl),remove=gl['delete'+kind].bind(gl);
  gl['create'+kind]=(...a)=>{const value=create(...a);if(value)owned.add(value);return value;};
  gl['delete'+kind]=value=>{if(value){check(!deleted.has(value),'Double delete');deleted.add(value);owned.delete(value);}return remove(value);};
 }
 let phase='setup';const commands={};const nativeStorage=gl.texStorage2D.bind(gl),nativeImage=gl.texImage2D.bind(gl),nativeSub=gl.texSubImage2D.bind(gl);
 const count=name=>{const row=commands[phase]??={storage:0,image:0,sub:0};row[name]++;};
 gl.texStorage2D=(...a)=>{count('storage');return nativeStorage(...a);};gl.texImage2D=(...a)=>{count('image');return nativeImage(...a);};gl.texSubImage2D=(...a)=>{count('sub');return nativeSub(...a);};
 const countedStorage=gl.texStorage2D,countedSub=gl.texSubImage2D;
 const ext={zero:gl.createTexture(),third:gl.createTexture(),array:gl.createBuffer(),unpack:gl.createBuffer(),feedbackBuffer:gl.createBuffer(),vao:gl.createVertexArray(),feedback:gl.createTransformFeedback()};
 gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,ext.zero);gl.activeTexture(gl.TEXTURE3);gl.bindTexture(gl.TEXTURE_2D,ext.third);
 gl.bindVertexArray(ext.vao);gl.bindBuffer(gl.ARRAY_BUFFER,ext.array);gl.bindBuffer(gl.PIXEL_UNPACK_BUFFER,ext.unpack);gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK,ext.feedback);gl.bindBuffer(gl.TRANSFORM_FEEDBACK_BUFFER,ext.feedbackBuffer);
 gl.pixelStorei(gl.UNPACK_ALIGNMENT,8);gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,true);gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,true);
 const state=()=>{const active=gl.getParameter(gl.ACTIVE_TEXTURE);gl.activeTexture(gl.TEXTURE0);const zero=gl.getParameter(gl.TEXTURE_BINDING_2D);gl.activeTexture(active);return[active,zero,...[gl.TEXTURE_BINDING_2D,gl.ARRAY_BUFFER_BINDING,gl.PIXEL_UNPACK_BUFFER_BINDING,gl.TRANSFORM_FEEDBACK_BUFFER_BINDING,gl.VERTEX_ARRAY_BINDING,gl.TRANSFORM_FEEDBACK_BINDING,gl.CURRENT_PROGRAM,gl.UNPACK_ALIGNMENT,gl.UNPACK_FLIP_Y_WEBGL,gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,gl.UNPACK_ROW_LENGTH,gl.UNPACK_SKIP_ROWS,gl.UNPACK_SKIP_PIXELS].map(p=>gl.getParameter(p))];};
 const expectedState=state();let stateChecks=0;const restored=()=>{const actual=state();check(actual.every((v,i)=>v===expectedState[i]),'Caller GL state changed');check(gl.getError()===gl.NO_ERROR,'Unexpected GL error');stateChecks++;};
 const input=new Uint8Array(4*128),v=new DataView(input.buffer);for(let i=0;i<4;i++){for(const[slot,value]of [[0,i*.125],[1,i%2?-.25:.5],[2,-0],[3,1],[6,1],[8,1],[11,1],[14,1],[20,1]])v.setFloat32(i*128+slot*4,value,true);v.setUint32(i*128+64,i%2,true);}
 const palette=step=>{const a=new Float32Array(32);for(let bone=0;bone<2;bone++){for(const slot of [0,5,10,15])a[bone*16+slot]=1;a[bone*16+12]=Math.fround(step*.03125+bone*.125);a[bone*16+13]=Math.fround(-step*.015625);}return new Uint8Array(a.buffer);};
 const bits=(k,b)=>new Uint32Array((b?k.readOutput(b):k.read()).buffer);let fields=0;
 const same=(a,b)=>{check(a.length===b.length,'Output size');for(let i=0;i<a.length;i++){check(a[i]===b[i],'Frozen GPU bits differ at'+i);fields++;}};
 const kernels=[];for(const[name,K]of [['original',Original],['current',Current]]){phase=name+'-direct-cold';const k=new K(gl,input,2);kernels.push(k);check(k.gpuPayloadBytes===4*192+128,'Budget changed');restored();}
 for(let step=0;step<32;step++){for(const[i,name]of ['original','current'].entries()){phase=name+'-direct-warm';kernels[i].update(palette(step));restored();}same(bits(kernels[0]),bits(kernels[1]));}
 const directOriginal=commands['original-direct-warm'],directCurrent=commands['current-direct-warm'];check(directOriginal.image===32&&directCurrent.image===0&&directCurrent.sub===32,'Direct storage work');check(commands['current-direct-cold'].storage===1,'Cold direct storage');
 const oldHeld=bits(kernels[1]);const bad=palette(1);new DataView(bad.buffer).setFloat32(0,NaN,true);const calls=commands['current-direct-warm'].sub;reject(()=>kernels[1].update(bad));check(commands['current-direct-warm'].sub===calls,'Invalid uploaded');same(bits(kernels[1]),oldHeld);restored();
 const directError=Error('direct-subimage-throw');gl.texSubImage2D=()=>{throw directError;};check(reject(()=>kernels[1].update(palette(33))).includes('direct-subimage-throw'),'Original upload error');gl.texSubImage2D=countedSub;same(bits(kernels[1]),oldHeld);restored();
 kernels.forEach(k=>k.dispose());
 const batch={};for(const[name,K]of [['original',Original],['current',Current]]){phase=name+'-batch-cold';batch[name]=Array.from({length:4},()=>new K(gl,input,2));restored();}
 for(let step=0;step<12;step++){
  const output={};for(const[name,K]of [['original',Original],['current',Current]]){
   phase=name+'-batch-warm';const reuse=[];const buffers=K.allocateAndUpdateOwnedBatch(batch[name].map((kernel,i)=>({kernel,palette:palette(step*2+Math.floor(i/2))})),undefined,undefined,value=>reuse.push(value));
   check(JSON.stringify(reuse)==='[false,true,false,true]','Adjacent palette sharing changed');restored();output[name]=buffers.map((b,i)=>bits(batch[name][i],b));buffers.forEach(b=>gl.deleteBuffer(b));
  }for(let i=0;i<4;i++)same(output.original[i],output.current[i]);
 }
 check(commands['original-batch-warm'].image===24&&commands['current-batch-warm'].image===0&&commands['current-batch-warm'].sub===24,'Batch storage work');check(commands['current-batch-cold'].storage===4,'Cold batch storage');
 Object.values(batch).flat().forEach(k=>k.dispose());
 const coldFailures=[];phase='cold-failures';for(const mode of ['throw','gl-error','silent']){
  const count=owned.size;gl.texStorage2D=(...a)=>{if(mode==='throw')throw Error('injected-storage');if(mode==='gl-error')return nativeStorage(a[0],0,a[2],a[3],a[4]);};
  const error=reject(()=>new Current(gl,input,2));gl.texStorage2D=countedStorage;check(owned.size===count,'Cold failure leak');restored();coldFailures.push({mode,error});
 }
 phase='held-output';const pool=new SelectedSkinOutputPool(gl),requests=[0,1].map(i=>({owner:{},vertices:input,boneCount:2,palette:palette(i)})),held=pool.acquireAll(requests);
 const readLease=lease=>{const previous=gl.getParameter(gl.COPY_READ_BUFFER_BINDING),a=new Float32Array(64);try{gl.bindBuffer(gl.COPY_READ_BUFFER,lease.buffer);gl.getBufferSubData(gl.COPY_READ_BUFFER,0,a);return new Uint32Array(a.buffer);}finally{gl.bindBuffer(gl.COPY_READ_BUFFER,previous);}};
 const heldBits=held.map(readLease),warmFailures=[];
 for(const mode of ['throw','gl-error']){
  const count=owned.size,rows=pool.report().residentUniqueOutputs;gl.texSubImage2D=(...a)=>{if(mode==='throw')throw Error('injected-subimage');return nativeSub(a[0],a[1],-1,a[3],a[4],a[5],a[6],a[7],a[8]);};
  const error=reject(()=>pool.acquireAll(requests.map((r,i)=>({...r,palette:palette(100+i)}))));gl.texSubImage2D=countedSub;
  check(owned.size===count&&pool.report().residentUniqueOutputs===rows,'Warm failure leaked/published');held.forEach((lease,i)=>same(readLease(lease),heldBits[i]));restored();warmFailures.push({mode,error});
 }
 held.forEach(lease=>lease.release());pool.dispose();
 gl.bindVertexArray(null);gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK,null);gl.bindBuffer(gl.ARRAY_BUFFER,null);gl.bindBuffer(gl.PIXEL_UNPACK_BUFFER,null);gl.bindBuffer(gl.TRANSFORM_FEEDBACK_BUFFER,null);
 gl.deleteTexture(ext.zero);gl.deleteTexture(ext.third);gl.deleteBuffer(ext.array);gl.deleteBuffer(ext.unpack);gl.deleteBuffer(ext.feedbackBuffer);gl.deleteVertexArray(ext.vao);gl.deleteTransformFeedback(ext.feedback);
 check(owned.size===0,'Owned GPU leak');check(gl.getError()===gl.NO_ERROR,'Final GL error');
 return{status:'PASS',commands,fields,stateChecks,coldFailures,warmFailures,privateBytesPerKernel:896,ownedAfterClose:owned.size,device:gl.getParameter(gl.VERSION),scope:'Actual fixed-storage/update correctness and work, not frame timing'};
};`);
const deps=await build({entryPoints:[renderer],outfile:join(out,'renderer.js'),bundle:true,platform:'browser',metafile:true,logLevel:'silent'});files.push(join(out,'renderer.js'));
const html=save('index.html','<canvas width="64" height="64"></canvas><script src="renderer.js"></script>'),result=join(out,'gpu.json');
const main=save('main.cjs',`const{app,BrowserWindow}=require('electron'),fs=require('node:fs');app.setPath('userData',${JSON.stringify(join(out,'user-data'))});app.whenReady().then(async()=>{let w;try{w=new BrowserWindow({show:false,focusable:false,webPreferences:{backgroundThrottling:false}});await w.loadFile(${JSON.stringify(html)});fs.writeFileSync(${JSON.stringify(result)},JSON.stringify(await w.webContents.executeJavaScript('(()=>{try{return window.run()}catch(e){return{status:"FAIL",error:String(e),stack:e.stack}}})()')));w.destroy();app.exit(0)}catch(e){fs.writeFileSync(${JSON.stringify(result)},JSON.stringify({status:'FAIL',error:String(e)}));w?.destroy();app.exit(1)}});`);
await runEngineGate('N08','engine-product-development/1','palette-storage','ACTUAL_GPU_STORAGE_LIFECYCLE_AND_FROZEN_OUTPUT_NOT_FRAME_QUALIFICATION',[{id:'direct-batch-sharing-cold-and-warm-failure-state-restoration-and-no-leak',run(){
 const child=spawnSync(electron,[main],{encoding:'utf8',windowsHide:true,timeout:120000,maxBuffer:4*1024*1024});save('process.json',JSON.stringify({exit:child.status,error:child.error?.message,stdout:child.stdout,stderr:child.stderr}));files.push(result);
 assert(!child.error);assert.equal(child.status,0);const r=JSON.parse(readFileSync(result,'utf8'));assert.equal(r.status,'PASS',JSON.stringify(r));assert(r.fields>=5120);assert(r.stateChecks>=90);assert.equal(r.coldFailures.length,3);assert.equal(r.warmFailures.length,2);assert.equal(r.ownedAfterClose,0);return r;
}}],['scripts/engine-product/check-palette-storage.mjs',contract,spec.before,before.snapshot,...Object.keys(deps.metafile.inputs)],()=>files);
