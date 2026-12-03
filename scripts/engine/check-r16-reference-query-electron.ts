import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { hashFile, runEngineGate } from './evidence.ts';

const receiptPath = process.argv[2];
assert(receiptPath, 'Pass completed current Studio lifecycle receipt');
const receipt = JSON.parse(readFileSync(receiptPath, 'utf8'));
assert.equal(receipt.cases[0].status, 'PASS');
for (const [p, h] of Object.entries({ ...receipt.hashes, ...receipt.artifactHashes })) assert.equal(hashFile(p), h, p);
const prior = dirname(receipt.cases[0].details.receipt), appRoot = join(prior, 'app');
const base = resolve('artifacts/engine-functional/r16-reference-query-electron'); mkdirSync(base, { recursive: true });
const out = mkdtempSync(join(base, 'run-')), root = join(out, 'project');
cpSync(join(prior, 'project'), root, { recursive: true });
const probe = join(out, 'probe.mjs'), result = join(out, 'result.json'), processResult = join(out, 'process.json');
writeFileSync(result, JSON.stringify({ status: 'NOT_RUN', cases: [], qualification: 'NOT_RUN' }));
writeFileSync(probe, `
import assert from 'node:assert/strict';
import {writeFileSync,readFileSync,statSync,utimesSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {app,BrowserWindow,ipcMain} from 'electron';
const out=${JSON.stringify(out)},root=${JSON.stringify(root)},appRoot=${JSON.stringify(appRoot)};
process.env.AIGAME_STUDIO_ROOT=appRoot;process.env.AIGAME_STUDIO_USER_DATA=out+'/user-data';
process.env.AIGAME_STUDIO_UI2_GATE_PROJECT=root;delete process.env.AIGAME_STUDIO_OPEN_PROJECT;
const channel='studio:workspace:project-references',calls=[];let primary,started=false;
const original=ipcMain.handle.bind(ipcMain);
ipcMain.handle=(name,handler)=>original(name,(event,...args)=>{
  if(name===channel||name==='studio:workspace:execute'&&args[0]==='project.references')calls.push({name,url:event.senderFrame?.url});
  return handler(event,...args);
});
const save=value=>writeFileSync(out+'/result.json',JSON.stringify(value,null,2));
async function run(){if(started)return;started=true;const cases=[];try{
 const js=code=>primary.webContents.executeJavaScript(code);
 for(let i=0;i<400;i++){
   if(await js('!!document.querySelector(".ide-shell-v2")')&&calls.some(c=>c.name===channel))break;
   await new Promise(r=>setTimeout(r,25));
 }
 assert(await js('!!document.querySelector(".ide-shell-v2")'));
 assert(calls.some(c=>c.name===channel),'Actual Workbench must call lean channel');
 assert.equal(calls.filter(c=>c.name==='studio:workspace:execute').length,0);
 cases.push({id:'actual-Workbench-uses-lean-channel',status:'PASS',automaticQueries:calls.length});
 const values=await js('(async()=>({lean:await window.aiGameStudio.workspace.projectReferences(),full:await window.aiGameStudio.workspace.execute("project.references",{})}))()');
 assert(values.lean.ok&&values.full.ok);assert.deepEqual(values.lean.value,values.full.value.data);
 assert(!('snapshot' in values.lean.value));assert(!('snapshot' in values.full.value));assert.equal(values.full.value.refresh,'none');
 const explicit=await js('window.aiGameStudio.workspace.snapshot()');assert(explicit.ok);assert(Array.isArray(explicit.value.files));
 cases.push({id:'production-preload-main-full-value-parity',status:'PASS'});
 const file=root+'/scenes/reference-ipc.json';
 writeFileSync(file,JSON.stringify({id:'scene:reference-ipc',name:'IPC reference A',objects:[]}));
 const before=await js('window.aiGameStudio.workspace.projectReferences()');assert(before.ok);
 assert(before.value.symbols.some(s=>s.label==='IPC reference A'));
 const stat=statSync(file),text=readFileSync(file,'utf8');writeFileSync(file,text.replace('IPC reference A','IPC reference B'));utimesSync(file,stat.atime,stat.mtime);
 assert.equal(statSync(file).size,stat.size);
 const after=await js('window.aiGameStudio.workspace.projectReferences()');assert(after.ok);
 assert(after.value.symbols.some(s=>s.label==='IPC reference B'));assert(!after.value.symbols.some(s=>s.label==='IPC reference A'));
 cases.push({id:'actual-IPC-same-size-mtime-freshness',status:'PASS'});
 const foreign=new BrowserWindow({show:false,webPreferences:{preload:appRoot+'/dist/electron/preload/preload.cjs',contextIsolation:true,nodeIntegration:false,sandbox:true}});
 try {
  await foreign.loadURL('data:text/html,<p>Untrusted neutral fixture</p>');
  const denied=await foreign.webContents.executeJavaScript('window.aiGameStudio.workspace.projectReferences().then(()=>({denied:false}),e=>({denied:true,message:String(e)}))');
  assert(denied.denied);assert(denied.message.includes('受信任')||denied.message.includes('STUDIO_IPC_SENDER_REJECTED'),denied.message);
  cases.push({id:'untrusted-real-renderer-denied',status:'PASS',error:denied.message});
 } finally {foreign.destroy();}
 save({status:'PASS',cases,calls,versions:process.versions,qualification:'NOT_RUN'});primary.destroy();app.exit(0);
}catch(error){save({status:'FAIL',cases,calls,error:String(error.stack??error),qualification:'NOT_RUN'});app.exit(1);}}
app.on('browser-window-created',(_e,w)=>{if(primary)return;primary=w;w.webContents.once('did-finish-load',()=>void run());});
await import(pathToFileURL(appRoot+'/dist/electron/main/main.js').href);
`);
const electron = createRequire(import.meta.url)('electron') as string;
await runEngineGate('R16', 'r16-reference-query/1', 'reference-query-electron', 'REAL_PRODUCTION_IPC_AND_WORKBENCH_NOT_RSS', [{
  id: 'production-Workbench-preload-main-and-untrusted-renderer', async run() {
    const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
    for (const key of Object.keys(env)) if (key.startsWith('AIGAME_STUDIO_') && key.includes('GATE')) delete env[key];
    const child = spawn(electron, [probe], { env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '', stderr = '';
    child.stdout.on('data', data => { stdout += data; }); child.stderr.on('data', data => { stderr += data; });
    const timer = setTimeout(() => child.kill(), 120000);
    const exit = await new Promise<number | null>((yes, no) => { child.on('close', yes); child.on('error', no); }).finally(() => clearTimeout(timer));
    writeFileSync(processResult, JSON.stringify({ exit, stdout, stderr }, null, 2));
    assert.equal(exit, 0, stderr);
    const observed = JSON.parse(readFileSync(result, 'utf8')); assert.equal(observed.status, 'PASS');
    assert.equal(observed.cases.length, 4); assert(observed.cases.every((c: { status: string }) => c.status === 'PASS'));
    return { receipt: result, checks: observed.cases };
  },
}], [process.argv[1]!, receiptPath, electron, 'docs/testing/R16-REFERENCE-QUERY.json', ...Object.keys(receipt.hashes)], () => [probe, processResult, result]);
