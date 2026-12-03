import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { build } from 'esbuild';
import { runEngineGate } from './evidence.ts';

const base = resolve('artifacts/engine-functional/r16-resource-reply-capacity');
mkdirSync(base, { recursive: true });
const out = mkdtempSync(join(base, 'electron-'));
const preload = join(out, 'preload.cjs'), main = join(out, 'main.cjs'), page = join(out, 'index.html');
const font = resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf');
const files = [preload, main, page];
const inputs = new Set([process.argv[1]!, 'scripts/engine/evidence.ts', 'docs/testing/R16-RESOURCE-REPLY-CAPACITY-v1.json', font]);
async function bundle(options: Parameters<typeof build>[0]) {
  const result = await build({ ...options, bundle: true, packages: 'external', platform: 'node', format: 'cjs', metafile: true, logLevel: 'silent' });
  for (const path of Object.keys(result.metafile!.inputs)) if (!path.startsWith('<')) inputs.add(path);
}
await bundle({ entryPoints: ['studio/electron/preload.ts'], outfile: preload });
writeFileSync(page, '<!doctype html><title>Owned resource capacity check</title>');
await bundle({ outfile: main, stdin: { resolveDir: process.cwd(), contents: `
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {setTimeout as wait} from 'node:timers/promises';
import {app,BrowserWindow,ipcMain} from 'electron';
import {registerNativeUiResourceReply} from ${JSON.stringify(resolve('studio/electron/native-ui-resource-reply.ts'))};
import {NATIVE_UI_FONT_V2} from ${JSON.stringify(resolve('studio/contracts/native-ui-resources-v2.ts'))};
const out=${JSON.stringify(out)},page=${JSON.stringify(page)},font=${JSON.stringify(font)};
app.setPath('userData',out+'/user-data');app.on('window-all-closed',()=>{});
let win,mode='held',active=0,peak=0,calls=0;
const held=[],returned=[],rejections=[],received=[];
registerNativeUiResourceReply(ipcMain,pathToFileURL(page).href,async()=>{
 calls++;active++;peak=Math.max(peak,active);
 const value={kind:'font',mime:'font/ttf',token:'session',metadata:NATIVE_UI_FONT_V2,bytes:new Uint8Array(readFileSync(font))};
 returned.push(value);
 try { if(mode==='held')await new Promise(resolve=>held.push(resolve));return value; }
 finally {active--;}
});
const request="(async()=>{const r=await aiGameStudio.workspace.nativeUiResource('project','session','font:noto-sans-sc');if(!r.ok)return r;const sha=[...new Uint8Array(await crypto.subtle.digest('SHA-256',r.value.bytes))].map(x=>x.toString(16).padStart(2,'0')).join('');const bytes=r.value.bytes.byteLength;r.value.bytes.buffer.transfer(0);return{sha,bytes};})()";
const until=async f=>{for(let i=0;i<200;i++){if(f())return;await wait(5);}throw Error('Condition timed out');};
app.whenReady().then(async()=>{let failure;try{
 win=new BrowserWindow({show:false,webPreferences:{preload:${JSON.stringify(preload)},sandbox:true,contextIsolation:true,nodeIntegration:false}});
 await win.loadFile(page);
 for(let i=0;i<8;i++){
   if(i<2){await win.webContents.executeJavaScript('window.pending='+request+';void 0');await until(()=>held.length===i+1);}
   else {const reply=await win.webContents.executeJavaScript(request);assert.equal(reply.ok,false);assert.equal(reply.error.code,'NATIVE_UI_RESOURCE_BUSY');rejections.push(reply.error.code);}
   await win.loadFile(page);
 }
 assert.equal(calls,2);assert.equal(active,2);assert.equal(peak,2);
 assert.deepEqual(returned.map(v=>v.bytes.byteLength),[NATIVE_UI_FONT_V2.bytes,NATIVE_UI_FONT_V2.bytes]);
 held[0]();await until(()=>returned[0].bytes.byteLength===0);assert.equal(active,1);
 mode='normal';const first=await win.webContents.executeJavaScript(request);assert.equal(first.sha,NATIVE_UI_FONT_V2.sha256);assert.equal(first.bytes,NATIVE_UI_FONT_V2.bytes);received.push(first);
 assert.equal(returned[2].bytes.byteLength,0);assert.equal(returned[1].bytes.byteLength,NATIVE_UI_FONT_V2.bytes);
 held[1]();await until(()=>returned[1].bytes.byteLength===0);
 const second=await win.webContents.executeJavaScript(request);assert.equal(second.sha,NATIVE_UI_FONT_V2.sha256);received.push(second);
 assert.equal(calls,4);assert.equal(active,0);assert.equal(peak,2);assert(returned.every(v=>v.bytes.byteLength===0));
 }catch(e){failure=String(e.stack??e);}finally{
 for(const finish of held)finish();await wait(10);
 writeFileSync(out+'/result.json',JSON.stringify({status:failure?'FAIL':'PASS',failure,calls,peakUnsettledReads:peak,active,rejections,received,remaining:returned.map(v=>v.bytes.byteLength),versions:process.versions},null,2));
 if(win&&!win.isDestroyed())win.destroy();app.exit(failure?1:0);
 }});
` } });
const electron = createRequire(import.meta.url)('electron') as string;
inputs.add(electron);
await runEngineGate('R16', 'r16-game-ui-audio/1', 'resource-reply-capacity-electron', 'ACTUAL_PRELOAD_RETIREMENT_BACKPRESSURE_NOT_RSS_QUALIFICATION', [
  { id: 'eight-real-navigation-requests-bound-two-reads-and-recover-exact-replies', async run() {
    const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
    const child = spawn(electron, [main], { env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '', stderr = '';
    child.stdout.on('data', value => { stdout += value; }); child.stderr.on('data', value => { stderr += value; });
    const timer = setTimeout(() => child.kill(), 30000);
    const exit = await new Promise<number | null>((yes, no) => { child.on('close', yes); child.on('error', no); }).finally(() => clearTimeout(timer));
    const log = join(out, 'process.json'), receipt = join(out, 'result.json');
    writeFileSync(log, JSON.stringify({ pid: child.pid, exit, stdout, stderr }, null, 2)); files.push(log, receipt);
    const result = JSON.parse(readFileSync(receipt, 'utf8'));
    assert.equal(exit, 0, JSON.stringify(result)); assert.equal(result.status, 'PASS');
    assert.equal(result.peakUnsettledReads, 2); assert.equal(result.active, 0);
    assert.deepEqual(result.rejections, Array(6).fill('NATIVE_UI_RESOURCE_BUSY'));
    assert.equal(result.received.length, 2); assert.equal(result.remaining.length, 4); assert(result.remaining.every((n: number) => n === 0));
    return { receipt, calls: result.calls, peakUnsettledReads: 2, rejectedBeforeCallback: 6, recoveredReplies: 2, versions: result.versions };
  } },
], [...inputs], () => files);
