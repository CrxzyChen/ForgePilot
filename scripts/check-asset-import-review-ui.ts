import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { build } from 'vite';
import react from '@vitejs/plugin-react';
import electron from 'electron';

// Renderer ownership and interaction checks. Actual import and rollback are
// exercised separately by the backend / real Electron integration scenarios.
const dir = mkdtempSync(resolve('artifacts/asset-import-review-ui-'));
const source = (path: string) =>
  JSON.stringify(resolve(path).replaceAll('\\', '/'));
writeFileSync(
  join(dir, 'index.html'),
  '<meta charset="UTF-8"><div id="root"></div><script type="module" src="/fixture.tsx"></script>',
);
writeFileSync(
  join(dir, 'fixture.tsx'),
  `
import React,{useState}from'react';import{createRoot}from'react-dom/client';import{flushSync}from'react-dom';
import{AssetCandidateReviewDialog}from ${source('studio/electron/renderer/features/asset-jobs/AssetCandidateReviewDialog.tsx')};
import ${source('studio/electron/renderer/styles.css')};
const candidates=[0,1].map(i=>({id:'candidate-'+i,path:'candidates/image-'+i+'.png',sha256:String(i+1).repeat(64),bytes:1234,mime:'image/png',media:{kind:'image',width:40,height:40,format:'png',hasAlpha:true},reviewState:'awaitingReview',recommendation:null}));
const calls={prepare:[],confirm:[],cancel:[],refresh:0};let settings={},pendingPrepare=[],pendingConfirm=[];
const image='data:image/svg+xml,'+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40"><rect width="40" height="40" fill="#40c5c7"/></svg>');
const prepared=input=>({ok:true,value:{version:'asset-import-review/1',...input,sha256:input.expectedSha256,reviewId:'review-'+input.requestId,scopeHash:'scope-'+input.candidateId,proposalHash:'proposal',baseFingerprint:'base',outputName:input.candidateId+'.png',summary:'完整导入范围',expiresAt:new Date(Date.now()+60000).toISOString(),warnings:[],files:[{path:'assets/'+input.candidateId+'.png',action:'add',beforeHash:null,afterHash:input.expectedSha256},{path:'project/manifest.json',action:'replace',beforeHash:'old',afterHash:'new'},{path:'assets/replaced-source.png',action:'delete',beforeHash:'old',afterHash:null}]}});
window.aiGameStudio={workspace:{assetJobs:{
 preview:async(_job,id)=>settings.previewError?{ok:false,error:{code:'PREVIEW_INVALID',message:'candidate failed'}}:{ok:true,value:{candidate:candidates.find(c=>c.id===id),dataUrl:image}},
 prepareImportReview:async input=>{calls.prepare.push(input);if(settings.holdPrepare&&input.candidateId==='candidate-0')return new Promise(resolve=>pendingPrepare.push(()=>resolve(prepared(input))));return prepared(input)},
 cancelImportReview:async input=>{calls.cancel.push(input);if(settings.cancelDuring&&pendingConfirm.length){for(const pending of pendingConfirm.splice(0))pending.resolve({ok:false,error:{code:'ASSET_IMPORT_REVIEW_CANCELLED',message:'已在提交前取消'}});return{ok:true,value:{cancelled:true}}}return{ok:true,value:{cancelled:pendingConfirm.length===0}}},
 confirmImportReview:async input=>{calls.confirm.push(input);if(settings.confirmError){settings.confirmError=false;return{ok:false,error:{code:'ASSET_IMPORT_REVIEW_STALE',message:'项目已变化，请重新准备'}}}if(settings.holdConfirm)return new Promise(resolve=>pendingConfirm.push({input,resolve}));return{ok:true,value:{id:input.jobId,status:'imported',selectedCandidateId:input.candidateId}}}
}}};
function App(){const[open,setOpen]=useState(false),[index,setIndex]=useState(0);window.control={
 reset:options=>{flushSync(()=>setOpen(false));settings=options||{};for(const key of ['prepare','confirm','cancel'])calls[key]=[];calls.refresh=0;pendingPrepare=[];pendingConfirm=[];flushSync(()=>{setIndex(0);setOpen(true)})},
 calls:()=>structuredClone(calls),releasePrepare:()=>pendingPrepare.splice(0).forEach(fn=>fn()),releaseConfirm:()=>pendingConfirm.splice(0).forEach(({input,resolve})=>resolve({ok:true,value:{id:input.jobId,status:'imported',selectedCandidateId:input.candidateId}})),
 close:()=>flushSync(()=>setOpen(false))};
return open&&<AssetCandidateReviewDialog key={index} job={{id:'job-0',status:settings.jobStatus||'awaitingReview',selectedCandidateId:settings.selectedCandidateId||null,outputName:'image.png',prompt:'test prompt',candidates}} candidate={candidates[index]} position={index} total={2} onPrevious={()=>setIndex(index-1)} onNext={()=>setIndex(index+1)} onClose={()=>setOpen(false)} onImported={async()=>{calls.refresh++;if(settings.refreshError)throw Error('refresh interrupted')}}/>}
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
const{app,BrowserWindow}=require('electron');const assert=require('node:assert/strict');const fs=require('node:fs');
app.setPath('userData',${JSON.stringify(join(dir, 'profile'))});const delay=ms=>new Promise(r=>setTimeout(r,ms));
app.whenReady().then(async()=>{const win=new BrowserWindow({width:1120,height:800,show:false,webPreferences:{contextIsolation:true,nodeIntegration:false,offscreen:true}});const errors=[];win.webContents.on('console-message',(_event,level,message)=>{if(level>=3)errors.push(message)});
const ev=s=>win.webContents.executeJavaScript(s);const wait=async(s,label)=>{for(let i=0;i<150;i++){if(await ev(s))return;await delay(30)}throw Error('Timeout: '+label)};
const confirm='document.querySelector("[data-action=confirm-candidate-import]")';const close='document.querySelector("[data-action=close-candidate-review]")';const ready=()=>wait(confirm+'&&!'+confirm+'.disabled','ready');const cases=[];
try{await win.loadFile(${JSON.stringify(join(dir, 'dist/index.html'))});await wait('!!window.control','fixture');
await ev('window.control.reset({})');await ready();assert.equal(await ev('document.querySelectorAll(".asset-import-scope li").length'),3);assert.equal(await ev('Array.from(document.querySelectorAll(".asset-import-scope li")).map(e=>e.dataset.importAction).join(",")'),'add,replace,delete');await ev(close+'.click()');await wait('!document.querySelector("dialog")','close');assert.equal(await ev('window.control.calls().confirm.length'),0);assert.equal(await ev('window.control.calls().cancel.some(c=>!!c.reviewId)'),true);cases.push('complete scope; close cancels prepared review without import');
await ev('window.control.reset({holdPrepare:true})');await wait('window.control.calls().prepare.length===1','prepare');await ev(close+'.click()');await ev('window.control.releasePrepare()');await wait('window.control.calls().cancel.some(c=>!!c.reviewId)','late prepare discarded');assert.equal(await ev('!!document.querySelector("dialog")'),false);cases.push('late prepare after close cancelled and ignored');
await ev('window.control.reset({holdPrepare:true})');await wait('window.control.calls().prepare.length===1','held prepare');await ev('Array.from(document.querySelectorAll("nav button")).find(b=>b.textContent.includes("下一件")).click()');await ready();await ev('window.control.releasePrepare()');await delay(50);assert.equal(await ev('document.querySelector("dialog").dataset.candidateId'),'candidate-1');assert.equal(await ev('document.querySelector(".asset-import-scope").innerText.includes("assets/candidate-0.png")'),false);assert.equal(await ev('window.control.calls().cancel.some(c=>!!c.reviewId)'),true);cases.push('switch cancels old request; late scope never replaces current candidate');
await ev('window.control.reset({confirmError:true})');await ready();await ev(confirm+'.click()');await wait('document.body.innerText.includes("ASSET_IMPORT_REVIEW_STALE")','stale error');assert.equal(await ev(confirm+'.disabled'),true);await ev('Array.from(document.querySelectorAll("button")).find(b=>b.textContent.includes("重新准备并核对")).click()');await ready();assert.equal(await ev('window.control.calls().prepare.length'),2);assert.equal(await ev('window.control.calls().confirm.length'),1);cases.push('stale confirmation blocks retry until scope is prepared again');
await ev('window.control.reset({holdConfirm:true,refreshError:true})');await ready();await ev('(()=>{const b='+confirm+';b.click();b.click()})()');await wait('window.control.calls().confirm.length===1','confirmation');assert.equal(await ev(close+'.disabled'),true);assert.equal(await ev('Array.from(document.querySelectorAll("nav button")).every(b=>b.disabled)'),true);await ev('document.querySelector("dialog").dispatchEvent(new Event("cancel",{cancelable:true}))');assert.equal(await ev('!!document.querySelector("dialog")'),true);await ev('document.querySelector("[data-action=cancel-candidate-import]").click()');await wait('document.body.innerText.includes("导入已进入提交阶段")','cancel awaits commit');await ev('window.control.releaseConfirm()');await wait('document.body.innerText.includes("资源已导入，列表刷新失败")','committed refresh failure');assert.equal(await ev(confirm+'.disabled'),true);assert.equal(await ev(confirm+'.textContent'),'已导入');await ev(confirm+'.click()');assert.equal(await ev('window.control.calls().confirm.length'),1);cases.push('double click confirms once; cancel cannot undo commit; refresh failure retains imported result');
await ev('window.control.reset({holdConfirm:true,cancelDuring:true})');await ready();await ev(confirm+'.click()');await wait('!!document.querySelector("[data-action=cancel-candidate-import]")','cancel control');await ev('document.querySelector("[data-action=cancel-candidate-import]").click()');await wait('document.body.innerText.includes("ASSET_IMPORT_REVIEW_CANCELLED")','confirmed cancellation');assert.equal(await ev('window.control.calls().refresh'),0);assert.equal(await ev(confirm+'.disabled'),true);assert.equal(await ev('!!document.querySelector("dialog")'),true);cases.push('explicit cancellation waits for confirmed outcome; no false imported state');
await ev('window.control.reset({previewError:true})');await wait('document.body.innerText.includes("PREVIEW_INVALID")','invalid preview');await wait('document.querySelectorAll(".asset-import-scope li").length===3','prepared scope');assert.equal(await ev(confirm+'.disabled'),true);cases.push('failed candidate display blocks import despite ready scope');
await ev('window.control.reset({jobStatus:"awaitingImportApproval",selectedCandidateId:"candidate-1"})');await wait('document.body.innerText.includes("待导入任务仅可确认原来已选择的候选")','legacy selection boundary');assert.equal(await ev('window.control.calls().prepare.length'),0);assert.equal(await ev(confirm+'.disabled'),true);await ev('Array.from(document.querySelectorAll("nav button")).find(b=>b.textContent.includes("下一件")).click()');await ready();assert.equal(await ev('window.control.calls().prepare[0].candidateId'),'candidate-1');cases.push('legacy pending import prepares only the formerly selected candidate');
await ev('window.control.reset({jobStatus:"imported",selectedCandidateId:"candidate-1"})');await wait('document.body.innerText.includes("已导入另一候选")','unselected candidate after import');assert.equal(await ev('document.querySelector("header small").textContent.includes("尚未导入项目")'),true);assert.equal(await ev(confirm+'.disabled'),true);assert.equal(await ev('window.control.calls().prepare.length'),0);await ev('Array.from(document.querySelectorAll("nav button")).find(b=>b.textContent.includes("下一件")).click()');await wait(confirm+'.textContent==="已导入"','selected imported candidate');cases.push('only the adopted candidate is shown as imported');
await ev('window.control.reset({})');await ready();for(const [width,height,zoom] of [[1120,800,1],[900,700,1.5]]){win.setSize(width,height);win.webContents.setZoomFactor(zoom);await delay(150);await ev('document.querySelector(".asset-import-scope").scrollIntoView({block:"center"})');await delay(150);const layout=await ev('(()=>{const d=document.querySelector("dialog"),f=d.querySelector("footer"),r=f.getBoundingClientRect(),m=d.querySelector("main").getBoundingClientRect(),s=d.querySelector(".asset-import-scope ul").getBoundingClientRect(),image=d.querySelector(".asset-candidate-image").getBoundingClientRect(),scope=d.querySelector(".asset-import-scope").getBoundingClientRect();return{overflow:d.scrollWidth>d.clientWidth,footerVisible:r.bottom<=innerHeight&&r.top>=0,scopeVisible:s.top>=m.top&&s.bottom<=m.bottom,imageBeforeScope:image.bottom<=scope.top,files:document.querySelectorAll(".asset-import-scope li").length}})()');assert.equal(layout.overflow,false);assert.equal(layout.footerVisible,true);assert.equal(layout.scopeVisible,true);assert.equal(layout.imageBeforeScope,true);assert.equal(layout.files,3);fs.writeFileSync(${JSON.stringify(dir)}+'/scope-'+zoom+'.png',(await win.webContents.capturePage()).toPNG())}cases.push('complete scope scrolls into view without image overlap; footer visible at narrow 150% layout');
assert.deepEqual(errors,[]);fs.writeFileSync(${JSON.stringify(join(dir, 'result.json'))},JSON.stringify({passed:true,cases},null,2));win.destroy();app.quit();}catch(error){console.error(error);fs.writeFileSync(${JSON.stringify(join(dir, 'failure.txt'))},String(error));win.destroy();app.exit(1)}});
`,
);
const result = spawnSync(
  electron as unknown as string,
  [join(dir, 'runner.cjs')],
  { encoding: 'utf8', timeout: 60000, windowsHide: true },
);
assert.equal(result.status, 0, result.stdout + result.stderr);
console.log(JSON.stringify({ passed: true, output: dir }));
