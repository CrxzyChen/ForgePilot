import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdirSync,mkdtempSync,writeFileSync,readFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {build} from 'esbuild';
import electron from 'electron';
import {runEngineGate} from './evidence.ts';
mkdirSync('artifacts/engine-functional/r15-studio-instancing-gpu',{recursive:true});
const output=mkdtempSync(resolve('artifacts/engine-functional/r15-studio-instancing-gpu/run-')),files:string[]=[];
const save=(name:string,body:string)=>{const path=join(output,name);writeFileSync(path,body);files.push(path);return path;};
const pool=resolve('studio/electron/renderer/studio-primitive-instance-pool.ts').replaceAll('\\','/');
const renderer=save('renderer.ts',`import{StudioPrimitiveInstancePool}from${JSON.stringify(pool)};
window.run=()=>{
const check=(v,m)=>{if(!v)throw Error(m)},reject=fn=>{let bad=false;try{fn()}catch{bad=true}check(bad,'Expected rejection')};
const gl=document.querySelector('canvas').getContext('webgl2');check(gl,'Actual GPU unavailable');
const owned=new Set();for(const kind of ['Buffer','VertexArray','Program','Shader']){const c=gl['create'+kind].bind(gl),d=gl['delete'+kind].bind(gl);gl['create'+kind]=(...args)=>{const v=c(...args);if(v)owned.add(v);return v};gl['delete'+kind]=v=>{owned.delete(v);return d(v)}}
const program=gl.createProgram(),shaders=[];
for(const[kind,source]of[[gl.VERTEX_SHADER,
'#version 300 es\\nprecision highp float;layout(location=0)in vec3 p;layout(location=1)in mat4 instanceModel;layout(location=5)in vec4 instanceColor;uniform bool instanced;uniform mat4 model;uniform vec4 color;out vec4 v;void main(){gl_Position=(instanced?instanceModel:model)*vec4(p,1.0);v=instanced?instanceColor:color;}'],[gl.FRAGMENT_SHADER,
'#version 300 es\\nprecision highp float;in vec4 v;out vec4 result;void main(){result=v;}']]){const s=gl.createShader(kind);gl.shaderSource(s,source);gl.compileShader(s);check(gl.getShaderParameter(s,gl.COMPILE_STATUS),gl.getShaderInfoLog(s));gl.attachShader(program,s);shaders.push(s)}
gl.linkProgram(program);check(gl.getProgramParameter(program,gl.LINK_STATUS),gl.getProgramInfoLog(program));
const vao=gl.createVertexArray(),vertices=gl.createBuffer();gl.bindVertexArray(vao);gl.bindBuffer(gl.ARRAY_BUFFER,vertices);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-.2,-.2,0,.2,-.2,0,0,.2,0]),gl.STATIC_DRAW);gl.enableVertexAttribArray(0);gl.vertexAttribPointer(0,3,gl.FLOAT,false,12,0);gl.useProgram(program);
const mode=gl.getUniformLocation(program,'instanced'),model=gl.getUniformLocation(program,'model'),color=gl.getUniformLocation(program,'color');
const identity=[1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1],records=new Float32Array(40);records.set(identity);records.set(identity,20);records[12]=-.35;records[32]=.35;records[1]=.25;records[21]=-.15;records.set([.25,.5,.75,1],16);records.set([.75,.25,.5,1],36);
const ids=['object:a','object:b'],pool=new StudioPrimitiveInstancePool(gl),allowance=16*1024*1024;
const read=buffer=>{const data=new Float32Array(gl.getBufferParameter(gl.ARRAY_BUFFER,gl.BUFFER_SIZE)/4);gl.getBufferSubData(gl.ARRAY_BUFFER,0,data);return data};
const image=()=>{const pixels=new Uint8Array(64*64*4);gl.readPixels(0,0,64,64,gl.RGBA,gl.UNSIGNED_BYTE,pixels);return pixels};
const draw=(buffer,instanced,data=records)=>{gl.viewport(0,0,64,64);gl.clearColor(0,0,0,1);gl.clearDepth(1);gl.enable(gl.DEPTH_TEST);gl.depthFunc(gl.LEQUAL);gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);gl.uniform1i(mode,instanced?1:0);
if(instanced){gl.bindBuffer(gl.ARRAY_BUFFER,buffer);for(let i=0;i<5;i++){gl.enableVertexAttribArray(1+i);gl.vertexAttribPointer(1+i,4,gl.FLOAT,false,80,i*16);gl.vertexAttribDivisor(1+i,1)}gl.drawArraysInstanced(gl.TRIANGLES,0,3,data.length/20);for(let i=0;i<5;i++){gl.vertexAttribDivisor(1+i,0);gl.disableVertexAttribArray(1+i)}}
else for(let i=0;i<data.length/20;i++){gl.uniformMatrix4fv(model,false,data.subarray(i*20,i*20+16));gl.uniform4fv(color,data.subarray(i*20+16,i*20+20));gl.drawArrays(gl.TRIANGLES,0,3)}return image()};
pool.begin();const buffer=pool.prepare('group',ids,records,allowance);pool.finish();
check(JSON.stringify(Array.from(draw(buffer,true)))===JSON.stringify(Array.from(draw(null,false))),'Instanced/reference affine pixels differ');
const before=pool.report();pool.begin();check(pool.prepare('group',ids,records,allowance)===buffer,'Stable buffer replaced');pool.finish();check(pool.report().uploadedBytes===before.uploadedBytes,'Unchanged records uploaded');
const changed=records.slice();changed[12]=-.25;pool.begin();pool.prepare('group',ids,changed,allowance);pool.finish();check(pool.report().uploadedBytes-before.uploadedBytes===80,'Local update is not one80byte record');
gl.bindBuffer(gl.ARRAY_BUFFER,buffer);check(JSON.stringify(Array.from(read(buffer)))===JSON.stringify(Array.from(changed)),'Actual GPU record mismatch');changed[0]=999;pool.begin();pool.prepare('group',ids,records,allowance);pool.finish();check(pool.report().uploadedBytes-before.uploadedBytes===160,'Caller mutation entered cache');
const mirror=records.slice();mirror[0]=-1;mirror[20]=-1;pool.begin();pool.prepare('group',ids,mirror,allowance);pool.finish();check(JSON.stringify(Array.from(draw(buffer,true,mirror)))===JSON.stringify(Array.from(draw(null,false,mirror))),'Mirror/reference pixels differ');
const bad=records.slice();bad[0]=NaN;const unchanged=pool.report();reject(()=>pool.prepare('group',ids,bad,allowance));reject(()=>pool.prepare('group',[ids[0],ids[0]],records,allowance));reject(()=>pool.prepare('group',ids,records,1));check(JSON.stringify(pool.report())===JSON.stringify(unchanged),'Rejected input changed cache');
pool.begin();const reordered=new Float32Array([...records.subarray(20),...records.subarray(0,20)]);pool.prepare('group',[...ids].reverse(),reordered,allowance);pool.finish();gl.bindBuffer(gl.ARRAY_BUFFER,buffer);check(JSON.stringify(Array.from(read(buffer)))===JSON.stringify(Array.from(reordered)),'Reordered buffer differs');
pool.begin();pool.prepare('group',[ids[0]],records.subarray(0,20),allowance);pool.finish();check(pool.report().residentGpuBytes===80,'Resize storage wrong');
pool.begin();const revised=pool.prepare('revised-version',ids,records,allowance);pool.finish();check(!gl.isBuffer(buffer)&&gl.isBuffer(revised),'Resource version retains old buffer');
const upload=gl.bufferSubData.bind(gl);gl.bufferSubData=()=>{throw Error('Injected upload failure')};reject(()=>pool.prepare('revised-version',ids,mirror,allowance));gl.bufferSubData=upload;check(!gl.isBuffer(revised)&&pool.report().residentBuffers===0,'Failed upload remains reusable');
pool.begin();for(let i=0;i<64;i++)pool.prepare('pressure'+i,[ids[0]],records.subarray(0,20),allowance);reject(()=>pool.prepare('excess',[ids[0]],records.subarray(0,20),allowance));check(pool.report().residentBuffers===64,'64-buffer pressure mismatch');pool.finish();pool.clear();check(pool.report().residentGpuBytes===0,'Generation clear leaked');
const hugeIds=Array.from({length:100000},(_,i)=>'object:'+i),huge=new Float32Array(2000000);reject(()=>pool.prepare('byte-pressure',hugeIds,huge,allowance));check(pool.report().residentBuffers===0,'Byte pressure allocates');
pool.begin();const rebuilt=pool.prepare('rebuild',ids,records,allowance);pool.finish();check(gl.isBuffer(rebuilt),'Rebuild unavailable');pool.begin();pool.finish();check(!gl.isBuffer(rebuilt),'Absent group retained');pool.dispose();pool.dispose();reject(()=>pool.prepare('disposed',ids,records,allowance));
const failedPool=new StudioPrimitiveInstancePool(gl),create=gl.createBuffer.bind(gl),storage=gl.bufferData.bind(gl),ownedBefore=owned.size;
failedPool.begin();gl.createBuffer=()=>null;reject(()=>failedPool.prepare('null',ids,records,allowance));gl.createBuffer=create;check(failedPool.report().allocations===0,'Null allocation counted as created');
gl.bufferData=()=>{};reject(()=>failedPool.prepare('missing-storage',ids,records,allowance));gl.bufferData=storage;check(failedPool.report().allocations===1&&failedPool.report().residentBuffers===0&&owned.size===ownedBefore,'Unavailable storage fabricated or leaked');failedPool.dispose();
const gl2=document.createElement('canvas').getContext('webgl2'),other=new StudioPrimitiveInstancePool(gl2);other.begin();const foreign=other.prepare('rebuild',ids,records,allowance);other.finish();check(foreign!==rebuilt,'Cross-context reuse');other.dispose();
gl.deleteBuffer(vertices);gl.deleteVertexArray(vao);gl.deleteProgram(program);for(const s of shaders)gl.deleteShader(s);check(owned.size===0,'GPU objects leaked');check(gl.getError()===gl.NO_ERROR,'GPU error');
return{status:'PASS',actualDevice:gl.getParameter(gl.VERSION),work:pool.report(),ownedAfterTeardown:owned.size,branches:['affineReferencePixels','unchangedUpload0','singleRecord80bytes','detachedInput','mirrorPixels','invalidInputAndBudget','reorderAndResize','resourceVersion','failedUploadQuarantine','64bufferPressure','combinedBytePressure','absentGroupRelease','generationClearAndRebuild','disposeAndContextIsolation'],allocationFailures:['nullCreation','unavailableStorage'],scope:'Real neutral GPU pool and shader fixture; production shader/full topology proof separate'};
};`);
const deps=await build({entryPoints:[renderer],outfile:join(output,'renderer.js'),bundle:true,platform:'browser',metafile:true,logLevel:'silent'});files.push(join(output,'renderer.js'));
const html=save('index.html','<canvas width="64" height="64"></canvas><script src="renderer.js"></script>'),result=join(output,'gpu.json');
const main=save('main.cjs',`const{app,BrowserWindow}=require('electron'),fs=require('node:fs');app.setPath('userData',${JSON.stringify(join(output,'user-data'))});app.whenReady().then(async()=>{let w;try{w=new BrowserWindow({show:false,width:64,height:64,webPreferences:{backgroundThrottling:false}});await w.loadFile(${JSON.stringify(html)});fs.writeFileSync(${JSON.stringify(result)},JSON.stringify(await w.webContents.executeJavaScript('window.run()')));w.close();app.exit(0)}catch(error){fs.writeFileSync(${JSON.stringify(result)},JSON.stringify({status:'FAIL',error:String(error)}));if(w)w.close();app.exit(1)}});`);
await runEngineGate('R15','r15-render-animation/1','studio-instancing-gpu','PRIVATE_REAL_WEBGL_SLICE_NOT_PARENT_ACCEPTANCE',[{
  id:'actual-affine-mirror-instanced-reference-local-upload-errors-pressure-and-context-lifetime',run(){
    const run=spawnSync(electron as unknown as string,[main],{encoding:'utf8',windowsHide:true,timeout:90000,maxBuffer:8*1024*1024});
    save('process.json',JSON.stringify({exit:run.status,error:run.error?.message,stdout:run.stdout,stderr:run.stderr}));files.push(result);
    assert(!run.error);assert.equal(run.status,0,readFileSync(result,'utf8'));const receipt=JSON.parse(readFileSync(result,'utf8'));
    assert.equal(receipt.status,'PASS');assert.equal(receipt.branches.length,14);assert.equal(receipt.allocationFailures.length,2);assert.equal(receipt.ownedAfterTeardown,0);return receipt;
  }
}],['scripts/engine/check-r15-studio-instancing-gpu.ts','docs/design/R15-STUDIO-PRIMITIVE-INSTANCING-CONTRACT.json',
  ...Object.keys(deps.metafile!.inputs).filter(path=>!path.startsWith('artifacts'))],()=>files);
