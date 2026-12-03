import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import {
  existsSync,
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { build } from 'esbuild';
import { verifiedRustRegression } from '../r10/architecture-rust-regression.ts';
import { hashFile, runEngineGate } from './evidence.ts';

const dpi = Number(process.argv[2] ?? 1);
assert([1, 1.5, 2].includes(dpi));
const rust = verifiedRustRegression();
const uiBaselinePath =
  process.argv[3] ?? 'artifacts/engine-functional/R16/ui-session-v2/run-M8H8YY/result.json';
const uiBaseline = JSON.parse(readFileSync(uiBaselinePath, 'utf8'));
assert.equal(
  hashFile('target/debug/ui-runtime-v2.exe'),
  uiBaseline.cases[0].details.processBinary.sha256,
);
for (const [path, hash] of Object.entries(uiBaseline.hashes))
  if (
    path.replaceAll('\\', '/').startsWith('crates/ui/') ||
    [
      'Cargo.toml',
      'Cargo.lock',
      'rust-toolchain.toml',
      '.cargo/config.toml',
    ].includes(path)
  )
    assert.equal(hashFile(path), hash, path);

mkdirSync('artifacts/engine-functional/r16-ui2-input-journey', {
  recursive: true,
});
const out = mkdtempSync(
  resolve('artifacts/engine-functional/r16-ui2-input-journey/run-'),
);
const root = join(out, 'project');
cpSync(
  process.argv[4] ?? 'artifacts/engine-functional/r16-project10-ui-delivery/run-frh8KF/neutral-ui-audio',
  root,
  { recursive: true },
);
writeFileSync(
  join(root, 'scripts/ui-audio.ts'),
  "import {defineSystem} from '@aigame/sdk';export const update=defineSystem({onFixedUpdate(ctx){const object='fixture:row-000',component='instance:ui';if(ctx.tick===0)ctx.writeField(object,component,'/text','触发0');for(const event of ctx.inputEvents()){if(event.action!=='ui:activate')continue;const value=event.value;if(value===1){const before=String(ctx.readField(object,component,'/text'));ctx.writeField(object,component,'/text','触发'+((Number(before.slice(2))||0)+1));}else if(value===2||value===3)ctx.writeField(object,component,'/visible',value===3);else if(value===4||value===5)ctx.writeField(object,component,'/enabled',value===5);}}});\n",
);
const path = (s: string) => JSON.stringify(resolve(s));
const hashes = new Set<string>([
  'scripts/engine/check-r16-ui2-input-journey.ts',
  'scripts/engine/evidence.ts',
  'package-lock.json',
  'third-party/ai-game-sans-sc/AIGameSansSC.ttf',
  rust.report,
  uiBaselinePath,
  ...Object.keys(rust.binaries),
  'target/debug/ui-runtime-v2.exe',
]);
const files: string[] = [];
async function bundle(options: Parameters<typeof build>[0]) {
  const result = await build({
    ...options,
    metafile: true,
    bundle: true,
    logLevel: 'silent',
  });
  for (const p of Object.keys(result.metafile!.inputs))
    if (!p.startsWith('<')) hashes.add(p);
  files.push(options.outfile!);
}
await bundle({
  entryPoints: ['studio/electron/preload.ts'],
  outfile: join(out, 'preload.cjs'),
  platform: 'node',
  format: 'cjs',
  packages: 'external',
  external: ['electron'],
});
await bundle({
  entryPoints: ['studio/workspace/runtime-session-worker.ts'],
  outfile: join(out, 'native-session-worker/worker.js'),
  platform: 'node',
  format: 'esm',
  packages: 'external',
});
await bundle({
  outfile: join(out, 'renderer.js'),
  platform: 'browser',
  stdin: {
    resolveDir: process.cwd(),
    contents: `
import React from 'react';import {createRoot} from 'react-dom/client';
import {NativeUiViewV2} from ${path('studio/electron/renderer/native-ui-view-v2.ts')};
import {NativeGameUi} from ${path('studio/electron/renderer/NativeGameUi.tsx')};
const api=window.aiGameStudio.workspace,project=${JSON.stringify(root)},mount=document.getElementById('ui');
const errors=[],keys=[],clicks=[],owners=[];let reactRoot,activeView;const originalStart=NativeUiViewV2.prototype.start;NativeUiViewV2.prototype.start=function(){activeView=this;return originalStart.call(this);};
const callbacks={onOwnership:active=>owners.push(active),onKey:(...a)=>keys.push(a),onClick:p=>clicks.push(p),onError:e=>errors.push(e)};
const node=id=>document.querySelector('[data-ui-id="'+id+'"]');
const point=id=>{const r=node(id).getBoundingClientRect();return{x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2)};};
const ink=id=>{const canvas=node(id)?.querySelector('canvas');if(!canvas)return 0;const a=canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height).data;return a.filter((v,i)=>i%4===3&&v>0).length;};
window.probe={
 rows(){return Array.from(document.querySelectorAll('[data-ui-id^="row-"]')).map(e=>({id:e.dataset.uiId,disabled:e.getAttribute('aria-disabled'),display:getComputedStyle(e).display,rect:JSON.parse(JSON.stringify(e.getBoundingClientRect()))}));},
 cancel(){document.querySelector('[data-game-ui]').dispatchEvent(new PointerEvent('pointercancel',{bubbles:true,isPrimary:true,pointerId:1}));},
 blur(){window.dispatchEvent(new Event('blur'));},
 resize(width,height){mount.style.width=width+'px';mount.style.height=height+'px';},
 title(){return node('title')?.getAttribute('aria-label');},
 game(){reactRoot??=createRoot(mount);reactRoot.render(React.createElement(NativeGameUi,{projectRoot:project,...callbacks}));},
 state(){return{ready:document.querySelector('[data-game-ui]')?.dataset.gameUi,nodes:document.querySelectorAll('[data-ui-id]').length,text:node('row-000')?.getAttribute('aria-label'),focus:document.querySelector('[data-ui-focused]')?.dataset.uiId??null,errors,keys,clicks,owners,work:activeView?.work,dpi:devicePixelRatio,viewport:[innerWidth,innerHeight],uiViewport:[mount.clientWidth,mount.clientHeight],fonts:document.fonts.size,point:node('row-000')?point('row-000'):null,ink:ink('row-000')};},
 pixels(){const e=document.querySelector('.native-ui2-image').parentElement.querySelector('canvas');const c=e.getContext('2d');return [[.25,.25],[.75,.25],[.25,.75],[.75,.75]].map(([x,y])=>Array.from(c.getImageData(Math.floor(e.width*x),Math.floor(e.height*y),1,1).data));},
 async unmount(){reactRoot.unmount();reactRoot=undefined;await new Promise(r=>setTimeout(r,50));return this.state();}
};
`,
  },
});
writeFileSync(
  join(out, 'index.html'),
  '<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="renderer.css"><style>:root{--line:#29303a;--line-strong:#39424f;--muted:#728091;--text:#c9d1d9;--surface-2:#111721;--surface-3:#151c27;--accent:#49cddd;--faint:#465361;--danger:#f0737e}body{margin:0;background:#0c151d}#ui{position:relative;width:1280px;height:720px}</style><div id="ui"></div><script src="renderer.js"></script>',
);
files.push(join(out, 'index.html'), join(out, 'renderer.css'));
const main = join(out, 'control/main.mjs');
await bundle({
  outfile: main,
  platform: 'node',
  format: 'esm',
  packages: 'external',
  external: ['electron'],
  stdin: {
    resolveDir: process.cwd(),
    contents: `
import assert from 'node:assert/strict';import {writeFileSync,readFileSync} from 'node:fs';import {app,BrowserWindow,ipcMain,nativeImage} from 'electron';import {createHash} from 'node:crypto';
import {StudioCommandRegistry} from ${path('studio/workspace/studio-command-registry.ts')};
import {NativeSessionHost} from ${path('studio/workspace/session-host-service.ts')};
import {IPC_CHANNELS} from ${path('studio/electron/contracts.ts')};
import {commandResult} from ${path('studio/commands/command-result.ts')};
import {dispatchNativeUi,dispatchNativeUiResource,dispatchNativeUiFontVerification} from ${path('studio/electron/native-ui-command-bridge.ts')};
const out=${JSON.stringify(out)},root=${JSON.stringify(root)};
const registry=new StudioCommandRegistry({projectRoot:root,kernelCliPath:${path('target/debug/kernelctl.exe')},worldRuntimePath:${path('target/debug/game-runtime.exe')},playerExecutablePath:${path('target/debug/ai-game-player.exe')},uiFontPath:${path('third-party/ai-game-sans-sc/AIGameSansSC.ttf')}});
app.commandLine.appendSwitch('force-device-scale-factor',${JSON.stringify(String(dpi))});app.setPath('userData',out+'/user-data');app.on('window-all-closed',()=>{});let win;let phase='startup';const acks=[],sent=[],deliveryTrace=[],inputTrace=[];
const bind=(channel,fn)=>ipcMain.handle(channel,(event,...args)=>commandResult(()=>{assert.equal(event.sender,win.webContents);return fn(...args);}));
bind(IPC_CHANNELS.workspaceNativeUi,async(project,name,input)=>{const reply=await dispatchNativeUi(registry,root,project,name,input,()=>true);if(name==='runtime.ui.input')inputTrace.push({phase,input,reply});return reply;});
bind(IPC_CHANNELS.workspaceNativeUiFontVerification,(project,token,id)=>dispatchNativeUiFontVerification(registry,root,project,token,id,()=>true));
import {pathToFileURL} from 'node:url';
import {registerNativeUiResourceReply} from ${path('studio/electron/native-ui-resource-reply.ts')};
registerNativeUiResourceReply(ipcMain,pathToFileURL(out+'/index.html').href,(project,token,id)=>dispatchNativeUiResource(registry,root,project,token,id,()=>true));
bind(IPC_CHANNELS.workspaceNativeUiWatch,(project,token,active)=>{assert.equal(project,root);deliveryTrace.push({type:'watch',phase,token,active});registry.watchNativeUi(token,active);return{watching:active};});
bind(IPC_CHANNELS.workspaceNativeUiAck,(project,token,sequence)=>{assert.equal(project,root);acks.push({token,sequence});deliveryTrace.push({type:'ack',phase,token,sequence});registry.ackNativeUi(token,sequence);return{acknowledged:true};});
registry.onNativeUiPublication(value=>{sent.push({token:value.token,sequence:value.sequence,baseSequence:value.baseSequence,reset:value.reset,phase});deliveryTrace.push({type:'publish',phase,token:value.token,sequence:value.sequence,baseSequence:value.baseSequence,reset:value.reset});win.webContents.send(IPC_CHANNELS.workspaceNativeUiState,{projectRoot:root,value});});
app.whenReady().then(async()=>{const cases=[];let failure;
const js=code=>win.webContents.executeJavaScript(code);
const wait=async(code)=>{let state;for(let i=0;i<100;i++){state=await js(code);if(state)return state;await new Promise(r=>setTimeout(r,25));}throw Error('Timed out: '+code);};

try{await registry.executeAsync('runtime.start',{ticks:1,continuous:false});win=new BrowserWindow({show:false,focusable:false,skipTaskbar:true,frame:false,thickFrame:false,useContentSize:true,width:1280,height:720,webPreferences:{preload:out+'/preload.cjs',contextIsolation:true,nodeIntegration:false,backgroundThrottling:false}});win.setContentSize(1280,720);await win.loadFile(out+'/index.html');win.webContents.debugger.attach('1.3');await win.webContents.debugger.sendCommand('Emulation.setFocusEmulationEnabled',{enabled:true});win.showInactive();for(let attempt=0;attempt<3;attempt++){const viewport=await js('[innerWidth,innerHeight]');if(viewport[0]>=1280&&viewport[1]>=720)break;const size=win.getContentSize();win.setContentSize(size[0]+Math.max(0,1280-viewport[0]),size[1]+Math.max(0,720-viewport[1]));await js('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');}
await js('window.probe.game()');await wait("window.probe.state().ready==='ready'");const initial=await js('window.probe.state()');assert.equal(initial.dpi,${dpi});assert.deepEqual(initial.uiViewport,[1280,720]);assert(initial.viewport[0]>=1280&&initial.viewport[1]>=720,JSON.stringify(initial));assert.equal(initial.nodes,24);assert.equal(initial.text,'触发0');assert(initial.ink>50);assert.equal(initial.errors.length,0);assert.deepEqual(await js('window.probe.pixels()'),[[255,0,0,255],[0,255,0,255],[0,0,255,255],[255,255,255,255]]);await new Promise(r=>setTimeout(r,50));await js('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');writeFileSync(out+'/ui2-game.png',(await win.webContents.capturePage()).toPNG());cases.push({id:'ordinary-NativeGameUi-catalog5-native-layout-pinned-CJK-and-image-paint',status:'PASS',initial});

const tick=async(value)=>{if(value!==undefined)registry.queueRuntimeInput({action:'ui:activate',value,source:'automation'});const before=await registry.executeNativeLive('runtime.connection.describe',{});const after=await registry.executeNativeLive('runtime.advance_ticks',{sessionId:before.sessionId,generation:before.generation,expectedTick:before.tick,ticks:1});assert.equal(after.tick,before.tick+1);assert.notEqual(after.status,'failed');await js('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');return after.tick;};
const send=async(event)=>{const before=await js('window.probe.state().work.input.completed');win.webContents.sendInputEvent(event);await wait('window.probe.state().work.input.completed>'+before+'&&window.probe.state().work.input.pending===0');return inputTrace.at(-1);};
const pointer=(down,point)=>send({type:down?'mouseDown':'mouseUp',...point,button:'left',clickCount:1});
const key=async(code,modifiers=[])=>{await send({type:'keyDown',keyCode:code,modifiers});return send({type:'keyUp',keyCode:code,modifiers});};
const cancel=async(kind)=>{const before=await js('window.probe.state().work.input.completed');await js('window.probe.'+kind+'()');await wait('window.probe.state().work.input.completed>'+before+'&&window.probe.state().work.input.pending===0');};
const current=await registry.executeNativeUi('runtime.ui.current');
const scroll=async(offset)=>{await registry.executeNativeUi('runtime.ui.scroll',{token:current.token,node:'list',offset});await js('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');return js('window.probe.rows()');};
const clickCheck=async(point,expected,game)=>{const before=await js('window.probe.state()');await pointer(true,point);const reply=await pointer(false,point);assert.equal(reply.reply.routed.activated,expected,JSON.stringify({point,reply}));await tick();const after=await js('window.probe.state()');assert.equal(after.text,'触发'+(Number(before.text.slice(2))+(expected?1:0)));assert.equal(after.clicks.length,before.clicks.length+(game?1:0));assert.equal(after.errors.length,0);};
phase='half-open-clipped-hit';
await clickCheck({x:56,y:104},'row-000',false);await clickCheck({x:663,y:127},'row-000',false);await clickCheck({x:56,y:128},'row-001',false);await clickCheck({x:664,y:116},null,true);await clickCheck({x:100,y:584},null,true);
const clipped=await scroll(12);assert.equal(clipped[0].id,'row-000');assert.equal(clipped[0].rect.height,12);assert.equal(clipped.at(-1).id,'row-020');assert.equal(clipped.at(-1).rect.height,12);
await clickCheck({x:56,y:104},'row-000',false);await clickCheck({x:56,y:116},'row-001',false);await clickCheck({x:56,y:583},'row-020',false);await clickCheck({x:56,y:584},null,true);
cases.push({id:'actual-pointer-half-open-and-clipped-list-boundaries',status:'PASS',clipped});
phase='wheel-scroll';const scrollTrace=[];
await scroll(0);let previous=0;for(const offset of [0,12,24,120,4320,5000,-24]){const delta=offset-previous;if(delta)await send({type:'mouseWheel',x:360,y:200,deltaX:0,deltaY:-delta,canScroll:true});const clamped=Math.max(0,Math.min(4320,offset));const rows=await js('window.probe.rows()');const first=Math.floor(clamped/24),last=Math.ceil((clamped+480)/24)-1;assert.equal(rows[0].id,'row-'+String(first).padStart(3,'0'));assert.equal(rows.at(-1).id,'row-'+String(last).padStart(3,'0'));assert.equal(rows.length,last-first+1);scrollTrace.push({offset,clamped,rows});previous=clamped;}
cases.push({id:'actual-wheel-offsets-and-both-clamps-retain20-or21-clipped-rows',status:'PASS',scrollTrace});
phase='keyboard';await cancel('blur');await key('Tab');await wait("window.probe.state().focus==='row-000'");await key('Tab',['shift']);await wait("window.probe.state().focus==='row-199'");await key('Tab');await wait("window.probe.state().focus==='row-000'");
for(const code of ['Enter','Space']){const before=await js('window.probe.state()');const reply=await key(code);assert.equal(reply.reply.routed.activated,'row-000');await tick();const after=await js('window.probe.state()');assert.equal(after.text,'触发'+(Number(before.text.slice(2))+1));assert.deepEqual(after.keys,before.keys);}
cases.push({id:'Tab-ShiftTab-wrap-scroll-and-Enter-Space-exactly-once-SDK-activation',status:'PASS',state:await js('window.probe.state()')});
for(const [label,value,restore] of [['hidden',2,3],['disabled',4,5]]){phase=label+'-capture';await scroll(0);const before=await js('window.probe.state()');await pointer(true,{x:100,y:116});await wait("window.probe.state().focus==='row-000'");await tick(value);await wait('window.probe.state().focus===null');const rows=await js('window.probe.rows()');if(label==='hidden')assert(!rows.some(r=>r.id==='row-000'&&r.display!=='none'));else assert.equal(rows.find(r=>r.id==='row-000').disabled,'true');const released=await pointer(false,{x:100,y:116});assert.equal(released.reply.routed.activated,null);assert.equal(released.reply.routed.consumed,true);await tick();const after=await js('window.probe.state()');assert.equal(after.text??before.text,before.text);assert.deepEqual(after.clicks,before.clicks);assert.deepEqual(after.keys,before.keys);await tick(restore);await wait("window.probe.state().text==='"+before.text+"'");await key('Tab');await wait("window.probe.state().focus==='row-000'");for(const code of ['Enter','Space']){const keyBefore=await js('window.probe.state()');await send({type:'keyDown',keyCode:code});await tick(value);await wait('window.probe.state().focus===null');const keyRelease=await send({type:'keyUp',keyCode:code});assert.equal(keyRelease.reply.routed.activated,null);assert.equal(keyRelease.reply.routed.consumed,true);await tick();const keyAfter=await js('window.probe.state()');assert.equal(keyAfter.text??keyBefore.text,keyBefore.text);assert.deepEqual(keyAfter.keys,keyBefore.keys);await tick(restore);await key('Tab');await wait("window.probe.state().focus==='row-000'");}cases.push({id:'SDK-'+label+'-captured-focused-button-cancels-release-without-game-click',status:'PASS',before,rows,released,after});}
phase='blur-cancel';
for(const kind of ['blur','cancel']){const before=await js('window.probe.state()');await pointer(true,{x:100,y:116});await cancel(kind);await wait('window.probe.state().focus===null');const release=await pointer(false,{x:100,y:116});assert.equal(release.reply.routed.activated,null);await tick();const after=await js('window.probe.state()');assert.equal(after.text,before.text);assert.deepEqual(after.clicks,before.clicks);}
const keyBefore=await js('window.probe.state().keys.length');await send({type:'keyDown',keyCode:'A'});await send({type:'keyDown',keyCode:'A'});await cancel('blur');await send({type:'keyUp',keyCode:'A'});assert.deepEqual((await js('window.probe.state().keys')).slice(keyBefore),[['KeyA',true],['KeyA',false]]);
cases.push({id:'window-blur-pointercancel-and-held-game-key-retire-without-duplicate-release',status:'PASS',state:await js('window.probe.state()')});
phase='resize';await pointer(true,{x:100,y:116});const beforeResize=await js('window.probe.state()');await js('window.probe.resize(1200,680)');await wait('window.probe.state().work.viewport.pending===0&&window.probe.state().work.viewport.active===0&&window.probe.state().work.viewport.dispatched>'+beforeResize.work.viewport.dispatched);await js('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');const resizedRelease=await pointer(false,{x:100,y:116});assert.equal(resizedRelease.reply.routed.activated,'row-000');await tick();const resized=await js('window.probe.state()');assert.deepEqual(resized.uiViewport,[1200,680]);assert.equal(resized.text,'触发'+(Number(beforeResize.text.slice(2))+1));assert.deepEqual(resized.clicks,beforeResize.clicks);assert.equal(resized.errors.length,0);await js('window.probe.resize(1280,720)');await js('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');cases.push({id:'real-ResizeObserver-viewport-change-with-inflight-pointer',status:'PASS',beforeResize,resized});
phase='close-reopen';await send({type:'keyDown',keyCode:'A'});await pointer(true,{x:100,y:116});const oldToken=current.token;const closed=await js('window.probe.unmount()');assert.equal(closed.nodes,0);assert.equal(closed.fonts,0);assert.equal(closed.work.resources.sharedFont.registeredOwners,0);assert.equal(closed.work.surface.glyphs.measurementPixels,0);assert.deepEqual(closed.keys.slice(-2),[['KeyA',true],['KeyA',false]]);assert.equal(await registry.executeNativeUi('runtime.ui.current'),null);
await js('window.probe.game()');await wait("window.probe.state().ready==='ready'");const reopened=await registry.executeNativeUi('runtime.ui.current');assert.notEqual(reopened.token,oldToken);assert.equal((await js('window.probe.state()')).focus,null);await assert.rejects(registry.executeNativeUi('runtime.ui.snapshot',{token:oldToken}),e=>e.code==='NATIVE_UI_SESSION_STALE');cases.push({id:'component-close-with-held-input-and-fresh-owner-reopen',status:'PASS',closed,oldToken,newToken:reopened.token});
phase='source-image-revalidation';await js('window.probe.unmount()');const sourcePath=root+'/ui/main.ui.json',imagePath=root+'/assets/neutral-ui.png',resourcePath=root+'/assets/native-resources.json';const originals=[sourcePath,imagePath,resourcePath].map(p=>[p,readFileSync(p)]);const rejected=[];
for(const [path,bytes,code] of [[sourcePath,Buffer.concat([originals[0][1],Buffer.from(' ')]),'NATIVE_UI_SOURCE_CHANGED'],[imagePath,Buffer.concat([originals[1][1],Buffer.from(' ')]),'NATIVE_UI_IMAGE_HASH_MISMATCH']]){const saved=readFileSync(path);writeFileSync(path,bytes);try{await js('window.probe.game()');await wait("window.probe.state().ready==='failed'");const state=await js('window.probe.state()');assert.equal(state.nodes,0);assert.equal(state.fonts,0);assert.equal(await registry.executeNativeUi('runtime.ui.current'),null);const display=await js("document.querySelector('[role=alert]').textContent");const error=state.errors.at(-1);assert(error&&display.includes(error),JSON.stringify({display,error}));await assert.rejects(registry.executeNativeUi('runtime.ui.open_document',{id:'ui:main',viewport:[1280,720]}),e=>e.code===code);rejected.push({code,display,error});await js('window.probe.unmount()');}finally{writeFileSync(path,saved);}}
cases.push({id:'stale-source-and-image-catalog-reject-with-visible-failure-and-no-owner',status:'PASS',rejected});
phase='source-image-replacement';await registry.executeAsync('runtime.stop',{});
try{const doc=JSON.parse(originals[0][1]);doc.nodes.find(n=>n.id==='title').text='已更换界面';writeFileSync(sourcePath,JSON.stringify(doc));const png=nativeImage.createFromBitmap(Buffer.from(Array(4).fill([255,0,255,255]).flat()),{width:2,height:2}).toPNG();writeFileSync(imagePath,png);const catalog=JSON.parse(originals[2][1]);catalog.resources[0].sourceHash=createHash('sha256').update(png).digest('hex');writeFileSync(resourcePath,JSON.stringify(catalog));writeFileSync(out+'/replacement-source.json',JSON.stringify({document:doc,resources:catalog}));writeFileSync(out+'/replacement-image.png',png);await registry.executeAsync('runtime.start',{ticks:1,continuous:false});await js('window.probe.game()');await wait("window.probe.state().ready==='ready'");assert.equal(await js('window.probe.title()'),'已更换界面');assert.deepEqual(await js('window.probe.pixels()'),Array(4).fill([255,0,255,255]));const replacement=await registry.executeNativeUi('runtime.ui.current');assert.notEqual(replacement.source.sha256,current.source.sha256);assert.notEqual(replacement.images[0].sha256,current.images[0].sha256);assert.equal((await js('window.probe.state()')).work.resources.sharedFont.realizations,1);writeFileSync(out+'/ui2-replacement.png',(await win.webContents.capturePage()).toPNG());cases.push({id:'recompile-source-and-image-new-owner-paints-current-bytes',status:'PASS',replacement,state:await js('window.probe.state()')});await js('window.probe.unmount()');await registry.executeAsync('runtime.stop',{});}finally{for(const [p,bytes]of originals)writeFileSync(p,bytes);}
}catch(error){failure=String(error.stack??error);if(win)writeFileSync(out+'/failed-state.json',JSON.stringify(await js('window.probe.state()').catch(e=>String(e)),null,2));}finally{await registry.executeAsync('runtime.stop',{}).catch(()=>{});registry.dispose();await NativeSessionHost.shutdownIdleWorkers();win?.destroy();writeFileSync(out+'/electron-result.json',JSON.stringify({status:failure?'FAIL':'PASS',cases,failure,publicationCount:sent.length,ackCount:acks.length,sent,acks,deliveryTrace,inputTrace,versions:process.versions,qualification:'NOT_RUN',physicalOsInput:false,fullWorkbench:false},null,2));app.exit(failure?1:0);}});
`,
  },
});
const electron = createRequire(import.meta.url)('electron') as string;
hashes.add(electron);
for (const file of readdirSync(root, {
  recursive: true,
  withFileTypes: true,
}).filter((e) => e.isFile()))
  hashes.add(join(file.parentPath, file.name));
await runEngineGate(
  'R16',
  'r16-game-ui-audio/1',
  'ui2-input-journey-dpi-' + dpi,
  'ORDINARY_STUDIO_UI2_INPUT_SOURCE_JOURNEY_NOT_FULL_QUALIFICATION',
  [
    {
      id: 'ordinary-ui2-input-source-and-resource-journey',
      async run() {
        const started = Date.now();
        const env = { ...process.env };
        delete env.ELECTRON_RUN_AS_NODE;
        const child = spawn(electron, [main], {
          windowsHide: true,
          env,
          stdio: ['ignore', 'pipe', 'pipe'],
        });
        let stdout = '',
          stderr = '';
        child.stdout.on('data', (data) => {
          stdout = (stdout + data).slice(-65536);process.stdout.write(data);
        });
        child.stderr.on('data', (data) => {
          stderr = (stderr + data).slice(-65536);
        });
        const timer = setTimeout(() => child.kill(), 480000);
        const exit = await new Promise<number | null>((yes, no) => {
          child.on('close', yes);
          child.on('error', no);
        }).finally(() => clearTimeout(timer));
        const log = join(out, 'process.json');
        writeFileSync(
          log,
          JSON.stringify(
            {
              executable: electron,
              args: [main],
              exit,
              stdout,
              stderr,
              elapsedMs: Date.now() - started,
            },
            null,
            2,
          ),
        );
        files.push(log);
        const receipt = join(out, 'electron-result.json');
        assert(existsSync(receipt), JSON.stringify({ exit, stdout, stderr }));
        files.push(receipt);
        for (const name of ['ui2-game.png', 'ui2-replacement.png', 'replacement-source.json', 'replacement-image.png', 'failed-state.json'])
          if (existsSync(join(out, name))) files.push(join(out, name));
        const result = JSON.parse(readFileSync(receipt, 'utf8'));
        assert.equal(exit, 0, JSON.stringify(result));
        assert.equal(result.status, 'PASS');
        assert.equal(result.cases.length, 11);
        assert(
          result.cases.every((c: { status: string }) => c.status === 'PASS'),
        );
        return { receipt, actualCases: 11, versions: result.versions };
      },
    },
  ],
  [...hashes],
  () => files,
);
