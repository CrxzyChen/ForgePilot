/** Inspect the preserved failed candidate without modifying its failed evidence. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {spawnSync} from 'node:child_process';
import electron from 'electron';
import {hashFile,runEngineGate} from '../engine/evidence.ts';
const gatePath=resolve('artifacts/engine-functional/N08/static-resource-visit-collision/run-vFCTP2/result.json');
const gate=JSON.parse(readFileSync(gatePath,'utf8'));assert.equal(gate.status,'FAIL');
const html=Object.keys(gate.artifactHashes).find(p=>p.endsWith('index.html'));assert(html);
const files=Object.keys(gate.artifactHashes).filter(p=>p.endsWith('.js')||p.endsWith('index.html'));
for(const p of files)assert.equal(hashFile(p),gate.artifactHashes[p]);
const out=mkdtempSync(resolve('artifacts/engine-product/N08/static-collision-reason-')),result=join(out,'result.json'),main=join(out,'main.cjs');
writeFileSync(main,`const{app,BrowserWindow}=require('electron'),fs=require('node:fs');app.setPath('userData',${JSON.stringify(join(out,'user'))});app.whenReady().then(async()=>{let w;try{w=new BrowserWindow({show:false,webPreferences:{backgroundThrottling:false}});await w.loadFile(${JSON.stringify(html)});const outcome=await w.webContents.executeJavaScript("(()=>{try{return{unexpectedPass:window.verify()}}catch(e){return{error:e.message}}})()");fs.writeFileSync(${JSON.stringify(result)},JSON.stringify(outcome));w.close();app.exit(0);}catch(e){fs.writeFileSync(${JSON.stringify(result)},JSON.stringify({unexpectedError:String(e.stack)}));if(w)w.close();app.exit(1);}});`);
await runEngineGate('N08','engine-product-development/1','static-collision-reason','PRESERVED_BAD_CANDIDATE_REJECTS_EXACT_COLLISION_RETURN',[
 {id:'same-key-different-values-return-to-earlier-reference',run(){const p=spawnSync(electron,[main],{windowsHide:true,encoding:'utf8',timeout:30000,maxBuffer:1024*1024});assert(!p.error);assert.equal(p.status,0);const r=JSON.parse(readFileSync(result,'utf8'));assert.deepEqual(r,{error:'targets/error collision-return'});return r;}},
],[import.meta.filename,gatePath,...files,electron],()=>[main,result]);
