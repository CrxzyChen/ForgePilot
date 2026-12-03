import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {build} from 'esbuild';
import electron from 'electron';
import {hashFile,runEngineGate} from '../engine/evidence.ts';
const contract=resolve('docs/development/contracts/N08-GPU-OUTPUT-SUMMARY-FEASIBILITY.json'),spec=JSON.parse(readFileSync(contract,'utf8'));
for(const r of spec.sources){assert.equal(hashFile(r.path),r.sha256);assert.equal(hashFile(r.snapshot),r.sha256);}
const out=mkdtempSync(resolve('artifacts/engine-product/N08/gpu-summary-feasibility-')),files=[];
const save=(name,text)=>{const p=join(out,name);writeFileSync(p,text);files.push(p);return p;};
const source=resolve('scripts/engine-product/gpu-output-summary-probe.mjs'),bundle=join(out,'renderer.js');
const built=await build({entryPoints:[source],outfile:bundle,bundle:true,platform:'browser',metafile:true,logLevel:'silent'});files.push(bundle);
const html=save('index.html','<script src="renderer.js"></script>'),result=join(out,'result.json');
const main=save('main.cjs',`const{app,BrowserWindow}=require('electron'),fs=require('node:fs');app.setPath('userData',${JSON.stringify(join(out,'user-data'))});app.whenReady().then(async()=>{let w;try{w=new BrowserWindow({show:false,webPreferences:{backgroundThrottling:false}});await w.loadFile(${JSON.stringify(html)});const r=await w.webContents.executeJavaScript('window.run().catch(e=>({status:"FAIL",error:String(e),stack:e.stack}))');fs.writeFileSync(${JSON.stringify(result)},JSON.stringify(r));w.close();app.exit(r.status==='PASS'?0:1)}catch(e){fs.writeFileSync(${JSON.stringify(result)},JSON.stringify({status:'FAIL',error:String(e)}));w?.close();app.exit(1)}});`);
await runEngineGate('N08','engine-product-development/1','gpu-output-summary','ACTUAL_INTEGER_GPU_OUTPUT_VALIDATION_FEASIBILITY_NOT_PRODUCTION',[
 {id:'exact-all-vertices-errors-bounds-real-skinning-state-lifetime-and-paired-cost',run(){const run=spawnSync(electron,[main],{encoding:'utf8',windowsHide:true,timeout:60000});save('process.json',JSON.stringify({exit:run.status,error:run.error?.message,stdout:run.stdout,stderr:run.stderr}));files.push(result);assert(!run.error);const r=JSON.parse(readFileSync(result,'utf8'));assert.equal(r.status,'PASS',r.error+' '+r.stack);assert.equal(run.status,0);assert(r.comparisons>=100&&r.rejections>=80);assert.equal(r.pairs,30);assert.equal(r.ownedAfterClose,0);return r;}}
],[import.meta.filename,contract,...spec.sources.map(r=>r.snapshot),...Object.keys(built.metafile.inputs)],()=>files);
