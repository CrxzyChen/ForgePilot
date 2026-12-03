import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { build as bundle } from 'esbuild';
import { build } from 'vite';
import react from '@vitejs/plugin-react';
import electronPath from 'electron';
import { ProjectManager } from '../studio/project/project-manager.ts';
const directory = mkdtempSync(resolve('artifacts/p50-timeline-pose-'));
const manager = new ProjectManager({
  templateRoot: resolve('templates'),
  storageDirectory: join(directory, 'settings'),
  engineVersion: '0.4.0-preview.1',
});
const project = manager.createProject({
  parentDirectory: directory,
  name: 'Animation Inspector Check',
});
manager.closeProject();
mkdirSync(join(project.root, 'animations'));
const value = JSON.parse(
  readFileSync(
    'tests/fixtures/animation/analytic-chain.animation.json',
    'utf8',
  ),
);
value.skins = [];
value.skeletons[0].bones[1].pose.translation = [0, 1, 0];
const content = JSON.stringify(value);
const hash = createHash('sha256').update(content).digest('hex');
writeFileSync(join(project.root, 'animations/check.animation.json'), content);
const source = (path: string) =>
  JSON.stringify(resolve(path).replaceAll('\\', '/'));
writeFileSync(
  join(directory, 'index.html'),
  '<div id="root"></div><script type="module" src="/fixture.tsx"></script>',
);
writeFileSync(
  join(directory, 'fixture.tsx'),
  `
import React,{useState} from 'react';import {createRoot} from 'react-dom/client';
import {AnimationTimelinePose} from ${source('studio/electron/renderer/AnimationTimelinePose.tsx')};
import ${source('studio/electron/renderer/styles.css')};
function Fixture(){const [dirty,setDirty]=useState(false),[time,setTime]=useState(0);window.toggleDirty=()=>setDirty(v=>!v);window.seek=setTime;return <div className="animation-editor"><AnimationTimelinePose path="animations/check.animation.json" sourceHash=${JSON.stringify(hash)} dirty={dirty} clipId=${JSON.stringify(value.clips[0].id)} time={time} frequency={60} duration={1} onSeek={setTime}/></div>;}createRoot(document.getElementById('root')).render(<Fixture/>);
`,
);
await build({
  configFile: false,
  root: directory,
  base: './',
  plugins: [react()],
  logLevel: 'warn',
  build: { outDir: join(directory, 'dist') },
});
await bundle({
  entryPoints: ['studio/electron/preload.ts'],
  bundle: true,
  platform: 'node',
  format: 'cjs',
  external: ['electron'],
  outfile: join(directory, 'preload.cjs'),
  logLevel: 'error',
});
writeFileSync(
  join(directory, 'main.ts'),
  `
import {app,BrowserWindow,ipcMain} from 'electron';import assert from 'node:assert/strict';import {writeFileSync} from 'node:fs';
import {StudioCommandRegistry} from ${source('studio/workspace/studio-command-registry.ts')};
import {IPC_CHANNELS} from ${source('studio/electron/contracts.ts')};
app.setPath('userData',${JSON.stringify(join(directory, 'user-data'))});
app.whenReady().then(async()=>{
const registry=new StudioCommandRegistry({projectRoot:${JSON.stringify(project.root)},kernelCliPath:${JSON.stringify(resolve('target/debug/kernelctl.exe'))}});
ipcMain.handle(IPC_CHANNELS.workspaceExecute,async(_event,command,input)=>{try{return {ok:true,value:await registry.executeAsync(command,input)};}catch(e){return {ok:false,error:{message:e.message,code:e.code||'FAILED'}};}});
const win=new BrowserWindow({width:960,height:640,show:true,focusable:false,webPreferences:{preload:${JSON.stringify(join(directory, 'preload.cjs'))},contextIsolation:true,sandbox:true}});
win.webContents.setBackgroundThrottling(false);
const run=code=>win.webContents.executeJavaScript(code);const delay=ms=>new Promise(r=>setTimeout(r,ms));
const wait=async expression=>{for(let i=0;i<100;i++){if(await run(expression))return;await delay(30);}throw new Error('Timeout: '+expression);};
const click=async text=>{await wait('Array.from(document.querySelectorAll("button")).some(b=>b.textContent.trim()==='+JSON.stringify(text)+')');return run('Array.from(document.querySelectorAll("button")).find(b=>b.textContent.trim()==='+JSON.stringify(text)+').click()');};
try{
await win.loadFile(${JSON.stringify(join(directory, 'dist/index.html'))});
await wait('document.body.innerText.includes("已采样源 tick 0")');
assert(await run('Array.from(document.querySelectorAll("button")).find(b=>b.textContent==="上一帧").disabled'));
await click('下一帧');await wait('document.body.innerText.includes("已采样源 tick 1")');
await click('上一帧');await wait('document.body.innerText.includes("已采样源 tick 0")');
await run('window.seek(15.5/60)');await wait('document.body.innerText.includes("已采样源 tick 15.5")');
await click('下一帧');await wait('document.body.innerText.includes("已采样源 tick 16")');
await run('window.seek(15.5/60)');await wait('document.body.innerText.includes("已采样源 tick 15.5")');
await click('上一帧');await wait('document.body.innerText.includes("已采样源 tick 15")');
await run('window.seek(0.5)');await wait('document.body.innerText.includes("已采样源 tick 30")');
assert(await run('document.querySelector(".animation-pose-list").innerText.includes("位置 1, 0, 0")'));
assert.equal(await run('Array.from(document.querySelectorAll("g")).find(e=>e.getAttribute("data-joint-id")==="bone:arm").getAttribute("data-world-position")'),'1,1,0');
assert(await run('(()=>{const e=Array.from(document.querySelectorAll("g")).find(e=>e.getAttribute("data-joint-id")==="bone:arm").querySelector(".axis-0");return Math.abs(Number(e.getAttribute("x2"))-Number(e.getAttribute("x1")))<1e-9&&Number(e.getAttribute("y2"))<Number(e.getAttribute("y1"));})()'));
await run('(()=>{const e=Array.from(document.querySelectorAll("select")).find(e=>e.getAttribute("aria-label")==="骨架观察方向");e.value="zy";e.dispatchEvent(new Event("change",{bubbles:true}));})()');
await click('下一帧');await wait('document.body.innerText.includes("已采样源 tick 31")');
assert.equal(await run('Array.from(document.querySelectorAll("select")).find(e=>e.getAttribute("aria-label")==="骨架观察方向").value'),'zy');
await run('window.seek(0.5)');await wait('document.body.innerText.includes("已采样源 tick 30")');

await run('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');
writeFileSync(${JSON.stringify(join(directory, 'timeline.png'))},(await win.webContents.capturePage()).toPNG());
await click('播放预览');await wait('document.body.innerText.includes("暂停预览")');await wait('Number(document.querySelector(".file-inspector-actions output").textContent.split(" ")[1])>30');
await click('暂停预览');await wait('document.querySelector("[aria-busy]").getAttribute("aria-busy")==="false"');
const held=await run('document.querySelector(".file-inspector-actions output").textContent');assert(Number(held.match(/帧 (\\d+)/)[1])>30,held);await delay(120);
assert.equal(await run('document.querySelector(".file-inspector-actions output").textContent'),held);
await click('播放预览');await wait('document.body.innerText.includes("暂停预览")');
await run('window.seek(0.25)');await wait('document.body.innerText.includes("播放预览")&&document.body.innerText.includes("已采样源 tick 15")');
await run('window.seek(59/60)');await wait('document.body.innerText.includes("已采样源 tick 59")');
await click('播放预览');await wait('document.body.innerText.includes("播放预览")&&document.body.innerText.includes("已采样源 tick 60")');

assert(await run('Array.from(document.querySelectorAll("button")).find(b=>b.textContent==="下一帧").disabled'));
await click('播放预览');await wait('document.body.innerText.includes("暂停预览")');
await run('window.toggleDirty()');await delay(50);assert(await run('Array.from(document.querySelectorAll("button")).every(b=>b.disabled)'));
assert(await run('!document.querySelector(".animation-pose-list")'));
await run('window.toggleDirty()');await wait('document.body.innerText.includes("播放预览")&&!document.body.innerText.includes("暂停预览")');
await run('window.seek(1)');await wait('document.body.innerText.includes("已采样源 tick 60")');
writeFileSync(${JSON.stringify(join(project.root, 'animations/check.animation.json'))},'{}');
await click('上一帧');await wait('!!document.querySelector("[role=alert]")');
assert(await run('document.querySelector("[role=alert]").innerText.includes("Source changed")'));
writeFileSync(${JSON.stringify(join(project.root, 'animations/check.animation.json'))},${JSON.stringify(content)});
await click('重试采样');await wait('document.body.innerText.includes("已采样源 tick 59")');
win.webContents.setZoomFactor(1.5);await delay(50);
assert(await run('document.documentElement.scrollWidth<=innerWidth+1'));
assert(await run('parseFloat(getComputedStyle(document.querySelector("button")).fontSize)<=12'));
await wait('document.querySelector("[aria-busy]").getAttribute("aria-busy")==="false"');await run('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');
writeFileSync(${JSON.stringify(join(directory, 'timeline-150.png'))},(await win.webContents.capturePage()).toPNG());
console.log('PASS real Electron timeline pose: production preload, shared registry, source hash, frame stepping, endpoint clamp, dirty/error/retry, DPI.');
win.destroy();registry.dispose();app.exit(0);
}catch(e){console.error(e);win.destroy();registry.dispose();app.exit(1);}
});
`,
);
await bundle({
  entryPoints: [join(directory, 'main.ts')],
  bundle: true,
  platform: 'node',
  format: 'esm',
  packages: 'external',
  outfile: join(directory, 'main.mjs'),
  logLevel: 'error',
});
const result = spawnSync(
  electronPath as unknown as string,
  [join(directory, 'main.mjs')],
  { encoding: 'utf8', windowsHide: true, timeout: 60000 },
);
assert.equal(result.status, 0, result.stdout + result.stderr);
writeFileSync(
  join(directory, 'report.json'),
  JSON.stringify(
    {
      status: 'PASS',
      scope:
        'Real inspector component, production preload and shared registry; isolated host, not full Workbench shell or GPU playback',
      output: result.stdout,
    },
    null,
    2,
  ),
);
console.log(result.stdout, directory);
