import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { build } from 'esbuild';
import { NATIVE_UI_FONT_V2 } from '../../studio/contracts/native-ui-resources-v2.ts';
import { runEngineGate } from './evidence.ts';

const base = resolve('artifacts/engine-functional/r16-resource-reply-electron');
mkdirSync(base, { recursive: true });
const out = mkdtempSync(join(base, 'run-'));
const preload = join(out, 'preload.cjs'), page = join(out, 'index.html'), other = join(out, 'untrusted.html'), main = join(out, 'main.cjs');
const font = resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf');
const files = [preload, page, other, main], inputs = new Set([process.argv[1]!, 'scripts/engine/evidence.ts', 'docs/testing/R16-RESOURCE-REPLY-RETIREMENT.json', font]);
async function bundle(options: Parameters<typeof build>[0]) {
  const result = await build({ ...options, bundle: true, metafile: true, platform: 'node', format: 'cjs', packages: 'external', logLevel: 'silent' });
  for (const path of Object.keys(result.metafile!.inputs)) if (!path.startsWith('<')) inputs.add(path);
}
await bundle({ entryPoints: ['studio/electron/preload.ts'], outfile: preload });
writeFileSync(page, '<!doctype html><meta charset="utf-8"><title>Resource receipt probe</title>');
writeFileSync(other, '<!doctype html><title>Untrusted receipt probe</title>');
const request = `(async()=>{const r=await aiGameStudio.workspace.nativeUiResource('project','session','font:noto-sans-sc');if(!r.ok)return r;const sha=[...new Uint8Array(await crypto.subtle.digest('SHA-256',r.value.bytes))].map(x=>x.toString(16).padStart(2,'0')).join('');const bytes=r.value.bytes.byteLength;r.value.bytes.buffer.transfer(0);return{sha,bytes};})()`;
await bundle({ outfile: main, stdin: { resolveDir: process.cwd(), contents: `
import assert from 'node:assert/strict';import {readFileSync,writeFileSync} from 'node:fs';import {pathToFileURL} from 'node:url';import {setTimeout as wait} from 'node:timers/promises';
import {app,BrowserWindow,ipcMain} from 'electron';
import {registerNativeUiResourceReply} from ${JSON.stringify(resolve('studio/electron/native-ui-resource-reply.ts'))};
import {NATIVE_UI_FONT_V2} from ${JSON.stringify(resolve('studio/contracts/native-ui-resources-v2.ts'))};
const out=${JSON.stringify(out)},page=${JSON.stringify(page)},font=${JSON.stringify(font)},request=${JSON.stringify(request)};
app.setPath('userData',out+'/user-data');app.on('window-all-closed',()=>{});
let mode='normal',finish,win;const returned=[],cases=[];
registerNativeUiResourceReply(ipcMain,pathToFileURL(page).href,async()=>{
 const r={kind:'font',mime:'font/ttf',token:'session',metadata:NATIVE_UI_FONT_V2,bytes:new Uint8Array(readFileSync(font))};returned.push(r);
 if(mode==='held')await new Promise(r=>finish=r);return r;
});
const open=async()=>{win=new BrowserWindow({show:false,webPreferences:{preload:${JSON.stringify(preload)},sandbox:true,contextIsolation:true,nodeIntegration:false}});await win.loadFile(page);};
const until=async f=>{for(let i=0;i<200;i++){if(f())return;await wait(5);}throw Error('Probe condition timed out');};
app.whenReady().then(async()=>{let failure;try{
 await open();const received=[];
 for(let i=0;i<3;i++){const r=await win.webContents.executeJavaScript(request);assert.equal(r.sha,NATIVE_UI_FONT_V2.sha256);assert.equal(r.bytes,NATIVE_UI_FONT_V2.bytes);assert.equal(returned.at(-1).bytes.byteLength,0);received.push(r);}
 cases.push({id:'actual-preload-receipt-retires-three-main-font-buffers-before-public-return',status:'PASS',received});
 mode='held';finish=undefined;await win.webContents.executeJavaScript('window.pending='+request+';void 0');await until(()=>!!finish);const navBuffer=returned.at(-1);
 await win.loadFile(page);finish();await until(()=>navBuffer.bytes.byteLength===0);mode='normal';const recovered=await win.webContents.executeJavaScript(request);assert.equal(recovered.sha,NATIVE_UI_FONT_V2.sha256);assert.equal(returned.at(-1).bytes.byteLength,0);
 cases.push({id:'cross-document-navigation-retires-late-reply-and-new-context-works',status:'PASS'});
 mode='held';finish=undefined;await win.webContents.executeJavaScript('window.pending='+request+';void 0');await until(()=>!!finish);
 await win.webContents.executeJavaScript("history.pushState({probe:1},'');const child=document.createElement('iframe');child.srcdoc='<p>unrelated child</p>';document.body.append(child);new Promise(r=>child.onload=r)");finish();const retained=await win.webContents.executeJavaScript('window.pending');assert.equal(retained.sha,NATIVE_UI_FONT_V2.sha256);assert.equal(returned.at(-1).bytes.byteLength,0);mode='normal';
 cases.push({id:'same-document-and-unrelated-child-navigation-preserve-main-reply',status:'PASS'});
 mode='held';finish=undefined;await win.webContents.executeJavaScript('window.pending='+request+';void 0');await until(()=>!!finish);const hashBuffer=returned.at(-1);await win.webContents.executeJavaScript("location.hash='untrusted-url';void 0");finish();await until(()=>hashBuffer.bytes.byteLength===0);const hashReply=await win.webContents.executeJavaScript('window.pending');assert.equal(hashReply.ok,false);await win.loadFile(page);mode='normal';
 cases.push({id:'same-document-url-outside-trusted-url-retires-pending-reply',status:'PASS'});
 const before=returned.length;await win.loadFile(${JSON.stringify(other)});await assert.rejects(win.webContents.executeJavaScript(request),/STUDIO_IPC_SENDER_REJECTED|受信任/);assert.equal(returned.length,before);
 cases.push({id:'untrusted-renderer-cannot-start-resource-read',status:'PASS'});
 await win.loadFile(page);mode='held';finish=undefined;await win.webContents.executeJavaScript('window.pending='+request+';void 0');await until(()=>!!finish);const destroyedBuffer=returned.at(-1);win.destroy();finish();await until(()=>destroyedBuffer.bytes.byteLength===0);
 cases.push({id:'destroyed-webcontents-retires-late-owned-reply',status:'PASS'});
 await open();mode='held';finish=undefined;await win.webContents.executeJavaScript('window.pending='+request+';void 0');await until(()=>!!finish);const crashBuffer=returned.at(-1);const gone=new Promise(r=>win.webContents.once('render-process-gone',r));win.webContents.forcefullyCrashRenderer();await gone;finish();await until(()=>crashBuffer.bytes.byteLength===0);
 cases.push({id:'renderer-crash-retires-late-owned-reply',status:'PASS'});
 }catch(e){failure=String(e.stack??e);}finally{writeFileSync(out+'/result.json',JSON.stringify({status:failure?'FAIL':'PASS',failure,cases,remaining:returned.map(r=>r.bytes.byteLength),versions:process.versions},null,2));if(win&&!win.isDestroyed())win.destroy();app.exit(failure?1:0);}});
` } });
const electron = createRequire(import.meta.url)('electron') as string;
inputs.add(electron);
await runEngineGate('R16', 'r16-game-ui-audio/1', 'resource-reply-electron', 'INSTALLED_ELECTRON_RECEIPT_AND_LIFETIME_NOT_RSS_QUALIFICATION', [{ id: 'actual-preload-main-reply-receipts-navigation-trust-and-destruction', async run() {
  const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
  const child = spawn(electron, [main], { env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  let stdout = '', stderr = '';
  child.stdout.on('data', b => stdout += b); child.stderr.on('data', b => stderr += b);
  const timer = setTimeout(() => child.kill(), 30000);
  const exit = await new Promise<number | null>((yes, no) => { child.on('close', yes); child.on('error', no); }).finally(() => clearTimeout(timer));
  const log = join(out, 'process.json'), receipt = join(out, 'result.json');
  writeFileSync(log, JSON.stringify({ exit, stdout, stderr }, null, 2)); files.push(log);
  const result = JSON.parse(readFileSync(receipt, 'utf8')); files.push(receipt);
  assert.equal(exit, 0, JSON.stringify(result)); assert.equal(result.status, 'PASS'); assert.equal(result.cases.length, 7);
  assert(result.cases.every((c: {status:string}) => c.status === 'PASS')); assert(result.remaining.every((n:number) => n===0));
  assert.equal(result.cases[0].received[0].bytes, NATIVE_UI_FONT_V2.bytes);
  return { receipt, actualCases: 7, versions: result.versions };
} }], [...inputs], () => files);
