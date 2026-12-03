import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {app} from 'electron';
const {out,root,appRoot}=JSON.parse(readFileSync(process.argv[2],'utf8'));
process.env.AIGAME_STUDIO_ROOT=appRoot;
process.env.AIGAME_STUDIO_USER_DATA=out+'/user-data';
process.env.AIGAME_STUDIO_UI2_GATE_PROJECT=root;
delete process.env.AIGAME_STUDIO_OPEN_PROJECT;
app.commandLine.appendSwitch('force-device-scale-factor','1');
let win,started=false;
const report={status:'FAIL',qualification:'NOT_RUN',versions:process.versions,cases:[],errors:[]};
const write=(name,value)=>writeFileSync(out+'/'+name+'.json',JSON.stringify(value,null,2));
const js=s=>win.webContents.executeJavaScript(s);
async function wait(s){for(let i=0;i<800;i++){if(await js(s))return;await new Promise(r=>setTimeout(r,25));}throw Error('WAIT:'+s);}
const settle=()=>js('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');
const command=(name,input={})=>js(`(async()=>{const r=await window.aiGameStudio.workspace.execute(${JSON.stringify(name)},${JSON.stringify(input)});if(!r.ok)throw Error(JSON.stringify(r.error));return r.value.data})()`);
const geometry=()=>js(`(()=>{const selectors=['.status-bar','.status-bar button','.status-bar span','.runtime-summary-grid','.runtime-summary-grid article','.runtime-summary-grid article strong','.runtime-summary-grid article code','.runtime-summary-grid article small'];return{dpi:devicePixelRatio,viewport:[innerWidth,innerHeight],rows:selectors.flatMap(selector=>[...document.querySelectorAll(selector)].map((e,index)=>{const r=e.getBoundingClientRect(),s=getComputedStyle(e);return{selector,index,text:e.textContent,rect:[r.x,r.y,r.width,r.height],scroll:[e.scrollWidth,e.scrollHeight,e.clientWidth,e.clientHeight],font:s.font,color:s.color,background:s.backgroundColor,contain:s.contain}}))}})()`);
async function footerImage(name){
 const rect=await js(`(()=>{const r=document.querySelector('.status-bar').getBoundingClientRect();return{x:Math.round(r.x*devicePixelRatio),y:Math.round(r.y*devicePixelRatio),width:Math.round(r.width*devicePixelRatio),height:Math.round(r.height*devicePixelRatio)}})()`);
 const image=await win.webContents.capturePage(rect);writeFileSync(out+'/'+name+'.png',image.toPNG());
 return{rect,size:image.getSize(),bytes:image.toBitmap()};
}
async function probe(){
 if(started)return;started=true;
 try{
  await wait("!!document.querySelector('.ide-shell-v2 .titlebar-run button[title=运行游戏]')");
  await js("window.paintRuntime=null;window.aiGameStudio.workspace.onRuntimePublication(p=>{window.paintRuntime={status:p.runtime.status,tick:p.runtime.tick}});void 0");
  const run=await js("(()=>{const e=document.querySelector('.titlebar-run button[title=运行游戏]'),r=e.getBoundingClientRect();return{x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2)}})()");
  for(const type of ['mouseDown','mouseUp'])win.webContents.sendInputEvent({type,...run,button:'left',clickCount:1});
  await wait("document.querySelector('[data-game-ui]')?.dataset.gameUi==='ready'&&window.paintRuntime?.tick>=120");
  await command('runtime.pause');await wait("window.paintRuntime?.status==='paused'");await settle();
  for(const [width,height,zoom] of [[2000,1600,1],[960,900,1],[960,900,1.5]]){
   const id=`${width}-${zoom}`;
   win.webContents.setZoomFactor(zoom);win.setContentSize(Math.round(width*zoom),Math.round(height*zoom));
   await wait('devicePixelRatio==='+zoom);await settle();
   // Same paused session: restore only the previous containment declarations
   // as a paired visual control. Never used as a performance qualification.
   const override=await win.webContents.insertCSS('.runtime-summary-grid article,.status-bar{contain:none!important}');
   await settle();const before=await geometry();const a=await footerImage(id+'-before');
   await win.webContents.removeInsertedCSS(override);await settle();
   const after=await geometry();const b=await footerImage(id+'-after');
   write(id,{before,after,beforeImage:{rect:a.rect,size:a.size},afterImage:{rect:b.rect,size:b.size}});
   assert.equal(after.dpi,zoom);assert.equal(after.viewport[0],width);
   assert.equal(before.rows.length,after.rows.length);
   for(let i=0;i<before.rows.length;i++){
    const {contain:oldContain,...old}=before.rows[i];const {contain:newContain,...current}=after.rows[i];
    assert.deepEqual(current,old,`Geometry/text/style changed ${id} ${i}`);
    if(['.status-bar','.runtime-summary-grid article'].includes(old.selector)){
     assert.equal(oldContain,'none');assert.equal(newContain,'layout paint');
    }
   }
   assert.deepEqual(a.size,b.size);assert.deepEqual(a.bytes,b.bytes,'Paused footer visual changed '+id);
   const footer=after.rows.find(r=>r.selector==='.status-bar');assert(footer.rect[3]>0);
   for(const button of after.rows.filter(r=>r.selector==='.status-bar button')){
    assert(button.rect[0]>=0&&button.rect[0]+button.rect[2]<=width+.1,'Footer button outside viewport');
   }
   writeFileSync(out+'/'+id+'-window.png',(await win.webContents.capturePage()).toPNG());
   report.cases.push({id,status:'PASS',pairedFooterPixels:'EXACT',geometryRows:after.rows.length});write('partial',report);
  }
  win.focus();await wait('document.hasFocus()');
  await js("document.querySelector('.status-bar button').focus()");
  win.webContents.sendInputEvent({type:'keyDown',keyCode:'Tab'});win.webContents.sendInputEvent({type:'keyUp',keyCode:'Tab'});
  await settle();
  report.focus=await js("(()=>{const e=document.activeElement,s=getComputedStyle(e),r=e.getBoundingClientRect();return{footer:!!e.closest('.status-bar'),visible:e.matches(':focus-visible'),text:e.textContent,outline:s.outlineStyle,outlineWidth:s.outlineWidth,rect:[r.x,r.y,r.width,r.height]}})()");
  assert(report.focus.footer&&report.focus.visible);assert.notEqual(report.focus.outline,'none');
  const point=await js("(()=>{const e=document.querySelector('.status-bar button'),r=e.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;return{x:Math.round(x*devicePixelRatio),y:Math.round(y*devicePixelRatio),hit:document.elementFromPoint(x,y)?.closest('button')===e}})()");
  assert(point.hit);
  for(const type of ['mouseDown','mouseUp'])win.webContents.sendInputEvent({type,x:point.x,y:point.y,button:'left',clickCount:1});
  await wait("!!document.querySelector('.source-control-tool')");
  report.cases.push({id:'footer-keyboard-focus-and-pointer-source-control',status:'PASS',point});
  report.status='PASS';
 }catch(e){report.errors.push(String(e.stack??e));report.failureDom=await js('document.body.innerText').catch(String);report.failureRuntime=await js('window.paintRuntime').catch(String);}
 finally{
  await command('runtime.stop').catch(e=>{report.status='FAIL';report.errors.push(String(e));});
  write('result',report);win?.destroy();app.exit(report.status==='PASS'?0:1);
 }
}
app.on('browser-window-created',(_e,w)=>{win=w;w.webContents.once('did-finish-load',()=>{w.showInactive();void probe();});});
await import(pathToFileURL(appRoot+'/dist/electron/main/main.js').href);
