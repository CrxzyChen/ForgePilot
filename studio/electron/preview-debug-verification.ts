import assert from 'node:assert/strict';
import {existsSync,readFileSync,writeFileSync,readdirSync} from 'node:fs';
import {join} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {clipboard,type BrowserWindow} from 'electron';
import {previewDebugManifest,previewDebugModule} from '../../scripts/n14-preview-debug-source.ts';

/** Isolated gate, actual Monaco/DocumentSession/controls and native owners. */
export async function verifyPreviewDebug(window:BrowserWindow,output:string){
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
 const debug=`document.querySelector('[aria-label="原生功能调试"]')`;
 const debugOpen=async()=>{await menu('视图','调试器');await wait(`!!${debug}`,'debug panel');};
 const state=async()=>evaluate<{status:string;tick:number;identity:string}>(`(()=>{const e=${debug};return{status:e.dataset.status,tick:Number(e.dataset.tick),identity:e.querySelector('.runtime-debug-identity').textContent};})()`);
 const paused=()=>wait(`${debug}?.dataset.status==='paused'&&Array.from(${debug}.querySelectorAll('button')).find(b=>b.textContent==='重编译并重启调试')?.disabled===false`,'controlled pause',90000);
 const ordinaryStatus=()=>evaluate<{ok:boolean;value:{status:string;tick:number;owner:string;processRetired:boolean;projectRevision:string;diagnostics:{rows:{file:string;line:number;column:number}[]}}}>(`window.aiGameStudio.workspace.nativePreview(${JSON.stringify(root)},'player.preview.status')`);
 const run=async()=>{await click('.titlebar-run button[title="运行游戏"]');await wait(`document.querySelector('.titlebar-run button[title="暂停"]')?.disabled===false`,'ordinary running',120000);};
 const stop=async()=>{await click('.titlebar-run button[title="停止"]');await wait(`document.querySelector('.titlebar-run button[title="停止"]')?.disabled===true`,'ordinary retired');assert((await ordinaryStatus()).value.processRetired);};
 await edit('scripts/debug.ts','export const debugSystem = { onFixedUpdate( {\n');
 await edit('scripts/runtime.json',JSON.stringify(previewDebugManifest(JSON.parse(readFileSync(join(root,'scripts/runtime.json'),'utf8'))),null,2)+'\n');
 await click('.titlebar-run button[title="运行游戏"]');
 await wait(`!!document.querySelector('.native-preview-problems button')`,'structured preview diagnostic',90000);
 const failure=(await ordinaryStatus()).value;assert.equal(failure.status,'failed');assert(failure.processRetired&&failure.projectRevision);assert(failure.diagnostics.rows.every(r=>r.file==='scripts/debug.ts'&&r.line>0));
 writeFileSync(join(output,'compile-error.png'),(await window.webContents.capturePage()).toPNG());await click('.native-preview-problems button');await wait(`document.querySelector('.document-tab.active .document-tab-select')?.getAttribute('title')==='scripts/debug.ts'`,'diagnostic opens source');
 cases.push('actual-source-creation-compile-failure-structured-location-and-editor-navigation');
 await edit('scripts/debug.ts',previewDebugModule);await run();await debugOpen();
 assert(await evaluate<boolean>(`${debug}.textContent.includes('预览占用中')&&Array.from(${debug}.querySelectorAll('button')).find(b=>b.textContent==='开始记录调试').disabled`));
 const blocked=await evaluate<{ok:boolean;error:{code:string}}>(`window.aiGameStudio.workspace.execute('runtime.start',{},${JSON.stringify(root)})`);assert(!blocked.ok);assert.equal(blocked.error.code,'NATIVE_PREVIEW_OWNS_GAME');
 await click('.titlebar-run button[title="暂停"]');await wait(`!!document.querySelector('.titlebar-run button[title="继续游戏"]')`,'ordinary pause');const old=(await ordinaryStatus()).value;
 await click('.titlebar-run button[title="单步执行一个固定 Tick"]');await delay(300);const stepped=(await ordinaryStatus()).value;assert.equal(stepped.tick,old.tick+1);
 await click('.titlebar-run button[title="继续游戏"]');await wait(`document.querySelector('.titlebar-run button[title="暂停"]')?.disabled===false`,'ordinary resume');
 await click('.titlebar-run button[title="重新编译项目脚本并重启原生预览"]');await wait(`document.querySelector('.titlebar-run button[title="暂停"]')?.disabled===false`,'ordinary restart',120000);assert.notEqual((await ordinaryStatus()).value.owner,old.owner);await stop();
 cases.push('ordinary-preview-controls-recompile-reset-exclusive-owner-and-retirement');
 await debugOpen();await button('开始记录调试',debug);await paused();const initial=await state();assert.equal(initial.tick,1);assert(await evaluate<boolean>(`!document.querySelector('[data-native-preview]')&&document.querySelector('.status-bar').textContent.includes('paused · Tick 1')`));
 await set('[aria-label="调试语义动作"]','input:primary-action');await set('[aria-label="调试输入值"]','2');await button('输入并单步',debug);await wait(`${debug}.dataset.tick==='2'`,'input tick');
 await button('导出输入记录',debug);await wait(`!!document.querySelector('[data-debug-record]')`,'record receipt');assert(await evaluate<boolean>(`document.querySelector('[data-debug-record]').textContent.includes('2 Tick / 1 输入')`));
 await button('独立回放记录',debug);await wait(`document.querySelector('[data-debug-replay]')?.dataset.debugReplay==='completed'`,'replay completion',90000);assert(await evaluate<boolean>(`document.querySelector('[data-debug-replay]').textContent.includes('NOT_RUN')`));assert.equal((await state()).identity,initial.identity);assert.equal((await state()).tick,2);
 await button('读取提交观察',debug);await wait(`!!document.querySelector('[aria-label="提交观察"]')`,'trace observation');
 cases.push('actual-debug-record-input-single-tick-export-and-isolated-replay-with-explicit-NOT_RUN');
 await set('[aria-label="调整底部工具高度"]','360');await delay(150);writeFileSync(join(output,'debug.png'),(await window.webContents.capturePage()).toPNG());
 await button('继续调试',debug);await wait(`${debug}.dataset.status==='running'`,'continuous debug');await button('暂停调试',debug);await paused();const before=(await state()).tick;await button('单Tick',debug);await wait(`${debug}.dataset.tick==='${before+1}'`,'controlled single tick');
 await button('重编译并重启调试',debug);await paused();await wait(`${debug}.dataset.tick==='1'`,'reset tick');assert.notEqual((await state()).identity,initial.identity);
 await set('[aria-label="调试输入值"]','99');await button('输入并单步',debug);await wait(`${debug}.dataset.status==='failed'`,'real gameplay failure');assert(await evaluate<boolean>(`${debug}.textContent.includes('UNAVAILABLE')&&!!${debug}.querySelector('.runtime-debug-diagnostic')`));writeFileSync(join(output,'gameplay-error.png'),(await window.webContents.capturePage()).toPNG());
 await button('重编译并重启调试',debug);await paused();await button('停止调试',debug);await wait(`${debug}.dataset.status==='stopped'`,'controlled stopped');
 cases.push('pause-resume-step-reset-gameplay-failure-unavailable-location-and-recovery');
 await edit('scripts/debug.ts',previewDebugModule+'\n// draft handoff\n',false);await debugOpen();await button('开始记录调试',debug);await wait(`!!document.querySelector('#source-handoff-title')`,'debug source handoff');await button('取消',`document.querySelector('.studio-text-dialog')`);assert.equal((await state()).status,'stopped');assert.equal(readFileSync(join(root,'scripts/debug.ts'),'utf8').replace(/\r\n/g,'\n'),previewDebugModule);
 await button('开始记录调试',debug);await wait(`!!document.querySelector('#source-handoff-title')`,'save debug source');await button('保存后继续',`document.querySelector('.studio-text-dialog')`);await paused();assert(readFileSync(join(root,'scripts/debug.ts'),'utf8').includes('draft handoff'));
 cases.push('dirty-source-cancel-and-explicit-save-debug-handoff');
 if(!window.webContents.debugger.isAttached())window.webContents.debugger.attach('1.3');
 try{await window.webContents.debugger.sendCommand('Emulation.setDeviceMetricsOverride',{width:960,height:640,deviceScaleFactor:1.5,mobile:false});await delay(400);writeFileSync(join(output,'debug-960-150.png'),(await window.webContents.capturePage()).toPNG());const bounds=await evaluate<{width:number;scroll:number}>(`(()=>{const e=${debug};return{width:e.clientWidth,scroll:e.scrollWidth};})()`);assert(bounds.scroll<=bounds.width+1,'debug content horizontally overflows');}finally{await window.webContents.debugger.sendCommand('Emulation.clearDeviceMetricsOverride');window.webContents.debugger.detach();}
 await menu('文件','关闭项目');await wait(`!!document.querySelector('.create-form')`,'close active controlled owner');await button('打开与最近项目');await evaluate(`Array.from(document.querySelectorAll('button')).find(b=>b.textContent.includes(${JSON.stringify(root)})||b.title===${JSON.stringify(root)}).click()`);await wait(`!!document.querySelector('.main-menu')`,'reopen');await debugOpen();assert.equal((await state()).status,'stopped');await button('开始记录调试',debug);await paused();await button('停止调试',debug);await wait(`${debug}.dataset.status==='stopped'`,'new owner stopped');
 cases.push('minimum-layout-150-percent-active-project-close-reopen-and-fresh-owner');
 await run();await delay(1600);writeFileSync(join(output,'ordinary.png'),(await window.webContents.capturePage()).toPNG());await stop();
 const reports=readdirSync(join(output,'observation')).filter(p=>p.endsWith('.json')).map(p=>JSON.parse(readFileSync(join(output,'observation',p),'utf8')));assert(reports.length>=3);for(const r of reports){assert.equal(r.failure,null);assert(r.framesPresented>0);assert(Object.values(r.retirement).every(Boolean));}
 writeFileSync(join(output,'electron-result.json'),JSON.stringify({status:'PASS',root,cases,compileFailure:failure,ordinary:reports.map(r=>({frames:r.framesPresented,retirement:r.retirement})),scope:'Real Windows Studio authoring and functional preview/debug, not performance or physical devices.'},null,2));
}
