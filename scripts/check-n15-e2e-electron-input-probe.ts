import assert from 'node:assert/strict';
import {existsSync,readFileSync,writeFileSync,readdirSync,cpSync} from 'node:fs';
import {join,relative,sep} from 'node:path';
import {createHash} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
import {clipboard,type BrowserWindow} from 'electron';
import {app} from 'electron';
import {pathToFileURL} from 'node:url';


import {campaignIteration} from './n15-e2e-source.mjs';
import {compositionTape,compositionState,assertComposition} from './n15-structured-progress-source.mjs';

import {saveEvolutionSource,evolutionTape,savePayload,assertEvolvedProgress} from './n15-save-evolution-source.mjs';
/** Isolated gate, actual Monaco/DocumentSession/controls and native owners. */
async function verifySaveRecovery(window:BrowserWindow,output:string){
 window.show();window.focus();window.webContents.focus();
 const evaluate=<T>(s:string):Promise<T>=>window.webContents.executeJavaScript(s),cases:string[]=[];
 const wait=async(s:string,label:string,ms=60000)=>{
  writeFileSync(join(output,'progress.json'),JSON.stringify({label,cases},null,2));const until=Date.now()+ms;
  while(!await evaluate<boolean>(s)){if(Date.now()>until){writeFileSync(join(output,'failure-ui.txt'),await evaluate<string>('document.body.innerText'));writeFileSync(join(output,'failure.png'),(await window.webContents.capturePage()).toPNG());throw Error(label);}await delay(60);}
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
  const expected=readFileSync(join(root,p),'utf8').replace(/\r\n/g,'\n'),until=Date.now()+60000,previousClipboard=await clipboard.readText();
  let copied='';
  try{
   while(true){
    await evaluate(`document.querySelector('.source-editor .monaco-editor textarea').focus()`);
    window.webContents.sendInputEvent({type:'keyDown',keyCode:'A',modifiers:[process.platform==='darwin'?'meta':'control']});window.webContents.sendInputEvent({type:'keyUp',keyCode:'A',modifiers:[process.platform==='darwin'?'meta':'control']});await delay(80);
    if(expected==='')break;
    window.webContents.copy();await delay(100);copied=await clipboard.readText();
    if(copied.replace(/\r\n/g,'\n')===expected)break;
    if(Date.now()>until){writeFileSync(join(output,'editor-selection-failure.json'),JSON.stringify({path:p,expected,copied},null,2));throw Error('Editor has not selected current saved source: '+p);}
    await delay(100);
   }
   await clipboard.writeText(source);copied=source;window.webContents.paste();await delay(160);
  }finally{if(await clipboard.readText()===copied)await clipboard.writeText(previousClipboard);}
  if(saveNow){await save();assert.equal(readFileSync(join(root,p),'utf8').replace(/\r\n/g,'\n'),source,p);}
 };



 const sha=(p:string)=>createHash('sha256').update(readFileSync(p)).digest('hex');
 const call=async(method:string,args:unknown[])=>{const r=await evaluate<{ok:boolean;value:any}>(`window.aiGameStudio.workspace.changeSets.${method}(${args.map(v=>JSON.stringify(v)).join(',')})`);assert(r.ok,JSON.stringify(r));return r.value;};
 const author=async(edition:number,report?:unknown)=>{
  const files=saveEvolutionSource(root,edition,report);
  const pending=await call('propose',[{summary:'Author explicit save compatibility release '+edition,operations:Object.entries(files).map(([path,content])=>({command:'project.file.write',input:{path,content,baseHash:sha(join(root,path))}}))},'n15-save-evolution']);
  assert.equal(pending.files.length,Object.keys(files).length);writeFileSync(join(output,`v${edition}-proposal.json`),JSON.stringify(pending,null,2));
  await evaluate(`(()=>{window.__n15Approval=null;void window.aiGameStudio.workspace.changeSets.requestApproval(${JSON.stringify(pending.id)}).then(v=>window.__n15Approval=v);})()`);
  await wait(`!!document.querySelector('.complete-change-review')`,'review');await wait(`document.querySelector('.complete-change-review [data-review-action="confirm"]')?.disabled===false`,'review ready');await click('.complete-change-review [data-review-action="confirm"]');
  for(const f of pending.files){await evaluate(`Array.from(document.querySelectorAll('.complete-change-review nav button')).find(b=>b.title===${JSON.stringify(f.path)}).click()`);await wait(`document.querySelector('.complete-change-review [data-review-action="confirm"]')?.disabled===false`,f.path);await click('.complete-change-review [data-review-action="confirm"]');}
  writeFileSync(join(output,`v${edition}-review.png`),(await window.webContents.capturePage()).toPNG());await click('.complete-change-review [data-review-action="approve"]');await wait(`window.__n15Approval!==null`,'approved');assert((await evaluate<{ok:boolean}>('window.__n15Approval')).ok);
  const applied=await call('apply',[pending.id,pending.proposalHash]);assert.equal(applied.status,'applied');for(const f of applied.files)assert.equal(sha(join(root,f.path)),f.afterHash);writeFileSync(join(output,`v${edition}-applied.json`),JSON.stringify(applied,null,2));
  await edit('scripts/save-recovery.ts',`// Explicit save release ${edition}; migration is owned by Application.\n`.replace('\\n','\n')+readFileSync(join(root,'scripts/save-recovery.ts'),'utf8'));
  cases.push(`v${edition}-reviewed-manifest-schema-migration-and-Monaco-script-save`);
  for(const profile of ['development','release']){
   await click('.activity-bar button[aria-label="构建"]');await button(profile==='release'?'Release':'Development');
   await wait(`document.querySelector('.document-tab.active .document-tab-select')?.getAttribute('title')==='studio://build-report/${profile}'`,'build '+profile,120000);
   const report=await evaluate<{ok:boolean;value:any}>(`window.aiGameStudio.workspace.builds.readReport('${profile}')`);assert(report.ok);writeFileSync(join(output,`v${edition}-${profile}-report.json`),JSON.stringify(report.value,null,2));
   assert(report.value.files['SAVE-COMPATIBILITY.json']);writeFileSync(join(output,`v${edition}-${profile}.png`),(await window.webContents.capturePage()).toPNG());
  }
  const built=JSON.parse(readFileSync(join(output,`v${edition}-release-report.json`),'utf8'));const identities=JSON.parse(readFileSync(join(built.outputDirectory,'SAVE-COMPATIBILITY.json'),'utf8'));assert.equal(identities.release,'complete-character-budget-acceptance:release-'+edition);
  writeFileSync(join(output,`v${edition}-compatibility.json`),JSON.stringify(identities,null,2));
  cpSync(root,join(output,'source-v'+edition),{recursive:true,filter:p=>!relative(root,p).split(sep).some(x=>['.aigame','out','.git'].includes(x))});return identities;
 };
 const run=async(phase:string,slot:string,edition:number)=>{
  const path=join(root,'.aigame/local/native-preview-saves',slot+'.json'),previousSave=existsSync(path)?sha(path):null;
  process.env.AIGAME_NATIVE_INPUT_REPLAY=JSON.stringify(evolutionTape(phase));
  await click('.titlebar-run button[title="运行游戏"]');await wait(`document.querySelector('.titlebar-run button[title="暂停"]')?.disabled===false`,'running',120000);
  const end=Date.now()+90000;
  while(!existsSync(path)||sha(path)===previousSave){if(Date.now()>end)throw Error('save timeout '+phase);await delay(150);}
  assertEvolvedProgress(assert,savePayload(path),edition);
  await click('.titlebar-run button[title="暂停"]');await wait(`!!document.querySelector('.titlebar-run button[title="继续游戏"]')`,'paused');await delay(500);
  writeFileSync(join(output,phase+'-studio.png'),(await window.webContents.capturePage()).toPNG());
  await click('.titlebar-run button[title="停止"]');await wait(`document.querySelector('.titlebar-run button[title="停止"]')?.disabled===true`,'retired');delete process.env.AIGAME_NATIVE_INPUT_REPLAY;
  writeFileSync(join(output,phase+'-save.json'),readFileSync(path));cases.push('ordinary-Studio-'+phase);
 };

 async function campaign(){
  const pending=await call('propose',[campaignIteration(root),'n15-e2e-campaign']);assert.equal(pending.capacity,'changeset-capacity/2');assert.equal(pending.operations.length,64);assert.equal(pending.files.length,32);
  writeFileSync(join(output,'campaign-proposal.json'),JSON.stringify(pending,null,2));
  const review=async()=>{await evaluate(`(()=>{window.__n15Approval=null;void window.aiGameStudio.workspace.changeSets.requestApproval(${JSON.stringify(pending.id)}).then(v=>window.__n15Approval=v);})()`);await wait(`!!document.querySelector('.complete-change-review')`,'campaign review');await wait(`document.querySelector('.complete-change-review [data-review-action="confirm"]')?.disabled===false`,'campaign review ready');};
  await review();await click('.complete-change-review [aria-label="取消完整审阅"]');await wait(`!document.querySelector('.complete-change-review')`,'canceled');assert.equal((await call('list',[])).find((x:any)=>x.id===pending.id).approval,null);
  await review();await click('.complete-change-review [data-review-action="confirm"]');
  for(const f of pending.files){await evaluate(`Array.from(document.querySelectorAll('.complete-change-review nav button')).find(b=>b.title===${JSON.stringify(f.path)}).click()`);await wait(`document.querySelector('.complete-change-review [data-review-action="confirm"]')?.disabled===false`,f.path);await click('.complete-change-review [data-review-action="confirm"]');}
  writeFileSync(join(output,'campaign-review.png'),(await window.webContents.capturePage()).toPNG());await click('.complete-change-review [data-review-action="approve"]');await wait(`window.__n15Approval!==null`,'approved');assert((await evaluate<{ok:boolean}>('window.__n15Approval')).ok);
  const applied=await call('apply',[pending.id,pending.proposalHash]);assert.equal(applied.status,'applied');writeFileSync(join(output,'campaign-applied.json'),JSON.stringify(applied,null,2));
  for(const f of applied.files)assert.equal(sha(join(root,f.path)),f.afterHash);
  const settled=async(key:'beforeHash'|'afterHash')=>{const until=Date.now()+60000;while(!applied.files.every((f:any)=>sha(join(root,f.path))===f[key])){if(Date.now()>until)throw Error('campaign transaction did not settle: '+key);await delay(100);}};
  await button('编辑',`document.querySelector('.main-menu')`);await evaluate(`Array.from(document.querySelectorAll('.main-menu-popup button')).find(b=>b.textContent.trim().startsWith('撤销')&&!b.disabled).click()`);await settled('beforeHash');
  for(const f of applied.files)assert.equal(sha(join(root,f.path)),f.beforeHash);
  await button('编辑',`document.querySelector('.main-menu')`);await evaluate(`Array.from(document.querySelectorAll('.main-menu-popup button')).find(b=>b.textContent.trim().startsWith('重做')&&!b.disabled).click()`);await settled('afterHash');
  for(const f of applied.files)assert.equal(sha(join(root,f.path)),f.afterHash);
  cases.push('same-campaign-64-operations-32-files-cancel-full-review-approval-undo-redo');
  await edit('delivery-notes.md','# Campaign delivery\n\nOne project: character, rooms, prefab waves, pause, inventory and quests.\n');
  await open('delivery-notes.md');cases.push('new-file-Monaco-save-and-file-tree-without-reload');
  for(const reopen of [false,true]){
   process.env.AIGAME_NATIVE_INPUT_REPLAY=JSON.stringify(compositionTape(reopen));
   await click('.titlebar-run button[title="运行游戏"]');await wait(`document.querySelector('.titlebar-run button[title="暂停"]')?.disabled===false`,'campaign ordinary run',120000);
   const save=join(root,'.aigame/local/native-preview-saves',reopen?'exitproof.json':'composition.json'),until=Date.now()+120000;
   while(!existsSync(save)){if(Date.now()>until)throw Error('campaign settlement '+reopen);await delay(150);}
   const saved=JSON.parse(readFileSync(save,'utf8'));assertComposition(assert,compositionState(saved),reopen);
   writeFileSync(join(output,reopen?'campaign-reopen.json':'campaign-save.json'),JSON.stringify(saved,null,2));
   writeFileSync(join(output,reopen?'campaign-reopen.png':'campaign-play.png'),(await window.webContents.capturePage()).toPNG());
   await click('.titlebar-run button[title="停止"]');await wait(`document.querySelector('.titlebar-run button[title="停止"]')?.disabled===true`,'campaign process retired');delete process.env.AIGAME_NATIVE_INPUT_REPLAY;
   cases.push('ordinary-campaign-'+(reopen?'new-process-load':'goals-scenes-dynamic-behaviors-pause-animation-audio-progress-save'));
  }
  cpSync(root,join(output,'source-campaign'),{recursive:true,filter:p=>!relative(root,p).split(sep).some(x=>['.aigame','out','.git'].includes(x))});
 }
 async function debugCampaign(){
  const path='scripts/character-review.ts',source=readFileSync(join(root,path),'utf8');await open(path);
  await menu('视图','调试器');await button('源码断点');const panel=`document.querySelector('[aria-label="源码断点调试"]')`;
  const read=async()=>{const r=await evaluate<any>(`window.aiGameStudio.workspace.execute('runtime.script_debug.read',{},${JSON.stringify(root)})`);assert(r.ok,JSON.stringify(r));return r.value.data;};
  const paused=()=>wait(`${panel}?.dataset.scriptState==='paused'&&${panel}.querySelector('button')?.disabled===false`,'campaign source pause',120000);
  await button('开始源码调试',panel);await paused();const first=await read();assert.equal(first.snapshot.source,path);assert.equal(first.snapshot.tick,0);
  const line=source.split('\n').findIndex(s=>s.includes('const hideHeld='))+1;assert(line>0);
  const point=await evaluate<{x:number;y:number}>(`(()=>{const e=Array.from(document.querySelectorAll('.monaco-editor .line-numbers')).find(e=>e.textContent.trim()===${JSON.stringify(String(line))});if(!e)throw Error('breakpoint line absent');const r=e.getBoundingClientRect();return{x:r.x-10,y:r.y+r.height/2};})()`);
  for(const type of ['mouseDown','mouseUp']as const)window.webContents.sendInputEvent({type,button:'left',clickCount:1,x:Math.round(point.x),y:Math.round(point.y)});
  await wait(`!!document.querySelector('[aria-label="已绑定源码断点"]')`,'campaign gutter binding');await button('继续到断点',panel);await wait(`${panel}?.dataset.scriptState==='paused'&&Number(${panel}.dataset.scriptStop)>${first.snapshot.stop}`,'campaign breakpoint');
  const second=await read();assert.equal(second.snapshot.source,path);assert.equal(second.snapshot.site.line,line);assert.equal(second.snapshot.variables.find((v:any)=>v.name==='held').value,false);
  await button('下一条语句',panel);await wait(`${panel}?.dataset.scriptState==='paused'&&Number(${panel}.dataset.scriptStop)>${second.snapshot.stop}`,'campaign step');const third=await read();assert.equal(third.snapshot.tick,0);assert(third.snapshot.site.line>line);assert.equal(third.snapshot.variables.find((v:any)=>v.name==='hideHeld').value,false);
  assert(await evaluate(`!document.querySelector('[aria-label="只读局部变量"] input')`));writeFileSync(join(output,'campaign-debug.png'),(await window.webContents.capturePage()).toPNG());
  await edit(path,source+'\n// Campaign delivery: reviewed source revision.\n');await button('继续到断点',panel);await wait(`${panel}.querySelector('[role="alert"]')?.textContent.includes('Saved source changed')`,'campaign source conflict');
  await button('重编译并重启源码调试',panel);await paused();const restarted=await read();assert.notEqual(restarted.snapshot.session,first.snapshot.session);assert.equal(restarted.configuration.breakpoints.length,0);
  await button('停止源码调试',panel);await wait(`${panel}?.dataset.scriptState==='stopped'||${panel}?.dataset.scriptState==='idle'`,'campaign debug retirement');
  writeFileSync(join(output,'campaign-debug.json'),JSON.stringify({first,second,third,restarted},null,2));cases.push('same-campaign-real-source-gutter-breakpoint-locals-step-conflict-recompile-retirement');
 }

 if(process.env.N15_E2E_EDITOR_ONLY==='1'){
  const p='scripts/save-recovery.ts',before=readFileSync(join(root,p),'utf8');await edit(p,before+'\n// Editor input proof one.\n');
  const changed=readFileSync(join(root,p),'utf8')+'// External saved-source change.\n';writeFileSync(join(root,p),changed);await edit(p,changed+'// Editor input proof two.\n');
  writeFileSync(join(output,'electron-result.json'),JSON.stringify({status:'PASS_EDITOR_INPUT',cases:['actual-Monaco-native-input-after-external-readiness'],root},null,2));return;
 }
 await campaign();await debugCampaign();
 const v1=await author(1);await run('v1','progress',1);const oldSlot=sha(join(root,'.aigame/local/native-preview-saves/progress.json'));
 await author(2,v1);await run('upgrade','progress-v2',2);await run('reopen','progress-v2-exit',2);assert.equal(sha(join(root,'.aigame/local/native-preview-saves/progress.json')),oldSlot);
 const reports=readdirSync(join(output,'observation')).filter(p=>p.endsWith('.json')).map(p=>JSON.parse(readFileSync(join(output,'observation',p),'utf8')));assert.equal(reports.length,5);
 for(const r of reports){assert.equal(r.failure,null);assert(r.framesPresented>0);assert(Object.values(r.retirement).every(Boolean));assert.equal(r.nativeUiRetirement.after.glyphResidency.entries,0);}
 writeFileSync(join(output,'electron-result.json'),JSON.stringify({status:'PASS',root,cases,oldSlotUnchanged:true,reports},null,2));
}
let started=false;
app.on('browser-window-created',(_event,window)=>window.webContents.once('did-finish-load',()=>{if(started)return;started=true;void verifySaveRecovery(window,process.env.N15_E2E_OUTPUT!).then(()=>app.quit()).catch(error=>{writeFileSync(join(process.env.N15_E2E_OUTPUT!,'failure.txt'),String(error.stack));app.exit(1);});}));
void import(pathToFileURL(process.env.N15_E2E_MAIN!).href);
