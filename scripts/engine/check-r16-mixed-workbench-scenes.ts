import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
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
import { join, resolve } from 'node:path';
import { hashFile, runEngineGate } from './evidence.ts';
import { prepareMixedSceneFixture } from './prepare-r16-mixed-scene-fixture.ts';
import { ownedProcessObserverSource } from './owned-process-observer-source.ts';
import { verifiedRustRegression } from '../r10/architecture-rust-regression.ts';
const dpi = Number(process.argv[2] ?? 1);
assert([1, 1.5, 2].includes(dpi));
const rust = verifiedRustRegression();
const buildReceiptPath = process.argv[3] ?? 'artifacts/engine-functional/R16/studio-input-latency/run-CGxm0o/result.json';
const buildReceipt = JSON.parse(readFileSync(buildReceiptPath, 'utf8'));
assert.equal(buildReceipt.status,'PASS'); assert.deepEqual(buildReceipt.changedInputs,[]);
for (const [p,h] of Object.entries({...buildReceipt.hashes,...buildReceipt.artifactHashes})) assert.equal(hashFile(p),h,p);
const priorApp = resolve(buildReceipt.cases[0].details.appRoot ?? 'artifacts/engine-functional/r16-studio-input-latency/run-O7JE2A/app');

mkdirSync('artifacts/engine-functional/r16-mixed-workbench-scenes', {
  recursive: true,
});
const out = mkdtempSync(
  resolve('artifacts/engine-functional/r16-mixed-workbench-scenes/run-'),
);
const appRoot = join(out, 'app'),
  root = join(out, 'project'),
  buildRoot = join(appRoot, 'dist/electron');
mkdirSync(appRoot, { recursive: true });
const fixtureRoot = resolve('artifacts/engine-functional/r16-studio-input-latency/run-O7JE2A/dpi-1-rep-0/project');
cpSync(fixtureRoot, root, { recursive: true });
prepareMixedSceneFixture(root);
// Isolated development composition: shared read-only installation inputs, no
// copied credentials and no package/install/restart of the user's active app.
for (const name of ['templates', 'schemas', 'third-party', 'assets'])
  symlinkSync(resolve(name), join(appRoot, name), 'junction');
