import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { build } from 'vite';
import react from '@vitejs/plugin-react';
import electronPath from 'electron';

const root = mkdtempSync(join(resolve('artifacts'), 'credential-delete-ui-'));
const source = (file: string) =>
  JSON.stringify(resolve(file).replaceAll('\\', '/'));
const workbench = readFileSync(
  'studio/electron/renderer/Workbench.tsx',
  'utf8',
);
assert(
  !workbench
    .slice(
      workbench.indexOf('const removeCredential'),
      workbench.indexOf('const renderTree'),
    )
    .includes('window.confirm'),
);
writeFileSync(
  join(root, 'index.html'),
  '<div id="root"></div><script type="module" src="/fixture.tsx"></script>',
);
writeFileSync(
  join(root, 'fixture.tsx'),
  `
import React,{useState} from 'react';
import {createRoot} from 'react-dom/client';
import {CredentialDeleteButton} from ${source('studio/electron/renderer/CredentialDeleteButton.tsx')};
import ${source('studio/electron/renderer/styles.css')};
function Fixture(){
 const [present,setPresent]=useState(true);const [name,setName]=useState('');
 window.confirm=()=>{throw new Error('Native modal must not be used');};
 return <div className="credential-manager">{present&&<div className="credential-row"><span>Fixture</span><CredentialDeleteButton onDelete={async()=>{window.calls=(window.calls||0)+1;await new Promise(r=>window.release=r);if(window.fail)throw new Error('fixture');setPresent(false);}}/></div>}
 <div className="credential-form"><input aria-label="凭据名称" value={name} onChange={e=>setName(e.target.value)}/><button disabled={!name} onClick={()=>{setPresent(true);setName('');}}>加密保存</button></div></div>;
}createRoot(document.getElementById('root')).render(<Fixture/>);
`,
);
await build({
  configFile: false,
  root,
  base: './',
  plugins: [react()],
  logLevel: 'warn',
  build: { outDir: join(root, 'dist') },
});
writeFileSync(
  join(root, 'runner.cjs'),
  `
const {app,BrowserWindow}=require('electron');const assert=require('node:assert/strict');
app.setPath('userData',${JSON.stringify(join(root, 'user-data'))});
const delay=ms=>new Promise(r=>setTimeout(r,ms));
app.whenReady().then(async()=>{
const win=new BrowserWindow({width:960,height:640,show:false});const run=async s=>{try{return await win.webContents.executeJavaScript(s);}catch(e){throw new Error(s,{cause:e});}};
try{
 await win.loadFile(${JSON.stringify(join(root, 'dist/index.html'))});
 win.webContents.debugger.attach('1.3');await win.webContents.debugger.sendCommand('Emulation.setFocusEmulationEnabled',{enabled:true});
 for(let i=0;i<100;i++){if(await run('!!document.querySelector(".credential-row button")'))break;await delay(25);}
 const click=text=>run('Array.from(document.querySelectorAll("button")).find(b=>b.textContent.trim()==='+JSON.stringify(text)+').click()');
 await click('删除');await delay(30);await click('取消');await delay(30);
 assert.equal(await run('window.calls||0'),0);
 assert.equal(await run('document.activeElement.textContent.trim()'),'删除');
 await click('删除');await delay(30);await run('(()=>{const b=Array.from(document.querySelectorAll("button")).find(b=>b.textContent.trim()==="确认删除");b.click();b.click();})()');await delay(30);
 assert.equal(await run('window.calls'),1);
 await run('window.fail=true;window.release()');await delay(30);
 assert(await run('!!document.querySelector("[role=alert]")'));
 await click('确认删除');await delay(30);await run('window.fail=false;window.release()');await delay(30);
 assert.equal(await run('!!document.querySelector(".credential-row")'),false);
 await run('document.querySelector("input").focus()');for(const keyCode of 'replacement'){win.webContents.sendInputEvent({type:'char',keyCode});await delay(10);}await delay(50);
 assert.equal(await run('document.querySelector("input").value'),'replacement');
 assert.equal(await run('document.querySelector(".credential-form button").disabled'),false);
 await click('加密保存');await delay(30);assert(await run('!!document.querySelector(".credential-row")'));
 console.log('PASS credential delete: cancel, focus, duplicate guard, failure/retry, keyboard input and re-add UI');
 win.destroy();app.exit(0);
}catch(e){console.error(e);win.destroy();app.exit(1);}});
`,
);
const result = spawnSync(
  electronPath as unknown as string,
  [join(root, 'runner.cjs')],
  { encoding: 'utf8', windowsHide: true, timeout: 60000 },
);
assert.equal(result.status, 0, result.stdout + result.stderr);
console.log(result.stdout, root);
