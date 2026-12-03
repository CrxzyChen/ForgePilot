import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdirSync,mkdtempSync,writeFileSync,readFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {build} from 'esbuild';
import electron from 'electron';
import {runEngineGate} from './evidence.ts';

mkdirSync('artifacts/engine-functional/r15-studio-skin-output-gpu',{recursive:true});
const output=mkdtempSync(resolve('artifacts/engine-functional/r15-studio-skin-output-gpu/run-'));
const files:string[]=[];
const save=(name:string,body:string)=>{const path=join(output,name);writeFileSync(path,body);files.push(path);return path;};
const pool=resolve('studio/electron/renderer/selected-skin-output-pool.ts').replaceAll('\\','/');
const skin=resolve('studio/electron/renderer/webgl-animation-skinner.ts').replaceAll('\\','/');
const renderer=save('renderer.ts',`import{SelectedSkinOutputPool}from${JSON.stringify(pool)};
import{WebGlSkinner}from${JSON.stringify(skin)};
window.run=()=>{
const check=(value,message)=>{if(!value)throw Error(message)},reject=fn=>{let failed=false;try{fn()}catch{failed=true}check(failed,'Expected rejection')};
const gl=document.querySelector('canvas').getContext('webgl2');check(gl,'Actual WebGL2 unavailable');
const owned=new Set(),deleted=new Set();for(const kind of ['Buffer','Texture','VertexArray','TransformFeedback','Program','Shader']){const create=gl['create'+kind].bind(gl),remove=gl['delete'+kind].bind(gl);gl['create'+kind]=(...args)=>{const value=create(...args);if(value)owned.add(value);return value};gl['delete'+kind]=value=>{if(value){check(!deleted.has(value),'Double GPU deletion');deleted.add(value);owned.delete(value)}return remove(value)}}
const input=new Uint8Array(128),v=new DataView(input.buffer);for(const[slot,value]of [[0,1],[3,1],[6,1],[8,1],[11,1],[14,1],[20,1]])v.setFloat32(slot*4,value,true);
const palette=new Uint8Array(64),p=new DataView(palette.buffer);for(const slot of [0,5,10,15])p.setFloat32(slot*4,1,true);
const read=buffer=>{const old=gl.getParameter(gl.COPY_READ_BUFFER_BINDING),out=new Float32Array(16);try{gl.bindBuffer(gl.COPY_READ_BUFFER,buffer);gl.getBufferSubData(gl.COPY_READ_BUFFER,0,out);return Array.from(out)}finally{gl.bindBuffer(gl.COPY_READ_BUFFER,old)}};
const reference=new WebGlSkinner(gl,input,1);reference.update(palette);const expected=Array.from(reference.read());reference.dispose();
const owner={},pool=new SelectedSkinOutputPool(gl),a=pool.acquire(owner,input,1,palette),b=pool.acquire(owner,input,1,palette);
check(a.buffer===b.buffer,'Compatible consumers did not share');check(JSON.stringify(read(a.buffer))===JSON.stringify(expected),'Original GPU output differs');
check(Object.isFrozen(a.bounds)&&Object.isFrozen(a.bounds.min),'Bounds are mutable');
check(pool.report().allocations===1&&pool.report().deformations===1&&pool.report().readbacks===1,'Shared work was repeated');
const before=read(a.buffer),shifted=palette.slice();new DataView(shifted.buffer).setFloat32(48,.25,true);
input[0]=255; // Caller array no longer owns the admitted immutable numeric input.
const changed=pool.acquire(owner,input,1,shifted);check(changed.buffer!==a.buffer,'New pose overwrote leased output');
check(JSON.stringify(read(a.buffer))===JSON.stringify(before),'Held consumer changed');check(read(changed.buffer)[0]===1.25,'Pinned input copy was mutated');
const bad=palette.slice();new DataView(bad.buffer).setFloat32(0,NaN,true);reject(()=>pool.acquire(owner,input,1,bad));
const nonaffine=palette.slice();new DataView(nonaffine.buffer).setFloat32(12,1,true);reject(()=>pool.acquire(owner,input,1,nonaffine));reject(()=>pool.acquire(owner,input,1,new Uint8Array(60)));
const malformed=new Uint8Array(128);reject(()=>pool.acquire({},malformed,1,palette));
const prior=pool.report(),priorOwned=owned.size,originalRead=gl.getBufferSubData.bind(gl);gl.getBufferSubData=()=>{throw Error('Injected readback failure')};
const failed=shifted.slice();new DataView(failed.buffer).setFloat32(48,.5,true);reject(()=>pool.acquire(owner,input,1,failed));gl.getBufferSubData=originalRead;
check(pool.report().residentUniqueOutputs===prior.residentUniqueOutputs&&owned.size===priorOwned,'Failed row leaked');
check(JSON.stringify(read(a.buffer))===JSON.stringify(before),'Failed replacement changed held output');
const other=pool.acquire({},input,1,palette);check(other.buffer!==a.buffer,'Different input owner shared');
const pressure=[];for(let i=0;i<253;i++){const next=palette.slice();new DataView(next.buffer).setFloat32(48,i+2,true);pressure.push(pool.acquire(owner,input,1,next))}
check(pool.report().residentUniqueOutputs===256,'Pressure topology mismatch');const excess=palette.slice();new DataView(excess.buffer).setFloat32(48,999,true);reject(()=>pool.acquire(owner,input,1,excess));
for(const lease of pressure)lease.release();other.release();a.release();a.release();check(gl.isBuffer(b.buffer),'Other lease was disposed');b.release();changed.release();
check(pool.report().residentUniqueOutputs===0&&pool.report().residentInputKernels===0&&pool.report().residentGpuPayloadBytes===0&&pool.report().residentImmutableInputBytes===0,'Last lease retained storage');
const final=pool.acquire({},input,1,palette);pool.dispose();final.release();pool.dispose();check(owned.size===0,'Context teardown leaked GPU objects');reject(()=>pool.acquire({},input,1,palette));
const gl2=document.createElement('canvas').getContext('webgl2'),pool2=new SelectedSkinOutputPool(gl2),foreign=pool2.acquire(owner,input,1,palette);check(foreign.buffer!==a.buffer,'Cross-context output reused');pool2.dispose();foreign.release();
return{status:'PASS',actualDevice:gl.getParameter(gl.VERSION),work:pool.report(),cases:['originalGPUExactOutput','equalRows','independentHeldPose','immutableColdInput','invalidPalettes','invalidInfluences','failedReadback','differentOwner','256rowPressure','lastRelease','teardown','contextIsolation'],ownedAfterTeardown:owned.size,scope:'Real one-corner neutral GPU fixture; full512/32x4 default-host proof and performance remain separate'};
};`);
const deps=await build({entryPoints:[renderer],outfile:join(output,'renderer.js'),bundle:true,platform:'browser',metafile:true,logLevel:'silent'});
files.push(join(output,'renderer.js'));
const html=save('index.html','<canvas width="64" height="64"></canvas><script src="renderer.js"></script>');
const result=join(output,'gpu.json');
const main=save('main.cjs',`const{app,BrowserWindow}=require('electron'),fs=require('node:fs');app.setPath('userData',${JSON.stringify(join(output,'user-data'))});app.whenReady().then(async()=>{let w;try{w=new BrowserWindow({show:false,width:64,height:64,webPreferences:{backgroundThrottling:false}});await w.loadFile(${JSON.stringify(html)});fs.writeFileSync(${JSON.stringify(result)},JSON.stringify(await w.webContents.executeJavaScript('window.run()')));w.close();app.exit(0)}catch(error){fs.writeFileSync(${JSON.stringify(result)},JSON.stringify({status:'FAIL',error:String(error)}));if(w)w.close();app.exit(1)}});`);
await runEngineGate('R15','r15-render-animation/1','studio-skin-output-gpu','PRIVATE_REAL_WEBGL_SLICE_NOT_PARENT_ACCEPTANCE',[{
  id:'actual-immutable-output-sharing-errors-pressure-reference-pixels-and-release',run(){
    const run=spawnSync(electron as unknown as string,[main],{encoding:'utf8',windowsHide:true,timeout:90000,maxBuffer:8*1024*1024});
    save('process.json',JSON.stringify({exit:run.status,error:run.error?.message,stdout:run.stdout,stderr:run.stderr}));
    files.push(result);assert(!run.error);assert.equal(run.status,0,readFileSync(result,'utf8'));
    const receipt=JSON.parse(readFileSync(result,'utf8'));assert.equal(receipt.status,'PASS');assert.equal(receipt.cases.length,12);assert.equal(receipt.ownedAfterTeardown,0);return receipt;
  }
}],['scripts/engine/check-r15-studio-skin-output-gpu.ts','docs/design/R15-SELECTED-STUDIO-SKIN-KERNEL-CONTRACT.json',
  ...Object.keys(deps.metafile!.inputs).filter(path=>!path.startsWith('artifacts'))],()=>files);
