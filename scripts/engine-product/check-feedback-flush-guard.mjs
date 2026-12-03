/** Withdrawn after ordinary input132.0286ms failure. Explicit frozen replay only. */
/** Diagnostic fences locate an existing foreign-feedback failure; not a speed test. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {spawnSync} from 'node:child_process';
import electron from 'electron';
import {build} from 'esbuild';
import {hashFile,runEngineGate} from '../engine/evidence.ts';
const contract=resolve('docs/development/contracts/N08-FEEDBACK-FLUSH-GUARD.json'),spec=JSON.parse(readFileSync(contract,'utf8'));
assert.equal(hashFile(spec.snapshot),spec.sourceSha256);
const archived="D:\\game-creator\\artifacts\\engine-product\\N08\\feedback-flush-candidate-cziyz2n9\\controller-gpu-candidate.ts";assert.equal(hashFile(archived),"f724e59f5a6758a5dd446453fe14fc8d51d7a5ee8cbf2073134f52c6f3dc0bfe");
const prior=resolve('artifacts/engine-functional/N08/certificate-owned-batch/run-1fw9MG/result.json');
const out=mkdtempSync(resolve('artifacts/engine-product/N08/feedback-flush-guard-check-')),files=[],inputs=[import.meta.filename,contract,prior,electron,spec.source,spec.snapshot,archived];
const save=(name,data)=>{const p=join(out,name);writeFileSync(p,data);files.push(p);return p;};
for(const name of ['Original','Candidate']){const bundle=join(out,name+'.js'),built=await build({stdin:{contents:"export{WebGlSkinner}from'./studio/electron/renderer/webgl-animation-skinner.ts';export{SkinOutputCertificate}from'./studio/electron/renderer/skin-output-certificate.ts';export{ControllerGpuCandidate}from'./studio/electron/renderer/controller-gpu-candidate.ts';",resolveDir:process.cwd(),loader:'ts'},bundle:true,plugins:[{name:'withdrawn-flush-guard',setup(api){api.onResolve({filter:/controller-gpu-candidate\.ts$/},()=>({path:archived}));}}],platform:'browser',format:'iife',globalName:name,outfile:bundle,metafile:true,logLevel:'silent'});files.push(bundle);save(name+'-meta.json',JSON.stringify(built.metafile));inputs.push(...Object.keys(built.metafile.inputs).filter(p=>p!=='<stdin>').map(p=>resolve(p)));}
const probe=resolve('scripts/engine-product/certificate-owned-batch-probe.mjs'),original=String(readFileSync(probe,'utf8')),cut=original.indexOf(' const controls=[];');assert(cut>0);
const extension=`
 const variant=new URL(location.href).searchParams.get('variant'),arm=arms[0],stages=[],reads=[];let contextLostEvent=false;
 gl.canvas.addEventListener('webglcontextlost',()=>{contextLostEvent=true;});
 const readBuffer=gl.getBufferSubData.bind(gl);gl.getBufferSubData=(...a)=>{const result=readBuffer(...a);if(a[2] instanceof Uint32Array)reads.push({length:a[2].length,first:Array.from(a[2].slice(0,16)),last:Array.from(a[2].slice(-16)),nonzero:a[2].reduce((n,v)=>n+Number(v!==0),0)});return result;};
 const drain=async(id,work=()=>true)=>{const c=new Original.ControllerGpuCandidate(gl,id,{validateAndPublish:work,cancel:()=>arm.certificate.cancel()});return finish(c,id);};
 const skin=frame=>{arm.arena=Original.WebGlSkinner.submitUnpublishedInstancedBatch(ordered(arm,frame),undefined,undefined,undefined,arm.arena,undefined,'copy');};
 const certify=async id=>{const rows=targets();arm.certificate.enqueue(arm.arena.buffer,49152,rows);stages.push({at:id+'-enqueued'});const valid=await drain(id,()=>arm.certificate.read());check(valid,'Unexpected conservative fallback');return rows;};
 // Reproduce the same warm arena/certificate condition before changing foreign state.
 for(let frame=0;frame<3;frame++){skin(frame);await certify('warm'+frame);}reads.length=0;stages.length=0;
 const dummy=gl.createBuffer(),feedback=gl.createTransformFeedback();gl.bindBuffer(gl.ARRAY_BUFFER,dummy);gl.bufferData(gl.ARRAY_BUFFER,variant==='large-buffer'?49152*64:128,gl.DYNAMIC_READ);gl.bindBuffer(gl.ARRAY_BUFFER,null);
 if(variant==='settled-buffer')await drain('fixture-allocation');
 if(variant!=='default')gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK,variant.startsWith('default-indexed')?null:feedback);
 if(!['default','empty-feedback'].includes(variant))gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER,variant==='default-indexed-one'?1:0,dummy);
 const before={feedback:gl.getParameter(gl.TRANSFORM_FEEDBACK_BINDING),generic:gl.getParameter(gl.TRANSFORM_FEEDBACK_BUFFER_BINDING),indexed:gl.getIndexedParameter(gl.TRANSFORM_FEEDBACK_BUFFER_BINDING,variant==='default-indexed-one'?1:0)};
 let outcome;try{
  if(variant!=='certificate-only'){skin(4);stages.push({at:'skin-submitted'});}
  if(variant==='skin-only'){
   const values=new Float32Array(49152*16);await drain('skin-only',()=>{const prev=gl.getParameter(gl.COPY_READ_BUFFER_BINDING);try{gl.bindBuffer(gl.COPY_READ_BUFFER,arm.arena.buffer);gl.getBufferSubData(gl.COPY_READ_BUFFER,0,values);}finally{gl.bindBuffer(gl.COPY_READ_BUFFER,prev);}check(gl.getError()===gl.NO_ERROR,'Skin read GL error');return true;});
   let invalid=0;for(let i=0;i<values.length;i+=16)if(!Number.isFinite(values[i])||values[i+3]!==1||values[i+7]!==1||Math.abs(values[i+11])!==1)invalid++;
   stages.push({at:'skin-read',invalid,first:Array.from(values.slice(0,16)),last:Array.from(values.slice(-16))});check(invalid===0,'Skin output invalid');
  }else{
   if(variant==='drain-skin')await drain('skin-drain');
   const rows=targets();arm.certificate.enqueue(arm.arena.buffer,49152,rows);stages.push({at:'certificate-enqueued'});
   if(variant==='unbind-before-read')gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK,null);
   const valid=await drain('certificate',()=>arm.certificate.read());check(valid,'Certificate fallback');stages.push({at:'certificate-read',first:rows[0],last:rows.at(-1)});
  }
  outcome={status:'PASS'};
 }catch(e){outcome={status:'FAIL',error:String(e),stack:e.stack};}
 const restored=before.feedback===gl.getParameter(gl.TRANSFORM_FEEDBACK_BINDING)&&before.generic===gl.getParameter(gl.TRANSFORM_FEEDBACK_BUFFER_BINDING)&&before.indexed===gl.getIndexedParameter(gl.TRANSFORM_FEEDBACK_BUFFER_BINDING,variant==='default-indexed-one'?1:0);
 await new Promise(r=>setTimeout(r,100));
 gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK,null);for(let i=0;i<4;i++)gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER,i,null);gl.bindBuffer(gl.TRANSFORM_FEEDBACK_BUFFER,null);gl.deleteBuffer(dummy);gl.deleteTransformFeedback(feedback);for(const item of arms){if(item.arena)gl.deleteBuffer(item.arena.buffer);item.certificate.dispose();item.kernels.forEach(k=>k.dispose());}
 check(!owned.size&&allocated===deleted,'Final actual resource retirement');
 return{status:'OBSERVED',variant,outcome,stages,reads,restored,contextLostEvent,contextLost:gl.isContextLost(),qualification:'NOT_RUN',allocated,deleted,ownedAfterClose:owned.size,scope:'Withdrawn frozen flush guard actual GL output/state/resource regression; no performance qualification.'};
};`;
save('probe.js',original.slice(0,cut)+extension);save('derivation.json',JSON.stringify({source:probe,sourceSha256:hashFile(probe),cut,extension},null,2));
const html=save('index.html','<script src="Original.js"></script><script src="Candidate.js"></script><script src="probe.js"></script>');
const variants=['default','foreign-feedback','settled-buffer','skin-only','certificate-only','drain-skin','empty-feedback','large-buffer','default-indexed','default-indexed-one'];
const main=save('main.cjs',`const{app,BrowserWindow}=require('electron'),fs=require('node:fs'),path=require('node:path');const variant=process.argv[2];app.setPath('userData',${JSON.stringify(join(out,'profile'))}+variant);app.whenReady().then(async()=>{const w=new BrowserWindow({show:false,webPreferences:{backgroundThrottling:false}});let result;try{await w.loadFile(${JSON.stringify(html)},{query:{variant}});result=await w.webContents.executeJavaScript('window.run().catch(e=>({status:"FAIL",error:String(e),stack:e.stack}))');}catch(e){result={variant,status:'FAIL',error:String(e)};}finally{w.close();}fs.writeFileSync(path.join(${JSON.stringify(out)},variant+'.json'),JSON.stringify({...result,versions:process.versions}));app.exit(0);});`);
await runEngineGate('N08','engine-product-development/1','feedback-flush-guard-replay','WITHDRAWN_FLUSH_GUARD_ACTUAL_GL_NOT_PRODUCTION',[{id:'ten-production-foreign-feedback-stage-default-indexed-and-retirement-controls',run(){const rows=[];for(const variant of variants){const p=spawnSync(electron,[main,variant],{encoding:'utf8',windowsHide:true,timeout:15000,maxBuffer:4*1024*1024});save(variant+'-process.json',JSON.stringify({exit:p.status,error:p.error?.message,stdout:p.stdout,stderr:p.stderr}));assert(!p.error);assert.equal(p.status,0);const path=join(out,variant+'.json');files.push(path);const r=JSON.parse(readFileSync(path,'utf8'));assert.equal(r.status,'OBSERVED');assert.equal(r.variant,variant);assert.equal(r.outcome.status,'PASS',r.outcome.error);assert.equal(r.contextLost,false);assert.equal(r.contextLostEvent,false);assert.equal(r.restored,true);assert.equal(r.ownedAfterClose,0);assert.equal(r.allocated,r.deleted);rows.push(r);}save('result.json',JSON.stringify({qualification:'NOT_RUN',rows},null,2));return{qualification:'NOT_RUN',rows};}}],inputs,()=>files);
