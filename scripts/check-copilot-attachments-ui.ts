import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { build } from 'vite';
import react from '@vitejs/plugin-react';
import electron from 'electron';
const dir = mkdtempSync(resolve('artifacts/copilot-attachments-ui-'));
const source = (path: string) =>
  JSON.stringify(resolve(path).replaceAll('\\', '/'));
writeFileSync(
  join(dir, 'index.html'),
  '<meta charset="UTF-8"><div id="root"></div><script type="module" src="/fixture.tsx"></script>',
);
writeFileSync(
  join(dir, 'fixture.tsx'),
  `
import React,{useState} from 'react';import {createRoot} from 'react-dom/client';
import {CopilotAttachments} from ${source('studio/electron/renderer/features/copilot/CopilotAttachments.tsx')};
import ${source('studio/electron/renderer/styles.css')};
window.liveUrls=new Set();window.createdUrls=0;window.revokedUrls=0;
const createUrl=URL.createObjectURL.bind(URL),revokeUrl=URL.revokeObjectURL.bind(URL);
URL.createObjectURL=(value)=>{const url=createUrl(value);window.createdUrls++;window.liveUrls.add(url);return url;};
URL.revokeObjectURL=(url)=>{if(window.liveUrls.delete(url))window.revokedUrls++;revokeUrl(url);};
window.liveReaders=new Set();window.readerAborts=0;const NativeReader=window.FileReader;
window.FileReader=class extends NativeReader{readAsDataURL(file){window.liveReaders.add(this);this.addEventListener('loadend',()=>window.liveReaders.delete(this),{once:true});if(window.holdRead){this.held=true;return;}super.readAsDataURL(file);}abort(){window.readerAborts++;if(this.held){this.held=false;this.dispatchEvent(new ProgressEvent('abort'));this.dispatchEvent(new ProgressEvent('loadend'));}else super.abort();}};
window.calls=[];window.aiGameStudio={codex:{importAttachment:async(root,input)=>{window.calls.push({root,...input});if(window.hold)await new Promise(resolve=>window.releaseImport=resolve);if(window.fail)return {ok:false,error:{message:'fixture import failed'}};return {ok:true,value:{path:'.aigame/local/copilot-attachments/'+window.calls.length+'-'+input.name,name:input.name,kind:input.name.endsWith('.png')?'image':'reference'}};}}};
function App(){const [mounted,setMounted]=useState(true);window.setMounted=setMounted;const [paths,setPaths]=useState([]),[busy,setBusy]=useState(false);window.paths=paths;window.busy=busy;return <main style={{width:'min(340px, 100vw)'}}><div className="copilot-composer">{mounted&&<CopilotAttachments root="fixture" paths={paths} onChange={setPaths} onBusy={setBusy}><textarea aria-label="消息"/></CopilotAttachments>}</div></main>;}
createRoot(document.getElementById('root')).render(<App/>);
`,
);
await build({
  configFile: false,
  root: dir,
  base: './',
  plugins: [react()],
  logLevel: 'warn',
  build: { outDir: join(dir, 'dist') },
});
writeFileSync(
  join(dir, 'runner.cjs'),
  `
const {app,BrowserWindow}=require('electron');const assert=require('node:assert/strict');const fs=require('node:fs');
app.setPath('userData',${JSON.stringify(join(dir, 'profile'))});const delay=ms=>new Promise(r=>setTimeout(r,ms));
app.whenReady().then(async()=>{const win=new BrowserWindow({width:960,height:640,show:false,focusable:false,webPreferences:{contextIsolation:true,nodeIntegration:false}});const ev=s=>win.webContents.executeJavaScript(s);
const until=async s=>{for(let i=0;i<100;i++){if(await ev(s))return;await delay(30);}throw Error('Timeout: '+s);};
try{await win.loadFile(${JSON.stringify(join(dir, 'dist/index.html'))});win.showInactive();await delay(200);await until('!!document.querySelector("input[type=file]")');
await ev(\`window.testFile=()=>new File([Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aWZkAAAAASUVORK5CYII='),c=>c.charCodeAt(0))],'reference.png',{type:'image/png'});
window.inject=(mode)=>{const dt=new DataTransfer();dt.items.add(testFile());if(mode==='select'){const input=document.querySelector('input[type=file]');input.files=dt.files;input.dispatchEvent(new Event('change',{bubbles:true}));}else if(mode==='drop'){document.querySelector('textarea').dispatchEvent(new DragEvent('drop',{bubbles:true,cancelable:true,dataTransfer:dt}));}else{document.querySelector('textarea').dispatchEvent(new ClipboardEvent('paste',{bubbles:true,cancelable:true,clipboardData:dt}));}};
document.querySelector('input[type=file]').click=()=>{window.pickerOpened=true;};document.querySelector('.copilot-attachment-actions button').click();\`);
assert.equal(await ev('window.pickerOpened'),true);
for(const [i,mode] of ['select','drop','paste'].entries()){await ev('inject('+JSON.stringify(mode)+')');await until('window.paths.length==='+ (i+1)+'&&!window.busy');}
assert.equal(await ev('document.querySelectorAll(".attachment-chips img").length'),3);
await ev('document.querySelector(".attachment-chips button").click()');await until('window.paths.length===2');
await ev('window.fail=true;inject("paste")');await until('!!document.querySelector("[role=alert]")&&!window.busy');assert.equal(await ev('window.paths.length'),2);
const results=[];
for(const zoom of [1,1.5]){win.webContents.setZoomFactor(zoom);await delay(100);const g=await ev(\`(()=>{const e=document.querySelector('.copilot-attachment-input'),b=e.querySelector('button');return {client:e.clientWidth,scroll:e.scrollWidth,font:parseFloat(getComputedStyle(b).fontSize),height:b.getBoundingClientRect().height};})()\`);assert(g.scroll<=g.client+1,JSON.stringify(g));assert(g.font<=12&&g.height>=26);results.push({zoom,...g});fs.writeFileSync(${JSON.stringify(dir)}+'/zoom-'+zoom+'.png',(await win.webContents.capturePage()).toPNG());}
await ev('window.fail=false;window.hold=true;inject("paste")');await until('!!window.releaseImport&&window.busy');
await ev('window.setMounted(false)');await until('!document.querySelector(".copilot-attachment-input")&&!window.busy');
await ev('window.setMounted(true)');await until('!!document.querySelector(".copilot-attachment-input")');
await ev('window.hold=false;window.releaseImport()');await delay(100);assert.equal(await ev('window.paths.length'),2);
await ev('inject("paste")');await until('window.paths.length===3&&!window.busy');
await ev('window.holdRead=true;window.callsBeforeAbort=window.calls.length;inject("paste")');await until('window.liveReaders.size===1&&window.busy');
await ev('window.setMounted(false)');await until('window.liveReaders.size===0&&window.liveUrls.size===0&&!window.busy');
assert.equal(await ev('window.readerAborts'),1);assert.equal(await ev('window.calls.length===window.callsBeforeAbort'),true);
assert.equal(await ev('window.createdUrls===window.revokedUrls'),true);
const resources=await ev('({createdUrls:window.createdUrls,revokedUrls:window.revokedUrls,liveUrls:window.liveUrls.size,liveReaders:window.liveReaders.size,readerAborts:window.readerAborts})');
fs.writeFileSync(${JSON.stringify(dir)}+'/resources.json',JSON.stringify(resources,null,2));
console.log(JSON.stringify({result:'passed',results,resources,interactions:['picker','select','drop','paste','remove','error recovery','unmount clears busy','late import ignored','remount accepts input','all URLs revoked','pending reader aborted before import']}));win.destroy();app.quit();
}catch(e){console.error(e);win.destroy();app.exit(1);}});
`,
);
const run = spawnSync(
  electron as unknown as string,
  [join(dir, 'runner.cjs')],
  { encoding: 'utf8', timeout: 60000, windowsHide: true },
);
assert.equal(run.status, 0, run.stdout + run.stderr);
writeFileSync(
  join(dir, 'result.json'),
  JSON.stringify(
    {
      passed: true,
      resources: JSON.parse(readFileSync(join(dir, 'resources.json'), 'utf8')),
      sources: Object.fromEntries(
        [
          'scripts/check-copilot-attachments-ui.ts',
          'studio/electron/renderer/features/copilot/CopilotAttachments.tsx',
        ].map((path) => [
          path,
          createHash('sha256').update(readFileSync(path)).digest('hex'),
        ]),
      ),
    },
    null,
    2,
  ),
);
console.log(JSON.stringify({ evidence: dir }));
console.log(run.stdout);
