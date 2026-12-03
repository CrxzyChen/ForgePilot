import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {execFile} from 'node:child_process';
import {app} from 'electron';
import {Worker} from 'node:worker_threads';
const {out,root,appRoot,observer}=JSON.parse(readFileSync(process.argv[2],'utf8'));
process.env.AIGAME_STUDIO_ROOT=appRoot;process.env.AIGAME_STUDIO_USER_DATA=out+'/user-data';process.env.AIGAME_STUDIO_UI2_GATE_PROJECT=root;delete process.env.AIGAME_STUDIO_OPEN_PROJECT;
app.commandLine.appendSwitch('force-device-scale-factor','1');
let win,started=false,rootBirth,timerWorker;
const nativeTimeout=globalThis.setTimeout, nativeClear=globalThis.clearTimeout;
const timers=[], callbackSources=[], sourceIndex=new Map(), handles=new WeakMap();let overflow=0;
globalThis.setTimeout=function(callback,delay,...args){
 if(typeof callback!=='function'||delay<1||delay>17)return nativeTimeout(callback,delay,...args);
 if(timers.length>=12000){overflow++;return nativeTimeout(callback,delay,...args);}
 const source=Function.prototype.toString.call(callback);let sourceId=sourceIndex.get(source);
 if(sourceId===undefined){sourceId=callbackSources.length;callbackSources.push(source);sourceIndex.set(source,sourceId);}
 const row={sourceId,delay,scheduled:performance.now()};timers.push(row);
 const handle=nativeTimeout(function(...values){row.fired=performance.now();try{return callback.apply(this,values);}finally{row.returned=performance.now();}},delay,...args);
 handles.set(handle,row);return handle;
};
globalThis.clearTimeout=function(handle){const row=handle&&typeof handle==='object'?handles.get(handle):undefined;if(row)row.cancelled=performance.now();return nativeClear(handle);};
const report={status:'FAIL',qualification:'NOT_RUN',versions:process.versions,observations:[],errors:[],layers:{completedFrames:'NOT_RUN',gpuTimestamp:'NOT_RUN',frameCpu:'NOT_RUN'}};
const write=(n,v)=>writeFileSync(out+'/'+n+'.json',JSON.stringify(v,null,2));
const js=s=>win.webContents.executeJavaScript(s);
const wait=async s=>{for(let i=0;i<800;i++){const r=await js(s);if(r)return r;await new Promise(r=>setTimeout(r,25));}throw Error('WAIT:'+s);};
const toolbar=async title=>{const p=await js(`(()=>{const e=document.querySelector('.titlebar-run button[title="${title}"]');if(!e||e.disabled)throw Error('TOOLBAR');const r=e.getBoundingClientRect(),x=Math.round(r.x+r.width/2),y=Math.round(r.y+r.height/2);return{x,y,target:document.elementFromPoint(x,y)?.closest('button')?.title,viewport:[innerWidth,innerHeight],zoom:devicePixelRatio}})()`);(report.toolbar??=[]).push({title,...p});write('toolbar',report.toolbar);assert.equal(p.target,title,'Toolbar center does not hit requested control');for(const type of ['mouseDown','mouseUp'])win.webContents.sendInputEvent({type,x:p.x,y:p.y,button:'left',clickCount:1});};
async function tree(label){
 const row={label,attempts:[]};report.observations.push(row);
 for(let i=0;i<3;i++){
  const r=await new Promise(resolve=>execFile('python',['-X','utf8',observer,String(process.pid),...(rootBirth?[rootBirth]:[])],{windowsHide:true,encoding:'utf8',timeout:15000},(error,stdout,stderr)=>resolve({error:error?.message??null,stdout,stderr})));
  row.attempts.push(r);write('process-observations',report.observations);
  if(!r.error){const t=JSON.parse(r.stdout);assert.equal(t.status,'MEASURED');rootBirth??=t.rootBirth;assert.equal(t.rootBirth,rootBirth);return t;}
 }
 throw Error('PROCESS_READ:'+label);
}
async function probe(){
 if(started)return;started=true;
 try{
  await wait("!!document.querySelector('.ide-shell-v2 .titlebar-run button[title=运行游戏]')");
  win.webContents.setZoomFactor(1);win.setContentSize(2000,1600);
  await win.webContents.insertCSS('.game-runtime-editor > .engine-viewport{width:1280px;height:720px;min-width:1280px;min-height:720px}');
  await js(`(()=>{window.steadyRuntime=null;window.tickPublications=[];window.aiGameStudio.workspace.onRuntimeState(s=>{window.steadyRuntime={tick:s.tick,status:s.status,sessionId:s.sessionId,generation:s.generation,durationMs:s.durationMs,overloaded:s.overloaded};if(window.tickPublications.length<4000)window.tickPublications.push({at:performance.now(),...window.steadyRuntime});});const Native=window.AudioContext,live=new Set();let starts=0,stops=0,decodes=0;window.AudioContext=class extends Native{constructor(...a){super(...a);live.add(this);}async close(){await super.close();live.delete(this);}createBufferSource(){const s=super.createBufferSource(),start=s.start.bind(s),stop=s.stop.bind(s);s.start=(...a)=>{starts++;return start(...a)};s.stop=(...a)=>{stops++;return stop(...a)};return s;}};const decode=OfflineAudioContext.prototype.decodeAudioData;OfflineAudioContext.prototype.decodeAudioData=function(...a){decodes++;return decode.apply(this,a)};window.steadyAudio=()=>({starts,stops,decodes,contexts:[...live].map(c=>({state:c.state,rate:c.sampleRate})),liveCursors:starts-stops});window.steadyRead=()=>{const s=document.querySelector('[data-game-ui]'),r=s?.getBoundingClientRect();return{runtime:window.steadyRuntime,text:document.querySelector('[data-ui-id=row-000]')?.getAttribute('aria-label'),nodes:document.querySelectorAll('[data-ui-id]').length,dpi:devicePixelRatio,viewport:r?[r.width,r.height]:null,audio:window.steadyAudio(),errors:[...document.querySelectorAll('[role=alert],.native-game-ui-status')].map(e=>e.textContent)}};})()`);
  report.initialTree=await tree('initial');await toolbar('运行游戏');
  await wait("(()=>{if(window.steadyRuntime?.status==='failed')throw Error('RUNTIME_FAILED_BEFORE_MEASUREMENT');return document.querySelector('[data-game-ui]')?.dataset.gameUi==='ready'&&window.steadyAudio().liveCursors===32})()");
  report.initial=await js('window.steadyRead()');
  const sample=async(name,count,ticks)=>js(`new Promise((resolve,reject)=>{const rows=[],firstTick=window.steadyRuntime.tick;performance.mark(${JSON.stringify('r16-'+name+'-start')});const cb=t=>{try{const s=window.steadyRead();rows.push({at:performance.now(),raf:t,...s});if(rows.length>4000)throw Error('BOUNDED_RAF_OBSERVER');if(rows.length>=${count}&&s.runtime.tick-firstTick>=${ticks}){performance.mark(${JSON.stringify('r16-'+name+'-end')});resolve({firstTick,lastTick:s.runtime.tick,rows});}else requestAnimationFrame(cb);}catch(e){reject(e)}};requestAnimationFrame(cb)})`);
  report.warm=await sample('warm',120,120);write('warm',report.warm);
  report.warmTree=await tree('warm');console.log(JSON.stringify({phase:'worker-timer-measured',warmCallbacks:report.warm.rows.length}));
  const workerRows=[];
  timerWorker=new Worker(`const{parentPort}=require('node:worker_threads');let n=0;function next(){const scheduled=performance.now();setTimeout(()=>{parentPort.postMessage({sequence:n++,scheduled,fired:performance.now()});if(n<600)next();else parentPort.postMessage({done:true});},17)}next();`,{eval:true});
  const workerDone=new Promise((resolve,reject)=>{timerWorker.on('error',reject);timerWorker.on('message',row=>{if(row.done)resolve();else workerRows.push({...row,received:performance.now()});});});
  report.measuredMainStart=performance.now();
  report.measured=await sample('measured',600,600);
  report.measuredMainEnd=performance.now();await workerDone;await timerWorker.terminate();timerWorker=undefined;
  report.workerTimers=workerRows;write('worker-timers',workerRows);assert.equal(workerRows.length,600);write('measured',report.measured);
  report.endTree=await tree('end');report.end=await js('window.steadyRead()');
  writeFileSync(out+'/end.png',(await win.webContents.capturePage()).toPNG());
  report.metrics=app.getAppMetrics();report.tickPublications=await js('window.tickPublications');write('tick-publications',report.tickPublications);write('timers',{timers,callbackSources,overflow});assert.equal(overflow,0);
  for(const block of [report.warm,report.measured])for(const s of block.rows){assert.equal(s.nodes,24);assert.deepEqual(s.viewport,[1280,720]);assert.equal(s.dpi,1);assert.deepEqual(s.errors,[]);assert.equal(s.audio.liveCursors,32);assert.equal(s.audio.starts,32);assert.equal(s.audio.stops,0);assert.equal(s.audio.decodes,4);assert.equal(s.audio.contexts.length,1);assert.match(s.text,/^当前 Tick \d+$/);}
  await toolbar('停止');await wait("!document.querySelector('[data-game-ui]')&&window.steadyAudio().liveCursors===0&&window.steadyAudio().contexts.length===0");
  report.closedTree=await tree('closed');report.retiredAudio=await js('window.steadyAudio()');assert.equal(report.retiredAudio.stops,32);
  const natives=report.endTree.processes.filter(p=>/^(game-runtime|ui-runtime-v2)[.]exe$/i.test(p.name));assert.equal(natives.length,2);
  for(const n of natives)assert(!report.closedTree.processes.some(p=>p.pid===n.pid&&p.birthFileTime100ns===n.birthFileTime100ns));
  report.status='PASS';console.log(JSON.stringify({phase:'worker-timer-complete',measuredCallbacks:report.measured.rows.length,ticks:report.measured.lastTick-report.measured.firstTick}));
 }catch(e){report.errors.push(String(e.stack??e));report.failureState=await js('window.steadyRead?.()').catch(e=>String(e));report.failureDom=await js('document.body.innerText').catch(e=>String(e));write('failure',report);console.log(JSON.stringify({phase:'worker-timer-failure',errors:report.errors,state:report.failureState,dom:report.failureDom}));}finally{
  await timerWorker?.terminate();globalThis.setTimeout=nativeTimeout;globalThis.clearTimeout=nativeClear;write('timers',{timers,callbackSources,overflow});
  await js("window.aiGameStudio.workspace.execute('runtime.stop',{})").catch(e=>report.errors.push(String(e)));
  write('result',report);win?.destroy();app.exit(report.status==='PASS'?0:1);
 }
}
app.on('browser-window-created',(_e,w)=>{win=w;w.webContents.once('did-finish-load',()=>{w.showInactive();void probe();});});
await import(pathToFileURL(appRoot+'/dist/electron/main/main.js').href);
