/** Original full certificate workload plus exact GPU integer predicate parity. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {spawnSync} from 'node:child_process';
import {build} from 'esbuild';
import electron from 'electron';
import {hashFile,runEngineGate} from '../engine/evidence.ts';
const manifest=resolve(process.argv[2]),spec=JSON.parse(readFileSync(manifest,'utf8'));
assert.equal(hashFile(spec.source.path),spec.source.sha256);assert.equal(hashFile(spec.candidate),spec.sha256);assert.equal(hashFile(spec.contract),spec.contractSha256);
const out=mkdtempSync(resolve('artifacts/engine-product/N08/certificate-square-local-')),files=[];
const save=(name,value)=>{const p=join(out,name);writeFileSync(p,value);files.push(p);return p;};
const source=resolve('scripts/engine-product/certificate-block64-probe.mjs'),math=resolve('scripts/engine-product/certificate-square-math-probe.mjs');
let code=readFileSync(source,'utf8');const edits=[];
const patch=(a,b)=>{assert.equal(code.split(a).length,2,a);code=code.replace(a,()=>b);edits.push({before:a,after:b});};
patch("'./certificate-block64-candidate.ts'",JSON.stringify(spec.candidate.replaceAll('\\','/')));
patch('a[2][128*8+lane]','a[2][64*8+lane]');
const certificate=readFileSync(spec.source.snapshot,'utf8').replaceAll('\r\n','\n'),functions=certificate.split('const morphCertificateIntegerFunctions=`')[1].split('`;')[0];
assert(functions.includes(spec.before));
code+=`\nimport{squareMathProbe}from ${JSON.stringify(math.replaceAll('\\','/'))};\nconst baseRun=window.run;window.run=async()=>{const math=squareMathProbe(${JSON.stringify(functions)},${JSON.stringify(spec.after)});const result=await baseRun();return{...result,squareMath:math};};\n`;
save('probe.mjs',code);save('derivation.json',JSON.stringify({source,sha256:hashFile(source),math,mathSha256:hashFile(math),edits,manifest,functions,after:spec.after},null,2));
const bundle=join(out,'renderer.js'),built=await build({entryPoints:[source],outfile:bundle,bundle:true,platform:'browser',metafile:true,logLevel:'silent',plugins:[{name:'bounded-square-certificate',setup(b){b.onLoad({filter:/certificate-block64-probe\.mjs$/},a=>({contents:code,loader:'js',resolveDir:dirname(a.path)}));}}]});files.push(bundle);
const html=save('index.html','<script src="renderer.js"></script>'),result=join(out,'result.json');
const main=save('main.cjs',`const{app,BrowserWindow}=require('electron'),fs=require('node:fs');app.setPath('userData',${JSON.stringify(join(out,'profile'))});app.whenReady().then(async()=>{let w;try{w=new BrowserWindow({show:false,webPreferences:{backgroundThrottling:false}});await w.loadFile(${JSON.stringify(html)});const r=await w.webContents.executeJavaScript('window.run().catch(e=>({status:"FAIL",error:String(e),stack:e.stack}))');fs.writeFileSync(${JSON.stringify(result)},JSON.stringify(r));w.close();app.exit(r.status==='PASS'?0:1)}catch(e){fs.writeFileSync(${JSON.stringify(result)},JSON.stringify({status:'FAIL',error:String(e)}));w?.close();app.exit(1)}});`);
await runEngineGate('N08','engine-product-development/1','certificate-square-local','EXACT_INTEGER_PARITY_AND_COMPLETE_CERTIFICATE_COST_NOT_ORDINARY_QUALIFICATION',[
 {id:'exact-nearunit-math-original-numerical-sixfaults-and30pairs',run(){
  const p=spawnSync(electron,[main],{encoding:'utf8',windowsHide:true,timeout:120000,maxBuffer:4*1024*1024});save('process.json',JSON.stringify({exit:p.status,error:p.error?.message,stdout:p.stdout,stderr:p.stderr}));files.push(result);assert(!p.error);
  const r=JSON.parse(readFileSync(result,'utf8'));assert.equal(r.status,'PASS',r.error+' '+r.stack);assert.equal(p.status,0);
  assert(r.squareMath.vectors>450000&&r.squareMath.accepted>0&&r.squareMath.rejected>0);
  assert(r.comparisons>=360&&r.invalid>=256&&r.validFallbacks>0);assert.equal(r.controls.length,6);assert(r.foreignStateRestored);
  assert.equal(r.pairs,30);assert.equal(r.actualParts,128);assert.equal(r.actualVertices,49152);assert.equal(r.ownedAfterClose,0);assert.equal(r.allocated,r.deleted);
  const before=r.timing.original.totalMs,after=r.timing.candidate.totalMs,reduction=1-after.p50/before.p50;
  const decision=reduction>=.10&&after.p95<=before.p95?'ELIGIBLE_FOR_INTEGRATION_VALIDATION':'DO_NOT_PROMOTE';
  save('decision.json',JSON.stringify({decision,reduction,before,after,manifest,manifestSha256:hashFile(manifest),productionChanged:false,qualification:'NOT_RUN'},null,2));return{...r,decision,reduction};
 }}
],[import.meta.filename,manifest,spec.contract,spec.source.path,spec.source.snapshot,spec.candidate,spec.builder,electron,math,...Object.keys(built.metafile.inputs)],()=>files);
