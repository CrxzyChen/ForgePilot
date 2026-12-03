import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {app,BrowserWindow,ipcMain} from 'electron';
import {IPC_CHANNELS} from '../../studio/electron/contracts.ts';
import {trustedCommandHandler} from '../../studio/electron/command-handler.ts';
import {ProjectError} from '../../studio/contracts/project.ts';
const {out,gpu}=JSON.parse(readFileSync(process.argv[2],'utf8'));app.setPath('userData',out+'/user-data');
const native=JSON.parse(readFileSync(gpu,'utf8')),templates=[...new Map(Object.values(native).filter(v=>v?.events).flatMap(v=>v.events).map(e=>[e.category,e])).values()];assert.equal(templates.length,10);
const data=structuredClone(native.cold);data.events=Array.from({length:256},(_,i)=>structuredClone(templates[i%10]));
const url=pathToFileURL(out+'/index.html').href,cases=[],calls=[];let mode='',currentData=structuredClone(data),pendingRead,sequence=0;
let current={version:'native-player-diagnostic-session/14',state:'IDLE',sessionId:null,playerOwner:null};
ipcMain.handle(IPC_CHANNELS.workspacePlayerDiagnostic,trustedCommandHandler(url,async(root,command,input)=>{
 calls.push({root,command,input});
 if(command.endsWith('.status'))return current;
 if(command.endsWith('.start')){assert.equal(input.version,'native-player-diagnostic-session/14');current={...current,version:input.version,state:'RUNNING',sessionId:'player:controlled-'+(++sequence),playerOwner:'session:controlled-'+sequence};return current;}
 if(command.endsWith('.frame-uploads')){if(mode==='unavailable')throw new ProjectError('PLAYER_CONTROL_RENDERER_TIMEOUT','controlled unavailable');const value={sample:{owner:current.playerOwner,data:structuredClone(currentData)}};if(mode==='hold-read')return new Promise(r=>{pendingRead=()=>r(value);});return value;}
 if(command.endsWith('.stop')){current={...current,state:'CLOSED',graceful:true,forced:false,exitCode:0};return current;}
 throw Error('unexpected '+command);
}));
let win;const js=s=>win.webContents.executeJavaScript(s),pause=()=>new Promise(r=>setTimeout(r,30));
async function wait(s){const end=performance.now()+8000;while(!(await js(s))){assert(performance.now()<end,s);await pause();}}
const idle=()=>wait(`document.querySelector('[data-player-diagnostic]')?.getAttribute('aria-busy')==='false'`);
const click=a=>js(`(()=>{const e=document.querySelector('[data-action="${a}"]');if(!e||e.disabled)return false;e.click();return true;})()`);
const refresh=async()=>{assert(await click('status'));await idle();};
const read=async()=>{assert(await click('frame-uploads'));await idle();};
const passed=id=>cases.push({id,status:'PASS'});
async function shot(name){win.show();win.focus();await js(`new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))`);await pause();writeFileSync(out+'/'+name+'.png',(await win.webContents.capturePage()).toPNG());}
void app.whenReady().then(async()=>{try{
 win=new BrowserWindow({show:false,width:960,height:640,webPreferences:{preload:out+'/preload.cjs',contextIsolation:true,nodeIntegration:false,sandbox:true}});await win.loadURL(url);await js(`window.mount('D:/controlled/project-a')`);await idle();
 assert(await js(`!!document.querySelector('[data-action="frame-uploads"]')`),'Missing explicit manual frame upload action');assert(await js(`document.querySelector('[data-action="frame-uploads"]').disabled`));passed('idle-disabled');
 assert(await click('start'));await idle();const initial=calls.length;await pause();assert.equal(calls.length,initial);assert(!calls.some(c=>c.command.endsWith('.frame-uploads')));await read();assert(await js(`document.querySelectorAll('[data-frame-upload-event]').length===256`));passed('session14-manual-only256-records');
 assert(await js(`new Set([...document.querySelectorAll('[data-frame-upload-event]')].map(r=>r.dataset.frameCategory)).size===10`));assert(await js(`document.querySelector('[data-player-frame-uploads]').textContent.includes('不代表 GPU')`));passed('ten-categories-cpu-meaning');
 currentData=structuredClone(native.cold);await read();assert(await js(`document.querySelectorAll('[data-frame-texture]').length===2&&document.querySelector('[data-player-frame-uploads]').textContent.includes('sRGB')&&document.querySelector('[data-player-frame-uploads]').textContent.includes('font:noto-sans-sc')`));assert(!(await js(`document.querySelector('[data-player-frame-uploads] button')`)));passed('texture-identity-without-invented-path');
 for(const action of ['renderer','gpu','controller-gpu','uploads','controller-uploads','mesh-uploads','static-uploads','read','audio','close'])assert(await js(`!document.querySelector('[data-action="${action}"]').disabled`));passed('inherited-actions-available');
 currentData=structuredClone(data);mode='hold-read';await click('frame-uploads');await pause();assert(pendingRead);const reads=calls.filter(c=>c.command.endsWith('.frame-uploads')).length;assert(!(await click('frame-uploads')));await js(`window.mount('D:/controlled/project-b')`);await idle();pendingRead();await pause();assert.equal(calls.filter(c=>c.command.endsWith('.frame-uploads')).length,reads);assert(await js(`!document.querySelector('[data-player-frame-uploads]')`));passed('busy-late-read-project-retirement');mode='';
 currentData=structuredClone(data);currentData.events=[];await read();assert(await js(`!!document.querySelector('[data-frame-upload-empty]')`));passed('empty-attempt');
 currentData=structuredClone(data);currentData.complete=false;currentData.droppedEvents=2;currentData.outcome='FAILED';currentData.error='controlled render failure';currentData.errorTruncated=true;await read();assert(await js(`document.querySelector('[data-frame-upload-outcome]').textContent.includes('controlled render failure')&&document.querySelector('[data-frame-upload-outcome]').textContent.includes('已截断')&&document.querySelector('[data-frame-upload-outcome]').textContent.includes('未记录 2')`));passed('failed-incomplete-truncated');
 currentData.outcome='DEFERRED';currentData.error=null;currentData.errorTruncated=false;await read();assert(await js(`document.querySelector('[data-frame-upload-outcome]').textContent.includes('延后')`));passed('deferred-not-success');
 currentData=structuredClone(native.cold);currentData.context.sourceTick=null;currentData.events=[currentData.events.find(e=>e.category==='ui-image-texture')];currentData.events[0].resource={unavailable:'UI_IMAGE_IDENTITY_UNAVAILABLE'};await read();assert(await js(`document.querySelector('[data-player-frame-uploads]').textContent.includes('图片身份未知')&&document.querySelector('[data-player-frame-uploads]').textContent.includes('Tick 未知')`));passed('unavailable-context-and-resource');
 mode='unavailable';await read();assert(await js(`!document.querySelector('[data-player-frame-uploads]')&&document.querySelector('[role="alert"]').textContent.includes('PLAYER_CONTROL_RENDERER_TIMEOUT')`));passed('failed-read-clears-previous');mode='';currentData=structuredClone(data);await read();
 await click('close');await idle();assert(await js(`document.querySelector('[data-action="frame-uploads"]').disabled&&document.querySelector('[data-player-frame-uploads]').textContent.includes('已退出')`));passed('closed-history');
 await js(`window.mount('D:/controlled/other')`);await idle();assert(await js(`!document.querySelector('[data-player-frame-uploads]')`));await js(`window.mount('D:/controlled/project-b')`);await idle();assert(await js(`!document.querySelector('[data-player-frame-uploads]')`));passed('cross-project-cache-cleared');
 await wait(`document.querySelector('[data-player-diagnostic]')?.getAttribute('data-state')==='CLOSED'`);assert(await click('start'));await wait(`document.querySelector('[data-player-diagnostic]')?.getAttribute('data-state')==='RUNNING'`);await idle();await read();await js(`window.mount(null)`);await pause();await js(`window.mount('D:/controlled/project-b')`);await wait(`document.querySelectorAll('[data-frame-upload-event]').length===256`);await idle();passed('tab-remount-owner-checked');
 await js(`window.retainedFrame.data.format='native-player-frame-upload-events/2'`);await refresh();assert(await js(`!document.querySelector('[data-player-frame-uploads]')`));await read();passed('mismatched-cache-cleared');
 currentData.format='native-player-frame-upload-events/2';await read();assert(await js(`!document.querySelector('[data-player-frame-uploads]')&&document.querySelector('[role="alert"]').textContent.includes('PLAYER_FRAME_UPLOAD_PROTOCOL')`));passed('wrong-format-rejected');currentData=structuredClone(data);
 for(let version=1;version<=13;version++){current={...current,version:'native-player-diagnostic-session/'+version};await refresh();assert(await js(`document.querySelector('[data-action="frame-uploads"]').disabled&&!document.querySelector('[data-player-frame-uploads]')`));}passed('versions1-to13-refused');current={...current,version:'native-player-diagnostic-session/14'};await refresh();await read();
 await js(`document.querySelector('[data-player-frame-uploads]').scrollIntoView({block:'start'})`);await shot('frame-normal');win.webContents.setZoomFactor(1.5);await js(`Object.assign(document.getElementById('root').style,{width:'260px',height:'100vh',overflow:'auto'});document.querySelector('[data-player-frame-uploads]').scrollIntoView({block:'start'});`);await shot('frame-minimum-150');assert(await js(`document.querySelector('[data-player-diagnostic]').getBoundingClientRect().width<=261&&document.getElementById('root').scrollWidth<=document.getElementById('root').clientWidth+1`));passed('minimum260px150percent');
 writeFileSync(out+'/observations.json',JSON.stringify({status:'PASS',cases,calls},null,2));win.destroy();app.exit(0);
}catch(error){writeFileSync(out+'/observations.json',JSON.stringify({status:'FAIL',error:String(error.stack??error),cases,calls},null,2));if(win&&!win.isDestroyed())win.destroy();app.exit(1);}});
