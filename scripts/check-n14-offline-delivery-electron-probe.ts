import assert from 'node:assert/strict';
import {existsSync,readFileSync,writeFileSync,readdirSync} from 'node:fs';
import {join} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {clipboard,type BrowserWindow} from 'electron';
import {app} from 'electron';
import {pathToFileURL} from 'node:url';


import {offlineDeliverySource,deliveryTape} from './n14-offline-delivery-source.mjs';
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


 for(const [path,source]of Object.entries(offlineDeliverySource(root)))await edit(path,source);
 cases.push('actual-Monaco-source-input-UI-and-version-edit-save');
 for(const profile of ['development','release']){
  await click('.activity-bar button[aria-label="构建"]');await button(profile==='release'?'Release':'Development');
  await wait(`document.querySelector('.document-tab.active .document-tab-select')?.getAttribute('title')==='studio://build-report/${profile}'`,'build '+profile,120000);
  const report=await evaluate<{ok:boolean;value:unknown}>(`window.aiGameStudio.workspace.builds.readReport('${profile}')`);assert(report.ok);writeFileSync(join(output,profile+'-report.json'),JSON.stringify(report.value,null,2));
  writeFileSync(join(output,profile+'-studio.png'),(await window.webContents.capturePage()).toPNG());
 }
 cases.push('actual-Development-and-Release-buttons-confirmed-source-build-reports');
 process.env.AIGAME_NATIVE_INPUT_REPLAY=JSON.stringify(deliveryTape(false));
 await click('.titlebar-run button[title="运行游戏"]');await wait(`document.querySelector('.titlebar-run button[title="暂停"]')?.disabled===false`,'ordinary running',120000);
 const savePath=join(root,'.aigame/local/native-preview-saves/campaign.json');const until=Date.now()+60000;while(!existsSync(savePath)){if(Date.now()>until)throw Error('campaign timeout');await delay(150);}
 await click('.titlebar-run button[title="暂停"]');await wait(`!!document.querySelector('.titlebar-run button[title="继续游戏"]')`,'paused');await delay(1000);
 writeFileSync(join(output,'ordinary-studio.png'),(await window.webContents.capturePage()).toPNG());
 await click('.titlebar-run button[title="停止"]');await wait(`document.querySelector('.titlebar-run button[title="停止"]')?.disabled===true`,'retired');
 delete process.env.AIGAME_NATIVE_INPUT_REPLAY;
 const reports=readdirSync(join(output,'observation')).filter(p=>p.endsWith('.json')).map(p=>JSON.parse(readFileSync(join(output,'observation',p),'utf8')));assert.equal(reports.length,1);assert.equal(reports[0].failure,null);assert(Object.values(reports[0].retirement).every(Boolean));assert.equal(reports[0].nativeUiRetirement.before.retained.find((n:{id:string})=>n.id==='hud').text,'Goal reached 3/3');
 cases.push('ordinary-toolbar-authored-goal-scene-animation-font-save-retirement');
 writeFileSync(join(output,'electron-result.json'),JSON.stringify({status:'PASS',root,cases,reports},null,2));
}
let started=false;
app.on('browser-window-created',(_event,window)=>window.webContents.once('did-finish-load',()=>{if(started)return;started=true;void verifySaveRecovery(window,process.env.N14_SAVE_OUTPUT!).then(()=>app.quit()).catch(error=>{writeFileSync(join(process.env.N14_SAVE_OUTPUT!,'failure.txt'),String(error.stack));app.exit(1);});}));
void import(pathToFileURL(process.env.N14_SAVE_MAIN!).href);
