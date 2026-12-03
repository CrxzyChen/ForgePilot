/** One predeclared block128 trial; no production override or timing retries. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {spawnSync} from 'node:child_process';
import {build} from 'esbuild';
import electron from 'electron';
import {runEngineGate,hashFile} from '../engine/evidence.ts';
const contract=resolve('docs/development/contracts/N08-CERTIFICATE-BLOCK128.json'),spec=JSON.parse(readFileSync(contract,'utf8'));
for(const[p,h]of Object.entries(spec.hashes))assert.equal(hashFile(p),h,p);
const manifest=resolve(process.argv[2]),candidate=JSON.parse(readFileSync(manifest,'utf8'));
for(const r of candidate.sources){assert.equal(hashFile(r.path),r.originalSha256);assert.equal(hashFile(r.candidate),r.sha256);}
const certificate=candidate.sources.find(r=>r.path.endsWith('skin-output-certificate.ts'));assert(certificate);
const out=mkdtempSync(resolve('artifacts/engine-product/N08/certificate-block128-local-')),files=[];
const save=(name,value)=>{const p=join(out,name);writeFileSync(p,value);files.push(p);return p;};
const source=resolve('scripts/engine-product/certificate-block64-probe.mjs');let code=readFileSync(source,'utf8');
const replace=(a,b)=>{assert.equal(code.split(a).length,2,a);code=code.replace(a,b);};
replace("'./certificate-block64-candidate.ts'",JSON.stringify(certificate.candidate.replaceAll('\\','/')));
replace('a[2][128*8+lane]','a[2][64*8+lane]');
code=code.replaceAll('64block tail fault','128block tail fault').replaceAll('block64-tail-','block128-tail-');
save('probe.mjs',code);
const bundle=join(out,'renderer.js'),built=await build({entryPoints:[source],outfile:bundle,bundle:true,platform:'browser',metafile:true,logLevel:'silent',plugins:[{name:'exact-block128-probe',setup(b){b.onLoad({filter:/certificate-block64-probe\.mjs$/},args=>{assert.equal(resolve(args.path),source);return{contents:code,loader:'js',resolveDir:dirname(source)};});}}]});files.push(bundle);
const html=save('index.html','<script src="renderer.js"></script>'),result=join(out,'result.json');
const main=save('main.cjs',`const{app,BrowserWindow}=require('electron'),fs=require('node:fs');app.setPath('userData',${JSON.stringify(join(out,'profile'))});app.whenReady().then(async()=>{let w;try{w=new BrowserWindow({show:false,webPreferences:{backgroundThrottling:false}});await w.loadFile(${JSON.stringify(html)});const r=await w.webContents.executeJavaScript('window.run().catch(e=>({status:"FAIL",error:String(e),stack:e.stack}))');fs.writeFileSync(${JSON.stringify(result)},JSON.stringify(r));w.close();app.exit(r.status==='PASS'?0:1)}catch(e){fs.writeFileSync(${JSON.stringify(result)},JSON.stringify({status:'FAIL',error:String(e)}));w?.close();app.exit(1)}});`);
await runEngineGate('N08','engine-product-development/1','certificate-block128-parity-cost','ISOLATED_BLOCK128_COMPLETE_PIPELINE_NOT_PRODUCTION',[{id:'original360comparisons-sixfaults-30gpu-pairs',run(){const run=spawnSync(electron,[main],{encoding:'utf8',windowsHide:true,timeout:60000});save('process.json',JSON.stringify({exit:run.status,error:run.error?.message,stdout:run.stdout,stderr:run.stderr}));files.push(result);assert(!run.error);const r=JSON.parse(readFileSync(result,'utf8'));assert.equal(r.status,'PASS',r.error+' '+r.stack);assert.equal(run.status,0);assert(r.comparisons>=360&&r.invalid>=256&&r.validFallbacks>0);assert.equal(r.controls.length,6);assert.equal(r.pairs,30);assert.equal(r.actualParts,128);assert.equal(r.actualVertices,49152);assert(r.foreignStateRestored);for(const mode of ['original','candidate'])assert.equal(r.samples[mode].length,30);assert.equal(r.ownedAfterClose,0);assert.equal(r.allocated,r.deleted);
const before=r.timing.original.totalMs,after=r.timing.candidate.totalMs,reduction=1-after.p50/before.p50;
const decision=reduction>=.10&&after.p95<=before.p95?'ELIGIBLE_FOR_INTEGRATION_VALIDATION':'DO_NOT_PROMOTE';
save('decision.json',JSON.stringify({identity:'n08-block128-local-decision/1',decision,reduction,before,after,productionChanged:false,qualification:'NOT_RUN',manifest,manifestSha256:hashFile(manifest),contract,contractSha256:hashFile(contract)},null,2));return{...r,decision,reduction};}}],[import.meta.filename,contract,manifest,...candidate.sources.flatMap(r=>[r.path,r.candidate]),...Object.keys(built.metafile.inputs)],()=>files);
