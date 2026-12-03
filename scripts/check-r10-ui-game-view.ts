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

const base = resolve('artifacts/r10-ui-game-view-v1');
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
const manifestPath = join(project.root, 'scripts/runtime.json');
const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
writeFileSync(
  manifestPath,
  JSON.stringify({
    ...manifest,
    ui: { version: 'native-ui-catalog/3', source: 'ui-catalog.json' },
  }),
);
writeFileSync(
  join(project.root, 'ui-catalog.json'),
  JSON.stringify({
    version: 'native-ui-catalog/3',
    entry: 'ui:menu',
    documents: [{ id: 'ui:menu', source: 'menu.ui.json', bindings: [] }],
  }),
);
const stateKey = { object: 'fixture:actor', component: 'instance:ui' };
const stateScene = JSON.parse(
  readFileSync(join(project.root, 'scenes/main.game.json'), 'utf8'),
);
stateScene.objects[0].components.push({
  id: stateKey.component,
  type: 'ui:state',
  enabled: true,
  data: {
    schemaVersion: 'native-ui-state/1',
    text: '脚本初始',
    visible: true,
    enabled: true,
  },
});
writeFileSync(
  join(project.root, 'scenes/ui-state.game.json'),
  JSON.stringify(stateScene),
);
writeFileSync(
  join(project.root, 'scripts/ui-state.ts'),
  "export const movement={onFixedUpdate(ctx){if(ctx.tick<2)ctx.writeField('fixture:actor','instance:ui','/text','脚本界面 · 第'+ctx.tick+'帧')}};",
);
writeFileSync(
  join(project.root, 'scripts/ui-state-runtime.json'),
  JSON.stringify({
    ...manifest,
    version: 'game-project/5',
    builtin_components: [],
    prefabs: [],
    scene: 'scenes/ui-state.game.json',
    modules: [{ id: 'fixture:movement', source: 'scripts/ui-state.ts' }],
    systems: manifest.systems.map((system: Record<string, unknown>) => ({
      ...system,
      writable: [stateKey],
    })),
    ui: { version: 'native-ui-catalog/4', source: 'ui-state-catalog.json' },
  }),
);
writeFileSync(
  join(project.root, 'ui-state-catalog.json'),
  JSON.stringify({
    version: 'native-ui-catalog/4',
    entry: 'ui:menu',
    documents: [
      {
        id: 'ui:menu',
        source: 'menu.ui.json',
        bindings: [],
        stateBindings: [
          { node: 'menu:title', key: stateKey, maxTextBytes: 128 },
        ],
      },
    ],
  }),
);
writeFileSync(
  join(project.root, 'scripts/scenes.json'),
  JSON.stringify({
    version: 'native-scene-catalog/1',
    scenes: { 'scene:state': { manifest: 'scripts/ui-state-runtime.json' } },
  }),
);
const paths = [
  ...nativeRuntimeEvidenceSources(),
  'scripts/check-r10-ui-game-view.ts',
  'scripts/r10/native-mcp-client.ts',
  'studio/server/engine-mcp-server.ts',
  'studio/server/native-runtime-bridge-client.ts',
  'studio/electron/runtime-broker-http.ts',
  'studio/electron/asset-broker-http.ts',
  'studio/commands/native-live-tools.ts',
  'docs/testing/R10-UI-STATE-PROJECTION-v1.json',
  'docs/testing/R10-UI-PUBLICATION-v1.json',
  'studio/presentation/native-ui-publication.ts',
  'studio/runtime-host/native-ui-host.ts',
  'studio/runtime-host/native-ui-session-owner.ts',
  'studio/commands/native-ui-commands.ts',
  'studio/contracts/native-ui-protocol.ts',
  'docs/testing/R10-UI-GAME-VIEW-v1.json',
  'docs/testing/R10-NATIVE-UI-ELECTRON-STATE-v1.json',
  'schemas/native-ui-state-component.json',
  'studio/electron/native-ui-command-bridge.ts',
  'studio/electron/preload.ts',
  'studio/electron/contracts.ts',
  'studio/electron/renderer/native-ui-command-port.ts',
  'studio/electron/renderer/NativeGameUi.tsx',
  'studio/electron/renderer/native-ui-game-input.ts',
  'studio/electron/renderer/native-game-ui.css',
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
import {NativeGameUi} from ${importPath('studio/electron/renderer/NativeGameUi.tsx')};
import React from 'react';
import {createRoot} from 'react-dom/client';
import {NativeUiDocumentPreview} from ${importPath('studio/electron/renderer/NativeUiDocumentPreview.tsx')};
const root = document.getElementById('ui');
const api = window.aiGameStudio.workspace;
const project = ${JSON.stringify(project.root)};
let view; let events = [], errors = [], resets = 0;
let reactRoot;let gameInputs=[], ownership=[]; const own=v=>ownership.push(v);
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
  async ordering() {
    const source=await api.nativeUi(project,'runtime.ui.open',{source:'menu.ui.json',viewport:[innerWidth,innerHeight]});
    const snapshot=await api.nativeUi(project,'runtime.ui.snapshot',{token:source.value.token});
    const nodes=snapshot.value.nodes;const temp=document.createElement('div');document.body.append(temp);
    let publish,unsubscribed=0;
    const n=id=>nodes.find(n=>n.id===id);
    const publication=(sequence,node,focus=null)=>({version:'native-ui-publication/1',token:'view:test',sequence,updates:[{sequence,node}],focus});
    const fake=new NativeUiView(temp,{
      subscribe:async cb=>{publish=cb;publish(publication(1,{...n('menu:title'),text:'old buffered'}));return ()=>{unsubscribed++;};},
      snapshot:async()=>({...snapshot.value,sequence:2}),
      input:async()=>({sequence:50,routed:{consumed:false,activated:null},focus:null}),
      resize:async()=>({sequence:30,changed:true,nodes:nodes.map(node=>({...node,text:node.id==='menu:title'?'layout current':node.text})),focus:null}),
      scroll:async()=>({changed:false}),close:async()=>{}
    },{deliver:()=>{},resetGameInput:()=>{},failed:e=>{throw e;}});
    await fake.start();
    const title=()=>Array.from(temp.children).find(e=>e.dataset.uiId==='menu:title');
    if(title().textContent==='old buffered')throw Error('startup snapshot lost');
    publish(publication(20,{...n('menu:start'),text:'newer button'}));
    publish(publication(10,{...n('menu:title'),text:'independent label'},'menu:start'));
    if(title().textContent!=='independent label'||temp.querySelector('[data-ui-focused]'))throw Error('per-node/focus ordering');
    await fake.resize([innerWidth,innerHeight]);
    publish(publication(22,{...n('menu:title'),text:'stale'}));
    if(title().textContent!=='layout current')throw Error('stale patch overwrote layout');
    await fake.dispose();publish(publication(40,{...n('menu:title'),text:'after close'}));
    if(temp.children.length||unsubscribed!==1)throw Error('publication revived closed view');temp.remove();
    await api.nativeUi(project,'runtime.ui.close',{token:source.value.token});return true;
  },
  async patch() {
    const old=Array.from(root.children),before=view.work.surface;
    const changed=await view.updateState('menu:title',{text:'动态界面 · 已更新'});
    const local=view.work.surface;
    if(changed.nodes.length!==1 || changed.visited!==1 || local.updated!==before.updated+1 || local.created!==before.created || !old.every((e,i)=>root.children[i]===e))throw Error('non-local patch');
    const noop=await view.updateState('menu:title',{text:'动态界面 · 已更新'});
    if(noop.nodes.length || view.work.surface.updated!==local.updated)throw Error('noop repainted');
    const hidden=await view.updateState('menu:panel',{visible:false});
    if(hidden.nodes.length!==4 || hidden.focus!==null || !Array.from(root.children).every(e=>e.style.visibility==='hidden'))throw Error('subtree hide');
    await view.updateState('menu:panel',{visible:true});
    if(!old.every((e,i)=>root.children[i]===e))throw Error('recreated subtree');
    if(Array.from(root.children).find(e=>e.dataset.uiId==='menu:title')?.textContent!=='动态界面 · 已更新')throw Error('lost patched text');
    await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
    
    return {before,local,after:view.work.surface};
  },
  async close() {await view.dispose();await view.dispose();return this.read();},
  document(dirty=false,available=true) {
    reactRoot ??= createRoot(root);
    reactRoot.render(React.createElement(NativeUiDocumentPreview,{projectRoot:project,source:'menu.ui.json',dirty,available,onError:e=>errors.push(e)}));
  },
  unmount(){reactRoot.unmount();reactRoot=undefined;},
  game(){ reactRoot=createRoot(root);reactRoot.render(React.createElement(NativeGameUi,{projectRoot:project,onOwnership:own,onKey:(code,pressed)=>gameInputs.push({code,pressed}),onClick:point=>gameInputs.push({point}),onError:e=>errors.push(e)})); },
  gameState(){return {gameInputs,ownership,errors,state:document.querySelector('[data-game-ui]')?.dataset.gameUi};},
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
import {createServer} from 'node:http';
import {randomUUID} from 'node:crypto';
import {handleRuntimeBrokerRequest} from ${importPath('studio/electron/runtime-broker-http.ts')};
import {nativeMcpClient} from ${importPath('scripts/r10/native-mcp-client.ts')};
import {StudioCommandRegistry} from ${importPath('studio/workspace/studio-command-registry.ts')};
import {dispatchNativeUi} from ${importPath('studio/electron/native-ui-command-bridge.ts')};
import {commandResult} from ${importPath('studio/commands/command-result.ts')};
import {IPC_CHANNELS} from ${importPath('studio/electron/contracts.ts')};
const out=${JSON.stringify(out)},root=${JSON.stringify(project.root)};
const registry=new StudioCommandRegistry({projectRoot:root,kernelCliPath:${importPath('target/debug/kernelctl.exe')},worldRuntimePath:${importPath('target/debug/game-runtime.exe')},worldRuntimePath:${importPath('target/debug/game-runtime.exe')}});
const bridgeToken=randomUUID();
const bridgeServer=createServer((req,res)=>{void handleRuntimeBrokerRequest({token:bridgeToken,activeRoot:()=>root,owner:()=>registry},req,res);});
await new Promise(r=>bridgeServer.listen(0,'127.0.0.1',r));
const mcp=nativeMcpClient(root,{url:'http://127.0.0.1:'+bridgeServer.address().port+'/v1/asset-tools',token:bridgeToken},${JSON.stringify(process.execPath)});
let win,current=true,calls=0,snapshots=0,scriptState; const rounds=[];
app.on('window-all-closed',()=>{});
registry.onNativeUiPublication(value=>{if(win&&!win.isDestroyed())win.webContents.send(IPC_CHANNELS.workspaceNativeUiState,{projectRoot:root,value});});
ipcMain.handle(IPC_CHANNELS.workspaceNativeUiWatch,(event,project,token,active)=>commandResult(()=>{assert.equal(event.sender,win.webContents);assert.equal(project,root);registry.watchNativeUi(token,active);return {}; }));
ipcMain.handle(IPC_CHANNELS.workspaceNativeUiAck,(event,project,token,sequence)=>commandResult(()=>{assert.equal(event.sender,win.webContents);assert.equal(project,root);registry.ackNativeUi(token,sequence);return {}; }));
const pause=()=>new Promise(r=>setTimeout(r,20));
ipcMain.handle(IPC_CHANNELS.workspaceNativeUi,(event,project,command,input)=>commandResult(()=>{
  assert.equal(event.sender,win.webContents);calls++;
  return dispatchNativeUi(registry,root,project,command,input,()=>current);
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
    const patch=await win.webContents.executeJavaScript('window.uiTest.patch()');
    writeFileSync(out+'/ui-'+width+'.png',(await win.webContents.capturePage()).toPNG());
    const closed=await win.webContents.executeJavaScript('window.uiTest.close()');assert.equal(closed.nodes,0);assert.equal(closed.work.closed,true);
    assert(await win.webContents.executeJavaScript('window.uiTest.ordering()'));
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
    await win.webContents.executeJavaScript('window.uiTest.game()');
    let game;
    for(let i=0;i<100;i++){game=await win.webContents.executeJavaScript('window.uiTest.gameState()');if(game.state==='ready')break;await pause();}
    assert.equal(game.state,'ready');assert.deepEqual(game.errors,[]);
    const liveUi=await mcp.call('runtime.ui.current',{});
    assert.equal(liveUi.token,(await registry.executeNativeUi('runtime.ui.current',{})).token);
    assert.equal((await mcp.call('runtime.read_state',{})).sessionId,(await registry.executeNativeLive('runtime.read_state')).sessionId);
    for(let i=0;i<20;i++)await mcp.call('runtime.ui.patch',{token:liveUi.token,node:'menu:title',fields:{text:'外部更新 '+i}});
    let updated=false;
    for(let i=0;i<100;i++){updated=await win.webContents.executeJavaScript("Array.from(document.querySelectorAll('[data-ui-id]')).find(e=>e.dataset.uiId==='menu:title')?.textContent==='外部更新 19'");if(updated)break;await pause();}
    assert(updated,'External UI patch was not published to mounted Game view');

    win.webContents.sendInputEvent({type:'mouseDown',x:180,y:210,button:'left',clickCount:1});
    win.webContents.sendInputEvent({type:'mouseUp',x:180,y:210,button:'left',clickCount:1});
    win.webContents.sendInputEvent({type:'keyDown',keyCode:'W'});
    win.webContents.sendInputEvent({type:'keyDown',keyCode:'W',isAutoRepeat:true});
    win.webContents.sendInputEvent({type:'keyUp',keyCode:'W'});
    await pause();await pause();
    game=await win.webContents.executeJavaScript('window.uiTest.gameState()');
    assert.deepEqual(game.gameInputs,[{code:'KeyW',pressed:true},{code:'KeyW',pressed:false}]);
    win.webContents.sendInputEvent({type:'mouseDown',x:width-10,y:height-10,button:'left',clickCount:1});
    win.webContents.sendInputEvent({type:'mouseUp',x:width-10,y:height-10,button:'left',clickCount:1});
    for(let i=0;i<100;i++){game=await win.webContents.executeJavaScript('window.uiTest.gameState()');if(game.gameInputs.length===3)break;await pause();}
    assert.equal(game.gameInputs.length,3);assert.deepEqual(game.gameInputs[2].point,[width-10,height-10]);
    win.webContents.sendInputEvent({type:'keyDown',keyCode:'W'});await pause();
    await win.webContents.executeJavaScript("new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))");
    writeFileSync(out+'/game-'+width+'.png',(await win.webContents.capturePage()).toPNG());
    await win.webContents.executeJavaScript('window.uiTest.unmount()');await pause();
    game=await win.webContents.executeJavaScript('window.uiTest.gameState()');
    assert.deepEqual(game.gameInputs.slice(-2),[{code:'KeyW',pressed:true},{code:'KeyW',pressed:false}]);
    assert.deepEqual(game.ownership,[true,false]);assert.deepEqual(game.errors,[]);
    rounds.push({width,height,state,patch,closed,calls,documentPreview:{activated,dirtyCleared:true},game});win.destroy();win=undefined;
  }
  const state=await mcp.call('runtime.read_state',{});
  await mcp.call('runtime.switch_scene',{sceneId:'scene:state',sessionId:state.sessionId,generation:state.generation,expectedTick:state.tick});
  win=new BrowserWindow({show:false,frame:false,width:1280,height:720,webPreferences:{preload:out+'/preload.cjs',contextIsolation:true,nodeIntegration:false}});
  win.setContentSize(1280,720);await win.loadFile(out+'/index.html');
  await win.webContents.executeJavaScript('window.uiTest.game()');
  const title="Array.from(document.querySelectorAll('[data-ui-id]')).find(e=>e.dataset.uiId==='menu:title')?.textContent";
  for(let i=0;i<100;i++){if(await win.webContents.executeJavaScript(title)==='脚本初始')break;await pause();}
  assert.equal(await win.webContents.executeJavaScript(title),'脚本初始');
  await win.webContents.executeJavaScript("window.scriptNodes=Array.from(document.querySelectorAll('[data-ui-id]'));true");
  for(const expected of ['脚本界面 · 第0帧','脚本界面 · 第1帧']) {
    await mcp.call('runtime.step_tick',{});
    for(let i=0;i<100;i++){if(await win.webContents.executeJavaScript(title)===expected)break;await pause();}
    assert.equal(await win.webContents.executeJavaScript(title),expected);
    assert(await win.webContents.executeJavaScript("window.scriptNodes.every(e=>Array.from(document.querySelectorAll('[data-ui-id]')).includes(e))"));
  }
  const stable=await mcp.call('runtime.read_state',{});
  await mcp.call('runtime.advance_ticks',{ticks:8,sessionId:stable.sessionId,generation:stable.generation,expectedTick:stable.tick});
  assert.equal(await win.webContents.executeJavaScript(title),'脚本界面 · 第1帧');
  await win.webContents.executeJavaScript("new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))");
  writeFileSync(out+'/script-state.png',(await win.webContents.capturePage()).toPNG());
  await win.webContents.executeJavaScript('window.uiTest.unmount()');await pause();
  await win.webContents.executeJavaScript('window.uiTest.game()');
  for(let i=0;i<100;i++){if(await win.webContents.executeJavaScript(title)==='脚本界面 · 第1帧')break;await pause();}
  assert.equal(await win.webContents.executeJavaScript(title),'脚本界面 · 第1帧');
  scriptState={initial:true,committedTicks:2,nodesPreserved:true,idleTicks:8,reopenedLatest:true,game:await win.webContents.executeJavaScript('window.uiTest.gameState()')};
  assert.deepEqual(scriptState.game.errors,[]);
  await win.webContents.executeJavaScript('window.uiTest.unmount()');await pause();
  assert.equal(snapshots,0);registry.snapshot=original;
} catch(e){error=String(e?.stack??e);}
finally {await mcp.close();bridgeServer.closeAllConnections();await new Promise(r=>bridgeServer.close(r));current=false;await registry.executeNativeUi('runtime.ui.close',{token:'already-closed'}).catch(()=>{});registry.dispose();win?.destroy();}
writeFileSync(out+'/capture.json',JSON.stringify({status:error?'FAIL':'PASS',error,rounds,scriptState,snapshots,calls},null,2));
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
  'project/ui-catalog.json',
  'project/scripts/runtime.json',
  'project/scripts/ui-state-runtime.json',
  'project/scripts/ui-state.ts',
  'project/scripts/scenes.json',
  'project/scenes/ui-state.game.json',
  'project/ui-state-catalog.json',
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
  if (
    report.status !== 'PASS' ||
    report.rounds.length !== 3 ||
    report.scriptState?.reopenedLatest !== true
  )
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
