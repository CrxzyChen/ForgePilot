import assert from 'node:assert/strict';
import {mkdirSync,mkdtempSync,readFileSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {spawnSync} from 'node:child_process';
import {build} from 'esbuild';
import electron from 'electron';
import {runEngineGate} from './evidence.ts';
mkdirSync('artifacts/engine-functional/r15-controller-studio-candidate-gpu',{recursive:true});
const out=mkdtempSync(resolve('artifacts/engine-functional/r15-controller-studio-candidate-gpu/run-')),files:string[]=[];
const save=(n:string,s:string)=>{const p=join(out,n);writeFileSync(p,s);files.push(p);return p;};
const source=(p:string)=>JSON.stringify(resolve(p).replaceAll('\\','/'));
const renderer=save('renderer.ts',`import{WebGlSkinner}from${source('studio/electron/renderer/webgl-animation-skinner.ts')};import{SelectedSkinOutputPool}from${source('studio/electron/renderer/selected-skin-output-pool.ts')};
window.run=()=>{
 const check=(v,m)=>{if(!v)throw Error(m)},reject=fn=>{let failure;try{fn()}catch(error){failure=error}check(failure,'Expected rejection');return failure},gl=document.querySelector('canvas').getContext('webgl2');check(gl,'Actual WebGL2 required');
 const owned=new Set();let invalidatedCandidate;for(const kind of['Buffer','Texture','VertexArray','TransformFeedback','Program','Shader']){const c=gl['create'+kind].bind(gl),d=gl['delete'+kind].bind(gl);gl['create'+kind]=(...a)=>{const v=c(...a);if(v)owned.add(v);return v};gl['delete'+kind]=v=>{check(!v||owned.has(v)||v===invalidatedCandidate,'Foreign/double deletion');owned.delete(v);return d(v)}}
 const vertices=new Uint8Array(256),view=new DataView(vertices.buffer);for(let i=0;i<2;i++)for(const[s,v]of[[0,i+1],[3,1],[6,1],[8,1],[11,1],[14,1],[20,1]])view.setFloat32(i*128+s*4,v,true);
 const morph={profileHash:'a'.repeat(64),baseHash:'b'.repeat(64),targetIds:['morph:a','morph:b'],defaultWeights:[0,0],partTransform:null,inverseTransform:null,deltas:new Float32Array(48)};for(let i=0;i<2;i++){morph.deltas[i*24]=.25;morph.deltas[i*24+13]=.125}
 const palette=x=>{const a=new Float32Array(16);for(const s of[0,5,10,15])a[s]=1;a[12]=x;return new Uint8Array(a.buffer)};
 const read=b=>{const old=gl.getParameter(gl.COPY_READ_BUFFER_BINDING),a=new Float32Array(32);try{gl.bindBuffer(gl.COPY_READ_BUFFER,b);gl.getBufferSubData(gl.COPY_READ_BUFFER,0,a);return[...a]}finally{gl.bindBuffer(gl.COPY_READ_BUFFER,old)}};
 const kernels=Array.from({length:4},()=>new WebGlSkinner(gl,vertices,1,morph)),jobs=kernels.map((kernel,i)=>({kernel,palette:palette(i/4),weights:[i%2?1:-1,i%2?-1:1]}));
 const expected=jobs.map(j=>{j.kernel.updateMorphOutput(j.palette,j.weights,j.kernel.buffer);return[...j.kernel.read()]});
 let exists=0,size=0,draws=0,allocated=0,submitted=0;const originalIs=gl.isBuffer.bind(gl),originalSize=gl.getBufferParameter.bind(gl),originalDraw=gl.drawArrays.bind(gl),originalData=gl.bufferData.bind(gl),originalCreate=gl.createBuffer.bind(gl),originalRead=gl.getBufferSubData.bind(gl),originalCopy=gl.copyBufferSubData.bind(gl);
 gl.isBuffer=(...a)=>{exists++;return originalIs(...a)};gl.getBufferParameter=(...a)=>{size++;return originalSize(...a)};gl.drawArrays=(...a)=>{draws++;return originalDraw(...a)};
 const outputs=WebGlSkinner.allocateAndUpdateOwnedBatch(jobs,()=>allocated++,()=>submitted++);check(exists===0&&size===0,'Internal candidates performed per-output existence/size round trips');check(allocated===4&&submitted===4,'Actual candidate work counters');
 for(let i=0;i<4;i++)check(JSON.stringify(read(outputs[i]))===JSON.stringify(expected[i]),'Original individual GPU output changed');outputs.forEach(b=>gl.deleteBuffer(b));
 const cases=['privateCandidatesExact128Fields','zeroPerCandidateDriverExistenceSizeQueries','actualAllocationSubmissionCounts'];
 const snapshot=()=>owned.size;
 for(const mode of['lateNaN','lateWeight','nullAllocation','silentMissingStorage','deleteDuringAllocation','midDispatchThrow']){
  const before=snapshot(),changed=jobs.map(j=>({...j,palette:j.palette.slice(),weights:[...j.weights]}));let creates=0,calls=0,lastBuffer;
  if(mode==='lateNaN')new DataView(changed.at(-1).palette.buffer).setFloat32(0,NaN,true);
  if(mode==='lateWeight')changed.at(-1).weights[1]=2;
  gl.createBuffer=(...a)=>{creates++;const b=mode==='nullAllocation'&&creates===3?null:originalCreate(...a);lastBuffer=b;return b};
  gl.bufferData=(...a)=>{if(mode==='silentMissingStorage'&&creates===4)return;if(mode==='deleteDuringAllocation'&&creates===4){invalidatedCandidate=lastBuffer;gl.deleteBuffer(lastBuffer);return}return originalData(...a)};
  gl.drawArrays=(...a)=>{draws++;if(mode==='midDispatchThrow'&&++calls===2)throw Error('Injected candidate dispatch failure');return originalDraw(...a)};
  const n=draws,failure=reject(()=>WebGlSkinner.allocateAndUpdateOwnedBatch(changed));if(mode==='silentMissingStorage'||mode==='deleteDuringAllocation')check(String(failure).includes('SELECTED_SKIN_BATCH_GL_ERROR'),'Injected storage failure masked by unrelated assertion');invalidatedCandidate=undefined;gl.createBuffer=originalCreate;gl.bufferData=originalData;gl.drawArrays=(...a)=>{draws++;return originalDraw(...a)};
  check(snapshot()===before,'Failed candidate method leaked: '+mode);if(mode==='lateNaN'||mode==='lateWeight'||mode==='nullAllocation')check(draws===n,'Late invalid candidate issued earlier deformation');
  while(gl.getError()!==gl.NO_ERROR){}cases.push(mode);
 }
 const pool=new SelectedSkinOutputPool(gl),requests=jobs.map((j,i)=>({owner:{},vertices,boneCount:1,palette:j.palette,morph:{input:morph,weights:j.weights}}));
 exists=0;size=0;const held=pool.acquireAll(requests);check(exists===0&&size===1,'Pool still queries every output; only one staging storage proof allowed');
 const base=held.map(l=>read(l.buffer)),initial=pool.report();check(initial.deformations===4&&initial.batchValidatedOutputs===4&&initial.readbacks===1,'Full original read/numeric checks missing');cases.push('normalPoolWholeBatchNumericPublication');
 const old=()=>{check(pool.report().residentUniqueOutputs===4,'Failed transaction published entries');held.forEach((l,i)=>check(JSON.stringify(read(l.buffer))===JSON.stringify(base[i]),'Old immutable lease changed'))};
 for(const mode of['copyThrow','readThrow','readNoWrite','dispatchThrow','silentOutputStorage']){
  const before=snapshot(),changed=requests.map((r,i)=>({...r,palette:palette(2+i/4)}));
  if(mode==='copyThrow')gl.copyBufferSubData=()=>{throw Error('Injected copy failure')};
  if(mode==='readThrow')gl.getBufferSubData=()=>{throw Error('Injected read failure')};if(mode==='readNoWrite')gl.getBufferSubData=()=>{};
  if(mode==='dispatchThrow')gl.drawArrays=()=>{throw Error('Injected dispatch failure')};if(mode==='silentOutputStorage')gl.bufferData=()=>{};
  reject(()=>pool.acquireAll(changed));gl.copyBufferSubData=originalCopy;gl.getBufferSubData=originalRead;gl.drawArrays=(...a)=>{draws++;return originalDraw(...a)};gl.bufferData=originalData;while(gl.getError()!==gl.NO_ERROR){}old();
  check(snapshot()===before,'Failed normal transaction retained candidates: '+mode);cases.push(mode);
 }
 held.forEach(l=>l.release());pool.dispose();kernels.forEach(k=>k.dispose());check(owned.size===0,'Final GPU objects not released');cases.push('completeOwnedTeardown');
 return{status:'PASS',cases,actualFieldsCompared:128,ownedAfterClose:owned.size,initial,scope:'Private candidate ownership, actual GPU result and original full pool validation. Default windows/performance separate'};
};`);
const deps=await build({entryPoints:[renderer],bundle:true,platform:'browser',outfile:join(out,'renderer.js'),metafile:true,logLevel:'silent'});files.push(join(out,'renderer.js'));
const html=save('index.html','<canvas width="64"height="64"></canvas><script src="renderer.js"></script>'),result=join(out,'gpu.json');
const main=save('main.cjs',`const{app,BrowserWindow}=require('electron'),fs=require('node:fs');app.setPath('userData',${JSON.stringify(join(out,'user-data'))});app.whenReady().then(async()=>{let w;try{w=new BrowserWindow({show:false,webPreferences:{backgroundThrottling:false}});await w.loadFile(${JSON.stringify(html)});fs.writeFileSync(${JSON.stringify(result)},JSON.stringify(await w.webContents.executeJavaScript('(()=>{try{return window.run()}catch(error){return{status:"FAIL",error:String(error),stack:error.stack}}})()')));w.close();app.exit(0)}catch(error){fs.writeFileSync(${JSON.stringify(result)},JSON.stringify({status:'FAIL',error:String(error)}));w?.close();app.exit(1)}});`);
await runEngineGate('R15','r15-render-animation/1','controller-studio-candidate-gpu','ACTUAL_PRIVATE_GPU_CANDIDATE_OWNERSHIP_AND_ORIGINAL_FULL_VALIDATION_PARENT_PENDING',[
 {id:'allocated-owned-candidates-original-gpu-results-no-redundant-round-trips-late-failures-old-lease-isolation',run(){
  const run=spawnSync(electron as unknown as string,[main],{encoding:'utf8',windowsHide:true,timeout:60000,maxBuffer:4*1024*1024});save('process.json',JSON.stringify({exit:run.status,error:run.error?.message,stdout:run.stdout,stderr:run.stderr}));files.push(result);
  assert(!run.error);assert.equal(run.status,0);const r=JSON.parse(readFileSync(result,'utf8'));assert.equal(r.status,'PASS',r.error);assert.equal(r.cases.length,16);assert.equal(r.actualFieldsCompared,128);assert.equal(r.ownedAfterClose,0);return r;
 }}
],['scripts/engine/check-r15-controller-studio-candidate-gpu.ts','docs/design/R15-CONTROLLER-STUDIO-SKIN-CANDIDATE-CONTRACT.json',...Object.keys(deps.metafile!.inputs).filter(p=>!p.startsWith('artifacts'))],()=>files);
