import assert from 'node:assert/strict';
import { build } from 'esbuild';
import electron from 'electron';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';

const base = resolve('artifacts/r10-electron-runtime-publication-v1');
mkdirSync(base, { recursive: true });
const out = mkdtempSync(join(base, 'run-'));
const streamPath = resolve(process.argv[2]!);
const sources = [
  streamPath,
  'scripts/check-r10-electron-runtime-publication.ts',
  'studio/electron/main.ts',
  'studio/electron/preload.ts',
  'studio/electron/contracts.ts',
  'studio/electron/renderer/Workbench.tsx',
  'studio/workspace/native-runtime-publication.ts',
  'studio/workspace/runtime-publication-subscription.ts',
  'studio/electron/runtime-publication-bridge-demand.ts',
  'docs/testing/R10-ELECTRON-RUNTIME-PUBLICATION-v1.json',
];
const fingerprint = () =>
  Object.fromEntries(
    sources.map((p) => [
      p,
      createHash('sha256').update(readFileSync(p)).digest('hex'),
    ]),
  );
const hashes = fingerprint();
const importPath = (p: string) =>
  JSON.stringify(resolve(p).replaceAll('\\', '/'));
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
import {subscribeRuntimePublications} from ${importPath('studio/workspace/runtime-publication-subscription.ts')};
const api=window.aiGameStudio.workspace;
const delay=()=>new Promise(r=>setTimeout(r,10));
const assert=(condition,message)=>{if(!condition)throw Error(message);};
let seen=0,reused=0,current,previousPayload;
window.run=async()=>{try{
const unsubscribe=subscribeRuntimePublications(api.onRuntimePublication,async()=>{const r=await api.refreshRuntimePublication();assert(r.ok,'refresh failed');},state=>{
  seen++;current=state;
  if(previousPayload===state.renderSnapshot?.payload)reused++;
  previousPayload=state.renderSnapshot?.payload;
});
for(let i=0;i<100&&!current;i++)await delay();assert(current,'missing initial state');
for(let i=0;i<387;i++){const r=await api.runtimeInput({action:'test:next',value:i,source:'automation'});assert(r.ok,'input failed');}
for(let i=0;i<100&&current.nativeInput?.queued!==128;i++)await delay();
assert(current.nativeInput.queued===128,'audit mismatch');assert(current.renderSnapshot.payload.drawables.length===512,'lost world');
assert(reused>=380,'payload was repeatedly replaced');
const before=seen;unsubscribe();await api.refreshRuntimePublication();await delay();assert(seen===before,'listener leaked');
window.result={status:'PASS',seen,reused,queued:current.nativeInput.queued,drawables:current.renderSnapshot.payload.drawables.length};
}catch(e){window.result={status:'FAIL',error:String(e),stack:e.stack};}};window.run();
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
  '<!doctype html><html><body><script type="module" src="./renderer.js"></script></body></html>',
);
writeFileSync(
  join(out, 'main.ts'),
  `
import {app,BrowserWindow,ipcMain} from 'electron';
import fs from 'node:fs';
import {IPC_CHANNELS} from ${importPath('studio/electron/contracts.ts')};
import {applyRuntimePublication} from ${importPath('studio/workspace/native-runtime-publication.ts')};
const stream=JSON.parse(fs.readFileSync(${JSON.stringify(streamPath)},'utf8'));
let current=applyRuntimePublication(undefined,stream[0]),index=0,refreshes=0,reuseMessages=0,dropped=0;
app.setPath('userData',${JSON.stringify(join(out, 'user-data'))});
app.whenReady().then(async()=>{const w=new BrowserWindow({show:false,webPreferences:{preload:${JSON.stringify(join(out, 'preload.cjs'))},contextIsolation:true,sandbox:true}});
ipcMain.handle(IPC_CHANNELS.workspaceRuntimeBridgeWatch,(_event,active)=>{if(typeof active!=='boolean')throw Error('invalid bridge demand');return {ok:true,value:undefined};});
ipcMain.handle(IPC_CHANNELS.workspaceRuntimeRefresh,()=>{refreshes++;const {renderSnapshot,...runtime}=current;w.webContents.send(IPC_CHANNELS.workspaceRuntimeState,{version:'runtime-publication/1',runtime,render:{kind:'replace',snapshot:renderSnapshot}});return {ok:true,value:undefined};});
ipcMain.handle(IPC_CHANNELS.workspaceRuntimeInput,()=>{const update=stream[index++];if(update){current=applyRuntimePublication(current,update);if(update.render.kind==='reuse'){if('payload' in update.render.snapshot)throw Error('payload sent');reuseMessages++;}if(index===30){dropped++;}else w.webContents.send(IPC_CHANNELS.workspaceRuntimeState,update);}return {ok:true,value:{tick:1,action:'test:next',value:0,source:'automation'}};});
try{await w.loadFile(${JSON.stringify(join(out, 'index.html'))});let result;for(let i=0;i<1000;i++){result=await w.webContents.executeJavaScript('window.result');if(result)break;await new Promise(r=>setTimeout(r,10));}if(!result)throw Error('timeout');
result={...result,refreshes,reuseMessages,dropped};fs.writeFileSync(${JSON.stringify(join(out, 'electron.json'))},JSON.stringify(result));w.destroy();app.exit(result.status==='PASS'&&refreshes>=3&&reuseMessages===384&&dropped===1?0:1);
}catch(e){console.error(e);w.destroy();app.exit(1);}});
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
  timeout: 60000,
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
