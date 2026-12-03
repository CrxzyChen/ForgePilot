import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { createRequire } from 'node:module';
import { mkdirSync,mkdtempSync,writeFileSync,readFileSync } from 'node:fs';
import { join,resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { runEngineGate } from './evidence.ts';
const base=resolve('artifacts/engine-functional/r16-bottom-panel-react');mkdirSync(base,{recursive:true});const out=mkdtempSync(join(base,'run-'));
const bundle=await build({entryPoints:['scripts/engine/r16-bottom-panel-react-probe.tsx'],outfile:join(out,'renderer.js'),bundle:true,platform:'browser',format:'esm',metafile:true,define:{'process.env.NODE_ENV':'"production"'},logLevel:'silent'});
writeFileSync(join(out,'index.html'),'<script type="module" src="renderer.js"></script>');
writeFileSync(join(out,'main.cjs'),`const {app,BrowserWindow}=require('electron'),fs=require('node:fs');app.setPath('userData',${JSON.stringify(join(out,'user-data'))});app.whenReady().then(async()=>{let w,result;try{w=new BrowserWindow({show:false,webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false}});await w.loadFile(${JSON.stringify(join(out,'index.html'))});for(let i=0;i<200;i++){if(await w.webContents.executeJavaScript('typeof window.runPanelProbe==="function"'))break;await new Promise(r=>setTimeout(r,25));}result=await w.webContents.executeJavaScript('(()=>{try{return window.runPanelProbe()}catch(e){return {status:"FAIL",error:String(e.stack??e)}}})()');result.versions=process.versions;}catch(e){result={status:'FAIL',error:String(e.stack??e)}}fs.writeFileSync(${JSON.stringify(join(out,'result.json'))},JSON.stringify(result,null,2));w?.destroy();app.exit(result.status==='PASS'?0:1)});`);
const electron=createRequire(import.meta.url)('electron'),env={...process.env};delete env.ELECTRON_RUN_AS_NODE;
await runEngineGate('R16','r16-bottom-panel-subscription/1','bottom-panel-react','ACTUAL_ELECTRON_REACT_SUBSCRIPTIONS_NOT_WORKBENCH_RSS',[
 {id:'actual-production-react-visible-equivalence-bottom-work-and-footer-ticks',run(){
  const ran=spawnSync(electron,[join(out,'main.cjs')],{env,windowsHide:true,encoding:'utf8',timeout:60000});writeFileSync(join(out,'process.json'),JSON.stringify({exit:ran.status,stdout:ran.stdout,stderr:ran.stderr,error:ran.error?.message}));
  const result=JSON.parse(readFileSync(join(out,'result.json'),'utf8'));assert.equal(ran.status,0,JSON.stringify(result));assert.equal(result.status,'PASS');return{receipt:join(out,'result.json'),...result};
 }},
],['scripts/engine/check-r16-bottom-panel-react.mjs','docs/testing/R16-BOTTOM-PANEL-SUBSCRIPTION.json',electron,'package-lock.json',...Object.keys(bundle.metafile.inputs)],()=>['renderer.js','main.cjs','index.html','process.json','result.json'].map(p=>join(out,p)));
