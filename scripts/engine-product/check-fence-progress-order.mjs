/** Diagnostic waiting relocation; no production optimization or query removal. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {build} from 'esbuild';
import electron from 'electron';
import {hashFile,runEngineGate} from '../engine/evidence.ts';
const contract=resolve('docs/development/contracts/N08-FENCE-PROGRESS-ORDER.json'),spec=JSON.parse(readFileSync(contract,'utf8'));
for(const[p,h]of Object.entries(spec.sourceHashes))assert.equal(hashFile(p),h,p);
const out=mkdtempSync(resolve('artifacts/engine-product/N08/fence-progress-order-')),files=[],inputs=new Set([import.meta.filename,contract,electron,...Object.keys(spec.sourceHashes)]);
const save=(name,text)=>{const p=join(out,name);writeFileSync(p,text);files.push(p);return p;};
const bundle=join(out,'Original.js');const built=await build({stdin:{contents:"export{WebGlSkinner}from'./studio/electron/renderer/webgl-animation-skinner.ts';export{SkinOutputCertificate}from'./studio/electron/renderer/skin-output-certificate.ts';export{ControllerGpuCandidate}from'./studio/electron/renderer/controller-gpu-candidate.ts';",resolveDir:process.cwd(),loader:'ts'},bundle:true,platform:'browser',format:'iife',globalName:'Original',outfile:bundle,metafile:true,logLevel:'silent'});files.push(bundle);save('meta.json',JSON.stringify(built.metafile));for(const p of Object.keys(built.metafile.inputs))if(p!=='<stdin>')inputs.add(resolve(p));
const original=readFileSync(resolve('scripts/engine-product/certificate-owned-batch-probe.mjs'),'utf8'),cut=original.indexOf(' const controls=[];');assert(cut>0);
let prefix=original.slice(0,cut);const edits=[];
const replace=(before,after)=>{assert.equal(prefix.split(before).length,2,before);prefix=prefix.replace(before,after);edits.push({before,after});};
replace('[Original,Candidate].map','[Original,Original,Original,Original].map');
replace(" const get=gl.getParameter.bind(gl);gl.getParameter=p=>{if(p===gl.TRANSFORM_FEEDBACK_ACTIVE)queries++;return get(p);};",` let observed;
 const get=gl.getParameter.bind(gl);gl.getParameter=p=>{
  if(p!==gl.TRANSFORM_FEEDBACK_ACTIVE)return get(p);queries++;
  if(!observed)return get(p);
  const phase=observed.calls.length===0?'skin':'certificate';
  const before=performance.now(),drained=before;
  const value=get(p),ended=performance.now();observed.calls.push({phase,drainMs:drained-before,queryMs:ended-drained,value});return value;
 };`);
save('derivation.json',JSON.stringify({source:resolve('scripts/engine-product/certificate-owned-batch-probe.mjs'),prefixEnd:cut,edits},null,2));
save('probe.js',prefix+`
 const progressSource=gl.createBuffer(),progressTarget=gl.createBuffer();check(progressSource&&progressTarget,'Progress buffers');
 gl.bindBuffer(gl.COPY_READ_BUFFER,progressSource);gl.bufferData(gl.COPY_READ_BUFFER,new Uint32Array([0x12345678]),gl.DYNAMIC_COPY);
 gl.bindBuffer(gl.COPY_WRITE_BUFFER,progressTarget);gl.bufferData(gl.COPY_WRITE_BUFFER,4,gl.DYNAMIC_COPY);gl.bindBuffer(gl.COPY_READ_BUFFER,null);gl.bindBuffer(gl.COPY_WRITE_BUFFER,null);

 const modes=['fence-only','second-flush','copy-before','copy-after'],orders=[[0,1,2,3],[3,2,1,0],[1,3,0,2],[2,0,3,1]];let sequence=0;
 const transaction=async(index,frame)=>{
  const arm=arms[index],work=ordered(arm,frame),rows=targets(),beforeQueries=queries;
  const observation={mode:modes[index],calls:[]},drains=[];const start=performance.now();
  const drain=async phase=>{
   observed=undefined;const before=performance.now();if(index===2){const read=gl.getParameter(gl.COPY_READ_BUFFER_BINDING),write=gl.getParameter(gl.COPY_WRITE_BUFFER_BINDING);try{gl.bindBuffer(gl.COPY_READ_BUFFER,progressSource);gl.bindBuffer(gl.COPY_WRITE_BUFFER,progressTarget);gl.copyBufferSubData(gl.COPY_READ_BUFFER,gl.COPY_WRITE_BUFFER,0,0,4);}finally{gl.bindBuffer(gl.COPY_READ_BUFFER,read);gl.bindBuffer(gl.COPY_WRITE_BUFFER,write);}}const id='drain-stage:'+sequence++,c=new Original.ControllerGpuCandidate(gl,id,{validateAndPublish:()=>true,cancel:()=>{}});let polls=0;const queryStart=performance.now();if(index===3){const read=gl.getParameter(gl.COPY_READ_BUFFER_BINDING),write=gl.getParameter(gl.COPY_WRITE_BUFFER_BINDING);try{gl.bindBuffer(gl.COPY_READ_BUFFER,progressSource);gl.bindBuffer(gl.COPY_WRITE_BUFFER,progressTarget);gl.copyBufferSubData(gl.COPY_READ_BUFFER,gl.COPY_WRITE_BUFFER,0,0,4);}finally{gl.bindBuffer(gl.COPY_READ_BUFFER,read);gl.bindBuffer(gl.COPY_WRITE_BUFFER,write);}gl.flush();}else if(index===1)gl.flush();const copySubmitMs=performance.now()-queryStart;
   for(;;){const result=c.poll(id);polls++;if(result.status==='ready'){check(result.value===true,'Drain validator');break;}check(performance.now()-before<5000,'Drain deadline');await new Promise(r=>setTimeout(r,0));}
   drains.push({phase,ready:true,polls,copySubmitMs,elapsedMs:performance.now()-before});
  };
  try{
   observed=observation;
   arm.arena=Original.WebGlSkinner.submitUnpublishedInstancedBatch(work,undefined,undefined,undefined,arm.arena,undefined,'copy');
   await drain('certificate');observed=observation;
   arm.certificate.enqueue(arm.arena.buffer,49152,rows);
  }finally{observed=undefined;}
  const submitted=performance.now(),id='drain:'+sequence++;
  const result=await finish(new Original.ControllerGpuCandidate(gl,id,{validateAndPublish:()=>arm.certificate.read(),cancel:()=>arm.certificate.cancel()}),id);
  const ended=performance.now();check(result===true,'Certificate fallback');check(queries-beforeQueries===2&&observation.calls.length===2,'Original two activity queries');check(observation.calls.every(r=>r.value===false),'Unexpected active state');check(gl.getError()===gl.NO_ERROR,'GL error');
  return{mode:modes[index],drains,submitMs:submitted-start,totalMs:ended-start,calls:observation.calls,bounds:rows.map(r=>({min:r.min,max:r.max}))};
 };
 const triples=[];for(let frame=-4;frame<13;frame++){
  const values={};for(const index of orders[(frame+4)%orders.length]){values[modes[index]]=await transaction(index,frame+10);await new Promise(requestAnimationFrame);}
  const bounds=JSON.stringify(values['fence-only'].bounds);for(const value of Object.values(values)){check(JSON.stringify(value.bounds)===bounds,'Complete actual bounds mismatch');delete value.bounds;}
  if(frame>=0)triples.push({frame,order:orders[(frame+4)%orders.length].map(i=>modes[i]),...values});
 }
 const progressValue=new Uint32Array(1);gl.bindBuffer(gl.COPY_READ_BUFFER,progressTarget);gl.getBufferSubData(gl.COPY_READ_BUFFER,0,progressValue);gl.bindBuffer(gl.COPY_READ_BUFFER,null);check(progressValue[0]===0x12345678,'Actual private copy');gl.deleteBuffer(progressSource);gl.deleteBuffer(progressTarget);
 for(const arm of arms){gl.deleteBuffer(arm.arena.buffer);arm.certificate.dispose();arm.kernels.forEach(k=>k.dispose());}
 check(!owned.size&&allocated===deleted,'Resource retirement');check(!gl.isContextLost(),'Context lost');check(gl.getError()===gl.NO_ERROR,'Final GL error');
 return{status:'PASS',triples,allocated,deleted,ownedAfterClose:owned.size,controls:['two-original-queries-every-transaction','same-complete-certified-bounds','zero-GL-errors','all-resources-retired','extra-fences-confirm-ready','private-copy-sentinel'],qualification:'NOT_RUN'};
};`);
const html=save('index.html','<script src="Original.js"></script><script src="probe.js"></script>'),result=join(out,'result.json');files.push(result);
const main=save('main.cjs',`const{app,BrowserWindow}=require('electron'),fs=require('node:fs');app.setPath('userData',${JSON.stringify(join(out,'profile'))});app.whenReady().then(async()=>{let w;try{w=new BrowserWindow({show:false,webPreferences:{backgroundThrottling:false}});await w.loadFile(${JSON.stringify(html)});const r=await w.webContents.executeJavaScript('window.run().catch(e=>({status:"FAIL",error:String(e),stack:e.stack}))');fs.writeFileSync(${JSON.stringify(result)},JSON.stringify({...r,versions:process.versions}));w.close();app.exit(r.status==='PASS'?0:1);}catch(e){fs.writeFileSync(${JSON.stringify(result)},JSON.stringify({status:'FAIL',error:String(e.stack)}));w?.close();app.exit(1);}});`);
await runEngineGate('N08','engine-product-development/1','fence-progress-order','PRIVATE_COPY_ORDER_AND_EXTRA_FLUSH_CONTROL',[{id:'unchanged-queries-certified-outputs-and-13-balanced-four-mode-rounds',run(){
 const p=spawnSync(electron,[main],{encoding:'utf8',windowsHide:true,timeout:90000,maxBuffer:4*1024*1024});save('process.json',JSON.stringify({exit:p.status,error:p.error?.message,stdout:p.stdout,stderr:p.stderr}));assert(!p.error);const r=JSON.parse(readFileSync(result,'utf8'));assert.equal(p.status,0,r.error+' '+r.stack);assert.equal(r.status,'PASS');assert.equal(r.triples.length,13);assert.equal(r.ownedAfterClose,0);assert.equal(r.allocated,r.deleted);assert.equal(r.controls.length,6);
 const median=a=>a.toSorted((a,b)=>a-b)[6],stats={};for(const mode of ['fence-only','second-flush','copy-before','copy-after']){
  const rows=r.triples.map(t=>t[mode]);assert(rows.every(r=>r.calls.length===2&&r.calls.every(c=>c.value===false)));
  assert(rows.every(r=>r.drains.length===1&&r.drains.every(d=>d.ready&&d.polls>=1&&d.elapsedMs>=0)));
  stats[mode]={copySubmitMs:median(rows.map(r=>r.drains.reduce((s,d)=>s+d.copySubmitMs,0))),drainMs:median(rows.map(r=>r.drains.reduce((s,d)=>s+d.elapsedMs,0))),drainPolls:median(rows.map(r=>r.drains.reduce((s,d)=>s+d.polls,0))),submitMs:median(rows.map(r=>r.submitMs)),totalMs:median(rows.map(r=>r.totalMs)),phases:Object.fromEntries(['skin','certificate'].map(phase=>[phase,Object.fromEntries(['drainMs','queryMs'].map(field=>[field,median(rows.map(r=>r.calls.find(c=>c.phase===phase)[field]))]))]))};
 }
 const analysis={identity:spec.identity,status:'OBSERVED_NOT_OPTIMIZATION',productionChanged:false,qualification:'NOT_RUN',rounds:13,stats,controls:r.controls,allocated:r.allocated,deleted:r.deleted,ownedAfterClose:r.ownedAfterClose,limitations:['extra actual fence completion includes polling and callback wait; intervention is not ordinary cost','CPU command-service waiting and GPU hardware time are not uniquely separable here','Median phase values need not sum to median transaction values','No ownership guard removed and no production candidate installed']};save('analysis.json',JSON.stringify(analysis,null,2));return analysis;
}}],[...inputs],()=>files);
