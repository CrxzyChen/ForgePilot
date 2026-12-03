import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {app,BrowserWindow,ipcMain} from 'electron';
import {IPC_CHANNELS} from '../../studio/electron/contracts.ts';
import {trustedCommandHandler} from '../../studio/electron/command-handler.ts';
const {out,gpu}=JSON.parse(readFileSync(process.argv[2],'utf8'));app.setPath('userData',out+'/profile');const data=JSON.parse(readFileSync(gpu,'utf8')).cold,url=pathToFileURL(out+'/index.html').href;
ipcMain.handle(IPC_CHANNELS.workspacePlayerDiagnostic,trustedCommandHandler(url,async(root,command)=>command.endsWith('.status')?{version:'native-player-diagnostic-session/14',state:'RUNNING',sessionId:'player:baseline',playerOwner:'session:baseline'}:{sample:{data}}));
const cases=[];let win;
void app.whenReady().then(async()=>{try{
 win=new BrowserWindow({show:false,width:960,height:640,webPreferences:{preload:out+'/preload.cjs',contextIsolation:true,nodeIntegration:false,sandbox:true}});await win.loadURL(url);const js=s=>win.webContents.executeJavaScript(s);await js(`window.mount('D:/controlled/project')`);
 const end=performance.now()+8000;while(!(await js(`document.querySelector('[data-action="frame-uploads"]')?.disabled===false`))){assert(performance.now()<end);await new Promise(r=>setTimeout(r,25));}
 await js(`document.querySelector('[data-action="frame-uploads"]').click()`);while(!(await js(`!!document.querySelector('[data-player-frame-uploads]')`))){assert(performance.now()<end);await new Promise(r=>setTimeout(r,25));}
 for(const[id,expression]of [['explicit-image-open-port',`typeof window.aiGameStudio.workspace.frameImageUploadResource==='function'`],['image-row-source-action',`!!document.querySelector('[data-frame-category="ui-image-texture"] [data-action="locate-frame-image"]')`]]){const passed=await js(expression);cases.push({id,status:passed?'PASS':'FAIL'});}
 writeFileSync(out+'/observations.json',JSON.stringify({status:cases.every(c=>c.status==='PASS')?'PASS':'FAIL',cases},null,2));win.destroy();app.exit(cases.every(c=>c.status==='PASS')?0:1);
}catch(e){writeFileSync(out+'/observations.json',JSON.stringify({status:'FAIL',error:String(e.stack??e),cases},null,2));win?.destroy();app.exit(1);}});
