import assert from 'node:assert/strict';
import {existsSync,readFileSync,writeFileSync,readdirSync} from 'node:fs';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
import {clipboard,type BrowserWindow} from 'electron';
import {app} from 'electron';
import {pathToFileURL} from 'node:url';


import {structuredProgressSource,compositionTape,compositionState,assertComposition} from './n15-structured-progress-source.mjs';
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


 const installedSdk=readFileSync(join(process.env.AIGAME_STUDIO_ROOT!,'sdk/game-sdk/game-sdk.d.ts'),'utf8');assert(installedSdk.includes("'native-object-behavior/2' | 'native-object-behavior/3'"));
 const files=structuredProgressSource(root,installedSdk),sha=(p:string)=>createHash('sha256').update(readFileSync(p)).digest('hex');
 const call=async(method:string,args:unknown[])=>{const r=await evaluate<{ok:boolean;value:any}>(`window.aiGameStudio.workspace.changeSets.${method}(${args.map(v=>JSON.stringify(v)).join(',')})`);assert(r.ok,JSON.stringify(r));return r.value;};
 const proposal={summary:'Create structured inventory and quest progress in all playable scenes',operations:Object.entries(files).map(([path,content])=>({command:existsSync(join(root,path))?'project.file.write':'project.file.create',input:{path,content,...(existsSync(join(root,path))?{baseHash:sha(join(root,path))}:{})}}))};
 const pending=await call('propose',[proposal,'n15-pause-menu']);assert.equal(pending.capacity,'changeset-capacity/2');assert.equal(pending.files.length,Object.keys(files).length);writeFileSync(join(output,'proposal.json'),JSON.stringify(pending,null,2));
 const request=async()=>{await evaluate(`(()=>{window.__n15Approval=null;void window.aiGameStudio.workspace.changeSets.requestApproval(${JSON.stringify(pending.id)}).then(v=>window.__n15Approval=v);})()`);await wait(`!!document.querySelector('.complete-change-review')`,'review');await wait(`document.querySelector('.complete-change-review [data-review-action="confirm"]')?.disabled===false`,'full proposal');};
 await request();await click('.complete-change-review [aria-label="取消完整审阅"]');await wait(`!document.querySelector('.complete-change-review')`,'review canceled');assert.equal((await call('list',[])).find((x:any)=>x.id===pending.id).approval,null);cases.push('cancel-menu-review-does-not-write-or-grant-approval');
 await request();await click('.complete-change-review [data-review-action="confirm"]');
 for(const file of pending.files){await evaluate(`Array.from(document.querySelectorAll('.complete-change-review nav button')).find(b=>b.title===${JSON.stringify(file.path)}).click()`);await wait(`document.querySelector('.complete-change-review [data-review-action="confirm"]')?.disabled===false`,file.path);await click('.complete-change-review [data-review-action="confirm"]');}
 writeFileSync(join(output,'menu-review.png'),(await window.webContents.capturePage()).toPNG());await click('.complete-change-review [data-review-action="approve"]');await wait(`window.__n15Approval!==null`,'approved');assert((await evaluate<{ok:boolean}>('window.__n15Approval')).ok);
 const applied=await call('apply',[pending.id,pending.proposalHash]);assert.equal(applied.status,'applied');for(const f of applied.files)assert.equal(sha(join(root,f.path)),f.afterHash);writeFileSync(join(output,'applied.json'),JSON.stringify(applied,null,2));
 cases.push('actual-all-file-progress-schema-script-UI-review-one-transaction');
 assert.equal(readFileSync(join(root,'scripts/game-sdk.d.ts'),'utf8'),installedSdk);cases.push('installed-engine-SDK-declaration-migrated-through-reviewed-source-transaction');
 // Reopen the saved source in the actual workbench before continuing authoring.
 await new Promise<void>(resolve=>{window.webContents.once('did-finish-load',()=>resolve());window.webContents.reload();});
 await wait(`!!document.querySelector('.main-menu')`,'reopened saved project');
 await edit('scripts/save-recovery.ts','// Inventory and quests belong to versioned Runtime progress.\n'+files['scripts/save-recovery.ts']);
 cases.push('actual-Monaco-structured-progress-script-edit-save');
 for(const profile of ['development','release']){
  await click('.activity-bar button[aria-label="构建"]');await button(profile==='release'?'Release':'Development');
  await wait(`document.querySelector('.document-tab.active .document-tab-select')?.getAttribute('title')==='studio://build-report/${profile}'`,'build '+profile,120000);
  const report=await evaluate<{ok:boolean;value:unknown}>(`window.aiGameStudio.workspace.builds.readReport('${profile}')`);assert(report.ok);writeFileSync(join(output,profile+'-report.json'),JSON.stringify(report.value,null,2));
  writeFileSync(join(output,profile+'-studio.png'),(await window.webContents.capturePage()).toPNG());
 }
 cases.push('actual-Development-and-Release-buttons-confirmed-source-build-reports');
 process.env.AIGAME_NATIVE_INPUT_REPLAY=JSON.stringify(compositionTape(false));
 await click('.titlebar-run button[title="运行游戏"]');await wait(`document.querySelector('.titlebar-run button[title="暂停"]')?.disabled===false`,'ordinary running',120000);
 const savePath=join(root,'.aigame/local/native-preview-saves/composition.json');const until=Date.now()+100000;while(!existsSync(savePath)){if(Date.now()>until)throw Error('campaign timeout');await delay(150);}
 await click('.titlebar-run button[title="暂停"]');await wait(`!!document.querySelector('.titlebar-run button[title="继续游戏"]')`,'paused');await delay(1000);
 writeFileSync(join(output,'ordinary-studio.png'),(await window.webContents.capturePage()).toPNG());
 await click('.titlebar-run button[title="停止"]');await wait(`document.querySelector('.titlebar-run button[title="停止"]')?.disabled===true`,'retired');
 delete process.env.AIGAME_NATIVE_INPUT_REPLAY;
 const reports=readdirSync(join(output,'observation')).filter(p=>p.endsWith('.json')).map(p=>JSON.parse(readFileSync(join(output,'observation',p),'utf8')));assert.equal(reports.length,1);assert.equal(reports[0].failure,null);assert(Object.values(reports[0].retirement).every(Boolean));assert(reports[0].framesPresented>0);assert(reports[0].nativeUiRetirement.before.retained.find((n:{id:string})=>n.id==='pause-status').text.startsWith('Running'));assertComposition(assert,compositionState(JSON.parse(readFileSync(savePath,'utf8'))));
 assert(reports[0].nativeUiRetirement.before.retained.find((n:{id:string})=>n.id==='wave-status').text.startsWith('Prefab wave 5 / 128 actors / 640 created / active'));
 assert(reports[0].nativeUiRetirement.before.retained.find((n:{id:string})=>n.id==='progress-status').text==='Inventory 64 / Quests 32');cases.push('ordinary-authored-progress-continue-restart-new-game-save-restore-pause-retirement');
 writeFileSync(join(output,'electron-result.json'),JSON.stringify({status:'PASS',root,cases,reports},null,2));
}
let started=false;
app.on('browser-window-created',(_event,window)=>window.webContents.once('did-finish-load',()=>{if(started)return;started=true;void verifySaveRecovery(window,process.env.N14_SAVE_OUTPUT!).then(()=>app.quit()).catch(error=>{writeFileSync(join(process.env.N14_SAVE_OUTPUT!,'failure.txt'),String(error.stack));app.exit(1);});}));
void import(pathToFileURL(process.env.N14_SAVE_MAIN!).href);
