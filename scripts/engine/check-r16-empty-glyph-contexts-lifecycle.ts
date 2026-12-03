import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import { hashFile, runEngineGate } from "./evidence.ts";
import { verifiedRustRegression } from "../r10/architecture-rust-regression.ts";
import { ownedProcessObserverSource } from './owned-process-observer-source.ts';
import { perRecordObserverSource, reconstructLifecycleRecords } from './lifecycle-record-writes.ts';
import {
  readObservedCanvasPixels,
  retireObservedCanvasPixels,
} from "./ui2-canvas-observer.ts";
const contextSpec = JSON.parse(readFileSync('docs/testing/R16-EMPTY-GLYPH-CONTEXTS.json','utf8'));
assert.equal(hashFile(contextSpec.product),contextSpec.sha256);
assert.equal(hashFile(contextSpec.candidate),contextSpec.candidateSha256);
assert(!process.argv[4], 'Candidate build cannot reuse baseline bundle');
const repetition = Number(process.argv[2] ?? 1);
assert([1, 2, 3].includes(repetition));
const dpi = 1;
const sourceReceiptPath = process.argv[3];
assert(sourceReceiptPath, "Pass current public delivery receipt");
const sourceReceipt = JSON.parse(readFileSync(sourceReceiptPath, "utf8"));
assert.equal(sourceReceipt.status, "PASS");
for (const [p, h] of Object.entries({
  ...sourceReceipt.hashes,
  ...sourceReceipt.artifactHashes,
}))
  assert.equal(hashFile(p), h, p);
const sourceProject = dirname(
  sourceReceipt.cases.find(
    (c: { id: string }) => c.id === "ordinary-project10-mixed-sdk-player15",
  ).details.package,
);
const rust = verifiedRustRegression();
mkdirSync("artifacts/engine-functional/r16-empty-glyph-contexts-lifecycle", {
  recursive: true,
});
const out = mkdtempSync(
  resolve("artifacts/engine-functional/r16-empty-glyph-contexts-lifecycle/run-"),
);
const appRoot = join(out, "app"),
  root = join(out, "project"),
  buildRoot = join(appRoot, "dist/electron");
mkdirSync(appRoot, { recursive: true });
cpSync(sourceProject, root, { recursive: true });
writeFileSync(
  join(root, "scripts/ui-audio.ts"),
  readFileSync(join(root, "scripts/ui-audio.ts"), "utf8").replace(
    "if(ctx.tick%60===0)ctx.writeField('fixture:row-000','instance:ui','/text','当前 Tick '+ctx.tick);",
    "ctx.writeField('fixture:row-000','instance:ui','/text','帧'+ctx.tick);",
  ),
);
// Isolated development composition: shared read-only installation inputs, no
// copied credentials and no package/install/restart of the user's active app.
for (const name of ["target", "templates", "schemas", "third-party", "assets"])
  symlinkSync(resolve(name), join(appRoot, name), "junction");
const files: string[] = [];
const allFiles = (dir: string) =>
  readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile())
    .map((e) => join(e.parentPath, e.name));
