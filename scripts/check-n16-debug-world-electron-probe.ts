import assert from 'node:assert/strict';
import {existsSync,readFileSync,writeFileSync,readdirSync,cpSync} from 'node:fs';
import {join,relative,sep} from 'node:path';
import {createHash} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
import {clipboard,type BrowserWindow} from 'electron';
import {app} from 'electron';
import {pathToFileURL} from 'node:url';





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
   // Keep the clipboard payload alive until Monaco acknowledges the native paste.
   // A second edit follows a saved document; asynchronous clipboard work can outlive 160ms.
   assert.notEqual(source,expected,'The authoring action must change saved source');
   for(let attempt=0;attempt<3;attempt++){
    await evaluate(`document.querySelector('.source-editor .monaco-editor textarea').focus()`);
    window.webContents.sendInputEvent({type:'keyDown',keyCode:'A',modifiers:[process.platform==='darwin'?'meta':'control']});window.webContents.sendInputEvent({type:'keyUp',keyCode:'A',modifiers:[process.platform==='darwin'?'meta':'control']});
    await clipboard.writeText(source);copied=source;window.webContents.paste();
    const pasted=Date.now()+5000;while(Date.now()<pasted&&!await evaluate<boolean>(`document.querySelector('.source-actions button')?.disabled===false`))await delay(80);
    if(await evaluate<boolean>(`document.querySelector('.source-actions button')?.disabled===false`))break;
   }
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
  if(edition===2){const p='scripts/save-recovery.ts',s=readFileSync(join(root,p),'utf8');await edit(p,s.replace(' const state=(ctx.getState()??{held:{}})'," const debugProgress=ctx.getGameState<Progress>();\n const debugBagCount=debugProgress.bag.length,debugQuestCount=debugProgress.quests.length,debugLastAmount=debugProgress.bag.at(-1)?.amount??0,debugChapter=debugProgress.chapter;\n void [debugBagCount,debugQuestCount,debugLastAmount,debugChapter];\n"+' const state=(ctx.getState()??{held:{}})'));}
  cases.push(`v${edition}-reviewed-manifest-schema-migration-and-Monaco-script-save`);
  await debugCampaign(edition);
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

 async function debugCampaign(edition:number){
  const saveDir=join(root,'.aigame/local/native-preview-saves');const slots=()=>existsSync(saveDir)?Object.fromEntries(readdirSync(saveDir).filter(p=>!p.endsWith('.lock')).map(p=>[p,sha(join(saveDir,p))])):{};const savedSlots=slots();
  const path='scripts/character-review.ts',source=readFileSync(join(root,path),'utf8');await open(path);
  await menu('视图','调试器');await button('源码断点');const panel=`document.querySelector('[aria-label="源码断点调试"]')`;
  const read=async()=>{const r=await evaluate<any>(`window.aiGameStudio.workspace.execute('runtime.script_debug.read',{},${JSON.stringify(root)})`);assert(r.ok,JSON.stringify(r));return r.value.data;};
  const paused=()=>wait(`${panel}?.dataset.scriptState==='paused'&&${panel}.querySelector('button')?.disabled===false`,'campaign source pause',120000);
  await button('开始源码调试',panel);await paused();const first=await read();assert.equal(first.snapshot.source,path);assert.equal(first.snapshot.tick,0);assert.equal(first.saveEvolution.version,'native-save-evolution-source-debug/1');assert.equal(first.saveEvolution.release,'complete-character-budget-acceptance:release-'+edition);await wait(`!!document.querySelector('[data-save-evolution-debug]')`,'explicit evolution debug scope');
  const line=source.split('\n').findIndex(s=>s.includes('const hideHeld='))+1;assert(line>0);
  const point=await evaluate<{x:number;y:number}>(`(()=>{const e=Array.from(document.querySelectorAll('.monaco-editor .line-numbers')).find(e=>e.textContent.trim()===${JSON.stringify(String(line))});if(!e)throw Error('breakpoint line absent');const r=e.getBoundingClientRect();return{x:r.x-10,y:r.y+r.height/2};})()`);
  for(const type of ['mouseDown','mouseUp']as const)window.webContents.sendInputEvent({type,button:'left',clickCount:1,x:Math.round(point.x),y:Math.round(point.y)});
  await wait(`!!document.querySelector('[aria-label="已绑定源码断点"]')`,'campaign gutter binding');await button('继续到断点',panel);await wait(`${panel}?.dataset.scriptState==='paused'&&Number(${panel}.dataset.scriptStop)>${first.snapshot.stop}`,'campaign breakpoint');
  const second=await read();assert.equal(second.snapshot.source,path);assert.equal(second.snapshot.site.line,line);assert.equal(second.snapshot.variables.find((v:any)=>v.name==='held').value,false);
  await button('下一条语句',panel);await wait(`${panel}?.dataset.scriptState==='paused'&&Number(${panel}.dataset.scriptStop)>${second.snapshot.stop}`,'campaign step');const third=await read();assert.equal(third.snapshot.tick,0);assert(third.snapshot.site.line>line);assert.equal(third.snapshot.variables.find((v:any)=>v.name==='hideHeld').value,false);
  assert(await evaluate(`!document.querySelector('[aria-label="只读局部变量"] input')`));writeFileSync(join(output,`v${edition}-debug.png`),(await window.webContents.capturePage()).toPNG());
  await edit(path,source+'\n// Campaign delivery: reviewed source revision.\n');await button('继续到断点',panel);await wait(`${panel}.querySelector('[role="alert"]')?.textContent.includes('Saved source changed')`,'campaign source conflict');
  await button('重编译并重启源码调试',panel);await paused();const restarted=await read();assert.notEqual(restarted.snapshot.session,first.snapshot.session);assert.equal(restarted.configuration.breakpoints.length,0);
  if(edition===2)await loadProgress('progress',1);
  await button('停止源码调试',panel);await wait(`${panel}?.dataset.scriptState==='stopped'||${panel}?.dataset.scriptState==='idle'`,'campaign debug retirement');
  writeFileSync(join(output,`v${edition}-debug.json`),JSON.stringify({first,second,third,restarted},null,2));assert.deepEqual(slots(),savedSlots);cases.push(`v${edition}-selected-evolution-gutter-locals-step-conflict-recompile-retirement-slots-unchanged`);
 }

 async function loadProgress(slot:string,fromEdition:number){
  const panel=`document.querySelector('[aria-label="源码断点调试"]')`;
  const read=async()=>{const r=await evaluate<any>(`window.aiGameStudio.workspace.execute('runtime.script_debug.read',{},${JSON.stringify(root)})`);assert(r.ok,JSON.stringify(r));return r.value.data;};
  const before=await read(),save=join(root,'.aigame/local/native-preview-saves',slot+'.json'),original=sha(save);
  await set('[aria-label="调试加载存档槽位"]','missing');await button('加载存档进度',panel);
  await wait(`${panel}.querySelector('[role="alert"]')?.textContent.includes('SCRIPT_DEBUG_SAVE_UNAVAILABLE')`,'missing save preserves stop');
  const rejected=await read();assert.equal(rejected.snapshot.session,before.snapshot.session);assert.equal(rejected.snapshot.stop,before.snapshot.stop);
  await set('[aria-label="调试加载存档槽位"]',slot);await button('加载存档进度',panel);
  await wait(`${panel}?.dataset.scriptState==='paused'&&!!document.querySelector('[data-debug-progress-load]')&&${panel}.querySelector('button')?.disabled===false`,'loaded source pause',120000);
  const loaded=await read();assert.notEqual(loaded.snapshot.session,before.snapshot.session);assert.equal(loaded.snapshot.tick,0);assert.equal(loaded.configuration.breakpoints.length,0);
  assert.equal(loaded.progressLoad.from.release,'complete-character-budget-acceptance:release-'+fromEdition);assert.equal(loaded.progressLoad.to.release,'complete-character-budget-acceptance:release-2');assert.equal(loaded.progressLoad.to.scene_key,'fixture:recovered');
  const stale=await evaluate<any>(`window.aiGameStudio.workspace.execute('runtime.script_debug.step',${JSON.stringify({session:before.snapshot.session,revision:before.snapshot.revision,stop:before.snapshot.stop})},${JSON.stringify(root)})`);assert.equal(stale.ok,false);assert(JSON.stringify(stale).includes('SCRIPT_DEBUG_STALE_STOP'));
  const path='scripts/save-recovery.ts',source=readFileSync(join(root,path),'utf8'),line=source.split('\n').findIndex(s=>s.includes('void [debugBagCount'))+1;assert(line>0);await open(path);
  await evaluate(`document.querySelector('.source-editor .monaco-editor textarea').focus()`);
  for(const type of ['keyDown','keyUp']as const)window.webContents.sendInputEvent({type,keyCode:process.platform==='darwin'?'Up':'Home',modifiers:[process.platform==='darwin'?'meta':'control']});
  for(let i=1;i<line;i++)for(const type of ['keyDown','keyUp']as const)window.webContents.sendInputEvent({type,keyCode:'Down'});
  await delay(150);await wait(`Array.from(document.querySelectorAll('.monaco-editor .line-numbers')).some(e=>e.textContent.trim()===${JSON.stringify(String(line))})`,'progress statement visible');
  const point=await evaluate<{x:number;y:number}>(`(()=>{const e=Array.from(document.querySelectorAll('.monaco-editor .line-numbers')).find(e=>e.textContent.trim()===${JSON.stringify(String(line))});if(!e)throw Error('progress breakpoint absent');const r=e.getBoundingClientRect();return{x:r.x-10,y:r.y+r.height/2};})()`);
  for(const type of ['mouseDown','mouseUp']as const)window.webContents.sendInputEvent({type,button:'left',clickCount:1,x:Math.round(point.x),y:Math.round(point.y)});
  await wait(`!!document.querySelector('[aria-label="已绑定源码断点"]')`,'progress gutter binding');await button('继续到断点',panel);
  await wait(`${panel}?.dataset.scriptState==='paused'&&Number(${panel}.dataset.scriptStop)>${loaded.snapshot.stop}`,'progress values breakpoint');
  const values=await read();assert.equal(values.snapshot.source,path);assert.equal(values.snapshot.site.line,line);assert.equal(values.snapshot.tick,0);
  for(const [key,value]of Object.entries({debugBagCount:64,debugQuestCount:32,debugLastAmount:64,debugChapter:2}))assert.equal(values.snapshot.variables.find((v:any)=>v.name===key)?.value,value,key);
  writeFileSync(join(output,slot+'-debug-progress.png'),(await window.webContents.capturePage()).toPNG());await button('下一条语句',panel);
  await wait(`${panel}?.dataset.scriptState==='paused'&&Number(${panel}.dataset.scriptStop)>${values.snapshot.stop}`,'progress next statement');const stepped=await read();assert.equal(stepped.snapshot.tick,0);assert.equal(sha(save),original);
  writeFileSync(join(output,slot+'-debug-progress.json'),JSON.stringify({before,rejected,loaded,values,stepped,originalSlotUnchanged:true},null,2));cases.push('actual-debug-load-'+slot+'-new-session-live-progress-step-old-stop-and-slot');
 }


 async function worldJourney(slot:string,edition:number){
  await menu('视图','调试器');await button('源码断点');const panel=`document.querySelector('[aria-label="源码断点调试"]')`;
  const read=async()=>{const r=await evaluate<any>(`window.aiGameStudio.workspace.execute('runtime.script_debug.read',{},${JSON.stringify(root)})`);assert(r.ok,JSON.stringify(r));return r.value.data;};
  await click('[aria-label="完整 World 调试模式"]');await button('开始源码调试',panel);await wait(`${panel}?.dataset.scriptState==='paused'&&${panel}.querySelector('button')?.disabled===false`,'World source pause',120000);const first=await read();assert.equal(first.worldDebug,'native-save-evolution-world-debug/1');
  await set('[aria-label="调试加载存档槽位"]',slot);await button('恢复完整 World',panel);await wait(`${panel}?.dataset.scriptState==='ready'&&!!document.querySelector('[data-debug-world-load]')&&${panel}.querySelector('button')?.disabled===false`,'ordinary World restored',120000);const loaded=await read();assert(loaded.snapshot.tick>0);assert.notEqual(loaded.snapshot.session,first.snapshot.session);assert.equal(loaded.snapshot.stop,0);assert.equal(loaded.snapshot.variables,undefined);assert.equal(loaded.configuration.breakpoints.length,0);
  const worldSlot='debug-world-v'+edition;await set('[aria-label="调试加载存档槽位"]',worldSlot);await button('保存完整 World',panel);await wait(`!!document.querySelector('[data-debug-world-save]')&&${panel}.querySelector('button')?.disabled===false`,'World saved',120000);
  const path=join(root,'.aigame/local/native-preview-saves',worldSlot+'.json'),bytes=readFileSync(path),envelope=JSON.parse(bytes.toString()),data=JSON.parse(envelope.payload);assert.equal(envelope.dataVersion,9);assert.equal(data.mode,'committed-world');assert.equal(data.world.compatibility.progress.values.quests.length,32);assert.equal(data.world.compatibility.progress.values[edition===1?'inventory':'bag'].length,64);assert.deepEqual((await read()).snapshot,loaded.snapshot);
  await button('下一条语句',panel);await wait(`${panel}?.dataset.scriptState==='paused'&&${panel}.querySelector('button')?.disabled===false`,'restored next statement',120000);const paused=await read();assert.equal(paused.snapshot.tick,loaded.snapshot.tick);assert(await evaluate(`Array.from(${panel}.querySelectorAll('button')).find(b=>b.textContent==='保存完整 World').disabled`));
  await button('完成当前 Tick',panel);await wait(`${panel}?.dataset.scriptState==='ready'&&${panel}.querySelector('button')?.disabled===false`,'real Tick commit',120000);const advanced=await read();assert.equal(advanced.snapshot.tick,loaded.snapshot.tick+1);assert.equal(advanced.snapshot.variables,undefined);
  await button('恢复完整 World',panel);await wait(`${panel}?.dataset.scriptState==='ready'&&${panel}.querySelector('button')?.disabled===false`,'World rewound',120000);const restored=await read();assert.equal(restored.snapshot.tick,loaded.snapshot.tick);assert.notEqual(restored.snapshot.session,loaded.snapshot.session);assert.equal(restored.snapshot.stop,0);
  await set('[aria-label="调试加载存档槽位"]',worldSlot+'-roundtrip');await button('保存完整 World',panel);await wait(`!!document.querySelector('[data-debug-world-save]')&&${panel}.querySelector('button')?.disabled===false`,'World roundtrip saved',120000);assert.deepEqual(JSON.parse(JSON.parse(readFileSync(join(root,'.aigame/local/native-preview-saves',worldSlot+'-roundtrip.json'),'utf8')).payload),data);assert.deepEqual(readFileSync(path),bytes);
  writeFileSync(join(output,`v${edition}-world.png`),(await window.webContents.capturePage()).toPNG());writeFileSync(join(output,`v${edition}-world.json`),JSON.stringify({first,loaded,paused,advanced,restored,envelope,data},null,2));cases.push(`v${edition}-actual-World-save-restore-ordinary-checkpoint-and-new-session`);
  await button('停止源码调试',panel);await wait(`${panel}?.dataset.scriptState==='idle'`,'World retirement');await click('[aria-label="完整 World 调试模式"]');
 }

 const v1=await author(1);await run('v1','progress',1);const oldSlot=sha(join(root,'.aigame/local/native-preview-saves/progress.json'));
 await worldJourney('progress',1);
 await author(2,v1);await run('upgrade','progress-v2',2);await run('reopen','progress-v2-exit',2);assert.equal(sha(join(root,'.aigame/local/native-preview-saves/progress.json')),oldSlot);
 await menu('视图','调试器');await button('源码断点');const finalPanel=`document.querySelector('[aria-label="源码断点调试"]')`;await button('开始源码调试',finalPanel);await wait(`${finalPanel}?.dataset.scriptState==='paused'&&${finalPanel}.querySelector('button')?.disabled===false`,'same release source pause',120000);await loadProgress('progress-v2',2);
 const debugRead=async()=>{const r=await evaluate<any>(`window.aiGameStudio.workspace.execute('runtime.script_debug.read',{},${JSON.stringify(root)})`);assert(r.ok,JSON.stringify(r));return r.value.data;};
 const beforeSave=await debugRead();await set('[aria-label="调试加载存档槽位"]','debug-progress');await button('保存已提交进度',finalPanel);await wait(`!!document.querySelector('[data-debug-progress-save]')&&${finalPanel}.querySelector('button')?.disabled===false`,'debug progress saved',120000);
 const debugPath=join(root,'.aigame/local/native-preview-saves/debug-progress.json'),debugEnvelope=JSON.parse(readFileSync(debugPath,'utf8')),debugData=JSON.parse(debugEnvelope.payload),afterSave=await debugRead();
 assert.equal(debugEnvelope.dataVersion,8);assert.equal(debugData.version,'native-player-progress-save/1');assert.equal(debugData.capturedTick,0);assert.equal(debugData.compatibility.progress.values.bag.length,64);assert.equal(debugData.compatibility.progress.values.quests.length,32);assert.equal(debugData.compatibility.progress.values.chapter,2);assert.equal(debugData.compatibility.identity.scene_key,'fixture:recovered');assert.deepEqual(afterSave.snapshot,beforeSave.snapshot);assert.equal(Object.keys(debugData).length,4);
 writeFileSync(join(output,'debug-save.png'),(await window.webContents.capturePage()).toPNG());writeFileSync(join(output,'debug-save.json'),JSON.stringify({beforeSave,afterSave,envelope:debugEnvelope,data:debugData},null,2));cases.push('actual-debug-save-preserves-stop-and-committed-migrated-progress');
 await button('加载存档进度',finalPanel);await wait(`${finalPanel}?.dataset.scriptState==='paused'&&!!document.querySelector('[data-debug-progress-load]')&&${finalPanel}.querySelector('button')?.disabled===false`,'pure progress reload',120000);const afterReload=await debugRead();assert.notEqual(afterReload.snapshot.session,beforeSave.snapshot.session);assert.equal(afterReload.progressLoad.version,'native-save-evolution-debug-load/2');assert.equal(afterReload.progressLoad.slot,'debug-progress');assert.equal(afterReload.snapshot.tick,0);assert.equal(afterReload.progressLoad.to.scene_key,'fixture:recovered');writeFileSync(join(output,'debug-save-reload.json'),JSON.stringify(afterReload,null,2));cases.push('actual-pure-progress-load-into-new-debug-session');
 await button('停止源码调试',finalPanel);await wait(`${finalPanel}?.dataset.scriptState==='idle'`,'final progress retirement');
 await worldJourney('progress-v2',2);
 const reports=readdirSync(join(output,'observation')).filter(p=>p.endsWith('.json')).map(p=>JSON.parse(readFileSync(join(output,'observation',p),'utf8')));assert.equal(reports.length,3);
 for(const r of reports){assert.equal(r.failure,null);assert(r.framesPresented>0);assert(Object.values(r.retirement).every(Boolean));assert.equal(r.nativeUiRetirement.after.glyphResidency.entries,0);}
 writeFileSync(join(output,'electron-result.json'),JSON.stringify({status:'PASS',root,cases,oldSlotUnchanged:true,reports},null,2));
}
let started=false;
app.on('browser-window-created',(_event,window)=>window.webContents.once('did-finish-load',()=>{if(started)return;started=true;void verifySaveRecovery(window,process.env.N16_PROGRESS_OUTPUT!).then(()=>app.quit()).catch(error=>{writeFileSync(join(process.env.N16_PROGRESS_OUTPUT!,'failure.txt'),String(error.stack));app.exit(1);});}));
void import(pathToFileURL(process.env.N16_PROGRESS_MAIN!).href);