symlinkSync(join(priorApp,'target'),join(appRoot,'target'),'junction');
mkdirSync(join(appRoot,'dist'));symlinkSync(join(priorApp,'dist/electron'),buildRoot,'junction');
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
  'scripts/engine/check-r16-mixed-workbench-scenes.ts',
  'scripts/engine/prepare-r16-mixed-scene-fixture.ts',
  'scripts/engine/owned-process-observer-source.ts',
  'scripts/engine/owned-process-tree.py',
  'scripts/fixtures/model-png.ts',
  'docs/testing/R16-MIXED-WORKBENCH-SCENES.json',
  buildReceiptPath,
  ...Object.keys(buildReceipt.hashes),
  ...Object.keys(buildReceipt.artifactHashes),
  'scripts/engine/evidence.ts',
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
import assert from 'node:assert/strict';import {writeFileSync} from 'node:fs';import {pathToFileURL} from 'node:url';import {app} from 'electron';import {execFile} from 'node:child_process';
const out=${JSON.stringify(out)},root=${JSON.stringify(root)},appRoot=${JSON.stringify(appRoot)};
process.env.AIGAME_STUDIO_ROOT=appRoot;process.env.AIGAME_STUDIO_USER_DATA=out+'/user-data';process.env.AIGAME_STUDIO_UI2_GATE_PROJECT=root;delete process.env.AIGAME_STUDIO_OPEN_PROJECT;
app.commandLine.appendSwitch('force-device-scale-factor','1');
let win,started=false;const cases=[],errors=[],consoleErrors=[];
const write=(name,value)=>writeFileSync(out+'/'+name+'.json',JSON.stringify(value,null,2));
const js=code=>win.webContents.executeJavaScript(code);
${ownedProcessObserverSource(resolve('scripts/engine/owned-process-tree.py'))}
const wait=async(code)=>{let last;for(let i=0;i<400;i++){last=await js(code);if(last)return last;await new Promise(r=>setTimeout(r,25));}throw Error('Timed out '+code+' last='+JSON.stringify(last));};
const read=()=>js(\`(()=>{const surface=document.querySelector('[data-game-ui]'),row=document.querySelector('[data-ui-id="row-000"]');const c=row?.querySelector('canvas');const r=surface?.getBoundingClientRect();let ink=0;if(c){const bytes=c.getContext('2d').getImageData(0,0,c.width,c.height).data;for(let i=3;i<bytes.length;i+=4)if(bytes[i])ink++;}return{ready:surface?.dataset.gameUi,text:row?.getAttribute('aria-label'),nodes:document.querySelectorAll('[data-ui-id]').length,viewport:r?[r.width,r.height]:null,dpi:devicePixelRatio,ink,status:document.querySelector('.game-runtime-editor header [data-status]')?.textContent,uiErrors:[...document.querySelectorAll('[role="alert"],.native-game-ui-status')].map(e=>e.textContent),workbench:!!document.querySelector('.ide-shell-v2'),engineViewport:!!document.querySelector('.game-runtime-editor .engine-viewport')}})()\`);
const click=async selector=>{const point=await js('(()=>{const e=document.querySelector('+JSON.stringify(selector)+');if(!e)throw Error("Missing control");const r=e.getBoundingClientRect();return{x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2)}})()');point.x=Math.round(point.x*${dpi});point.y=Math.round(point.y*${dpi});win.webContents.sendInputEvent({type:'mouseDown',...point,button:'left',clickCount:1});win.webContents.sendInputEvent({type:'mouseUp',...point,button:'left',clickCount:1});return point;};
const call=async(command,input={})=>js('(async()=>{const r=await window.aiGameStudio.workspace.execute('+JSON.stringify(command)+','+JSON.stringify(input)+');if(!r.ok)throw Error(JSON.stringify(r.error));return r.value.data;})()');
const ui=async(command,input={})=>js('(async()=>{const r=await window.aiGameStudio.workspace.nativeUi('+JSON.stringify(root)+','+JSON.stringify('runtime.ui.'+command)+','+JSON.stringify(input)+');if(!r.ok)throw Error(JSON.stringify(r.error));return r.value;})()');
const pause=()=>click('.titlebar-run button[title="暂停"]');
const key=async(type,keyCode,modifiers=[])=>{win.webContents.sendInputEvent({type,keyCode,modifiers});await js('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');};
const pointer=async(type)=>{const p=await js("(()=>{const r=document.querySelector('[data-ui-id=row-000]').getBoundingClientRect();return{x:Math.round(r.x+100),y:Math.round(r.y+12)}})()");p.x=Math.round(p.x*${dpi});p.y=Math.round(p.y*${dpi});win.webContents.sendInputEvent({type,...p,button:'left',clickCount:1});await js('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');return p;};
const state=async()=>({...await read(),...await js("({title:document.querySelector('[data-ui-id=title]')?.getAttribute('aria-label'),game:document.querySelector('[data-ui-id=row-001]')?.getAttribute('aria-label'),focus:document.querySelector('[data-ui-focused]')?.dataset.uiId??null,fonts:[...document.fonts].filter(f=>f.family.startsWith('NativeUiPinned')).length,runtime:window.sceneRuntime})")});
const pixels=()=>js("(()=>{const c=document.querySelector('.native-ui2-image').parentElement.querySelector('canvas'),g=c.getContext('2d');return [[.25,.25],[.75,.25],[.25,.75],[.75,.75]].map(([x,y])=>Array.from(g.getImageData(Math.floor(c.width*x),Math.floor(c.height*y),1,1).data))})()");
const screenshot=async(name)=>{const r=await js("document.querySelector('[data-game-ui]').getBoundingClientRect().toJSON()");const png=(await win.webContents.capturePage({x:Math.round(r.x*${dpi}),y:Math.round(r.y*${dpi}),width:1280*${dpi},height:720*${dpi}})).toPNG();assert.equal(png.readUInt32BE(16),1280*${dpi});assert.equal(png.readUInt32BE(20),720*${dpi});writeFileSync(out+'/'+name+'.png',png);};
const mainPixels=[[255,0,0,255],[0,255,0,255],[0,0,255,255],[255,255,255,255]],nextPixels=Array(4).fill([255,0,255,255]);
const transitions=[];
const switchScene=async(code,title,colors,name)=>{
 const previous=await ui('current'),before=await state(),audioBefore=await js('window.sceneAudio()'),treeBefore=await tree(name+'-before');assert.equal(audioBefore.liveCursors,32);assert.equal(audioBefore.contexts.length,1);await key('keyDown',code);
 await wait("document.querySelector('[data-ui-id=title]')?.getAttribute('aria-label')==="+JSON.stringify(title));
 await wait("document.querySelector('[data-game-ui]')?.dataset.gameUi==='ready'");
 await key('keyUp',code);await js('new Promise(r=>setTimeout(r,100))');
 const current=await ui('current'),after=await state();assert.notEqual(current.token,previous.token);assert.notDeepEqual(after.runtime,before.runtime);
 assert(after.runtime.sessionId!==before.runtime.sessionId||after.runtime.generation!==before.runtime.generation,'actual runtime ownership must change');
 assert.equal(after.uiErrors.length,0);assert.equal(after.fonts,1);assert.deepEqual(after.viewport,[1280,720]);assert.equal(after.dpi,${dpi});assert.deepEqual(await pixels(),colors);
 const stale=await js('(async()=>window.aiGameStudio.workspace.nativeUiResource('+JSON.stringify(root)+','+JSON.stringify(previous.token)+',"font:noto-sans-sc"))()');assert.equal(stale.ok,false);assert.equal(stale.error.code,'NATIVE_UI_SESSION_STALE');
 const oldInput=await js('(async()=>window.aiGameStudio.workspace.nativeUi('+JSON.stringify(root)+',"runtime.ui.input",'+JSON.stringify({token:previous.token,event:{type:'key_up',key:'enter'}})+'))()');assert.equal(oldInput.ok,false);assert.equal(oldInput.error.code,'NATIVE_UI_SESSION_STALE');
 await wait('window.sceneAudio().liveCursors===32&&window.sceneAudio().contexts.length===1');
 const audioAfter=await js('window.sceneAudio()'),treeAfter=await tree(name+'-after');
 write('pending-transition',{name,before,after,previous,current,audioBefore,audioAfter,treeBefore,treeAfter});assert.equal(audioAfter.starts,audioBefore.starts+32);assert.equal(audioAfter.stops,audioBefore.stops+32);assert.equal(audioAfter.decodes,audioBefore.decodes+4);
 const delta=audioAfter.events.slice(audioBefore.events.length),oldStops=delta.filter(e=>e.op==='stop'),newStarts=delta.filter(e=>e.op==='start');assert.equal(oldStops.length,32);assert.equal(newStarts.length,32);assert(Math.max(...oldStops.map(e=>delta.indexOf(e)))<Math.min(...newStarts.map(e=>delta.indexOf(e))),'Old sources must stop before replacement starts');
 const oldUi=treeBefore.processes.filter(p=>p.name==='ui-runtime-v2.exe'),oldRuntime=treeBefore.processes.filter(p=>p.name==='game-runtime.exe');assert.equal(oldUi.length,1);assert.equal(oldRuntime.length,1);assert(!treeAfter.processes.some(n=>n.pid===oldUi[0].pid&&n.birthFileTime100ns===oldUi[0].birthFileTime100ns));assert(treeAfter.processes.some(n=>n.pid===oldRuntime[0].pid&&n.birthFileTime100ns===oldRuntime[0].birthFileTime100ns));assert.equal(treeAfter.processes.filter(p=>p.name==='ui-runtime-v2.exe').length,1);
 await screenshot(name);const detail={name,before,after,previous,current,stale,oldInput,audioBefore,audioAfter,treeBefore,treeAfter};transitions.push(detail);cases.push({id:'ordinary-Workbench-SDK-scene-'+name,status:'PASS',...detail});return after;
};
async function probe(){if(started)return;started=true;let failure;try{
await wait("!!document.querySelector('.ide-shell-v2 .titlebar-run button[title=运行游戏]')");
win.webContents.setZoomFactor(${dpi});win.setContentSize(2000*${dpi},1600*${dpi});await wait('devicePixelRatio===${dpi}');
await js(\`(()=>{const Native=window.AudioContext,live=new Map(),events=[];let contextId=0,sourceId=0,starts=0,stops=0,decodes=0;window.AudioContext=class extends Native{constructor(...a){super(...a);this.measureId=++contextId;live.set(this.measureId,this);events.push({op:'context',context:this.measureId,at:performance.now()});}async close(){await super.close();live.delete(this.measureId);events.push({op:'close',context:this.measureId,at:performance.now()});}createBufferSource(){const s=super.createBufferSource(),start=s.start.bind(s),stop=s.stop.bind(s),id=++sourceId,context=this.measureId;s.start=(...a)=>{const r=start(...a);starts++;events.push({op:'start',context,source:id,at:performance.now()});return r;};s.stop=(...a)=>{const r=stop(...a);stops++;events.push({op:'stop',context,source:id,at:performance.now()});return r;};return s;}};const decode=OfflineAudioContext.prototype.decodeAudioData;OfflineAudioContext.prototype.decodeAudioData=function(...a){decodes++;return decode.apply(this,a);};window.sceneAudio=()=>({starts,stops,decodes,liveCursors:starts-stops,contexts:[...live].map(([id,c])=>({id,state:c.state})),events:events.slice()});})()\`);
write('initial-process-tree',await tree('initial'));
if(!win.webContents.debugger.isAttached())win.webContents.debugger.attach('1.3');await win.webContents.debugger.sendCommand('Emulation.setFocusEmulationEnabled',{enabled:true});
await js("window.sceneRuntime=null;window.sceneUnsubscribe=window.aiGameStudio.workspace.onRuntimeState(s=>{window.sceneRuntime={tick:s.tick,status:s.status,sessionId:s.sessionId,generation:s.generation}});void 0");
await click('.titlebar-run button[title="运行游戏"]');await wait("document.querySelector('[data-game-ui]')?.dataset.gameUi==='ready'");await wait('window.sceneAudio().liveCursors===32');await pause();await wait("document.querySelector('.game-runtime-editor header [data-status]')?.textContent==='paused'");
write('sizes',{responsive:await read(),contentSize:win.getContentSize(),bounds:win.getBounds()});win.setContentSize(2000*${dpi},1600*${dpi});
await win.webContents.insertCSS('.game-runtime-editor > .engine-viewport{width:1280px;height:720px;min-width:1280px;min-height:720px}');
await js('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');
const geometry=await js("(()=>{const e=document.querySelector('[data-game-ui]'),r=e.getBoundingClientRect(),p=e.closest('.game-runtime-editor').getBoundingClientRect();return{rect:r.toJSON(),parent:p.toJSON(),window:[innerWidth,innerHeight]}})()");
assert(geometry.rect.right<=geometry.parent.right&&geometry.rect.bottom<=geometry.parent.bottom);assert(geometry.rect.right<=geometry.window[0]&&geometry.rect.bottom<=geometry.window[1]);write('viewport-geometry',geometry);
const initial=await state();assert(initial.workbench&&initial.engineViewport);assert.deepEqual(initial.viewport,[1280,720]);assert.equal(initial.dpi,${dpi});assert.equal(initial.text,'主场触发0');assert.equal(initial.game,'游戏0');assert.equal(initial.fonts,1);assert.deepEqual(await pixels(),mainPixels);assert.equal(initial.uiErrors.length,0);await screenshot('initial');cases.push({id:'actual-full-Workbench-ordinary-scene-fixture',status:'PASS',initial});
await click('.titlebar-run button[title="继续游戏"]');await wait("document.querySelector('.game-runtime-editor header [data-status]')?.textContent==='running'");
await wait('window.sceneAudio().liveCursors===32');await click('[data-ui-id=row-000]');await wait("document.querySelector('[data-ui-id=row-000]')?.getAttribute('aria-label')==='主场触发1'");
await pointer('mouseDown');let s=await switchScene('N','新场景 · 图像与输入',nextPixels,'pointer-main-to-next');assert.equal(s.text,'新场触发0');const game=s.game;await pointer('mouseUp');await js('new Promise(r=>setTimeout(r,100))');s=await state();assert.equal(s.text,'新场触发0');assert.equal(s.game,game);cases.push({id:'old-captured-pointer-release-does-not-reach-new-scene',status:'PASS',state:s});
await click('[data-ui-id=row-000]');await wait("document.querySelector('[data-ui-id=row-000]')?.getAttribute('aria-label')==='新场触发1'");await key('keyDown','Return');s=await switchScene('B','主场景 · 图像与输入',mainPixels,'enter-next-to-main');const game2=s.game;await key('keyUp','Return');await js('new Promise(r=>setTimeout(r,100))');s=await state();assert.equal(s.text,'主场触发0');assert.equal(s.game,game2);cases.push({id:'old-held-enter-release-does-not-reach-new-scene',status:'PASS',state:s});
await click('[data-ui-id=row-000]');await wait("document.querySelector('[data-ui-id=row-000]')?.getAttribute('aria-label')==='主场触发1'");await key('keyDown','Space');s=await switchScene('N','新场景 · 图像与输入',nextPixels,'space-main-to-next');const game3=s.game;await key('keyUp','Space');await js('new Promise(r=>setTimeout(r,100))');s=await state();assert.equal(s.text,'新场触发0');assert.equal(s.game,game3);cases.push({id:'old-held-space-release-does-not-reach-new-scene',status:'PASS',state:s});
await click('[data-ui-id=row-000]');await wait("document.querySelector('[data-ui-id=row-000]')?.getAttribute('aria-label')==='新场触发1'");await key('keyDown','Tab');await key('keyUp','Tab');await key('keyDown','Tab',['shift']);await key('keyUp','Tab',['shift']);await key('keyDown','Return');await key('keyUp','Return');await wait("document.querySelector('[data-ui-id=row-000]')?.getAttribute('aria-label')==='新场触发2'");cases.push({id:'new-owner-Tab-ShiftTab-Enter-activates-once',status:'PASS',state:await state()});
s=await switchScene('B','主场景 · 图像与输入',mainPixels,'return-main');assert.equal(s.text,'主场触发0');await click('[data-ui-id=row-000]');await wait("document.querySelector('[data-ui-id=row-000]')?.getAttribute('aria-label')==='主场触发1'");await screenshot('final');
const last=await ui('current'),finalLiveTree=await tree('final-live');await click('.titlebar-run button[title="停止"]');await wait("!document.querySelector('[data-game-ui]')");await wait("[...document.fonts].filter(f=>f.family.startsWith('NativeUiPinned')).length===0");assert.equal(await ui('current'),null);const old=await js('(async()=>window.aiGameStudio.workspace.nativeUiResource('+JSON.stringify(root)+','+JSON.stringify(last.token)+',"font:noto-sans-sc"))()');assert.equal(old.ok,false);assert.equal(old.error.code,'NATIVE_UI_SESSION_STALE');cases.push({id:'ordinary-stop-retires-last-owner-and-font-registration',status:'PASS'});write('transitions',transitions);
await wait('window.sceneAudio().liveCursors===0&&window.sceneAudio().contexts.length===0');const audio=await js('window.sceneAudio()');write('audio-retirement',audio);assert.equal(audio.starts,audio.stops);
const startIds=audio.events.filter(e=>e.op==='start').map(e=>e.source),stopIds=audio.events.filter(e=>e.op==='stop').map(e=>e.source);assert.equal(new Set(startIds).size,startIds.length);assert.deepEqual([...stopIds].sort((a,b)=>a-b),[...startIds].sort((a,b)=>a-b));
const finalTree=await tree('final-closed');write('final-process-trees',{live:finalLiveTree,closed:finalTree});for(const p of finalLiveTree.processes.filter(p=>/^(?:game-runtime|ui-runtime-v2)[.]exe$/i.test(p.name)))assert(!finalTree.processes.some(n=>n.pid===p.pid&&n.birthFileTime100ns===p.birthFileTime100ns));
cases.push({id:'mixed32voice-scene-and-final-audio-native-retirement',status:'PASS',audioStarts:audio.starts,audioStops:audio.stops,decodes:audio.decodes});
}catch(e){failure=String(e.stack??e);write('failure-audio',await js('window.sceneAudio?.()').catch(e=>String(e)));write('transitions',transitions);write('failure-state',await read().catch(e=>String(e)));write('failure-geometry',await js("[...document.querySelectorAll('.game-runtime-editor,.engine-viewport,[data-game-ui]')].map(e=>({class:e.className,rect:e.getBoundingClientRect().toJSON(),height:getComputedStyle(e).height,border:getComputedStyle(e).borderWidth,grid:getComputedStyle(e).gridTemplateRows}))"));write('failure-dom',await js('document.body.innerText').catch(e=>String(e)));if(win)writeFileSync(out+'/failed.png',(await win.webContents.capturePage()).toPNG());}finally{await call('runtime.stop').catch(e=>errors.push(String(e)));write('workbench-result',{status:failure?'FAIL':'PASS',cases,failure,errors,consoleErrors,versions:process.versions,fullWorkbench:true,physicalOsInput:false,qualification:'NOT_RUN',scope:'Current mixed UI200/audio32 fixture; Release Runtime and debug UI/kernel helpers. Scene audio control/native ownership only, no endpoint or timing/memory qualification. Real product desktop composition and ordinary controls; neutral fixture constrains actual EngineViewport to1280x720, responsive shell geometry recorded separately; synthetic Electron input, functional integration only.'});win?.destroy();app.exit(failure?1:0);}}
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
      stdio: ['ignore', 'pipe', 'pipe'],
    });
  let stdout = '',
    stderr = '';
  child.stdout.on('data', (data) => {
    stdout = (stdout + data).slice(-200000);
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
  'mixed-workbench-scenes-dpi-' + dpi,
  'CURRENT_MIXED_UI200_AUDIO32_SCENE_RETIREMENT_NOT_PERFORMANCE_QUALIFICATION',
  [
    {
      id: 'verified-current-build-and-real-mixed-Workbench-scenes',
      async run() {
        assert(existsSync(join(buildRoot,'main/main.js')));
        files.push(...allFiles(buildRoot));
        const env = { ...process.env };
        delete env.ELECTRON_RUN_AS_NODE;
        for (const key of Object.keys(env))
          if (key.startsWith('AIGAME_STUDIO_') && key.includes('GATE'))
            delete env[key];
        const ran = await processRun(electron, [entry], env, 'process', 120000);
        for (const name of [
          'pending-transition.json','audio-retirement.json','failure-audio.json','initial-process-tree.json','final-process-trees.json','process-observations.json',
          'sizes.json',
          'viewport-geometry.json',
          'viewport-ui2.png',
          'failure-geometry.json',
          'workbench-result.json',
          'failure-state.json',
          'failure-dom.json',
          'workbench-ui2.png',
          'initial.png',
          'final.png',
          'pointer-main-to-next.png',
          'enter-next-to-main.png',
          'space-main-to-next.png',
          'return-main.png',
          'transitions.json',
          'failed.png',
        ])
          if (existsSync(join(out, name))) files.push(join(out, name));
        assert(
          existsSync(join(out, 'workbench-result.json')),
          JSON.stringify(ran),
        );
        const result = JSON.parse(
          readFileSync(join(out, 'workbench-result.json'), 'utf8'),
        );
        assert.equal(ran.exit, 0, JSON.stringify(result));
        assert.equal(result.status, 'PASS');
        assert.equal(result.cases.length, 11);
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
          cases: 11,
          fullWorkbench: true,
          buildReceipt: buildReceiptPath,
        };
      },
    },
  ],
  [...new Set(inputs)],
  () => files,
);
