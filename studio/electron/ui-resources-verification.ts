import assert from 'node:assert/strict';
import {existsSync,readFileSync,writeFileSync,readdirSync} from 'node:fs';
import {join} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {clipboard,type BrowserWindow} from 'electron';
import {uiResourcesSource} from '../../scripts/n14-ui-resources-source.ts';

/** Real editor controls, Monaco, DocumentSession, IPC and native UI/Text.
 * Seed supplies existing font assets; no game state is simulated in this editor. */
export async function verifyUiResources(window:BrowserWindow,output:string){
 window.show();window.focus();window.webContents.focus();
 const evaluate=<T>(s:string):Promise<T>=>window.webContents.executeJavaScript(s);
 const cases:string[]=[];
 const wait=async(s:string,label:string,ms=60000)=>{
  writeFileSync(join(output,'progress.json'),JSON.stringify({label,cases},null,2));const until=Date.now()+ms;
  while(!await evaluate<boolean>(s)){if(Date.now()>until){writeFileSync(join(output,'failure.txt'),await evaluate<string>('document.body.innerText'));writeFileSync(join(output,'failure.png'),(await window.webContents.capturePage()).toPNG());throw Error(label);}await delay(60);}
 };
 const click=async(s:string)=>{await wait(`!!document.querySelector(${JSON.stringify(s)})`,s);await evaluate(`document.querySelector(${JSON.stringify(s)}).click()`);};
 const button=async(text:string,scope='document')=>{const e=`Array.from(${scope}.querySelectorAll('button')).find(b=>b.textContent.trim()===${JSON.stringify(text)})`;await wait(`!!(${e}) && !(${e}).disabled`,text);await evaluate(`(${e}).click()`);await delay(100);};
 const set=async(s:string,v:string)=>{await evaluate(`(()=>{const e=document.querySelector(${JSON.stringify(s)});const p=e.tagName==='TEXTAREA'?HTMLTextAreaElement.prototype:e.tagName==='SELECT'?HTMLSelectElement.prototype:HTMLInputElement.prototype;Object.getOwnPropertyDescriptor(p,'value').set.call(e,${JSON.stringify(v)});e.dispatchEvent(new Event(e.tagName==='SELECT'?'change':'input',{bubbles:true}));})()`);await delay(100);};
 const open=async(p:string)=>{await click('.activity-bar button[aria-label="资源管理器"]');const row=(s:string)=>`.tree-row[title="${s}"],.tree-row[title^="${s} · Git："]`;const parts=p.split('/');for(let i=1;i<parts.length;i++)if(!await evaluate(`!!document.querySelector(${JSON.stringify(row(parts.slice(0,i+1).join('/')))})`))await click(row(parts.slice(0,i).join('/')));await click(row(p));await wait(`document.querySelector('.document-tab.active .document-tab-select')?.getAttribute('title')===${JSON.stringify(p)}`,'open '+p);await delay(180);};
 await wait(`!!document.querySelector('.main-menu')`,'workbench');
 const current=await evaluate<{ok:boolean;value:{root:string}}>('window.aiGameStudio.projects.current()');assert(current.ok);const root=current.value.root;
 const read=(p:string)=>JSON.parse(readFileSync(join(root,p),'utf8'));
 const save=async()=>{await wait(`document.querySelector('.source-actions button')?.disabled===false`,'dirty source');await click('.source-actions button');await wait(`!document.querySelector('.document-tab.active')?.textContent.includes('●')`,'saved source');await delay(150);};
 const edit=async(p:string,source:string)=>{
  if(existsSync(join(root,p)))await open(p);else{await click('button[title="新建文件"]');await wait(`!!document.querySelector('.studio-text-dialog input')`,'new file prompt');await set('.studio-text-dialog input',p);await evaluate(`Array.from(document.querySelectorAll('.studio-text-dialog button')).at(-1).click()`);await delay(200);}
  await wait(`!!document.querySelector('.source-editor .monaco-editor textarea')`,'Monaco');await evaluate(`document.querySelector('.source-editor .monaco-editor textarea').focus()`);
  window.webContents.sendInputEvent({type:'keyDown',keyCode:'A',modifiers:['control']});window.webContents.sendInputEvent({type:'keyUp',keyCode:'A',modifiers:['control']});await delay(80);
  const previous=await clipboard.readText();try{await clipboard.writeText(source);window.webContents.paste();await delay(160);}finally{await clipboard.writeText(previous);}
  await save();if(p.endsWith('.json'))assert.deepEqual(read(p),JSON.parse(source),p);
 };
 const ui=`document.querySelector('.native-ui-document-editor')`;
 const preview=async()=>{await button('预览草稿',ui);await wait(`document.querySelector('.native-ui-editor-toolbar output')?.textContent==='原生预览已就绪'`,'native preview',90000);};
 const node=async(id:string)=>set('[aria-label="UI 节点"]',id);
 const menu=async(group:string,item:string)=>{await button(group,`document.querySelector('.main-menu')`);await button(item,`document.querySelector('.main-menu-popup')`);};
 await open('ui/main.json');await preview();assert(await evaluate<boolean>(`document.querySelector('[aria-label="项目 UI 资源与绑定"]')?.textContent.includes('fonts:main')`));cases.push('existing-project-fonts-open-native-standalone-editor');
 const project=read('project.aigame.json');if(!project.capabilities.includes('ui')){project.capabilities.push('ui');await edit('project.aigame.json',JSON.stringify(project,null,2)+'\n');}
 const manifest=read('scripts/runtime.json');await open(manifest.scene);await click('button[title="添加对象"]');await wait(`!!document.querySelector('.studio-text-dialog input')`,'HUD object prompt');await set('.studio-text-dialog input','Game HUD');await evaluate(`Array.from(document.querySelectorAll('.studio-text-dialog button')).at(-1).click()`);
 await wait(`!!document.querySelector('.add-component option[value="ui:state"]')`,'HUD state component');await set('.add-component','ui:state');await delay(300);
 const sources=uiResourcesSource(manifest,read(manifest.scene),read('ui/catalog.json').font);
 for(const [path,text]of Object.entries(sources))if(path!==manifest.scene)await edit(path,text);
 await open('ui/main.json');await preview();await node('caption');
 await set('[aria-label="UI 节点文本"]','中文 English · office ffi á — authored in Studio');await button('应用节点修改',ui);await button('撤销',ui);await delay(180);await button('重做',ui);await preview();await save();
 assert.equal(read('ui/main.json').nodes.find((n:{id:string;text:string})=>n.id==='caption').text,'中文 English · office ffi á — authored in Studio');cases.push('document-session-typography-undo-redo-and-save');
 await preview();await node('collect');await set('[aria-label="UI 新样式 ID"]','ui:collect');await button('创建样式',ui);await preview();await set('[aria-label="UI 节点样式"]','ui:collect');await preview();await save();
 await preview();await node('caption');await set('[aria-label="UI 组件导出路径"]','ui/components/caption.ui-component.json');await button('选中子树另存为组件',ui);
 await wait(`!!document.querySelector('[aria-label="UI 组件文件"] option[value="ui/components/caption.ui-component.json"]')`,'component file');await set('[aria-label="UI 组件文件"]','ui/components/caption.ui-component.json');await button('校验组件与依赖',ui);await wait(`document.querySelector('.native-ui-editor-components output')?.textContent.includes('已校验')`,'component native admission');await set('[aria-label="UI 组件实例名"]','echo');await set('[aria-label="UI 组件父节点"]','panel');await button('引入当前草稿',ui);await preview();
 await node('echo/caption');await set('[aria-label="UI 节点偏移"]','20, 360, -20, 430');await button('应用节点修改',ui);await preview();await save();cases.push('hierarchy-shared-style-component-extraction-reuse-and-native-resource-check');
 await preview();await button('编辑字体与绑定',ui);await wait(`document.querySelector('.document-tab.active .document-tab-select')?.getAttribute('title')==='ui/catalog.json'`,'catalog entry');
 const catalog=read('ui/catalog.json');catalog.font.fonts[0].variations.wght=600;catalog.font.language='en';await edit('ui/catalog.json',JSON.stringify(catalog,null,2)+'\n');await open('ui/main.json');await preview();assert(await evaluate<boolean>(`document.querySelector('[aria-label="项目 UI 资源与绑定"]')?.textContent.includes('动作 1 · 状态 1')`));cases.push('project-catalog-font-variation-action-state-bindings-save-and-reopen');
 await node('caption');await set('[aria-label="UI 节点文本"]','Unsaved draft survives conflict');await button('应用节点修改',ui);
 const external=read('ui/main.json');external.nodes.find((n:{id:string;text:string})=>n.id==='caption').text='中文 English · office ffi á — external revision';writeFileSync(join(root,'ui/main.json'),JSON.stringify(external,null,2)+'\n');
 await wait(`!!document.querySelector('.external-conflict-banner')`,'external conflict');assert(await evaluate<boolean>(`document.querySelector('[aria-label="UI 节点文本"]')?.value==='Unsaved draft survives conflict'`));await click('.external-conflict-banner button');await wait(`!document.querySelector('.external-conflict-banner')`,'reload external');await preview();cases.push('external-conflict-preserves-draft-explicit-reload-and-preview-replacement');
 writeFileSync(join(output,'authoring.png'),(await window.webContents.capturePage()).toPNG());
 if(!window.webContents.debugger.isAttached())window.webContents.debugger.attach('1.3');
 try{await window.webContents.debugger.sendCommand('Emulation.setDeviceMetricsOverride',{width:960,height:640,deviceScaleFactor:1.5,mobile:false});await delay(400);await set('[aria-label="UI 预览尺寸"]','640x360');await preview();await delay(800);await wait(`document.querySelector('.native-ui-editor-toolbar output')?.textContent==='原生预览已就绪' && !document.querySelector('.native-ui-editor-toolbar button')?.disabled`,'settled scaled preview',90000);writeFileSync(join(output,'authoring-960-150.png'),(await window.webContents.capturePage()).toPNG());const bounds=await evaluate<{x:number;right:number;y:number;bottom:number}>(`(()=>{const r=document.querySelector('[aria-label="项目 UI 资源与绑定"] button').getBoundingClientRect();return{x:r.x,right:r.right,y:r.y,bottom:r.bottom};})()`);assert(bounds.x>=0&&bounds.right<=960&&bounds.y>=0&&bounds.bottom<=640);
 }finally{await window.webContents.debugger.sendCommand('Emulation.clearDeviceMetricsOverride');window.webContents.debugger.detach();}
 await button('关闭预览',ui);await menu('文件','关闭项目');await wait(`!!document.querySelector('.create-form')`,'closed project');await button('打开与最近项目');await evaluate(`Array.from(document.querySelectorAll('button')).find(b=>b.textContent.includes(${JSON.stringify(root)})||b.title===${JSON.stringify(root)}).click()`);await wait(`!!document.querySelector('.main-menu')`,'reopened');await open('ui/main.json');await preview();cases.push('responsive-native-layout-150-percent-and-project-reopen');
 await click('.titlebar-run button[title="运行游戏"]');await wait(`document.querySelector('.titlebar-run button[title="暂停"]')?.disabled===false`,'ordinary native game',120000);await delay(1800);writeFileSync(join(output,'running.png'),(await window.webContents.capturePage()).toPNG());await click('.titlebar-run button[title="停止"]');await wait(`document.querySelector('.titlebar-run button[title="停止"]')?.disabled===true`,'ordinary stop');
 const reports=readdirSync(join(output,'observation')).filter(p=>p.endsWith('.json'));assert.equal(reports.length,1);const report=JSON.parse(readFileSync(join(output,'observation',reports[0]!),'utf8'));assert.equal(report.failure,null);assert(report.framesPresented>0);assert(Object.values(report.retirement).every(Boolean));assert.equal(report.nativeUiRetirement.before.retained.find((n:{id:string;text:string})=>n.id==='hud').text,'Collected 0');
 cases.push('ordinary-Studio-launch-HUD-projection-and-clean-retirement');
 writeFileSync(join(output,'electron-result.json'),JSON.stringify({status:'PASS',root,cases,sourceFiles:Object.keys(sources),scope:'Existing imported fonts; actual UI source/editor, catalog, components, DocumentSession, native preview and ordinary Studio. Input button-to-game update is separately verified from this saved source. Performance/devices independent.'},null,2));
}
