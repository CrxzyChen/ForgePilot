/** Diagnostic fences locate an existing foreign-feedback failure; not a speed test. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {spawnSync} from 'node:child_process';
import electron from 'electron';
import {hashFile,runEngineGate} from '../engine/evidence.ts';
const contract=resolve('docs/development/contracts/N08-FOREIGN-FEEDBACK-STAGES.json'),spec=JSON.parse(readFileSync(contract,'utf8'));
for(const[p,h]of Object.entries(spec.sourceHashes))assert.equal(hashFile(p),h);
const prior=resolve('artifacts/engine-functional/N08/certificate-owned-batch/run-1fw9MG/result.json'),g=JSON.parse(readFileSync(prior,'utf8'));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/foreign-feedback-bindings-')),files=[],inputs=[import.meta.filename,contract,prior,electron,...Object.keys(spec.sourceHashes)];
const save=(name,data)=>{const p=join(out,name);writeFileSync(p,data);files.push(p);return p;};
for(const name of ['Original.js','Candidate.js']){const p=Object.keys(g.artifactHashes).find(p=>p.endsWith('\\'+name));assert.equal(hashFile(p),g.artifactHashes[p]);inputs.push(p);save(name,readFileSync(p));}
const probe=resolve('scripts/engine-product/certificate-owned-batch-probe.mjs'),original=String(readFileSync(probe,'utf8')),cut=original.indexOf(' const controls=[];');assert(cut>0);
const extension=`
 const variant=new URL(location.href).searchParams.get('variant'),arm=arms[0],stages=[],reads=[];let contextLostEvent=false;
 gl.canvas.addEventListener('webglcontextlost',()=>{contextLostEvent=true;});
 const readBuffer=gl.getBufferSubData.bind(gl);gl.getBufferSubData=(...a)=>{const result=readBuffer(...a);if(a[2] instanceof Uint32Array)reads.push({length:a[2].length,first:Array.from(a[2].slice(0,16)),last:Array.from(a[2].slice(-16)),nonzero:a[2].reduce((n,v)=>n+Number(v!==0),0)});return result;};
 const drain=async(id,work=()=>true)=>{const c=new Original.ControllerGpuCandidate(gl,id,{validateAndPublish:work,cancel:()=>arm.certificate.cancel()});if(id==='certificate'&&variant==='unbind-before-poll')gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK,null);return finish(c,id);};
 const skin=frame=>{arm.arena=Original.WebGlSkinner.submitUnpublishedInstancedBatch(ordered(arm,frame),undefined,undefined,undefined,arm.arena,undefined,'copy');};
 const certify=async id=>{const rows=targets();arm.certificate.enqueue(arm.arena.buffer,49152,rows);stages.push({at:id+'-enqueued'});const valid=await drain(id,()=>arm.certificate.read());check(valid,'Unexpected conservative fallback');return rows;};
 // Reproduce the same warm arena/certificate condition before changing foreign state.
 for(let frame=0;frame<3;frame++){skin(frame);await certify('warm'+frame);}reads.length=0;stages.length=0;
 const dummy=gl.createBuffer(),feedback=gl.createTransformFeedback();gl.bindBuffer(gl.ARRAY_BUFFER,dummy);gl.bufferData(gl.ARRAY_BUFFER,variant==='explicit-data'?new Uint8Array(128):128,gl.DYNAMIC_READ);if(variant==='query-before-bind')check(gl.getBufferParameter(gl.ARRAY_BUFFER,gl.BUFFER_SIZE)===128,'Foreign size');gl.bindBuffer(gl.ARRAY_BUFFER,null);
 if(variant==='settled-buffer')await drain('fixture-allocation');
 if(variant==='unbind-around-flush'){const flush=gl.flush.bind(gl);gl.flush=()=>{const old=gl.getParameter(gl.TRANSFORM_FEEDBACK_BINDING);gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK,null);try{return flush();}finally{gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK,old);}};}
 if(variant==='unbind-around-fence'){const fence=gl.fenceSync.bind(gl);gl.fenceSync=(...a)=>{const old=gl.getParameter(gl.TRANSFORM_FEEDBACK_BINDING);gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK,null);try{return fence(...a);}finally{gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK,old);}};}
 if(variant!=='default')gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK,variant.startsWith('default-')?null:feedback);
 if(!['default','empty-feedback'].includes(variant))gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER,0,dummy);
 if(variant.endsWith('generic-only')){gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER,0,null);gl.bindBuffer(gl.TRANSFORM_FEEDBACK_BUFFER,dummy);}
 if(variant.endsWith('indexed-only'))gl.bindBuffer(gl.TRANSFORM_FEEDBACK_BUFFER,null);
 const bindingState={genericDummy:gl.getParameter(gl.TRANSFORM_FEEDBACK_BUFFER_BINDING)===dummy,indexedDummy:gl.getIndexedParameter(gl.TRANSFORM_FEEDBACK_BUFFER_BINDING,0)===dummy,named:gl.getParameter(gl.TRANSFORM_FEEDBACK_BINDING)===feedback};
 if(variant==='inspect-feedback-bind'){const previous=gl.getParameter(gl.TRANSFORM_FEEDBACK_BINDING),buffer=gl.getParameter(gl.TRANSFORM_FEEDBACK_BUFFER_BINDING);gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK,null);bindingState.genericDummyAfterBindDefault=gl.getParameter(gl.TRANSFORM_FEEDBACK_BUFFER_BINDING)===dummy;bindingState.defaultIndexedDummy=gl.getIndexedParameter(gl.TRANSFORM_FEEDBACK_BUFFER_BINDING,0)===dummy;gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK,previous);gl.bindBuffer(gl.TRANSFORM_FEEDBACK_BUFFER,buffer);}
 if(variant==='unbind-generic-around-flush'){const flush=gl.flush.bind(gl);gl.flush=()=>{const buffer=gl.getParameter(gl.TRANSFORM_FEEDBACK_BUFFER_BINDING);gl.bindBuffer(gl.TRANSFORM_FEEDBACK_BUFFER,null);try{return flush();}finally{gl.bindBuffer(gl.TRANSFORM_FEEDBACK_BUFFER,buffer);}};}
 const before={feedback:gl.getParameter(gl.TRANSFORM_FEEDBACK_BINDING),generic:gl.getParameter(gl.TRANSFORM_FEEDBACK_BUFFER_BINDING),indexed:gl.getIndexedParameter(gl.TRANSFORM_FEEDBACK_BUFFER_BINDING,0)};
 let outcome;try{
  if(variant!=='certificate-only'){skin(4);stages.push({at:'skin-submitted'});}
  if(variant==='skin-only'){
   const values=new Float32Array(49152*16);await drain('skin-only',()=>{const prev=gl.getParameter(gl.COPY_READ_BUFFER_BINDING);try{gl.bindBuffer(gl.COPY_READ_BUFFER,arm.arena.buffer);gl.getBufferSubData(gl.COPY_READ_BUFFER,0,values);}finally{gl.bindBuffer(gl.COPY_READ_BUFFER,prev);}check(gl.getError()===gl.NO_ERROR,'Skin read GL error');return true;});
   let invalid=0;for(let i=0;i<values.length;i+=16)if(!Number.isFinite(values[i])||values[i+3]!==1||values[i+7]!==1||Math.abs(values[i+11])!==1)invalid++;
   stages.push({at:'skin-read',invalid,first:Array.from(values.slice(0,16)),last:Array.from(values.slice(-16))});check(invalid===0,'Skin output invalid');
  }else{
   if(variant==='drain-skin')await drain('skin-drain');
   const rows=targets();arm.certificate.enqueue(arm.arena.buffer,49152,rows);stages.push({at:'certificate-enqueued'});
   if(variant==='unbind-before-fence')gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK,null);
   const valid=await drain('certificate',()=>arm.certificate.read());check(valid,'Certificate fallback');stages.push({at:'certificate-read',first:rows[0],last:rows.at(-1)});
  }
  outcome={status:'PASS'};
 }catch(e){outcome={status:'FAIL',error:String(e),stack:e.stack};}
 const restored=before.feedback===gl.getParameter(gl.TRANSFORM_FEEDBACK_BINDING)&&before.generic===gl.getParameter(gl.TRANSFORM_FEEDBACK_BUFFER_BINDING)&&before.indexed===gl.getIndexedParameter(gl.TRANSFORM_FEEDBACK_BUFFER_BINDING,0);
 await new Promise(r=>setTimeout(r,100));
 return{status:'OBSERVED',variant,bindingState,outcome,stages,reads,restored,contextLostEvent,contextLost:gl.isContextLost(),qualification:'NOT_RUN',scope:'Diagnostic context/process closes; no performance or full lifecycle qualification.'};
};`;
save('probe.js',original.slice(0,cut)+extension);save('derivation.json',JSON.stringify({source:probe,sourceSha256:hashFile(probe),cut,extension},null,2));
const html=save('index.html','<script src="Original.js"></script><script src="Candidate.js"></script><script src="probe.js"></script>');
const variants=['named-indexed-only','default-indexed-only','named-generic-only','default-generic-only','unbind-generic-around-flush','inspect-feedback-bind'];
const main=save('main.cjs',`const{app,BrowserWindow}=require('electron'),fs=require('node:fs'),path=require('node:path');const variant=process.argv[2];app.setPath('userData',${JSON.stringify(join(out,'profile'))}+variant);app.whenReady().then(async()=>{const w=new BrowserWindow({show:false,webPreferences:{backgroundThrottling:false}});let result;try{await w.loadFile(${JSON.stringify(html)},{query:{variant}});result=await w.webContents.executeJavaScript('window.run().catch(e=>({status:"FAIL",error:String(e),stack:e.stack}))');}catch(e){result={variant,status:'FAIL',error:String(e)};}finally{w.close();}fs.writeFileSync(path.join(${JSON.stringify(out)},variant+'.json'),JSON.stringify({...result,versions:process.versions}));app.exit(0);});`);
await runEngineGate('N08','engine-product-development/1','foreign-feedback-bindings','GENERIC_VS_INDEXED_FEEDBACK_DIAGNOSTIC_NOT_ACCEPTANCE',[{id:'six-isolated-process-generic-indexed-and-flush-binding-controls',run(){const rows=[];for(const variant of variants){const p=spawnSync(electron,[main,variant],{encoding:'utf8',windowsHide:true,timeout:15000,maxBuffer:4*1024*1024});save(variant+'-process.json',JSON.stringify({exit:p.status,error:p.error?.message,stdout:p.stdout,stderr:p.stderr}));assert(!p.error);assert.equal(p.status,0);const path=join(out,variant+'.json');files.push(path);const r=JSON.parse(readFileSync(path,'utf8'));assert.equal(r.status,'OBSERVED');assert.equal(r.variant,variant);rows.push(r);}save('result.json',JSON.stringify({qualification:'NOT_RUN',rows},null,2));return{qualification:'NOT_RUN',rows};}}],inputs,()=>files);
