import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,existsSync,readdirSync} from 'node:fs';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
import {app,type BrowserWindow} from 'electron';
import {pathToFileURL} from 'node:url';
import {authoringCapacityWorkload} from './n15-authoring-capacity-workload.mjs';
import {deliveryTape} from './n14-offline-delivery-source.mjs';
async function verify(window:BrowserWindow,out:string){
 window.show();window.focus();window.webContents.focus();const cases:string[]=[],sha=(p:string)=>createHash('sha256').update(readFileSync(p)).digest('hex');
 const js=<T>(s:string):Promise<T>=>window.webContents.executeJavaScript(s),q=JSON.stringify;
 const wait=async(s:string,label:string,ms=120000)=>{writeFileSync(join(out,'progress.json'),JSON.stringify({label,cases}));const end=Date.now()+ms;while(!await js<boolean>(s)){if(Date.now()>end)throw Error('timeout '+label+' '+await js('document.body.innerText'));await delay(60);}};
 const click=async(selector:string)=>{await wait(`!!document.querySelector(${q(selector)})`,selector);await js(`document.querySelector(${q(selector)}).click()`);};
 const button=async(text:string,scope='document')=>{const expression=`Array.from(${scope}.querySelectorAll('button')).find(b=>b.textContent.trim()===${q(text)}&&!b.disabled)`;await wait(`!!(${expression})`,text);await js(`(${expression}).click()`);};
 const call=async(method:string,args:unknown[])=>{const r=await js<{ok:boolean;value:any}>(`window.aiGameStudio.workspace.changeSets.${method}(${args.map(q).join(',')})`);assert(r.ok,JSON.stringify(r));return r.value;};
 await wait(`!!document.querySelector('.main-menu')`,'workbench');const current=await js<{ok:boolean;value:{root:string}}>('window.aiGameStudio.projects.current()');assert(current.ok);const root=current.value.root,proposal=authoringCapacityWorkload(root);
 const pending=await call('propose',[proposal,'n15-chapter']);assert.equal(pending.capacity,'changeset-capacity/2');assert.equal(pending.operations.length,64);assert.equal(pending.files.length,32);assert(!existsSync(join(root,'scenes/chapter-1.game.json')));writeFileSync(join(out,'proposal.json'),JSON.stringify(pending,null,2));
 cases.push('ordinary-IPC-background-proposal-64-operations-32-source-files');
 const request=async()=>{await js(`(()=>{window.__n15Approval=null;void window.aiGameStudio.workspace.changeSets.requestApproval(${q(pending.id)}).then(v=>window.__n15Approval=v);})()`);await wait(`!!document.querySelector('.complete-change-review')`,'review');await wait(`document.querySelector('.complete-change-review [data-review-action="confirm"]')?.disabled===false`,'full proposal');};
 await request();await click('.complete-change-review [aria-label="取消完整审阅"]');await wait(`!document.querySelector('.complete-change-review')`,'review canceled');assert.equal((await call('list',[])).find((x:any)=>x.id===pending.id).approval,null);cases.push('cancel-review-does-not-grant-approval');
 await request();await click('.complete-change-review [data-review-action="confirm"]');
 for(const file of pending.files){
  assert(await js(`document.querySelector('.complete-change-review [data-review-action="approve"]').disabled`));
  await js(`Array.from(document.querySelectorAll('.complete-change-review nav button')).find(b=>b.title===${q(file.path)}).click()`);
  await wait(`document.querySelector('.complete-change-review [data-review-action="confirm"]')?.disabled===false`,file.path);await click('.complete-change-review [data-review-action="confirm"]');
 }
 for(const zoom of [1,1.5]){window.webContents.setZoomFactor(zoom);await delay(160);assert(await js('document.documentElement.scrollWidth<=innerWidth+1'));writeFileSync(join(out,`review-${zoom}.png`),(await window.webContents.capturePage()).toPNG());}window.webContents.setZoomFactor(1);
 await click('.complete-change-review [data-review-action="approve"]');await wait(`window.__n15Approval!==null`,'approved');const approval=await js<{ok:boolean;value:any}>('window.__n15Approval');assert(approval.ok,JSON.stringify(approval));assert.equal(approval.value.status,'approved');
 const applied=await call('apply',[pending.id,pending.proposalHash]);assert.equal(applied.status,'applied');for(const f of applied.files)assert.equal(sha(join(root,f.path)),f.afterHash);writeFileSync(join(out,'applied.json'),JSON.stringify(applied,null,2));cases.push('actual-all-files-review-and-one-approval-transaction');
 const menu=async(item:string)=>{await button('编辑',`document.querySelector('.main-menu')`);const expr=`Array.from(document.querySelectorAll('.main-menu-popup button')).find(b=>b.textContent.trim().startsWith(${q(item)})&&!b.disabled)`;await wait(`!!(${expr})`,item);await js(`(${expr}).click()`);};
 await menu('撤销');await wait(`!document.querySelector('.main-menu-popup')`,'undo menu closed');for(let i=0;i<100&&existsSync(join(root,'scenes/chapter-1.game.json'));i++)await delay(50);assert(!existsSync(join(root,'scenes/chapter-1.game.json')));
 await menu('重做');for(let i=0;i<100&&!existsSync(join(root,'scenes/chapter-1.game.json'));i++)await delay(50);for(const f of applied.files)assert.equal(sha(join(root,f.path)),f.afterHash);cases.push('actual-menu-single-undo-redo-whole-chapter');
 await click('.activity-bar button[aria-label="构建"]');await button('Development');await wait(`document.querySelector('.document-tab.active .document-tab-select')?.getAttribute('title')==='studio://build-report/development'`,'build');const build=await js<{ok:boolean;value:unknown}>("window.aiGameStudio.workspace.builds.readReport('development')");assert(build.ok);writeFileSync(join(out,'development-report.json'),JSON.stringify(build.value,null,2));cases.push('ordinary-build-button-confirmed-chapter-source');
 process.env.AIGAME_NATIVE_INPUT_REPLAY=JSON.stringify(deliveryTape(false));await click('.titlebar-run button[title="运行游戏"]');await wait(`document.querySelector('.titlebar-run button[title="暂停"]')?.disabled===false`,'ordinary game');
 const saved=join(root,'.aigame/local/native-preview-saves/campaign.json');const end=Date.now()+60000;while(!existsSync(saved)){if(Date.now()>end)throw Error('save timeout');await delay(120);}
 writeFileSync(join(out,'ordinary-studio.png'),(await window.webContents.capturePage()).toPNG());await click('.titlebar-run button[title="停止"]');await wait(`document.querySelector('.titlebar-run button[title="停止"]')?.disabled===true`,'retired');delete process.env.AIGAME_NATIVE_INPUT_REPLAY;
 const reports=readdirSync(join(out,'observation')).filter(p=>p.endsWith('.json')).map(p=>JSON.parse(readFileSync(join(out,'observation',p),'utf8')));assert.equal(reports.length,1);assert.equal(reports[0].failure,null);assert(reports[0].framesPresented>0);assert(Object.values(reports[0].retirement).every(Boolean));assert.equal(reports[0].nativeUiRetirement.before.retained.find((n:{id:string})=>n.id==='hud').text,'Goal reached 3/3');cases.push('ordinary-full-character-font-goal-scene-save-and-retirement');
 writeFileSync(join(out,'electron-result.json'),JSON.stringify({status:'PASS',root,cases,reports},null,2));
}
let started=false;app.on('browser-window-created',(_event,window)=>window.webContents.once('did-finish-load',()=>{if(started)return;started=true;void verify(window,process.env.N15_OUTPUT!).then(()=>app.quit()).catch(async error=>{writeFileSync(join(process.env.N15_OUTPUT!,'failure.txt'),String(error.stack));writeFileSync(join(process.env.N15_OUTPUT!,'failure-dom.txt'),String(await window.webContents.executeJavaScript('document.body.innerText')));writeFileSync(join(process.env.N15_OUTPUT!,'failure.png'),(await window.webContents.capturePage()).toPNG());app.exit(1);});}));
void import(pathToFileURL(process.env.N15_MAIN!).href);
