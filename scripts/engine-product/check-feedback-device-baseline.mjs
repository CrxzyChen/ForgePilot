/** Minimal no-summary repro. Each variant owns an independent Electron process. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {spawnSync} from 'node:child_process';
import electron from 'electron';
import {runEngineGate} from '../engine/evidence.ts';
const out=mkdtempSync(resolve('artifacts/engine-product/N08/feedback-device-baseline-')),files=[];
const save=(name,value)=>{const path=join(out,name);writeFileSync(path,value);files.push(path);return path;};
const modes=['none','bound','held-unbound','detached','linked-program','initialized'];
save('method.json',JSON.stringify({scope:'No summary prototype, no engine GPU class. Inactive foreign TF with a 128B buffer, fence/flush and zero-timeout polling; original full-state failure retained. held-unbound/detached diagnose state only and are not compatible production fixes.',modes,deadline:5000,source:'artifacts/engine-product/N08/gpu-summary-progress-c9upiczn/result.json'}));
save('renderer.js',`window.run=async mode=>{
 const canvas=document.createElement('canvas'),gl=canvas.getContext('webgl2',{desynchronized:false,preserveDrawingBuffer:true});if(!gl)throw Error('No WebGL2');
 const ext=gl.getExtension('WEBGL_debug_renderer_info'),device={version:gl.getParameter(gl.VERSION),renderer:ext?gl.getParameter(ext.UNMASKED_RENDERER_WEBGL):gl.getParameter(gl.RENDERER)};
 const source=gl.createBuffer(),dummy=gl.createBuffer(),feedback=gl.createTransformFeedback();
 const data=Uint32Array.from({length:513*16},(_,i)=>i+1);gl.bindBuffer(gl.COPY_WRITE_BUFFER,source);gl.bufferData(gl.COPY_WRITE_BUFFER,data,gl.DYNAMIC_READ);gl.bindBuffer(gl.COPY_WRITE_BUFFER,null);
 gl.bindBuffer(gl.ARRAY_BUFFER,dummy);gl.bufferData(gl.ARRAY_BUFFER,128,gl.DYNAMIC_READ);gl.bindBuffer(gl.ARRAY_BUFFER,null);
 let program;const shaders=[];
 if(mode==='linked-program'||mode==='initialized'){
  program=gl.createProgram();for(const[type,text]of [[gl.VERTEX_SHADER,'#version 300 es\\nout vec4 value;void main(){value=vec4(1.0);gl_Position=vec4(0.0);gl_PointSize=1.0;}'],[gl.FRAGMENT_SHADER,'#version 300 es\\nprecision highp float;out vec4 color;void main(){color=vec4(0.0);}']]){const s=gl.createShader(type);shaders.push(s);gl.shaderSource(s,text);gl.compileShader(s);if(!gl.getShaderParameter(s,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(s));gl.attachShader(program,s);}gl.transformFeedbackVaryings(program,['value'],gl.INTERLEAVED_ATTRIBS);gl.linkProgram(program);if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(program));gl.useProgram(program);
 }
 if(mode!=='none'){gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK,feedback);gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER,0,dummy);}
 if(mode==='initialized'){gl.enable(gl.RASTERIZER_DISCARD);gl.beginTransformFeedback(gl.POINTS);gl.drawArrays(gl.POINTS,0,1);gl.endTransformFeedback();gl.disable(gl.RASTERIZER_DISCARD);}
 if(mode==='held-unbound'){gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK,null);gl.bindBuffer(gl.TRANSFORM_FEEDBACK_BUFFER,null);}
 if(mode==='detached')gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER,0,null);
 const setupError=gl.getError();if(setupError)throw Error('Setup:'+setupError);
 const sync=gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE,0);gl.flush();let polls=0,error;
 const started=performance.now();try{while(true){polls++;if(gl.isContextLost())throw Error('Context lost');const status=gl.clientWaitSync(sync,0,0);if(status===gl.ALREADY_SIGNALED||status===gl.CONDITION_SATISFIED)break;if(status!==gl.TIMEOUT_EXPIRED||performance.now()-started>5000)throw Error('Fence:'+status);await new Promise(r=>setTimeout(r,0));}}catch(e){error=String(e);}
 const copy=new Uint32Array(data.length);gl.bindBuffer(gl.COPY_READ_BUFFER,source);gl.getBufferSubData(gl.COPY_READ_BUFFER,0,copy);const readError=gl.getError(),mismatch=copy.findIndex((v,i)=>v!==data[i]);await new Promise(r=>setTimeout(r,50));const lost=gl.isContextLost();
 gl.deleteSync(sync);gl.deleteTransformFeedback(feedback);gl.deleteBuffer(source);gl.deleteBuffer(dummy);if(program)gl.deleteProgram(program);for(const shader of shaders)gl.deleteShader(shader);
 return{status:!error&&!readError&&!lost&&mismatch<0?'PASS':'FAIL',mode,device,polls,elapsed:performance.now()-started,error,readError,lost,mismatch};
};`);
const html=save('index.html','<script src="renderer.js"></script>');
await runEngineGate('N08','engine-product-development/1','feedback-device-baseline','NO_ENGINE_OR_SUMMARY_CODE_INACTIVE_FOREIGN_TF_FENCE_DEVICE_BASELINE',modes.map(mode=>({id:mode,run(){
 const result=join(out,mode+'.json');
 const main=save(mode+'.cjs',`const{app,BrowserWindow}=require('electron'),fs=require('node:fs');app.setPath('userData',${JSON.stringify(join(out,mode+'-profile'))});app.whenReady().then(async()=>{let w;try{w=new BrowserWindow({show:false,webPreferences:{backgroundThrottling:false}});await w.loadFile(${JSON.stringify(html)});const r=await w.webContents.executeJavaScript('window.run('+${JSON.stringify(JSON.stringify(mode))}+').catch(e=>({status:"FAIL",error:String(e),stack:e.stack}))');fs.writeFileSync(${JSON.stringify(result)},JSON.stringify(r));w.close();app.exit(r.status==='PASS'?0:1)}catch(e){fs.writeFileSync(${JSON.stringify(result)},JSON.stringify({status:'FAIL',error:String(e)}));w?.close();app.exit(1)}});`);
 const run=spawnSync(electron,[main,'--enable-logging=stderr','--v=1'],{encoding:'utf8',windowsHide:true,timeout:30000,maxBuffer:16*1024*1024});
 save(mode+'-process.json',JSON.stringify({exit:run.status,error:run.error?.message,stdout:run.stdout,stderr:run.stderr}));files.push(result);assert(!run.error);const r=JSON.parse(readFileSync(result,'utf8'));assert.equal(r.status,'PASS',JSON.stringify(r));assert.equal(run.status,0);return r;
}})),[import.meta.filename,resolve('artifacts/engine-product/N08/gpu-summary-progress-c9upiczn/result.json')],()=>files);
