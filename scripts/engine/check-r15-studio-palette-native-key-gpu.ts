import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdirSync,mkdtempSync,writeFileSync,readFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {build} from 'esbuild';
import electron from 'electron';
import {runEngineGate} from './evidence.ts';

mkdirSync('artifacts/engine-functional/r15-studio-palette-native-key-gpu',{recursive:true});
const output=mkdtempSync(resolve('artifacts/engine-functional/r15-studio-palette-native-key-gpu/run-'));
const files:string[]=[];
const save=(name:string,body:string)=>{const path=join(output,name);writeFileSync(path,body);files.push(path);return path;};
const pool=resolve('studio/electron/renderer/selected-skin-output-pool.ts').replaceAll('\\','/');
const skin=resolve('studio/electron/renderer/webgl-animation-skinner.ts').replaceAll('\\','/');
const byteKey=resolve('studio/electron/renderer/selected-palette-byte-key.ts').replaceAll('\\','/');
const renderer=save('renderer.ts',`import{SelectedSkinOutputPool}from${JSON.stringify(pool)};
import{WebGlSkinner}from${JSON.stringify(skin)};
import{selectedPaletteByteKey}from${JSON.stringify(byteKey)};
window.run=()=>{
const check=(value,message)=>{if(!value)throw Error(message)},reject=fn=>{let failed=false;try{fn()}catch{failed=true}check(failed,'Expected rejection')};
const gl=document.querySelector('canvas').getContext('webgl2');check(gl,'Actual WebGL2 unavailable');
const owned=new Set(),deleted=new Set();for(const kind of ['Buffer','Texture','VertexArray','TransformFeedback','Program','Shader']){const create=gl['create'+kind].bind(gl),remove=gl['delete'+kind].bind(gl);gl['create'+kind]=(...args)=>{const value=create(...args);if(value)owned.add(value);return value};gl['delete'+kind]=value=>{if(value){check(!deleted.has(value),'Double GPU deletion');deleted.add(value);owned.delete(value)}return remove(value)}}
const input=new Uint8Array(128),v=new DataView(input.buffer);for(const[slot,value]of [[0,1],[3,1],[6,1],[8,1],[11,1],[14,1],[20,1]])v.setFloat32(slot*4,value,true);
const palette=new Uint8Array(64),p=new DataView(palette.buffer);for(const slot of [0,5,10,15])p.setFloat32(slot*4,1,true);
const shift=x=>{const next=palette.slice();new DataView(next.buffer).setFloat32(48,x,true);return next};
const read=buffer=>{const old=gl.getParameter(gl.COPY_READ_BUFFER_BINDING),out=new Float32Array(16);try{gl.bindBuffer(gl.COPY_READ_BUFFER,buffer);gl.getBufferSubData(gl.COPY_READ_BUFFER,0,out);return Array.from(out)}finally{gl.bindBuffer(gl.COPY_READ_BUFFER,old)}};
const cases=[],pool=new SelectedSkinOutputPool(gl),owners=[{},{},{},{}];
const alphabet=selectedPaletteByteKey(Uint8Array.from({length:256},(_,i)=>i));
check(alphabet.length===256&&new Set(alphabet).size===256,'Actual browser byte map is not injective');
for(let i=0;i<256;i++)check(selectedPaletteByteKey(Uint8Array.of(i))===alphabet[i],'Single byte mapping differs');
check(selectedPaletteByteKey(Uint8Array.of(239,187,191))===alphabet[239]+alphabet[187]+alphabet[191],'Encoding removed BOM bytes');
const maxBytes=Uint8Array.from({length:16384*64},(_,i)=>i%256),maxKey=selectedPaletteByteKey(maxBytes);
check(maxKey.length===maxBytes.length,'Maximum palette encoding length differs');
for(let i=0;i<maxBytes.length;i++)check(maxKey[i]===alphabet[maxBytes[i]],'Maximum palette encoded incorrectly');
cases.push('actualBrowserInjectiveAllBytesBomAndMaximumPalette');
const requests=owners.map((owner,i)=>({owner,vertices:input,boneCount:1,palette:shift(i/4)}));
const expected=requests.map(request=>{const reference=new WebGlSkinner(gl,input,1);reference.update(request.palette);const value=Array.from(reference.read());reference.dispose();return value});
const leases=pool.acquireAll([...requests,requests[0]]);check(leases[0].buffer===leases[4].buffer,'Duplicate output not shared');
for(let i=0;i<4;i++){check(JSON.stringify(read(leases[i].buffer))===JSON.stringify(expected[i]),'Original GPU output differs');check(leases[i].bounds.min[0]===1+i/4&&leases[i].bounds.max[0]===1+i/4,'Exact bounds differ')}
check(pool.report().readbacks===1&&pool.report().batchValidatedOutputs===4&&pool.report().deformations===4,'Physical batch counters differ');cases.push('originalGPUExactOutputAndBounds','duplicatesAndIndependentOwners');
const initial=pool.report(),same=pool.acquireAll(requests);check(pool.report().readbacks===1&&pool.report().stagingAllocations===1,'Hits repeated work');same.forEach(x=>x.release());cases.push('unchangedZeroAllocationRead');
const originalInput=input.slice();input[0]=255;const moved=pool.acquireAll([{...requests[0],palette:shift(.75)},requests[1]]);check(read(moved[0].buffer)[0]===1.75,'Pinned input mutated');check(read(leases[0].buffer)[0]===1,'Held output changed');check(moved[1].buffer===leases[1].buffer,'Mixed live hit lost');moved.forEach(x=>x.release());cases.push('copiedInputAndHeldLease','mixedHitsAndMisses');
const bad=palette.slice();new DataView(bad.buffer).setFloat32(0,NaN,true);reject(()=>pool.acquireAll([{...requests[0],palette:bad}]));
const affine=palette.slice();new DataView(affine.buffer).setFloat32(12,1,true);reject(()=>pool.acquireAll([{...requests[0],palette:affine}]));reject(()=>pool.acquireAll([{...requests[0],palette:new Uint8Array(60)}]));reject(()=>pool.acquireAll([{...requests[0],boneCount:2}]));cases.push('sizeFiniteAffineOwnerNegatives');
const snapshot=()=>({owned:owned.size,rows:pool.report().residentUniqueOutputs,inputs:pool.report().residentInputKernels,bytes:pool.report().residentGpuPayloadBytes});
const assertOld=()=>{check(read(leases[0].buffer)[0]===1,'Failed batch changed old lease');check(pool.report().residentUniqueOutputs===4&&pool.report().residentInputKernels===4,'Failed batch published rows')};
const failedRequests=()=>requests.slice(0,2).map((r,i)=>({...r,palette:shift(2+i)}));
const originalRead=gl.getBufferSubData.bind(gl),originalCopy=gl.copyBufferSubData.bind(gl),originalDraw=gl.drawArrays.bind(gl),originalData=gl.bufferData.bind(gl),originalCreate=gl.createBuffer.bind(gl);
for(const mode of ['readThrow','readNoWrite','copyThrow','copyGlError','updateThrow']){const before=snapshot();if(mode==='readThrow')gl.getBufferSubData=()=>{throw Error('Injected read failure')};if(mode==='readNoWrite')gl.getBufferSubData=()=>{};if(mode==='copyThrow')gl.copyBufferSubData=()=>{throw Error('Injected copy failure')};if(mode==='copyGlError')gl.copyBufferSubData=(a,b)=>originalCopy(a,b,-1,0,64);if(mode==='updateThrow')gl.drawArrays=()=>{throw Error('Injected update failure')};reject(()=>pool.acquireAll(failedRequests()));gl.getBufferSubData=originalRead;gl.copyBufferSubData=originalCopy;gl.drawArrays=originalDraw;assertOld();check(JSON.stringify(snapshot())===JSON.stringify(before),'Failure leaked committed storage: '+mode);cases.push(mode)}
reject(()=>pool.acquireAll([{owner:{},vertices:new Uint8Array(128),boneCount:1,palette}]));assertOld();cases.push('invalidInfluences');
const beforePressure=snapshot();reject(()=>pool.acquireAll(Array.from({length:253},(_,i)=>({...requests[0],palette:shift(10+i)}))));reject(()=>pool.acquireAll(Array(4097).fill(requests[0])));check(JSON.stringify(snapshot())===JSON.stringify(beforePressure),'Admission pressure allocated');cases.push('pendingAndRequestPressure');
const huge=new Uint8Array(135000*128);for(let i=0;i<135000;i++)huge.set(originalInput,i*128);
const hugeOwner={},hugeRequests=[{owner:hugeOwner,vertices:huge,boneCount:1,palette:shift(3)},{owner:hugeOwner,vertices:huge,boneCount:1,palette:shift(4)}];
const beforeLarge=pool.report();const large=pool.acquireAll(hugeRequests);check(pool.report().batchReadbacks-beforeLarge.batchReadbacks===2,'Chunk read count differs');check(pool.report().residentStagingGpuBytes===16*1024*1024,'Staging is not bounded');check(large[0].bounds.min[0]===4&&large[1].bounds.max[0]===5,'Split row bounds differ');const largeAgain=pool.acquireAll(hugeRequests);check(pool.report().stagingAllocations===beforeLarge.stagingAllocations,'Growth allocated another staging buffer');largeAgain.forEach(x=>x.release());large.forEach(x=>x.release());cases.push('largeAlignedChunksAndGrowth','warmStagingReuse');
const bounds=leases[0].bounds;check(Object.isFrozen(bounds)&&Object.isFrozen(bounds.min),'Mutable bounds');leases.forEach(x=>x.release());check(pool.report().residentStagingGpuBytes===0&&owned.size===0,'Last release retained storage');cases.push('lastRelease');
for(const mode of ['nullStaging','missingStorage']){let allocations=0;gl.createBuffer=(...args)=>{allocations++;return mode==='nullStaging'&&allocations===7?null:originalCreate(...args)};gl.bufferData=(target,...args)=>{if(mode==='missingStorage'&&target===gl.COPY_WRITE_BUFFER&&typeof args[0]==='number'&&args[0]===128)return;return originalData(target,...args)};reject(()=>pool.acquireAll([{owner:{},vertices:requests[0].vertices,boneCount:1,palette},{owner:{},vertices:requests[0].vertices,boneCount:1,palette}]));gl.createBuffer=originalCreate;gl.bufferData=originalData;check(owned.size===0&&pool.report().residentUniqueOutputs===0,'Failed staging leaked');cases.push(mode)}
const final=pool.acquireAll(requests);pool.dispose();final.forEach(x=>x.release());pool.dispose();check(owned.size===0,'Context disposal leaked');reject(()=>pool.acquireAll(requests));cases.push('teardown');
const gl2=document.createElement('canvas').getContext('webgl2'),pool2=new SelectedSkinOutputPool(gl2),foreign=pool2.acquireAll(requests);check(foreign[0].buffer!==leases[0].buffer,'Cross-context output reused');pool2.dispose();foreign.forEach(x=>x.release());cases.push('contextIsolation');
const keys=new SelectedSkinOutputPool(gl),keyOwner={},keyInput=originalInput.slice(),offsetPalette=new Uint8Array(71);offsetPalette.set(palette,3);
const firstKey=keys.acquireAll([{owner:keyOwner,vertices:keyInput,boneCount:1,palette:offsetPalette.subarray(3,67)}])[0];
const sameKey=keys.acquire(keyOwner,keyInput,1,palette);check(firstKey.buffer===sameKey.buffer,'Acquire and batch key differ at nonzero byteOffset');sameKey.release();cases.push('crossEntryAndByteOffset');
const negativeZero=palette.slice();new DataView(negativeZero.buffer).setFloat32(12,-0,true);
const distinctKey=keys.acquire(keyOwner,keyInput,1,negativeZero),sameDistinct=keys.acquireAll([{owner:keyOwner,vertices:keyInput,boneCount:1,palette:negativeZero}])[0];
check(distinctKey.buffer!==firstKey.buffer&&sameDistinct.buffer===distinctKey.buffer,'Signed-zero byte identity lost');sameDistinct.release();distinctKey.release();cases.push('signedZeroExactBitIdentity');
const invalidKey=palette.slice();new DataView(invalidKey.buffer).setFloat32(0,NaN,true);reject(()=>keys.acquire(keyOwner,keyInput,1,invalidKey));reject(()=>keys.acquireAll([{owner:keyOwner,vertices:keyInput,boneCount:1,palette:invalidKey}]));
new DataView(invalidKey.buffer).setFloat32(0,1,true);new DataView(invalidKey.buffer).setFloat32(12,1,true);reject(()=>keys.acquire(keyOwner,keyInput,1,invalidKey));reject(()=>keys.acquireAll([{owner:keyOwner,vertices:keyInput,boneCount:1,palette:invalidKey}]));
firstKey.release();keys.dispose();check(owned.size===0,'Key test leaked GPU objects');cases.push('bothEntriesValidateBeforeLookup');
return{status:'PASS',actualDevice:gl.getParameter(gl.VERSION),initial,work:pool.report(),cases,ownedAfterTeardown:owned.size,scope:'Actual GPU batch correctness/failure/pressure/chunk slice, not parent acceptance'};

};`);
const deps=await build({entryPoints:[renderer],outfile:join(output,'renderer.js'),bundle:true,platform:'browser',metafile:true,logLevel:'silent'});
files.push(join(output,'renderer.js'));
const html=save('index.html','<canvas width="64" height="64"></canvas><script src="renderer.js"></script>');
const result=join(output,'gpu.json');
const main=save('main.cjs',`const{app,BrowserWindow}=require('electron'),fs=require('node:fs');app.setPath('userData',${JSON.stringify(join(output,'user-data'))});app.whenReady().then(async()=>{let w;try{w=new BrowserWindow({show:false,width:64,height:64,webPreferences:{backgroundThrottling:false}});await w.loadFile(${JSON.stringify(html)});fs.writeFileSync(${JSON.stringify(result)},JSON.stringify(await w.webContents.executeJavaScript('(()=>{try{return window.run()}catch(error){return {status:"FAIL",error:String(error),stack:error.stack}}})()')));w.close();app.exit(0)}catch(error){fs.writeFileSync(${JSON.stringify(result)},JSON.stringify({status:'FAIL',error:String(error)}));if(w)w.close();app.exit(1)}});`);
await runEngineGate('R15','r15-render-animation/1','studio-palette-native-key-gpu','PRIVATE_REAL_WEBGL_SLICE_NOT_PARENT_ACCEPTANCE',[{
  id:'actual-immutable-output-sharing-errors-pressure-reference-pixels-and-release',run(){
    const run=spawnSync(electron as unknown as string,[main],{encoding:'utf8',windowsHide:true,timeout:120000,maxBuffer:8*1024*1024});
    save('process.json',JSON.stringify({exit:run.status,error:run.error?.message,stdout:run.stdout,stderr:run.stderr}));
    files.push(result);assert(!run.error);assert.equal(run.status,0,readFileSync(result,'utf8'));
    const receipt=JSON.parse(readFileSync(result,'utf8'));assert.equal(receipt.status,'PASS');assert.equal(receipt.cases.length,24);assert.equal(receipt.ownedAfterTeardown,0);return receipt;
  }
}],['scripts/engine/check-r15-studio-palette-native-key-gpu.ts','docs/design/R15-STUDIO-PALETTE-NATIVE-KEY-CONTRACT.json',
  ...Object.keys(deps.metafile!.inputs).filter(path=>!path.startsWith('artifacts'))],()=>files);
