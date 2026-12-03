import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {spawnSync} from 'node:child_process';
import electron from 'electron';
import {build} from 'esbuild';
import {runEngineGate,hashFile} from '../engine/evidence.ts';
const receipt=resolve('artifacts/engine-functional/N08/render-worker-picture/run-V55DG1/result.json'),r=JSON.parse(readFileSync(receipt,'utf8'));
const fixture=Object.keys(r.artifactHashes).find(p=>p.endsWith('viewport\\frame-0.json'));assert(fixture);assert.equal(hashFile(fixture),r.artifactHashes[fixture]);
const out=mkdtempSync(resolve('artifacts/engine-product/N08/render-worker-picture-lifecycle-')),files=[];
const save=(name,text)=>{const p=join(out,name);writeFileSync(p,text);files.push(p);return p;};
const source=resolve('scripts/engine-product/render-worker-picture-lifecycle.mjs');
const renderer=save('renderer.js',`import{lifecycle}from ${JSON.stringify(source.replaceAll('\\','/'))};window.run=()=>lifecycle(${readFileSync(fixture,'utf8')});`);
const bundle=join(out,'bundle.js'),built=await build({entryPoints:[renderer],outfile:bundle,bundle:true,platform:'browser',metafile:true,logLevel:'silent'});files.push(bundle);
const html=save('index.html','<html><body><script src="bundle.js"></script></body></html>'),result=join(out,'result.json');
const main=save('main.cjs',`const{app,BrowserWindow}=require('electron'),fs=require('node:fs');app.setPath('userData',${JSON.stringify(join(out,'user-data'))});app.whenReady().then(async()=>{let w;try{w=new BrowserWindow({show:false,webPreferences:{backgroundThrottling:false}});await w.loadFile(${JSON.stringify(html)});const details=await w.webContents.executeJavaScript('window.run().catch(e=>({error:String(e),stack:e.stack}))');fs.writeFileSync(${JSON.stringify(result)},JSON.stringify(details));w.close();app.exit(details.error?1:0);}catch(e){fs.writeFileSync(${JSON.stringify(result)},JSON.stringify({error:String(e),stack:e.stack}));w?.close();app.exit(1);}});`);
await runEngineGate('N08','engine-product-development/1','render-worker-picture-lifecycle','ACTUAL_BITMAP_GL_LIFECYCLE_CONTROLLED_SCHEDULER',[
  {id:'thirteen-consumer-producer-retirement-order-error-device-loss-cases',run(){
    const run=spawnSync(electron,[main],{encoding:'utf8',windowsHide:true,timeout:60000});save('process.json',JSON.stringify({exit:run.status,error:run.error?.message,stdout:run.stdout,stderr:run.stderr}));files.push(result);
    const p=JSON.parse(readFileSync(result,'utf8'));assert(!run.error);assert(!p.error,p.error+' '+p.stack);assert.equal(run.status,0);assert.equal(p.cases.length,13);assert.equal(p.ownedAfterClose,0);return p;
  }},
],[import.meta.filename,receipt,fixture,'docs/development/contracts/N08-RENDER-WORKER-PICTURE.json',...Object.keys(built.metafile.inputs)],()=>files);
