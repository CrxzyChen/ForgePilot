import assert from 'node:assert/strict';
import {mkdirSync,mkdtempSync,readFileSync,writeFileSync,readdirSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {spawn} from 'node:child_process';
import electron from 'electron';
const source=resolve('artifacts/engine-product/N14/05-preview-debug/electron-PeNHXh');
const out=mkdtempSync(resolve('artifacts/engine-product/N14/05-preview-debug/quit-'));
const rows=[];
for(const mode of ['controlled','ordinary']){
 const folder=join(out,mode);mkdirSync(folder);mkdirSync(join(folder,'observation'));
 // Development bootstrap observes the actual built Main before-quit handler.
 const entry=join(folder,'verify.cjs');
 writeFileSync(entry,`const {app}=require('electron');const fs=require('node:fs');const {execFileSync}=require('node:child_process');const {pathToFileURL}=require('node:url');
 const folder=process.env.N14_QUIT_OUTPUT,mode=process.env.N14_QUIT_MODE;let requested=false;
 app.on('will-quit',()=>{fs.writeFileSync(folder+'/will-quit.json',JSON.stringify({requested,event:'will-quit'}));});
 app.on('browser-window-created',(_e,w)=>{w.webContents.once('did-finish-load',()=>{void (async()=>{
  w.showInactive();const evaluate=s=>w.webContents.executeJavaScript(s);const end=Date.now()+90000;
  while(!await evaluate('!!document.querySelector(".main-menu")')){if(Date.now()>end)throw Error('Workbench timeout');await new Promise(r=>setTimeout(r,50));}
  const root=process.env.AIGAME_STUDIO_UI2_GATE_PROJECT;
  const value=await evaluate(mode==='controlled'?'window.aiGameStudio.workspace.execute("runtime.start",{ticks:1,continuous:false,recordInputs:true},'+JSON.stringify(root)+')':'window.aiGameStudio.workspace.nativePreview('+JSON.stringify(root)+',"player.preview.start",{})');
  if(!value.ok)throw Error(JSON.stringify(value));
  const command='Get-CimInstance Win32_Process -Filter "ParentProcessId = '+process.pid+'" | Where-Object { $_.Name -eq "game-runtime.exe" -or $_.Name -eq "ai-game-player.exe" } | Select-Object -ExpandProperty ProcessId | ConvertTo-Json -Compress';
  const text=execFileSync('powershell.exe',['-NoProfile','-Command',command],{encoding:'utf8',windowsHide:true}).trim();const ids=text?JSON.parse(text):[];
  fs.writeFileSync(folder+'/before-quit.json',JSON.stringify({mode,value,children:Array.isArray(ids)?ids:[ids]}));requested=true;app.quit();
 })().catch(e=>{fs.writeFileSync(folder+'/failure.txt',String(e.stack));app.exit(1);});});});
 void import(pathToFileURL(process.env.N14_QUIT_MAIN).href);
 `);
 const child=spawn(electron as unknown as string,[entry],{windowsHide:true,env:{...process.env,AIGAME_STUDIO_ROOT:join(source,'app'),AIGAME_STUDIO_USER_DATA:join(folder,'profile'),AIGAME_STUDIO_UI2_GATE_PROJECT:join(source,'project'),AIGAME_COMPUTE_SERVICE_DIRECTORY:join(folder,'service'),AIGAME_NATIVE_PREVIEW_OBSERVATION:JSON.stringify({version:'native-game-host-observation/1',frames:32768,directory:join(folder,'observation')}),N14_QUIT_MAIN:join(source,'app/dist/electron/main/main.js'),N14_QUIT_OUTPUT:folder,N14_QUIT_MODE:mode},stdio:['ignore','pipe','pipe']});
 let log='';child.stdout.on('data',b=>{log+=b});child.stderr.on('data',b=>{log+=b});const timer=setTimeout(()=>child.kill(),120000);const code=await new Promise<number|null>((ok,fail)=>{child.on('error',fail);child.on('close',ok)});clearTimeout(timer);writeFileSync(join(folder,'electron.log'),log);assert.equal(code,0,log.slice(-3000));assert(!log.includes('NATIVE_PREVIEW_QUIT_FAILED'));
 const before=JSON.parse(readFileSync(join(folder,'before-quit.json'),'utf8')),quit=JSON.parse(readFileSync(join(folder,'will-quit.json'),'utf8'));assert(quit.requested);assert(before.children.length>0);
 for(const id of before.children)assert.throws(()=>process.kill(id,0),'native child still alive after quit');
 if(mode==='ordinary'){const files=readdirSync(join(folder,'observation')).filter(x=>x.endsWith('.json'));assert.equal(files.length,1);const r=JSON.parse(readFileSync(join(folder,'observation',files[0]!),'utf8'));assert.equal(r.failure,null);assert(Object.values(r.retirement).every(Boolean));}
 rows.push({mode,status:'PASS',nativeChildrenBefore:before.children,allNativeChildrenExited:true,willQuitObserved:true});
}
writeFileSync(join(out,'result.json'),JSON.stringify({status:'PASS',source,rows,scope:'Actual application before-quit with active native owner; no forced kill or performance claim.'},null,2));console.log(JSON.stringify({status:'PASS',out,rows:rows.length}));
