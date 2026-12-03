/** Real Electron window lifecycle using the exact production construction block. */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { transform } from 'esbuild';
import { hashFile } from '../engine/evidence.ts';

const source = resolve(process.argv[2] ?? 'studio/electron/main.ts');
const text = readFileSync(source, 'utf8');
const start = text.indexOf('  const window = new BrowserWindow({', text.indexOf('async function createWindow()'));
const end = text.indexOf("  window.on('maximize'", start);
assert(start > 0 && end > start);
const block = text.slice(start, end);
const out = mkdtempSync(resolve('artifacts/engine-product/N08/shell-first-paint-'));
const preload = join(out, 'preload.cjs'), html = join(out, 'shell.html');
writeFileSync(preload, '');
writeFileSync(html, '<!doctype html><meta charset="utf-8"><style>body{margin:0;background:#090b10;color:#c9d1d9;font:12px Segoe UI}header{height:38px;background:#111721}aside{height:350px;width:180px;background:#0d1118}</style><header>Studio first-paint lifecycle fixture</header><aside>Explorer</aside>');
const transformed = await transform(block, { loader: 'ts', target: 'node22' });
const entry = join(out, 'main.cjs');
writeFileSync(entry, `const{app,BrowserWindow}=require('electron'),{join}=require('node:path'),{writeFileSync}=require('node:fs');
app.setPath('userData',${JSON.stringify(join(out, 'profile'))});
// Test windows must never activate; production show dispatch is observed, then shown inactive.
const NativeWindow=BrowserWindow;let events,current;
const ObservedWindow=new Proxy(NativeWindow,{construct(Target,args){args[0].focusable=false;args[0].skipTaskbar=true;const w=new Target(...args);current=w;const show=w.show.bind(w);w.show=()=>{events.push({event:'show-call',ready:events.some(e=>e.event==='ready-to-show')});w.showInactive();};
for(const name of ['show','hide','ready-to-show','maximize'])w.on(name,()=>events.push({event:name,visible:w.isVisible()}));return w;}});
app.whenReady().then(async()=>{const rows=[];try{for(const[smokeMode,maximized]of[[false,false],[false,true],[true,false]]){events=[];const applicationRoot=${JSON.stringify(out)},preloadEntry=${JSON.stringify(preload)},rendererEntry=${JSON.stringify(html)},persistedWindow={bounds:{width:960,height:640},maximized};let mainWindow,rendererRecovery,rendererRecoveryTask;const retireWorkbenchReview=()=>{};
const BrowserWindow=ObservedWindow;
${transformed.code}
const initial={visible:window.isVisible(),maximized:window.isMaximized()};
const ready=new Promise(resolve=>window.once('ready-to-show',resolve));await window.loadFile(rendererEntry);await ready;await new Promise(r=>setTimeout(r,250));
const final={visible:window.isVisible(),maximized:window.isMaximized(),focused:window.isFocused()};
const checks={hiddenBeforePaint:!initial.visible,visibleAfterPaint:final.visible===!smokeMode,restoreMaximized:final.maximized===maximized,neverFocused:!final.focused};rows.push({smokeMode,maximized,initial,final,events:[...events],checks});
writeFileSync(${JSON.stringify(out)}+'/window-'+rows.length+'.png',(await window.webContents.capturePage()).toPNG());window.close();current=null;}
const result={identity:'studio-first-paint/1',status:rows.every(r=>Object.values(r.checks).every(Boolean))?'PASS':'FAIL',rows,scope:'Actual Electron window running exact production construction/reveal block; isolated shell fixture; no recurring flicker acceptance'};writeFileSync(${JSON.stringify(join(out, 'result.json'))},JSON.stringify(result,null,2));app.exit(result.status==='PASS'?0:1);
}catch(error){writeFileSync(${JSON.stringify(join(out, 'result.json'))},JSON.stringify({status:'FAIL',rows,error:String(error.stack)}));if(current&&!current.isDestroyed())current.close();app.exit(1);}});app.on('window-all-closed',()=>{});`);
const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
const child = spawn(resolve('node_modules/electron/dist/electron.exe'), [entry], { env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
let logs = '';
for (const stream of [child.stdout, child.stderr]) stream.on('data', b => { logs += b; });
const exit = await new Promise((yes, no) => { child.once('error', no); child.once('exit', (code, signal) => yes({ code, signal })); });
writeFileSync(join(out, 'process.log'), logs);
writeFileSync(join(out, 'method.json'), JSON.stringify({ source, sourceSha256: hashFile(source), block, entry, entrySha256: hashFile(entry), script: import.meta.filename, scriptSha256: hashFile(import.meta.filename), versions: JSON.parse(readFileSync('node_modules/electron/package.json', 'utf8')).version, exit }, null, 2));
const result = JSON.parse(readFileSync(join(out, 'result.json'), 'utf8'));
console.log(JSON.stringify({ path: join(out, 'result.json'), ...result }));
process.exitCode = exit.code ?? 1;
