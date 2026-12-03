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
  'artifacts/engine-functional/R16/ui-session-v2/run-M8H8YY/result.json';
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

mkdirSync('artifacts/engine-functional/r16-ui2-bound-pressure', {
  recursive: true,
});
const out = mkdtempSync(
  resolve('artifacts/engine-functional/r16-ui2-bound-pressure/run-'),
);
const root = join(out, 'project');
cpSync(
  'artifacts/engine-functional/r16-project10-ui-delivery/run-frh8KF/neutral-ui-audio',
  root,
  { recursive: true },
);
writeFileSync(
  join(root, 'scripts/ui-audio.ts'),
  "import {defineSystem} from '@aigame/sdk';export const update=defineSystem({onFixedUpdate(ctx){const value=ctx.readInput('ui:activate');if(value>=2&&value<=3073&&Number.isInteger(value))ctx.writeField('fixture:row-000','instance:ui','/text',String.fromCharCode(0x4e00+value-2));else if(value===1)ctx.writeField('fixture:row-000','instance:ui','/text','已激活');else if(ctx.tick===0)ctx.writeField('fixture:row-000','instance:ui','/text','已提交');}});\n",
);
const path = (s: string) => JSON.stringify(resolve(s));
const hashes = new Set<string>([
  'scripts/engine/check-r16-ui2-bound-pressure.ts',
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
import {NativeUiDocumentPreview} from ${path('studio/electron/renderer/NativeUiDocumentPreview.tsx')};
import {NativeUiPresentationResourcesV2} from ${path('studio/electron/renderer/native-ui-resources-v2.ts')};
import {NativeUiGlyphCacheV2} from ${path('studio/electron/renderer/native-ui-glyph-cache-v2.ts')};
const api=window.aiGameStudio.workspace,project=${JSON.stringify(root)},mount=document.getElementById('ui');
const errors=[],keys=[],clicks=[],owners=[];let reactRoot,before,activeView;const originalStart=NativeUiViewV2.prototype.start;NativeUiViewV2.prototype.start=function(){activeView=this;return originalStart.call(this);};
const callbacks={onOwnership:active=>owners.push(active),onKey:(...a)=>keys.push(a),onClick:p=>clicks.push(p),onError:e=>errors.push(e)};
const node=id=>document.querySelector('[data-ui-id="'+id+'"]');
const point=id=>{const r=node(id).getBoundingClientRect();return{x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2)};};
const ink=id=>{const canvas=node(id)?.querySelector('canvas');if(!canvas)return 0;const a=canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height).data;return a.filter((v,i)=>i%4===3&&v>0).length;};
window.probe={
 game(){reactRoot??=createRoot(mount);reactRoot.render(React.createElement(NativeGameUi,{projectRoot:project,...callbacks}));},
 state(){return{ready:document.querySelector('[data-game-ui]')?.dataset.gameUi,nodes:document.querySelectorAll('[data-ui-id]').length,text:node('row-000')?.getAttribute('aria-label'),focus:document.querySelector('[data-ui-focused]')?.dataset.uiId,errors,keys,clicks,owners,work:activeView?.work,dpi:devicePixelRatio,viewport:[innerWidth,innerHeight],uiViewport:[mount.clientWidth,mount.clientHeight],fonts:document.fonts.size,point:node('row-000')?point('row-000'):null,ink:ink('row-000')};},
 remember(){before=node('row-001');},retained(){return before===node('row-001');},
 pixels(){const e=document.querySelector('.native-ui2-image').parentElement.querySelector('canvas');const c=e.getContext('2d');return [[.25,.25],[.75,.25],[.25,.75],[.75,.75]].map(([x,y])=>Array.from(c.getImageData(Math.floor(e.width*x),Math.floor(e.height*y),1,1).data));},
 async directCachePressure(){const r=await api.nativeUi(project,'runtime.ui.current',{});if(!r.ok)throw Error(r.error.message);const summary=r.value;
 const resources=new NativeUiPresentationResourcesV2(summary,async id=>{const p=await api.nativeUiResource(project,summary.token,id);if(!p.ok)throw Error(p.error.message);return p.value;});await resources.load();
 const cache=new NativeUiGlyphCacheV2(resources.family,resources.coverage);const style={size:24,align:'left'};let run,maximum=0;
 for(let i=0;i<3072;i++){const next=cache.prepare(String.fromCodePoint(0x4e00+i),style,devicePixelRatio);run?.release();run=next;maximum=Math.max(maximum,cache.work.entries);}
 const warm=cache.work.rasterizations;for(let i=0;i<120;i++){const next=cache.prepare(String.fromCodePoint(0x59ff),style,devicePixelRatio);run.release();run=next;}const repeated=cache.work.rasterizations;
 const held=[];let capacity;try{for(let i=0;i<2049;i++)held.push(cache.prepare(String.fromCodePoint(0x4e00+i),style,devicePixelRatio));}catch(e){capacity=e.message;}
 const result={maximum,warm,repeated,work:cache.work,capacity,held:held.length};for(const lease of held)lease.release();run.release();cache.dispose();resources.dispose();result.closed=cache.work;return result;},
 document(source,dirty=false){reactRoot??=createRoot(mount);reactRoot.render(React.createElement(NativeUiDocumentPreview,{projectRoot:project,source,dirty,available:true,onError:callbacks.onError}));},
 documentState(){return{status:document.querySelector('.native-ui-document-toolbar output')?.textContent,nodes:document.querySelectorAll('[data-ui-id]').length,errors,fonts:document.fonts.size};},
 preview(){document.querySelector('.native-ui-document-toolbar button').click();},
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
import assert from 'node:assert/strict';import {writeFileSync,readFileSync} from 'node:fs';import {app,BrowserWindow,ipcMain} from 'electron';
import {StudioCommandRegistry} from ${path('studio/workspace/studio-command-registry.ts')};
import {NativeSessionHost} from ${path('studio/workspace/session-host-service.ts')};
import {IPC_CHANNELS} from ${path('studio/electron/contracts.ts')};
import {commandResult} from ${path('studio/commands/command-result.ts')};
import {dispatchNativeUi,dispatchNativeUiResource} from ${path('studio/electron/native-ui-command-bridge.ts')};
const out=${JSON.stringify(out)},root=${JSON.stringify(root)};
const registry=new StudioCommandRegistry({projectRoot:root,kernelCliPath:${path('target/debug/kernelctl.exe')},worldRuntimePath:${path('target/debug/game-runtime.exe')},playerExecutablePath:${path('target/debug/ai-game-player.exe')},uiFontPath:${path('third-party/ai-game-sans-sc/AIGameSansSC.ttf')}});
app.commandLine.appendSwitch('force-device-scale-factor',${JSON.stringify(String(dpi))});app.setPath('userData',out+'/user-data');app.on('window-all-closed',()=>{});let win;let phase='startup';const acks=[],sent=[],deliveryTrace=[];
const bind=(channel,fn)=>ipcMain.handle(channel,(event,...args)=>commandResult(()=>{assert.equal(event.sender,win.webContents);return fn(...args);}));
bind(IPC_CHANNELS.workspaceNativeUi,(project,name,input)=>dispatchNativeUi(registry,root,project,name,input,()=>true));
import {pathToFileURL} from 'node:url';
import {registerNativeUiResourceReply} from ${path('studio/electron/native-ui-resource-reply.ts')};
registerNativeUiResourceReply(ipcMain,pathToFileURL(out+'/index.html').href,(project,token,id)=>dispatchNativeUiResource(registry,root,project,token,id,()=>true));
bind(IPC_CHANNELS.workspaceNativeUiWatch,(project,token,active)=>{assert.equal(project,root);deliveryTrace.push({type:'watch',phase,token,active});registry.watchNativeUi(token,active);return{watching:active};});
bind(IPC_CHANNELS.workspaceNativeUiAck,(project,token,sequence)=>{assert.equal(project,root);acks.push({token,sequence});deliveryTrace.push({type:'ack',phase,token,sequence});registry.ackNativeUi(token,sequence);return{acknowledged:true};});
registry.onNativeUiPublication(value=>{sent.push({token:value.token,sequence:value.sequence,baseSequence:value.baseSequence,reset:value.reset,phase});deliveryTrace.push({type:'publish',phase,token:value.token,sequence:value.sequence,baseSequence:value.baseSequence,reset:value.reset});win.webContents.send(IPC_CHANNELS.workspaceNativeUiState,{projectRoot:root,value});});
app.whenReady().then(async()=>{const cases=[];let failure;
const js=code=>win.webContents.executeJavaScript(code);
const wait=async(code)=>{let state;for(let i=0;i<100;i++){state=await js(code);if(state)return state;await new Promise(r=>setTimeout(r,25));}throw Error('Timed out: '+code);};
const click=point=>{win.webContents.sendInputEvent({type:'mouseDown',...point,button:'left',clickCount:1});win.webContents.sendInputEvent({type:'mouseUp',...point,button:'left',clickCount:1});};
try{await registry.executeAsync('runtime.start',{ticks:1,continuous:false});win=new BrowserWindow({show:false,focusable:false,skipTaskbar:true,frame:false,thickFrame:false,useContentSize:true,width:1280,height:720,webPreferences:{preload:out+'/preload.cjs',contextIsolation:true,nodeIntegration:false,backgroundThrottling:false}});win.setContentSize(1280,720);await win.loadFile(out+'/index.html');win.webContents.debugger.attach('1.3');await win.webContents.debugger.sendCommand('Emulation.setFocusEmulationEnabled',{enabled:true});win.showInactive();for(let attempt=0;attempt<3;attempt++){const viewport=await js('[innerWidth,innerHeight]');if(viewport[0]>=1280&&viewport[1]>=720)break;const size=win.getContentSize();win.setContentSize(size[0]+Math.max(0,1280-viewport[0]),size[1]+Math.max(0,720-viewport[1]));await js('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');}
await js('window.probe.game()');await wait("window.probe.state().ready==='ready'");const initial=await js('window.probe.state()');assert.equal(initial.dpi,${dpi});assert.deepEqual(initial.uiViewport,[1280,720]);assert(initial.viewport[0]>=1280&&initial.viewport[1]>=720,JSON.stringify(initial));assert.equal(initial.nodes,24);assert.equal(initial.text,'已提交');assert(initial.ink>50);assert.equal(initial.errors.length,0);assert.deepEqual(await js('window.probe.pixels()'),[[255,0,0,255],[0,255,0,255],[0,0,255,255],[255,255,255,255]]);await new Promise(r=>setTimeout(r,50));await js('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');writeFileSync(out+'/ui2-game.png',(await win.webContents.capturePage()).toPNG());cases.push({id:'ordinary-NativeGameUi-catalog5-native-layout-pinned-CJK-and-image-paint',status:'PASS',initial});
await js('window.probe.remember()');click(initial.point);await wait("window.probe.state().focus==='row-000'");await new Promise(r=>setTimeout(r,40));await registry.executeAsync('runtime.step_tick',{});await wait("window.probe.state().text==='已激活'");assert(await js('window.probe.retained()'));const activated=await js('window.probe.state()');assert.equal(activated.clicks.length,0);assert.equal(activated.keys.length,0);cases.push({id:'actual-Electron-pointer-native-action-SDK-bound-delta-keeps-unaffected-leaf',status:'PASS',activated});
const current=await registry.executeNativeUi('runtime.ui.current');await registry.executeNativeUi('runtime.ui.scroll',{token:current.token,node:'list',offset:4320});await wait("!!document.querySelector('[data-ui-id=row-199]')");win.webContents.sendInputEvent({type:'keyDown',keyCode:'Tab'});win.webContents.sendInputEvent({type:'keyUp',keyCode:'Tab'});await wait("window.probe.state().focus==='row-000'");cases.push({id:'native-virtual-list-scroll-and-keyboard-focus-paint',status:'PASS',state:await js('window.probe.state()')});
win.webContents.sendInputEvent({type:'mouseWheel',x:360,y:116,deltaX:0,deltaY:-4320,canScroll:true});await wait("!!document.querySelector('[data-ui-id=row-199]')");assert.equal((await js('window.probe.state()')).errors.length,0);cases.push({id:'actual-Electron-wheel-routes-to-native-retained-list',status:'PASS'});
await registry.executeNativeUi('runtime.ui.scroll',{token:current.token,node:'list',offset:0});await wait("!!document.querySelector('[data-ui-id=row-000]')");await js('window.probe.remember()');
phase='pressure';const cold=await js('window.probe.state()'),trace=[];let state=await registry.executeNativeLive('runtime.connection.describe',{});let maximum=0,maximumBytes=0;
const originalSnapshot=registry.snapshot.bind(registry);let snapshots=0;registry.snapshot=()=>{snapshots++;throw Error('Unexpected workspace snapshot in ordinary UI bound pressure');};
try{for(let i=0;i<3072;i++){
const value=i+2,expected=String.fromCodePoint(0x4e00+i);const input=registry.queueRuntimeInput({action:'ui:activate',value,source:'automation'});
const beforeTick=state.tick;state=await registry.executeNativeLive('runtime.advance_ticks',{sessionId:state.sessionId,generation:state.generation,expectedTick:beforeTick,ticks:1});assert.equal(state.tick,beforeTick+1);assert.notEqual(state.status,'failed');
const frame=await js('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(window.probe.state()))))');
assert.equal(frame.text,expected);assert(frame.ink>0);assert.equal(frame.errors.length,0);assert.equal(frame.nodes,24);assert.equal(frame.work.resources.decodes,cold.work.resources.decodes);assert.equal(frame.work.surface.built,cold.work.surface.built+i+1);assert(await js('window.probe.retained()'));
const glyph=frame.work.surface.glyphs;assert(glyph.entries<=2048);assert(glyph.bytes<=33554432);assert(glyph.leases>0);maximum=Math.max(maximum,glyph.entries);maximumBytes=Math.max(maximumBytes,glyph.bytes);trace.push({i,input,tick:state.tick,sequence:frame.work.sequence,text:frame.text,ink:frame.ink,glyph,built:frame.work.surface.built,decodes:frame.work.resources.decodes});if(i%256===255)writeFileSync(out+'/pressure-live.json',JSON.stringify({completed:i+1,last:trace.at(-1)}));if(i%64===63)console.log(JSON.stringify({phase:'bound-glyph-pressure',completed:i+1,total:3072,dpi:${dpi}}));}
phase='warm';const warm=await js('window.probe.state()');for(let i=0;i<120;i++){registry.queueRuntimeInput({action:'ui:activate',value:3073,source:'automation'});const beforeTick=state.tick;state=await registry.executeNativeLive('runtime.advance_ticks',{sessionId:state.sessionId,generation:state.generation,expectedTick:beforeTick,ticks:1});assert.equal(state.tick,beforeTick+1);await js('new Promise(r=>requestAnimationFrame(r))');}
const repeated=await js('window.probe.state()');assert.equal(repeated.work.surface.glyphs.rasterizations,warm.work.surface.glyphs.rasterizations);assert.equal(repeated.work.surface.built,warm.work.surface.built);assert.equal(snapshots,0);writeFileSync(out+'/bound-pressure.json',JSON.stringify({dpi:${dpi},cold,warm,repeated,trace,maximum,maximumBytes,snapshots,scope:'Ordinary SDK/component/native publication and retained renderer; completed animation-frame observations, not frozen CPU/GPU or full Workbench qualification'},null,2));cases.push({id:'ordinary-SDK-bound-3072-CJK-pressure-and120-unchanged-ticks',status:'PASS',maximum,maximumBytes,committedUpdates:trace.length,warmTicks:120,snapshots,cold,warm,repeated});
}finally{registry.snapshot=originalSnapshot;}

phase='game-close';const closed=await js('window.probe.unmount()');assert.equal(closed.work.surface.glyphs.measurementPixels,0);assert.equal(closed.work.resources.sharedFont.entries,1);assert.equal(closed.work.resources.sharedFont.realizations,1);assert.equal(closed.work.resources.sharedFont.registeredOwners,0);assert.equal(closed.nodes,0);assert.equal(closed.fonts,0);await wait('window.probe.state().owners.at(-1)===false');assert.equal(await registry.executeNativeUi('runtime.ui.current'),null);cases.push({id:'ordinary-game-component-unmount-releases-font-images-and-native-token',status:'PASS',closed});
phase='document';const catalog=await registry.executeNativeUi('runtime.ui.documents');const source=catalog.documents.find(d=>d.id==='ui:main').source;
await js('window.probe.document('+JSON.stringify(source)+')');await wait("!!document.querySelector('.native-ui-document-toolbar button')");await js('window.probe.preview()');await wait("window.probe.documentState().status==='预览已就绪'");const preview=await js('window.probe.documentState()');assert(preview.nodes>0);await js('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');writeFileSync(out+'/ui2-document.png',(await win.webContents.capturePage()).toPNG());await js('window.probe.document('+JSON.stringify(source)+',true)');await wait('window.probe.documentState().nodes===0');await wait('window.probe.documentState().fonts===0');assert.equal(await registry.executeNativeUi('runtime.ui.current'),null);assert.equal((await js('window.probe.documentState()')).errors.length,0);cases.push({id:'ordinary-document-preview-ui2-paint-and-dirty-retirement',status:'PASS',preview});await js('window.probe.unmount()');
}catch(error){failure=String(error.stack??error);if(win)writeFileSync(out+'/failed-state.json',JSON.stringify(await js('window.probe.state()').catch(e=>String(e)),null,2));}finally{await registry.executeAsync('runtime.stop',{}).catch(()=>{});registry.dispose();await NativeSessionHost.shutdownIdleWorkers();win?.destroy();writeFileSync(out+'/electron-result.json',JSON.stringify({status:failure?'FAIL':'PASS',cases,failure,publicationCount:sent.length,ackCount:acks.length,sent,acks,deliveryTrace,versions:process.versions,qualification:'NOT_RUN',physicalOsInput:false,fullWorkbench:false},null,2));app.exit(failure?1:0);}});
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
  'ui2-bound-pressure-dpi-' + dpi,
  'ORDINARY_STUDIO_SDK_BOUND_GLYPH_PRESSURE_NOT_FULL_PERFORMANCE_QUALIFICATION',
  [
    {
      id: 'ordinary-ui2-SDK-bound-3072-glyph-pressure-and-lifecycle',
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
        for (const name of ['ui2-game.png', 'ui2-document.png', 'bound-pressure.json', 'failed-state.json'])
          if (existsSync(join(out, name))) files.push(join(out, name));
        const result = JSON.parse(readFileSync(receipt, 'utf8'));
        assert.equal(exit, 0, JSON.stringify(result));
        assert.equal(result.status, 'PASS');
        assert.equal(result.cases.length, 7);
        assert(
          result.cases.every((c: { status: string }) => c.status === 'PASS'),
        );
        return { receipt, actualCases: 7, versions: result.versions };
      },
    },
  ],
  [...hashes],
  () => files,
);
