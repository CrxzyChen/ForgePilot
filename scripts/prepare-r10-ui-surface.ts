import { build } from 'esbuild';
import { createHash } from 'node:crypto';
import {
  mkdirSync,
  mkdtempSync,
  writeFileSync,
  readFileSync,
  copyFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
const inputMode = process.argv.includes('--input');
const base = resolve(
  inputMode ? 'artifacts/r10-ui-dom-input-v1' : 'artifacts/r10-ui-surface-v1',
);
mkdirSync(base, { recursive: true });
const out = mkdtempSync(join(base, 'run-'));
const surface = resolve('studio/electron/renderer/native-ui-surface.ts');
const client = resolve('studio/runtime-host/native-ui-host.ts');
const spec = JSON.parse(
  readFileSync('docs/testing/R10-UI-SURFACE-v1.json', 'utf8'),
);
const files = [
  'studio/electron/renderer/native-ui-view.ts',
  'studio/electron/renderer/native-ui-viewport.ts',
  'docs/testing/R10-UI-VIEWPORT-v1.json',
  'docs/testing/R10-UI-WHEEL-v1.json',
  'docs/testing/R10-UI-KEYBOARD-REVEAL-v1.json',
  'docs/testing/R10-UI-HIDDEN-PAINT-v1.json',
  'docs/testing/R10-UI-SCROLL-SURFACE-v1.json',
  'tests/fixtures/r10-ui-source/list.ui.json',
  'docs/testing/R10-UI-VIEW-v1.json',
  'docs/testing/R10-UI-RESIZE-PROJECTION-v1.json',
  'tests/fixtures/r10-ui-source/menu.ui.json',
  'docs/testing/R10-UI-SOURCE-SURFACE-v1.json',
  surface,
  'studio/electron/renderer/native-ui-input.ts',
  'docs/testing/R10-UI-DOM-INPUT-v1.json',
  client,
  'studio/compiler/native-ui-source.ts',
  'studio/compiler/project-path.ts',
  'studio/contracts/native-ui-protocol.ts',
  'studio/runtime-host/adapters/native-ui-client.ts',
  'studio/runtime-host/adapters/native-runtime-client.ts',
  'studio/compiler/native-prepared-request.ts',
  'studio/runtime-host/adapters/native-reply-scan.ts',
  'studio/runtime-host/native-json-number.ts',
  'studio/electron/renderer/native-ui-surface.css',
  'docs/testing/R10-UI-SURFACE-v1.json',
  'scripts/prepare-r10-ui-surface.ts',
  'scripts/check-r10-ui-surface.py',
  'target/debug/ui-runtime.exe',
];
const digest = (p: string) =>
  createHash('sha256').update(readFileSync(p)).digest('hex');
writeFileSync(
  join(out, 'inputs.json'),
  JSON.stringify(
    Object.fromEntries(files.map((p) => [resolve(p), digest(p)])),
    null,
    2,
  ),
);
writeFileSync(
  join(out, 'preload.cjs'),
  "const {contextBridge,ipcRenderer}=require('electron');contextBridge.exposeInMainWorld('uiInputBridge',{route:event=>ipcRenderer.invoke('ui-test-input',event),snapshot:()=>ipcRenderer.invoke('ui-test-snapshot'),change:()=>ipcRenderer.invoke('ui-test-change'),resize:size=>ipcRenderer.invoke('ui-test-resize',size),scroll:(id,offset)=>ipcRenderer.invoke('ui-test-scroll',id,offset),close:()=>ipcRenderer.invoke('ui-test-close'),failed:()=>ipcRenderer.send('ui-test-stop')});",
);
copyFileSync(
  'studio/electron/renderer/native-ui-surface.css',
  join(out, 'surface.css'),
);
mkdirSync(join(out, 'project'), { recursive: true });
copyFileSync(
  'tests/fixtures/r10-ui-source/list.ui.json',
  join(out, 'project/list.ui.json'),
);
copyFileSync(
  'tests/fixtures/r10-ui-source/menu.ui.json',
  join(out, 'project/menu.ui.json'),
);
writeFileSync(
  join(out, 'index.html'),
  '<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="surface.css"><style>body{margin:0;background:#0c151d}#ui{width:100vw;height:100vh}</style><div id="ui" class="native-ui-surface"></div><script src="renderer.js"></script>',
);
await build({
  stdin: {
    contents: `import {NativeUiSurface} from ${JSON.stringify(surface)};
import {NativeUiInputBinding} from ${JSON.stringify(resolve('studio/electron/renderer/native-ui-input.ts'))};
import {NativeUiView} from ${JSON.stringify(resolve('studio/electron/renderer/native-ui-view.ts'))};
import {NativeUiViewport} from ${JSON.stringify(resolve('studio/electron/renderer/native-ui-viewport.ts'))};
let binding,events=[],resets=0,errors=[],listView,listEvents=[],listIdentities;
const root=document.getElementById('ui'); const ui=new NativeUiSurface(root); let old;
globalThis.uiTest={
 async listStart(){listEvents=[];listView=new NativeUiView(root,{snapshot:()=>globalThis.uiInputBridge.snapshot(),input:event=>globalThis.uiInputBridge.route(event),resize:size=>globalThis.uiInputBridge.resize(size),scroll:(id,offset)=>globalThis.uiInputBridge.scroll(id,offset),close:()=>globalThis.uiInputBridge.close()},{deliver:(event,reply)=>listEvents.push({event,reply}),resetGameInput:()=>{},failed:error=>{throw error;}});await listView.start();listIdentities=[...root.children];return listView.work;},
 listWait(n){return new Promise((resolve,reject)=>{const start=performance.now();const timer=setInterval(()=>{if(performance.now()-start>5000){clearInterval(timer);reject(Error('list input timeout'));}else if(listEvents.length===n){clearInterval(timer);resolve({events:listEvents,work:listView.work});}},10);});},
 async listScroll(offset){await listView.scroll('list:root',offset);return {work:listView.work,same:[...root.children].every((e,i)=>e===listIdentities[i])};},
 async listStop(){await listView.dispose();return listView.work;},
 listPatch(nodes){listView.patch(nodes);return listView.work;},
 listRow(id){const e=[...root.children].find(e=>e.dataset.uiId===id);return {text:e.textContent,visibility:e.style.visibility,hidden:e.getAttribute('aria-hidden'),disabled:e.getAttribute('aria-disabled'),work:listView.work};},
 async viewChecks(){
 const until=condition=>new Promise((resolve,reject)=>{const start=performance.now();const t=setInterval(()=>{if(condition()){clearInterval(t);resolve();}else if(performance.now()-start>5000){clearInterval(t);reject(Error('view condition timeout'));}},10);});
 const check=(value,message)=>{if(!value)throw Error(message);};
 const element=document.createElement('div');document.body.append(element);
 let closes=0,resets=0;const events=[],errors=[];
 const hooks={deliver:(event,reply)=>events.push({event,reply}),resetGameInput:()=>resets++,failed:e=>errors.push(String(e))};
 const view=new NativeUiView(element,{snapshot:()=>globalThis.uiInputBridge.snapshot(),input:e=>globalThis.uiInputBridge.route(e),resize:size=>globalThis.uiInputBridge.resize(size),scroll:(id,offset)=>globalThis.uiInputBridge.scroll(id,offset),close:()=>{closes++;return globalThis.uiInputBridge.close();}},hooks);
 await view.start();check(element.children.length===4,'view initial nodes');const first=element.firstChild;
 const initial=await globalThis.uiInputBridge.snapshot();const delta=await globalThis.uiInputBridge.change();view.patch(delta.nodes);check(element.firstChild===first,'view unrelated identity');check(element.children[2].textContent==='视图更新'&&view.work.surface.updated===1,'view native delta');
 const identities=[...element.children];await view.resize([innerWidth+160,innerHeight+100]);check([...element.children].every((e,i)=>e===identities[i]),'layout identity');check(element.children[0].offsetWidth===innerWidth,'layout width');const layoutWork=view.work.surface.updated;await view.resize([innerWidth+160,innerHeight+100]);check(view.work.surface.updated===layoutWork,'no-op layout');
 for(const [type,key] of [['keydown','Tab'],['keyup','Tab'],['keydown','Enter'],['keyup','Enter']])element.dispatchEvent(new KeyboardEvent(type,{key,bubbles:true}));
 await new Promise((resolve,reject)=>{const start=performance.now();const timer=setInterval(()=>{if(errors.length||performance.now()-start>5000){clearInterval(timer);reject(Error('view input failed '+errors));}else if(events.length===4){clearInterval(timer);resolve();}},10);});
 check(events.filter(e=>e.reply.routed.activated==='menu:start').length===1,'view activation');check(element.querySelector('[data-ui-focused]')?.dataset.uiId==='menu:start','view focus');await view.resize([innerWidth,innerHeight]);check(element.querySelector('[data-ui-focused]')?.dataset.uiId==='menu:start','resize keeps focus');check([...element.children].every((e,i)=>e===identities[i]),'second layout identity');
 element.style.cssText='position:fixed;left:0;top:0;width:'+innerWidth+'px;height:'+innerHeight+'px';view.observeViewport();await until(()=>view.work.viewport.observed>0&&!view.work.viewport.active);element.style.width=(innerWidth+100)+'px';element.style.height=(innerHeight+50)+'px';await until(()=>element.children[0].offsetWidth===innerWidth-60&&!view.work.viewport.active);check([...element.children].every((e,i)=>e===identities[i]),'observed layout identity');const observedRequests=view.work.viewport.dispatched;const seen=view.work.viewport.observed;element.style.display='none';await until(()=>view.work.viewport.observed>seen);check(view.work.viewport.dispatched===observedRequests,'hidden no native resize');element.style.display='block';await until(()=>view.work.viewport.observed>seen+1&&!view.work.viewport.active);check(view.work.viewport.dispatched===observedRequests,'restored same size no native resize');
 const closing=view.dispose();check(element.children.length===0,'view synchronous clear');check(closing===view.dispose(),'view shared close');await closing;check(closes===1,'view close once');
 element.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter'}));check(view.work.input.accepted===4,'view listener removed');
 let resolveSnapshot;let lateCloses=0;const late=new NativeUiView(element,{snapshot:()=>new Promise(resolve=>resolveSnapshot=resolve),scroll:async()=>({changed:false}),resize:async()=>({changed:false}),input:async()=>{throw Error('late input');},close:async()=>{lateCloses++;}},hooks);
 const starting=late.start().then(()=>false,()=>true);await late.dispose();resolveSnapshot(initial);check(await starting,'late start rejected');check(element.children.length===0&&lateCloses===1,'late source did not revive');
 let failedCloses=0;const failed=new NativeUiView(element,{snapshot:async()=>{throw Error('snapshot failed');},scroll:async()=>({changed:false}),resize:async()=>({changed:false}),input:async()=>{throw Error('failed input');},close:async()=>{failedCloses++;}},hooks);
 check(await failed.start().then(()=>false,()=>true),'failed start rejected');check(failedCloses===1&&element.children.length===0,'failed start cleanup');element.remove();
 let reentrantCloses=0,reentered;const reentrant=new NativeUiView(element,{snapshot:async()=>initial,scroll:async()=>({changed:false}),resize:async()=>({changed:false}),input:async()=>{throw Error('unused');},close:async()=>{reentrantCloses++;}},{...hooks,resetGameInput:()=>{reentered=reentrant.dispose();throw Error('cleanup failed');}});
 await reentrant.start();const reentrantClosing=reentrant.dispose();check(reentrantClosing===reentered,'reentrant close promise');check(await reentrantClosing.then(()=>false,()=>true),'cleanup error reported');check(reentrantCloses===1&&element.children.length===0,'cleanup error still closes');
 let resolveLayout,resizeCloses=0;const resizing=new NativeUiView(element,{snapshot:async()=>initial,resize:()=>new Promise(resolve=>resolveLayout=resolve),input:async()=>{throw Error('unused');},close:async()=>{resizeCloses++;}},hooks);await resizing.start();const resizePending=resizing.resize([500,300]).then(()=>false,()=>true);await resizing.dispose();resolveLayout({changed:true,nodes:initial.nodes,focus:null});check(await resizePending,'late resize rejected');check(resizeCloses===1&&element.children.length===0,'late layout did not revive');
 const queueRoot=document.createElement('div');queueRoot.style.cssText='position:fixed;width:300px;height:200px';document.body.append(queueRoot);const calls=[],releases=[],viewportErrors=[];const watcher=new NativeUiViewport(queueRoot,size=>{calls.push(size);return new Promise(resolve=>releases.push(resolve));},error=>viewportErrors.push(String(error)));await until(()=>calls.length===1);queueRoot.style.width='400px';queueRoot.style.height='300px';await until(()=>watcher.work.observed===2);queueRoot.style.width='500px';queueRoot.style.height='400px';await until(()=>watcher.work.observed===3);check(watcher.work.dispatched===1&&watcher.work.pending===1&&watcher.work.coalesced===1,'bounded viewport coalescing');releases.shift()();await until(()=>calls.length===2);check(JSON.stringify(calls)===JSON.stringify([[300,200],[500,400]]),'only latest size dispatched');queueRoot.style.width='600px';await until(()=>watcher.work.observed===4);watcher.dispose();releases.shift()();await until(()=>watcher.work.active===0);queueRoot.style.width='700px';await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));check(calls.length===2&&watcher.work.pending===0&&viewportErrors.length===0,'viewport disconnect');queueRoot.remove();
 return {viewport:watcher.work,viewportCalls:calls,resizeCloses,work:view.work,closes,lateCloses,failedCloses,reentrantCloses,resets,events,errors};
 },
 layoutReject(nodes){const before=root.innerHTML;try{ui.layout(nodes);return false;}catch{return root.innerHTML===before;}},
 bindInput(){binding=new NativeUiInputBinding(root,{route:event=>globalThis.uiInputBridge.route(event),deliver:(event,reply)=>{events.push({event,reply});ui.setFocus(reply.focus);},resetGameInput:()=>resets++,failed:error=>{errors.push(String(error));globalThis.uiInputBridge.failed();}});root.focus();},
 inputState(){return {work:binding.work,events,resets,errors,focused:[...root.querySelectorAll('[data-ui-focused]')].map(e=>e.dataset.uiId)};},
 waitInput(n){return new Promise((resolve,reject)=>{const start=performance.now();const timer=setInterval(()=>{if(errors.length || performance.now()-start>5000){clearInterval(timer);reject(Error(JSON.stringify({errors,work:binding.work,n})));}else if(binding.work.completed>=n){clearInterval(timer);resolve(this.inputState());}},10);});},
 stopInput(){binding.dispose();return this.inputState();},
 cancelHeld(){window.dispatchEvent(new Event('blur'));},
 overload(){let failed=0;const b=new NativeUiInputBinding(root,{route:()=>new Promise(()=>{}),deliver:()=>{throw Error('unexpected delivery');},resetGameInput:()=>{},failed:()=>failed++});for(let i=0;i<65;i++)root.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}));b.dispose();return {work:b.work,failed};},
 replace(nodes){ui.replace(nodes);old=root.children[0];},
 patch(nodes){ui.patch(nodes);},
 inspect(){return {work:ui.work,firstSame:old===root.children[0],nodes:[...root.children].map(e=>({id:e.dataset.uiId,text:e.textContent,rect:{x:e.offsetLeft,y:e.offsetTop,width:e.offsetWidth,height:e.offsetHeight},clip:e.style.clipPath})),htmlNodes:root.querySelectorAll('img,script').length,dpi:devicePixelRatio,width:innerWidth,height:innerHeight};},
 reject(nodes){const before=root.innerHTML;try{ui.patch(nodes);return false;}catch{return before===root.innerHTML;}},
 dispose(){ui.dispose();return ui.work;}
};`,
    resolveDir: process.cwd(),
    loader: 'js',
  },
  bundle: true,
  platform: 'browser',
  outfile: join(out, 'renderer.js'),
  logLevel: 'error',
});
await build({
  stdin: {
    contents: `
const {app,BrowserWindow,ipcMain}=require('electron');const fs=require('node:fs');const path=require('node:path');const assert=require('node:assert/strict');
const {NativeUiHost}=require(${JSON.stringify(client)});
const out=${JSON.stringify(out)},exe=${JSON.stringify(resolve('target/debug/ui-runtime.exe'))};
app.setPath('userData',path.join(out,'user-data'));app.on('window-all-closed',()=>{});
let timeout=setTimeout(()=>app.exit(2),45000);
app.whenReady().then(async()=>{const rounds=[];try{for(const [width,height] of ${JSON.stringify(spec.sizes)}){
 const opened=await NativeUiHost.openSource({executable:exe,projectRoot:path.join(out,'project')},'menu.ui.json',[width,height]);let client=opened.host;const initialPid=client.pid;const window=new BrowserWindow({show:false,frame:false,width,height,useContentSize:true,webPreferences:{contextIsolation:true,nodeIntegration:false,preload:path.join(out,'preload.cjs')}});
 const evaluate=code=>window.webContents.executeJavaScript(code);
 ipcMain.handle('ui-test-input',(event,input)=>{assert.equal(event.sender.id,window.webContents.id);return client.input(input);});
 ipcMain.handle('ui-test-snapshot',event=>{assert.equal(event.sender.id,window.webContents.id);return client.snapshot();});
 ipcMain.handle('ui-test-change',async event=>{assert.equal(event.sender.id,window.webContents.id);await client.patch('menu:start',{text:'视图更新'});return client.observe(['menu:start']);});
 ipcMain.handle('ui-test-resize',(event,size)=>{assert.equal(event.sender.id,window.webContents.id);return client.resizeSnapshot(size);});
 ipcMain.handle('ui-test-scroll',(event,id,offset)=>{assert.equal(event.sender.id,window.webContents.id);return client.scrollSnapshot(id,offset);});
 ipcMain.handle('ui-test-close',event=>{assert.equal(event.sender.id,window.webContents.id);return client.dispose();});
 ipcMain.once('ui-test-stop',()=>{void client.dispose();});
 try{window.setContentSize(width,height);await window.loadFile(path.join(out,'index.html'));
 const sourceBytes=fs.readFileSync(path.join(out,'project/menu.ui.json'));assert.equal(opened.source.sha256,require('node:crypto').createHash('sha256').update(sourceBytes).digest('hex'));assert.equal(opened.source.bytes,sourceBytes.length);
 const initial=await client.snapshot();await evaluate('uiTest.replace('+JSON.stringify(initial.nodes)+')');
 let before=await evaluate('uiTest.inspect()');fs.writeFileSync(path.join(out,'geometry-'+width+'.json'),JSON.stringify({before,bounds:window.getBounds(),content:window.getContentBounds()}));assert.equal(before.width,width);assert.equal(before.height,height);assert.equal(before.work.created,4);
 assert.deepEqual(before.nodes[2].rect,{x:120,y:180,width:280,height:60});assert.equal(before.nodes[3].clip,'inset(0px 80px 0px 0px)');
 assert.equal(before.nodes[1].text,'原生界面 · 中文菜单');assert.equal(before.nodes[2].text,'开始游戏');
 await client.patch('menu:start',{text:'继续游戏'});const changed=await client.observe(['menu:start']);
 await evaluate('uiTest.patch('+JSON.stringify(changed.nodes)+')');const after=await evaluate('uiTest.inspect()');assert.equal(after.firstSame,true);assert.equal(after.work.created,4);assert.equal(after.work.updated,1);assert.equal(after.nodes[2].text,'继续游戏');
 assert.equal(await evaluate('uiTest.reject('+JSON.stringify([changed.nodes[0],changed.nodes[0]])+')'),true);
 assert.equal(await evaluate('uiTest.reject('+JSON.stringify([{...changed.nodes[0],id:'unknown'}])+')'),true);
 assert.equal(await evaluate('uiTest.layoutReject('+JSON.stringify([...initial.nodes].reverse())+')'),true);assert.equal(await evaluate('uiTest.layoutReject('+JSON.stringify(initial.nodes.map((n,i)=>i===3?{...n,bounds:{...n.bounds,width:-1}}:n))+')'),true);
 const literal={...changed.nodes[0],text:'<img src=x onerror=alert(1)>'};await evaluate('uiTest.patch('+JSON.stringify([literal])+')');assert.equal((await evaluate('uiTest.inspect()')).htmlNodes,0);
 await evaluate('uiTest.patch('+JSON.stringify(changed.nodes)+')');
 await evaluate('document.fonts.ready.then(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))))');
 let inputResult=null;
 if(${inputMode}){await evaluate('uiTest.bindInput()');window.webContents.focus();
 const send=event=>window.webContents.sendInputEvent(event);
 send({type:'mouseDown',x:130,y:190,button:'left',clickCount:1});send({type:'mouseUp',x:130,y:190,button:'left',clickCount:1});
 let state=await evaluate('uiTest.waitInput(2)');assert.equal(state.events.filter(e=>e.reply.routed.activated==='menu:start').length,1);
 send({type:'mouseDown',x:10,y:10,button:'left',clickCount:1});send({type:'mouseUp',x:10,y:10,button:'left',clickCount:1});await evaluate('uiTest.waitInput(4)');
 send({type:'keyDown',keyCode:'Tab'});send({type:'keyUp',keyCode:'Tab'});state=await evaluate('uiTest.waitInput(6)');assert.deepEqual(state.focused,['menu:start']);await evaluate('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))');fs.writeFileSync(path.join(out,width+'-focus.png'),(await window.webContents.capturePage()).toPNG());
 send({type:'keyDown',keyCode:'Enter'});send({type:'keyDown',keyCode:'Enter',isAutoRepeat:true});send({type:'keyUp',keyCode:'Enter'});state=await evaluate('uiTest.waitInput(9)');assert.equal(state.events.filter(e=>e.reply.routed.activated==='menu:start').length,2);
 send({type:'keyDown',keyCode:'Space'});await evaluate('uiTest.waitInput(10)');await evaluate('uiTest.cancelHeld()');await evaluate('uiTest.waitInput(11)');send({type:'keyUp',keyCode:'Space'});state=await evaluate('uiTest.waitInput(12)');assert.equal(state.events.filter(e=>e.reply.routed.activated).length,2);assert.equal(state.work.consumed,8);assert.equal(state.errors.length,0);
 assert.deepEqual(state.events.filter(e=>e.event.type.startsWith('pointer')&&!e.reply.routed.consumed).map(e=>e.event.type),['pointer_down','pointer_up']);
 inputResult=await evaluate('uiTest.stopInput()');send({type:'keyDown',keyCode:'Enter'});send({type:'keyUp',keyCode:'Enter'});assert.equal((await evaluate('uiTest.inputState()')).work.accepted,12);
 const overload=await evaluate('uiTest.overload()');assert.equal(overload.failed,1);assert.equal(overload.work.accepted,64);assert.equal(overload.work.canceled,64);assert.equal(overload.work.rejected,1);assert.equal(overload.work.pending,0);inputResult.overload=overload;
 }
 fs.writeFileSync(path.join(out,width+'x'+height+'.png'),(await window.webContents.capturePage()).toPNG());
 const disposed=await evaluate('uiTest.dispose()');assert.equal(disposed.residentNodes,0);const viewResult=await evaluate('uiTest.viewChecks()');
 const listOpened=await NativeUiHost.openSource({executable:exe,projectRoot:path.join(out,'project')},'list.ui.json',[width,height]);client=listOpened.host;
 assert.equal(listOpened.source.sha256,require('node:crypto').createHash('sha256').update(fs.readFileSync(path.join(out,'project/list.ui.json'))).digest('hex'));
 const listStart=await evaluate('uiTest.listStart()');assert.equal(listStart.surface.created,101);
 const click=(x,y)=>{window.webContents.sendInputEvent({type:'mouseDown',x,y,button:'left',clickCount:1});window.webContents.sendInputEvent({type:'mouseUp',x,y,button:'left',clickCount:1});};
 click(60,60);let listState=await evaluate('uiTest.listWait(2)');assert.equal(listState.events[1].reply.routed.activated,'row:0');
 const last=await evaluate('uiTest.listScroll(99999)');assert.equal(last.same,true);assert.equal(last.work.surface.created,101);
 assert.equal(last.work.surface.updated,10);assert.equal(last.work.surface.deferred,90);
 click(60,220);listState=await evaluate('uiTest.listWait(4)');assert.equal(listState.events[3].reply.routed.activated,'row:99');
 await evaluate('document.fonts.ready.then(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))))');fs.writeFileSync(path.join(out,width+'-list-end.png'),(await window.webContents.capturePage()).toPNG());
 const requestCount=client.work.dispatchedRequests;const repeated=await evaluate('uiTest.listScroll(3800)');assert.equal(client.work.dispatchedRequests-requestCount,1);assert.equal(repeated.work.surface.updated,last.work.surface.updated);
 assert.equal((await evaluate('uiTest.listScroll(0)')).same,true);click(60,60);listState=await evaluate('uiTest.listWait(6)');assert.equal(listState.events[5].reply.routed.activated,'row:0');
 const wheel=(x,y,deltaY)=>window.webContents.sendInputEvent({type:'mouseWheel',x,y,deltaX:0,deltaY,canScroll:true});
 wheel(60,60,-4000);listState=await evaluate('uiTest.listWait(7)');assert.equal(listState.events[6].event.type,'wheel');assert.equal(listState.events[6].reply.layout.length,101);
 click(60,220);listState=await evaluate('uiTest.listWait(9)');assert.equal(listState.events[8].reply.routed.activated,'row:99');
 await evaluate('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))');fs.writeFileSync(path.join(out,width+'-wheel-end.png'),(await window.webContents.capturePage()).toPNG());
 const wheelRequests=client.work.dispatchedRequests;wheel(60,60,-4000);listState=await evaluate('uiTest.listWait(10)');assert.equal(client.work.dispatchedRequests-wheelRequests,1);assert.equal(listState.events[9].reply.layout,undefined);assert.equal(listState.events[9].reply.routed.consumed,true);
 wheel(600,300,-40);listState=await evaluate('uiTest.listWait(11)');assert.equal(listState.events[10].reply.routed.consumed,false);
 wheel(60,60,4000);await evaluate('uiTest.listWait(12)');click(60,60);listState=await evaluate('uiTest.listWait(14)');assert.equal(listState.events[13].reply.routed.activated,'row:0');
 window.webContents.sendInputEvent({type:'keyDown',keyCode:'Tab',modifiers:['shift']});window.webContents.sendInputEvent({type:'keyUp',keyCode:'Tab',modifiers:['shift']});listState=await evaluate('uiTest.listWait(16)');assert.equal(listState.events[14].reply.focus,'row:99');assert.equal(listState.events[14].reply.layout.length,101);
 await evaluate('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))');fs.writeFileSync(path.join(out,width+'-keyboard-end.png'),(await window.webContents.capturePage()).toPNG());
 window.webContents.sendInputEvent({type:'keyDown',keyCode:'Enter'});window.webContents.sendInputEvent({type:'keyUp',keyCode:'Enter'});listState=await evaluate('uiTest.listWait(18)');assert.equal(listState.events[17].reply.routed.activated,'row:99');
 window.webContents.sendInputEvent({type:'keyDown',keyCode:'Tab'});window.webContents.sendInputEvent({type:'keyUp',keyCode:'Tab'});listState=await evaluate('uiTest.listWait(20)');assert.equal(listState.events[18].reply.focus,'row:0');assert.equal(listState.events[18].reply.layout.length,101);
 const hiddenBefore=await evaluate('uiTest.listRow("row:50")');assert.equal(hiddenBefore.visibility,'hidden');assert.equal(hiddenBefore.hidden,'true');
 await client.patch('row:50',{text:'延后更新 051',enabled:false});const hiddenDelta=await client.observe(['row:50']);await evaluate('uiTest.listPatch('+JSON.stringify(hiddenDelta.nodes)+')');const hiddenAfter=await evaluate('uiTest.listRow("row:50")');assert.equal(hiddenAfter.work.surface.updated,hiddenBefore.work.surface.updated);assert.equal(hiddenAfter.work.surface.deferred,hiddenBefore.work.surface.deferred+1);assert.equal(hiddenAfter.text,hiddenBefore.text);
 await evaluate('uiTest.listScroll(2000)');const revealed=await evaluate('uiTest.listRow("row:50")');assert.equal(revealed.text,'延后更新 051');assert.equal(revealed.visibility,'visible');assert.equal(revealed.hidden,'false');assert.equal(revealed.disabled,'true');
 const listStopped=await evaluate('uiTest.listStop()');assert.equal(listStopped.surface.residentNodes,0);assert.equal(client.residency.childProcesses,0);
 rounds.push({width,height,before,after,disposed,inputResult,viewResult,list:{source:listOpened.source,pid:client.pid,last,hiddenBefore,hiddenAfter,revealed,stopped:listStopped,state:listState},pid:initialPid,source:opened.source});
 }finally{ipcMain.removeHandler('ui-test-input');ipcMain.removeHandler('ui-test-snapshot');ipcMain.removeHandler('ui-test-change');ipcMain.removeHandler('ui-test-resize');ipcMain.removeHandler('ui-test-scroll');ipcMain.removeHandler('ui-test-close');ipcMain.removeAllListeners('ui-test-stop');window.destroy();await client.dispose();assert.equal(client.residency.childProcesses,0);}
}fs.writeFileSync(path.join(out,'capture.json'),JSON.stringify({status:'PASS',rounds},null,2));clearTimeout(timeout);app.exit(0);
}catch(error){fs.writeFileSync(path.join(out,'capture.json'),JSON.stringify({status:'FAIL',rounds,error:String(error.stack)}));clearTimeout(timeout);app.exit(1);}});`,
    resolveDir: process.cwd(),
    loader: 'js',
  },
  bundle: true,
  platform: 'node',
  format: 'cjs',
  external: ['electron'],
  outfile: join(out, 'main.cjs'),
  logLevel: 'error',
});
writeFileSync(
  join(out, 'generated.json'),
  JSON.stringify(
    Object.fromEntries(
      [
        'index.html',
        'surface.css',
        'renderer.js',
        'main.cjs',
        'preload.cjs',
        'project/menu.ui.json',
        'project/list.ui.json',
      ].map((p) => [join(out, p), digest(join(out, p))]),
    ),
    null,
    2,
  ),
);
console.log(JSON.stringify({ out }));
