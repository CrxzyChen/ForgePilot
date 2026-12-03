/** Original numerical/fault workload plus two-stage boundary and poison checks. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {spawnSync} from 'node:child_process';
import {build} from 'esbuild';
import electron from 'electron';
import {hashFile,runEngineGate} from '../engine/evidence.ts';
const manifest=resolve(process.argv[2]),spec=JSON.parse(readFileSync(manifest,'utf8'));
assert.equal(hashFile(spec.source.path),spec.source.sha256);assert.equal(hashFile(spec.candidate),spec.sha256);assert.equal(hashFile(spec.contract),spec.contractSha256);
const out=mkdtempSync(resolve('artifacts/engine-product/N08/certificate-parallel-local-')),files=[];
const save=(name,value)=>{const p=join(out,name);writeFileSync(p,value);files.push(p);return p;};
const source=resolve('scripts/engine-product/certificate-block64-probe.mjs');let code=readFileSync(source,'utf8');const edits=[];
const patch=(a,b)=>{assert.equal(code.split(a).length,2,a);code=code.replace(a,()=>b);edits.push({before:a,after:b});};
patch("'./certificate-block64-candidate.ts'",JSON.stringify(spec.candidate.replaceAll('\\','/')));
patch('a[2][128*8+lane]','a[2][64*8+lane]');
patch('[63,64,65,127,128,129]','[7,8,9,15,16,17,63,64,65,127,128,129]');
patch('[63,64,127,128]','[7,8,15,16,63,64,127,128]');
const extra=`
 // The extra pass must never make a cleared/partial/stale intermediate certifiable.
 const stageControls=[];
 for(const mode of ['drop-partials','partial-partials','drop-reduction','stale-partials']){
  const data=fixture(129),target=fresh([{start:0,count:129}]);upload(data);
  if(mode==='stale-partials'){check(await submit(owners.candidate,source,129,fresh([{start:0,count:129}])),'seed previous certificate');data[8*16+9]=NaN;upload(data);}
  const before=structuredClone(target),draw=gl.drawArrays.bind(gl);let calls=0,rejected=false;
  gl.drawArrays=(...args)=>{calls++;if((calls===1&&(mode==='drop-partials'||mode==='stale-partials'))||(calls===2&&mode==='drop-reduction'))return;
   if(calls===1&&mode==='partial-partials'){const viewport=gl.getParameter(gl.VIEWPORT);gl.viewport(0,0,16,viewport[3]);try{return draw(...args);}finally{gl.viewport(...viewport);}}return draw(...args);
  };
  try{await submit(owners.candidate,source,129,target);}catch{rejected=true;}finally{gl.drawArrays=draw;}
  check(calls===2&&rejected&&equal(target,before),'Intermediate fault accepted '+mode);stageControls.push(mode);
 }
 await compare(fixture(129));
 check(Candidate.gpuBytes===Original.gpuBytes+1048576&&Candidate.cpuBytes===Original.cpuBytes,'exact additional storage charge');
`;
patch(' // Distinct foreign draw/read framebuffer bindings',extra+'\n // Distinct foreign draw/read framebuffer bindings');
patch('return{status:\'PASS\',comparisons,certified,', "return{status:'PASS',stageControls,additionalGpuBytes:Candidate.gpuBytes-Original.gpuBytes,comparisons,certified,");
save('probe.mjs',code);save('derivation.json',JSON.stringify({source,sourceSha256:hashFile(source),edits},null,2));
const bundle=join(out,'renderer.js'),built=await build({entryPoints:[source],outfile:bundle,bundle:true,platform:'browser',metafile:true,logLevel:'silent',plugins:[{name:'parallel-certificate',setup(b){b.onLoad({filter:/certificate-block64-probe\.mjs$/},a=>({contents:code,loader:'js',resolveDir:dirname(a.path)}));}}]});files.push(bundle);
const html=save('index.html','<script src="renderer.js"></script>'),result=join(out,'result.json');
const main=save('main.cjs',`const{app,BrowserWindow}=require('electron'),fs=require('node:fs');app.setPath('userData',${JSON.stringify(join(out,'profile'))});app.whenReady().then(async()=>{let w;try{w=new BrowserWindow({show:false,webPreferences:{backgroundThrottling:false}});await w.loadFile(${JSON.stringify(html)});const r=await w.webContents.executeJavaScript('window.run().catch(e=>({status:"FAIL",error:String(e),stack:e.stack}))');fs.writeFileSync(${JSON.stringify(result)},JSON.stringify(r));w.close();app.exit(r.status==='PASS'?0:1)}catch(e){fs.writeFileSync(${JSON.stringify(result)},JSON.stringify({status:'FAIL',error:String(e)}));w?.close();app.exit(1)}});`);
await runEngineGate('N08','engine-product-development/1','certificate-parallel-local','ISOLATED_TWO_PASS_CERTIFICATE_NOT_ORDINARY_QUALIFICATION',[
 {id:'original-numerical-sixfaults-plus-subgroups-fourstagefaults-and30pairs',run(){
  const p=spawnSync(electron,[main],{encoding:'utf8',windowsHide:true,timeout:90000,maxBuffer:4*1024*1024});save('process.json',JSON.stringify({exit:p.status,error:p.error?.message,stdout:p.stdout,stderr:p.stderr}));files.push(result);assert(!p.error);
  const r=JSON.parse(readFileSync(result,'utf8'));assert.equal(r.status,'PASS',r.error+' '+r.stack);assert.equal(p.status,0);
  assert.equal(r.comparisons,371);assert(r.invalid>=256&&r.validFallbacks>0);assert.equal(r.controls.length,6);assert.equal(r.stageControls.length,4);assert(r.foreignStateRestored);
  assert.equal(r.pairs,30);assert.equal(r.actualParts,128);assert.equal(r.actualVertices,49152);assert.equal(r.ownedAfterClose,0);assert.equal(r.allocated,r.deleted);assert.equal(r.additionalGpuBytes,1048576);
  const before=r.timing.original.totalMs,after=r.timing.candidate.totalMs,reduction=1-after.p50/before.p50;
  const decision=reduction>=.10&&after.p95<=before.p95?'ELIGIBLE_FOR_INTEGRATION_VALIDATION':'DO_NOT_PROMOTE';
  save('decision.json',JSON.stringify({decision,reduction,before,after,manifest,manifestSha256:hashFile(manifest),productionChanged:false,qualification:'NOT_RUN'},null,2));return{...r,decision,reduction};
 }}
],[import.meta.filename,manifest,spec.contract,spec.source.path,spec.source.snapshot,spec.candidate,spec.builder,electron,...Object.keys(built.metafile.inputs)],()=>files);
