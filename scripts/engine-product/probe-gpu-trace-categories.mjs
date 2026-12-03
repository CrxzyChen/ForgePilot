/** Query the installed Electron tracing categories in an isolated hidden fixture. */
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync,writeFileSync,readFileSync} from 'node:fs';
import {resolve,join} from 'node:path';
import electron from 'electron';
import {runEngineGate} from '../engine/evidence.ts';
const out=mkdtempSync(resolve('artifacts/engine-product/N08/gpu-trace-categories-'));
const main=join(out,'main.cjs'),raw=join(out,'categories.json'),processPath=join(out,'process.json');
writeFileSync(main,`const{app,BrowserWindow}=require('electron'),fs=require('node:fs');app.setPath('userData',${JSON.stringify(join(out,'profile'))});
app.whenReady().then(async()=>{let w;try{w=new BrowserWindow({show:false,webPreferences:{contextIsolation:true,nodeIntegration:false}});await w.loadURL('data:text/html,<title>Trace categories</title>');w.webContents.debugger.attach('1.3');const result=await w.webContents.debugger.sendCommand('Tracing.getCategories');fs.writeFileSync(${JSON.stringify(raw)},JSON.stringify({status:'PASS',versions:process.versions,...result},null,2));w.destroy();app.exit(0);}catch(e){fs.writeFileSync(${JSON.stringify(raw)},JSON.stringify({status:'FAIL',error:String(e.stack)}));w?.destroy();app.exit(1);}});`);
await runEngineGate('N08','engine-product-development/1','gpu-trace-categories','INSTALLED_BINARY_CATEGORY_AVAILABILITY_ONLY',[
 {id:'actual-electron-category-enumeration',run(){
  const p=spawnSync(electron,[main],{windowsHide:true,encoding:'utf8',timeout:30000,maxBuffer:1024*1024});
  writeFileSync(processPath,JSON.stringify({exit:p.status,error:p.error?.message,stdout:p.stdout,stderr:p.stderr}));
  assert(!p.error);assert.equal(p.status,0);const r=JSON.parse(readFileSync(raw,'utf8'));assert.equal(r.status,'PASS');
  assert(Array.isArray(r.categories)&&r.categories.length>0&&r.categories.every(c=>typeof c==='string'));
  assert.equal(new Set(r.categories).size,r.categories.length);
  return{raw,categories:r.categories.length,selected:r.categories.filter(c=>/gpu|command.buffer|mojo|ipc/i.test(c)),versions:r.versions};
 }}
],[import.meta.filename,electron],()=>[main,raw,processPath]);
