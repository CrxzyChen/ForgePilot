import assert from 'node:assert/strict';
import type {ScriptDebugView} from '../contracts/script-debug.ts';
import {existsSync,readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {clipboard,type BrowserWindow} from 'electron';
import {previewDebugManifest} from '../../scripts/n14-preview-debug-source.ts';

import {scriptDebugSource} from '../../scripts/n15-script-debug-source.ts';

/** Isolated gate, actual Monaco/DocumentSession/controls and native owners. */
export async function verifyScriptDebug(window:BrowserWindow,output:string){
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
 const panel=`document.querySelector('[aria-label="源码断点调试"]')`;
 
 const paused=()=>wait(`${panel}?.dataset.scriptState==='paused'&&${panel}.querySelector('button')?.disabled===false`,'real source pause');
 const command=async(name:string,args:unknown={})=>{const reply=await evaluate<{ok:boolean;value:{data:ScriptDebugView & {snapshot:NonNullable<ScriptDebugView['snapshot']>}}}>(`window.aiGameStudio.workspace.execute(${JSON.stringify(name)},${JSON.stringify(args)},${JSON.stringify(root)})`);assert(reply.ok,JSON.stringify(reply));return reply;};
 await edit('scripts/debug.ts',scriptDebugSource);
 await edit('scripts/runtime.json',JSON.stringify(previewDebugManifest(JSON.parse(readFileSync(join(root,'scripts/runtime.json'),'utf8'))),null,2)+'\n');
 await click('.titlebar-run button[title="运行游戏"]');await wait(`document.querySelector('.titlebar-run button[title="暂停"]')?.disabled===false`,'ordinary Player starts',120000);
 await menu('视图','调试器');await button('源码断点');await wait(`!!${panel}`,'source mode');
 assert(await evaluate<boolean>(`${panel}.textContent.includes('占用中')&&${panel}.querySelector('button').disabled`));
 await click('.titlebar-run button[title="停止"]');await wait(`document.querySelector('.titlebar-run button[title="停止"]')?.disabled===true`,'ordinary Player retires');
 await button('开始源码调试',panel);await paused();
 const first=(await command('runtime.script_debug.read')).value.data;assert.equal(first.snapshot.site!.line,3);assert.equal(first.snapshot.tick,0);
 await button('暂停位置 scripts/debug.ts:3:2 · onFixedUpdate',panel);
 await wait(`document.querySelector('.document-tab.active .document-tab-select')?.title==='scripts/debug.ts'`,'source location');
 // Use the actual Monaco gutter, not a command that bypasses editor binding.
 const point=await evaluate<{x:number;y:number}>(`(()=>{const e=Array.from(document.querySelectorAll('.monaco-editor .line-numbers')).find(e=>e.textContent.trim()==='6');if(!e)throw Error('line six absent');const r=e.getBoundingClientRect();return{x:r.x-10,y:r.y+r.height/2};})()`);
 window.webContents.sendInputEvent({type:'mouseDown',button:'left',clickCount:1,x:Math.round(point.x),y:Math.round(point.y)});window.webContents.sendInputEvent({type:'mouseUp',button:'left',clickCount:1,x:Math.round(point.x),y:Math.round(point.y)});
 await wait(`!!document.querySelector('[aria-label="已绑定源码断点"]')`,'gutter binds source breakpoint');
 await button('继续到断点',panel);await wait(`${panel}?.dataset.scriptState==='paused'&&Number(${panel}.dataset.scriptStop)>${first.snapshot.stop}`,'second pause');
 const second=(await command('runtime.script_debug.read')).value.data;assert.equal(second.snapshot.site!.line,6);assert.equal(second.snapshot.variables!.find((v)=>v.name==='n')!.value,1);
 await button('下一条语句',panel);await wait(`${panel}?.dataset.scriptState==='paused'&&Number(${panel}.dataset.scriptStop)>${second.snapshot.stop}`,'single statement');
 const third=(await command('runtime.script_debug.read')).value.data;assert.equal(third.snapshot.site!.line,7);assert.equal(third.snapshot.variables!.find((v)=>v.name==='n')!.value,2);assert.equal(third.snapshot.variables!.find((v)=>v.name==='opaque')!.kind,'object');
 assert(await evaluate<boolean>(`!document.querySelector('[aria-label="只读局部变量"] input')`));
 await set('[aria-label="调整底部工具高度"]','400');await delay(200);writeFileSync(join(output,'script-debug.png'),(await window.webContents.capturePage()).toPNG());
 cases.push('actual-Monaco-save-ordinary-preview-exclusion-gutter-breakpoint-continue-step-and-readonly-real-locals');
 await edit('scripts/debug.ts',scriptDebugSource+'\n// saved revision change\n');await button('继续到断点',panel);await wait(`${panel}.querySelector('[role="alert"]')?.textContent.includes('Saved source changed')`,'source change refusal');
 await button('重编译并重启源码调试',panel);await paused();const restarted=(await command('runtime.script_debug.read')).value.data;assert.notEqual(restarted.snapshot.session,first.snapshot.session);assert.equal(restarted.configuration.breakpoints.length,0);
 cases.push('saved-source-conflict-recompile-reset-and-old-breakpoint-retirement');
 if(!window.webContents.debugger.isAttached())window.webContents.debugger.attach('1.3');
 try{await window.webContents.debugger.sendCommand('Emulation.setDeviceMetricsOverride',{width:960,height:640,deviceScaleFactor:1.5,mobile:false});await delay(350);writeFileSync(join(output,'script-debug-960-150.png'),(await window.webContents.capturePage()).toPNG());const bounds=await evaluate<{width:number;scroll:number}>(`(()=>{const e=${panel};return{width:e.clientWidth,scroll:e.scrollWidth};})()`);assert(bounds.scroll<=bounds.width+1);}finally{await window.webContents.debugger.sendCommand('Emulation.clearDeviceMetricsOverride');window.webContents.debugger.detach();}
 await menu('文件','关闭项目');await wait(`!!document.querySelector('.create-form')`,'retire paused source owner');cases.push('minimum-layout-and-150-percent-scale-workspace-exit-from-real-paused-stack');
 writeFileSync(join(output,'electron-result.json'),JSON.stringify({status:'PASS',root,cases,records:{first,second,third,restarted}},null,2));
}
