import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createRequire} from 'node:module';
import {mkdirSync,mkdtempSync,readFileSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {build} from 'esbuild';
import {runEngineGate} from './evidence.ts';
const base=resolve('artifacts/engine-functional/r16-paint-storage');mkdirSync(base,{recursive:true});const out=mkdtempSync(join(base,'run-'));
const electron=createRequire(import.meta.url)('electron'),files=[];
const built=await build({entryPoints:['scripts/engine/r16-paint-storage-probe.mjs'],outfile:join(out,'renderer.js'),bundle:true,platform:'browser',metafile:true,logLevel:'silent'});
writeFileSync(join(out,'index.html'),'<!doctype html><title>Paint storage admission</title><script src="renderer.js"></script>');
const main=join(out,'main.mjs');writeFileSync(main,`
import {app,BrowserWindow} from 'electron';import {writeFileSync} from 'node:fs';
const out=${JSON.stringify(out)},kind=process.argv[2];app.setPath('userData',out+'/user-'+kind);app.on('window-all-closed',()=>{});
app.whenReady().then(async()=>{let win,result;try{win=new BrowserWindow({show:false,webPreferences:{contextIsolation:true,nodeIntegration:false}});await win.loadFile(out+'/index.html');result=await win.webContents.executeJavaScript('(()=>{try{return window.checkPaintStorage('+JSON.stringify(kind)+');}catch(error){return {status:"FAIL",error:String(error.stack??error)};}})()');result.versions=process.versions;}catch(error){result={status:'FAIL',kind,error:String(error.stack??error)};}finally{win?.destroy();writeFileSync(out+'/'+kind+'.json',JSON.stringify(result,null,2));app.exit(result.status==='PASS'?0:1);}});
`);files.push(main,join(out,'renderer.js'),join(out,'index.html'));
const kinds=['exact-limit-refusal-before-allocation','unleased-spares-reclaimed-before-refusal','setter-failure-retires-staged-charge'];
await runEngineGate('R16','r16-game-ui-audio/1','paint-storage-capacity',process.argv.includes('--baseline')?'BASELINE':'CONTROLLED_STORAGE_ADMISSION_NOT_PHYSICAL_MEMORY',kinds.map(kind=>({id:kind,async run(){
 const env={...process.env};delete env.ELECTRON_RUN_AS_NODE;
 const child=spawn(electron,[main,kind],{env,windowsHide:true,stdio:['ignore','pipe','pipe']});let stdout='',stderr='';child.stdout.on('data',v=>stdout+=v);child.stderr.on('data',v=>stderr+=v);
 const timer=setTimeout(()=>child.kill(),30000);const exit=await new Promise((yes,no)=>{child.once('close',yes);child.once('error',no);}).finally(()=>clearTimeout(timer));
 const log=join(out,kind+'-process.json'),receipt=join(out,kind+'.json');writeFileSync(log,JSON.stringify({exit,stdout,stderr},null,2));files.push(log,receipt);const result=JSON.parse(readFileSync(receipt,'utf8'));assert.equal(exit,0,JSON.stringify(result));assert.equal(result.status,'PASS');return{receipt};
}})),[process.argv[1],'scripts/engine/evidence.ts','docs/testing/R16-PAINT-STORAGE-CAPACITY-v1.json',electron,...Object.keys(built.metafile.inputs)],()=>files);
