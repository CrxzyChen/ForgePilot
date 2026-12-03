import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {app,BrowserWindow,ipcMain} from 'electron';
import {IPC_CHANNELS} from '../../studio/electron/contracts.ts';
import {trustedCommandHandler} from '../../studio/electron/command-handler.ts';
import {ProjectError} from '../../studio/contracts/project.ts';
const {out,sample,bytePortBaseline}=JSON.parse(readFileSync(process.argv[2],'utf8'));
app.setPath('userData',out+'/user-data');
const rows=JSON.parse(readFileSync(sample,'utf8'));
const source=rows.flatMap(r=>r.samples).map(s=>s.sample.data).find(d=>new Set(d.events.map(e=>e.category)).size===2);assert(source);
const instance=source.events.find(e=>e.category==='mesh-instance'),shared=source.events.find(e=>e.category==='material-data-settings');
const data=structuredClone(source);data.events=Array.from({length:256},(_,i)=>structuredClone(i%2?shared:instance));
const url=pathToFileURL(out+'/index.html').href,cases=[],calls=[];let mode='',currentData=structuredClone(data),pendingRead,pendingSource,sequence=0;
let current={version:'native-player-diagnostic-session/11',state:'IDLE',sessionId:null,playerOwner:null};
ipcMain.handle(IPC_CHANNELS.workspacePlayerDiagnostic,trustedCommandHandler(url,async(root,command,input)=>{
 calls.push({root,command,input});
 if(command.endsWith('.status'))return current;
 if(command.endsWith('.start')){assert.equal(input.version,'native-player-diagnostic-session/11');current={...current,version:input.version,state:'RUNNING',sessionId:'player:controlled-'+(++sequence),playerOwner:'session:controlled-'+sequence};return current;}
 if(command.endsWith('.mesh-uploads')){if(mode==='unavailable')throw new ProjectError('PLAYER_CONTROL_RENDERER_TIMEOUT','controlled unavailable');const value={sample:{owner:current.playerOwner,data:structuredClone(currentData)}};if(mode==='hold-read')return new Promise(r=>{pendingRead=()=>r(value);});return value;}
 if(command.endsWith('.mesh-source')){
  if(mode==='stale')throw new ProjectError('PLAYER_MESH_UPLOAD_SOURCE_STALE','controlled changed bytes');
  const t=input.target,component=t.kind==='component',result={format:'native-player-mesh-upload-source-verification/1',sessionId:current.sessionId,target:t,contentSha256:component?t.source.sourceSha256:t.resource.contentSha256,bytes:4096,assetKind:component?'scene':t.role==='mesh'?'mesh':'image',scope:component?'CURRENT_RAW_SOURCE_AND_SEMANTIC_MEMBERSHIP_NOT_CAUSAL_PROOF':'CURRENT_RESOURCE_BYTES_NOT_EVENT_AUTHENTICATION_OR_REFERRER_PROOF'};
  if(mode==='wrong-owner')result.sessionId='player:obsolete';if(mode==='wrong-target')result.target={...t,kind:'wrong'};if(mode==='wrong-hash')result.contentSha256='0'.repeat(64);if(mode==='wrong-scope')result.scope='CAUSE';if(mode==='wrong-kind')result.assetKind='other';if(mode==='over-bytes')result.bytes=component?4194305:67108865;
  if(mode==='hold-source')return new Promise(r=>{pendingSource=()=>r(result);});return result;
 }
 if(command.endsWith('.stop')){current={...current,state:'CLOSED',graceful:true,forced:false,exitCode:0};return current;}
 throw Error('unexpected '+command);
}));
let win;const js=s=>win.webContents.executeJavaScript(s),pause=()=>new Promise(r=>setTimeout(r,30));
async function wait(s){const end=performance.now()+8000;while(!(await js(s))){assert(performance.now()<end,s);await pause();}}
const idle=()=>wait(`document.querySelector('[data-player-diagnostic]')?.getAttribute('aria-busy')==='false'`);
const click=a=>js(`(()=>{const e=document.querySelector('[data-action="${a}"]');if(!e||e.disabled)return false;e.click();return true;})()`);
const refresh=async()=>{assert(await click('status'));await idle();};
const read=async()=>{assert(await click('mesh-uploads'));await idle();};
const count=()=>js('window.opened.length');
const passed=id=>cases.push({id,status:'PASS'});
async function shot(name){win.show();win.focus();await js(`new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))`);await pause();writeFileSync(out+'/'+name+'.png',(await win.webContents.capturePage()).toPNG());}
void app.whenReady().then(async()=>{try{
 win=new BrowserWindow({show:false,width:960,height:640,webPreferences:{preload:out+'/preload.cjs',contextIsolation:true,nodeIntegration:false,sandbox:true}});await win.loadURL(url);await js(`window.mount('D:/controlled/project-a')`);await idle();
 if(bytePortBaseline){assert(await js(`typeof window.aiGameStudio.workspace.meshUploadResource==='function'`),'Missing actual preload mesh resource byte port');passed('actual-preload-byte-port-present');}
 else{
  assert(await js(`!!document.querySelector('[data-action="mesh-uploads"]')`),'Missing explicit manual mesh upload action');assert(await js(`document.querySelector('[data-action="mesh-uploads"]').disabled`));passed('explicit-action-idle-disabled');
  assert(await click('start'));await idle();const initial=calls.length;await pause();assert.equal(calls.length,initial);assert(!calls.some(c=>c.command.endsWith('.mesh-uploads')));await read();assert(await js(`document.querySelectorAll('[data-mesh-upload-event]').length===256 && document.querySelector('[data-player-mesh-uploads]').textContent.includes('不代表 GPU')`));passed('session11-manual-only256-records');
  for(const action of ['locate-mesh-component','locate-mesh-material','locate-mesh-resource']){const before=await count();assert(await click(action));await idle();assert.equal(await count(),before+1);}assert.deepEqual((await js('window.opened')).map(t=>t.kind),['component','component','resource']);passed('separate-components-and-shared-resource-targets');
  const before=await count();mode='stale';await click('locate-mesh-component');await idle();assert(await js(`document.querySelector('[role="alert"]').textContent.includes('PLAYER_MESH_UPLOAD_SOURCE_STALE')`));assert.equal(await count(),before);passed('changed-source-does-not-open');
  for(const bad of ['wrong-owner','wrong-target','wrong-hash','wrong-scope','wrong-kind','over-bytes'])for(const action of ['locate-mesh-component','locate-mesh-resource']){mode=bad;await click(action);await idle();assert(await js(`document.querySelector('[role="alert"]').textContent.includes('PLAYER_MESH_UPLOAD_SOURCE_PROTOCOL')`));assert.equal(await count(),before);}passed('twelve-malformed-receipts-never-open');
  mode='hold-source';await click('locate-mesh-component');await wait('document.querySelector("[data-player-diagnostic]").getAttribute("aria-busy")==="true"');assert(pendingSource);current={...current,sessionId:'player:replacement'};await click('status');await wait(`document.querySelector('[data-player-diagnostic]').textContent.includes('player:replacement')`);pendingSource();await idle();assert.equal(await count(),before);assert(await js(`!document.querySelector('[data-player-mesh-uploads]')`));passed('late-source-owner-replacement');
  mode='';await read();await js('window.holdNavigation=true');await click('locate-mesh-resource');await wait(`typeof window.releaseNavigation==='function'`);await js(`window.mount('D:/controlled/project-b')`);await idle();await js('window.releaseNavigation();window.holdNavigation=false');await pause();assert.equal(await count(),before);passed('project-change-during-final-open');
  mode='hold-read';await click('mesh-uploads');await pause();assert(pendingRead);const reads=calls.filter(c=>c.command.endsWith('.mesh-uploads')).length;assert(!(await click('mesh-uploads')));await js(`window.mount('D:/controlled/project-c')`);await idle();pendingRead();await pause();assert.equal(calls.filter(c=>c.command.endsWith('.mesh-uploads')).length,reads);assert(await js(`!document.querySelector('[data-player-mesh-uploads]')`));passed('busy-and-late-read-project-retirement');
  mode='';await read();await js(`window.mount('D:/controlled/project-c',false)`);await idle();assert(await js(`document.querySelector('[data-action="locate-mesh-component"]').disabled && document.querySelector('[data-action="locate-mesh-resource"]').disabled`));passed('missing-opener-disabled');await js(`window.mount('D:/controlled/project-c',true)`);await idle();
  currentData=structuredClone(data);currentData.events=[];await read();assert(await js(`!!document.querySelector('[data-mesh-upload-empty]')`));passed('empty-attempt');
  currentData=structuredClone(data);currentData.complete=false;currentData.droppedEvents=2;currentData.unattributedEvents=1;currentData.omittedIdentityBindings=3;currentData.outcome='FAILED';currentData.error='controlled render failure';currentData.errorTruncated=true;await read();assert(await js(`document.querySelector('[data-mesh-upload-outcome]').textContent.includes('controlled render failure') && document.querySelector('[data-mesh-upload-outcome]').textContent.includes('已截断')`));passed('failure-incomplete-omission-visible');
  currentData.outcome='DEFERRED';currentData.error=null;currentData.errorTruncated=false;await read();assert(await js(`document.querySelector('[data-mesh-upload-outcome]').textContent.includes('延后')`));passed('deferred-is-not-success');
  currentData=structuredClone(data);currentData.events=[{...structuredClone(instance),renderId:null,objectId:null,meshComponentId:null,materialComponentId:null,attribution:'PARTIAL_OR_UNAVAILABLE'}, {...structuredClone(shared),resources:[{role:'mesh',unavailable:'RESOURCE_IDENTITY_UNAVAILABLE'}]}];currentData.unattributedEvents=2;await read();assert(await js(`Array.from(document.querySelectorAll('[data-player-mesh-uploads] button')).every(b=>b.disabled)`));passed('unavailable-identities-disabled');
  currentData=structuredClone(data);mode='unavailable';await read();assert(await js(`!document.querySelector('[data-player-mesh-uploads]')&&document.querySelector('[role="alert"]').textContent.includes('PLAYER_CONTROL_RENDERER_TIMEOUT')`));passed('failed-read-clears-previous');mode='';await read();
  await click('close');await idle();assert(await js(`document.querySelector('[data-action="mesh-uploads"]').disabled&&document.querySelector('[data-player-mesh-uploads]').textContent.includes('已退出')`));await click('locate-mesh-component');await idle();passed('closed-history-remains-locatable');
  await js(`window.mount('D:/controlled/other')`);await idle();assert(await js(`!document.querySelector('[data-player-mesh-uploads]')`));await js(`window.mount('D:/controlled/project-c')`);await idle();assert(await js(`!document.querySelector('[data-player-mesh-uploads]')`));passed('cross-project-cache-invalidated');
  assert(await click('start'));await wait(`document.querySelector('[data-player-diagnostic]')?.getAttribute('data-state')==='RUNNING'`);await idle();await read();await js(`window.mount(null)`);await pause();await js(`window.mount('D:/controlled/project-c')`);await wait(`document.querySelectorAll('[data-mesh-upload-event]').length===256`);await idle();passed('tab-remount-restores-after-owner-status');
  for(let version=1;version<=10;version++){current={...current,version:'native-player-diagnostic-session/'+version};await refresh();assert(await js(`document.querySelector('[data-action="mesh-uploads"]').disabled&&!document.querySelector('[data-player-mesh-uploads]')`));}passed('older-versions-refused');current={...current,version:'native-player-diagnostic-session/11'};await refresh();await read();
  await js(`document.querySelector('[data-player-mesh-uploads]').scrollIntoView({block:'start'})`);await shot('mesh-normal');win.webContents.setZoomFactor(1.5);await js(`document.getElementById('root').style.width='260px'`);await pause();await shot('mesh-minimum-150');await js(`Object.assign(document.getElementById('root').style,{height:'100vh',overflow:'auto'});document.querySelector('[data-player-mesh-uploads]').scrollIntoView({block:'start'});`);await shot('mesh-minimum-records-150');assert(await js(`document.querySelector('[data-player-diagnostic]').getBoundingClientRect().width<=261`));passed('normal-and260px150percent-captured');
 }
 writeFileSync(out+'/observations.json',JSON.stringify({status:'PASS',cases,calls},null,2));win.destroy();app.exit(0);
}catch(error){writeFileSync(out+'/observations.json',JSON.stringify({status:'FAIL',error:String(error.stack??error),cases,calls},null,2));if(win&&!win.isDestroyed())win.destroy();app.exit(1);}});
