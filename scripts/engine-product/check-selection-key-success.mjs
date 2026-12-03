/** Explicit successful key outcomes: equal errors cannot satisfy valid cases. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {spawnSync} from 'node:child_process';
import electron from 'electron';
import {hashFile,runEngineGate} from '../engine/evidence.ts';
const original=resolve('artifacts/engine-product/N08/selection-animation-key-check-rG3Mty');
const receipt=resolve('artifacts/engine-functional/N08/selection-animation-key/run-b3NKrk/result.json'),gate=JSON.parse(readFileSync(receipt,'utf8'));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/selection-key-success-')),files=[];
const save=(name,value)=>{const p=join(out,name);writeFileSync(p,value);files.push(p);return p;};
const test=join(original,'test.js');assert.equal(hashFile(test),gate.artifactHashes[test]);
let code=readFileSync(test,'utf8');
const anchor="equal(results[0],results[1],'every effective key field '+name);";
assert.equal(code.split(anchor).length,2);
code=code.replace(anchor,anchor+`
  for(const result of results){
   if(name==='bad-source-hash'){check(result.error?.name==='TypeError','BigInt must fail');continue;}
   check(!result.error,'valid key case failed: '+name+' '+JSON.stringify(result.error));
   const rows=JSON.parse(result.value.animationTargets);
   if(name==='same-id-source-return'||name==='same-id-schema-return'||name==='return-key'){
    check(rows.length===2,'changed key retained');
    check(rows[0].binding.extraTag==='return','returning key current target');
   }
   if(name==='capacity65-return'){
    check(rows.length===66,'capacity must not drop target');
    check(rows[64].binding.extraTag==='last-over-cap','overcap keeps last instance');
   }
  }
`);
const patched=save('test.js',code),baseline=join(original,'Baseline.js'),candidate=join(original,'Candidate.js');
for(const p of [baseline,candidate])assert.equal(hashFile(p),gate.artifactHashes[p]);
const html=save('index.html',[baseline,candidate,patched].map(p=>'<script src="'+pathToFileURL(p).href+'"></script>').join(''));
const result=join(out,'result.json');files.push(result);
const main=save('main.cjs',`const{app,BrowserWindow}=require('electron'),fs=require('node:fs');app.setPath('userData',${JSON.stringify(join(out,'user'))});app.whenReady().then(async()=>{let w;try{w=new BrowserWindow({show:false});await w.loadFile(${JSON.stringify(html)});const keys=await w.webContents.executeJavaScript('window.verifyKeyFields()');fs.writeFileSync(${JSON.stringify(result)},JSON.stringify({status:'PASS',keys,validCases:19,expectedTypeErrors:1,arms:2}));w.close();app.exit(0);}catch(e){fs.writeFileSync(${JSON.stringify(result)},JSON.stringify({status:'FAIL',error:String(e.stack)}));if(w)w.close();app.exit(1);}});`);
await runEngineGate('N08','engine-product-development/1','selection-key-success','EXPLICIT_VALID_KEY_RESULTS_LAST_BINDING_AND_CAPACITY',[
 {id:'both-arms19success-one-expected-typeerror-last-binding-overcap',run(){
  const p=spawnSync(electron,[main],{windowsHide:true,encoding:'utf8',timeout:30000});
  save('process.json',JSON.stringify({status:p.status,error:p.error?.message,stdout:p.stdout,stderr:p.stderr}));
  const r=JSON.parse(readFileSync(result,'utf8'));assert.equal(p.status,0,r.error);assert.equal(r.keys.cases,20);return r;
 }},
],[import.meta.filename,receipt,test,baseline,candidate,electron],()=>files);
