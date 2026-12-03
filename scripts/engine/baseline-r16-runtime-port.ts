import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { hashFile, runEngineGate } from './evidence.ts';
const contract='docs/testing/R16-RUNTIME-PUBLICATION-PORT.json',spec=JSON.parse(readFileSync(contract,'utf8'));
for(const [p,s] of Object.entries(spec.sources) as Array<[string,{source:string;sha256:string}]>){assert.equal(hashFile(p),s.sha256);assert.equal(hashFile(s.source),s.sha256);}
const source='artifacts/engine-functional/R16/studio-retained-owners-cycles-6/run-3ZBq8Z/result.json';const prior=JSON.parse(readFileSync(source,'utf8'));
const preload=resolve('artifacts/engine-functional/r16-studio-retained-owners/run-YYrAY6/app/dist/electron/preload/preload.cjs');
assert.equal(hashFile(preload),prior.artifactHashes[preload]);
const base=resolve('artifacts/engine-functional/r16-runtime-port');mkdirSync(base,{recursive:true});const out=mkdtempSync(join(base,'baseline-'));
const page=join(out,'index.html'),main=join(out,'main.cjs');writeFileSync(page,'<!doctype html><title>Original runtime port interface</title>');
writeFileSync(main,`const {app,BrowserWindow}=require('electron');const{writeFileSync}=require('node:fs');app.setPath('userData',${JSON.stringify(join(out,'user-data'))});app.whenReady().then(async()=>{const w=new BrowserWindow({show:false,webPreferences:{preload:${JSON.stringify(preload)},contextIsolation:true,sandbox:true,nodeIntegration:false}});try{await w.loadFile(${JSON.stringify(page)});const result=await w.webContents.executeJavaScript('({open:typeof window.aiGameStudio.workspace.openRuntimePublicationPort,close:typeof window.aiGameStudio.workspace.closeRuntimePublicationPort,legacy:typeof window.aiGameStudio.workspace.onRuntimePublication})');writeFileSync(${JSON.stringify(join(out,'interface.json'))},JSON.stringify({result,versions:process.versions}));}finally{w.destroy();app.exit();}});`);
const electron=createRequire(import.meta.url)('electron') as string;
await runEngineGate('R16',spec.identity,'runtime-port-baseline','BASELINE',[{id:'actual-production-preload-provides-owned-runtime-port-interface',async run(){
 const env={...process.env};delete env.ELECTRON_RUN_AS_NODE;const child=spawn(electron,[main],{env,windowsHide:true,stdio:['ignore','pipe','pipe']});let stdout='',stderr='';child.stdout.on('data',b=>{stdout+=b;});child.stderr.on('data',b=>{stderr+=b;});const exit=await new Promise<number|null>((yes,no)=>{child.on('close',yes);child.on('error',no);});writeFileSync(join(out,'process.json'),JSON.stringify({exit,stdout,stderr}));assert.equal(exit,0);const r=JSON.parse(readFileSync(join(out,'interface.json'),'utf8'));assert.equal(r.result.legacy,'function');assert.equal(r.result.open,'function');assert.equal(r.result.close,'function');return r;
}}],[process.argv[1]!,contract,source,preload,...Object.keys(spec.sources)],()=>[main,page,join(out,'interface.json'),join(out,'process.json')]);
