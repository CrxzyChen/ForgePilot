/** Isolated output-buffer usage trial. All production validation remains intact. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {build} from 'esbuild';
import electron from 'electron';
import {hashFile,runEngineGate} from '../engine/evidence.ts';
const contract=resolve('docs/development/contracts/N08-FINAL-FENCE-PROGRESS-COPY.json'),spec=JSON.parse(readFileSync(contract,'utf8'));
for(const[p,h]of Object.entries(spec.sourceHashes))assert.equal(hashFile(p),h,p);
const out=mkdtempSync(resolve('artifacts/engine-product/N08/final-fence-progress-copy-')),files=[],inputs=new Set([import.meta.filename,contract,electron,...Object.keys(spec.sourceHashes)]);
const save=(name,text)=>{const p=join(out,name);writeFileSync(p,text);files.push(p);return p;};
for(const name of ['Original','Candidate']){
 const bundle=join(out,name+'.js'),built=await build({stdin:{contents:"export{WebGlSkinner}from'./studio/electron/renderer/webgl-animation-skinner.ts';export{SkinOutputCertificate}from'./studio/electron/renderer/skin-output-certificate.ts';export{ControllerGpuCandidate}from'./studio/electron/renderer/controller-gpu-candidate.ts';",resolveDir:process.cwd(),loader:'ts'},bundle:true,platform:'browser',format:'iife',globalName:name,outfile:bundle,metafile:true,logLevel:'silent',plugins:[]});files.push(bundle);save(name+'-meta.json',JSON.stringify(built.metafile));for(const p of Object.keys(built.metafile.inputs))if(p!=='<stdin>')inputs.add(resolve(p));
}
const original=readFileSync(resolve('scripts/engine-product/certificate-owned-batch-probe.mjs'),'utf8'),cut=original.indexOf(' const controls=[];');assert(cut>0);
save('derivation.json',JSON.stringify({source:resolve('scripts/engine-product/certificate-owned-batch-probe.mjs'),prefixEnd:cut},null,2));
save('probe.js',original.slice(0,cut)+`
 const progressSource=gl.createBuffer(),progressTarget=gl.createBuffer();check(progressSource&&progressTarget,'Progress buffers');
 gl.bindBuffer(gl.COPY_READ_BUFFER,progressSource);gl.bufferData(gl.COPY_READ_BUFFER,new Uint32Array([0x12345678]),gl.DYNAMIC_COPY);
 gl.bindBuffer(gl.COPY_WRITE_BUFFER,progressTarget);gl.bufferData(gl.COPY_WRITE_BUFFER,4,gl.DYNAMIC_COPY);gl.bindBuffer(gl.COPY_READ_BUFFER,null);gl.bindBuffer(gl.COPY_WRITE_BUFFER,null);

 let sequence=0;
 const transaction=async(index,frame)=>{
  const arm=arms[index],work=ordered(arm,frame),rows=targets(),beforeQueries=queries,start=performance.now();
  arm.arena=arm.api.WebGlSkinner.submitUnpublishedInstancedBatch(work,undefined,undefined,undefined,arm.arena,undefined,'copy');
  arm.certificate.enqueue(arm.arena.buffer,49152,rows);if(index===1){const read=gl.getParameter(gl.COPY_READ_BUFFER_BINDING),write=gl.getParameter(gl.COPY_WRITE_BUFFER_BINDING);try{gl.bindBuffer(gl.COPY_READ_BUFFER,progressSource);gl.bindBuffer(gl.COPY_WRITE_BUFFER,progressTarget);gl.copyBufferSubData(gl.COPY_READ_BUFFER,gl.COPY_WRITE_BUFFER,0,0,4);}finally{gl.bindBuffer(gl.COPY_READ_BUFFER,read);gl.bindBuffer(gl.COPY_WRITE_BUFFER,write);}}const submitted=performance.now(),id='hint:'+sequence++;let readMs;
  const result=await finish(new Original.ControllerGpuCandidate(gl,id,{validateAndPublish:()=>{const t=performance.now(),r=arm.certificate.read();readMs=performance.now()-t;return r;},cancel:()=>arm.certificate.cancel()}),id),ended=performance.now();
  check(result===true,'Certificate fallback');check(queries-beforeQueries===2,'Both original activity queries');check(gl.getError()===gl.NO_ERROR,'GL error');
  return{submitMs:submitted-start,readMs,totalMs:ended-start,queries:queries-beforeQueries,bounds:rows.map(r=>({min:r.min,max:r.max}))};
 };
 const pairs=[];for(let frame=-8;frame<31;frame++){
  const values={};for(const index of frame%2?[1,0]:[0,1]){values[index?'candidate':'original']=await transaction(index,frame+10);await new Promise(requestAnimationFrame);}
  check(JSON.stringify(values.original.bounds)===JSON.stringify(values.candidate.bounds),'Complete actual bounds mismatch');for(const value of Object.values(values))delete value.bounds;
  if(frame>=0)pairs.push({frame,...values});
 }
 const progressValue=new Uint32Array(1);gl.bindBuffer(gl.COPY_READ_BUFFER,progressTarget);gl.getBufferSubData(gl.COPY_READ_BUFFER,0,progressValue);gl.bindBuffer(gl.COPY_READ_BUFFER,null);check(progressValue[0]===0x12345678,'Actual private copy');gl.deleteBuffer(progressSource);gl.deleteBuffer(progressTarget);
 for(const arm of arms){gl.deleteBuffer(arm.arena.buffer);arm.certificate.dispose();arm.kernels.forEach(k=>k.dispose());}
 check(!owned.size&&allocated===deleted,'Resource retirement');check(!gl.isContextLost(),'Context lost');check(gl.getError()===gl.NO_ERROR,'Final GL error');
 return{status:'PASS',pairs,allocated,deleted,ownedAfterClose:owned.size,controls:['two-original-queries-every-transaction','same-complete-certified-bounds','zero-GL-errors','all-resources-retired','private-copy-sentinel'],qualification:'NOT_RUN'};
};`);
const html=save('index.html','<script src="Original.js"></script><script src="Candidate.js"></script><script src="probe.js"></script>'),result=join(out,'result.json');files.push(result);
const main=save('main.cjs',`const{app,BrowserWindow}=require('electron'),fs=require('node:fs');app.setPath('userData',${JSON.stringify(join(out,'profile'))});app.whenReady().then(async()=>{let w;try{w=new BrowserWindow({show:false,webPreferences:{backgroundThrottling:false}});await w.loadFile(${JSON.stringify(html)});const r=await w.webContents.executeJavaScript('window.run().catch(e=>({status:"FAIL",error:String(e),stack:e.stack}))');fs.writeFileSync(${JSON.stringify(result)},JSON.stringify({...r,versions:process.versions}));w.close();app.exit(r.status==='PASS'?0:1);}catch(e){fs.writeFileSync(${JSON.stringify(result)},JSON.stringify({status:'FAIL',error:String(e.stack)}));w?.close();app.exit(1);}});`);
await runEngineGate('N08','engine-product-development/1','final-fence-progress-copy','PRIVATE_COPY_BEFORE_EXISTING_FINAL_FENCE',[{id:'original-validation-bounds-queries-and-31-alternating-pairs',run(){
 const p=spawnSync(electron,[main],{encoding:'utf8',windowsHide:true,timeout:90000,maxBuffer:4*1024*1024});save('process.json',JSON.stringify({exit:p.status,error:p.error?.message,stdout:p.stdout,stderr:p.stderr}));assert(!p.error);const r=JSON.parse(readFileSync(result,'utf8'));assert.equal(p.status,0,r.error+' '+r.stack);assert.equal(r.status,'PASS');assert.equal(r.pairs.length,31);assert.equal(r.ownedAfterClose,0);assert.equal(r.allocated,r.deleted);assert.equal(r.controls.length,5);
 const median=a=>a.toSorted((a,b)=>a-b)[15],stats={};for(const mode of ['original','candidate']){const rows=r.pairs.map(t=>t[mode]);assert(rows.every(r=>r.queries===2));stats[mode]=Object.fromEntries(['submitMs','readMs','totalMs'].map(k=>[k,median(rows.map(r=>r[k]))]));}
 const reduction=1-stats.candidate.totalMs/stats.original.totalMs,analysis={identity:spec.identity,status:'LOCAL_TRIAL_COMPLETE',productionChanged:false,qualification:'NOT_RUN',pairs:31,stats,reduction,decision:reduction>=.10?'ELIGIBLE_FOR_ORDINARY_TRIAL':'REJECT_LOCAL_BENEFIT_NOT_ESTABLISHED',controls:r.controls,allocated:r.allocated,deleted:r.deleted,ownedAfterClose:r.ownedAfterClose,limitations:['Complete elapsed includes fence polling/callback and readback','No production progress owner installed or ordinary qualification']};save('analysis.json',JSON.stringify(analysis,null,2));return analysis;
}}],[...inputs],()=>files);
