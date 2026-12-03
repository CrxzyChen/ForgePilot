import assert from 'node:assert/strict';
import {mkdirSync,mkdtempSync,readFileSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {spawnSync} from 'node:child_process';
import {build} from 'esbuild';
import electron from 'electron';
import {runEngineGate} from './evidence.ts';
mkdirSync('artifacts/engine-functional/r15-controller-studio-submission-gpu',{recursive:true});
const out=mkdtempSync(resolve('artifacts/engine-functional/r15-controller-studio-submission-gpu/run-')),files:string[]=[];
const save=(n:string,s:string)=>{const p=join(out,n);writeFileSync(p,s);files.push(p);return p;};
const renderer=save('renderer.ts',`import{WebGlSkinner}from${JSON.stringify(resolve('studio/electron/renderer/webgl-animation-skinner.ts').replaceAll('\\','/'))};
window.run=()=>{
const check=(v,m)=>{if(!v)throw Error(m)},reject=fn=>{let failed=false;try{fn()}catch{failed=true}check(failed,'Expected rejection')};
const gl=document.querySelector('canvas').getContext('webgl2'),owned=new Set();check(gl,'Actual WebGL2 required');
for(const kind of['Buffer','Texture','VertexArray','TransformFeedback','Program','Shader']){const c=gl['create'+kind].bind(gl),d=gl['delete'+kind].bind(gl);gl['create'+kind]=(...a)=>{const v=c(...a);if(v)owned.add(v);return v};gl['delete'+kind]=v=>{owned.delete(v);return d(v)}}
let queries=0,draws=0;const param=gl.getParameter.bind(gl),draw=gl.drawArrays.bind(gl);gl.getParameter=(...a)=>{queries++;return param(...a)};gl.drawArrays=(...a)=>{draws++;return draw(...a)};
const vertices=new Uint8Array(256),view=new DataView(vertices.buffer);for(let i=0;i<2;i++)for(const[s,v]of[[0,i+1],[3,1],[6,1],[8,1],[11,1],[14,1],[20,1]])view.setFloat32(i*128+s*4,v,true);
const morph={profileHash:'a'.repeat(64),baseHash:'b'.repeat(64),targetIds:['morph:a','morph:b'],defaultWeights:[0,0],partTransform:null,inverseTransform:null,deltas:new Float32Array(48)};for(let i=0;i<2;i++){morph.deltas[i*24]=.25;morph.deltas[i*24+12+1]=.125}
const palette=x=>{const p=new Float32Array(16);for(const s of[0,5,10,15])p[s]=1;p[12]=x;return new Uint8Array(p.buffer)};
const kernels=Array.from({length:4},()=>new WebGlSkinner(gl,vertices,1,morph));
const jobs=kernels.map((kernel,i)=>({kernel,palette:palette(i/4),weights:[i%2?1:-1,i%2?-1:1],output:kernel.createOutputBuffer()}));
const read=b=>{const previous=param(gl.COPY_READ_BUFFER_BINDING),a=new Float32Array(32);try{gl.bindBuffer(gl.COPY_READ_BUFFER,b);gl.getBufferSubData(gl.COPY_READ_BUFFER,0,a);return [...a]}finally{gl.bindBuffer(gl.COPY_READ_BUFFER,previous)}};
const textures=[gl.createTexture(),gl.createTexture()];gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,textures[0]);gl.activeTexture(gl.TEXTURE1);gl.bindTexture(gl.TEXTURE_2D,textures[1]);gl.activeTexture(gl.TEXTURE3);
gl.pixelStorei(gl.UNPACK_ROW_LENGTH,7);gl.pixelStorei(gl.UNPACK_SKIP_ROWS,2);gl.pixelStorei(gl.UNPACK_SKIP_PIXELS,3);gl.pixelStorei(gl.UNPACK_ALIGNMENT,8);gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,true);gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,true);gl.enable(gl.RASTERIZER_DISCARD);
const constants=[gl.CURRENT_PROGRAM,gl.VERTEX_ARRAY_BINDING,gl.TRANSFORM_FEEDBACK_BINDING,gl.ACTIVE_TEXTURE,gl.ARRAY_BUFFER_BINDING,gl.PIXEL_UNPACK_BUFFER_BINDING,gl.TRANSFORM_FEEDBACK_BUFFER_BINDING,gl.COPY_READ_BUFFER_BINDING,gl.COPY_WRITE_BUFFER_BINDING,gl.UNPACK_ROW_LENGTH,gl.UNPACK_SKIP_ROWS,gl.UNPACK_SKIP_PIXELS,gl.UNPACK_ALIGNMENT,gl.UNPACK_FLIP_Y_WEBGL,gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL];
const state=()=>[...constants.map(p=>param(p)),gl.isEnabled(gl.RASTERIZER_DISCARD),...textures.map((_,i)=>{const a=param(gl.ACTIVE_TEXTURE);gl.activeTexture(gl.TEXTURE0+i);const t=param(gl.TEXTURE_BINDING_2D);gl.activeTexture(a);return t})];
const before=state(),same=()=>{const after=state();check(after.every((v,i)=>v===before[i]),'Touched GL state not restored')};
queries=0;for(const job of jobs)job.kernel.updateMorphOutput(job.palette,job.weights,job.output);const individualQueries=queries;const expected=jobs.map(j=>read(j.output));same();
queries=0;WebGlSkinner.updateOwnedBatch(jobs);const batchQueries=queries;same();for(let i=0;i<jobs.length;i++)check(JSON.stringify(read(jobs[i].output))===JSON.stringify(expected[i]),'Original GPU output changed');check(batchQueries<individualQueries/2,'State queries did not materially decrease');
const cases=['actualGpu128FieldsExactOriginalMorphOutput','allTouchedStateRestored','singleBatchStateQueryReduction'];
for(const mode of['lateNonfinitePalette','lateNonaffinePalette','lateInvalidWeight','duplicateOutput','deletedOutput','wrongOutputSize']){
 let temporary;const changed=jobs.map(j=>({...j,palette:j.palette.slice(),weights:[...j.weights]})),last=changed.at(-1);
 if(mode==='lateNonfinitePalette')new DataView(last.palette.buffer).setFloat32(0,NaN,true);
 if(mode==='lateNonaffinePalette')new DataView(last.palette.buffer).setFloat32(12,1,true);
 if(mode==='lateInvalidWeight')last.weights[1]=2;
 if(mode==='duplicateOutput')last.output=jobs[0].output;
 if(mode==='deletedOutput'){temporary=gl.createBuffer();gl.deleteBuffer(temporary);last.output=temporary;temporary=undefined}
 if(mode==='wrongOutputSize'){temporary=gl.createBuffer();gl.bindBuffer(gl.COPY_WRITE_BUFFER,temporary);gl.bufferData(gl.COPY_WRITE_BUFFER,4,gl.DYNAMIC_COPY);gl.bindBuffer(gl.COPY_WRITE_BUFFER,null);last.output=temporary}
 const n=draws;reject(()=>WebGlSkinner.updateOwnedBatch(changed));check(draws===n,'Late invalid input dispatched earlier GPU jobs');same();if(temporary)gl.deleteBuffer(temporary);cases.push(mode);
}
const foreignGl=document.createElement('canvas').getContext('webgl2'),foreign=new WebGlSkinner(foreignGl,vertices,1,morph);const foreignJob={...jobs.at(-1),kernel:foreign,output:foreign.createOutputBuffer()};const n=draws;reject(()=>WebGlSkinner.updateOwnedBatch([...jobs.slice(0,3),foreignJob]));check(n===draws,'Foreign kernel issued work');foreignGl.deleteBuffer(foreignJob.output);foreign.dispose();cases.push('foreignContextRejectsBeforeDispatch');
gl.drawArrays=(...a)=>{if(++draws%2===0)throw Error('Injected dispatch failure');return draw(...a)};reject(()=>WebGlSkinner.updateOwnedBatch(jobs));gl.drawArrays=(...a)=>{draws++;return draw(...a)};same();cases.push('midDispatchFailureRestoresState');
WebGlSkinner.updateOwnedBatch(jobs);for(let i=0;i<jobs.length;i++)check(JSON.stringify(read(jobs[i].output))===JSON.stringify(expected[i]),'Recovery dispatch changed output');same();cases.push('subsequentValidDispatch');
for(const j of jobs)gl.deleteBuffer(j.output);for(const k of kernels)k.dispose();for(const t of textures)gl.deleteTexture(t);check(owned.size===0,'Owned GPU objects leaked');cases.push('completeOwnedTeardown');
return{status:'PASS',cases,individualQueries,batchQueries,actualFieldsCompared:128,ownedAfterClose:owned.size,scope:'Private actual GPU/state/prevalidation; pool atomic publication and full controller model checked separately'};
};`);
const deps=await build({entryPoints:[renderer],bundle:true,platform:'browser',outfile:join(out,'renderer.js'),metafile:true,logLevel:'silent'});files.push(join(out,'renderer.js'));
const html=save('index.html','<canvas width="64"height="64"></canvas><script src="renderer.js"></script>'),result=join(out,'gpu.json');
const main=save('main.cjs',`const{app,BrowserWindow}=require('electron'),fs=require('node:fs');app.setPath('userData',${JSON.stringify(join(out,'user-data'))});app.whenReady().then(async()=>{let w;try{w=new BrowserWindow({show:false,webPreferences:{backgroundThrottling:false}});await w.loadFile(${JSON.stringify(html)});fs.writeFileSync(${JSON.stringify(result)},JSON.stringify(await w.webContents.executeJavaScript('(()=>{try{return window.run()}catch(error){return{status:"FAIL",error:String(error),stack:error.stack}}})()')));w.close();app.exit(0)}catch(error){fs.writeFileSync(${JSON.stringify(result)},JSON.stringify({status:'FAIL',error:String(error)}));w?.close();app.exit(1)}});`);
await runEngineGate('R15','r15-render-animation/1','controller-studio-submission-gpu','ACTUAL_GPU_BATCH_STATE_AND_ORIGINAL_NUMERIC_VALIDATION_COMPONENT_PARENT_PENDING',[
 {id:'actual-morph-batch-vs-individual-output-GL-state-late-failure-context-and-teardown',run(){
  const run=spawnSync(electron as unknown as string,[main],{encoding:'utf8',windowsHide:true,timeout:60000,maxBuffer:4*1024*1024});save('process.json',JSON.stringify({exit:run.status,error:run.error?.message,stdout:run.stdout,stderr:run.stderr}));files.push(result);
  assert(!run.error);assert.equal(run.status,0);const r=JSON.parse(readFileSync(result,'utf8'));assert.equal(r.status,'PASS',r.error);assert.equal(r.cases.length,13);assert.equal(r.actualFieldsCompared,128);assert.equal(r.ownedAfterClose,0);return r;
 }}
],['scripts/engine/check-r15-controller-studio-submission-gpu.ts','docs/design/R15-CONTROLLER-STUDIO-SKIN-SUBMISSION-CONTRACT.json',...Object.keys(deps.metafile!.inputs).filter(p=>!p.startsWith('artifacts'))],()=>files);
