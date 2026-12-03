/** Original certificate tests plus dropped/partial/stale source-transfer checks. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {spawnSync} from 'node:child_process';
import {build} from 'esbuild';
import electron from 'electron';
import {hashFile,runEngineGate} from '../engine/evidence.ts';
const manifest=resolve(process.argv[2]),spec=JSON.parse(readFileSync(manifest,'utf8'));
assert.equal(hashFile(spec.source.path),spec.source.sha256);assert.equal(hashFile(spec.candidate),spec.sha256);assert.equal(hashFile(spec.contract),spec.contractSha256);
const out=mkdtempSync(resolve('artifacts/engine-product/N08/certificate-raster-transfer-local-')),files=[];
const save=(name,value)=>{const p=join(out,name);writeFileSync(p,value);files.push(p);return p;};
const source=resolve('scripts/engine-product/certificate-block64-probe.mjs');let code=readFileSync(source,'utf8').replaceAll('\r\n','\n');const edits=[];
const patch=(a,b)=>{assert.equal(code.split(a).length,2,a);code=code.replace(a,()=>b);edits.push({before:a,after:b});};
patch("'./certificate-block64-candidate.ts'",JSON.stringify(spec.candidate.replaceAll('\\','/')));
patch('a[2][128*8+lane]','a[2][64*8+lane]');
const extra=`
 const transferControls=[];
 for(const mode of ['dropped-transfer','partial-transfer','stale-transfer']){
  const data=fixture(129),target=fresh([{start:0,count:129}]);upload(data);
  if(mode==='stale-transfer'){check(await submit(owners.candidate,source,129,fresh([{start:0,count:129}])),'seed transfer');data[128*16+9]=NaN;upload(data);}
  const before=structuredClone(target),draw=gl.drawArraysInstanced.bind(gl);let calls=0,accepted;
  gl.drawArraysInstanced=(...args)=>{if(args[0]===gl.POINTS){calls++;if(mode==='partial-transfer')return draw(args[0],args[1],args[2]-1,args[3]);return;}return draw(...args);};
  try{accepted=await submit(owners.candidate,source,129,target);}finally{gl.drawArraysInstanced=draw;}
  check(calls===1&&!accepted&&equal(target,before),'Transfer fault certified '+mode);transferControls.push(mode);
 }
 await compare(fixture(129));
 check(Candidate.gpuBytes===Original.gpuBytes-4194304&&Candidate.cpuBytes===Original.cpuBytes+16,'transfer storage charge');
`;
patch(' // Distinct foreign draw/read framebuffer bindings',extra+'\n // Distinct foreign draw/read framebuffer bindings');
patch("return{status:'PASS',comparisons,certified,","return{status:'PASS',transferControls,gpuByteDelta:Candidate.gpuBytes-Original.gpuBytes,cpuByteDelta:Candidate.cpuBytes-Original.cpuBytes,comparisons,certified,");
save('probe.mjs',code);save('derivation.json',JSON.stringify({source,sha256:hashFile(source),edits,manifest},null,2));
const bundle=join(out,'renderer.js'),built=await build({entryPoints:[source],outfile:bundle,bundle:true,platform:'browser',metafile:true,logLevel:'silent',plugins:[{name:'integer-raster-transfer',setup(b){b.onLoad({filter:/certificate-block64-probe\.mjs$/},a=>({contents:code,loader:'js',resolveDir:dirname(a.path)}));}}]});files.push(bundle);
const html=save('index.html','<script src="renderer.js"></script>'),result=join(out,'result.json');
const main=save('main.cjs',`const{app,BrowserWindow}=require('electron'),fs=require('node:fs');app.setPath('userData',${JSON.stringify(join(out,'profile'))});app.whenReady().then(async()=>{let w;try{w=new BrowserWindow({show:false,webPreferences:{backgroundThrottling:false}});await w.loadFile(${JSON.stringify(html)});const r=await w.webContents.executeJavaScript('window.run().catch(e=>({status:"FAIL",error:String(e),stack:e.stack}))');fs.writeFileSync(${JSON.stringify(result)},JSON.stringify(r));w.close();app.exit(r.status==='PASS'?0:1)}catch(e){fs.writeFileSync(${JSON.stringify(result)},JSON.stringify({status:'FAIL',error:String(e)}));w?.close();app.exit(1)}});`);
await runEngineGate('N08','engine-product-development/1','certificate-raster-transfer-local','INTEGER_SOURCE_TRANSFER_AND_COMPLETE_PIPELINE_NOT_ORDINARY_QUALIFICATION',[
 {id:'original-numerical-sixfaults-three-transfer-faults-and30pairs',run(){
  const p=spawnSync(electron,[main],{encoding:'utf8',windowsHide:true,timeout:120000,maxBuffer:4*1024*1024});save('process.json',JSON.stringify({exit:p.status,error:p.error?.message,stdout:p.stdout,stderr:p.stderr}));files.push(result);assert(!p.error);
  const r=JSON.parse(readFileSync(result,'utf8'));assert.equal(r.status,'PASS',r.error+' '+r.stack);assert.equal(p.status,0);
  assert.equal(r.comparisons,361);assert(r.invalid>=256&&r.validFallbacks>0);assert.equal(r.controls.length,6);assert.equal(r.transferControls.length,3);assert(r.foreignStateRestored);
  assert.equal(r.gpuByteDelta,-4194304);assert.equal(r.cpuByteDelta,16);
  assert.equal(r.pairs,30);assert.equal(r.actualParts,128);assert.equal(r.actualVertices,49152);assert.equal(r.ownedAfterClose,0);assert.equal(r.allocated,r.deleted);
  const before=r.timing.original.totalMs,after=r.timing.candidate.totalMs,reduction=1-after.p50/before.p50;
  const decision=reduction>=.10&&after.p95<=before.p95?'ELIGIBLE_FOR_INTEGRATION_VALIDATION':'DO_NOT_PROMOTE';
  save('decision.json',JSON.stringify({decision,reduction,before,after,manifest,manifestSha256:hashFile(manifest),productionChanged:false,qualification:'NOT_RUN'},null,2));return{...r,decision,reduction};
 }}
],[import.meta.filename,manifest,spec.contract,spec.source.path,spec.source.snapshot,spec.candidate,spec.builder,electron,...Object.keys(built.metafile.inputs)],()=>files);
