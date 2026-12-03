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
import { runEngineGate } from './evidence.ts';
import { verifiedRustRegression } from '../r10/architecture-rust-regression.ts';
const dpi = Number(process.argv[2] ?? 1);
assert([1, 1.5, 2].includes(dpi));
const rust = verifiedRustRegression();
mkdirSync('artifacts/engine-functional/r16-ui2-workbench', { recursive: true });
const out = mkdtempSync(
  resolve('artifacts/engine-functional/r16-ui2-workbench/run-'),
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
  "import {defineSystem} from '@aigame/sdk';export const update=defineSystem({onFixedUpdate(ctx){if(ctx.readInput('ui:activate')===1)ctx.writeField('fixture:row-000','instance:ui','/text','已激活');else if(ctx.tick===0)ctx.writeField('fixture:row-000','instance:ui','/text','已提交');}});\n",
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
  'scripts/engine/check-r16-ui2-workbench.ts',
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
import assert from 'node:assert/strict';import {writeFileSync} from 'node:fs';import {pathToFileURL} from 'node:url';import {app} from 'electron';
const out=${JSON.stringify(out)},root=${JSON.stringify(root)},appRoot=${JSON.stringify(appRoot)};
process.env.AIGAME_STUDIO_ROOT=appRoot;process.env.AIGAME_STUDIO_USER_DATA=out+'/user-data';process.env.AIGAME_STUDIO_UI2_GATE_PROJECT=root;delete process.env.AIGAME_STUDIO_OPEN_PROJECT;
app.commandLine.appendSwitch('force-device-scale-factor',${JSON.stringify(String(dpi))});
let win,started=false;const cases=[],errors=[],consoleErrors=[];
const write=(name,value)=>writeFileSync(out+'/'+name+'.json',JSON.stringify(value,null,2));
const js=code=>win.webContents.executeJavaScript(code);
const wait=async(code)=>{let last;for(let i=0;i<400;i++){last=await js(code);if(last)return last;await new Promise(r=>setTimeout(r,25));}throw Error('Timed out '+code+' last='+JSON.stringify(last));};
const read=()=>js(\`(()=>{const surface=document.querySelector('[data-game-ui]'),row=document.querySelector('[data-ui-id="row-000"]');const c=row?.querySelector('canvas');const r=surface?.getBoundingClientRect();let ink=0;if(c){const bytes=c.getContext('2d').getImageData(0,0,c.width,c.height).data;for(let i=3;i<bytes.length;i+=4)if(bytes[i])ink++;}return{ready:surface?.dataset.gameUi,text:row?.getAttribute('aria-label'),nodes:document.querySelectorAll('[data-ui-id]').length,viewport:r?[r.width,r.height]:null,dpi:devicePixelRatio,ink,status:document.querySelector('.game-runtime-editor header [data-status]')?.textContent,uiErrors:[...document.querySelectorAll('[role="alert"],.native-game-ui-status')].map(e=>e.textContent),workbench:!!document.querySelector('.ide-shell-v2'),engineViewport:!!document.querySelector('.game-runtime-editor .engine-viewport')}})()\`);
const click=async selector=>{const point=await js('(()=>{const e=document.querySelector('+JSON.stringify(selector)+');if(!e)throw Error("Missing control");const r=e.getBoundingClientRect();return{x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2)}})()');win.webContents.sendInputEvent({type:'mouseDown',...point,button:'left',clickCount:1});win.webContents.sendInputEvent({type:'mouseUp',...point,button:'left',clickCount:1});return point;};
const call=async(command,input={})=>js('(async()=>{const r=await window.aiGameStudio.workspace.execute('+JSON.stringify(command)+','+JSON.stringify(input)+');if(!r.ok)throw Error(JSON.stringify(r.error));return r.value.data;})()');
const ui=async(command,input={})=>js('(async()=>{const r=await window.aiGameStudio.workspace.nativeUi('+JSON.stringify(root)+','+JSON.stringify('runtime.ui.'+command)+','+JSON.stringify(input)+');if(!r.ok)throw Error(JSON.stringify(r.error));return r.value;})()');
async function probe(){if(started)return;started=true;let failure;try{
await wait("!!document.querySelector('.ide-shell-v2 .titlebar-run button[title=运行游戏]')");await click('.titlebar-run button[title="运行游戏"]');await wait("document.querySelector('[data-game-ui]')?.dataset.gameUi==='ready'");await click('.titlebar-run button[title="暂停"]');await wait("document.querySelector('.game-runtime-editor header [data-status]')?.textContent==='paused'");
// The neutral measurement fixture fixes only the actual EngineViewport box.
// Windows fractional shell geometry is recorded separately; no DPI emulation,
// replacement renderer, transform, or altered native UI layout is installed.
write('sizes',{responsive:await read(),contentSize:win.getContentSize(),bounds:win.getBounds()});
win.setContentSize(2000,1600);
await js("Object.assign(document.querySelector('.game-runtime-editor .engine-viewport').style,{width:'1280px',height:'720px',minWidth:'1280px',minHeight:'720px'})");
await js('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');
const geometry=await js("(()=>{const e=document.querySelector('[data-game-ui]'),r=e.getBoundingClientRect(),p=e.closest('.game-runtime-editor').getBoundingClientRect();return{rect:r.toJSON(),parent:p.toJSON(),window:[innerWidth,innerHeight]}})()");
assert(geometry.rect.right<=geometry.parent.right&&geometry.rect.bottom<=geometry.parent.bottom);assert(geometry.rect.right<=geometry.window[0]&&geometry.rect.bottom<=geometry.window[1]);write('viewport-geometry',geometry);

await wait("document.querySelectorAll('[data-ui-id]').length===24");const initial=await read();assert(initial.workbench&&initial.engineViewport);assert.deepEqual(initial.viewport,[1280,720]);assert.equal(initial.dpi,${dpi});assert.equal(initial.text,'已提交');assert(initial.ink>0);assert.equal(initial.uiErrors.length,0);await js('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');writeFileSync(out+'/workbench-ui2.png',(await win.webContents.capturePage()).toPNG());const viewportImage=(await win.webContents.capturePage({x:Math.round(geometry.rect.x),y:Math.round(geometry.rect.y),width:1280,height:720})).toPNG();assert.equal(viewportImage.readUInt32BE(16),1280*${dpi});assert.equal(viewportImage.readUInt32BE(20),720*${dpi});writeFileSync(out+'/viewport-ui2.png',viewportImage);cases.push({id:'actual-product-main-preload-App-Workbench-EngineViewport-UI2-start',status:'PASS',initial});
const token=(await ui('current')).token;const point=await click('[data-ui-id="row-000"]');await wait("document.querySelector('[data-ui-focused]')?.dataset.uiId==='row-000'");await click('.titlebar-run button[title="单步执行一个固定 Tick"]');await wait("document.querySelector('[data-ui-id=row-000]')?.getAttribute('aria-label')==='已激活'");cases.push({id:'actual-Workbench-controls-pointer-native-action-SDK-text-commit',status:'PASS',point,state:await read()});
win.webContents.sendInputEvent({type:'mouseWheel',...point,deltaX:0,deltaY:-4320,canScroll:true});await wait("!!document.querySelector('[data-ui-id=row-199]')");await click('.titlebar-run button[title="停止"]');await wait("!document.querySelector('[data-game-ui]')");assert.equal(await ui('current'),null);cases.push({id:'actual-EngineViewport-wheel-and-Workbench-stop-retires-UI2',status:'PASS'});
await click('.titlebar-run button[title="运行游戏"]');await wait("document.querySelector('[data-game-ui]')?.dataset.gameUi==='ready'");await click('.titlebar-run button[title="暂停"]');await wait("document.querySelector('.game-runtime-editor header [data-status]')?.textContent==='paused'");const reopened=await ui('current');assert.notEqual(reopened.token,token);const stale=await js('(async()=>window.aiGameStudio.workspace.nativeUiResource('+JSON.stringify(root)+','+JSON.stringify(token)+',"font:noto-sans-sc"))()');assert.equal(stale.ok,false);assert.equal(stale.error.code,'NATIVE_UI_SESSION_STALE');await click('.titlebar-run button[title="停止"]');await wait("!document.querySelector('[data-game-ui]')");assert.equal(await ui('current'),null);cases.push({id:'actual-Workbench-reopen-new-token-and-stale-resource-rejection',status:'PASS'});
}catch(e){failure=String(e.stack??e);write('failure-state',await read().catch(e=>String(e)));write('failure-geometry',await js("[...document.querySelectorAll('.game-runtime-editor,.engine-viewport,[data-game-ui]')].map(e=>({class:e.className,rect:e.getBoundingClientRect().toJSON(),height:getComputedStyle(e).height,border:getComputedStyle(e).borderWidth,grid:getComputedStyle(e).gridTemplateRows}))"));write('failure-dom',await js('document.body.innerText').catch(e=>String(e)));if(win)writeFileSync(out+'/failed.png',(await win.webContents.capturePage()).toPNG());}finally{await call('runtime.stop').catch(e=>errors.push(String(e)));write('workbench-result',{status:failure?'FAIL':'PASS',cases,failure,errors,consoleErrors,versions:process.versions,fullWorkbench:true,physicalOsInput:false,qualification:'NOT_RUN',scope:'Real product desktop composition and ordinary controls; neutral fixture constrains actual EngineViewport to1280x720, responsive shell geometry recorded separately; synthetic Electron input, functional integration only.'});win?.destroy();app.exit(failure?1:0);}}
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
  'ui2-workbench-dpi-' + dpi,
  'ACTUAL_PRODUCT_WORKBENCH_UI2_FUNCTIONAL_NOT_PERFORMANCE_QUALIFICATION',
  [
    {
      id: 'isolated-current-development-build-and-real-Workbench-UI2',
      async run() {
        const built = await processRun(
          process.execPath,
          ['scripts/build-electron.mjs'],
          { ...process.env, AIGAME_STUDIO_BUILD_OUTPUT: buildRoot },
          'build',
          300000,
        );
        assert.equal(built.exit, 0, built.stderr);
        files.push(...allFiles(buildRoot));
        const env = { ...process.env };
        delete env.ELECTRON_RUN_AS_NODE;
        for (const key of Object.keys(env))
          if (key.startsWith('AIGAME_STUDIO_') && key.includes('GATE'))
            delete env[key];
        const ran = await processRun(electron, [entry], env, 'process', 120000);
        for (const name of [
          'sizes.json',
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
        assert(
          existsSync(join(out, 'workbench-result.json')),
          JSON.stringify(ran),
        );
        const result = JSON.parse(
          readFileSync(join(out, 'workbench-result.json'), 'utf8'),
        );
        assert.equal(ran.exit, 0, JSON.stringify(result));
        assert.equal(result.status, 'PASS');
        assert.equal(result.cases.length, 4);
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
          cases: 4,
          fullWorkbench: true,
        };
      },
    },
  ],
  [...new Set(inputs)],
  () => files,
);
