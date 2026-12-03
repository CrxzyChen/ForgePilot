import assert from 'node:assert/strict';
import {existsSync,readFileSync,writeFileSync,readdirSync} from 'node:fs';
import {join} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {clipboard,type BrowserWindow} from 'electron';
import {app} from 'electron';
import {pathToFileURL} from 'node:url';


/** Isolated gate, actual Monaco/DocumentSession/controls and native owners. */
async function verifySaveRecovery(window:BrowserWindow,output:string){
 window.show();window.focus();window.webContents.focus();
 const evaluate=<T>(s:string):Promise<T>=>window.webContents.executeJavaScript(s),cases:string[]=[];
 const wait=async(s:string,label:string,ms=60000)=>{
  writeFileSync(join(output,'progress.json'),JSON.stringify({label,cases},null,2));const until=Date.now()+ms;
  while(!await evaluate<boolean>(s)){if(Date.now()>until){writeFileSync(join(output,'failure.txt'),await evaluate<string>('document.body.innerText'));writeFileSync(join(output,'failure.png'),(await window.webContents.capturePage()).toPNG());throw Error(label);}await delay(60);}
 };
 const click=async(s:string)=>{await wait(`!!document.querySelector(${JSON.stringify(s)})`,s);await evaluate(`document.querySelector(${JSON.stringify(s)}).click()`);};
 const button=async(text:string,scope='document')=>{const e=`Array.from(${scope}.querySelectorAll('button')).find(b=>b.textContent.trim()===${JSON.stringify(text)})`;await wait(`!!(${e})&&!(${e}).disabled`,text);await evaluate(`(${e}).click()`);await delay(100);};
 const set=async(s:string,v:string)=>{await evaluate(`(()=>{const e=document.querySelector(${JSON.stringify(s)});const p=e.tagName==='SELECT'?HTMLSelectElement.prototype:HTMLInputElement.prototype;Object.getOwnPropertyDescriptor(p,'value').set.call(e,${JSON.stringify(v)});e.dispatchEvent(new Event(e.tagName==='SELECT'?'change':'input',{bubbles:true}));})()`);await delay(100);};
 const open=async(p:string)=>{await click('.activity-bar button[aria-label="资源管理器"]');const row=(s:string)=>`.tree-row[title="${s}"],.tree-row[title^="${s} · Git："]`;const parts=p.split('/');for(let i=1;i<parts.length;i++)if(!await evaluate(`!!document.querySelector(${JSON.stringify(row(parts.slice(0,i+1).join('/')))})`))await click(row(parts.slice(0,i).join('/')));await click(row(p));await wait(`document.querySelector('.document-tab.active .document-tab-select')?.getAttribute('title')===${JSON.stringify(p)}`,'open '+p);await delay(180);};
 const menu=async(group:string,item:string)=>{await button(group,`document.querySelector('.main-menu')`);await button(item,`document.querySelector('.main-menu-popup')`);};
 await wait(`!!document.querySelector('.main-menu')`,'workbench');
 const current=await evaluate<{ok:boolean;value:{root:string}}>('window.aiGameStudio.projects.current()');assert(current.ok);const root=current.value.root;
 const save=async()=>{await wait(`document.querySelector('.source-actions button')?.disabled===false`,'dirty source');await click('.source-actions button');await wait(`!document.querySelector('.document-tab.active')?.textContent.includes('●')`,'saved source');await delay(150);};
 const edit=async(p:string,source:string,saveNow=true)=>{
  if(existsSync(join(root,p)))await open(p);else{await click('button[title="新建文件"]');await wait(`!!document.querySelector('.studio-text-dialog input')`,'new file prompt');await set('.studio-text-dialog input',p);await evaluate(`Array.from(document.querySelectorAll('.studio-text-dialog button')).at(-1).click()`);await delay(200);}
  await wait(`!!document.querySelector('.source-editor .monaco-editor textarea')`,'Monaco');await evaluate(`document.querySelector('.source-editor .monaco-editor textarea').focus()`);
  window.webContents.sendInputEvent({type:'keyDown',keyCode:'A',modifiers:['control']});window.webContents.sendInputEvent({type:'keyUp',keyCode:'A',modifiers:['control']});await delay(80);
  const previous=await clipboard.readText();try{await clipboard.writeText(source);window.webContents.paste();await delay(160);}finally{await clipboard.writeText(previous);}
  if(saveNow){await save();assert.equal(readFileSync(join(root,p),'utf8').replace(/\r\n/g,'\n'),source,p);}
 };

 const notes='docs/save-recovery.md',first='Saved authoring revision one.\n',second='Saved authoring revision two.\n';
 await edit(notes,first);await edit(notes,second);
 await menu('编辑','撤销语义事务');await delay(400);assert.equal(readFileSync(join(root,notes),'utf8').replace(/\r\n/g,'\n'),first);
 await menu('编辑','重做语义事务');await delay(400);assert.equal(readFileSync(join(root,notes),'utf8').replace(/\r\n/g,'\n'),second);
 cases.push('actual-Monaco-save-workspace-undo-redo-with-persisted-history');
 await edit(notes,'Local unsaved draft.\n',false);writeFileSync(join(root,notes),'External revision.\n');
 await wait(`!!document.querySelector('.external-conflict-banner')`,'external conflict');
 const rejected=await evaluate<{ok:boolean;error:{code:string}}>(`window.aiGameStudio.workspace.execute('history.undo',{},${JSON.stringify(root)})`);
 assert(!rejected.ok);assert.equal(rejected.error.code,'WORKSPACE_HISTORY_CONFLICT');assert.equal(readFileSync(join(root,notes),'utf8'),'External revision.\n');
 writeFileSync(join(output,'conflict.png'),(await window.webContents.capturePage()).toPNG());await click('.external-conflict-banner button');await wait(`!document.querySelector('.external-conflict-banner')`,'explicit reload');
 await edit(notes,'Saved after explicit conflict resolution.\n');cases.push('external-change-preserves-draft-and-refuses-history-until-explicit-reload');
 // The resource-rich game source is edited through the same document owner.
 const script='scripts/save-recovery.ts',original=readFileSync(join(root,script),'utf8');await edit(script,original+'\n// persisted through the ordinary Studio editor\n');
 await menu('文件','关闭项目');await wait(`!!document.querySelector('.create-form')`,'project close');await button('打开与最近项目');await evaluate(`Array.from(document.querySelectorAll('button')).find(b=>b.textContent.includes(${JSON.stringify(root)})||b.title===${JSON.stringify(root)}).click()`);await wait(`!!document.querySelector('.main-menu')`,'project reopen');await open(notes);
 assert.equal(readFileSync(join(root,notes),'utf8').replace(/\r\n/g,'\n'),'Saved after explicit conflict resolution.\n');cases.push('saved-source-and-history-survive-real-project-close-and-reopen');
 const status=async()=>{const until=Date.now()+6000;for(;;){const r=await evaluate<{ok:boolean;value:{status:string;processRetired:boolean;owner:string};error?:{code:string}}>(`window.aiGameStudio.workspace.nativePreview(${JSON.stringify(root)},'player.preview.status')`);if(r.ok)return r;if(r.error?.code!=='NATIVE_PREVIEW_BRIDGE_BUSY'||Date.now()>until)throw Error(JSON.stringify(r));await delay(50);}};
 const saves=join(root,'.aigame/local/native-preview-saves');
 for(const restore of [false,true]){
  process.env.AIGAME_NATIVE_INPUT_REPLAY=JSON.stringify({version:'native-input-replay/1',events:(restore?[[2500,'input:save-recovery',3],[5000,'input:save-recovery',4]]:[[2500,'input:save-recovery',1],[4500,'input:primary-action',1],[6500,'input:save-recovery',2]]).flatMap(([atMs,action,value])=>[{atMs,action,value},{atMs:Number(atMs)+180,action,value:0}])});
  await click('.titlebar-run button[title="运行游戏"]');await wait(`document.querySelector('.titlebar-run button[title="暂停"]')?.disabled===false`,'ordinary running',120000);
  const until=Date.now()+60000;while(!existsSync(join(saves,restore?'proof.json':'campaign.json'))){assert(['running','paused'].includes((await status()).value.status));if(Date.now()>until)throw Error('game save timeout');await delay(200);}
  await click('.titlebar-run button[title="暂停"]');await wait(`!!document.querySelector('.titlebar-run button[title="继续游戏"]')`,'pause for observation');
  writeFileSync(join(output,'active.json'),JSON.stringify({restore,stage:'paused',owner:(await status()).value.owner}));await delay(3000);
  writeFileSync(join(output,restore?'restored-studio.png':'saved-studio.png'),(await window.webContents.capturePage()).toPNG());
  await click('.titlebar-run button[title="停止"]');await wait(`document.querySelector('.titlebar-run button[title="停止"]')?.disabled===true`,'retirement');assert((await status()).value.processRetired);
 }
 delete process.env.AIGAME_NATIVE_INPUT_REPLAY;
 const reports=readdirSync(join(output,'observation')).filter(p=>p.endsWith('.json')).map(p=>JSON.parse(readFileSync(join(output,'observation',p),'utf8')));assert.equal(reports.length,2);
 for(const report of reports){assert.equal(report.failure,null);assert(report.framesPresented>0);assert(Object.values(report.retirement).every(Boolean));assert.equal(report.nativeUiRetirement.before.retained.find((n:{id:string})=>n.id==='hud').text,'Saved coins 19');}
 assert(readFileSync(join(root,script),'utf8').includes('persisted through the ordinary Studio editor'));
 cases.push('actual-toolbar-save-stop-new-process-load-and-full-resource-UI-render-retirement');
 writeFileSync(join(output,'electron-result.json'),JSON.stringify({status:'PASS',root,cases,reports:reports.map(r=>({frames:r.framesPresented,retirement:r.retirement})),scope:'Actual Windows authoring and ordinary resource-rich preview. Functional only; performance/devices independent.'},null,2));
}
let started=false;
app.on('browser-window-created',(_event,window)=>window.webContents.once('did-finish-load',()=>{if(started)return;started=true;void verifySaveRecovery(window,process.env.N14_SAVE_OUTPUT!).then(()=>app.quit()).catch(error=>{writeFileSync(join(process.env.N14_SAVE_OUTPUT!,'failure.txt'),String(error.stack));app.exit(1);});}));
void import(pathToFileURL(process.env.N14_SAVE_MAIN!).href);
