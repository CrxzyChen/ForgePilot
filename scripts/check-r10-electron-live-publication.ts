import assert from 'node:assert/strict';
import { build } from 'esbuild';
import electron from 'electron';
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { nativeRuntimeEvidenceSources } from './r10/native-runtime-sources.ts';
const base = resolve('artifacts/r10-electron-live-publication-v1');
mkdirSync(base, { recursive: true });
const out = mkdtempSync(join(base, 'run-')),
  project = join(out, 'project');
cpSync(
  resolve('artifacts/r10-native-input-publication-v2/run-mWfBBa/project'),
  project,
  { recursive: true },
);
const paths = [
  ...nativeRuntimeEvidenceSources(),
  'studio/workspace/studio-command-registry.ts',
  'studio/electron/preload.ts',
  'studio/electron/main.ts',
  'studio/electron/contracts.ts',
  'studio/electron/renderer/Workbench.tsx',
  'scripts/r10/live-runtime-publication-host.ts',
  'scripts/check-r10-electron-live-publication.ts',
  'docs/testing/R10-ELECTRON-LIVE-PUBLICATION-v1.json',
  'target/debug/game-runtime.exe',
];
const fingerprint = () =>
  Object.fromEntries(
    paths.map((p) => [
      p,
      createHash('sha256').update(readFileSync(p)).digest('hex'),
    ]),
  );
