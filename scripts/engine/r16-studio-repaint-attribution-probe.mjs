import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {execFile} from 'node:child_process';
import {app} from 'electron';
const {out,root,appRoot,observer}=JSON.parse(readFileSync(process.argv[2],'utf8'));
process.env.AIGAME_STUDIO_ROOT=appRoot;process.env.AIGAME_STUDIO_USER_DATA=out+'/user-data';process.env.AIGAME_STUDIO_UI2_GATE_PROJECT=root;delete process.env.AIGAME_STUDIO_OPEN_PROJECT;
app.commandLine.appendSwitch('force-device-scale-factor','1');
let win,started=false,tracing=false,rootBirth;
const report={status:'FAIL',qualification:'NOT_RUN',versions:process.versions,observations:[],errors:[],layers:{completedFrames:'NOT_RUN',gpuTimestamp:'NOT_RUN',frameCpu:'NOT_RUN'}};
const write=(n,v)=>writeFileSync(out+'/'+n+'.json',JSON.stringify(v,null,2));
const js=s=>win.webContents.executeJavaScript(s);
const command=(n,p={})=>win.webContents.debugger.sendCommand(n,p);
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
async function stopTrace(){
 if(!tracing)return;
 const done=new Promise(resolve=>{const listener=(_e,m,p)=>{if(m==='Tracing.tracingComplete'){win.webContents.debugger.removeListener('message',listener);resolve(p);}};win.webContents.debugger.on('message',listener);});
 await command('Tracing.end');const complete=await done;tracing=false;report.traceComplete=complete;
 assert(complete.stream);let text='';for(;;){const r=await command('IO.read',{handle:complete.stream});text+=r.base64Encoded?Buffer.from(r.data,'base64').toString('utf8'):r.data;if(r.eof)break;}
 await command('IO.close',{handle:complete.stream});writeFileSync(out+'/trace.json',text);
}
async function probe(){
 if(started)return;started=true;
 try{
  await wait("!!document.querySelector('.ide-shell-v2 .titlebar-run button[title=运行游戏]')");
  win.webContents.setZoomFactor(1);win.setContentSize(2000,1600);
  await win.webContents.insertCSS('.game-runtime-editor > .engine-viewport{width:1280px;height:720px;min-width:1280px;min-height:720px}');
  await js(`(()=>{window.steadyRuntime=null;window.aiGameStudio.workspace.onRuntimeState(s=>{window.steadyRuntime={tick:s.tick,status:s.status,sessionId:s.sessionId,generation:s.generation};});const Native=window.AudioContext,live=new Set();let starts=0,stops=0,decodes=0;window.AudioContext=class extends Native{constructor(...a){super(...a);live.add(this);}async close(){await super.close();live.delete(this);}createBufferSource(){const s=super.createBufferSource(),start=s.start.bind(s),stop=s.stop.bind(s);s.start=(...a)=>{starts++;return start(...a)};s.stop=(...a)=>{stops++;return stop(...a)};return s;}};const decode=OfflineAudioContext.prototype.decodeAudioData;OfflineAudioContext.prototype.decodeAudioData=function(...a){decodes++;return decode.apply(this,a)};window.steadyAudio=()=>({starts,stops,decodes,contexts:[...live].map(c=>({state:c.state,rate:c.sampleRate})),liveCursors:starts-stops});window.steadyRead=()=>{const s=document.querySelector('[data-game-ui]'),r=s?.getBoundingClientRect();return{runtime:window.steadyRuntime,text:document.querySelector('[data-ui-id=row-000]')?.getAttribute('aria-label'),nodes:document.querySelectorAll('[data-ui-id]').length,dpi:devicePixelRatio,viewport:r?[r.width,r.height]:null,audio:window.steadyAudio(),errors:[...document.querySelectorAll('[role=alert],.native-game-ui-status')].map(e=>e.textContent)}};})()`);
  report.initialTree=await tree('initial');await toolbar('运行游戏');
  await wait("(()=>{if(window.steadyRuntime?.status==='failed')throw Error('RUNTIME_FAILED_BEFORE_MEASUREMENT');return document.querySelector('[data-game-ui]')?.dataset.gameUi==='ready'&&window.steadyAudio().liveCursors===32})()");
  report.initial=await js('window.steadyRead()');
  const sample=async(name,count,ticks)=>js(`new Promise((resolve,reject)=>{const rows=[],firstTick=window.steadyRuntime.tick;performance.mark(${JSON.stringify('r16-'+name+'-start')});const cb=t=>{try{const s=window.steadyRead();rows.push({at:performance.now(),raf:t,...s});if(rows.length>4000)throw Error('BOUNDED_RAF_OBSERVER');if(rows.length>=${count}&&s.runtime.tick-firstTick>=${ticks}){performance.mark(${JSON.stringify('r16-'+name+'-end')});resolve({firstTick,lastTick:s.runtime.tick,rows});}else requestAnimationFrame(cb);}catch(e){reject(e)}};requestAnimationFrame(cb)})`);
  report.warm=await sample('warm',120,120);write('warm',report.warm);
  if(!win.webContents.debugger.isAttached())win.webContents.debugger.attach('1.3');await command('Performance.enable');
  report.categories=await command('Tracing.getCategories');report.gpuFeatureStatus=app.getGPUFeatureStatus();report.gpuInfo=await app.getGPUInfo('complete');
  const wanted=['toplevel','blink.user_timing','devtools.timeline','disabled-by-default-devtools.timeline.frame','cc','viz','gpu','benchmark','disabled-by-default-gpu.service','disabled-by-default-gpu.device','disabled-by-default-devtools.timeline.invalidationTracking','disabled-by-default-blink.invalidation'];
  report.traceCategories=wanted.filter(c=>report.categories.categories.includes(c));report.unavailableCategories=wanted.filter(c=>!report.traceCategories.includes(c));
  report.warmTree=await tree('warm');report.warmMetrics=await command('Performance.getMetrics');
  writeFileSync(out+'/warm.png',(await win.webContents.capturePage()).toPNG());
  console.log(JSON.stringify({phase:'steady-trace',warmCallbacks:report.warm.rows.length,ticks:report.warm.lastTick-report.warm.firstTick}));
  write('dom-warm',await command('DOM.getDocument',{depth:-1,pierce:true}));
  await command('Tracing.start',{categories:report.traceCategories.join(','),options:'record-until-full',transferMode:'ReturnAsStream',streamFormat:'json'});tracing=true;
  report.measured=await sample('measured',600,600);write('measured',report.measured);
  write('dom-end',await command('DOM.getDocument',{depth:-1,pierce:true}));
  report.endMetrics=await command('Performance.getMetrics');report.endTree=await tree('end');report.end=await js('window.steadyRead()');
  writeFileSync(out+'/end.png',(await win.webContents.capturePage()).toPNG());
  report.metrics=app.getAppMetrics();await stopTrace();
  for(const block of [report.warm,report.measured])for(const s of block.rows){assert.equal(s.nodes,24);assert.deepEqual(s.viewport,[1280,720]);assert.equal(s.dpi,1);assert.deepEqual(s.errors,[]);assert.equal(s.audio.liveCursors,32);assert.equal(s.audio.starts,32);assert.equal(s.audio.stops,0);assert.equal(s.audio.decodes,4);assert.equal(s.audio.contexts.length,1);assert.match(s.text,/^当前 Tick \d+$/);}
  await toolbar('停止');await wait("!document.querySelector('[data-game-ui]')&&window.steadyAudio().liveCursors===0&&window.steadyAudio().contexts.length===0");
  report.closedTree=await tree('closed');report.retiredAudio=await js('window.steadyAudio()');assert.equal(report.retiredAudio.stops,32);
  const natives=report.endTree.processes.filter(p=>/^(game-runtime|ui-runtime-v2|studio-host-clock)[.]exe$/i.test(p.name));assert.equal(natives.length,3);
  for(const n of natives)assert(!report.closedTree.processes.some(p=>p.pid===n.pid&&p.birthFileTime100ns===n.birthFileTime100ns));
  report.status='PASS';console.log(JSON.stringify({phase:'steady-trace-complete',measuredCallbacks:report.measured.rows.length,ticks:report.measured.lastTick-report.measured.firstTick}));
 }catch(e){report.errors.push(String(e.stack??e));report.failureState=await js('window.steadyRead?.()').catch(e=>String(e));report.failureDom=await js('document.body.innerText').catch(e=>String(e));write('failure',report);console.log(JSON.stringify({phase:'steady-trace-failure',errors:report.errors,state:report.failureState,dom:report.failureDom}));}finally{
  await stopTrace().catch(e=>report.errors.push(String(e)));
  await js("window.aiGameStudio.workspace.execute('runtime.stop',{})").catch(e=>report.errors.push(String(e)));
  write('result',report);win?.destroy();app.exit(report.status==='PASS'?0:1);
 }
}
app.on('browser-window-created',(_e,w)=>{win=w;w.webContents.once('did-finish-load',()=>{w.showInactive();void probe();});});
await import(pathToFileURL(appRoot+'/dist/electron/main/main.js').href);
