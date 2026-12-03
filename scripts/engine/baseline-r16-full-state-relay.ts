import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { build } from 'esbuild';
import { runEngineGate } from './evidence.ts';
const base=resolve('artifacts/engine-functional/r16-full-state-relay');mkdirSync(base,{recursive:true});const out=mkdtempSync(join(base,'baseline-'));
const preload=join(out,'preload.cjs'),main=join(out,'main.cjs'),page=join(out,'index.html');
const source=readFileSync('studio/electron/preload.ts','utf8')+`\nlet relayChannels=0;const NativeChannel=MessageChannel;globalThis.MessageChannel=class extends NativeChannel{constructor(){super();relayChannels++;}};contextBridge.exposeInMainWorld('relayBaseline',{channels:()=>relayChannels});`;
const b=await build({stdin:{contents:source,resolveDir:resolve('studio/electron'),sourcefile:resolve('studio/electron/preload.ts'),loader:'ts'},outfile:preload,bundle:true,platform:'node',format:'cjs',external:['electron'],metafile:true,logLevel:'silent'});
writeFileSync(page,'<!doctype html><title>Full state relay baseline</title>');
writeFileSync(main,`const{app,BrowserWindow,ipcMain}=require('electron');const{writeFileSync}=require('node:fs');let win;
ipcMain.handle('studio:workspace:runtime-refresh',()=>{win.webContents.send('studio:workspace:runtime-state',{version:'runtime-publication/1',runtime:{status:'stopped',tick:0,seed:1,durationMs:null,stateHash:null},render:{kind:'replace',snapshot:undefined}});return{ok:true,value:undefined};});
app.whenReady().then(async()=>{try{win=new BrowserWindow({show:false,webPreferences:{preload:${JSON.stringify(preload)},contextIsolation:true,sandbox:true,nodeIntegration:false}});await win.loadFile(${JSON.stringify(page)});const result=await win.webContents.executeJavaScript('new Promise(resolve=>{window.stop=window.aiGameStudio.workspace.onRuntimeState(value=>resolve({value,renderUndefined:Object.hasOwn(value,"renderSnapshot")&&value.renderSnapshot===undefined,channels:window.relayBaseline.channels()}));})');await win.webContents.executeJavaScript('window.stop();void 0');writeFileSync(${JSON.stringify(join(out,'baseline.json'))},JSON.stringify({result,versions:process.versions}));win.destroy();app.exit(0);}catch(e){console.error(e);win?.destroy();app.exit(1);}});`);
const electron=createRequire(import.meta.url)('electron') as string;
await runEngineGate('R16','r16-full-state-relay/1','full-state-relay-baseline','BASELINE',[
 {id:'actual-full-state-callback-uses-owned-native-channel',async run(){const env={...process.env};delete env.ELECTRON_RUN_AS_NODE;const child=spawn(electron,[main],{env,windowsHide:true,stdio:['ignore','pipe','pipe']});let stdout='',stderr='';child.stdout.on('data',x=>stdout+=x);child.stderr.on('data',x=>stderr+=x);const timer=setTimeout(()=>child.kill(),30000);const exit=await new Promise<number|null>((yes,no)=>{child.on('close',yes);child.on('error',no);}).finally(()=>clearTimeout(timer));writeFileSync(join(out,'process.json'),JSON.stringify({exit,stdout,stderr}));assert.equal(exit,0,stderr);const r=JSON.parse(readFileSync(join(out,'baseline.json'),'utf8'));assert.deepEqual(r.result.value,{status:'stopped',tick:0,seed:1,durationMs:null,stateHash:null});assert.equal(r.result.renderUndefined,true);assert.equal(r.result.channels,1,'FULL_STATE_RELAY_MISSING');return r;}}
],[process.argv[1]!,...Object.keys(b.metafile.inputs),'docs/testing/R16-FULL-STATE-RELAY.json',electron],()=>readdirSync(out).map(n=>join(out,n)));
