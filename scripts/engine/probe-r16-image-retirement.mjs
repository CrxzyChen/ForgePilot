import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { transformSync } from 'esbuild';
import { hashFile } from './evidence.ts';

// Isolated Blink ownership experiment. GC is intentional and disqualifies RSS
// and timings here from the unchanged complete Workbench lifecycle gate.
const base = resolve('artifacts/engine-functional/r16-image-retirement-probe');
mkdirSync(base, { recursive: true });
const out = mkdtempSync(join(base, 'run-'));
const sourcePath = resolve('studio/electron/renderer/viewport-image-cache.ts');
const source = readFileSync(sourcePath, 'utf8');
const moduleText = transformSync(source, {
  loader: 'ts',
  format: 'iife',
  globalName: 'imageCache',
}).code;
const electron = createRequire(import.meta.url)('electron');
const entry = join(out, 'probe.mjs');
writeFileSync(join(out, 'source.ts'), source);
writeFileSync(
  entry,
  `
import assert from 'node:assert/strict';
import {app,BrowserWindow} from 'electron';
import {writeFileSync} from 'node:fs';
app.setPath('userData',${JSON.stringify(join(out, 'profile'))});
app.on('window-all-closed',()=>{});
async function main(){
await app.whenReady();
const results=[];
try {
 for(const mode of ['current','fragment','connected-container']) {
  const win=new BrowserWindow({show:false,width:800,height:600,webPreferences:{contextIsolation:true,sandbox:true,backgroundThrottling:false}});
  await win.loadURL('data:text/html,<html><body>R16 image ownership diagnostic</body></html>');
  win.webContents.debugger.attach('1.3');
  await win.webContents.executeJavaScript(${JSON.stringify(moduleText)});
  const samples=[];
  for(let cycle=0;cycle<8;cycle++) {
   const state=await win.webContents.executeJavaScript('('+ ${JSON.stringify(
     String(async function run(mode) {
       const canvas = document.createElement('canvas');
       canvas.width = canvas.height = 2;
       canvas.getContext('2d').fillRect(0, 0, 2, 2);
       const url = canvas.toDataURL();
       canvas.width = canvas.height = 0;
       const sources = Object.fromEntries(
         Array.from({ length: 5 }, (_, i) => ['image:' + i, url]),
       );
       const images = new Map();
       let callbacks = 0;
       const release = imageCache.bindViewportImages(
         images,
         sources,
         () => callbacks++,
       );
       await Promise.all([...images.values()].map((image) => image.decode()));
       await new Promise((resolve) => setTimeout(resolve, 0));
       const before = callbacks;
       const values = [...images.values()];
       imageCache.disposeViewportImages(images);
       release();
       if (mode === 'fragment') {
         const fragment = document.createDocumentFragment();
         for (const image of values) {
           fragment.append(image);
           image.remove();
         }
       } else if (mode === 'connected-container') {
         const container = document.createElement('div');
         container.hidden = true;
         document.body.append(container);
         for (const image of values) {
           container.append(image);
           image.remove();
         }
         container.remove();
       }
       await new Promise((resolve) => setTimeout(resolve, 0));
       return {
         size: images.size,
         before,
         after: callbacks,
         cleared: values.every(
           (i) =>
             i.onload === null && i.onerror === null && !i.hasAttribute('src'),
         ),
       };
     }),
   )}+')('+JSON.stringify(mode)+')');
   assert.equal(state.size,0);assert.equal(state.before,5);assert.equal(state.after,5);assert(state.cleared);
   await win.webContents.debugger.sendCommand('HeapProfiler.collectGarbage');
   await win.webContents.debugger.sendCommand('HeapProfiler.collectGarbage');
   const dom=await win.webContents.debugger.sendCommand('Memory.getDOMCounters');
   const detached=await win.webContents.debugger.sendCommand('DOM.getDetachedDomNodes');
   samples.push({cycle,state,dom,detached});
  }
  results.push({mode,samples});
  win.destroy();
 }
 writeFileSync(${JSON.stringify(join(out, 'result.json'))},JSON.stringify({status:'OBSERVED',versions:process.versions,results,qualification:'NOT_RUN'},null,2));
 app.quit();
} catch(error) {writeFileSync(${JSON.stringify(join(out, 'failure.json'))},JSON.stringify({error:String(error),stack:error.stack,results},null,2));app.exit(1);}
}
main().catch(error=>{console.error(error);app.exit(1)});
`,
);
const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;
const child = spawn(electron, [entry], {
  env,
  windowsHide: true,
  stdio: ['ignore', 'pipe', 'pipe'],
});
let stdout = '',
  stderr = '';
child.stdout.on('data', (b) => (stdout += b));
child.stderr.on('data', (b) => (stderr += b));
const timer = setTimeout(() => child.kill(), 90000);
const exit = await new Promise((yes, no) => {
  child.on('close', yes);
  child.on('error', no);
}).finally(() => clearTimeout(timer));
writeFileSync(
  join(out, 'process.json'),
  JSON.stringify(
    {
      exit,
      stdout,
      stderr,
      hashes: {
        [sourcePath]: hashFile(sourcePath),
        [entry]: hashFile(entry),
        [process.argv[1]]: hashFile(process.argv[1]),
        [electron]: hashFile(electron),
      },
      scope:
        'Isolated GC ownership attribution; candidate fragment/container actions are diagnostic only. No production modification or memory qualification.',
    },
    null,
    2,
  ),
);
console.log(out);
assert.equal(exit, 0, stderr);
