import assert from 'node:assert/strict';
import {existsSync,readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {clipboard,dialog,type BrowserWindow} from 'electron';
import {sceneGameplaySource} from '../../scripts/n14-scene-gameplay-source.ts';
import ts from 'typescript';

/** Isolated acceptance: only the OS folder picker is supplied; actual forms, editor, IPC and transactions run. */
export async function verifySceneGameplay(window:BrowserWindow,output:string){
 window.show();window.focus();window.webContents.focus();
 const evaluate=<T>(s:string):Promise<T>=>window.webContents.executeJavaScript(s);
 const cases:string[]=[];let root='';
 const tokens=(source:string)=>{const scanner=ts.createScanner(ts.ScriptTarget.ES2022,true,ts.LanguageVariant.Standard,source);const result:unknown[]=[];for(let t=scanner.scan();t!==ts.SyntaxKind.EndOfFileToken;t=scanner.scan())result.push([t,scanner.getTokenText()]);return result;};
 const read=(p:string)=>JSON.parse(readFileSync(join(root,p),'utf8'));
 const wait=async(s:string,label:string,ms=60000)=>{
  writeFileSync(join(output,'progress.json'),JSON.stringify({label,cases,root},null,2));const until=Date.now()+ms;
  while(!await evaluate<boolean>(s)){if(Date.now()>until){writeFileSync(join(output,'failure.txt'),await evaluate<string>('document.body.innerText'));writeFileSync(join(output,'failure.png'),(await window.webContents.capturePage()).toPNG());throw Error(label);}await delay(60);}
 };
 const click=async(s:string)=>{await wait(`!!document.querySelector(${JSON.stringify(s)})`,s);await evaluate(`document.querySelector(${JSON.stringify(s)}).click()`);};
 const button=async(text:string,scope='document')=>{const expr=`Array.from(${scope}.querySelectorAll('button')).find(b=>b.textContent.trim()===${JSON.stringify(text)})`;await wait(`!!(${expr})`,text);await evaluate(`(${expr}).click()`);};
 const set=async(s:string,v:string)=>{await evaluate(`(()=>{const e=document.querySelector(${JSON.stringify(s)});Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,${JSON.stringify(v)});e.dispatchEvent(new Event('input',{bubbles:true}));})()`);};
 const prompt=async(v:string)=>{await wait(`!!document.querySelector('.studio-text-dialog input')`,'prompt');await set('.studio-text-dialog input',v);await delay(80);await evaluate(`Array.from(document.querySelectorAll('.studio-text-dialog button')).at(-1).click()`);await delay(180);};
 const open=async(p:string)=>{
  await click('.activity-bar button[aria-label="资源管理器"]');
  const row=(path:string)=>`.tree-row[title="${path}"],.tree-row[title^="${path} · Git："]`;
  const parts=p.split('/');for(let i=1;i<parts.length;i++){const path=parts.slice(0,i).join('/');const next=parts.slice(0,i+1).join('/');if(!await evaluate(`!!document.querySelector(${JSON.stringify(row(next))})`))await click(row(path));}
  await click(row(p));await delay(150);
 };
 const edit=async(p:string,source:string)=>{
  if(existsSync(join(root,p)))await open(p);else{await click('button[title="新建文件"]');await prompt(p);}
  await wait(`document.querySelector('.document-tab.active .document-tab-select')?.getAttribute('title')===${JSON.stringify(p)}`,'active source '+p);
  await wait(`!!document.querySelector('.source-editor .monaco-editor textarea')`,'source editor '+p);await delay(150);
  await evaluate(`document.querySelector('.source-editor .monaco-editor textarea').focus()`);
  window.webContents.sendInputEvent({type:'keyDown',keyCode:'A',modifiers:['control']});window.webContents.sendInputEvent({type:'keyUp',keyCode:'A',modifiers:['control']});await delay(80);
  // Native paste preserves multiline JSON/TypeScript; IME insertText invokes Monaco's typed indentation.
  const clipboardText=await clipboard.readText();assert.equal(typeof clipboardText,'string');try{await clipboard.writeText(source);window.webContents.paste();await delay(120);}finally{await clipboard.writeText(clipboardText);}
  await wait(`document.querySelector('.source-actions button')?.disabled===false`,'dirty '+p);await click('.source-actions button');
  await wait(`!document.querySelector('.document-tab.active')?.textContent.includes('●')`,'saved '+p);
  const saved=readFileSync(join(root,p),'utf8');
  if(p.endsWith('.json'))assert.deepEqual(JSON.parse(saved),JSON.parse(source),p);
  else assert.deepEqual(tokens(saved),tokens(source),p);
  await delay(180);
 };
 const menu=async(group:string,item:string)=>{await button(group,`document.querySelector('.main-menu')`);await button(item,`document.querySelector('.main-menu-popup')`);await delay(150);};
 await wait(`!!document.querySelector('.main-menu')`,'seed workbench');await menu('文件','关闭项目');
 await wait(`!!document.querySelector('.create-form')`,'create form');
 // Keep the actual parent approval IPC; replace only the native picker in this isolated gate.
 const originalPicker=dialog.showOpenDialog.bind(dialog);
 try{
  dialog.showOpenDialog=(async()=>({canceled:false,filePaths:[output]})) as typeof dialog.showOpenDialog;
  await evaluate(`Array.from(document.querySelectorAll('.preset-grid button')).find(b=>b.querySelector('strong')?.textContent==='Empty 2D').click()`);
  await set('.create-form input','N14 Scene Assembly');await click('.directory-picker');await delay(150);await click('.start-primary');
  await wait(`!!document.querySelector('.main-menu')`,'created workbench',120000);
 }finally{dialog.showOpenDialog=originalPicker;}
 const current=await evaluate<{ok:boolean;value:{root:string}}>('window.aiGameStudio.projects.current()');assert(current.ok);root=current.value.root;cases.push('ordinary-new-project-form');
 const scene=read('scripts/runtime.json').scene;
 const project=read('project.aigame.json');project.capabilities.push('ui');await edit('project.aigame.json',JSON.stringify(project,null,2)+'\n');
 const initial=read('scripts/runtime.json');initial.ui={version:'native-ui-catalog/4',source:'ui/catalog.json'};await edit('scripts/runtime.json',JSON.stringify(initial,null,2)+'\n');
 await open(scene);
 const addObject=async(name:string)=>{await click('button[title="添加对象"]');await prompt(name);await wait(`Array.from(document.querySelectorAll('.outline-object-select')).some(b=>b.textContent.trim()===${JSON.stringify(name)})`,'object '+name);};
 const addComponent=async(type:string)=>{await wait(`!!document.querySelector('.add-component option[value="${type}"]')`,'component '+type);await evaluate(`(()=>{const e=document.querySelector('.add-component');e.value=${JSON.stringify(type)};e.dispatchEvent(new Event('change',{bubbles:true}));})()`);await delay(250);};
 await addObject('Camera');await addComponent('render:camera2d');
 await addObject('Actor');await addComponent('render:shape2d');
 await button('创建 Prefab');await prompt('Actor');await prompt('prefabs/actor.prefab.json');
 await button('实例化 Prefab');await prompt('prefabs/actor.prefab.json');
 await wait(`document.querySelectorAll('.outline-object-select').length===3`,'prefab instance');
 const before=readFileSync(join(root,scene),'utf8');
 await click('button[title="移动 (W)"]');await button('+X');await delay(300);const moved=readFileSync(join(root,scene),'utf8');assert.notEqual(moved,before);
 await menu('编辑','撤销语义事务');assert.equal(readFileSync(join(root,scene),'utf8'),before);
 await menu('编辑','重做语义事务');assert.equal(readFileSync(join(root,scene),'utf8'),moved);cases.push('objects-prefab-parameter-undo-redo');
 await addObject('Menu');await addComponent('ui:state');
 const sources=sceneGameplaySource(read('scripts/runtime.json'),read(scene));
 // Author source text through the actual Monaco/save owner. No project fixture is written by this gate.
 for(const path of ['scripts/play.ts','ui/main.json','ui/catalog.json','input/actions.json','scripts/runtime.json'])await edit(path,sources[path]!);
 await open(scene);await button('复制运行场景');await prompt('scenes/second.game.json');await prompt('Second');await prompt('game:second');await prompt('scripts/second.json');
 await wait(`document.querySelector('.document-tab.active')?.textContent.includes('second')`,'runtime scene copy');
 assert.equal(read('scripts/second.json').scene,'scenes/second.game.json');assert.equal(read('scripts/scenes.json').scenes['game:second'].manifest,'scripts/second.json');
 assert.deepEqual(read('scenes/second.game.json').objects,read(scene).objects);cases.push('source-editor-gameplay-and-explicit-runtime-copy');
 await button('实例化 Prefab');await prompt('prefabs/actor.prefab.json');
 await wait(`document.querySelectorAll('.outline-object-select').length===5`,'second scene prefab reuse');
 writeFileSync(join(output,'authoring.png'),(await window.webContents.capturePage()).toPNG());
 const attached=window.webContents.debugger.isAttached();if(!attached)window.webContents.debugger.attach('1.3');
 try{
  await window.webContents.debugger.sendCommand('Emulation.setDeviceMetricsOverride',{width:960,height:640,deviceScaleFactor:1.5,mobile:false});await delay(150);
  const bounds=await evaluate<Array<{x:number;y:number;right:number;bottom:number;width:number;height:number}>>(`Array.from(document.querySelectorAll('.outline-tree .scene-actions button')).map(b=>{const r=b.getBoundingClientRect();return{x:r.x,y:r.y,right:r.right,bottom:r.bottom,width:r.width,height:r.height};})`);
  assert(bounds.length>=5);assert(bounds.every(b=>b.x>=0&&b.y>=0&&b.right<=960&&b.bottom<=640&&b.width>0&&b.height>0));
  writeFileSync(join(output,'authoring-960-150.png'),(await window.webContents.capturePage()).toPNG());
 }finally{await window.webContents.debugger.sendCommand('Emulation.clearDeviceMetricsOverride');if(!attached)window.webContents.debugger.detach();}
 await menu('文件','关闭项目');await wait(`!!document.querySelector('.create-form')`,'closed project');
 await button('打开与最近项目');await delay(150);
 await evaluate(`Array.from(document.querySelectorAll('button')).find(b=>b.textContent.includes(${JSON.stringify(root)})||b.title===${JSON.stringify(root)}).click()`);
 await wait(`!!document.querySelector('.main-menu')`,'reopened project');await open('scenes/second.game.json');
 assert.equal(read(scene).objects.filter((o:{name:string})=>o.name==='Actor').length,2);
 assert.equal(read('scenes/second.game.json').objects.filter((o:{name:string})=>o.name==='Actor').length,3);cases.push('close-reopen-reuse-second-scene');
 await click('.titlebar-run button[title="运行游戏"]');await wait(`document.querySelector('.titlebar-run button[title="暂停"]')?.disabled===false`,'ordinary run',120000);await delay(1800);
 writeFileSync(join(output,'running.png'),(await window.webContents.capturePage()).toPNG());
 await click('.titlebar-run button[title="停止"]');await wait(`document.querySelector('.titlebar-run button[title="停止"]')?.disabled===true`,'ordinary retirement');
 const stopped=await evaluate<{ok:boolean;value:{processRetired:boolean}}>(`window.aiGameStudio.workspace.nativePreview(${JSON.stringify(root)},'player.preview.status')`);assert(stopped.ok&&stopped.value.processRetired);cases.push('ordinary-Studio-launch-stop');
 // Read-only authoring refresh on the original large-project reproduction, in its isolated copy.
 await menu('文件','关闭项目');await button('打开与最近项目');
 const large=join(output,'..','large-01','references-project');
 const picker=dialog.showOpenDialog.bind(dialog);
 try{dialog.showOpenDialog=(async()=>({canceled:false,filePaths:[large]})) as typeof dialog.showOpenDialog;await click('.open-project-action');await wait(`!!document.querySelector('.main-menu')`,'large project open',120000);}finally{dialog.showOpenDialog=picker;}
 await open('scenes/prefab-workshop.game.json');
 for(let i=0;i<2;i++){
  await button('LanternPair',`document.querySelector('.outline-tree')`);await wait(`document.querySelectorAll('.project-reference-links button').length===2`,'local reference closure');
  await button('LeftLantern',`document.querySelector('.outline-tree')`);await wait(`document.querySelectorAll('.project-reference-links button').length===4`,'instance references');
 }
 assert(!await evaluate<boolean>(`document.body.innerText.includes('RUNTIME_PORT_REFRESH_TIMEOUT')`));
 writeFileSync(join(output,'large-project.png'),(await window.webContents.capturePage()).toPNG());cases.push('large-project-ordinary-open-selection-reference-refresh');
 writeFileSync(join(output,'electron-result.json'),JSON.stringify({status:'PASS',root,cases,sourceFiles:Object.keys(sources),scope:'Actual creation form, semantic authoring, Monaco source save, reopen and ordinary NativePreview. Only native folder selection controlled. Performance/device qualification independent.'},null,2)+'\n');
}
