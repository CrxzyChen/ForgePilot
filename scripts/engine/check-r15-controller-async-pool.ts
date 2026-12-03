import assert from 'node:assert/strict';
import {mkdirSync,mkdtempSync,readFileSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {spawnSync} from 'node:child_process';
import {build} from 'esbuild';
import electron from 'electron';
import {runEngineGate} from './evidence.ts';
mkdirSync('artifacts/engine-functional/r15-controller-async-pool',{recursive:true});
const out=mkdtempSync(resolve('artifacts/engine-functional/r15-controller-async-pool/run-')),files:string[]=[];
const save=(name:string,text:string)=>{const p=join(out,name);writeFileSync(p,text);files.push(p);return p;},source=(p:string)=>JSON.stringify(resolve(p).replaceAll('\\','/'));
const renderer=save('renderer.ts',`import{SelectedSkinOutputPool}from${source('studio/electron/renderer/selected-skin-output-pool.ts')};
window.run=async()=>{
 const check=(v,m)=>{if(!v)throw Error(m)},reject=fn=>{let error;try{fn()}catch(e){error=e}check(error,'Expected rejection');return String(error)},next=()=>new Promise(r=>requestAnimationFrame(r)),gl=document.querySelector('canvas').getContext('webgl2');check(gl,'ActualWebGL2 required');
 const owned=new Set();for(const kind of['Buffer','Texture','VertexArray','TransformFeedback','Program','Shader','Sync']){const createName=kind==='Sync'?'fenceSync':'create'+kind,deleteName=kind==='Sync'?'deleteSync':'delete'+kind,c=gl[createName].bind(gl),d=gl[deleteName].bind(gl);gl[createName]=(...a)=>{const v=c(...a);if(v)owned.add(v);return v};gl[deleteName]=v=>{owned.delete(v);return d(v)}}
 let reads=0,blocking=0;const read=gl.getBufferSubData.bind(gl),wait=gl.clientWaitSync.bind(gl),error=gl.getError.bind(gl),fence=gl.fenceSync.bind(gl);gl.getBufferSubData=(...a)=>{reads++;return read(...a)};gl.clientWaitSync=(s,f,t)=>{if(f||t)blocking++;return wait(s,f,t)};
 const vertices=new Uint8Array(384*128),view=new DataView(vertices.buffer);for(let i=0;i<384;i++){for(const[s,v]of[[0,i%3*.1],[1,i%7*.01],[3,1],[6,1],[8,1],[11,1],[14,1],[20,1]])view.setFloat32(i*128+s*4,v,true);}
 const delta=new Float32Array(384*24);for(let i=0;i<384;i++){delta[i*24+1]=.025;delta[i*24+12]=.05;}
 const morph={profileHash:'a'.repeat(64),baseHash:'b'.repeat(64),targetIds:['morph:a','morph:b'],defaultWeights:[0,0],partTransform:null,inverseTransform:null,deltas:delta},owners=Array.from({length:4},()=>({}));
 const requests=frame=>Array.from({length:128},(_,i)=>{const actor=Math.floor(i/4),p=new Float32Array(16*16);for(let bone=0;bone<16;bone++){for(const s of[0,5,10,15])p[bone*16+s]=1;p[bone*16+12]=actor+frame*.01;}return{owner:owners[i%4],vertices,boneCount:16,palette:new Uint8Array(p.buffer),morph:{input:morph,weights:[Math.sin(frame+actor)*.5,Math.cos(frame+actor)*.5]}}});
 const bytes=b=>{const prior=gl.getParameter(gl.COPY_READ_BUFFER_BINDING),a=new Float32Array(384*16);try{gl.bindBuffer(gl.COPY_READ_BUFFER,b);gl.getBufferSubData(gl.COPY_READ_BUFFER,0,a);check(error()===gl.NO_ERROR,'Actual read failed');return a;}finally{gl.bindBuffer(gl.COPY_READ_BUFFER,prior);}};
 const pool=new SelectedSkinOutputPool(gl),original=new SelectedSkinOutputPool(gl),cases=[];let live=[],fields=0;
 const finish=async(batch,key)=>{for(let i=0;i<180;i++){const result=batch.poll(key);if(result.status==='ready')return result.value;await next()}throw Error('ActualGPU batch failed to complete')};
 for(const frame of[0,1,240,600]){
  const input=requests(frame),reference=original.acquireAll(input),beforeReads=reads,batch=pool.beginAsyncBatch(input,'scope:'+frame);
  check(reads===beforeReads&&pool.report().pendingOutputs===128,'Begin performed readback or published');
  if(live.length)check(pool.report().residentUniqueOutputs===128&&pool.report().residentGpuPayloadBytes>3*1024*1024,'Live+candidate accounting omitted');
  let once=true;gl.clientWaitSync=(s,f,t)=>{check(!f&&!t,'Blocking wait');if(once){once=false;return gl.TIMEOUT_EXPIRED}return wait(s,f,t)};
  const beforePending=reads;check(batch.poll('scope:'+frame).status==='pending'&&reads===beforePending,'Not-ready batch read/published');
  const ready=await finish(batch,'scope:'+frame);check(ready.length===128&&pool.report().pendingOutputs===0,'Whole ready set/accounting');
  for(let part=0;part<128;part++){const a=bytes(ready[part].buffer),b=bytes(reference[part].buffer);for(let j=0;j<a.length;j++){check(a[j]===b[j],'Original actualGPU field changed');fields++;}
   const actor=Math.floor(part/4),weights=input[part].morph.weights;
   for(let vertex=0;vertex<384;vertex++){check(Math.abs(a[vertex*16]-(vertex%3*.1+actor+frame*.01+weights[1]*.05))<1e-5,'Independent x mismatch');check(Math.abs(a[vertex*16+1]-(vertex%7*.01+weights[0]*.025))<1e-5,'Independent y mismatch');}
  }
  for(const lease of live)lease.release();for(const lease of reference)lease.release();live=ready;
 }check(pool.report().batchPaletteTextureUploads===128&&pool.report().batchPaletteTextureReuses===384,'Actual32/96 adjacent palette upload work was not preserved');cases.push('actual32actors-fourparts-49152corners-four-pose-fields-identical-original-and-analytic');
 const previous=live.map(l=>bytes(l.buffer)),unchanged=()=>{check(pool.report().pendingOutputs===0&&pool.report().residentUniqueOutputs===128,'Candidate failure changed pool after '+cases.at(-1)+': '+JSON.stringify(pool.report()));for(let i=0;i<live.length;i++){const a=bytes(live[i].buffer),b=previous[i];check(a.every((v,j)=>v===b[j]),'Previous GPU publication mutated');}};
 const bad=requests(601);new DataView(bad[127].palette.buffer).setFloat32(0,NaN,true);const before=reads;reject(()=>pool.beginAsyncBatch(bad,'scope:bad'));check(reads===before,'Late invalid input touched output');unchanged();cases.push('late-invalid-palette-before-readback');
 const cancel=pool.beginAsyncBatch(requests(602),'scope:cancel');reject(()=>pool.acquireAll(requests(602)));reject(()=>pool.acquire(owners[0],vertices,16,requests(602)[0].palette));cancel.cancel();cancel.cancel();unchanged();cases.push('pending-isolation-and-idempotent-cancel');
 const stale=pool.beginAsyncBatch(requests(603),'scope:stale');reject(()=>stale.poll('scope:other'));unchanged();cases.push('stale-scope-cancels-before-read');
 gl.fenceSync=()=>null;reject(()=>pool.beginAsyncBatch(requests(604),'scope:null'));gl.fenceSync=fence;unchanged();cases.push('actual-private-outputs-clean-on-injected-null-fence');
 const driver=pool.beginAsyncBatch(requests(605),'scope:driver');gl.clientWaitSync=()=>gl.ALREADY_SIGNALED;gl.getError=()=>gl.INVALID_OPERATION;reject(()=>driver.poll('scope:driver'));gl.getError=error;unchanged();cases.push('injected-driver-error-no-publication');
 const readFailure=pool.beginAsyncBatch(requests(606),'scope:read');gl.getBufferSubData=()=>{throw Error('injected-readback')};reject(()=>readFailure.poll('scope:read'));gl.getBufferSubData=(...a)=>{reads++;return read(...a)};unchanged();cases.push('injected-full-readback-failure-no-publication');
 gl.clientWaitSync=(s,f,t)=>wait(s,f,t);const degenerate=requests(607),badDelta=delta.slice();for(let i=0;i<384;i++)badDelta[i*24+6]=-1;degenerate[127]={...degenerate[127],owner:{},morph:{input:{...morph,profileHash:'c'.repeat(64),deltas:badDelta},weights:[1,0]}};
 const invalid=pool.beginAsyncBatch(degenerate,'scope:degenerate');let failed=false;for(let i=0;i<180;i++){let r;try{r=invalid.poll('scope:degenerate');}catch(e){failed=true;break}check(r.status!=='ready','Actual degenerate output published');await next()}check(failed,'Actual GPU degenerate candidate did not reject');unchanged();cases.push('actual-late-part-degenerate-GPU-directions-retain-whole-publication');
 const largeVertices=new Uint8Array(1536*128),largeDelta=new Float32Array(1536*24),largeOwners=Array.from({length:4},()=>({}));
 for(let i=0;i<4;i++)largeVertices.set(vertices,i*vertices.length);
 const largeRequests=Array.from({length:256},(_,i)=>{const p=new Float32Array(16*16);for(let bone=0;bone<16;bone++){for(const s of[0,5,10,15])p[bone*16+s]=1;p[bone*16+12]=i*2;}
  return{owner:largeOwners[i%4],vertices:largeVertices,boneCount:16,palette:new Uint8Array(p.buffer),morph:{input:{...morph,profileHash:'d'.repeat(64),deltas:largeDelta},weights:[0,0]}};});
 const largePool=new SelectedSkinOutputPool(gl),largeReference=new SelectedSkinOutputPool(gl),largeOriginal=largeReference.acquireAll(largeRequests),largeCandidate=largePool.beginAsyncBatch(largeRequests,'scope:multiple-gather-chunks');
 let largeLeases,multiPolls=0;for(let i=0;i<180;i++){const result=largeCandidate.poll('scope:multiple-gather-chunks');multiPolls++;if(result.status==='ready'){largeLeases=result.value;break;}
  check(largePool.report().residentUniqueOutputs===0&&largePool.report().pendingOutputs===256,'Partial gather chunk published');await next();}
 check(largeLeases?.length===256&&multiPolls>=2,'Multiple chunks did not fence independently');check(largePool.report().residentStagingGpuBytes<=16*1024*1024,'Gather staging exceeded bound');
 let multichunkFieldsCompared=0;const readLarge=buffer=>{const prior=gl.getParameter(gl.COPY_READ_BUFFER_BINDING),a=new Float32Array(1536*16);try{gl.bindBuffer(gl.COPY_READ_BUFFER,buffer);gl.getBufferSubData(gl.COPY_READ_BUFFER,0,a);return a;}finally{gl.bindBuffer(gl.COPY_READ_BUFFER,prior);}};
 for(let i=0;i<256;i++){const a=readLarge(largeLeases[i].buffer),b=readLarge(largeOriginal[i].buffer);for(let j=0;j<a.length;j++){check(Number.isFinite(a[j])&&Math.abs(a[j]-b[j])<1e-5,'Multi-chunk actual GPU field mismatch');multichunkFieldsCompared++;}
  for(let vertex=0;vertex<1536;vertex++)check(Math.abs(a[vertex*16]-Math.fround(Math.fround((vertex%384)%3*.1)+i*2))<1e-5,'Multi-chunk independent x mismatch');}
 for(const lease of largeLeases)lease.release();for(const lease of largeOriginal)lease.release();largePool.dispose();largeReference.dispose();unchanged();cases.push('actual256outputs-1536corners-multiple-fenced-gather-chunks-no-partial-publication');
 const disposed=pool.beginAsyncBatch(requests(608),'scope:dispose');pool.dispose();reject(()=>disposed.poll('scope:dispose'));for(const lease of live)lease.release();original.dispose();check(pool.report().residentGpuPayloadBytes===0&&pool.report().pendingOutputs===0&&owned.size===0,'Tracked teardown leak');
 cases.push('pending-teardown-zero-fences-buffers-kernels');check(blocking===0,'Blocking wait recorded');
 return{status:'PASS',cases,actualFieldsCompared:fields,multichunkFieldsCompared,multiPolls,actors:32,parts:128,cornersPerPose:49152,poses:4,blockingWaits:0,fullOutputValidation:true,ownedAfterClose:owned.size,pool:pool.report(),scope:'Actual private asynchronous candidate pool vs original synchronous GPU and independent affine/morph position oracle. Separate256-output multi-chunk boundary. Normal viewport/lifecycle and whole performance require separate evidence.'};
};`);
const deps=await build({entryPoints:[renderer],outfile:join(out,'renderer.js'),bundle:true,platform:'browser',format:'esm',minify:true,metafile:true,logLevel:'silent'});files.push(join(out,'renderer.js'));
const html=save('index.html','<canvas></canvas><script type="module"src="renderer.js"></script>'),result=join(out,'gpu.json');
const main=save('main.cjs',`const{app,BrowserWindow}=require('electron'),fs=require('node:fs');app.setPath('userData',${JSON.stringify(join(out,'user-data'))});app.whenReady().then(async()=>{let w;try{w=new BrowserWindow({show:false,webPreferences:{contextIsolation:true,backgroundThrottling:false}});await w.loadFile(${JSON.stringify(html)});w.showInactive();fs.writeFileSync(${JSON.stringify(result)},JSON.stringify(await w.webContents.executeJavaScript('window.run()')));w.close();app.exit(0)}catch(error){fs.writeFileSync(${JSON.stringify(result)},JSON.stringify({status:'FAIL',error:String(error)}));w?.close();app.exit(1)}});`);
await runEngineGate('R15','r15-render-animation/1','controller-async-pool','INTERNAL_ACTUAL_ASYNC_POOL_NOT_NORMAL_VIEWPORT_OR_PERFORMANCE',[{id:'actual128parts-full-validation-pending-cancellation-and-late-GPU-fault',run(){const c=spawnSync(electron as unknown as string,[main],{encoding:'utf8',windowsHide:true,timeout:120000,maxBuffer:4*1024**2});save('process.json',JSON.stringify({exit:c.status,error:c.error?.message,stdout:c.stdout,stderr:c.stderr}));files.push(result);assert(!c.error);assert.equal(c.status,0);const r=JSON.parse(readFileSync(result,'utf8'));assert.equal(r.status,'PASS',r.error);assert.equal(r.cases.length,10);assert.equal(r.multichunkFieldsCompared,6291456);assert(r.multiPolls>=2);assert.equal(r.actualFieldsCompared,3145728);assert.equal(r.ownedAfterClose,0);assert.equal(r.blockingWaits,0);return r;}}],['scripts/engine/check-r15-controller-async-pool.ts','docs/design/R15-CONTROLLER-STUDIO-ASYNC-CANDIDATE-CONTRACT.json',...Object.keys(deps.metafile!.inputs).filter(p=>!p.startsWith('artifacts'))],()=>files);
