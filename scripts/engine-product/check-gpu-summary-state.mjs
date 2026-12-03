/** Isolate the preserved foreign-state failure; never relax the full probe. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {build} from 'esbuild';
import electron from 'electron';
import {runEngineGate,hashFile} from '../engine/evidence.ts';
const out=mkdtempSync(resolve('artifacts/engine-product/N08/gpu-summary-state-')),files=[];
const save=(name,data)=>{const p=join(out,name);writeFileSync(p,data);files.push(p);return p;};
const source=resolve('scripts/engine-product/gpu-output-summary-prototype.ts');
const failure=resolve('artifacts/engine-functional/N08/gpu-output-summary/run-jE64yn/result.json');
save('method.json',JSON.stringify({purpose:'Individually exercise foreign state before the same complete integer reduction; original full-state failure remains unmodified.',source,sourceSha256:hashFile(source),failure,failureSha256:hashFile(failure),cases:['neutral','vao','feedback','copy-bindings','unpack-buffer','texture-sampler','unpack-shape','unpack-flags','discard']}));
const renderer=save('renderer.mjs',`import {GpuOutputSummaryPrototype} from ${JSON.stringify(source.replaceAll('\\','/'))};
window.run=async mode=>{const gl=document.createElement('canvas').getContext('webgl2');if(!gl)throw Error('No GL');const q=new GpuOutputSummaryPrototype(gl),source=gl.createBuffer(),data=new Float32Array(513*16);for(let i=0;i<data.length;i+=16){data[i]=1;data[i+1]=-0;data[i+2]=i;data[i+7]=1;}gl.bindBuffer(gl.COPY_WRITE_BUFFER,source);gl.bufferData(gl.COPY_WRITE_BUFFER,data,gl.DYNAMIC_READ);gl.bindBuffer(gl.COPY_WRITE_BUFFER,null);
const dummy=gl.createBuffer(),vao=gl.createVertexArray(),feedback=gl.createTransformFeedback(),texture=gl.createTexture(),sampler=gl.createSampler();gl.bindBuffer(gl.ARRAY_BUFFER,dummy);gl.bufferData(gl.ARRAY_BUFFER,128,gl.DYNAMIC_READ);gl.bindBuffer(gl.ARRAY_BUFFER,null);
if(mode==='vao'){gl.bindVertexArray(vao);gl.vertexAttribDivisor(8,7);gl.bindBuffer(gl.ARRAY_BUFFER,dummy);}
if(mode==='feedback'){gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK,feedback);gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER,0,dummy);}
if(mode==='copy-bindings'){gl.bindBuffer(gl.COPY_READ_BUFFER,dummy);gl.bindBuffer(gl.COPY_WRITE_BUFFER,dummy);}
if(mode==='unpack-buffer')gl.bindBuffer(gl.PIXEL_UNPACK_BUFFER,dummy);
if(mode==='texture-sampler'){gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,texture);gl.bindSampler(0,sampler);gl.activeTexture(gl.TEXTURE3);}
if(mode==='unpack-shape')for(const[p,v]of [[gl.UNPACK_ROW_LENGTH,9],[gl.UNPACK_SKIP_ROWS,1],[gl.UNPACK_SKIP_PIXELS,2],[gl.UNPACK_ALIGNMENT,8]])gl.pixelStorei(p,v);
if(mode==='unpack-flags'){gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,true);gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,true);}
if(mode==='discard')gl.enable(gl.RASTERIZER_DISCARD);
const before=gl.getError();if(before)throw Error('Setup GL:'+before);let response,error;try{const candidate=q.submit(source,513,[{start:0,count:513}],'isolate'),start=performance.now();while(true){response=candidate.poll('isolate');if(response.status==='ready')break;if(performance.now()-start>5000)throw Error('Poll timeout');await new Promise(r=>setTimeout(r,0));}}catch(e){error=String(e);}
const result=new Uint32Array(data.length);gl.bindBuffer(gl.COPY_READ_BUFFER,source);gl.getBufferSubData(gl.COPY_READ_BUFFER,0,result);const readError=gl.getError(),expected=new Uint32Array(data.buffer),mismatch=result.findIndex((v,i)=>v!==expected[i]);await new Promise(r=>setTimeout(r,50));const lost=gl.isContextLost();q.dispose();gl.deleteBuffer(source);gl.deleteBuffer(dummy);gl.deleteVertexArray(vao);gl.deleteTransformFeedback(feedback);gl.deleteTexture(texture);gl.deleteSampler(sampler);return{status:!error&&!lost&&!readError&&mismatch<0?'PASS':'FAIL',mode,error,readError,lost,mismatch,expected:expected[mismatch],actual:result[mismatch],summary:response?.status==='ready'?Array.from(response.value):null};};`);
const bundle=join(out,'renderer.js'),built=await build({entryPoints:[renderer],outfile:bundle,bundle:true,platform:'browser',metafile:true,logLevel:'silent'});files.push(bundle);
const html=save('index.html','<script src="renderer.js"></script>');
const cases=['neutral','vao','feedback','copy-bindings','unpack-buffer','texture-sampler','unpack-shape','unpack-flags','discard'];
await runEngineGate('N08','engine-product-development/1','gpu-summary-state','INDIVIDUAL_FOREIGN_STATE_ISOLATION_RETAINS_FULL_PROBE_FAILURE',cases.map(mode=>({id:mode,run(){
 const result=join(out,mode+'.json'),main=save(mode+'.cjs',`const{app,BrowserWindow}=require('electron'),fs=require('node:fs');app.setPath('userData',${JSON.stringify(join(out,mode+'-profile'))});app.whenReady().then(async()=>{let w;try{w=new BrowserWindow({show:false,webPreferences:{backgroundThrottling:false}});await w.loadFile(${JSON.stringify(html)});const r=await w.webContents.executeJavaScript('window.run('+${JSON.stringify(JSON.stringify(mode))}+').catch(e=>({status:"FAIL",error:String(e),stack:e.stack}))');fs.writeFileSync(${JSON.stringify(result)},JSON.stringify(r));w.close();app.exit(r.status==='PASS'?0:1)}catch(e){fs.writeFileSync(${JSON.stringify(result)},JSON.stringify({status:'FAIL',error:String(e)}));w?.close();app.exit(1)}});`);
 const run=spawnSync(electron,[main],{encoding:'utf8',windowsHide:true,timeout:30000});save(mode+'-process.json',JSON.stringify({exit:run.status,error:run.error?.message,stdout:run.stdout,stderr:run.stderr}));files.push(result);assert(!run.error);const r=JSON.parse(readFileSync(result,'utf8'));assert.equal(r.status,'PASS',JSON.stringify(r));assert.equal(run.status,0);return r;
}})),[import.meta.filename,source,failure,...Object.keys(built.metafile.inputs)],()=>files);
