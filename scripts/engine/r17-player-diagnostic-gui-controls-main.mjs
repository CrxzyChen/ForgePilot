import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {app,BrowserWindow,ipcMain} from 'electron';
import {IPC_CHANNELS} from '../../studio/electron/contracts.ts';
import {trustedCommandHandler} from '../../studio/electron/command-handler.ts';
import {ProjectError} from '../../studio/contracts/project.ts';
const {out,roots}=JSON.parse(readFileSync(process.argv[2],'utf8'));
app.setPath('userData',out+'/user-data');
app.whenReady().then(async()=>{
let win,mode='',pendingStart,pendingRead,pendingStatus,sequence=0;const calls=[],cases=[];
const status=(state='IDLE',extra={})=>({version:'native-player-diagnostic-session/2',state,sessionId:null,playerOwner:null,projectRevision:null,copiedFiles:0,copiedBytes:0,forced:false,graceful:false,exitCode:null,errorCode:null,diagnosticState:'unavailable',qualification:'NOT_EVALUATED',closeWitness:null,disposalFallback:false,...extra});
let current=status();const active=()=>status('RUNNING',{sessionId:'player:fixture-'+(++sequence),playerOwner:'session:fixture-'+sequence,projectRevision:'a'.repeat(64),diagnosticState:'attached'});
const audio={protocol:'native-audio-device/1',requestId:'device:snapshot',hostSession:'session:audio-fixture',inventoryRevision:0,generation:0,status:'unavailable',selected:null,devices:[],error:null};
const sample={owner:'session:fixture',data:{format:'native-player-resource-decode-cost/1',records:[],complete:true,droppedRecords:0,inFlightRecords:0,maxRecords:256,maxReturnedBytes:524288}};
const url=pathToFileURL(out+'/index.html').href;
ipcMain.handle(IPC_CHANNELS.workspacePlayerDiagnostic,trustedCommandHandler(url,async(root,command,input)=>{
 calls.push({root,command,input,controlled:true});
 if(command.endsWith('.status')){if(mode==='hold-status')return new Promise(r=>{pendingStatus=r;});return current;}
 if(command.endsWith('.start')){current=active();if(mode==='hold-start'){current={...current,state:'PREPARING'};return new Promise(r=>{pendingStart=r;});}return current;}
 if(command.endsWith('.read')){if(mode==='hold-read')return new Promise(r=>{pendingRead=r;});return{sample};}
 if(command.endsWith('.stop')){if(mode==='fail-close'&&input.mode!=='force'){current={...current,state:'STOPPING'};throw new ProjectError('PLAYER_CONTROL_TIMEOUT','controlled close timeout');}current={...current,state:'CLOSED',forced:input.mode==='force',graceful:false,exitCode:input.mode==='force'?1:0};return current;}
 if(command.endsWith('.audio')){if(input.request){audio.requestId=input.request.requestId;audio.inventoryRevision=1;audio.devices=[{id:'audio-device:fixture',label:'Controlled '+ 'device '.repeat(20),isDefault:true,available:true}];audio.error=input.request.inventoryRevision===0?{code:'NATIVE_AUDIO_INVENTORY_STALE',device:null,generation:0}:null;}return{audio:structuredClone(audio)};}
 throw Error('unexpected');
}));
const js=s=>win.webContents.executeJavaScript(s),pause=()=>new Promise(r=>setTimeout(r,50));
async function wait(s){const until=performance.now()+8000;while(!(await js(s))){assert(performance.now()<until,s);await pause();}}
const click=a=>js(`document.querySelector('[data-action="${a}"]').click()`);
const idle=()=>wait(`document.querySelector('[data-player-diagnostic]')?.getAttribute('aria-busy')==='false'`);
const state=s=>wait(`document.querySelector('[data-player-diagnostic]')?.getAttribute('data-state')===${JSON.stringify(s)}`);
const start=async()=>{await click('start');await state('RUNNING');await idle();};
try{
 win=new BrowserWindow({show:false,width:960,height:640,webPreferences:{preload:out+'/preload.cjs',contextIsolation:true,nodeIntegration:false,sandbox:true}});await win.loadURL(url);await js(`window.mount(${JSON.stringify(roots[0])})`);await state('IDLE');await idle();
 mode='hold-start';await js(`document.querySelector('[data-action="start"]').click();document.querySelector('[data-action="start"]').click()`);await wait(`document.querySelector('[data-player-diagnostic]').getAttribute('aria-busy')==='true'`);await pause();assert.equal(calls.filter(c=>c.command.endsWith('.start')).length,1);await click('status');await state('PREPARING');await click('close');await state('CLOSED');await idle();pendingStart({...current,state:'RUNNING'});await pause();await state('CLOSED');cases.push({id:'duplicate-start-preparation-cancel-late-start',status:'PASS'});
 mode='';await start();mode='hold-read';await click('read');await pause();assert(pendingRead);const stops=calls.filter(c=>c.command.endsWith('.stop')).length;current=status();await js(`window.mount(${JSON.stringify(roots[1])})`);await state('IDLE');pendingRead({sample});await pause();assert.equal(calls.filter(c=>c.command.endsWith('.stop')).length,stops);assert(await js(`!document.querySelector('[data-decode-row]') && !document.body.textContent.includes('本次快照')`));cases.push({id:'project-switch-late-read-and-tab-does-not-stop-host',status:'PASS'});
 mode='';await start();mode='fail-close';await click('close');await state('STOPPING');await idle();assert(await js(`document.body.textContent.includes('PLAYER_CONTROL_TIMEOUT')`));const before=calls.length;await click('force');await wait(`!!document.querySelector('[data-action="confirm-force"]')`);assert.equal(calls.length,before);await click('confirm-force');await state('CLOSED');await idle();assert(await js(`document.body.textContent.includes('已强制退出')`));assert.equal(calls.at(-1).input.mode,'force');cases.push({id:'failed-close-retained-and-explicit-force-confirmation',status:'PASS'});
 mode='';current={...active(),version:'native-player-diagnostic-session/1'};await click('status');await state('RUNNING');await idle();assert(await js(`document.querySelector('[data-action="audio"]').disabled && document.querySelector('[data-action="close"]').textContent.includes('旧版')`));const oldStops=calls.filter(c=>c.command.endsWith('.stop')).length;await click('close');await wait(`!!document.querySelector('[data-action="confirm-force"]')`);assert.equal(calls.filter(c=>c.command.endsWith('.stop')).length,oldStops);await click('confirm-force');await state('CLOSED');await idle();cases.push({id:'old-version-never-labeled-normal-close',status:'PASS'});
 current=status();await click('status');await state('IDLE');await idle();mode='hold-status';await click('status');await pause();assert(pendingStatus);mode='';await click('start');await state('RUNNING');pendingStatus(status());await idle();await state('RUNNING');cases.push({id:'late-status-cannot-overwrite-new-start',status:'PASS'});
 await click('audio');await idle();await click('inventory');await idle();assert(await js(`document.body.textContent.includes('NATIVE_AUDIO_INVENTORY_STALE')`));await click('inventory');await idle();assert.equal(calls.at(-1).input.request.inventoryRevision,1);assert(await js(`!document.querySelector('[role="alert"]') && document.querySelectorAll('[data-audio-device]').length===1`));cases.push({id:'audio-error-retained-and-explicit-revision-retry',status:'PASS'});
 await js(`document.getElementById('app').style.width='260px'`);await pause();await js(`document.querySelector('[data-player-diagnostic] button:not(:disabled)').focus()`);win.show();win.focus();win.webContents.focus();await pause();win.webContents.sendInputEvent({type:'keyDown',keyCode:'Tab'});win.webContents.sendInputEvent({type:'keyUp',keyCode:'Tab'});await pause();const geometry=await js(`(()=>{const p=document.querySelector('[data-player-diagnostic]'),b=document.activeElement;return{width:p.getBoundingClientRect().width,scroll:p.scrollWidth,client:p.clientWidth,outline:getComputedStyle(b).outlineColor,focusVisible:b.matches(':focus-visible')};})()`);writeFileSync(out+'/focus-observation.json',JSON.stringify(geometry));assert(geometry.scroll<=geometry.client+1,JSON.stringify(geometry));assert(geometry.focusVisible);writeFileSync(out+'/minimum-panel.png',(await win.webContents.capturePage()).toPNG());cases.push({id:'minimum-260px-panel-and-keyboard-focus',status:'PASS',geometry});
 writeFileSync(out+'/observations.json',JSON.stringify({status:'PASS',cases,calls,scope:'Controlled IPC responses exercising the production React panel/preload in Electron; no real Player or device actions.'},null,2));
}catch(e){console.error(e.stack);process.exitCode=1;}finally{win?.destroy();app.exit(process.exitCode??0);}
}).catch(e=>{console.error(e.stack);app.exit(1);});
