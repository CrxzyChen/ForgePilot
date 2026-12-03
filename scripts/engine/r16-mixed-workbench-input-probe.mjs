import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { app, ipcMain } from 'electron';
import { execFile } from 'node:child_process';

const {out, root, appRoot, dpi} = __CONFIG__;
process.env.AIGAME_STUDIO_ROOT=appRoot;
process.env.AIGAME_STUDIO_USER_DATA=out+'/user-data';
process.env.AIGAME_STUDIO_UI2_GATE_PROJECT=root;
delete process.env.AIGAME_STUDIO_OPEN_PROJECT;
app.commandLine.appendSwitch('force-device-scale-factor','1');
let win, started=false, phase='startup', serial=0, counter=0;
const report={status:'FAIL',qualification:'NOT_RUN',dpi,cases:[],inputs:[],gameplay:[],resizes:[],sends:[],errors:[]};
const write=(name,value)=>writeFileSync(out+'/'+name+'.json',JSON.stringify(value,null,2));
__OBSERVER__(execFile);
const handler=ipcMain.handle.bind(ipcMain);
ipcMain.handle=(channel,listener)=>handler(channel,async(event,...args)=>{
  const native=channel==='studio:workspace:native-ui'&&args[1]==='runtime.ui.input';
  const game=channel==='studio:workspace:runtime-input';
  const resize=channel==='studio:workspace:native-ui'&&args[1]==='runtime.ui.resize';
  if(!native&&!game&&!resize)return listener(event,...args);
  const row={phase,args,startedAt:performance.now()};(native?report.inputs:resize?report.resizes:report.gameplay).push(row);
  row.reply=await listener(event,...args);row.completedAt=performance.now();return row.reply;
});
const js=code=>win.webContents.executeJavaScript(code);
const wait=async(code)=>{let value;for(let i=0;i<500;i++){value=await js(code);if(value)return value;await new Promise(r=>setTimeout(r,10));}throw Error('OBSERVATION_TIMEOUT:'+code+' last='+JSON.stringify(value));};
const frame=()=>js('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');
const resizedReply=async(size,after)=>{for(let i=0;i<500;i++){const row=report.resizes.slice(after).find(r=>r.completedAt!==undefined&&JSON.stringify(r.args[2].viewport)===JSON.stringify(size));if(row){assert(row.reply.ok,JSON.stringify(row));return row;}await new Promise(r=>setTimeout(r,10));}throw Error('NATIVE_RESIZE_RECEIPT_MISSING:'+size);};
const settle=async()=>{const tick=await js('window.traceTick');await wait('window.traceTick>='+String(tick+3));await frame();};
const state=()=>js(`(()=>{const surface=document.querySelector('[data-game-ui]'),r=surface?.getBoundingClientRect();return{ready:surface?.dataset.gameUi,dpi:devicePixelRatio,viewport:r?[r.width,r.height]:null,text:document.querySelector('[data-ui-id=row-000]')?.getAttribute('aria-label'),game:document.querySelector('[data-ui-id=row-001]')?.getAttribute('aria-label'),focus:document.querySelector('[data-ui-focused]')?.dataset.uiId??null,rows:[...document.querySelectorAll('[data-ui-id^=row-]')].map(e=>({id:e.dataset.uiId,disabled:e.getAttribute('aria-disabled'),display:getComputedStyle(e).display,rect:e.getBoundingClientRect().toJSON()})),audio:window.traceAudio(),tick:window.traceTick,errors:[...document.querySelectorAll('[role=alert],.native-game-ui-status')].map(e=>e.textContent)}})()`);
const ui=async(command,input={})=>{const r=await js(`window.aiGameStudio.workspace.nativeUi(${JSON.stringify(root)},${JSON.stringify('runtime.ui.'+command)},${JSON.stringify(input)})`);assert(r.ok,JSON.stringify(r));return r.value;};
const point=async(x,y)=>{const r=await js("document.querySelector('[data-game-ui]').getBoundingClientRect().toJSON()");return{x:Math.round((r.x+x)*dpi),y:Math.round((r.y+y)*dpi)};};
async function send(event,nativeType){
  phase='input-'+(++serial);const id=phase;report.sends.push({phase:id,event,nativeType,startedAt:performance.now()});
  win.webContents.sendInputEvent(event);
  if(nativeType){let row;for(let i=0;i<500;i++){row=report.inputs.find(r=>r.phase===id&&r.args[2]?.event.type===nativeType&&r.completedAt!==undefined);if(row)break;await new Promise(r=>setTimeout(r,10));}assert(row,'NATIVE_REPLY_MISSING:'+id);assert(row.reply.ok,JSON.stringify(row));await settle();return row;}
  await settle();return report.gameplay.filter(r=>r.phase===id);
}
const pointer=async(down,x=100,y=116)=>send({type:down?'mouseDown':'mouseUp',...await point(x,y),button:'left',clickCount:1},down?'pointer_down':'pointer_up');
const key=async(code,modifiers=[])=>{await send({type:'keyDown',keyCode:code,modifiers},'key_down');return send({type:'keyUp',keyCode:code,modifiers},'key_up');};
const gameKey=async(code,action)=>{const before=report.gameplay.length;await send({type:'keyDown',keyCode:code});await send({type:'keyUp',keyCode:code});const rows=report.gameplay.slice(before);assert.equal(rows.length,2,JSON.stringify(rows));assert(rows.every(r=>r.args[0].action===action&&r.reply.ok));return rows;};
const toolbar=async(title)=>{const p=await js(`(()=>{const e=document.querySelector('.titlebar-run button[title="${title}"]');if(!e||e.disabled)throw Error('Missing toolbar');const r=e.getBoundingClientRect();return{x:r.x+r.width/2,y:r.y+r.height/2}})()`);for(const type of ['mouseDown','mouseUp'])win.webContents.sendInputEvent({type,x:Math.round(p.x*dpi),y:Math.round(p.y*dpi),button:'left',clickCount:1});};
const screenshot=async(name)=>{const r=await js("document.querySelector('[data-game-ui]').getBoundingClientRect().toJSON()");const png=(await win.webContents.capturePage({x:Math.round(r.x*dpi),y:Math.round(r.y*dpi),width:Math.round(r.width*dpi),height:Math.round(r.height*dpi)})).toPNG();writeFileSync(out+'/'+name+'.png',png);return{width:png.readUInt32BE(16),height:png.readUInt32BE(20)};};
const pass=async(id,details={})=>{const snapshot=await state();assert.deepEqual(snapshot.errors,[]);assert.equal(snapshot.audio.liveCursors,32);assert.equal(snapshot.audio.starts,32);assert.equal(snapshot.audio.decodes,4);report.cases.push({id,status:'PASS',...details,snapshot});write('partial',report);};
const assertCounter=async()=>{await wait("document.querySelector('[data-ui-id=row-000]')?.getAttribute('aria-label')==='触发"+counter+"'");};
const clickCheck=async(x,y,expected,game)=>{const before=report.gameplay.length;await pointer(true,x,y);const reply=await pointer(false,x,y);assert.equal(reply.reply.value.routed.activated,expected);if(expected)counter++;await assertCounter();const forwarded=report.gameplay.slice(before);assert.equal(forwarded.length,game?1:0,JSON.stringify(forwarded));if(game)assert.equal(forwarded[0].args[0].action,'game:click');return{point:[x,y],expected,game,reply};};
let offset=0;
async function scroll(target){
  const delta=target-offset;if(delta){const reply=await send({type:'mouseWheel',...await point(360,200),deltaX:0,deltaY:-delta*dpi,canScroll:true},'wheel');assert.equal(reply.args[2].event.delta,delta);}
  offset=Math.max(0,Math.min(4320,target));const first=Math.floor(offset/24),last=Math.ceil((offset+480)/24)-1;
  await wait(`document.querySelectorAll('[data-ui-id^=row-]').length===${last-first+1}&&document.querySelector('[data-ui-id="row-${String(first).padStart(3,'0')}"]')!==null`);
  const s=await state();assert.equal(s.rows[0].id,'row-'+String(first).padStart(3,'0'));assert.equal(s.rows.at(-1).id,'row-'+String(last).padStart(3,'0'));return{target,offset,rows:s.rows};
}
async function cancel(kind){phase='cancel-'+(++serial);await js(kind==='blur'?"document.querySelector('[data-game-ui]').dispatchEvent(new FocusEvent('blur'))":"document.querySelector('[data-game-ui]').dispatchEvent(new PointerEvent('pointercancel',{bubbles:true,isPrimary:true,pointerId:1}))");await settle();await wait("document.querySelector('[data-ui-focused]')===null");}
async function probe(){
  if(started)return;started=true;
  try{
    await wait("!!document.querySelector('.ide-shell-v2 .titlebar-run button[title=运行游戏]')");
    win.webContents.setZoomFactor(dpi);win.setContentSize(2000*dpi,1600*dpi);await wait('devicePixelRatio==='+dpi);await frame();
    await js(`(()=>{window.toolbarClicks=[];document.addEventListener('click',e=>{const button=e.target.closest?.('.titlebar-run button');if(button)window.toolbarClicks.push({title:button.title,x:e.clientX,y:e.clientY});},true);})()`);
    let css=await win.webContents.insertCSS('.game-runtime-editor > .engine-viewport{width:1280px;height:720px;min-width:1280px;min-height:720px}');
    await js(`(()=>{window.traceTick=-1;window.aiGameStudio.workspace.onRuntimeState(s=>window.traceTick=s.tick);const Native=window.AudioContext,live=new Set();let starts=0,stops=0,decodes=0;window.AudioContext=class extends Native{constructor(...a){super(...a);live.add(this);}async close(){await super.close();live.delete(this);}createBufferSource(){const s=super.createBufferSource(),start=s.start.bind(s),stop=s.stop.bind(s);s.start=(...a)=>{starts++;return start(...a);};s.stop=(...a)=>{stops++;return stop(...a);};return s;}};const decode=OfflineAudioContext.prototype.decodeAudioData;OfflineAudioContext.prototype.decodeAudioData=function(...a){decodes++;return decode.apply(this,a);};window.traceAudio=()=>({starts,stops,decodes,contexts:[...live].map(c=>c.state),liveCursors:starts-stops});})()`);
    if(!win.webContents.debugger.isAttached())win.webContents.debugger.attach('1.3');await win.webContents.debugger.sendCommand('Emulation.setFocusEmulationEnabled',{enabled:true});
    await toolbar('运行游戏');await wait("document.querySelector('[data-game-ui]')?.dataset.gameUi==='ready'&&window.traceAudio().liveCursors===32");await settle();
    const initial=await state();assert.equal(initial.dpi,dpi);assert.deepEqual(initial.viewport,[1280,720]);assert.equal(initial.rows.length,20);await assertCounter();
    report.liveTree=await tree('initial-live');report.token=(await ui('current')).token;await screenshot('initial');await pass('actual-current-mixed-Workbench-UI200-audio32');
    const boundaries=[];for(const [x,y,id,game] of [[56,104,'row-000',false],[663,127,'row-000',false],[56,128,'row-001',false],[664,116,null,true],[100,584,null,true]])boundaries.push(await clickCheck(x,y,id,game));
    const clipped=await scroll(12);assert.equal(clipped.rows[0].rect.height,12);assert.equal(clipped.rows.at(-1).rect.height,12);
    for(const [x,y,id,game] of [[56,104,'row-000',false],[56,116,'row-001',false],[56,583,'row-020',false],[56,584,null,true]])boundaries.push(await clickCheck(x,y,id,game));
    await pass('actual-pointer-half-open-and-clipped-list-boundaries',{boundaries,clipped});
    await scroll(0);const wheel=[];for(const value of [0,12,24,120,4320,5000,-24])wheel.push(await scroll(value));await pass('actual-wheel-offsets-and-both-clamps-retain20-or21-clipped-rows',{wheel});
    await cancel('blur');await key('Tab');await wait("document.querySelector('[data-ui-focused]')?.dataset.uiId==='row-000'");await key('Tab',['shift']);await wait("document.querySelector('[data-ui-focused]')?.dataset.uiId==='row-199'");await key('Tab');await wait("document.querySelector('[data-ui-focused]')?.dataset.uiId==='row-000'");offset=0;
    for(const code of ['Enter','Space']){const n=report.gameplay.length;const reply=await key(code);assert.equal(reply.reply.value.routed.activated,'row-000');counter++;await assertCounter();assert.equal(report.gameplay.length,n);}
    await pass('Tab-ShiftTab-wrap-scroll-and-Enter-Space-exactly-once-SDK-activation');
    for(const [label,change,restore,action] of [['hidden','H','J','visible'],['disabled','K','L','enabled']]){
      const cancellations=[];
      for(const held of ['pointer','Enter','Space']){
        if(held==='pointer')await pointer(true);else{await key('Tab');await wait("document.querySelector('[data-ui-focused]')?.dataset.uiId==='row-000'");await send({type:'keyDown',keyCode:held},'key_down');}
        const controls=await gameKey(change,'control:'+change);await wait("document.querySelector('[data-ui-focused]')===null");
        const changed=await state();if(action==='visible')assert(!changed.rows.some(r=>r.id==='row-000'&&r.display!=='none'));else assert.equal(changed.rows.find(r=>r.id==='row-000').disabled,'true');
        const before=report.gameplay.length;const release=held==='pointer'?await pointer(false):await send({type:'keyUp',keyCode:held},'key_up');assert.equal(release.reply.value.routed.activated,null);assert.equal(release.reply.value.routed.consumed,true);assert.equal(report.gameplay.length,before);
        await gameKey(restore,'control:'+restore);await assertCounter();cancellations.push({held,controls,changed,release});
      }
      await pass('SDK-'+label+'-captured-focused-button-cancels-release-without-game-click',{cancellations});
    }
    const canceled=[];for(const kind of ['blur','cancel']){await pointer(true);await cancel(kind);const before=report.gameplay.length;const reply=await pointer(false);assert.equal(reply.reply.value.routed.activated,null);assert.equal(report.gameplay.length,before);await assertCounter();canceled.push({kind,reply});}
    const n=report.gameplay.length;await send({type:'keyDown',keyCode:'A'});await send({type:'keyDown',keyCode:'A'});await cancel('blur');await send({type:'keyUp',keyCode:'A'});const released=report.gameplay.slice(n);assert.equal(released.length,2);assert.deepEqual(released.map(r=>[r.args[0].action,r.args[0].value]),[['game:key',1],['game:key',0]]);
    await pass('window-blur-pointercancel-and-held-game-key-retire-without-duplicate-release',{canceled,released,syntheticCancellation:true});
    await pointer(true);const beforeResize=report.resizes.length;await win.webContents.removeInsertedCSS(css);css=await win.webContents.insertCSS('.game-runtime-editor > .engine-viewport{width:1200px;height:680px;min-width:1200px;min-height:680px}');await wait("document.querySelector('[data-game-ui]').getBoundingClientRect().width===1200");const nativeResize=await resizedReply([1200,680],beforeResize);await settle();
    const releaseAfterResize=await pointer(false);assert.equal(releaseAfterResize.reply.value.routed.activated,'row-000');counter++;await assertCounter();const resized=await state();assert.deepEqual(resized.viewport,[1200,680]);
    const beforeRestore=report.resizes.length;await win.webContents.removeInsertedCSS(css);await win.webContents.insertCSS('.game-runtime-editor > .engine-viewport{width:1280px;height:720px;min-width:1280px;min-height:720px}');await wait("document.querySelector('[data-game-ui]').getBoundingClientRect().width===1280");const nativeRestore=await resizedReply([1280,720],beforeRestore);await settle();await pass('real-ResizeObserver-viewport-change-with-inflight-pointer',{resized,releaseAfterResize,nativeResize,nativeRestore});
    await screenshot('final');report.finalCounter=counter;phase='close';await toolbar('停止');await wait("!document.querySelector('[data-game-ui]')&&window.traceAudio().contexts.length===0&&[...document.fonts].filter(f=>f.family.startsWith('NativeUiPinned')).length===0");
    report.audio=await js('window.traceAudio()');assert.deepEqual(report.audio,{starts:32,stops:32,decodes:4,contexts:[],liveCursors:0});assert.equal(await ui('current'),null);report.closedTree=await tree('final-closed');assert(!report.closedTree.processes.some(p=>/^(?:game-runtime|ui-runtime-v2)[.]exe$/i.test(p.name)));
    report.cases.push({id:'ordinary-stop-retires-native-UI-audio-and-processes',status:'PASS'});report.status='PASS';
  }catch(e){report.failure=String(e.stack??e);report.failureState=await state().catch(e=>String(e));report.failureDom=await js('document.body.innerText').catch(e=>String(e));if(win)writeFileSync(out+'/failure.png',(await win.webContents.capturePage()).toPNG());}
  finally{report.toolbarClicks=await js('window.toolbarClicks').catch(e=>String(e));await js("window.aiGameStudio.workspace.execute('runtime.stop',{})").catch(e=>report.errors.push(String(e)));report.versions=process.versions;write('result',report);win?.destroy();app.exit(report.status==='PASS'?0:1);}
}
app.on('browser-window-created',(_e,w)=>{win=w;w.webContents.once('did-finish-load',()=>{w.showInactive();void probe();});});
await import(pathToFileURL(appRoot+'/dist/electron/main/main.js').href);
