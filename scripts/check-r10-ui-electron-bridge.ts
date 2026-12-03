import { build } from 'esbuild';
import { createHash } from 'node:crypto';
import { spawn } from 'node:child_process';
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { ProjectManager } from '../studio/project/project-manager.ts';
import { nativeRuntimeEvidenceSources } from './r10/native-runtime-sources.ts';

const base = resolve('artifacts/r10-ui-electron-bridge-v1');
mkdirSync(base, { recursive: true });
const out = mkdtempSync(join(base, 'run-'));
const project = new ProjectManager({
  templateRoot: resolve('templates'),
  storageDirectory: join(out, 'settings'),
  engineVersion: 'test',
}).createProject({
  parentDirectory: out,
  directoryName: 'project',
  name: 'UI IPC',
  preset: 'empty-2d',
  initializeGit: false,
});
cpSync('fixtures/r10/native-project', project.root, { recursive: true });
cpSync(
  'tests/fixtures/r10-ui-source/menu.ui.json',
  join(project.root, 'menu.ui.json'),
);
const paths = [
  ...nativeRuntimeEvidenceSources(),
  'scripts/check-r10-ui-electron-bridge.ts',
  'docs/testing/R10-UI-ELECTRON-BRIDGE-v1.json',
  'studio/electron/native-ui-command-bridge.ts',
  'studio/electron/preload.ts',
  'studio/electron/contracts.ts',
  'studio/electron/renderer/native-ui-command-port.ts',
  'studio/electron/renderer/native-ui-view.ts',
  'studio/electron/renderer/NativeUiDocumentPreview.tsx',
  'studio/electron/renderer/native-ui-document-preview.css',
  'studio/electron/renderer/Workbench.tsx',
  'studio/electron/renderer/native-ui-input.ts',
  'studio/electron/renderer/native-ui-surface.ts',
  'studio/electron/renderer/native-ui-viewport.ts',
  'studio/electron/renderer/native-ui-surface.css',
  'target/debug/ui-runtime.exe',
  'target/debug/game-runtime.exe',
];
const hash = (p: string) =>
  createHash('sha256').update(readFileSync(p)).digest('hex');
