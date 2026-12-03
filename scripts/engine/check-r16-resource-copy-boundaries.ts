import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { NATIVE_UI_FONT_V2 } from '../../studio/contracts/native-ui-resources-v2.ts';
import { hashFile, runEngineGate } from './evidence.ts';

const base = resolve('artifacts/engine-functional/r16-resource-copy-boundaries');
mkdirSync(base, { recursive: true });
const out = mkdtempSync(join(base, 'run-'));
const font = resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf');
assert.equal(hashFile(font), NATIVE_UI_FONT_V2.sha256);
const electron = createRequire(import.meta.url)('electron') as string;
const preload = join(out, 'preload.cjs'), page = join(out, 'index.html'), main = join(out, 'main.cjs');
writeFileSync(page, '<!doctype html><meta charset="utf-8"><title>Owned resource serialization probe</title>');
writeFileSync(preload, `const {contextBridge,ipcRenderer}=require('electron');
const isolated=[];
contextBridge.exposeInMainWorld('probe',{
 control:()=>ipcRenderer.invoke('control'),
 receive:(receive)=>{ipcRenderer.on('payload',(_event,id,bytes)=>{
  const before=bytes.buffer.byteLength;
  try{receive(id,bytes);}finally{bytes.buffer.transfer(0);isolated.push({id,before,after:bytes.buffer.byteLength});ipcRenderer.send('received',id);}
 });},
 start:(id)=>ipcRenderer.invoke('start',id),
 status:()=>isolated
});`);
const rendererProbe = `(async()=>{
  const sha=async bytes=>[...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))].map(x=>x.toString(16).padStart(2,'0')).join('');
  const control=await probe.control();const controlResult={bytes:control.byteLength,sha256:await sha(control)};control.buffer.transfer(0);
  const received=[],jobs=[];probe.receive((id,bytes)=>{jobs.push((async()=>{await Promise.resolve();received.push({id,bytes:bytes.byteLength,sha256:await sha(bytes)});bytes.buffer.transfer(0);})());});
  for(let id=0;id<3;id++){await probe.start(id);while(received.length<=id)await new Promise(r=>setTimeout(r,1));}
  await Promise.all(jobs);return{control:controlResult,received,isolated:probe.status()};
 })()`;
writeFileSync(main, `const {app,BrowserWindow,ipcMain}=require('electron');
const assert=require('node:assert/strict');const{readFileSync,writeFileSync}=require('node:fs');
const{pathToFileURL}=require('node:url');
const out=${JSON.stringify(out)},font=${JSON.stringify(font)},expected=${JSON.stringify(NATIVE_UI_FONT_V2.sha256)},size=${NATIVE_UI_FONT_V2.bytes};
app.setPath('userData',out+'/user-data');const rows=[],acks=[];let win;
const trust=e=>assert.equal(e.senderFrame.url,pathToFileURL(${JSON.stringify(page)}).href);
ipcMain.handle('control',e=>{trust(e);return new Uint8Array(readFileSync(font));});
ipcMain.handle('start',(e,id)=>{trust(e);assert.equal(id,rows.length);const bytes=new Uint8Array(readFileSync(font));const before=bytes.buffer.byteLength;
 try{e.senderFrame.send('payload',id,bytes);}finally{bytes.buffer.transfer(0);rows.push({id,before,after:bytes.buffer.byteLength});}return true;});
ipcMain.on('received',(e,id)=>{trust(e);acks.push(id);});
app.whenReady().then(async()=>{let error;try{
 win=new BrowserWindow({show:false,webPreferences:{preload:${JSON.stringify(preload)},contextIsolation:true,nodeIntegration:false,sandbox:true}});
 await win.loadFile(${JSON.stringify(page)});
 const result=await win.webContents.executeJavaScript(${JSON.stringify(rendererProbe)});
 assert.equal(result.control.bytes,size);assert.equal(result.control.sha256,expected);
 assert.equal(result.received.length,3);assert.equal(rows.length,3);assert.equal(result.isolated.length,3);
 for(const r of result.received){assert.equal(r.bytes,size);assert.equal(r.sha256,expected);}
 for(const r of [...rows,...result.isolated]){assert.equal(r.before,size);assert.equal(r.after,0);}
 assert.deepEqual(acks,[0,1,2]);
 writeFileSync(out+'/result.json',JSON.stringify({status:'PASS',versions:process.versions,rows,acks,...result},null,2));
 }catch(e){error=String(e.stack??e);writeFileSync(out+'/result.json',JSON.stringify({status:'FAIL',error,versions:process.versions,rows,acks},null,2));}
 finally{win?.destroy();app.exit(error?1:0);}});`);
const files = [preload, page, main];
let result: { status: string; rows: unknown[]; isolated: unknown[]; received: unknown[]; control: unknown; versions: unknown };
await runEngineGate('R16', 'r16-game-ui-audio/1', 'resource-copy-boundaries', 'INSTALLED_ELECTRON_COPY_BOUNDARY_NOT_PRODUCT_OR_RSS_QUALIFICATION', [
  { id: 'ordinary-invoke-control-delivers-pinned-bytes', async run() {
    const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
    const child = spawn(electron, [main], { env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '', stderr = '';
    child.stdout.on('data', b => stdout += b); child.stderr.on('data', b => stderr += b);
    const timer = setTimeout(() => child.kill(), 30000);
    const exit = await new Promise<number | null>((yes, no) => { child.on('close', yes); child.on('error', no); }).finally(() => clearTimeout(timer));
    const log = join(out, 'process.json'), receipt = join(out, 'result.json');
    writeFileSync(log, JSON.stringify({ exit, stdout, stderr }, null, 2)); files.push(log);
    result = JSON.parse(readFileSync(receipt, 'utf8')); files.push(receipt);
    assert.equal(exit, 0, JSON.stringify(result)); assert.equal(result.status, 'PASS');
    return { receipt, control: result.control, versions: result.versions };
  } },
  { id: 'send-return-main-retirement-preserves-receiver-bytes', run() { assert.equal(result.status, 'PASS'); return { rows: result.rows, received: result.received }; } },
  { id: 'callback-return-isolated-retirement-preserves-main-world-bytes', run() { assert.equal(result.status, 'PASS'); return { rows: result.isolated, received: result.received }; } },
], [process.argv[1]!, 'scripts/engine/evidence.ts', 'studio/contracts/native-ui-resources-v2.ts', 'docs/testing/R16-RESOURCE-COPY-BOUNDARIES.json', font, electron], () => files);
