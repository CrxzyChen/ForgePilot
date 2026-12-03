import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { build as bundle } from 'esbuild';
import { build } from 'vite';
import react from '@vitejs/plugin-react';
import electron from 'electron';
import { ProjectManager } from '../studio/project/project-manager.ts';
import { animationPlayerGlb } from './fixtures/animation-player-glb.ts';
const directory = mkdtempSync(resolve('artifacts/p48-import-dialog-'));
const manager = new ProjectManager({
  templateRoot: resolve('templates'),
  storageDirectory: join(directory, 'settings'),
  engineVersion: '0.4.0-preview.1',
});
const project = manager.createProject({
  parentDirectory: directory,
  directoryName: 'project',
  name: 'Animation dialog',
  preset: 'empty-3d',
  initializeGit: false,
});
manager.closeProject();
writeFileSync(join(project.root, 'source.glb'), animationPlayerGlb());
const source = (path: string) =>
  JSON.stringify(resolve(path).replaceAll('\\', '/'));
writeFileSync(
  join(directory, 'index.html'),
  '<div id="root"></div><script type="module" src="/fixture.tsx"></script>',
);
writeFileSync(
  join(directory, 'fixture.tsx'),
  `
import React from 'react';import {createRoot} from 'react-dom/client';
import {AnimationImportDialog} from ${source('studio/electron/renderer/AnimationImportDialog.tsx')};
import ${source('studio/electron/renderer/styles.css')};
createRoot(document.getElementById('root')).render(<AnimationImportDialog files={['source.glb']} onChanged={async()=>{window.refreshCount=(window.refreshCount||0)+1;}} onClose={()=>{window.closedDialog=true;}} onImported={async path=>{window.openedPath=path;}}/>);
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
mkdirSync(join(directory, 'app/main'), { recursive: true });
await bundle({
  entryPoints: ['studio/workspace/workspace-write-lock-worker.ts'],
  bundle: true,
  platform: 'node',
  format: 'esm',
  packages: 'external',
  outfile: join(directory, 'app/workspace-lock-worker/worker.js'),
  logLevel: 'error',
});

await bundle({
  entryPoints: ['studio/model/model-import-preview-worker.ts'],
  bundle: true,
  platform: 'node',
  format: 'esm',
  packages: 'external',
  outfile: join(directory, 'app/import-preview-worker/worker.js'),
  logLevel: 'error',
});
writeFileSync(
  join(directory, 'main.ts'),
  `
import {app,BrowserWindow,ipcMain} from 'electron';import assert from 'node:assert/strict';import {readFileSync,writeFileSync} from 'node:fs';
import {StudioCommandRegistry} from ${source('studio/workspace/studio-command-registry.ts')};
import {StudioChangeSetService} from ${source('studio/workspace/changesets/index.ts')};
import {IPC_CHANNELS} from ${source('studio/electron/contracts.ts')};
import {ModelImportPreviewRequests} from ${source('studio/electron/model-import-preview-requests.ts')};
app.setPath('userData',${JSON.stringify(join(directory, 'user-data'))});
app.whenReady().then(async()=>{
const registry=new StudioCommandRegistry({projectRoot:${JSON.stringify(project.root)},kernelCliPath:${JSON.stringify(resolve('target/debug/kernelctl.exe'))}});
const changes=new StudioChangeSetService({projectRoot:${JSON.stringify(project.root)},kernelCliPath:${JSON.stringify(resolve('target/debug/kernelctl.exe'))},registry});
const handle=(channel,fn)=>ipcMain.handle(channel,async(_e,...args)=>{try{return {ok:true,value:await fn(...args)}}catch(e){return {ok:false,error:{message:e.message,code:e.code||'FAILED'}}}});
handle(IPC_CHANNELS.workspaceExecute,(command,input)=>registry.executeAsync(command,input));
const previews=new ModelImportPreviewRequests();let cancelled=false,inspectionAborted=false;
handle(IPC_CHANNELS.workspaceAnimationImportInspect,async input=>{try{return await previews.animationInspect(registry,input,()=>true);}catch(e){if(/cancel/i.test(e.message))inspectionAborted=true;throw e;}});
handle(IPC_CHANNELS.workspaceModelResourcePreviewCancel,id=>{cancelled=previews.cancel(registry,id);return cancelled;});
handle(IPC_CHANNELS.changeSetPropose,input=>changes.propose(input));
handle(IPC_CHANNELS.changeSetApprove,(id,selected)=>changes.approve(id,selected));
handle(IPC_CHANNELS.changeSetApply,id=>changes.apply(id));
handle(IPC_CHANNELS.changeSetRollback,id=>changes.rollback(id));
handle(IPC_CHANNELS.changeSetReject,id=>changes.reject(id));
const win=new BrowserWindow({width:960,height:640,show:false,webPreferences:{preload:${JSON.stringify(join(directory, 'preload.cjs'))},contextIsolation:true,sandbox:true}});
const run=code=>win.webContents.executeJavaScript(code),delay=ms=>new Promise(r=>setTimeout(r,ms));
const wait=async expression=>{for(let i=0;i<500;i++){if(await run(expression))return;await delay(30);}throw new Error('Timeout '+expression+' '+await run('document.body.innerText'));};
const click=text=>run('Array.from(document.querySelectorAll("button")).find(b=>b.textContent.trim()==='+JSON.stringify(text)+').click()');
const select=async(label,value)=>{await run('(()=>{const element=document.querySelector('+JSON.stringify('[aria-label="'+label+'"]')+');element.value='+JSON.stringify(value)+';element.dispatchEvent(new Event("change",{bubbles:true}));})()');await delay(40);};
const manifestPath=${JSON.stringify(join(project.root, 'assets/asset-manifest.json'))},before=readFileSync(manifestPath);
try{
await win.loadFile(${JSON.stringify(join(directory, 'dist/index.html'))});await wait('!!document.querySelector("dialog[open]")');
assert(await run('Array.from(document.querySelectorAll("button")).find(b=>b.textContent.trim()==="检查动画").disabled'));
await select('动画 GLB 文件','source.glb');
await click('检查动画');await wait('Array.from(document.querySelectorAll("button")).some(b=>b.textContent.trim()==="取消检查")');
await click('取消检查');await wait('!document.querySelector("dialog").hasAttribute("aria-busy") || document.querySelector("dialog").getAttribute("aria-busy")==="false"');
assert(cancelled,'Request-owned cancellation reached the active worker');assert(inspectionAborted,'Worker returned cancellation');
assert(!await run('document.body.innerText.includes("检查通过") || !!document.querySelector("[role=alert]")'));
assert.equal(changes.list().length,0);assert.deepEqual(readFileSync(manifestPath),before);
await click('检查动画');await wait('!!document.querySelector("[role=alert]")');
assert.equal(changes.list().length,0);
await select('动画缺少法线时','generate-flat');await click('检查动画');await wait('document.body.innerText.includes("检查通过")');
assert.deepEqual(readFileSync(manifestPath),before);
await click('预览导入变更');await wait('document.body.innerText.includes("确认导入动画")');
assert.equal(changes.list()[0].status,'awaitingApproval');assert.deepEqual(readFileSync(manifestPath),before);
await click('确认导入动画');await wait('document.body.innerText.includes("打开动画")');
assert.equal(changes.list()[0].status,'applied');assert.notDeepEqual(readFileSync(manifestPath),before);
for(const zoom of [1,1.5]){win.webContents.setZoomFactor(zoom);await delay(120);
const geometry=await run('(()=>{const d=document.querySelector("dialog"),r=d.getBoundingClientRect();return {left:r.left,right:r.right,top:r.top,bottom:r.bottom,width:innerWidth,height:innerHeight,overflow:d.scrollWidth>d.clientWidth,font:getComputedStyle(document.querySelector("button")).fontSize};})()');
assert(geometry.left>=0&&geometry.top>=0&&geometry.right<=geometry.width+1&&geometry.bottom<=geometry.height+1,JSON.stringify(geometry));assert(!geometry.overflow);assert(parseFloat(geometry.font)<=12);
writeFileSync(${JSON.stringify(directory)}+'/dialog-'+zoom+'.png',(await win.webContents.capturePage()).toPNG());}
await click('撤销本次导入');await wait('document.body.innerText.includes("检查动画")');assert.deepEqual(readFileSync(manifestPath),before);
assert.equal(changes.list()[0].status,'rolledBack');assert.equal(await run('window.refreshCount'),2);
console.log('PASS Electron animation dialog: active worker cancellation/no writes/retry, error/retry, hash-bound proposal, human confirmation, rollback, 960px and 150% geometry');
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
  outfile: join(directory, 'app/main/main.mjs'),
  logLevel: 'error',
});
const result = spawnSync(
  electron as unknown as string,
  [join(directory, 'app/main/main.mjs')],
  { encoding: 'utf8', windowsHide: true, timeout: 90000 },
);
writeFileSync(join(directory, 'electron.log'), result.stdout + result.stderr);
assert.equal(result.status, 0, result.stdout + result.stderr);
writeFileSync(
  join(directory, 'report.json'),
  JSON.stringify(
    {
      status: 'PASS',
      scope:
        'Actual dialog, production preload, real shared commands/ChangeSet, isolated host; not full Workbench or GPU animation acceptance',
      output: result.stdout,
    },
    null,
    2,
  ),
);
console.log(result.stdout, directory);