const inputs = Object.fromEntries(paths.map((p) => [resolve(p), hash(p)]));
const importPath = (p: string) => JSON.stringify(resolve(p));
const nodeBuild = {
  bundle: true,
  platform: 'node' as const,
  target: 'node22',
  external: ['electron'],
  packages: 'external' as const,
  logLevel: 'silent' as const,
};
await build({
  ...nodeBuild,
  entryPoints: ['studio/electron/preload.ts'],
  outfile: join(out, 'preload.cjs'),
  format: 'cjs',
});
await build({
  ...nodeBuild,
  entryPoints: ['studio/workspace/runtime-session-worker.ts'],
  outfile: join(out, 'native-session-worker/worker.js'),
  format: 'esm',
});
await build({
  bundle: true,
  platform: 'browser',
  outfile: join(out, 'renderer.js'),
  stdin: {
    resolveDir: process.cwd(),
    contents: `
import { NativeUiView } from ${importPath('studio/electron/renderer/native-ui-view.ts')};
import { nativeUiCommandPort } from ${importPath('studio/electron/renderer/native-ui-command-port.ts')};
import React from 'react';
import {createRoot} from 'react-dom/client';
import {NativeUiDocumentPreview} from ${importPath('studio/electron/renderer/NativeUiDocumentPreview.tsx')};
const root = document.getElementById('ui');
const api = window.aiGameStudio.workspace;
const project = ${JSON.stringify(project.root)};
let view; let events = [], errors = [], resets = 0;
let reactRoot;
window.uiTest = {
  async start() {
    const reply = await api.nativeUi(project, 'runtime.ui.open', {source:'menu.ui.json',viewport:[innerWidth,innerHeight]});
    if(!reply.ok) throw Error(reply.error.message);
    view = new NativeUiView(root,nativeUiCommandPort(api.nativeUi,project,reply.value.token),{
      deliver: (_event,reply) => events.push(reply), resetGameInput:()=>resets++, failed:e=>errors.push(String(e))
    });
    await view.start(); view.observeViewport();
    return {nodes: root.children.length, token:reply.value.token};
  },
  read() {return {events,errors,resets,work:view.work,nodes:root.children.length};},
  async close() {await view.dispose();await view.dispose();return this.read();},
  document(dirty=false,available=true) {
    reactRoot ??= createRoot(root);
    reactRoot.render(React.createElement(NativeUiDocumentPreview,{projectRoot:project,source:'menu.ui.json',dirty,available,onError:e=>errors.push(e)}));
  },
  unmount(){reactRoot.unmount();},
};
`,
  },
});
cpSync(
  'studio/electron/renderer/native-ui-surface.css',
  join(out, 'surface.css'),
);
writeFileSync(
  join(out, 'index.html'),
  '<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="surface.css"><link rel="stylesheet" href="renderer.css"><style>:root{--line:#29303a;--line-strong:#39424f;--muted:#728091;--text:#c9d1d9;--surface-2:#111721;--surface-3:#151c27;--accent:#49cddd;--faint:#465361;--danger:#f0737e}body{margin:0;background:#0c151d}#ui{width:100vw;height:100vh}</style><div id="ui" class="native-ui-surface"></div><script src="renderer.js"></script>',
);
await build({
  ...nodeBuild,
  format: 'esm',
  outfile: join(out, 'app/main.js'),
  stdin: {
    resolveDir: process.cwd(),
    contents: `
import {app,BrowserWindow,ipcMain} from 'electron';
import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
import {StudioCommandRegistry} from ${importPath('studio/workspace/studio-command-registry.ts')};
import {dispatchNativeUi} from ${importPath('studio/electron/native-ui-command-bridge.ts')};
import {commandResult} from ${importPath('studio/commands/command-result.ts')};
import {IPC_CHANNELS} from ${importPath('studio/electron/contracts.ts')};
const out=${JSON.stringify(out)},root=${JSON.stringify(project.root)};
const registry=new StudioCommandRegistry({projectRoot:root,kernelCliPath:${importPath('target/debug/kernelctl.exe')},worldRuntimePath:${importPath('target/debug/game-runtime.exe')},worldRuntimePath:${importPath('target/debug/game-runtime.exe')}});
let win,current=true,calls=0,snapshots=0; const rounds=[];
app.on('window-all-closed',()=>{});
const pause=()=>new Promise(r=>setTimeout(r,20));
ipcMain.handle(IPC_CHANNELS.workspaceNativeUi,(event,project,command,input)=>commandResult(()=>{
  assert.equal(event.sender,win.webContents);calls++;
  return dispatchNativeUi(registry,root,project,command,input,()=>current);
}));
// The production preload subscribes before its reset snapshot. Exercise the
// actual publication/watch/ack contract as well as request/reply IPC.
registry.onNativeUiPublication(value=>{
  if(win && !win.isDestroyed())win.webContents.send(IPC_CHANNELS.workspaceNativeUiState,{projectRoot:root,value});
});
ipcMain.handle(IPC_CHANNELS.workspaceNativeUiWatch,(event,project,token,active)=>commandResult(()=>{
  assert.equal(event.sender,win.webContents);assert.equal(project,root);assert.equal(typeof active,'boolean');
  registry.watchNativeUi(token,active);return {watching:active};
}));
ipcMain.handle(IPC_CHANNELS.workspaceNativeUiAck,(event,project,token,sequence)=>commandResult(()=>{
  assert.equal(event.sender,win.webContents);assert.equal(project,root);
  registry.ackNativeUi(token,sequence);return {acknowledged:true};
}));
app.whenReady().then(async()=>{
let error;
try {
  await registry.executeAsync('runtime.start',{ticks:1,continuous:false});
  const original=registry.snapshot.bind(registry);
  registry.snapshot=()=>{snapshots++;throw Error('Unexpected workspace snapshot');};
  for(const [width,height] of [[960,640],[1280,720],[1920,1080]]) {
    win=new BrowserWindow({show:false,frame:false,width,height,webPreferences:{preload:out+'/preload.cjs',contextIsolation:true,nodeIntegration:false}});
    win.setContentSize(width,height);await win.loadFile(out+'/index.html');
    const opened=await win.webContents.executeJavaScript('window.uiTest.start()');assert.equal(opened.nodes,4);
    win.webContents.sendInputEvent({type:'mouseDown',x:180,y:210,button:'left',clickCount:1});
    win.webContents.sendInputEvent({type:'mouseUp',x:180,y:210,button:'left',clickCount:1});
    let state;
    for(let i=0;i<100;i++){state=await win.webContents.executeJavaScript('window.uiTest.read()');if(state.events.some(e=>e.routed.activated==='menu:start'))break;await pause();}
    assert(state.events.some(e=>e.routed.activated==='menu:start'));assert.deepEqual(state.errors,[]);
    writeFileSync(out+'/ui-'+width+'.png',(await win.webContents.capturePage()).toPNG());
    const closed=await win.webContents.executeJavaScript('window.uiTest.close()');assert.equal(closed.nodes,0);assert.equal(closed.work.closed,true);
    const afterClose=calls;
    await win.webContents.executeJavaScript("document.getElementById('ui').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}))");
    await pause();assert.equal(calls,afterClose);
    await win.webContents.executeJavaScript('window.uiTest.document()');await pause();
    await win.webContents.executeJavaScript("document.querySelector('.native-ui-document-toolbar button').click()");
    let ready=false;
    for(let i=0;i<100;i++){ready=await win.webContents.executeJavaScript("document.querySelector('output')?.textContent==='预览已就绪'");if(ready)break;await pause();}
    assert(ready,'Document preview did not become ready');
    const point=await win.webContents.executeJavaScript("(()=>{const r=Array.from(document.querySelectorAll('[data-ui-id]')).find(e=>e.dataset.uiId==='menu:start').getBoundingClientRect();return {x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2)}})()");
    win.webContents.sendInputEvent({type:'mouseDown',...point,button:'left',clickCount:1});
    win.webContents.sendInputEvent({type:'mouseUp',...point,button:'left',clickCount:1});
    let activated=false;
    for(let i=0;i<100;i++){activated=await win.webContents.executeJavaScript("document.querySelector('output')?.textContent==='已激活：menu:start'");if(activated)break;await pause();}
    assert(activated);await win.webContents.executeJavaScript("new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))");writeFileSync(out+'/document-'+width+'.png',(await win.webContents.capturePage()).toPNG());
    await win.webContents.executeJavaScript('window.uiTest.document(true)');await pause();
    assert(await win.webContents.executeJavaScript("document.querySelector('.native-ui-document-toolbar button').disabled && !document.querySelector('[data-ui-id]')"));
    await win.webContents.executeJavaScript('window.uiTest.unmount()');await pause();
    rounds.push({width,height,state,closed,calls,documentPreview:{activated,dirtyCleared:true}});win.destroy();win=undefined;
  }
  assert.equal(snapshots,0);registry.snapshot=original;
} catch(e){error=String(e?.stack??e);}
finally {current=false;await registry.executeNativeUi('runtime.ui.close',{token:'already-closed'}).catch(()=>{});registry.dispose();win?.destroy();}
writeFileSync(out+'/capture.json',JSON.stringify({status:error?'FAIL':'PASS',error,rounds,snapshots,calls},null,2));
app.exit(error?1:0);
});
`,
  },
});
const generatedPaths = [
  'preload.cjs',
  'renderer.js',
  'renderer.css',
  'surface.css',
  'index.html',
  'app/main.js',
  'native-session-worker/worker.js',
  'project/menu.ui.json',
].map((p) => join(out, p));
const generated = Object.fromEntries(generatedPaths.map((p) => [p, hash(p)]));
writeFileSync(
  join(out, 'inputs.json'),
  JSON.stringify({ inputs, generated }, null, 2),
);
const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;
let logs = '';
const exitCode = await new Promise<number | null>((done, reject) => {
  const child = spawn(
    resolve('node_modules/electron/dist/electron.exe'),
    [join(out, 'app/main.js')],
    { env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] },
  );
  child.stdout.on('data', (b) => {
    logs += b;
  });
  child.stderr.on('data', (b) => {
    logs += b;
  });
  const timer = setTimeout(() => child.kill(), 60000);
  child.on('error', reject);
  child.on('close', (code) => {
    clearTimeout(timer);
    done(code);
  });
});
writeFileSync(join(out, 'electron.log'), logs);
let error: string | undefined;
try {
  if (exitCode !== 0)
    throw Error('Electron exit ' + exitCode + ': ' + logs.slice(-1500));
  const report = JSON.parse(readFileSync(join(out, 'capture.json'), 'utf8'));
  if (report.status !== 'PASS' || report.rounds.length !== 3)
    throw Error(JSON.stringify(report));
  for (const [p, h] of Object.entries({ ...inputs, ...generated }))
    if (hash(p) !== h) throw Error('Source changed: ' + p);
} catch (e) {
  error = String(e);
}
writeFileSync(
  join(out, 'result.json'),
  JSON.stringify(
    {
      status: error ? 'FAIL' : 'PASS',
      error,
      workbenchIntegration: false,
      playerIntegration: false,
      physicalOsInput: false,
    },
    null,
    2,
  ),
);
console.log(JSON.stringify({ status: error ? 'FAIL' : 'PASS', out, error }));
if (error) process.exitCode = 1;