const hashes = fingerprint();
const imp = (p: string) => JSON.stringify(resolve(p).replaceAll('\\', '/'));
await build({
  entryPoints: ['studio/electron/preload.ts'],
  bundle: true,
  platform: 'node',
  format: 'cjs',
  external: ['electron'],
  outfile: join(out, 'preload.cjs'),
  logLevel: 'error',
});
writeFileSync(
  join(out, 'renderer.ts'),
  `
import {subscribeRuntimePublications} from ${imp('studio/workspace/runtime-publication-subscription.ts')};
const api=window.aiGameStudio.workspace,delay=()=>new Promise(r=>setTimeout(r,5));
const assert=(value,message)=>{if(!value)throw Error(message);};
let current,raw=0,reuse=0,count=false;const rows=[];
const wait=async(test)=>{for(let i=0;i<1000;i++){if(test())return;await delay();}throw Error('state timeout');};
const execute=async(command,input={})=>{const r=await api.execute(command,input);assert(r.ok,JSON.stringify(r));return r.value;};
(async()=>{let unsubscribe;try{
unsubscribe=subscribeRuntimePublications(listener=>api.onRuntimePublication(update=>{if(count){raw++;assert(update.render.kind==='reuse','input sent full world');assert(!('payload' in update.render.snapshot),'payload present');reuse++;}listener(update);}),async()=>{const r=await api.refreshRuntimePublication();assert(r.ok,'refresh failed');},state=>current=state);
await wait(()=>!!current);
for(let repetition=0;repetition<3;repetition++){
await execute('runtime.start',{ticks:1,continuous:false});await wait(()=>current.status==='paused'&&current.tick===1);
assert(current.renderSnapshot.payload.drawables.length===512,'world missing');const payload=current.renderSnapshot.payload;
raw=0;reuse=0;count=true;
for(let i=0;i<128;i++){const r=await api.runtimeInput({action:'input:move',value:1,source:'keyboard'});assert(r.ok,'input rejected');assert(r.value.inputSequence===i+1,'input order');assert(!('snapshot' in r.value),'full command reply');}
await wait(()=>current.nativeInput.queued===128);count=false;
assert(current.renderSnapshot.payload===payload,'input changed payload identity');assert(raw===128&&reuse===128,'notification count');
await execute('runtime.step_tick');await wait(()=>current.tick===2);assert(current.nativeInput.applied===128&&current.nativeInput.queued===0,'uncommitted inputs');assert(JSON.stringify(current.renderSnapshot.payload)!==JSON.stringify(payload),'step failed to change world');
await execute('runtime.restart',{ticks:1,continuous:false});await wait(()=>current.tick===1&&current.nativeInput.accepted===0);
await execute('runtime.stop');await wait(()=>current.status==='stopped');assert(!current.renderSnapshot,'stale world after stop');
rows.push({repetition,raw,reuse,applied:128});
}
unsubscribe();window.result={status:'PASS',rows};
}catch(e){count=false;unsubscribe?.();window.result={status:'FAIL',rows,error:String(e),stack:e.stack};}})();
`,
);
await build({
  entryPoints: [join(out, 'renderer.ts')],
  bundle: true,
  platform: 'browser',
  format: 'esm',
  outfile: join(out, 'renderer.js'),
  logLevel: 'error',
});
writeFileSync(
  join(out, 'index.html'),
  '<!doctype html><html><body><script type="module" src="renderer.js"></script></body></html>',
);
writeFileSync(
  join(out, 'main.ts'),
  `
import {app,BrowserWindow,ipcMain} from 'electron';import fs from 'node:fs';import {spawn} from 'node:child_process';import {createInterface} from 'node:readline';
import {IPC_CHANNELS} from ${imp('studio/electron/contracts.ts')};
app.setPath('userData',${JSON.stringify(join(out, 'user-data'))});
app.whenReady().then(async()=>{const w=new BrowserWindow({show:false,webPreferences:{preload:${JSON.stringify(join(out, 'preload.cjs'))},contextIsolation:true,sandbox:true}});
const host=spawn(${JSON.stringify(process.execPath)},[${imp('scripts/r10/live-runtime-publication-host.ts')},${JSON.stringify(project)}],{cwd:${JSON.stringify(process.cwd())},windowsHide:true,stdio:['pipe','pipe','pipe']});
let sequence=0,stderr='';host.stderr.on('data',d=>stderr+=d);const pending=new Map();const exited=new Promise(r=>host.once('exit',r));
createInterface({input:host.stdout}).on('line',line=>{const m=JSON.parse(line);if(m.update){if(!w.isDestroyed())w.webContents.send(IPC_CHANNELS.workspaceRuntimeState,m.update);}else{pending.get(m.id)?.(m.result);pending.delete(m.id);}});
const request=(kind,extra={})=>new Promise(resolve=>{const id=++sequence;pending.set(id,resolve);host.stdin.write(JSON.stringify({id,kind,...extra})+'\\n');});
ipcMain.handle(IPC_CHANNELS.workspaceRuntimeRefresh,()=>request('refresh'));
ipcMain.handle(IPC_CHANNELS.workspaceRuntimeInput,(_e,input)=>request('input',{input}));
ipcMain.handle(IPC_CHANNELS.workspaceExecute,(_e,command,input)=>request('execute',{command,input}));
let result;try{await w.loadFile(${JSON.stringify(join(out, 'index.html'))});for(let i=0;i<2000;i++){result=await w.webContents.executeJavaScript('window.result');if(result)break;await new Promise(r=>setTimeout(r,10));}if(!result)throw Error('renderer timeout');}
catch(e){result={status:'FAIL',error:String(e)};}
finally{await request('close');host.stdin.end();const exitCode=await exited;result={...result,hostExitCode:exitCode};fs.writeFileSync(${JSON.stringify(join(out, 'host.log'))},stderr);fs.writeFileSync(${JSON.stringify(join(out, 'electron.json'))},JSON.stringify(result));w.destroy();app.exit(result.status==='PASS'&&exitCode===0?0:1);}});
`,
);
await build({
  entryPoints: [join(out, 'main.ts')],
  bundle: true,
  platform: 'node',
  format: 'cjs',
  external: ['electron'],
  outfile: join(out, 'main.cjs'),
  logLevel: 'error',
});
const run = spawnSync(electron as unknown as string, [join(out, 'main.cjs')], {
  encoding: 'utf8',
  windowsHide: true,
  timeout: 90000,
});
writeFileSync(join(out, 'electron.log'), `${run.stdout}\n${run.stderr}`);
const result = JSON.parse(readFileSync(join(out, 'electron.json'), 'utf8'));
assert.deepEqual(fingerprint(), hashes);
writeFileSync(
  join(out, 'result.json'),
  JSON.stringify({ ...result, hashes, qualification: 'NOT_RUN' }, null, 2),
);
console.log(JSON.stringify({ ...result, output: out }));
assert.equal(run.status, 0);
