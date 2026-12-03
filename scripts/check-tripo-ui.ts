import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { build } from 'vite';
import react from '@vitejs/plugin-react';
import electron from 'electron';

const fixture = JSON.parse(
  readFileSync(join(resolve(process.argv[2]!), 'ui-fixture.json'), 'utf8'),
);
const dir = mkdtempSync(resolve('artifacts/tripo-ui-'));
const source = (path: string) =>
  JSON.stringify(resolve(path).replaceAll('\\', '/'));
writeFileSync(
  join(dir, 'index.html'),
  '<meta charset="UTF-8"><div id="root"></div><script type="module" src="/fixture.tsx"></script>',
);
writeFileSync(
  join(dir, 'fixture.tsx'),
  `
import React from 'react';import{createRoot}from'react-dom/client';
import{AssetJobsPanel}from ${source('studio/electron/renderer/features/asset-jobs/AssetJobsPanel.tsx')};
import ${source('studio/electron/renderer/styles.css')};
const fixture=${JSON.stringify(fixture)};
let state={assetJobs:[fixture.job],assetProviders:fixture.providers,assetJobView:'review',assetCandidatePreviews:{[fixture.job.candidates[0].id]:fixture.preview},assetJobManualModel:false,assetJobDraft:{kind:'threeD',providerId:'tripo',credentialRef:'key',modelId:'v3.1-20260211',prompt:'A low-poly house',outputName:'house.glb',variants:1,parameters:{}}};
const listeners=new Set();const update=patch=>{state={...state,...patch};for(const fn of listeners)fn()};
const session={getSnapshot:()=>state,subscribe:fn=>{listeners.add(fn);return()=>listeners.delete(fn)},setView:assetJobView=>update({assetJobView}),updateDraft:fn=>update({assetJobDraft:fn(state.assetJobDraft)}),setManualModel:assetJobManualModel=>update({assetJobManualModel})};
const settings={credentials:[{id:'key',provider:'tripo',label:'Test credential'}],modelCatalogErrors:{},modelCatalogLoading:[],modelCatalogs:{key:{providerId:'tripo',credentialId:'key',source:'documented-catalog',fetchedAt:new Date().toISOString(),models:[{id:'v3.1-20260211',label:'Tripo 3.1',capabilities:['threeD']}]}}};
window.state=()=>state;window.submitted=false;const noop=()=>{};
createRoot(document.getElementById('root')).render(<div style={{width:350,height:'100vh',overflow:'auto'}}><AssetJobsPanel session={session} settingsSession={{getSnapshot:()=>settings,subscribe:()=>noop}} workspace={{assets:[],files:[]}} guarded={fn=>fn()} importAsset={noop} scanMissingResources={noop} repairMissingResource={noop} missingResources={[]} openFile={noop} refreshCredentialModels={async()=>settings.modelCatalogs.key} submitAssetJob={()=>window.submitted=true} runAssetJob={noop} onAssetImported={async()=>{}} rejectAssetCandidate={noop} regenerateAssetCandidate={noop}/></div>);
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
const{app,BrowserWindow}=require('electron');const assert=require('node:assert/strict');const fs=require('node:fs');app.setPath('userData',${JSON.stringify(join(dir, 'profile'))});const delay=ms=>new Promise(r=>setTimeout(r,ms));
app.whenReady().then(async()=>{const win=new BrowserWindow({width:960,height:640,show:false,webPreferences:{contextIsolation:true,nodeIntegration:false,offscreen:true}});win.webContents.on('console-message',(_,level,message)=>console.log(message));const ev=async s=>{try{return await win.webContents.executeJavaScript(s)}catch(e){console.error(s);throw e}};try{await win.loadFile(${JSON.stringify(join(dir, 'dist/index.html'))});
for(let i=0;i<100;i++){if(await ev('!!document.querySelector("input[aria-label*=参考]")'))break;await delay(30)}
assert.equal(await ev('document.querySelector("select[aria-label=资源类型]").value'),'threeD');
assert.equal(await ev('document.body.innerText.includes("官方文档目录")'),true);
assert.equal(await ev('document.body.innerText.includes("GLB")'),true);
assert.equal(await ev('document.querySelector(".asset-candidates img").src.startsWith("data:image/png;")'),true);
await ev('(()=>{const input=document.querySelector("input[aria-label*=参考]");Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(input,"references/hero.png");input.dispatchEvent(new Event("input",{bubbles:true}));})()');
await delay(60);assert.equal(await ev('window.state().assetJobDraft.parameters.imagePath'),'references/hero.png');
for(const zoom of [1,1.5]){win.webContents.setZoomFactor(zoom);await delay(120);assert.equal(await ev('document.documentElement.scrollWidth<=innerWidth'),true);fs.writeFileSync(${JSON.stringify(dir)}+'/preview-'+zoom+'.png',(await win.webContents.capturePage()).toPNG());}
fs.writeFileSync(${JSON.stringify(dir)}+'/result.json',JSON.stringify({passed:true,checks:['3D kind','documented catalog label','reference input','GLB metadata','supplier image preview','960px at 100/150 percent']}));win.destroy();app.quit();}catch(e){console.error(e);win.destroy();app.exit(1)}});
`,
);
const result = spawnSync(
  electron as unknown as string,
  [join(dir, 'runner.cjs')],
  { encoding: 'utf8', timeout: 60000, windowsHide: true },
);
assert.equal(result.status, 0, result.stdout + result.stderr);
console.log(dir);
