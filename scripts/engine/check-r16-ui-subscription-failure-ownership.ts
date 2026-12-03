import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { build } from 'esbuild';
import { runEngineGate } from './evidence.ts';

const contract = 'docs/testing/R16-UI-SUBSCRIPTION-FAILURE-OWNERSHIP.json';
const spec = JSON.parse(readFileSync(contract, 'utf8'));
const base = resolve('artifacts/engine-functional/r16-ui-subscription-failure-ownership');
mkdirSync(base, { recursive: true });
const out = mkdtempSync(join(base, 'run-'));
const files: string[] = [];
const sources = new Set<string>([process.argv[1]!, contract, 'package-lock.json']);
const source = readFileSync(spec.source, 'utf8');
const diagnostic = "\ncontextBridge.exposeInMainWorld('nativeUiSubscriptionDiagnostic',{listeners:()=>ipcRenderer.listenerCount(IPC_CHANNELS.workspaceNativeUiState)});\n";
const preload = join(out, 'preload.cjs');
const bundled = await build({ stdin: { contents: source + diagnostic, resolveDir: resolve('studio/electron'),
  sourcefile: resolve(spec.source), loader: 'ts' }, outfile: preload, bundle: true, platform: 'node', format: 'cjs',
  external: ['electron'], metafile: true, logLevel: 'silent' });
for (const name of Object.keys(bundled.metafile!.inputs)) if (!name.startsWith('<')) sources.add(name);
sources.add(spec.source);
files.push(preload);
const main = join(out, 'main.mjs');
const mainSource = `
import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
import {app,BrowserWindow,ipcMain} from 'electron';
import {IPC_CHANNELS} from ${JSON.stringify(resolve('studio/electron/contracts.ts'))};
const out=${JSON.stringify(out)},ids=${JSON.stringify(spec.caseIds)};
app.setPath('userData',out+'/user-data');app.on('window-all-closed',()=>{});
const owners=new Map(),calls=[],acks=[];
ipcMain.handle(IPC_CHANNELS.workspaceNativeUiWatch,(event,root,token,active)=>{
  const owner=owners.get(event.sender.id);assert(owner);assert.equal(root,'owned-project');
  calls.push({owner:owner.name,token,active});
  if(active&&owner.mode==='throw')throw Error('CONTROLLED_NATIVE_UI_WATCH_IPC_REJECTION');
  if(active&&owner.mode==='domain')return{ok:false,error:{code:'CONTROLLED_WATCH_DOMAIN_REJECTION',message:'CONTROLLED_WATCH_DOMAIN_REJECTION'}};
  return{ok:true,value:{watching:active}};
});
ipcMain.handle(IPC_CHANNELS.workspaceNativeUiAck,(event,root,token,sequence)=>{
  assert(owners.has(event.sender.id));acks.push({token,sequence});return{ok:true,value:{acknowledged:true}};
});
const html='data:text/html,'+encodeURIComponent('<!doctype html><meta charset="utf-8"><title>Owned UI subscription failure</title>');
const emit=(win,token)=>win.webContents.send(IPC_CHANNELS.workspaceNativeUiState,{projectRoot:'owned-project',value:{version:'native-ui-publication/2',token,sequence:1}});
app.whenReady().then(async()=>{
  const cases=[];
  for(let index=0;index<ids.length;index++){
    const name=ids[index],mode=index===0?'success':index===1?'domain':'throw';let win,raw;
    try{
      win=new BrowserWindow({show:false,width:640,height:480,webPreferences:{preload,contextIsolation:true,nodeIntegration:false}});
      owners.set(win.webContents.id,{name,mode});await win.loadURL(html);
      const initial=await win.webContents.executeJavaScript('window.nativeUiSubscriptionDiagnostic.listeners()');assert.equal(initial,0);
      if(index===0){
        const beforeAcks=acks.length;
        raw=await win.webContents.executeJavaScript('(async()=>{window.delivered=0;window.unsubscribe=await window.aiGameStudio.workspace.subscribeNativeUi("owned-project","success-token",()=>window.delivered++);return{listeners:window.nativeUiSubscriptionDiagnostic.listeners()};})()');
        assert.equal(raw.listeners,1);emit(win,'success-token');
        await win.webContents.executeJavaScript('new Promise((resolve,reject)=>{const limit=Date.now()+2000;const poll=()=>window.delivered===1?resolve():Date.now()>limit?reject(Error("PUBLICATION_TIMEOUT")):setTimeout(poll,1);poll();})');
        for(let wait=0;acks.length===beforeAcks&&wait<200;wait++)await new Promise(resolve=>setTimeout(resolve,1));
        assert.equal(acks.length-beforeAcks,1);
        raw=await win.webContents.executeJavaScript('window.unsubscribe();({delivered:window.delivered,listeners:window.nativeUiSubscriptionDiagnostic.listeners()})');
        assert.equal(raw.delivered,1);assert.equal(raw.listeners,0);
      }else{
        const attempts=index===3?30:1;
        raw=await win.webContents.executeJavaScript('(async()=>{window.delivered=0;const replies=await Promise.all(Array.from({length:'+attempts+'},(_,i)=>window.aiGameStudio.workspace.subscribeNativeUi("owned-project","failed-"+i,()=>window.delivered++).then(()=>({unexpectedSuccess:true}),error=>({error:error.message}))));return{replies,listeners:window.nativeUiSubscriptionDiagnostic.listeners(),delivered:window.delivered};})()');
        assert.equal(raw.replies.length,attempts);assert(raw.replies.every(r=>typeof r.error==='string'&&r.error.includes(mode==='domain'?'CONTROLLED_WATCH_DOMAIN_REJECTION':'CONTROLLED_NATIVE_UI_WATCH_IPC_REJECTION')));
        if(index===4){emit(win,'failed-0');raw=await win.webContents.executeJavaScript('new Promise(resolve=>setTimeout(()=>resolve({listeners:window.nativeUiSubscriptionDiagnostic.listeners(),delivered:window.delivered}),30))');assert.equal(raw.delivered,0);}
        assert.equal(raw.listeners,0);
      }
      cases.push({id:name,status:'PASS',raw});
    }catch(error){cases.push({id:name,status:'FAIL',raw,error:String(error.stack??error)});}
    finally{if(win){owners.delete(win.webContents.id);win.destroy();}}
  }
  const result={status:cases.every(c=>c.status==='PASS')?'PASS':'FAIL',cases,calls,acks,versions:process.versions,qualification:'NOT_RUN'};
  writeFileSync(out+'/electron-result.json',JSON.stringify(result,null,2));app.exit(result.status==='PASS'?0:1);
}).catch(error=>{writeFileSync(out+'/crash.json',JSON.stringify({error:String(error.stack??error)}));app.exit(2);});
`.replace('webPreferences:{preload,', 'webPreferences:{preload:'+JSON.stringify(preload)+',');
const mainBuild = await build({ stdin: { contents: mainSource, resolveDir: process.cwd(), loader: 'js' },
  outfile: main, bundle: true, platform: 'node', format: 'esm', external: ['electron'], metafile: true, logLevel: 'silent' });
