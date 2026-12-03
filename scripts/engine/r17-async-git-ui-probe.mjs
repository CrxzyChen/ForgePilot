import assert from 'node:assert/strict';
import childProcess from 'node:child_process';
import { AsyncLocalStorage } from 'node:async_hooks';
import { syncBuiltinESMExports } from 'node:module';
import { readFileSync,writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { app,ipcMain } from 'electron';
const {out,root,appRoot}=JSON.parse(readFileSync(process.argv[2],'utf8'));
process.env.AIGAME_STUDIO_ROOT=appRoot;process.env.AIGAME_STUDIO_USER_DATA=out+'/user-data';process.env.AIGAME_STUDIO_UI2_GATE_PROJECT=root;process.env.AIGAME_COMPUTE_SERVICE_DIRECTORY=out+'/compute';delete process.env.AIGAME_STUDIO_OPEN_PROJECT;
const scope=new AsyncLocalStorage(),requests=[],calls=[],cases=[],errors=[];
const originals=Object.fromEntries(['spawnSync','execSync','execFileSync','spawn','execFile'].map(k=>[k,childProcess[k]]));
for(const key of Object.keys(originals))childProcess[key]=function(...args){const request=scope.getStore();if(request&&/(?:^|[/\\])git(?:\.exe)?$/iu.test(String(args[0])))calls.push({request:request.id,command:request.command,method:key,args:args[1]});return originals[key].apply(this,args);};
syncBuiltinESMExports();
const ordinary=ipcMain.handle.bind(ipcMain);
ipcMain.handle=(channel,handler)=>ordinary(channel,(event,...args)=>{
 if(channel!=='studio:workspace:execute'||!String(args[0]).startsWith('source-control.'))return handler(event,...args);
 const request={id:requests.length,command:args[0],input:args[1],completed:false};requests.push(request);
 return scope.run(request,async()=>{try{const result=await handler(event,...args);request.result=result;return result;}catch(error){request.error=String(error);throw error;}finally{request.completed=true;}});
});
let win,started=false;
const q=JSON.stringify,js=code=>win.webContents.executeJavaScript(code);
async function wait(test,label){const until=Date.now()+60000;while(Date.now()<until){if(await test())return;await new Promise(r=>setTimeout(r,30));}throw Error('Timed out: '+label);}
const dom=code=>wait(()=>js(`Boolean(${code})`),code);
const click=selector=>js(`document.querySelector(${q(selector)}).click()`);
async function check(id,run){try{cases.push({id,status:'PASS',details:await run()});}catch(error){cases.push({id,status:'FAIL',error:String(error.stack??error)});}}
function verify(batch){for(const r of batch){assert(r.completed);assert.equal(r.result?.ok,true,JSON.stringify(r));assert.equal(r.result.value.changed,false);const actual=calls.filter(c=>c.request===r.id);assert(actual.length>0,'Actual Git subprocess required');assert(actual.every(c=>c.method==='spawn'||c.method==='execFile'),JSON.stringify(actual));}return batch.map(r=>({id:r.id,command:r.command,calls:calls.filter(c=>c.request===r.id)}));}
async function probe(){if(started)return;started=true;try{
 await dom("document.querySelector('.ide-shell-v2')&&window.aiGameStudio");win.setContentSize(1440,920);win.webContents.setZoomFactor(1);
 await click('.activity-bar button[aria-label="源代码管理"]');await dom("document.querySelector('.scm-actions button')");
 await wait(()=>requests.length>=5&&requests.every(r=>r.completed),'initial source-control refresh');
 await check('five-read-refresh-from-visible-button',async()=>{
  const start=requests.length;await click('.scm-actions button');await wait(()=>requests.length>=start+5&&requests.slice(start).every(r=>r.completed),'explicit refresh completion');
  const batch=requests.slice(start);assert.equal(batch.length,5);assert.deepEqual(batch.map(r=>r.command).sort((a,b)=>a.localeCompare(b)),['source-control.status','source-control.history','source-control.branch.list','source-control.remote.list','source-control.stash.list'].sort((a,b)=>a.localeCompare(b)));
  await dom("document.querySelector('.scm-workspace-header small')?.textContent==='main'");await dom("document.querySelector('.scm-file-main[title=\"打开 git-read.txt 的 Diff\"]')");
  assert((await js("document.querySelector('.scm-history').textContent")).includes('Neutral Git baseline'));return verify(batch);
 });
 await check('actual-file-diff-head-and-working-content',async()=>{
  const start=requests.length;await click('.scm-file-main[title="打开 git-read.txt 的 Diff"]');await wait(()=>requests.slice(start).some(r=>r.command==='source-control.diff'&&r.completed),'diff request');
  const batch=requests.slice(start).filter(r=>r.command==='source-control.diff');assert.equal(batch.length,1);const details=verify(batch),data=batch[0].result.value.data;
  assert.equal(data.path,'git-read.txt');assert.equal(data.before,'before\n');assert.equal(data.after,'working\n');assert.equal(data.staged,true);assert.equal(data.unstaged,true);
  await dom("document.querySelector('.diff-editor[aria-label=\"Diff 审查：git-read.txt\"] .monaco-editor')");
  await click('.diff-editor button[aria-label="并排布局"]');
  await dom("document.querySelector('.diff-stats [data-tone=added]')?.textContent==='+1'&&document.querySelector('.diff-stats [data-tone=removed]')?.textContent==='-1'");
  await dom("document.querySelector('.diff-editor .original .view-lines')?.textContent.includes('before')&&document.querySelector('.diff-editor .modified .view-lines')?.textContent.includes('working')");
  await js('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');
  writeFileSync(out+'/git-diff.png',(await win.webContents.capturePage()).toPNG());return {details,data,visibleDiff:true};
 });
}catch(error){errors.push(String(error.stack??error));}finally{
 writeFileSync(out+'/ui-result.json',JSON.stringify({status:errors.length||cases.some(c=>c.status!=='PASS')?'FAIL':'PASS',cases,errors,requests,calls,versions:process.versions,qualification:'NOT_RUN'},null,2));
 writeFileSync(out+'/dom.txt',await js('document.body.innerText'));Object.assign(childProcess,originals);syncBuiltinESMExports();win.destroy();app.exit(errors.length||cases.some(c=>c.status!=='PASS')?1:0);
}}
app.on('browser-window-created',(_event,window)=>{if(win)return;win=window;win.webContents.once('did-finish-load',()=>{win.showInactive();void probe();});});
await import(pathToFileURL(appRoot+'/dist/electron/main/main.js').href);
