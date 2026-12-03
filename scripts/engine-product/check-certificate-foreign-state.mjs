/** Attribute the newly observed original/candidate foreign-state failure. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {spawnSync} from 'node:child_process';
import electron from 'electron';
import {hashFile,runEngineGate} from '../engine/evidence.ts';
const prior=resolve('artifacts/engine-functional/N08/certificate-owned-batch/run-1fw9MG/result.json'),gate=JSON.parse(readFileSync(prior,'utf8'));assert.equal(gate.status,'FAIL');
const out=mkdtempSync(resolve('artifacts/engine-product/N08/certificate-foreign-state-')),files=[],inputs=[import.meta.filename,prior,electron];
const save=(name,value)=>{const p=join(out,name);writeFileSync(p,value);files.push(p);return p;};
for(const name of ['Original.js','Candidate.js','probe.js']){const p=Object.keys(gate.artifactHashes).find(p=>p.endsWith('\\'+name));assert(p);assert.equal(hashFile(p),gate.artifactHashes[p]);inputs.push(p);if(name!=='probe.js')save(name,readFileSync(p));}
const probePath=Object.keys(gate.artifactHashes).find(p=>p.endsWith('\\probe.js')),original=String(readFileSync(probePath,'utf8')),start=original.indexOf(' gl.bindBuffer(gl.ARRAY_BUFFER,dummy);'),end=original.indexOf(' const foreign=state();');assert(start>0&&end>start);
const setup=`
 const variant=new URL(location.href).searchParams.get('variant'),has=name=>variant==='all'||variant===name;
 gl.bindBuffer(gl.ARRAY_BUFFER,dummy);gl.bufferData(gl.ARRAY_BUFFER,128,gl.DYNAMIC_READ);gl.bindBuffer(gl.ARRAY_BUFFER,null);
 gl.bindTexture(gl.TEXTURE_2D,texture);gl.texStorage2D(gl.TEXTURE_2D,1,gl.RGBA8,16,16);gl.bindFramebuffer(gl.FRAMEBUFFER,framebuffer);gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,texture,0);check(gl.checkFramebufferStatus(gl.FRAMEBUFFER)===gl.FRAMEBUFFER_COMPLETE,'Complete foreign FBO');gl.bindFramebuffer(gl.FRAMEBUFFER,null);gl.bindTexture(gl.TEXTURE_2D,null);
 if(has('array-buffer'))gl.bindBuffer(gl.ARRAY_BUFFER,dummy);
 if(has('vertex-array'))gl.bindVertexArray(vao);
 if(has('feedback')){gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK,feedback);gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER,0,dummy);}
 if(has('copy-buffers')){gl.bindBuffer(gl.COPY_READ_BUFFER,dummy);gl.bindBuffer(gl.COPY_WRITE_BUFFER,dummy);}
 if(has('unpack-buffer'))gl.bindBuffer(gl.PIXEL_UNPACK_BUFFER,dummy);
 if(has('pack-buffer'))gl.bindBuffer(gl.PIXEL_PACK_BUFFER,dummy);
 if(has('texture-units')){gl.activeTexture(gl.TEXTURE1);gl.bindTexture(gl.TEXTURE_2D,texture);gl.activeTexture(gl.TEXTURE3);}
 if(has('fbo'))gl.bindFramebuffer(gl.FRAMEBUFFER,framebuffer);
 if(has('raster')){gl.viewport(3,4,5,6);gl.enable(gl.BLEND);gl.enable(gl.DEPTH_TEST);}
 if(has('mask'))gl.colorMask(false,true,false,true);
 if(has('discard'))gl.enable(gl.RASTERIZER_DISCARD);
 if(has('unpack')){gl.pixelStorei(gl.UNPACK_ROW_LENGTH,9);gl.pixelStorei(gl.UNPACK_SKIP_ROWS,1);}
 if(has('pack'))gl.pixelStorei(gl.PACK_ALIGNMENT,8);
 check(gl.getError()===gl.NO_ERROR,'Setup GL error');const foreign=state(),observations=[];
 for(const index of [Number(new URL(location.href).searchParams.get('arm'))]){const combined=index===1;try{await transaction(arms[index],1,combined);check(state().every((v,i)=>Object.is(v,foreign[i])),'State restoration');observations.push({index,status:'PASS'});}catch(e){observations.push({index,status:'FAIL',error:String(e),contextLost:gl.isContextLost(),restored:state().every((v,i)=>Object.is(v,foreign[i]))});}}
 return{status:'OBSERVED',variant,observations,qualification:'NOT_RUN',scope:'Fresh diagnostic context closes after observation; no resource-retirement or performance qualification.'};
};`;
save('probe.js',original.slice(0,start)+setup);save('derivation.json',JSON.stringify({probePath,sourceSha256:hashFile(probePath),start,end,replacement:setup},null,2));
const html=save('index.html','<script src="Original.js"></script><script src="Candidate.js"></script><script src="probe.js"></script>'),result=join(out,'result.json');files.push(result);
const variants=['array-buffer','vertex-array','feedback','copy-buffers','unpack-buffer','pack-buffer','texture-units'];
const main=save('main.cjs',`const{app,BrowserWindow}=require('electron'),fs=require('node:fs'),path=require('node:path');const variant=process.argv[2],arm=process.argv[3];app.setPath('userData',${JSON.stringify(join(out,'profile'))}+variant+arm);app.whenReady().then(async()=>{const w=new BrowserWindow({show:false,webPreferences:{backgroundThrottling:false}});let result;try{await w.loadFile(${JSON.stringify(html)},{query:{variant,arm}});result=await w.webContents.executeJavaScript('window.run().catch(e=>({status:"FAIL",error:String(e),stack:e.stack}))');}catch(e){result={variant,arm,status:'FAIL',error:String(e)};}finally{w.close();}fs.writeFileSync(path.join(${JSON.stringify(out)},variant+'-'+arm+'.json'),JSON.stringify({...result,versions:process.versions}));app.exit(0);});`);
await runEngineGate('N08','engine-product-development/1','certificate-foreign-state','DIAGNOSTIC_OBSERVATIONS_NOT_FUNCTIONAL_ACCEPTANCE',[{id:'seven-isolated-process-original-and-candidate-binding-groups',run(){const rows=[];for(const variant of variants)for(const arm of [0,1]){const p=spawnSync(electron,[main,variant,String(arm)],{encoding:'utf8',windowsHide:true,timeout:15000,maxBuffer:4*1024*1024});save(variant+'-'+arm+'-process.json',JSON.stringify({exit:p.status,error:p.error?.message,stdout:p.stdout,stderr:p.stderr}));assert(!p.error);assert.equal(p.status,0);const path=join(out,variant+'-'+arm+'.json');files.push(path);const r=JSON.parse(readFileSync(path,'utf8'));assert.equal(r.status,'OBSERVED');assert.equal(r.variant,variant);assert.equal(r.observations.length,1);rows.push(r);}save('result.json',JSON.stringify({qualification:'NOT_RUN',rows},null,2));return{qualification:'NOT_RUN',rows};}}],inputs,()=>files);
