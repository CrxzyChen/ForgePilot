import assert from 'node:assert/strict';
import { readObservedCanvasPixels, retireObservedCanvasPixels } from './ui2-canvas-observer.ts';
import { spawn, spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { hashFile, runEngineGate } from './evidence.ts';
import { verifiedRustRegression } from '../r10/architecture-rust-regression.ts';
const repetition = Number(process.argv[2] ?? 1);
assert([1, 2, 3].includes(repetition));
const dpi = 1;
const rust = verifiedRustRegression();
mkdirSync('artifacts/engine-functional/r16-ui2-workbench-runtime-consumers', {
  recursive: true,
});
const out = mkdtempSync(
  resolve('artifacts/engine-functional/r16-ui2-workbench-runtime-consumers/run-'),
);
const appRoot = join(out, 'app'),
  root = join(out, 'project'),
  buildRoot = join(appRoot, 'dist/electron');
mkdirSync(appRoot, { recursive: true });
cpSync(
  'artifacts/engine-functional/r16-project10-ui-delivery/run-frh8KF/neutral-ui-audio',
  root,
  { recursive: true },
);
writeFileSync(
  join(root, 'scripts/ui-audio.ts'),
  "import {defineSystem} from '@aigame/sdk';export const update=defineSystem({onFixedUpdate(ctx){ctx.writeField('fixture:row-000','instance:ui','/text','帧'+ctx.tick);}});\n",
);
// Isolated development composition: shared read-only installation inputs, no
// copied credentials and no package/install/restart of the user's active app.
for (const name of ['target', 'templates', 'schemas', 'third-party', 'assets'])
  symlinkSync(resolve(name), join(appRoot, name), 'junction');
const files: string[] = [];
const allFiles = (dir: string) =>
  readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile())
    .map((e) => join(e.parentPath, e.name));
