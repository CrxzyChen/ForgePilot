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

mkdirSync('artifacts/engine-functional/r16-mixed-workbench-source', {
  recursive: true,
});
const out = mkdtempSync(
  resolve('artifacts/engine-functional/r16-mixed-workbench-source/run-'),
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
  'scripts/engine/check-r16-mixed-workbench-source.ts',
  'scripts/engine/prepare-r16-mixed-scene-fixture.ts',
  'scripts/engine/owned-process-observer-source.ts',
  'scripts/engine/owned-process-tree.py',
  'scripts/fixtures/model-png.ts',
  'docs/testing/R16-MIXED-WORKBENCH-SOURCE.json',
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
import assert from 'node:assert/strict';import {writeFileSync,readFileSync} from 'node:fs';import {createHash} from 'node:crypto';import {pathToFileURL} from 'node:url';import {app} from 'electron';import {execFile} from 'node:child_process';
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
const state=async()=>({...await read(),...await js("({title:document.querySelector('[data-ui-id=title]')?.getAttribute('aria-label'),game:document.querySelector('[data-ui-id=row-001]')?.getAttribute('aria-label'),focus:document.querySelector('[data-ui-focused]')?.dataset.uiId??null,fonts:[...document.fonts].filter(f=>f.family.startsWith('NativeUiPinned')).length,runtime:window.sceneRuntime})")});
const pixels=()=>js("(()=>{const c=document.querySelector('.native-ui2-image').parentElement.querySelector('canvas'),g=c.getContext('2d');return [[.25,.25],[.75,.25],[.25,.75],[.75,.75]].map(([x,y])=>Array.from(g.getImageData(Math.floor(c.width*x),Math.floor(c.height*y),1,1).data))})()");
const screenshot=async(name)=>{const r=await js("document.querySelector('[data-game-ui]').getBoundingClientRect().toJSON()");const png=(await win.webContents.capturePage({x:Math.round(r.x*${dpi}),y:Math.round(r.y*${dpi}),width:1280*${dpi},height:720*${dpi}})).toPNG();assert.equal(png.readUInt32BE(16),1280*${dpi});assert.equal(png.readUInt32BE(20),720*${dpi});writeFileSync(out+'/'+name+'.png',png);};
const mainPixels=[[255,0,0,255],[0,255,0,255],[0,0,255,255],[255,255,255,255]],nextPixels=Array(4).fill([255,0,255,255]);
const originals=['ui/main.ui.json','assets/neutral-ui.png','assets/native-resources.json'].map(p=>[root+'/'+p,readFileSync(root+'/'+p)]);const digest=b=>createHash('sha256').update(b).digest('hex');
const observations=[];
const record=async(label,expectedLive)=>{await wait('window.sceneAudio().liveCursors==='+expectedLive);const audio=await js('window.sceneAudio()'),processes=await tree(label),owner=await ui('current'),snapshot=await state();const row={label,expectedLive,audio,processes,owner,snapshot};observations.push(row);write('source-observations',observations);assert.equal(audio.liveCursors,expectedLive);return row;};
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
const initial=await state();assert(initial.workbench&&initial.engineViewport);assert.deepEqual(initial.viewport,[1280,720]);assert.equal(initial.dpi,${dpi});assert.equal(initial.text,'主场触发0');assert.equal(initial.game,'游戏0');assert.equal(initial.fonts,1);assert.deepEqual(await pixels(),mainPixels);assert.equal(initial.uiErrors.length,0);await screenshot('initial');cases.push({id:'actual-full-Workbench-ordinary-source-fixture',status:'PASS',initial});
const originalOwner=await ui('current');await record('initial-paused',0);
const closeTab=async()=>{await click('.document-tab-close[aria-label="关闭 Game Runtime"]');await wait("!document.querySelector('[data-game-ui]')");await wait("[...document.fonts].filter(f=>f.family.startsWith('NativeUiPinned')).length===0");assert.equal(await ui('current'),null);await record('tab-closed-'+observations.length,0);};
const resumeTab=async()=>{await click('.titlebar-run button[title="继续游戏"]');await wait("!!document.querySelector('.game-runtime-editor')");};
const stablePause=async()=>{await record('before-pause-'+observations.length,32);await pause();await wait("document.querySelector('.game-runtime-editor header [data-status]')?.textContent==='paused'");await record('after-pause-'+observations.length,0);};
for(const [index,code] of [[0,'NATIVE_UI_SOURCE_CHANGED'],[1,'NATIVE_UI_IMAGE_HASH_MISMATCH']]){
 const previous=await ui('current');await closeTab();const [path,bytes]=originals[index];const changed=Buffer.concat([bytes,Buffer.from(' ')]);writeFileSync(path,changed);
 await resumeTab();await wait("document.querySelector('[data-game-ui]')?.dataset.gameUi==='failed'");await stablePause();
 const failed=await state();assert.equal(failed.nodes,0);assert.equal(failed.fonts,0);assert.equal(await ui('current'),null);assert.equal(failed.status,'paused');assert(failed.uiErrors.some(e=>e.includes('游戏界面加载失败')));
 const denied=await js('(async()=>window.aiGameStudio.workspace.nativeUi('+JSON.stringify(root)+',"runtime.ui.open_document",{id:"ui:main",viewport:[1280,720]}))()');assert.equal(denied.ok,false);assert.equal(denied.error.code,code);assert(failed.uiErrors.some(e=>e.includes(denied.error.message)),JSON.stringify({failed,denied}));
 const stale=await js('(async()=>window.aiGameStudio.workspace.nativeUiResource('+JSON.stringify(root)+','+JSON.stringify(previous.token)+',"font:noto-sans-sc"))()');assert.equal(stale.ok,false);assert.equal(stale.error.code,'NATIVE_UI_SESSION_STALE');
 const failureRecord={code,failed,denied,stale,path,beforeSha256:digest(bytes),changedSha256:digest(changed)};write('negative-'+index,failureRecord);await screenshot('negative-'+index);cases.push({id:'ordinary-tab-reopen-rejects-'+code,status:'PASS',...failureRecord});
 await closeTab();writeFileSync(path,bytes);await resumeTab();await wait("document.querySelector('[data-game-ui]')?.dataset.gameUi==='ready'");await stablePause();
 const recovered=await state(),current=await ui('current');assert.equal(recovered.fonts,1);assert.equal(recovered.title,'主场景 · 图像与输入');assert.deepEqual(await pixels(),mainPixels);assert.equal(recovered.uiErrors.length,0);assert.notEqual(current.token,previous.token);assert.equal(current.source.sha256,originalOwner.source.sha256);assert.equal(current.images[0].sha256,originalOwner.images[0].sha256);assert.equal(digest(readFileSync(path)),digest(bytes));
 cases.push({id:'restored-source-ordinary-tab-reopen-'+index,status:'PASS',recovered,current});
}
const beforeReplacement=await state(),oldOwner=await ui('current');
const doc=JSON.parse(originals[0][1]);doc.nodes.find(n=>n.id==='title').text='源文件已更新 · 新图片';writeFileSync(originals[0][0],JSON.stringify(doc));
const replacementPng=readFileSync(root+'/assets/alternate-ui.png');writeFileSync(originals[1][0],replacementPng);
const resources=JSON.parse(originals[2][1]);resources.resources.find(r=>r.id==='image:neutral').sourceHash=digest(replacementPng);writeFileSync(originals[2][0],JSON.stringify(resources));
write('replacement-source',{doc,resources});writeFileSync(out+'/replacement-image.png',replacementPng);
await click('.titlebar-run button[title="从初始 Scene 重新启动运行会话"]');await wait("document.querySelector('[data-ui-id=title]')?.getAttribute('aria-label')==='源文件已更新 · 新图片'");await wait("document.querySelector('[data-game-ui]')?.dataset.gameUi==='ready'");await stablePause();
const replacement=await state(),owner=await ui('current');assert.notEqual(owner.token,oldOwner.token);assert.notEqual(owner.source.sha256,oldOwner.source.sha256);assert.notEqual(owner.images[0].sha256,oldOwner.images[0].sha256);assert.equal(owner.images[0].sha256,digest(replacementPng));assert(replacement.runtime.sessionId!==beforeReplacement.runtime.sessionId||replacement.runtime.generation!==beforeReplacement.runtime.generation);assert.equal(replacement.fonts,1);assert.equal(replacement.uiErrors.length,0);assert.deepEqual(await pixels(),nextPixels);await screenshot('replacement');cases.push({id:'ordinary-restart-compiles-source-and-paints-new-image',status:'PASS',beforeReplacement,replacement,owner});
for(const [path,bytes]of originals)writeFileSync(path,bytes);
await click('.titlebar-run button[title="从初始 Scene 重新启动运行会话"]');await wait("document.querySelector('[data-ui-id=title]')?.getAttribute('aria-label')==='主场景 · 图像与输入'");await wait("document.querySelector('[data-game-ui]')?.dataset.gameUi==='ready'");await stablePause();
const restored=await state(),last=await ui('current');assert.equal(last.source.sha256,originalOwner.source.sha256);assert.equal(last.images[0].sha256,originalOwner.images[0].sha256);assert.notEqual(last.token,owner.token);assert.equal(restored.fonts,1);assert.deepEqual(await pixels(),mainPixels);await screenshot('final');cases.push({id:'ordinary-restart-restores-original-source-and-image-identity',status:'PASS',restored,last});
await click('.titlebar-run button[title="停止"]');await wait("!document.querySelector('[data-game-ui]')");await wait("[...document.fonts].filter(f=>f.family.startsWith('NativeUiPinned')).length===0");assert.equal(await ui('current'),null);const old=await js('(async()=>window.aiGameStudio.workspace.nativeUiResource('+JSON.stringify(root)+','+JSON.stringify(last.token)+',"font:noto-sans-sc"))()');assert.equal(old.ok,false);assert.equal(old.error.code,'NATIVE_UI_SESSION_STALE');cases.push({id:'ordinary-stop-retires-source-owner-and-font-registration',status:'PASS'});
await wait('window.sceneAudio().contexts.length===0');const closed=await record('final-closed',0);assert(!closed.processes.processes.some(p=>/^(?:game-runtime|ui-runtime-v2)[.]exe$/i.test(p.name)));assert.equal(closed.audio.starts,closed.audio.stops);const starts=closed.audio.events.filter(e=>e.op==='start').map(e=>e.source),stops=closed.audio.events.filter(e=>e.op==='stop').map(e=>e.source);assert.equal(new Set(starts).size,starts.length);assert.deepEqual([...starts].sort((a,b)=>a-b),[...stops].sort((a,b)=>a-b));cases.push({id:'mixed-source-reopen-final-audio-and-native-retirement',status:'PASS',starts:starts.length,stops:stops.length,decodes:closed.audio.decodes});
}catch(e){failure=String(e.stack??e);write('failure-audio',await js('window.sceneAudio?.()').catch(e=>String(e)));write('failure-state',await read().catch(e=>String(e)));write('failure-geometry',await js("[...document.querySelectorAll('.game-runtime-editor,.engine-viewport,[data-game-ui]')].map(e=>({class:e.className,rect:e.getBoundingClientRect().toJSON(),height:getComputedStyle(e).height,border:getComputedStyle(e).borderWidth,grid:getComputedStyle(e).gridTemplateRows}))"));write('failure-dom',await js('document.body.innerText').catch(e=>String(e)));if(win)writeFileSync(out+'/failed.png',(await win.webContents.capturePage()).toPNG());}finally{for(const [path,bytes]of originals)writeFileSync(path,bytes);write('restoration',originals.map(([path,bytes])=>({path,before:digest(bytes),after:digest(readFileSync(path))})));await call('runtime.stop').catch(e=>errors.push(String(e)));write('workbench-result',{status:failure?'FAIL':'PASS',cases,failure,errors,consoleErrors,versions:process.versions,fullWorkbench:true,physicalOsInput:false,qualification:'NOT_RUN',scope:'Current mixed UI200/audio32 source reopening and audio/native control ownership; externally edited disposable fixture, no AI write authority or endpoint/performance qualification. Real product desktop composition and ordinary controls; neutral fixture constrains actual EngineViewport to1280x720, responsive shell geometry recorded separately; synthetic Electron input, functional integration only.'});win?.destroy();app.exit(failure?1:0);}}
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
  'mixed-workbench-source-dpi-' + dpi,
  'CURRENT_MIXED_UI200_AUDIO32_SOURCE_REOPEN_NOT_PERFORMANCE_QUALIFICATION',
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
          'restoration.json','source-observations.json','negative-0.json','negative-1.json','replacement-source.json','replacement-image.png','replacement.png','negative-0.png','negative-1.png','audio-retirement.json','failure-audio.json','initial-process-tree.json','final-process-trees.json','process-observations.json',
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
        assert.equal(result.cases.length, 9);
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
          cases: 9,
          fullWorkbench: true,
          buildReceipt: buildReceiptPath,
        };
      },
    },
  ],
  [...new Set(inputs)],
  () => files,
);
