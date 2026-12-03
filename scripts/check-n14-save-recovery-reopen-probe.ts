import {app,type BrowserWindow} from 'electron';
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
async function verify(window:BrowserWindow){
 const out=process.env.N14_REOPEN_OUTPUT!,root=process.env.AIGAME_STUDIO_UI2_GATE_PROJECT!;
 const evaluate=<T>(s:string):Promise<T>=>window.webContents.executeJavaScript(s);
 const wait=async(s:string)=>{const until=Date.now()+45000;while(!await evaluate(s)){if(Date.now()>until)throw Error(s);await delay(80)}};
 const click=async(s:string)=>{await wait(`!!(${s})`);await evaluate(`(${s}).click()`);await delay(120)};
 const menu=async(group:string,item:string)=>{await click(`Array.from(document.querySelectorAll('.main-menu button')).find(b=>b.textContent.trim()===${JSON.stringify(group)})`);await click(`Array.from(document.querySelectorAll('.main-menu-popup button')).find(b=>b.textContent.trim()===${JSON.stringify(item)})`)};
 window.show();window.focus();await wait(`!!document.querySelector('.main-menu')`);
 const current=await evaluate<{ok:boolean;value:{root:string}}>('window.aiGameStudio.projects.current()');assert(current.ok);assert.equal(current.value.root,root);
 const notes=readFileSync(join(root,'docs/save-recovery.md'),'utf8');assert.equal(notes.replace(/\r\n/g,'\n'),'Saved after explicit conflict resolution.\n');
 const script=join(root,'scripts/save-recovery.ts'),saved=readFileSync(script,'utf8');assert(saved.includes('persisted through the ordinary Studio editor'));
 const hash=(p:string)=>createHash('sha256').update(readFileSync(p)).digest('hex');const slot=join(root,'.aigame/local/native-preview-saves/campaign.json'),gameSaveBefore=hash(slot);
 await click(`document.querySelector('.activity-bar button[aria-label="资源管理器"]')`);
 if(!await evaluate(`!!document.querySelector('.tree-row[title^="docs/save-recovery.md"]')`))await click(`document.querySelector('.tree-row[title="docs"],.tree-row[title^="docs · Git："]')`);
 await click(`document.querySelector('.tree-row[title="docs/save-recovery.md"],.tree-row[title^="docs/save-recovery.md · Git："]')`);
 await wait(`document.querySelector('.source-editor .monaco-editor')?.textContent.replace(/\\s/g,'').includes('Savedafterexplicitconflictresolution.')`);
 await menu('编辑','撤销语义事务');assert(!readFileSync(script,'utf8').includes('persisted through the ordinary Studio editor'));
 await menu('编辑','重做语义事务');assert.equal(readFileSync(script,'utf8'),saved);assert.equal(readFileSync(join(root,'docs/save-recovery.md'),'utf8'),notes);assert.equal(hash(slot),gameSaveBefore);
 writeFileSync(join(out,'reopened-studio.png'),(await window.webContents.capturePage()).toPNG());
 writeFileSync(join(out,'result.json'),JSON.stringify({status:'PASS',pid:process.pid,root,cases:['new-Electron-process-reopens-saved-source-in-actual-Monaco','persisted-transaction-history-undo-redo-keeps-runtime-save-identity-independent'],gameSaveHash:gameSaveBefore},null,2));
}
let started=false;app.on('browser-window-created',(_event,window)=>window.webContents.once('did-finish-load',()=>{if(started)return;started=true;void verify(window).then(()=>app.quit()).catch(error=>{writeFileSync(join(process.env.N14_REOPEN_OUTPUT!,'failure.txt'),String(error.stack));app.exit(1)})}));
void import(pathToFileURL(process.env.N14_SAVE_MAIN!).href);