const inputs = [
  "docs/testing/R16-EMPTY-GLYPH-CONTEXTS-LIFECYCLE.json",
  "docs/testing/R16-EMPTY-GLYPH-CONTEXTS.json",
  "D:/game-creator/artifacts/engine-functional/r16-empty-glyph-contexts/build-isolated.mjs",
  "D:/game-creator/artifacts/engine-functional/r16-empty-glyph-contexts/candidate.ts",
  "D:/game-creator/artifacts/engine-functional/r16-empty-glyph-contexts/original-lifecycle.ts",
  "D:/game-creator/artifacts/engine-functional/r16-empty-glyph-contexts/original-build.mjs",
  ...allFiles("studio"),
  ...allFiles("schemas"),
  ...allFiles("templates"),
  ...allFiles(root).filter(
    (p) => !p.includes(".aigame\\local") && !p.includes(".aigame/local"),
  ),
  "scripts/build-electron.mjs",
  "scripts/mikktspace-bundle-plugin.mjs",
  "scripts/copy-installed-authoring-fixtures.mjs",
  "scripts/engine/check-r16-empty-glyph-contexts-lifecycle.ts",
  "scripts/engine/evidence.ts",
  sourceReceiptPath,
  "scripts/engine/owned-process-tree.py",
  "scripts/engine/owned-process-observer-source.ts",
  "scripts/engine/lifecycle-record-writes.ts",
  "docs/testing/R16-RECORD-WRITES-ADOPTION.json",
  "scripts/engine/ui2-canvas-observer.ts",
  "docs/testing/R16-UI-AUDIO-CYCLE-MEASUREMENT.json",
  "docs/testing/R16-LONG-LIFECYCLE-OBSERVATION.json",
  "scripts/engine/check-r16-studio-stable-poll.ts",
  "package-lock.json",
  "third-party/ai-game-sans-sc/AIGameSansSC.ttf",
  rust.report,
  ...Object.keys(rust.binaries),
  "target/debug/ui-runtime-v2.exe",
  "target/debug/studio-host-clock.exe",
];
const electron = createRequire(import.meta.url)("electron") as string;
inputs.push(electron);
const entry = join(out, "probe.mjs");
writeFileSync(
  entry,
  `
import assert from 'node:assert/strict';import {writeFileSync} from 'node:fs';import {pathToFileURL} from 'node:url';import {app,nativeImage} from 'electron';import {createHash} from 'node:crypto';import {execFile} from 'node:child_process';
const out=${JSON.stringify(out)},root=${JSON.stringify(root)},appRoot=${JSON.stringify(appRoot)};
process.env.AIGAME_STUDIO_ROOT=appRoot;process.env.AIGAME_STUDIO_USER_DATA=out+'/user-data';process.env.AIGAME_STUDIO_UI2_GATE_PROJECT=root;delete process.env.AIGAME_STUDIO_OPEN_PROJECT;
app.commandLine.appendSwitch('force-device-scale-factor',${JSON.stringify(String(dpi))});
let win,started=false;const cases=[],errors=[],consoleErrors=[],cycles=[];
const write=(name,value)=>writeFileSync(out+'/'+name+'.json',JSON.stringify(value,null,2));
const js=code=>win.webContents.executeJavaScript(code);
const wait=async(code)=>{let last;for(let i=0;i<400;i++){last=await js(code);if(last)return last;await new Promise(r=>setTimeout(r,25));}throw Error('Timed out '+code+' last='+JSON.stringify(last));};
const read=()=>js(\`(()=>{const surface=document.querySelector('[data-game-ui]'),row=document.querySelector('[data-ui-id="row-000"]');const c=row?.querySelector('canvas');const r=surface?.getBoundingClientRect();let ink=0;if(c){const bytes=(${readObservedCanvasPixels.toString()})(c,(window.ui2PixelObserver??={})).data;for(let i=3;i<bytes.length;i+=4)if(bytes[i])ink++;const measuredBytes=bytes.byteLength;bytes.buffer.transfer(0);if(bytes.byteLength!==0)throw Error('UI_OBSERVER_READBACK_NOT_RELEASED');const accounting=window.ui2ReadbackAccounting??={reads:0,releasedBytes:0};accounting.reads++;accounting.releasedBytes+=measuredBytes;}const state={ready:surface?.dataset.gameUi,text:row?.getAttribute('aria-label'),nodes:document.querySelectorAll('[data-ui-id]').length,viewport:r?[r.width,r.height]:null,dpi:devicePixelRatio,ink,status:document.querySelector('.game-runtime-editor header [data-status]')?.textContent,uiErrors:[...document.querySelectorAll('[role="alert"],.native-game-ui-status')].map(e=>e.textContent),workbench:!!document.querySelector('.ide-shell-v2'),engineViewport:!!document.querySelector('.game-runtime-editor .engine-viewport')};window.ui2PreviousReadText=state.text;return state;})()\`);
const click=async selector=>{const point=await js('(()=>{const e=document.querySelector('+JSON.stringify(selector)+');if(!e)throw Error("Missing control");const r=e.getBoundingClientRect();return{x:(r.x+r.width/2),y:(r.y+r.height/2)}})()');point.x=Math.round(point.x*win.webContents.getZoomFactor());point.y=Math.round(point.y*win.webContents.getZoomFactor());win.webContents.sendInputEvent({type:'mouseDown',...point,button:'left',clickCount:1});win.webContents.sendInputEvent({type:'mouseUp',...point,button:'left',clickCount:1});return point;};
const call=async(command,input={})=>js('(async()=>{const r=await window.aiGameStudio.workspace.execute('+JSON.stringify(command)+','+JSON.stringify(input)+');if(!r.ok)throw Error(JSON.stringify(r.error));return r.value.data;})()');
const ui=async(command,input={})=>js('(async()=>{const r=await window.aiGameStudio.workspace.nativeUi('+JSON.stringify(root)+','+JSON.stringify('runtime.ui.'+command)+','+JSON.stringify(input)+');if(!r.ok)throw Error(JSON.stringify(r.error));return r.value;})()');
async function probe(){if(started)return;started=true;let failure;try{
await wait("!!document.querySelector('.ide-shell-v2 .titlebar-run button[title=运行游戏]')");
await win.webContents.insertCSS('.game-runtime-editor > .engine-viewport{width:1280px;height:720px;min-width:1280px;min-height:720px}');
await js("window.lifecycleRuntime=null;window.lifecycleUnsubscribe=window.aiGameStudio.workspace.onRuntimeState(s=>{window.lifecycleRuntime={tick:s.tick,status:s.status,sessionId:s.sessionId,generation:s.generation}});void 0");
await js(\`(()=>{const NativeContext=window.AudioContext,live=new Map();let serial=0,starts=0,stops=0,decodes=0;window.AudioContext=class extends NativeContext{constructor(...a){super(...a);this.measureId=++serial;live.set(this.measureId,this);}async close(){await super.close();live.delete(this.measureId);}createBufferSource(){const s=super.createBufferSource(),start=s.start.bind(s),stop=s.stop.bind(s);s.start=(...a)=>{starts++;return start(...a)};s.stop=(...a)=>{stops++;return stop(...a)};return s;}};const decode=OfflineAudioContext.prototype.decodeAudioData;OfflineAudioContext.prototype.decodeAudioData=function(...a){decodes++;return decode.apply(this,a)};window.cycleAudio=()=>({starts,stops,decodes,contexts:[...live].map(([id,c])=>({id,state:c.state,rate:c.sampleRate})),liveCursors:starts-stops});})()\`);
${perRecordObserverSource(ownedProcessObserverSource(resolve('scripts/engine/owned-process-tree.py')))}
const initialTree=await tree('initial');write('initial-process-tree',initialTree);
const identity=app.getAppMetrics().find(m=>m.pid===process.pid);assert(identity&&Number.isFinite(identity.creationTime));write('parent-identity',{pid:process.pid,creationTime:identity.creationTime});
const baselineFonts=await js('[...document.fonts].map(f=>({family:f.family,status:f.status}))');write('baseline-fonts',baselineFonts);assert.equal(baselineFonts.filter(f=>f.family.startsWith('NativeUiPinned')).length,0);const tokens=new Set();let warmClosed;if(!win.webContents.debugger.isAttached())win.webContents.debugger.attach('1.3');const screenshot=async rect=>Buffer.from((await win.webContents.debugger.sendCommand('Page.captureScreenshot',{format:'png',fromSurface:true,captureBeyondViewport:false,clip:{...rect,scale:1}})).data,'base64');
const scale=async d=>{win.webContents.setZoomFactor(d);win.setContentSize(Math.round(2000*d),Math.round(1600*d));await wait('devicePixelRatio==='+d);await js('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');};
for(let cycle=0;cycle<30;cycle++){
 const dpi=[1,1.5,2][cycle%3];await scale(dpi);const openedAt=performance.now();await click('.titlebar-run button[title="运行游戏"]');await wait("document.querySelector('[data-game-ui]')?.dataset.gameUi==='ready'");
 await wait('window.cycleAudio().liveCursors===32');const audioReady=await js('window.cycleAudio()');assert.equal(audioReady.contexts.length,1);assert.equal(audioReady.decodes,(cycle+1)*4);assert.equal(audioReady.starts,(cycle+1)*32);
 const initial=await read();assert.deepEqual(initial.viewport,[1280,720]);assert.equal(initial.dpi,dpi);assert.equal(initial.uiErrors.length,0);const summary=await ui('current');assert(!tokens.has(summary.token));tokens.add(summary.token);
 const liveFonts=await js('[...document.fonts].map(f=>({family:f.family,status:f.status}))');assert.equal(liveFonts.filter(f=>f.family.startsWith('NativeUiPinned')).length,1);const firstRuntime=await js('window.lifecycleRuntime');assert(firstRuntime&&Number.isInteger(firstRuntime.tick));const frames=[];let previousPixels='';let expectedDpi=dpi;await js("window.ui2PreviousReadText=''");
 for(let frame=0;frame<120;frame++){
  if(frame===60){expectedDpi=[1,1.5,2][(cycle+1)%3];await scale(expectedDpi);}
  await wait("document.querySelector('[data-ui-id=row-000]')?.getAttribute('aria-label')!==window.ui2PreviousReadText");
  await js('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');
  const state=await read();assert.equal(state.ready,'ready');assert.deepEqual(state.viewport,[1280,720]);assert.equal(state.dpi,expectedDpi);assert.equal(state.nodes,24);assert.equal(state.uiErrors.length,0);assert(state.ink>0&&/^帧[0-9]+$/.test(state.text));
  const rect=await js("(()=>{const r=document.querySelector('[data-ui-id=row-000]').getBoundingClientRect(),c=document.querySelector('[data-ui-id=row-000] canvas');return{x:r.x,y:r.y,width:200,height:r.height,canvasWidth:c.width,nodeWidth:r.width}})()");
  assert.equal(rect.canvasWidth,Math.ceil(rect.nodeWidth*expectedDpi));
  const z=win.webContents.getZoomFactor();let image,pixels;const captures=[];
  for(let attempt=0;attempt<20;attempt++){
   image=await screenshot({x:Math.round(rect.x*z),y:Math.round(rect.y*z),width:Math.round(rect.width*z),height:Math.round(rect.height*z)});
   assert.equal(image.readUInt32BE(16),Math.round(200*expectedDpi));pixels=createHash('sha256').update(image).digest('hex');captures.push({attempt,completedAt:performance.now(),sha256:pixels,observedText:await js("document.querySelector('[data-ui-id=row-000]')?.getAttribute('aria-label')")});
   if(pixels!==previousPixels)break;
   await js('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');
  }
  assert.notEqual(pixels,previousPixels,'120 distinct completed composed frames required; stale captures remain in raw attempt trace');

  const audio=await js('window.cycleAudio()');assert.equal(audio.liveCursors,32);assert.equal(audio.starts,audioReady.starts);assert.equal(audio.decodes,audioReady.decodes);
  const runtime=await js('window.lifecycleRuntime');frames.push({frame,captures,dpi:state.dpi,text:state.text,committedTick:runtime.tick,completedAt:performance.now(),captureSha256:pixels,captureBytes:image.length,physical:[image.readUInt32BE(16),image.readUInt32BE(20)]});previousPixels=pixels;
  if(frame%30===29)write('cycle-'+cycle+'-pending',{cycle,frames});if(frame===119)writeFileSync(out+'/cycle-'+cycle+'-last-row.png',image);
 }
 await click('.titlebar-run button[title="暂停"]');await wait("document.querySelector('.game-runtime-editor header [data-status]')?.textContent==='paused'");const runtime=await js('window.lifecycleRuntime');assert(runtime.tick-firstRuntime.tick>=120);
 if(cycle<3){
  await js('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');
  const geometry=async()=>js("(()=>{const r=document.querySelector('[data-ui-id=row-001]').getBoundingClientRect();return{x:r.x,y:r.y,width:200,height:r.height,text:document.querySelector('[data-ui-id=row-001]').getAttribute('aria-label'),dpi:devicePixelRatio}})()");
  const before=await geometry(),z=win.webContents.getZoomFactor(),clip=Object.fromEntries(Object.entries({x:before.x,y:before.y,width:before.width,height:before.height}).map(([k,v])=>[k,Math.round(v*z)]));
  const electron=(await win.webContents.capturePage(clip)).toPNG(),cdp=await screenshot(clip),after=await geometry();
  writeFileSync(out+'/capture-pair-'+expectedDpi+'-cdp.png',cdp);writeFileSync(out+'/capture-pair-'+expectedDpi+'-electron.png',electron);write('capture-pair-'+expectedDpi+'-geometry',{cycle,before,after,clip,zoom:z,pausedTick:runtime.tick});
  assert.deepEqual(after,before,'Static paired capture geometry changed');assert.deepEqual(nativeImage.createFromBuffer(cdp).toBitmap(),nativeImage.createFromBuffer(electron).toBitmap());
 }

 const beforeCloseTree=await tree('before-close-'+cycle),beforeCloseMain=process.memoryUsage();const beforeClose=app.getAppMetrics(),closeAt=performance.now();await click('.titlebar-run button[title="停止"]');await wait("!document.querySelector('[data-game-ui]')");await wait("[...document.fonts].filter(f=>f.family.startsWith('NativeUiPinned')).length===0");assert.equal(await ui('current'),null);
 const stale=await js('(async()=>window.aiGameStudio.workspace.nativeUiResource('+JSON.stringify(root)+','+JSON.stringify(summary.token)+',"font:noto-sans-sc"))()');assert.equal(stale.ok,false);assert.equal(stale.error.code,'NATIVE_UI_SESSION_STALE');
 await wait('window.cycleAudio().contexts.length===0&&window.cycleAudio().liveCursors===0');const audioClosed=await js('window.cycleAudio()');
 const retiredObserver=await js(\`(${retireObservedCanvasPixels.toString()})(window.ui2PixelObserver??={})\`);assert.deepEqual(retiredObserver,{width:0,height:0});
 const closedFonts=await js('[...document.fonts].map(f=>({family:f.family,status:f.status}))');const closedAt=performance.now(),afterClose=app.getAppMetrics(),parent=afterClose.find(m=>m.pid===process.pid);assert.equal(parent.creationTime,identity.creationTime);warmClosed??=afterClose;
 const afterCloseTree=await tree('after-close-'+cycle);const nativeBefore=beforeCloseTree.processes.filter(p=>/^(?:game-runtime|ui-runtime-v2)[.]exe$/i.test(p.name));assert(nativeBefore.length>=2);for(const p of nativeBefore)assert(!afterCloseTree.processes.some(n=>n.pid===p.pid&&n.birthFileTime100ns===p.birthFileTime100ns),'Native session child still live after stop');assert(!beforeCloseTree.processes.some(p=>p.name==='studio-host-clock.exe'),'Host clock still live after pause');assert(!afterCloseTree.processes.some(p=>p.name==='studio-host-clock.exe'),'Host clock still live after stop');
 const afterCloseMain=process.memoryUsage(),rendererHeap=await js('performance.memory?{used:performance.memory.usedJSHeapSize,total:performance.memory.totalJSHeapSize}:null');const sample={beforeCloseMain,afterCloseMain,rendererHeap,retiredObserver,audioReady,audioClosed,beforeCloseTree,afterCloseTree,cycle,dpi,liveFonts,closedFonts,liveTransitionDpi:expectedDpi,parent:{pid:process.pid,creationTime:parent.creationTime},token:summary.token,firstTick:firstRuntime.tick,lastTick:runtime.tick,committedTicks:runtime.tick-firstRuntime.tick,completedFrames:frames.length,closeMs:closedAt-closeAt,totalMs:closedAt-openedAt,beforeClose,afterClose,frames};cycles.push(sample);write('cycle-'+cycle,sample);console.log(JSON.stringify({phase:'ui2-workbench-lifecycle',repetition:${repetition},cycle:cycle+1,total:30,ticks:sample.committedTicks,frames:sample.completedFrames}));
}
cases.push({id:'same-real-Workbench-parent-30-cycles120-committed-ticks120-composed-captures-live-DPI-transition-and-retirement',status:'PASS',cycles:cycles.length,frames:cycles.reduce((n,c)=>n+c.completedFrames,0),ticks:cycles.reduce((n,c)=>n+c.committedTicks,0),parent:{pid:process.pid,creationTime:identity.creationTime},warmClosed});
}catch(e){failure=String(e.stack??e);write('failure-state',await read().catch(e=>String(e)));write('failure-dom',await js('document.body.innerText').catch(e=>String(e)));write('failure-fonts',await js('[...document.fonts].map(f=>({family:f.family,status:f.status}))').catch(e=>String(e)));if(win)writeFileSync(out+'/failed.png',(await win.webContents.capturePage()).toPNG());}finally{await call('runtime.stop').catch(e=>errors.push(String(e)));write('workbench-result',{status:failure?'FAIL':'PASS',cases,failure,errors,consoleErrors,cycles:cycles.length,repetition:${repetition},versions:process.versions,fullWorkbench:true,physicalOsInput:false,qualification:'NOT_RUN',scope:'Mixed UI200/audio32 actual complete Workbench lifecycle. Same parent PID+birth; ordinary live SDK text, actual Chromium zoom/devicePixelRatio rotation and in-session transitions;120 completed changing composed row captures/cycle. DOM text and committed tick observations are separate from capture timestamps; bounded duplicate captures are recorded and do not count toward120 distinct frames. Independent observer canvas readback retired before RSS; product canvas readback options unchanged. CDP surface PNG capture avoids per-frame Electron NativeImage allocations; three DPI static game-row pixel pairs match original capturePage. Every120 distinct composed captures and first-warm32MiB budget retained. Win32 owned process-tree sampled RSS and private bytes, root PID+birth; no forced GC. Not steady CPU/GPU/latency or whole R16 qualification. Source and explicit scene replacement remain separate.'});win?.destroy();app.exit(failure?1:0);}}

app.on('browser-window-created',(_e,w)=>{win=w;w.webContents.on('console-message',(_event,level,message)=>{if(level>=2)consoleErrors.push({level,message});});w.webContents.once('did-finish-load',()=>{w.showInactive();void probe();});});
await import(pathToFileURL(appRoot+'/dist/electron/main/main.js').href);
`,
);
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
      stdio: ["ignore", "pipe", "pipe"],
    });
  let stdout = "",
    stderr = "";
  child.stdout.on("data", (data) => {
    stdout = (stdout + data).slice(-200000);
    if (name === "process") process.stdout.write(data);
  });
  child.stderr.on("data", (data) => {
    stderr = (stderr + data).slice(-200000);
  });
  const timer = setTimeout(() => child.kill(), timeout);
  const exit = await new Promise<number | null>((yes, no) => {
    child.on("close", yes);
    child.on("error", no);
  }).finally(() => clearTimeout(timer));
  const path = join(out, name + ".json");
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
  "R16",
  "r16-game-ui-audio/1",
  "empty-glyph-contexts-lifecycle-repetition-" + repetition,
  "ISOLATED_EMPTY_CONTEXT_CANDIDATE_FULL_WORKBENCH_NOT_PRODUCT_QUALIFICATION",
  [
    {
      id: "isolated-current-development-build-and-real-Workbench-UI2",
      async run() {
        const reuseReceipt = process.argv[4];
        if (reuseReceipt) {
          const prior = JSON.parse(readFileSync(reuseReceipt, "utf8"));
          assert.deepEqual(prior.changedInputs, []);
          assert.equal(
            prior.cases[0].status,
            "PASS",
            "Reuse only the completed functional build; no prior memory pass is implied",
          );
          const snapshots = JSON.parse(
            readFileSync(
              join(dirname(reuseReceipt), "failure-snapshots.json"),
              "utf8",
            ),
          );
          for (const [path, hash] of Object.entries(prior.hashes)) {
            if (resolve(path) === resolve(process.argv[1]!))
              assert.equal(hashFile(snapshots[path].snapshot), hash);
            else assert.equal(hashFile(path), hash, path);
          }
          const priorRoot = join(
            dirname(prior.cases[0].details.receipt),
            "app/dist/electron",
          );
          let verifiedArtifacts = 0;
          for (const [path, hash] of Object.entries(prior.artifactHashes)) {
            if (!resolve(path).startsWith(resolve(priorRoot) + "\\")) continue;
            assert.equal(hashFile(path), hash, path);
            verifiedArtifacts++;
          }
          assert(verifiedArtifacts > 0);
          mkdirSync(dirname(buildRoot), { recursive: true });
          symlinkSync(priorRoot, buildRoot, "junction");
          const path = join(out, "build-reuse.json");
          writeFileSync(
            path,
            JSON.stringify(
              {
                receipt: reuseReceipt,
                sha256: hashFile(reuseReceipt),
                priorRoot,
                verifiedArtifacts,
                measurementScriptRevisionChanged: true,
                memoryQualification: "NOT_REUSED",
              },
              null,
              2,
            ),
          );
          files.push(path, reuseReceipt);
        } else {
          const built = await processRun(
            process.execPath,
            ["D:/game-creator/artifacts/engine-functional/r16-empty-glyph-contexts/build-isolated.mjs"],
            { ...process.env, AIGAME_STUDIO_BUILD_OUTPUT: buildRoot },
            "build",
            300000,
          );
          assert.equal(built.exit, 0, built.stderr);
          const source = readFileSync(contextSpec.candidate, 'utf8');
          const maps = allFiles(buildRoot).filter(p=>p.endsWith('.map'));
          assert(maps.some(p=>JSON.parse(readFileSync(p,'utf8')).sourcesContent?.includes(source)), 'Candidate exact source absent from build maps');
        }
        files.push(...allFiles(buildRoot));
        const env = { ...process.env };
        delete env.ELECTRON_RUN_AS_NODE;
        for (const key of Object.keys(env))
          if (key.startsWith("AIGAME_STUDIO_") && key.includes("GATE"))
            delete env[key];
        const ran = await processRun(electron, [entry], env, "process", 600000);
        for (const name of [
          "initial-process-tree.json",
          "process-observations.json",
          "sizes.json",
          "viewport-geometry.json",
          "viewport-ui2.png",
          "failure-geometry.json",
          "workbench-result.json",
          "failure-state.json",
          "failure-dom.json",
          "workbench-ui2.png",
          "failed.png",
        ])
          if (existsSync(join(out, name))) files.push(join(out, name));
        files.push(
          ...readdirSync(out)
            .filter(
              (name) =>
                name === "cycles.json" ||
                /^cycle-\d+[.]json$/.test(name) ||
                /^process-observation-.*[.]json$/.test(name) ||
                /^capture-pair-.*[.]png$/.test(name) ||
                name === "parent-identity.json" ||
                name === "baseline-fonts.json" ||
                name === "failure-fonts.json" ||
                /^cycle-\d+-(?:pending\.json|last-row\.png)$/.test(name),
            )
            .map((name) => join(out, name)),
        );
        // Raw records and failures are registered before attempting reconstruction.
        // The measured child is terminal; aggregate allocation is outside its RSS.
        try {
          const records = reconstructLifecycleRecords(out);
          writeFileSync(join(out, "reconstruction.json"), JSON.stringify({
            ...records, childExit: ran.exit, afterChildExit: true,
          }, null, 2));
          assert.equal(records.cycles, 30);
          assert.equal(records.observations, 61);
        } finally {
          for (const name of ["cycles.json", "process-observations.json", "reconstruction.json"])
            if (existsSync(join(out, name))) files.push(join(out, name));
        }
        assert(
          existsSync(join(out, "workbench-result.json")),
          JSON.stringify(ran),
        );
        const result = JSON.parse(
          readFileSync(join(out, "workbench-result.json"), "utf8"),
        );
        assert.equal(ran.exit, 0, JSON.stringify(result));
        assert.equal(result.status, "PASS");
        assert.equal(result.cases.length, 1);
        assert.equal(result.cycles, 30);
        assert(
          result.cases.every((c: { status: string }) => c.status === "PASS"),
        );
        assert.equal(result.errors.length, 0);
        assert.equal(
          result.consoleErrors.filter((e: { level: number }) => e.level >= 3)
            .length,
          0,
        );
        return {
          receipt: join(out, "workbench-result.json"),
          cases: 1,
          cycles: 30,
          fullWorkbench: true,
        };
      },
    },
    {
      id: "all30-post-close-process-tree-growth-and-close-budgets",
      run() {
        const cycles = JSON.parse(
          readFileSync(join(out, "cycles.json"), "utf8"),
        ) as Array<{
          cycle: number;
          closeMs: number;
          audioReady: { starts: number; decodes: number; liveCursors: number };
          audioClosed: { liveCursors: number; contexts: unknown[] };
          afterCloseTree: {
            rssBytes: number;
            rootBirth: string;
            processes: Array<{ status: string }>;
          };
        }>;
        assert.equal(cycles.length, 30);
        const warm = cycles[0]!.afterCloseTree,
          measurements = cycles.map((c) => ({
            cycle: c.cycle,
            closeMs: c.closeMs,
            rssMiB: c.afterCloseTree.rssBytes / 1048576,
            growthMiB: (c.afterCloseTree.rssBytes - warm.rssBytes) / 1048576,
            rootBirth: c.afterCloseTree.rootBirth,
            audio: c.audioClosed,
          }));
        const path = join(out, "cycle-budgets.json");
        writeFileSync(
          path,
          JSON.stringify(
            {
              measurements,
              postCycleGrowthBudgetMiB: 32,
              closeBudgetMs: 2000,
              scope:
                "Every post-close process-tree sum, no forced GC or favorable final-only selection; peak/cold and complete qualification separate",
            },
            null,
            2,
          ),
        );
        files.push(path);
        for (const c of cycles) {
          assert.equal(c.afterCloseTree.rootBirth, warm.rootBirth);
          assert(
            c.afterCloseTree.processes.every((p) => p.status === "MEASURED"),
          );
          assert.equal(c.audioReady.liveCursors, 32);
          assert.equal(c.audioClosed.liveCursors, 0);
          assert.equal(c.audioClosed.contexts.length, 0);
        }
        assert(
          measurements.every((c) => c.growthMiB <= 32),
          "Post-cycle RSS growth exceeded32MiB",
        );
        assert(
          measurements.every((c) => c.closeMs <= 2000),
          "Close exceeded2000ms",
        );
        return { measurements: path, cycles: 30 };
      },
    },
  ],
  [...new Set(inputs)],
  () => files,
);
