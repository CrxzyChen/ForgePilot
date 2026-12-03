import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {build} from 'esbuild';
import electron from 'electron';
import {runEngineGate,hashFile} from '../engine/evidence.ts';
const contract=resolve('docs/development/contracts/N08-INSTANCE-ROW-REUSE.json');
const frozen=JSON.parse(readFileSync(contract,'utf8'));assert.equal(hashFile(frozen.source.snapshot),frozen.source.sha256);
const out=mkdtempSync(resolve('artifacts/engine-product/N08/instance-row-reuse-')),files=[];
const save=(name,value)=>{const path=join(out,name);writeFileSync(path,value);files.push(path);return path;};
const bundle=join(out,'renderer.js');
const built=await build({entryPoints:['scripts/engine-product/instance-row-reuse-probe.mjs'],outfile:bundle,bundle:true,platform:'browser',metafile:true,logLevel:'silent'});files.push(bundle);
const html=save('index.html','<script src="renderer.js"></script>'),result=join(out,'gpu.json');
const main=save('main.cjs',`const{app,BrowserWindow}=require('electron'),fs=require('node:fs');app.setPath('userData',${JSON.stringify(join(out,'profile'))});app.whenReady().then(async()=>{let w;try{w=new BrowserWindow({show:false,webPreferences:{backgroundThrottling:false}});await w.loadFile(${JSON.stringify(html)});const r=await w.webContents.executeJavaScript('window.run()');fs.writeFileSync(${JSON.stringify(result)},JSON.stringify(r));w.close();app.exit(0)}catch(e){fs.writeFileSync(${JSON.stringify(result)},JSON.stringify({status:'FAIL',error:String(e),stack:e.stack}));w?.close();app.exit(1)}});`);
await runEngineGate('N08','engine-product-development/1','instance-row-reuse','REAL_GPU_WORK_AND_LIFECYCLE_NOT_INPUT_QUALIFICATION',[{id:'frozen-original-candidate-bytes-admission-failure-ownership-work',run(){
  const run=spawnSync(electron,[main],{encoding:'utf8',windowsHide:true,timeout:60000});save('process.json',JSON.stringify({exit:run.status,error:run.error?.message,stdout:run.stdout,stderr:run.stderr}));files.push(result);
  assert(!run.error);const r=JSON.parse(readFileSync(result,'utf8'));assert.equal(r.status,'PASS',r.error+' '+r.stack);assert.equal(run.status,0);assert.equal(r.candidate.steps.length,25);assert.equal(r.candidate.ownedAfterClose,0);return r;
}}],[import.meta.filename,contract,...Object.keys(built.metafile.inputs)],()=>files);
