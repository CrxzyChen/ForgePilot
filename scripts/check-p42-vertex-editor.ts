import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { build } from 'vite';
import react from '@vitejs/plugin-react';
import electronPath from 'electron';

const root = resolve('.'),
  temporary = mkdtempSync(join(root, 'artifacts', 'p42-vertex-ui-'));
const source = (p: string) => JSON.stringify(resolve(p).replaceAll('\\', '/'));
writeFileSync(
  join(temporary, 'index.html'),
  '<html><head><meta charset="UTF-8"></head><body><div id="root"></div><script type="module" src="/fixture.tsx"></script></body></html>',
);
writeFileSync(
  join(temporary, 'fixture.tsx'),
  `
import React from 'react';import {createRoot} from 'react-dom/client';
import {ControlMeshVertexEditor} from ${source('studio/electron/renderer/ControlMeshVertexEditor.tsx')};
import {ControlMeshSurfaceEditor} from ${source('studio/electron/renderer/ControlMeshSurfaceEditor.tsx')};
import ${source('studio/electron/renderer/styles.css')};
window.calls=[];
const mesh={schemaVersion:'1.0.0',vertices:[{id:'vertex:a',position:[0,0,0]}],edges:[],faces:[]};
window.surfaceCalls=[];
createRoot(document.getElementById('root')).render(<div className="model-inspector" style={{width:'310px'}}><ControlMeshVertexEditor partId="part:surface" mesh={mesh} disabled={false} onEdit={async operations=>{window.calls.push(operations);return false;}}/><ControlMeshSurfaceEditor partId="part:surface" geometry={{kind:'controlMesh',mesh}} disabled={false} onEdit={operations=>{window.surfaceCalls.push(operations);return new Promise(resolve=>{window.finishSurface=resolve;});}}/></div>);
`,
);
await build({
  configFile: false,
  root: temporary,
  base: './',
  plugins: [react()],
  logLevel: 'warn',
  build: { outDir: join(temporary, 'dist'), emptyOutDir: true },
});
writeFileSync(
  join(temporary, 'runner.cjs'),
  `
const {app,BrowserWindow}=require('electron');const assert=require('node:assert/strict');const fs=require('fs');
app.setPath('userData',${JSON.stringify(join(temporary, 'user-data'))});
const delay=ms=>new Promise(r=>setTimeout(r,ms));
app.whenReady().then(async()=>{const w=new BrowserWindow({width:960,height:640,show:false});try{
await w.loadFile(${JSON.stringify(join(temporary, 'dist', 'index.html'))});
const run=async s=>{try{return await w.webContents.executeJavaScript(s);}catch(e){throw new Error(s,{cause:e});}};
for(let i=0;i<100;i++){if(await run('!!document.querySelector("form")'))break;await delay(30);}
const results=[];
for(const zoom of [1,1.5]){w.webContents.setZoomFactor(zoom);await delay(100);
const geometry=await run('(()=>{const p=document.querySelector(".model-inspector"),e=document.querySelector("input");return {width:p.clientWidth,scroll:p.scrollWidth,font:parseFloat(getComputedStyle(e).fontSize),background:getComputedStyle(e).backgroundColor};})()');
assert(geometry.scroll<=geometry.width+1);assert(geometry.font<=12);assert.notEqual(geometry.background,'rgb(255, 255, 255)');results.push({zoom,...geometry});
fs.writeFileSync(${JSON.stringify(temporary)}+'/vertex-'+zoom+'.png',(await w.webContents.capturePage()).toPNG());
await run('document.querySelectorAll("form")[1].scrollIntoView({block:"end"})');await delay(30);
const reachable=await run('(()=>{const r=document.querySelectorAll("button")[1].getBoundingClientRect();return r.top>=0&&r.bottom<=innerHeight;})()');assert(reachable,'surface apply must be reachable at each zoom');
fs.writeFileSync(${JSON.stringify(temporary)}+'/surface-'+zoom+'.png',(await w.webContents.capturePage()).toPNG());}
const fill=async value=>{await run('(()=>{const e=document.querySelector("form input");Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(e,'+JSON.stringify(value)+');e.dispatchEvent(new Event("input",{bubbles:true}));})()');await delay(30);};
await fill('invalid');await run('document.querySelector("button").click()');await delay(30);assert.equal(await run('window.calls.length'),0);assert(await run('!!document.querySelector("[role=alert]")'));
await fill('1.5');await run('document.querySelector("button").click()');await delay(50);
assert.deepEqual(await run('window.calls[0]'),[{kind:'mesh.vertices.set',partId:'part:surface',vertices:[{id:'vertex:a',position:[1.5,0,0]}]}]);
assert.equal(await run('document.querySelector("form input").value'),'1.5');assert((await run('document.querySelector("[role=alert]").textContent')).includes('未应用'));
await run('(()=>{const s=document.querySelectorAll("select")[1];s.value="smooth";s.dispatchEvent(new Event("change",{bubbles:true}));})()');await delay(30);
await run('(()=>{const s=document.querySelectorAll("select")[2];s.value="2";s.dispatchEvent(new Event("change",{bubbles:true}));})()');await delay(30);
await run('document.querySelectorAll("button")[1].click()');await delay(30);
assert.equal(await run('window.surfaceCalls.length'),1);
assert.equal(await run('document.querySelectorAll("button")[1].disabled'),true);
assert.equal(await run('document.querySelectorAll("select")[2].disabled'),true);
assert.equal(await run('window.surfaceCalls[0][0].kind'),'part.update');
assert.equal(await run('window.surfaceCalls[0][0].patch.geometry.shading'),'smooth');
assert.equal(await run('window.surfaceCalls[0][0].patch.geometry.subdivision'),2);
assert.equal(await run('window.surfaceCalls[0][0].patch.geometry.mesh.vertices[0].id'),'vertex:a');
await run('window.finishSurface(false)');await delay(30);
assert.equal(await run('document.querySelectorAll("select")[2].value'),'2');
assert((await run('document.body.textContent')).includes('曲面设置未应用'));
console.log(JSON.stringify({gate:'P42 vertex and surface inspector',result:'passed',results}));w.destroy();app.exit(0);
}catch(e){console.error(e);w.destroy();app.exit(1);}});
`,
);
const result = spawnSync(
  electronPath as unknown as string,
  [join(temporary, 'runner.cjs')],
  { encoding: 'utf8', windowsHide: true, timeout: 60000 },
);
assert.equal(result.status, 0, result.stdout + result.stderr);
console.log(result.stdout);
console.log(JSON.stringify({ evidence: temporary }));