for (const name of Object.keys(mainBuild.metafile!.inputs)) if (!name.startsWith('<')) sources.add(name);
files.push(main);
const electron = createRequire(import.meta.url)('electron') as string;
sources.add(electron);
const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
const child = spawn(electron, [main], { env, windowsHide: true, stdio: ['ignore','pipe','pipe'] });
let stdout='',stderr='';
child.stdout.on('data',d=>stdout+=d);child.stderr.on('data',d=>stderr+=d);
const timer=setTimeout(()=>child.kill(),60000);
const exit=await new Promise<number|null>((yes,no)=>{child.on('close',yes);child.on('error',no);}).finally(()=>clearTimeout(timer));
const processPath=join(out,'process.json');writeFileSync(processPath,JSON.stringify({exe:electron,args:[main],exit,stdout,stderr},null,2));
files.push(processPath);
const rawPath=join(out,'electron-result.json');
const raw=JSON.parse(readFileSync(rawPath,'utf8'));files.push(rawPath);
assert.deepEqual(raw.cases.map((c:{id:string})=>c.id),spec.caseIds);
const baseline=process.argv.includes('--baseline');
await runEngineGate('R16',spec.identity,'ui-subscription-failure-ownership',baseline?'BASELINE':'ACTUAL_ELECTRON_PRELOAD_ERROR_PATH_OWNERSHIP_NOT_MEMORY_QUALIFICATION',
  spec.caseIds.map((id:string)=>({id,run(){const c=raw.cases.find((c:{id:string})=>c.id===id);assert.equal(c.status,'PASS',JSON.stringify(c));return{receipt:rawPath,raw:c.raw,actualElectron:true};}})),
  [...sources],()=>files);
