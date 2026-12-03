/** Isolated synchronous owned-batch trial; never installs its candidate. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname,basename} from 'node:path';
import {spawnSync} from 'node:child_process';
import {build} from 'esbuild';
import electron from 'electron';
import {hashFile,runEngineGate} from '../engine/evidence.ts';
const contract=resolve('docs/development/contracts/N08-CERTIFICATE-OWNED-BATCH.json'),spec=JSON.parse(readFileSync(contract,'utf8'));
for(const s of spec.sources){assert.equal(hashFile(s.path),s.sha256);assert.equal(hashFile(s.snapshot),s.sha256);}
const out=mkdtempSync(resolve('artifacts/engine-product/N08/certificate-readback-isolation-check-')),files=[],inputs=new Set([import.meta.filename,contract,electron,...spec.sources.flatMap(s=>[s.path,s.snapshot])]);
const save=(name,text)=>{const p=join(out,name);writeFileSync(p,text);files.push(p);return p;};
const originals=Object.fromEntries(spec.sources.map(s=>[basename(s.path),readFileSync(s.snapshot,'utf8')])),edits=[];
const isolationContract=resolve('docs/development/contracts/N08-CERTIFICATE-READBACK-ISOLATION.json');inputs.add(isolationContract);
const isolation=JSON.parse(readFileSync(isolationContract,'utf8'));for(const[p,h]of Object.entries(isolation.sourceHashes))assert.equal(hashFile(p),h);
const isolationEdits=[
 [' private vao:WebGLVertexArrayObject|null=null;',' private vao:WebGLVertexArrayObject|null=null;\n private feedback:WebGLTransformFeedback|null=null;'],
 ['this.vao=gl.createVertexArray();this.framebuffer=', 'this.feedback=gl.createTransformFeedback();this.vao=gl.createVertexArray();this.framebuffer='],
 ['if(!this.vao||!this.framebuffer', 'if(!this.feedback||!this.vao||!this.framebuffer'],
 ['  const gl=this.gl,targets=this.targets,blocks=this.blocks,previous=gl.getParameter(gl.COPY_READ_BUFFER_BINDING);', '  const gl=this.gl,targets=this.targets,blocks=this.blocks,previous=gl.getParameter(gl.COPY_READ_BUFFER_BINDING),feedback=gl.getParameter(gl.TRANSFORM_FEEDBACK_BINDING),feedbackBuffer=gl.getParameter(gl.TRANSFORM_FEEDBACK_BUFFER_BINDING);\n  let isolated=false;'],
 ['   const values=this.scratch.subarray(0,blocks*8);values.fill(0);', "   if(gl.getParameter(gl.TRANSFORM_FEEDBACK_ACTIVE))throw Error('SUMMARY_FOREIGN_ACTIVE');\n   gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK,this.feedback);isolated=true;\n   const values=this.scratch.subarray(0,blocks*8);values.fill(0);"],
 ['  }finally{gl.bindBuffer(gl.COPY_READ_BUFFER,previous);this.cancel();}', '  }finally{if(isolated){gl.bindBuffer(gl.COPY_READ_BUFFER,previous);gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK,feedback);gl.bindBuffer(gl.TRANSFORM_FEEDBACK_BUFFER,feedbackBuffer);}this.cancel();}'],
 ['gl.deleteVertexArray(this.vao);gl.deleteFramebuffer', 'gl.deleteTransformFeedback(this.feedback);gl.deleteVertexArray(this.vao);gl.deleteFramebuffer'],
 ['this.vao=null;this.framebuffer=null;', 'this.feedback=null;this.vao=null;this.framebuffer=null;'],
];
for(const[before,after]of isolationEdits){assert.equal(originals['skin-output-certificate.ts'].split(before).length,2,before);originals['skin-output-certificate.ts']=originals['skin-output-certificate.ts'].replace(before,after);}
save('fixed-skin-output-certificate.ts',originals['skin-output-certificate.ts']);
save('isolation-derivation.json',JSON.stringify({contract:isolationContract,edits:isolationEdits,localBaseline:'Both local timing arms include the fixed certificate state owner; the original historical failing source is not a passing control.'},null,2));
const candidates={...originals};
function replace(file,before,after){assert.equal(candidates[file].split(before).length,2,before);candidates[file]=candidates[file].replace(before,after);edits.push({file,before,after});}
replace('webgl-animation-skinner.ts','  readonly vertexCount: number;',`  /** Internal context admission; no driver query or external handle. */
  isOnContext(gl:WebGL2RenderingContext){return this.gl===gl&&!this.disposed;}
  readonly vertexCount: number;`);
candidates['skin-output-certificate.ts']="import {WebGlSkinner,type OwnedSkinOutputArena} from './webgl-animation-skinner.ts';\n"+candidates['skin-output-certificate.ts'];
replace('skin-output-certificate.ts',' enqueue(source:WebGLBuffer,vertices:number,targets:readonly SkinCertificateTarget[]){',` /** This private engine path admits no external callbacks between deformation
  * and certificate submission. Successful skinning has ended feedback and
  * restored the inactive binding checked at its entry. Generic enqueue below
  * retains its independent guard. Counters are returned only after submission. */
 enqueueSkinned(jobs:readonly {kernel:WebGlSkinner;palette:Uint8Array;weights?:readonly [number,number]}[],targets:readonly SkinCertificateTarget[],recycled?:OwnedSkinOutputArena){
  if(this.closed||this.targets)throw Error('SUMMARY_LIFETIME');
  if(!jobs.length||jobs.some(job=>!job.kernel.isOnContext(this.gl)))throw Error('SUMMARY_KERNEL_CONTEXT');
  let storage:OwnedSkinOutputArena|undefined;
  const counters={allocated:0,submitted:0,paletteUploads:0,paletteReuses:0,instances:0,paletteBytes:0,weightBytes:0};
  try{
   storage=WebGlSkinner.submitUnpublishedInstancedBatch(jobs,()=>{counters.allocated++;},()=>{counters.submitted++;},reused=>{if(reused)counters.paletteReuses++;else counters.paletteUploads++;},recycled,(count,paletteBytes,weightBytes)=>{counters.instances+=count;counters.paletteBytes+=paletteBytes;counters.weightBytes+=weightBytes;},'copy');
   this.enqueuePrepared(storage.buffer,storage.bytes/64,targets,true);
   return{storage,counters};
  }catch(error){if(storage&&storage.buffer!==recycled?.buffer)this.gl.deleteBuffer(storage.buffer);throw error;}
 }
 enqueue(source:WebGLBuffer,vertices:number,targets:readonly SkinCertificateTarget[]){return this.enqueuePrepared(source,vertices,targets,false);}
 private enqueuePrepared(source:WebGLBuffer,vertices:number,targets:readonly SkinCertificateTarget[],afterOwnedSkinning:boolean){`);
replace('skin-output-certificate.ts',"const gl=this.gl;if(gl.getParameter(gl.TRANSFORM_FEEDBACK_ACTIVE))throw Error('SUMMARY_FOREIGN_ACTIVE');","const gl=this.gl;if(!afterOwnedSkinning&&gl.getParameter(gl.TRANSFORM_FEEDBACK_ACTIVE))throw Error('SUMMARY_FOREIGN_ACTIVE');");
const candidatePaths={};for(const[name,code]of Object.entries(candidates))candidatePaths[name]=save('candidate-'+name,code);
save('derivation.json',JSON.stringify({contract,edits,candidatePaths},null,2));
for(const{name,sources}of [{name:'Original',sources:originals},{name:'Candidate',sources:candidates}]){
 const bundle=join(out,name+'.js'),b=await build({stdin:{contents:"export{WebGlSkinner}from'./studio/electron/renderer/webgl-animation-skinner.ts';export{SkinOutputCertificate}from'./studio/electron/renderer/skin-output-certificate.ts';export{ControllerGpuCandidate}from'./studio/electron/renderer/controller-gpu-candidate.ts';",resolveDir:process.cwd(),loader:'ts'},bundle:true,platform:'browser',format:'iife',globalName:name,outfile:bundle,metafile:true,logLevel:'silent',plugins:[{name:'isolated-owned-batch',setup(api){api.onLoad({filter:/(skin-output-certificate|webgl-animation-skinner)\.ts$/},a=>({contents:sources[basename(a.path)],loader:'ts',resolveDir:dirname(a.path)}));}}]});files.push(bundle);save(name+'-meta.json',JSON.stringify(b.metafile));for(const p of Object.keys(b.metafile.inputs))if(p!=='<stdin>')inputs.add(resolve(p));
}
const probe=resolve('scripts/engine-product/certificate-owned-batch-probe.mjs');inputs.add(probe);let probeSource=readFileSync(probe,'utf8');
const activeAnchor=" gl.endTransformFeedback();gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER,0,null);";
// After verifying enqueue's guard, prepare a pending read and re-enter a real
// foreign active session. The read guard must not interrupt it or mutate bounds.
const activeExtra=` gl.endTransformFeedback();gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER,0,null);gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK,null);gl.bindVertexArray(null);gl.useProgram(null);
 const activeRows=targets();submit(arms[1],ordered(arms[1],2),activeRows,true);await finish(new Original.ControllerGpuCandidate(gl,'read-ready',{validateAndPublish:()=>true,cancel:()=>{}}),'read-ready');
 gl.useProgram(program);gl.bindVertexArray(vao);gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK,feedback);gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER,0,dummy);gl.beginTransformFeedback(gl.POINTS);
 check(reject(()=>arms[1].certificate.read()).includes('SUMMARY_FOREIGN_ACTIVE')&&gl.getParameter(gl.TRANSFORM_FEEDBACK_ACTIVE)&&gl.getError()===gl.NO_ERROR,'Active read interruption');check(activeRows.every(r=>r.min.every(v=>v===Infinity)&&r.max.every(v=>v===-Infinity)),'Rejected read mutated bounds');controls.push('active-read-rejected-without-interruption');
 gl.endTransformFeedback();gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER,0,null);`;
assert.equal(probeSource.split(activeAnchor).length,2);probeSource=probeSource.replace(activeAnchor,activeExtra);
const defaultAnchor=" const other=document.createElement('canvas').getContext('webgl2')";
const defaultExtra=` gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK,null);gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER,0,dummy);const defaultState=state();await transaction(arms[1],2,true);check(state().every((v,i)=>Object.is(v,defaultState[i]))&&gl.getIndexedParameter(gl.TRANSFORM_FEEDBACK_BUFFER_BINDING,0)===dummy,'Default indexed state restoration');gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER,0,null);controls.push('default-indexed-feedback-restored');
 const other=document.createElement('canvas').getContext('webgl2')`;
assert.equal(probeSource.split(defaultAnchor).length,2);probeSource=probeSource.replace(defaultAnchor,defaultExtra);save('probe-derivation.json',JSON.stringify({probe,edits:[{before:activeAnchor,after:activeExtra},{before:defaultAnchor,after:defaultExtra}]},null,2));save('probe.js',probeSource);
const html=save('index.html','<script src="Original.js"></script><script src="Candidate.js"></script><script src="probe.js"></script>'),result=join(out,'result.json');files.push(result);
const main=save('main.cjs',`const{app,BrowserWindow}=require('electron'),fs=require('node:fs');app.setPath('userData',${JSON.stringify(join(out,'profile'))});app.whenReady().then(async()=>{let w;try{w=new BrowserWindow({show:false,webPreferences:{backgroundThrottling:false}});await w.loadFile(${JSON.stringify(html)});const r=await w.webContents.executeJavaScript('window.run().catch(e=>({status:"FAIL",error:String(e),stack:e.stack,foreignComparison:window.__foreignComparison}))');fs.writeFileSync(${JSON.stringify(result)},JSON.stringify({...r,versions:process.versions}));w.close();app.exit(r.status==='PASS'?0:1);}catch(e){fs.writeFileSync(${JSON.stringify(result)},JSON.stringify({status:'FAIL',error:String(e.stack)}));w?.close();app.exit(1);}});`);
await runEngineGate('N08','engine-product-development/1','certificate-readback-isolation','ISOLATED_READBACK_STATE_FIX_AND_COMBINED_QUERY_TRIAL',[
 {id:'real-GL-ownership-foreign-state-errors-and-paired-complete-transaction',run(){const run=spawnSync(electron,[main],{encoding:'utf8',windowsHide:true,timeout:90000,maxBuffer:4*1024*1024});save('process.json',JSON.stringify({exit:run.status,error:run.error?.message,stdout:run.stdout,stderr:run.stderr}));assert(!run.error);const r=JSON.parse(readFileSync(result,'utf8'));assert.equal(run.status,0,r.error+' '+r.stack);assert.equal(r.status,'PASS');assert.equal(r.pairs.length,31);assert.equal(r.ownedAfterClose,0);assert.equal(r.allocated,r.deleted);assert.equal(r.controls.length,11);assert(r.pairs.every(p=>p.original.queries===2&&p.candidate.queries===1));const median=a=>a.toSorted((a,b)=>a-b)[15],stats=Object.fromEntries(['original','candidate'].map(k=>[k,Object.fromEntries(['submitMs','totalMs'].map(field=>[field,median(r.pairs.map(p=>p[k][field]))]))])),reduction=1-stats.candidate.totalMs/stats.original.totalMs;
 const analysis={identity:'n08-certificate-owned-batch-local/1',productionChanged:false,stats,reduction,decision:reduction>=.10?'ELIGIBLE_FOR_ORDINARY_TRIAL':'REJECT_LOCAL_BENEFIT_NOT_ESTABLISHED',controls:r.controls,queryCounts:{original:2,candidate:1},pairs:31,ownedAfterClose:r.ownedAfterClose,allocated:r.allocated,deleted:r.deleted,candidatePaths,candidateHashes:Object.fromEntries(Object.values(candidatePaths).map(p=>[p,hashFile(p)]))};save('analysis.json',JSON.stringify(analysis,null,2));return analysis;}}
],[...inputs],()=>files);
