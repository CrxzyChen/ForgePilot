/** Test whether empty indexed bindings can prove feedback inactivity. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {spawnSync} from 'node:child_process';
import electron from 'electron';
import {runEngineGate} from '../engine/evidence.ts';
const out=mkdtempSync(resolve('artifacts/engine-product/N08/feedback-empty-active-')),files=[];
const save=(name,data)=>{const p=join(out,name);writeFileSync(p,data);files.push(p);return p;};
save('probe.js',`window.run=()=>{
 const gl=document.createElement('canvas').getContext('webgl2');if(!gl)throw Error('WebGL2 unavailable');const rows=[];
 const shader=(type,text)=>{const s=gl.createShader(type);gl.shaderSource(s,text);gl.compileShader(s);if(!gl.getShaderParameter(s,gl.COMPILE_STATUS))throw Error('compile');return s;};
 const vs=shader(gl.VERTEX_SHADER,'#version 300 es\\nout float value;void main(){value=1.0;gl_Position=vec4(0.0);}'),fs=shader(gl.FRAGMENT_SHADER,'#version 300 es\\nprecision highp float;out vec4 color;void main(){color=vec4(1.0);}'),p=gl.createProgram();gl.attachShader(p,vs);gl.attachShader(p,fs);gl.transformFeedbackVaryings(p,['value'],gl.INTERLEAVED_ATTRIBS);gl.linkProgram(p);if(!gl.getProgramParameter(p,gl.LINK_STATUS))throw Error('link');
 for(const paused of [false,true])for(const operation of ['unbind','delete']){
  const tf=gl.createTransformFeedback(),buffer=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,buffer);gl.bufferData(gl.ARRAY_BUFFER,128,gl.DYNAMIC_READ);gl.bindBuffer(gl.ARRAY_BUFFER,null);gl.finish();
  gl.useProgram(p);gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK,tf);gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER,0,buffer);gl.beginTransformFeedback(gl.POINTS);if(paused)gl.pauseTransformFeedback();if(gl.getError()!==gl.NO_ERROR)throw Error('setup');
  if(operation==='unbind')gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER,0,null);else gl.deleteBuffer(buffer);
  const error=gl.getError(),active=gl.getParameter(gl.TRANSFORM_FEEDBACK_ACTIVE),isPaused=gl.getParameter(gl.TRANSFORM_FEEDBACK_PAUSED),slots=gl.getParameter(gl.MAX_TRANSFORM_FEEDBACK_SEPARATE_ATTRIBS),empty=Array.from({length:slots},(_,i)=>gl.getIndexedParameter(gl.TRANSFORM_FEEDBACK_BUFFER_BINDING,i)===null).every(Boolean);
  rows.push({paused,operation,error,active,isPaused,empty});gl.endTransformFeedback();gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER,0,null);gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK,null);gl.bindBuffer(gl.TRANSFORM_FEEDBACK_BUFFER,null);if(operation!=='delete'||gl.isBuffer(buffer))gl.deleteBuffer(buffer);gl.deleteTransformFeedback(tf);if(gl.getError()!==gl.NO_ERROR)throw Error('cleanup');
 }
 gl.useProgram(null);gl.deleteProgram(p);gl.deleteShader(vs);gl.deleteShader(fs);return{status:'OBSERVED',rows,emptyDoesNotProveInactive:rows.some(r=>r.empty&&r.active),qualification:'NOT_RUN'};
};`);
const html=save('index.html','<script src="probe.js"></script>'),result=join(out,'result.json');files.push(result);
const main=save('main.cjs',`const{app,BrowserWindow}=require('electron'),fs=require('node:fs');app.setPath('userData',${JSON.stringify(join(out,'profile'))});app.whenReady().then(async()=>{const w=new BrowserWindow({show:false});let r;try{await w.loadFile(${JSON.stringify(html)});r=await w.webContents.executeJavaScript('window.run()');}catch(e){r={status:'FAIL',error:String(e)};}fs.writeFileSync(${JSON.stringify(result)},JSON.stringify({...r,versions:process.versions}));w.close();app.exit(r.status==='OBSERVED'?0:1);});`);
await runEngineGate('N08','engine-product-development/1','feedback-empty-active','ACTUAL_GL_INACTIVITY_INFERENCE_DIAGNOSTIC',[{id:'active-paused-unbind-delete-four-observations',run(){const p=spawnSync(electron,[main],{encoding:'utf8',windowsHide:true,timeout:15000});save('process.json',JSON.stringify({exit:p.status,error:p.error?.message,stdout:p.stdout,stderr:p.stderr}));assert(!p.error);const r=JSON.parse(readFileSync(result,'utf8'));assert.equal(p.status,0,r.error);assert.equal(r.rows.length,4);return r;}}],[import.meta.filename,electron],()=>files);
