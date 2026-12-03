import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {app,BrowserWindow,ipcMain} from 'electron';
import {StudioCommandRegistry} from '../../studio/workspace/studio-command-registry.ts';
import {IPC_CHANNELS} from '../../studio/electron/contracts.ts';
import {trustedCommandHandler} from '../../studio/electron/command-handler.ts';
import {dispatchPlayerDiagnostic} from '../../studio/electron/player-diagnostic-bridge.ts';
const config=JSON.parse(readFileSync(process.argv[2],'utf8')),out=config.out;
app.setPath('userData',out+'/user-data');app.whenReady().then(async()=>{
let registry,active,win;const calls=[],cases=[],errors=[];
const url=pathToFileURL(out+'/index.html').href;
ipcMain.handle(IPC_CHANNELS.workspacePlayerDiagnostic,trustedCommandHandler(url,async(root,command,input)=>{const owner=registry,project=active;const value=await dispatchPlayerDiagnostic(owner,project,root,command,input,()=>owner===registry&&active===project);calls.push({root,command,input,value});return value;}));
const js=s=>win.webContents.executeJavaScript(s);
async function wait(expression){const until=performance.now()+65000;while(!(await js(expression))){assert(performance.now()<until,expression);await new Promise(r=>setTimeout(r,30));}}
const click=async action=>{await js(`document.querySelector('[data-action="${action}"]').click()`);};
async function idle(){await wait(`document.querySelector('[data-player-diagnostic]')?.getAttribute('aria-busy')==='false'`);}
try{
 win=new BrowserWindow({show:false,width:960,height:640,webPreferences:{preload:out+'/preload.cjs',contextIsolation:true,nodeIntegration:false,sandbox:true}});
 win.webContents.on('render-process-gone',(_e,d)=>errors.push(d));win.webContents.on('console-message',(_e,level,message)=>{if(level>=3)errors.push(message);});
 await win.loadURL(url);
 for(const root of config.roots){active=root;registry=new StudioCommandRegistry({projectRoot:root,kernelCliPath:config.kernel,worldRuntimePath:config.world,playerExecutablePath:config.executable,uiFontPath:config.font});await js(`window.mount(${JSON.stringify(root)})`);await wait(`document.querySelector('[data-player-diagnostic]')?.getAttribute('data-state')==='IDLE'`);await idle();
  const before=calls.length;await new Promise(r=>setTimeout(r,120));assert.equal(calls.length,before,'unexpected polling');
  await click('start');await wait(`document.querySelector('[data-action="start"]').disabled`);await idle();await wait(`document.querySelector('[data-player-diagnostic]').getAttribute('data-state')==='RUNNING'`);
  await click('read');await idle();assert(await js(`document.querySelectorAll('[data-decode-row]').length>0`));await click('open-resource');assert.equal((await js('window.opened')).length,cases.length+1);
  await click('audio');await idle();if(await js(`!!document.querySelector('[data-action="inventory"]')`)){await click('inventory');await idle();if(await js(`document.body.textContent.includes('NATIVE_AUDIO_INVENTORY_STALE')`)){await click('inventory');await idle();}assert(await js(`document.querySelectorAll('[data-audio-device]').length>0`));}
  const layouts=[];for(const zoom of [1,1.5]){win.webContents.setZoomFactor(zoom);await new Promise(r=>setTimeout(r,90));const geometry=await js(`(()=>{const p=document.querySelector('[data-player-diagnostic]'),b=p.querySelector('button:not(:disabled)'),r=p.getBoundingClientRect();b.focus();return{width:innerWidth,right:r.right,scroll:document.documentElement.scrollWidth,client:document.documentElement.clientWidth,background:getComputedStyle(p).backgroundColor,buttonFont:getComputedStyle(b).fontSize,border:getComputedStyle(b).borderStyle,focused:document.activeElement===b,rows:p.querySelectorAll('[data-decode-row]').length,text:p.textContent};})()`);assert(geometry.right<=geometry.width+1);assert(geometry.scroll<=geometry.client+1);assert.notEqual(geometry.background,'rgb(255, 255, 255)');assert(parseFloat(geometry.buttonFont)<=12);assert.equal(geometry.border,'solid');assert(geometry.focused&&geometry.rows<=256);layouts.push({zoom,...geometry});writeFileSync(out+`/panel-${cases.length}-${zoom}.png`,(await win.webContents.capturePage()).toPNG());}win.webContents.setZoomFactor(1);
  await click('close');await idle();assert(await js(`document.querySelector('[data-player-diagnostic]').getAttribute('data-state')==='CLOSED' && document.body.textContent.includes('正常退出')`));const status=await registry.executeNativeLive('player.diagnostics.status',{});assert(status.graceful&&!status.forced&&status.exitCode===0);cases.push({root,status,layouts});registry.dispose();registry=null;
 }
 // Trusted bridge rejects changed/foreign projects before dispatch and after async return.
 let delivered=0;const fake={executeNativeLive:async()=>{delivered++;return{};}};await assert.rejects(dispatchPlayerDiagnostic(fake,active,active+'/wrong','player.diagnostics.status',{},()=>true),{code:'WORKSPACE_CHANGED'});assert.equal(delivered,0);await assert.rejects(dispatchPlayerDiagnostic(fake,active,active,'runtime.stop',{},()=>true),{code:'PLAYER_DIAGNOSTIC_ARGUMENT'});let current=true;const late={executeNativeLive:async()=>{current=false;return{};}};await assert.rejects(dispatchPlayerDiagnostic(late,active,active,'player.diagnostics.status',{},()=>current),{code:'WORKSPACE_CHANGED'});
 assert.equal(errors.length,0,JSON.stringify(errors));writeFileSync(out+'/observations.json',JSON.stringify({status:'PASS',cases,calls,errors,bridgeRejections:3,scope:'Production panel isolated Electron, real preload/registry/Player. Programmatic DOM interaction, not physical input or full Workbench journey.'},null,2));
}catch(error){console.error(error.stack);process.exitCode=1;}finally{registry?.dispose();win?.destroy();app.exit(process.exitCode??0);}

}).catch(error=>{console.error(error.stack);app.exit(1);});