const inputs = [
  ...allFiles('studio'),
  ...allFiles('schemas'),
  ...allFiles('templates'),
  ...allFiles(root).filter(
    (p) => !p.includes('.aigame\\local') && !p.includes('.aigame/local'),
  ),
  'scripts/build-electron.mjs',
  'scripts/mikktspace-bundle-plugin.mjs',
  'scripts/copy-installed-authoring-fixtures.mjs',
  'scripts/engine/check-r16-ui2-workbench-runtime-consumers.ts',
  'scripts/engine/evidence.ts',
  'scripts/engine/ui2-canvas-observer.ts',
  'package-lock.json',
  'third-party/ai-game-sans-sc/AIGameSansSC.ttf',
  rust.report,
  ...Object.keys(rust.binaries),
  'target/debug/ui-runtime-v2.exe',
];
const electron = createRequire(import.meta.url)('electron') as string;
inputs.push(electron);
const entry = join(out, 'probe.mjs');
writeFileSync(
  entry,
  `
import assert from 'node:assert/strict';import {writeFileSync} from 'node:fs';import {pathToFileURL} from 'node:url';import {app} from 'electron';import {createHash} from 'node:crypto';
const out=${JSON.stringify(out)},root=${JSON.stringify(root)},appRoot=${JSON.stringify(appRoot)};
process.env.AIGAME_STUDIO_ROOT=appRoot;process.env.AIGAME_STUDIO_USER_DATA=out+'/user-data';process.env.AIGAME_STUDIO_UI2_GATE_PROJECT=root;delete process.env.AIGAME_STUDIO_OPEN_PROJECT;
app.commandLine.appendSwitch('force-device-scale-factor',${JSON.stringify(String(dpi))});
let win,started=false;const cases=[],errors=[],consoleErrors=[],cycles=[];
const write=(name,value)=>writeFileSync(out+'/'+name+'.json',JSON.stringify(value,null,2));
const js=code=>win.webContents.executeJavaScript(code);
const wait=async(code)=>{let last;for(let i=0;i<400;i++){last=await js(code);if(last)return last;await new Promise(r=>setTimeout(r,25));}throw Error('Timed out '+code+' last='+JSON.stringify(last));};
const read=()=>js(\`(()=>{const surface=document.querySelector('[data-game-ui]'),row=document.querySelector('[data-ui-id="row-000"]');const c=row?.querySelector('canvas');const r=surface?.getBoundingClientRect();let ink=0;if(c){const bytes=(${readObservedCanvasPixels.toString()})(c,(window.ui2PixelObserver??={})).data;for(let i=3;i<bytes.length;i+=4)if(bytes[i])ink++;}return{ready:surface?.dataset.gameUi,text:row?.getAttribute('aria-label'),nodes:document.querySelectorAll('[data-ui-id]').length,viewport:r?[r.width,r.height]:null,dpi:devicePixelRatio,ink,status:document.querySelector('.game-runtime-editor header [data-status]')?.textContent,uiErrors:[...document.querySelectorAll('[role="alert"],.native-game-ui-status')].map(e=>e.textContent),workbench:!!document.querySelector('.ide-shell-v2'),engineViewport:!!document.querySelector('.game-runtime-editor .engine-viewport')}})()\`);
const click=async selector=>{const point=await js('(()=>{const e=document.querySelector('+JSON.stringify(selector)+');if(!e)throw Error("Missing control");e.scrollIntoView({block:"nearest",inline:"nearest"});const r=e.getBoundingClientRect();return{x:(r.x+r.width/2),y:(r.y+r.height/2)}})()');point.x=Math.round(point.x*win.webContents.getZoomFactor());point.y=Math.round(point.y*win.webContents.getZoomFactor());win.webContents.sendInputEvent({type:'mouseDown',...point,button:'left',clickCount:1});win.webContents.sendInputEvent({type:'mouseUp',...point,button:'left',clickCount:1});return point;};
const call=async(command,input={})=>js('(async()=>{const r=await window.aiGameStudio.workspace.execute('+JSON.stringify(command)+','+JSON.stringify(input)+');if(!r.ok)throw Error(JSON.stringify(r.error));return r.value.data;})()');
const ui=async(command,input={})=>js('(async()=>{const r=await window.aiGameStudio.workspace.nativeUi('+JSON.stringify(root)+','+JSON.stringify('runtime.ui.'+command)+','+JSON.stringify(input)+');if(!r.ok)throw Error(JSON.stringify(r.error));return r.value;})()');
async function probe(){if(started)return;started=true;let failure;try{
await wait("!!document.querySelector('.ide-shell-v2 .titlebar-run button[title=运行游戏]')");
await win.webContents.insertCSS('.game-runtime-editor > .engine-viewport{width:1280px;height:720px;min-width:1280px;min-height:720px}');
await js("window.lifecycleRuntime=null;window.lifecycleUnsubscribe=window.aiGameStudio.workspace.onRuntimeState(s=>{window.lifecycleRuntime={tick:s.tick,status:s.status,sessionId:s.sessionId,generation:s.generation}});void 0");
const identity=app.getAppMetrics().find(m=>m.pid===process.pid);assert(identity&&Number.isFinite(identity.creationTime));write('parent-identity',{pid:process.pid,creationTime:identity.creationTime});
const baselineFonts=await js('[...document.fonts].map(f=>({family:f.family,status:f.status}))');write('baseline-fonts',baselineFonts);assert.equal(baselineFonts.filter(f=>f.family.startsWith('NativeUiPinned')).length,0);const tokens=new Set();let warmClosed;
const scale=async d=>{win.webContents.setZoomFactor(d);win.setContentSize(Math.round(2000*d),Math.round(1600*d));await wait('devicePixelRatio==='+d);await js('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');};
await js("(()=>{const rows=[],seen=new WeakMap();const row=c=>{let r=seen.get(c);if(!r){r={add:0,remove:0,observe:0};seen.set(c,r);rows.push(r)}return r};const add=HTMLCanvasElement.prototype.addEventListener,remove=HTMLCanvasElement.prototype.removeEventListener;HTMLCanvasElement.prototype.addEventListener=function(type,...args){if(this.matches('.engine-viewport-webgl')&&type==='webglcontextlost')row(this).add++;return Reflect.apply(add,this,[type,...args])};HTMLCanvasElement.prototype.removeEventListener=function(type,...args){if(this.matches('.engine-viewport-webgl')&&type==='webglcontextlost')row(this).remove++;return Reflect.apply(remove,this,[type,...args])};const observe=ResizeObserver.prototype.observe;ResizeObserver.prototype.observe=function(target,...args){if(target.matches?.('.engine-viewport-overlay'))row(target).observe++;return Reflect.apply(observe,this,[target,...args])};window.viewportSubscriptionRows=rows;})()");
for(let cycle=0;cycle<30;cycle++){
 const dpi=[1,1.5,2][cycle%3];await scale(dpi);const openedAt=performance.now();await click('.titlebar-run button[title="运行游戏"]');await wait("document.querySelector('[data-game-ui]')?.dataset.gameUi==='ready'");
 const initial=await read();assert.deepEqual(initial.viewport,[1280,720]);assert.equal(initial.dpi,dpi);assert.equal(initial.uiErrors.length,0);const summary=await ui('current');assert(!tokens.has(summary.token));tokens.add(summary.token);
 const liveFonts=await js('[...document.fonts].map(f=>({family:f.family,status:f.status}))');assert.equal(liveFonts.filter(f=>f.family.startsWith('NativeUiPinned')).length,1);await js('window.treeRows=[...document.querySelectorAll(".file-tree .tree-row")].map(e=>[e,e[Object.keys(e).find(k=>k.startsWith("__reactProps$"))]]);void 0');
assert(await js('window.treeRows.length>10'));
await js('window.chromeRows=[...document.querySelectorAll(".activity-bar button,.window-controls button")].map(e=>[e,e[Object.keys(e).find(k=>k.startsWith("__reactProps$"))]]);void 0');assert.equal(await js('window.chromeRows.length'),11);
await js(\`(()=>{const root=document.querySelector('[data-game-ui]'),nodes=new Set(),canvases=new Set();const track=e=>{if(e.matches?.('[data-ui-id="row-000"]')){nodes.add(e);const c=e.querySelector('canvas');if(c)canvases.add(c)}};track(root.querySelector('[data-ui-id="row-000"]'));const observer=new MutationObserver(rows=>{for(const r of rows)for(const e of r.addedNodes)track(e)});observer.observe(root,{childList:true});window.paintObservation={nodes,canvases,observer};})()\`);
await js("(()=>{const element=document.querySelector(\\".titlebar-left nav button\\"),key=Object.keys(element).find(k=>k.startsWith(\\"__reactProps$\\"));const cold=()=>{const main=document.querySelector('.ide-shell-v2'),props=main[Object.keys(main).find(k=>k.startsWith('__reactProps$'))];let f=main[Object.keys(main).find(k=>k.startsWith('__reactFiber$'))];if(f.memoizedProps!==props)f=f.alternate;while(f&&!f.memoizedProps?.initialWorkspace)f=f.return;if(!f)throw Error('Workbench fiber missing');let h=f.memoizedState;while(h){const v=h.memoizedState;if(v&&typeof v==='object'&&Array.isArray(v.assetJobs)&&Object.hasOwn(v,'assetJobDraft'))return v;h=h.next;}throw Error('Asset-job projection missing');};window.shellObservation={element,key,props:new Set([element[key]]),last:element[key],cold,coldSnapshot:cold(),coldChanges:0};})()");
const firstRuntime=await js('window.lifecycleRuntime');assert(firstRuntime&&Number.isInteger(firstRuntime.tick));const frames=[];let previousText='',previousPixels='';let expectedDpi=dpi;
 for(let frame=0;frame<120;frame++){
  if(frame===60){expectedDpi=[1,1.5,2][(cycle+1)%3];await scale(expectedDpi);}
  await wait("document.querySelector('[data-ui-id=row-000]')?.getAttribute('aria-label')!=="+JSON.stringify(previousText));
  await js('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');
  const state=await read();assert.equal(state.ready,'ready');assert.deepEqual(state.viewport,[1280,720]);assert.equal(state.dpi,expectedDpi);assert.equal(state.nodes,24);assert.equal(state.uiErrors.length,0);assert(state.ink>0&&/^帧[0-9]+$/.test(state.text));
  const rect=await js("(()=>{const r=document.querySelector('[data-ui-id=row-000]').getBoundingClientRect(),c=document.querySelector('[data-ui-id=row-000] canvas');return{x:r.x,y:r.y,width:200,height:r.height,canvasWidth:c.width,nodeWidth:r.width}})()");
  assert.equal(rect.canvasWidth,Math.ceil(rect.nodeWidth*expectedDpi));
  const z=win.webContents.getZoomFactor();let image,pixels;const captures=[];
  for(let attempt=0;attempt<20;attempt++){
   image=(await win.webContents.capturePage({x:Math.round(rect.x*z),y:Math.round(rect.y*z),width:Math.round(rect.width*z),height:Math.round(rect.height*z)})).toPNG();
   assert.equal(image.readUInt32BE(16),Math.round(200*expectedDpi));pixels=createHash('sha256').update(image).digest('hex');captures.push({attempt,completedAt:performance.now(),sha256:pixels,observedText:await js("document.querySelector('[data-ui-id=row-000]')?.getAttribute('aria-label')")});
   if(pixels!==previousPixels)break;
   await js('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');
  }
  assert.notEqual(pixels,previousPixels,'120 distinct completed composed frames required; stale captures remain in raw attempt trace');

await js("(()=>{const s=window.shellObservation;if(!s.element.isConnected)throw Error(\\"Shell control detached\\");const p=s.element[s.key],cold=s.cold();if(p!==s.last&&cold!==s.coldSnapshot)s.coldChanges++;s.props.add(p);s.last=p;s.coldSnapshot=cold;})()");
  const runtime=await js('window.lifecycleRuntime');frames.push({frame,captures,dpi:state.dpi,text:state.text,committedTick:runtime.tick,completedAt:performance.now(),captureSha256:pixels,captureBytes:image.length,physical:[image.readUInt32BE(16),image.readUInt32BE(20)]});previousText=state.text;previousPixels=pixels;
  if(frame%30===29)write('cycle-'+cycle+'-pending',{cycle,frames});if(frame===119)writeFileSync(out+'/cycle-'+cycle+'-last-row.png',image);
 }
 assert(await js('window.treeRows.every(([e,p])=>e.isConnected && p===e[Object.keys(e).find(k=>k.startsWith("__reactProps$"))])'),'unchanged file tree must retain React props and event handlers across120 changing frames');
const shell=await js("(()=>{const s=window.shellObservation;window.shellObservation=null;return{changes:s.props.size-1,coldChanges:s.coldChanges,unrelatedToAssetPolling:s.props.size-1-s.coldChanges,connected:s.element.isConnected};})()");write("shell-"+cycle,shell);assert(shell.connected);assert(shell.unrelatedToAssetPolling<=4,"runtime publications must not recreate cold controls for each Tick; independently observed asset-job polling remains live");
const paintReuse=await js('({nodes:window.paintObservation.nodes.size,canvases:window.paintObservation.canvases.size})');write('paint-reuse-'+cycle,paintReuse);assert.equal(paintReuse.nodes,2,'changed leaf has two bounded staging DOM owners');assert.equal(paintReuse.canvases,2,'changed leaf reuses two canvases');
 const chrome=await js('window.chromeRows.map(([e,p])=>({label:e.getAttribute("aria-label"),connected:e.isConnected,sameProps:p===e[Object.keys(e).find(k=>k.startsWith("__reactProps$"))]}))');assert(chrome.every(r=>r.connected&&r.sameProps),'unchanged activity/window controls retain props throughout running ticks');
 await click('.titlebar-run button[title="暂停"]');await wait("document.querySelector('.game-runtime-editor header [data-status]')?.textContent==='paused'");const runtime=await js('window.lifecycleRuntime');assert(runtime.tick-firstRuntime.tick>=120);
const displayed=await js('({summary:Number(document.querySelector(".runtime-summary-grid article strong").textContent),footer:Number([...document.querySelectorAll(".status-bar span")].find(e=>e.textContent.includes(" · Tick ")).textContent.split(" · Tick ")[1])})');assert.equal(displayed.summary,runtime.tick);assert.equal(displayed.footer,runtime.tick);

 await js('window.retiredOverlay=document.querySelector(".game-runtime-editor canvas.engine-viewport-overlay");void 0');
const overlayBefore=await js('({width:window.retiredOverlay.width,height:window.retiredOverlay.height,connected:window.retiredOverlay.isConnected})');assert(overlayBefore.connected&&overlayBefore.width>0&&overlayBefore.height>0);
const beforeClose=app.getAppMetrics(),closeAt=performance.now();await click('.titlebar-run button[title="停止"]');await wait("!document.querySelector('[data-game-ui]')");await wait("[...document.fonts].filter(f=>f.family.startsWith('NativeUiPinned')).length===0");assert.equal(await ui('current'),null);
 const stale=await js('(async()=>window.aiGameStudio.workspace.nativeUiResource('+JSON.stringify(root)+','+JSON.stringify(summary.token)+',"font:noto-sans-sc"))()');assert.equal(stale.ok,false);assert.equal(stale.error.code,'NATIVE_UI_SESSION_STALE');
 const overlayAfter=await js('({width:window.retiredOverlay.width,height:window.retiredOverlay.height,connected:window.retiredOverlay.isConnected})');assert.deepEqual(overlayAfter,{width:0,height:0,connected:false},'detached viewport overlay must release its pixel storage');
const retiredPaint=await js('(()=>{const p=window.paintObservation;p.observer.disconnect();const sizes=[...p.canvases].map(c=>({width:c.width,height:c.height,connected:c.isConnected}));window.paintObservation=null;return sizes;})()');assert(retiredPaint.every(c=>c.width===0&&c.height===0&&!c.connected),'both paint buffers retire');
const retiredObserver=await js(\`(${retireObservedCanvasPixels.toString()})(window.ui2PixelObserver??={})\`);assert.deepEqual(retiredObserver,{width:0,height:0});
const closedFonts=await js('[...document.fonts].map(f=>({family:f.family,status:f.status}))');const closedAt=performance.now(),afterClose=app.getAppMetrics(),parent=afterClose.find(m=>m.pid===process.pid);assert.equal(parent.creationTime,identity.creationTime);warmClosed??=afterClose;
 const subscriptions=await js('window.viewportSubscriptionRows');assert.equal(Math.max(...subscriptions.map(r=>r.add)),1);assert.equal(Math.max(...subscriptions.map(r=>r.observe)),1);assert(subscriptions.every(r=>r.add===r.remove),'no retained context listener after close');
 const sample={cycle,shell,displayed,retiredObserver,paintReuse,retiredPaint,chrome,subscriptions,overlayBefore,overlayAfter,dpi,liveFonts,closedFonts,liveTransitionDpi:expectedDpi,parent:{pid:process.pid,creationTime:parent.creationTime},token:summary.token,firstTick:firstRuntime.tick,lastTick:runtime.tick,committedTicks:runtime.tick-firstRuntime.tick,completedFrames:frames.length,closeMs:closedAt-closeAt,totalMs:closedAt-openedAt,beforeClose,afterClose,frames};cycles.push(sample);write('cycles',cycles);console.log(JSON.stringify({phase:'ui2-workbench-runtime-consumers',repetition:${repetition},cycle:cycle+1,total:30,ticks:sample.committedTicks,frames:sample.completedFrames}));
}
const folder='.file-tree button[title="scripts"]';
const script='.file-tree button[title="scripts/ui-audio.ts"]';
assert(await js('!!document.querySelector('+JSON.stringify(script)+')'));
await click(folder);await wait('!document.querySelector('+JSON.stringify(script)+')');
await click(folder);await wait('!!document.querySelector('+JSON.stringify(script)+')');
await click(script);await wait('!!document.querySelector(".document-tab.active")?.textContent?.includes("ui-audio.ts")');
await js('document.querySelector('+JSON.stringify(script)+').dispatchEvent(new MouseEvent("contextmenu",{bubbles:true,clientX:120,clientY:200}));void 0');
await wait('!!document.querySelector(".file-context-menu")');
const treeEvidence=await js('({retainedRows:window.treeRows.length,active:document.querySelector(".document-tab.active")?.textContent,menu:document.querySelector(".file-context-menu")?.textContent})');
assert(treeEvidence.menu.includes('重命名'));write('tree-interaction',treeEvidence);
await click('.activity-bar button[aria-label="搜索"]');await wait('document.querySelector(\\'.activity-bar button[aria-label="搜索"]\\')?.getAttribute("aria-pressed")==="true"');
await js('document.querySelector(\\'.activity-bar button[aria-label="资源管理器"]\\').focus();void 0');win.webContents.sendInputEvent({type:'keyDown',keyCode:'Space'});win.webContents.sendInputEvent({type:'keyUp',keyCode:'Space'});await wait('document.querySelector(\\'.activity-bar button[aria-label="资源管理器"]\\')?.getAttribute("aria-pressed")==="true"');
await js('document.querySelector(\\'.activity-bar button[aria-label="搜索"]\\').focus();void 0');win.webContents.sendInputEvent({type:'keyDown',keyCode:'Enter'});win.webContents.sendInputEvent({type:'keyUp',keyCode:'Enter'});await wait('document.querySelector(\\'.activity-bar button[aria-label="搜索"]\\')?.getAttribute("aria-pressed")==="true"');
await click('.activity-bar button[aria-label="资源管理器"]');await wait('!!document.querySelector(".file-tree")');
const initiallyMaximized=win.isMaximized();await click('.window-controls button:nth-child(2)');await wait('document.querySelector(".window-controls button:nth-child(2)")?.getAttribute("aria-label")==='+JSON.stringify(initiallyMaximized?'最大化窗口':'还原窗口'));assert.equal(win.isMaximized(),!initiallyMaximized);await click('.window-controls button:nth-child(2)');await wait('document.querySelector(".window-controls button:nth-child(2)")?.getAttribute("aria-label")==='+JSON.stringify(initiallyMaximized?'还原窗口':'最大化窗口'));assert.equal(win.isMaximized(),initiallyMaximized);
write('chrome-interaction',{click:true,space:true,enter:true,maximizeRestore:true,initiallyMaximized});
cases.push({id:'same-real-Workbench-parent-30-cycles120-committed-ticks120-composed-captures-live-DPI-transition-and-retirement',status:'PASS',cycles:cycles.length,frames:cycles.reduce((n,c)=>n+c.completedFrames,0),ticks:cycles.reduce((n,c)=>n+c.committedTicks,0),parent:{pid:process.pid,creationTime:identity.creationTime},warmClosed});
}catch(e){failure=String(e.stack??e);write('failure-state',await read().catch(e=>String(e)));write('failure-dom',await js('document.body.innerText').catch(e=>String(e)));write('failure-fonts',await js('[...document.fonts].map(f=>({family:f.family,status:f.status}))').catch(e=>String(e)));if(win)writeFileSync(out+'/failed.png',(await win.webContents.capturePage()).toPNG());}finally{await call('runtime.stop').catch(e=>errors.push(String(e)));write('workbench-result',{status:failure?'FAIL':'PASS',cases,failure,errors,consoleErrors,cycles:cycles.length,repetition:${repetition},versions:process.versions,fullWorkbench:true,physicalOsInput:false,qualification:'NOT_RUN',scope:'UI-only actual complete Workbench lifecycle with observer-owned pixel readback; original alpha/ink assertions and composed captures retained. Product canvas context options unchanged; observer pixel storage retired before post-close metrics. Same parent PID+birth; ordinary live SDK text, actual Chromium zoom/devicePixelRatio rotation and in-session transitions;120 completed changing composed row captures/cycle. DOM text and committed tick observations are separate from capture timestamps; bounded duplicate captures are recorded and do not count toward120 distinct frames. Raw Electron working sets only, not full process-tree RSS/CPU/GPU/audio32 frozen qualification. Source and explicit scene replacement remain separate.'});win?.destroy();app.exit(failure?1:0);}}

app.on('browser-window-created',(_e,w)=>{win=w;w.webContents.on('console-message',(_event,level,message)=>{if(level>=2)consoleErrors.push({level,message});});w.webContents.once('did-finish-load',()=>{w.showInactive();void probe();});});
await import(pathToFileURL(appRoot+'/dist/electron/main/main.js').href);
`,
);
const syntax = spawnSync(process.execPath, ['--check', entry], { encoding: 'utf8', windowsHide: true });
assert.equal(syntax.status, 0, syntax.stderr);
files.push(entry);
async function processRun(
  executable: string,
  args: string[],
  env: NodeJS.ProcessEnv,
  name: string,
  timeout: number,
) {
  const started = Date.now(),
    child = spawn(executable, args, {
      env,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
  let stdout = '',
    stderr = '';
  child.stdout.on('data', (data) => {
    stdout = (stdout + data).slice(-200000);
    if (name === 'process') process.stdout.write(data);
  });
  child.stderr.on('data', (data) => {
    stderr = (stderr + data).slice(-200000);
  });
  const timer = setTimeout(() => child.kill(), timeout);
  const exit = await new Promise<number | null>((yes, no) => {
    child.on('close', yes);
    child.on('error', no);
  }).finally(() => clearTimeout(timer));
  const path = join(out, name + '.json');
  writeFileSync(
    path,
    JSON.stringify(
      {
        executable,
        args,
        exit,
        stdout,
        stderr,
        elapsedMs: Date.now() - started,
      },
      null,
      2,
    ),
  );
  files.push(path);
  return { exit, stdout, stderr };
}
await runEngineGate(
  'R16',
  'r16-game-ui-audio/1',
  'ui2-workbench-runtime-consumers-repetition-' + repetition,
  'ACTUAL_PRODUCT_WORKBENCH_UI_ONLY_LIFECYCLE_NOT_FULL_QUALIFICATION',
  [
    {
      id: 'isolated-current-development-build-and-real-Workbench-UI2',
      async run() {
        const reuseReceipt = process.env.AIGAME_R16_REUSE_RECEIPT;
        if (reuseReceipt) {
          const prior = JSON.parse(readFileSync(reuseReceipt, 'utf8'));
          assert.equal(prior.status, 'PASS');
          assert.deepEqual(prior.changedInputs, []);
          for (const [path, expected] of Object.entries(prior.hashes))
            assert.equal(hashFile(path), expected, path);
          const priorRoot = join(dirname(prior.cases[0].details.receipt), 'app/dist/electron');
          let verifiedArtifacts = 0;
          for (const [path, expected] of Object.entries(prior.artifactHashes)) {
            if (!resolve(path).startsWith(resolve(priorRoot) + '\\')) continue;
            assert.equal(hashFile(path), expected, path);
            verifiedArtifacts++;
          }
          assert(verifiedArtifacts > 0);
          mkdirSync(dirname(buildRoot), { recursive: true });
          symlinkSync(priorRoot, buildRoot, 'junction');
          const reuse = join(out, 'build-reuse.json');
          writeFileSync(reuse, JSON.stringify({
            receipt: resolve(reuseReceipt), sha256: hashFile(reuseReceipt),
            priorRoot, sourceInputs: Object.keys(prior.hashes).length,
            verifiedArtifacts,
          }, null, 2));
          files.push(reuse, reuseReceipt);
        } else {
          const built = await processRun(
          process.execPath,
          ['scripts/build-electron.mjs'],
          { ...process.env, AIGAME_STUDIO_BUILD_OUTPUT: buildRoot },
          'build',
          300000,
        );
          assert.equal(built.exit, 0, built.stderr);
        }
        files.push(...allFiles(buildRoot));
        const env = { ...process.env };
        delete env.ELECTRON_RUN_AS_NODE;
        for (const key of Object.keys(env))
          if (key.startsWith('AIGAME_STUDIO_') && key.includes('GATE'))
            delete env[key];
        const ran = await processRun(electron, [entry], env, 'process', 600000);
        for (const name of [
          'sizes.json',
          'tree-interaction.json',
          'chrome-interaction.json',
          'viewport-geometry.json',
          'viewport-ui2.png',
          'failure-geometry.json',
          'workbench-result.json',
          'failure-state.json',
          'failure-dom.json',
          'workbench-ui2.png',
          'failed.png',
        ])
          if (existsSync(join(out, name))) files.push(join(out, name));
        files.push(
          ...readdirSync(out)
            .filter(
              (name) =>
                /^paint-reuse-\d+\.json$/.test(name) || /^shell-\d+\.json$/.test(name) ||
                name === 'cycles.json' ||
                name === 'parent-identity.json' ||
                name === 'baseline-fonts.json' ||
                name === 'failure-fonts.json' ||
                /^cycle-\d+-(?:pending\.json|last-row\.png)$/.test(name),
            )
            .map((name) => join(out, name)),
        );
        assert(
          existsSync(join(out, 'workbench-result.json')),
          JSON.stringify(ran),
        );
        const result = JSON.parse(
          readFileSync(join(out, 'workbench-result.json'), 'utf8'),
        );
        assert.equal(ran.exit, 0, JSON.stringify(result));
        assert.equal(result.status, 'PASS');
        assert.equal(result.cases.length, 1);
        assert.equal(result.cycles, 30);
        assert(
          result.cases.every((c: { status: string }) => c.status === 'PASS'),
        );
        assert.equal(result.errors.length, 0);
        assert.equal(
          result.consoleErrors.filter((e: { level: number }) => e.level >= 3)
            .length,
          0,
        );
        return {
          receipt: join(out, 'workbench-result.json'),
          cases: 1,
          cycles: 30,
          fullWorkbench: true,
        };
      },
    },
  ],
  [...new Set(inputs)],
  () => files,
);
