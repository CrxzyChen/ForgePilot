import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { app } from 'electron';
import { execFile } from 'node:child_process';

const {out, root, appRoot, dpi} = __CONFIG__;
process.env.AIGAME_STUDIO_ROOT=appRoot;
process.env.AIGAME_STUDIO_USER_DATA=out+'/user-data';
process.env.AIGAME_STUDIO_UI2_GATE_PROJECT=root;
delete process.env.AIGAME_STUDIO_OPEN_PROJECT;
app.commandLine.appendSwitch('force-device-scale-factor','1');
let win, started=false;
const report={status:'FAIL',qualification:'NOT_RUN',dpi,cases:[],trace:[],errors:[]};
const write=(name,value)=>writeFileSync(out+'/'+name+'.json',JSON.stringify(value,null,2));
__OBSERVER__(execFile);
const js=code=>win.webContents.executeJavaScript(code);
const wait=async(code)=>{let value;for(let i=0;i<500;i++){value=await js(code);if(value)return value;await new Promise(r=>setTimeout(r,10));}throw Error('OBSERVATION_TIMEOUT:'+code+' last='+JSON.stringify(value));};
const frame=()=>js('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');
const settle=async()=>{const tick=await js('window.traceTick');await wait('window.traceTick>='+String(tick+3));await frame();};
const ui=async(command,input={})=>{const r=await js(`window.aiGameStudio.workspace.nativeUi(${JSON.stringify(root)},${JSON.stringify('runtime.ui.'+command)},${JSON.stringify(input)})`);assert(r.ok,JSON.stringify(r));return r.value;};
const toolbar=async(title)=>{const p=await js(`(()=>{const e=document.querySelector('.titlebar-run button[title="${title}"]');if(!e||e.disabled)throw Error('Missing toolbar');const r=e.getBoundingClientRect();return{x:r.x+r.width/2,y:r.y+r.height/2}})()`);for(const type of ['mouseDown','mouseUp'])win.webContents.sendInputEvent({type,x:Math.round(p.x*dpi),y:Math.round(p.y*dpi),button:'left',clickCount:1});};
const screenshot=async(name)=>{const r=await js("document.querySelector('[data-game-ui]').getBoundingClientRect().toJSON()");const png=(await win.webContents.capturePage({x:Math.round(r.x*dpi),y:Math.round(r.y*dpi),width:Math.round(r.width*dpi),height:Math.round(r.height*dpi)})).toPNG();writeFileSync(out+'/'+name+'.png',png);return{width:png.readUInt32BE(16),height:png.readUInt32BE(20)};};
const state=()=>js(`(()=>{const e=document.querySelector('[data-ui-id=row-000]'),canvas=e?.querySelector('canvas'),surface=document.querySelector('[data-game-ui]'),rect=surface?.getBoundingClientRect();let ink=0,hash=2166136261;if(canvas){const pixels=(__PIXELS__)(canvas,(window.pressureReadback??={})).data;for(let i=0;i<pixels.length;i++){hash=Math.imul(hash^pixels[i],16777619)>>>0;if(i%4===3&&pixels[i])ink++;}}return{text:e?.getAttribute('aria-label'),ink,pixelHash:hash,glyphs:window.glyphObservation(),audio:window.traceAudio(),tick:window.traceTick,dpi:devicePixelRatio,viewport:rect?[rect.width,rect.height]:null,rows:document.querySelectorAll('[data-ui-id^=row-]').length,unchangedRow:window.pressureOther===document.querySelector('[data-ui-id=row-001]'),errors:[...document.querySelectorAll('[role=alert],.native-game-ui-status')].map(e=>e.textContent)}})()`);
function valid(s){assert.deepEqual(s.errors,[]);assert.equal(s.dpi,dpi);assert.deepEqual(s.viewport,[1280,720]);assert.equal(s.rows,20);assert(s.ink>0);assert(s.unchangedRow);assert(s.glyphs.entries<=2048);assert(s.glyphs.bytes<=33554432);assert(s.glyphs.visibleSources>0);assert.equal(s.glyphs.retiredVisibleSources,0);assert.deepEqual(s.audio,{starts:32,stops:0,decodes:4,contexts:['running'],liveCursors:32});}
const input=async(value)=>{const reply=await js(`window.aiGameStudio.workspace.runtimeInput({action:'ui:activate',value:${value},source:'automation'})`);assert(reply.ok,JSON.stringify(reply));return reply.value;};
async function probe(){
 if(started)return;started=true;
 try{
    await wait("!!document.querySelector('.ide-shell-v2 .titlebar-run button[title=运行游戏]')");
    win.webContents.setZoomFactor(dpi);win.setContentSize(2000*dpi,1600*dpi);await wait('devicePixelRatio==='+dpi);
    await win.webContents.insertCSS('.game-runtime-editor > .engine-viewport{width:1280px;height:720px;min-width:1280px;min-height:720px}');
    await js(`(()=>{window.traceTick=-1;window.aiGameStudio.workspace.onRuntimeState(s=>window.traceTick=s.tick);const Native=window.AudioContext,live=new Set();let starts=0,stops=0,decodes=0;window.AudioContext=class extends Native{constructor(...a){super(...a);live.add(this);}async close(){await super.close();live.delete(this);}createBufferSource(){const s=super.createBufferSource(),start=s.start.bind(s),stop=s.stop.bind(s);s.start=(...a)=>{starts++;return start(...a);};s.stop=(...a)=>{stops++;return stop(...a);};return s;}};const decode=OfflineAudioContext.prototype.decodeAudioData;OfflineAudioContext.prototype.decodeAudioData=function(...a){decodes++;return decode.apply(this,a);};window.traceAudio=()=>({starts,stops,decodes,contexts:[...live].map(c=>c.state),liveCursors:starts-stops});})()`);
    if(!win.webContents.debugger.isAttached())win.webContents.debugger.attach('1.3');await win.webContents.debugger.sendCommand('Emulation.setFocusEmulationEnabled',{enabled:true});
    await js(__GLYPH_OBSERVER__);
    await toolbar('运行游戏');await wait("document.querySelector('[data-game-ui]')?.dataset.gameUi==='ready'&&window.traceAudio().liveCursors===32");await settle();
    await js("window.pressureOther=document.querySelector('[data-ui-id=row-001]');void 0");
    const initial=await state();valid(initial);assert.equal(initial.text,'触发0');report.initial=initial;
    report.liveTree=await tree('initial-live');report.token=(await ui('current')).token;await screenshot('initial');
    report.cases.push({id:'current-full-Workbench-UI200-audio32-and-pinned-glyph-observer',status:'PASS'});
    for(let i=0;i<3072;i++){
      const expected=String.fromCodePoint(0x4e00+i),accepted=await input(i+2);
      await wait("document.querySelector('[data-ui-id=row-000]')?.getAttribute('aria-label')==="+JSON.stringify(expected));await frame();
      const s=await state();valid(s);assert.equal(s.text,expected);assert(s.tick>=accepted.tick);
      assert.equal(s.glyphs.clears,initial.glyphs.clears+i+1);assert(s.glyphs.rasters<=initial.glyphs.rasters+i+1);
      assert(s.glyphs.entries>=initial.glyphs.entries,'No whole-cache reset');
      report.trace.push({i,accepted,...s});
      if(i%128===127){write('progress',{completed:i+1,total:3072,dpi,last:s});console.log(JSON.stringify({phase:'mixed-glyph-pressure',completed:i+1,total:3072,dpi}));}
    }
    const warm=await state();assert.equal(warm.glyphs.peakEntries,2048);assert(warm.glyphs.retired>=1024);report.warm=warm;
    write('pressure-trace',report.trace);await screenshot('pressure');
    report.cases.push({id:'3072-successive-SDK-bound-CJK-updates-bounded-incremental-glyph-retirement',status:'PASS'});
    report.repeatedInputs=[];
    for(let i=0;i<120;i++){const accepted=await input(3073);report.repeatedInputs.push(accepted);await wait('window.traceTick>='+String(accepted.tick+1));await frame();}
    const repeated=await state();valid(repeated);assert.equal(repeated.text,String.fromCodePoint(0x59ff));assert.deepEqual(repeated.glyphs,warm.glyphs);assert.equal(repeated.pixelHash,warm.pixelHash);report.repeated=repeated;
    report.cases.push({id:'120-ordinary-unchanged-SDK-inputs-zero-extra-raster-or-repaint',status:'PASS'});
    report.retiredReadback=await js(`(__RETIRE_PIXELS__)(window.pressureReadback)`);
    await toolbar('停止');await wait("!document.querySelector('[data-game-ui]')&&window.traceAudio().contexts.length===0&&[...document.fonts].filter(f=>f.family.startsWith('NativeUiPinned')).length===0");
    report.audio=await js('window.traceAudio()');report.closedGlyphs=await js('window.glyphObservation()');
    assert.deepEqual(report.audio,{starts:32,stops:32,decodes:4,contexts:[],liveCursors:0});assert.equal(report.closedGlyphs.entries,0);assert.equal(report.closedGlyphs.bytes,0);assert.equal(report.closedGlyphs.retired,report.closedGlyphs.rasters);assert.equal(await ui('current'),null);
    report.closedTree=await tree('final-closed');assert(!report.closedTree.processes.some(p=>/^(?:game-runtime|ui-runtime-v2)[.]exe$/i.test(p.name)));
    report.cases.push({id:'ordinary-stop-retires-all-observed-glyphs-audio-and-native-owners',status:'PASS'});report.status='PASS';
 }catch(e){report.failure=String(e.stack??e);report.failureState=await state().catch(e=>String(e));if(win)writeFileSync(out+'/failure.png',(await win.webContents.capturePage()).toPNG());}
 finally{await js("window.aiGameStudio.workspace.execute('runtime.stop',{})").catch(e=>report.errors.push(String(e)));report.versions=process.versions;write('result',report);win?.destroy();app.exit(report.status==='PASS'?0:1);}
}
app.on('browser-window-created',(_e,w)=>{win=w;w.webContents.once('did-finish-load',()=>{w.showInactive();void probe();});});
await import(pathToFileURL(appRoot+'/dist/electron/main/main.js').href);
