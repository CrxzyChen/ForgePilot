import assert from 'node:assert/strict';
import {appendFileSync,readFileSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {app,ipcMain} from 'electron';
import {ownedProcessInventory,cpuObserver} from './r17-upload-gui-process-observer.mjs';

const read=p=>JSON.parse(readFileSync(p,'utf8')),hash=p=>createHash('sha256').update(readFileSync(p)).digest('hex');
const job=read(process.argv[2]),contract=read(job.contract),host=read(contract.hostContract),profile=read(job.profile),fixture=read(profile.fixture);
const q=JSON.stringify,delay=ms=>new Promise(r=>setTimeout(r,Math.max(0,ms))),journal=join(job.folder,'ipc.jsonl');
for(const[p,h]of Object.entries(job.hashes))assert.equal(hash(p),h,p);
process.env.AIGAME_STUDIO_ROOT=job.appRoot;process.env.AIGAME_STUDIO_USER_DATA=join(job.folder,'user-data');process.env.AIGAME_STUDIO_UI2_GATE_PROJECT=job.root;process.env.AIGAME_COMPUTE_SERVICE_DIRECTORY=join(job.folder,'compute');delete process.env.AIGAME_STUDIO_OPEN_PROJECT;
let win,started=false,observer,journalBytes=0;
const row={identity:contract.identity,status:'FAIL',id:job.id,preset:job.preset,repetition:job.repetition,mainPid:process.pid,mainTimeOrigin:performance.timeOrigin,calls:[],slots:[],idle:[],forcedCleanup:false};
const flush=()=>writeFileSync(join(job.folder,'result.json'),q(row,null,2)+'\n');
const ordinary=ipcMain.handle.bind(ipcMain);
ipcMain.handle=(channel,handler)=>ordinary(channel,channel==='studio:workspace:player-diagnostic'?async function(event,...args){
 const item={sequence:row.calls.length,args,startedMs:performance.now()};row.calls.push(item);
 let value,error,failed=false;
 try{value=await Reflect.apply(handler,this,[event,...args]);item.endedMs=performance.now();item.value=value;}
 catch(cause){item.endedMs=performance.now();item.error=String(cause?.stack??cause);error=cause;failed=true;}
 try{const line=q(item)+'\n';journalBytes+=Buffer.byteLength(line);appendFileSync(journal,line);assert(journalBytes<=contract.limits.journalBytes,'GUI diagnostic journal capacity exceeded');}catch(cause){row.observerError=String(cause?.stack??cause);}
 if(failed)throw error;return value;
}:handler);
const js=source=>win.webContents.executeJavaScript(source);
async function wait(source,timeout=70000){const end=Date.now()+timeout;while(Date.now()<end){if(await js(`Boolean(${source})`))return;await delay(50);}throw Error('GUI wait timeout: '+source);}
async function menuClick(selector,text){assert(await js(`(()=>{const e=[...document.querySelectorAll(${q(selector)})].find(e=>e.textContent.trim()===${q(text)});if(!e||e.disabled)return false;e.click();return true;})()`));}
const outputs={uploads:['data-player-uploads','data-upload-event'],'static-uploads':['data-player-static-uploads','data-static-upload-event'],'mesh-uploads':['data-player-mesh-uploads','data-mesh-upload-event'],'controller-uploads':['data-player-controller-uploads','data-controller-upload-event'],'frame-uploads':['data-player-frame-uploads','data-frame-upload-event']};
async function activate(operation){
 const before=row.calls.length,activationStartedMs=performance.now();
 const timing=await js(`new Promise((resolve,reject)=>{
  const root=document.querySelector('[data-player-diagnostic]'),button=root?.querySelector('[data-action="${operation}"]');
  if(!root||!button||button.disabled||root.getAttribute('aria-busy')!=='false'){reject(Error('GUI button unavailable: ${operation}'));return;}
  const geometry=element=>{
   if(!element)return null;const r=element.getBoundingClientRect(),clip={left:0,top:0,right:innerWidth,bottom:innerHeight},ancestors=[];
   for(let p=element.parentElement;p;p=p.parentElement){const style=getComputedStyle(p),b=p.getBoundingClientRect();if(/auto|scroll|hidden|clip/.test(style.overflowX)){clip.left=Math.max(clip.left,b.left+p.clientLeft);clip.right=Math.min(clip.right,b.left+p.clientLeft+p.clientWidth);}if(/auto|scroll|hidden|clip/.test(style.overflowY)){clip.top=Math.max(clip.top,b.top+p.clientTop);clip.bottom=Math.min(clip.bottom,b.top+p.clientTop+p.clientHeight);}ancestors.push({tag:p.tagName,className:p.className,overflowX:style.overflowX,overflowY:style.overflowY});}
   const hit=document.elementFromPoint((r.left+r.right)/2,(r.top+r.bottom)/2),rect={left:r.left,top:r.top,right:r.right,bottom:r.bottom,width:r.width,height:r.height};return{rect,clip,ancestors,hit:!!hit&&(hit===element||element.contains(hit)),fullyVisible:r.width>0&&r.height>0&&r.left>=clip.left&&r.top>=clip.top&&r.right<=clip.right&&r.bottom<=clip.bottom};
  };
  button.scrollIntoView({block:'center',inline:'nearest',behavior:'instant'});const buttonGeometry=geometry(button);if(!buttonGeometry.fullyVisible||!buttonGeometry.hit){reject(Error('Button clipped or obscured: ${operation} '+JSON.stringify(buttonGeometry)));return;}
  let busySeen=false,busySeenMs=null,finished=false;const startedMs=performance.now(),rendererTimeOrigin=performance.timeOrigin;
  const timer=setTimeout(()=>{observer.disconnect();reject(Error('GUI button timeout: ${operation}'));},${contract.limits.operationSeconds*1000});
  const observer=new MutationObserver(records=>{
   if(root.getAttribute('aria-busy')==='true'||records.some(r=>r.attributeName==='aria-busy'&&r.oldValue==='true')){if(!busySeen)busySeenMs=performance.now();busySeen=true;}
   if(!busySeen||finished||root.getAttribute('aria-busy')!=='false')return;
   finished=true;const settledMs=performance.now();observer.disconnect();const resultSelectors=${q(outputs[operation]??null)},resultTarget=resultSelectors?root.querySelector('['+resultSelectors[0]+'] strong'):root.querySelector('header strong');resultTarget?.scrollIntoView({block:'center',inline:'nearest',behavior:'instant'});
   requestAnimationFrame(()=>{const firstAnimationFrameMs=performance.now();requestAnimationFrame(()=>{clearTimeout(timer);const secondAnimationFrameMs=performance.now();const selectors=${q(outputs[operation]??null)};const section=selectors&&root.querySelector('['+selectors[0]+']');resolve({buttonGeometry,resultGeometry:geometry(resultTarget),rendererTimeOrigin,startedMs,busySeenMs,settledMs,firstAnimationFrameMs,secondAnimationFrameMs,error:root.querySelector('[role="alert"]')?.textContent??'',sectionPresent:!!section,renderedRows:section?section.querySelectorAll('['+selectors[1]+']').length:null,renderedRowBytes:section?Array.from(section.querySelectorAll('['+selectors[1]+']'),e=>Number(e.cells[2].textContent)):null,summary:section?.querySelector('strong')?.textContent??null,context:section?Array.from(section.children).filter(e=>e.tagName==='P').map(e=>e.textContent).find(t=>t.startsWith('源快照 Tick '))??null:null,visibility:document.visibilityState});});});
  });observer.observe(root,{attributes:true,attributeFilter:['aria-busy'],attributeOldValue:true});button.click();
 })`);
 assert(timing.buttonGeometry.fullyVisible&&timing.buttonGeometry.hit);assert(timing.resultGeometry?.fullyVisible&&timing.resultGeometry.hit,'Result summary clipped or obscured: '+q(timing.resultGeometry));assert.equal(timing.error,'');assert.equal(timing.visibility,'visible');assert(timing.busySeenMs>=timing.startedMs&&timing.settledMs>=timing.busySeenMs&&timing.firstAnimationFrameMs>=timing.settledMs&&timing.secondAnimationFrameMs>=timing.firstAnimationFrameMs);
 assert(!row.observerError,row.observerError);const calls=row.calls.slice(before);assert.equal(calls.length,1);const call=calls[0];assert.equal(call.args[0],job.root);assert.equal(call.args[1],'player.diagnostics.'+(operation==='close'?'stop':operation));assert(call.value?.ok&&!call.error,q(call));
 if(outputs[operation]){const d=call.value.value.sample.data,c=d.context;assert(timing.sectionPresent);assert.equal(timing.renderedRows,d.events.length);assert.deepEqual(timing.renderedRowBytes,d.events.map(e=>e.payloadBytes));assert(timing.summary.endsWith(` · ${d.events.length} 次调用 · ${d.events.reduce((n,e)=>n+e.payloadBytes,0)} 字节`));assert.equal(timing.context,`源快照 Tick ${c.sourceTick??'未知'} · 设备代际 ${c.deviceGeneration} · 渲染尝试 ${c.renderAttempt}`);}
 return {operation,callSequence:call.sequence,activationStartedMs,activationEndedMs:performance.now(),timing};
}
async function idle(label){const before=row.calls.length,startedMs=performance.now();do{await delay(startedMs+contract.idleWindowMs-performance.now());}while(performance.now()<startedMs+contract.idleWindowMs);const endedMs=performance.now(),after=row.calls.length;row.idle.push({label,startedMs,endedMs,before,after});assert.equal(after,before,'Unsolicited diagnostic call during '+label);}
function ready(d,expected,groups){return d.format==='native-player-renderer-resources/3'&&d.complete&&d.droppedRecords===0&&!d.sourceAliasesTruncated&&d.drawItemsTruncated===0&&d.sourceTick>0&&d.sourceSession&&d.sourceGeneration>0&&groups.every(k=>d.dynamicPayloadBytes[k]>0)&&expected.every(e=>d.records.some(r=>r.kind===e.kind&&r.payloadBytes===e.payloadBytes&&r.sources.some(s=>s.path===e.path&&s.sha256===e.sha256)));}
async function probe(){
 if(started)return;started=true;const began=performance.now();
 try{
  await wait("document.querySelector('.main-menu')&&window.aiGameStudio");win.setContentSize(...contract.studioContentSize);win.webContents.setZoomFactor(contract.studioZoomFactor);win.showInactive();
  await menuClick('.main-menu button','运行');await wait("document.querySelector('.main-menu-popup')");await menuClick('.main-menu-popup button','Player 诊断');await wait("document.querySelector('[data-player-diagnostic]')?.getAttribute('aria-busy')==='false'&&document.querySelector('[data-player-diagnostic] [data-action=start]')?.disabled===false");
  row.start=await activate('start');const start=row.calls[row.start.callSequence].value.value;assert.equal(start.state,'RUNNING');assert.equal(start.version,'native-player-diagnostic-session/15');row.sessionId=start.sessionId;
  const expected=fixture.expectedResources??Object.entries(profile.readiness.models).map(([path,payloadBytes])=>({path,payloadBytes,kind:'mesh-static-payload',sha256:hash(join(fixture.root,path))})),groups=profile.readiness.dynamicPayloads??[profile.readiness.dynamicPayload??'selectedAnimationOutputs'];row.expectedResources=expected;row.dynamicGroups=groups;row.readiness=[];
  const readinessStart=performance.now();let previous=null,established=false;
  for(let i=0;i<contract.limits.readinessAttempts;i++){
   assert(performance.now()-readinessStart<contract.limits.readinessSeconds*1000);const action=await activate('renderer');row.readiness.push(action);const d=row.calls[action.callSequence].value.value.sample.data,valid=ready(d,expected,groups);
   if(valid&&previous&&d.sourceTick>previous.sourceTick&&d.frame>previous.frame&&['sourceSession','sourceGeneration','deviceGeneration'].every(k=>d[k]===previous[k])){established=true;break;}
   previous=valid?d:null;await delay(100);
  }
  assert(established,'GUI resource readiness missing');if(fixture.expectedController){row.controllerReady=await activate('controller-gpu');const d=row.calls[row.controllerReady.callSequence].value.value.sample;assert.equal(d.status,'CONTROLLER_GPU_OBSERVED');assert.deepEqual(d.data.resources,fixture.expectedController.resources);}
  row.ownedProcessInventory=ownedProcessInventory();const players=row.ownedProcessInventory.filter(p=>p.name.toLowerCase()==='ai-game-player.exe');assert.equal(players.length,1);const player=players[0],match=/--package\s+(?:"([^"]+)"|(\S+))/u.exec(player.commandLine);assert(match);const packagePath=match[1]??match[2];row.nativePackage={path:packagePath,sha256:hash(packagePath),project:read(packagePath).project};
  const bound=row.ownedProcessInventory.filter(p=>p.pid===process.pid||['ai-game-player.exe','electron.exe','game-runtime.exe','node.exe'].includes(p.name.toLowerCase())).map(p=>({...p,role:p.pid===process.pid?'studio-main-and-observer':p.pid===player.pid?'player':/--type=renderer(?:\s|$)/u.test(p.commandLine)?'studio-renderer':/--type=gpu-process(?:\s|$)/u.test(p.commandLine)?'studio-gpu':'studio-owned-auxiliary',executableSha256:hash(p.executable)}));assert(bound.some(p=>p.role==='studio-renderer'));assert(bound.some(p=>p.role==='studio-gpu'));
  observer=cpuObserver(job.python.executable,join(job.folder,'cpu-observer.jsonl'));row.cpuBinding=await observer.call('bind',{processes:bound,player:{pid:player.pid,title:row.nativePackage.project.name}});
  row.beforeWarmScreenshot=join(job.folder,'actual-gui-before-warm.png');writeFileSync(row.beforeWarmScreenshot,(await win.webContents.capturePage()).toPNG());await idle('before-warm');
  async function phase(name,count){const origin=performance.now();for(let i=0;i<count;i++){assert(performance.now()-began<contract.limits.cellSeconds*1000);const dueMs=origin+i*contract.intervalMs;await delay(dueMs-performance.now());const startedMs=performance.now(),operation=host.operations[i%5],action=await activate(operation),value=row.calls[action.callSequence].value.value;assert.equal(value.version,'native-player-diagnostic-session/15');assert.equal(value.sessionId,start.sessionId);assert.equal(value.projectRevision,start.projectRevision);assert.equal(value.sample.owner,start.playerOwner);const d=value.sample.data;assert.equal(d.format,['native-player-sprite-upload-events/1','native-player-static-upload-events/1','native-player-mesh-upload-events/1','native-player-controller-upload-events/2','native-player-frame-upload-events/2'][i%5]);assert.equal(d.complete,d.droppedEvents===0);assert(d.events.length<=256&&Buffer.byteLength(q(d))<=524288&&Buffer.byteLength(q(value))<=1048576);row.slots.push({phase:name,index:i,dueMs,startedMs,latenessMs:Math.max(0,startedMs-dueMs),...action});}}
  await phase('warm',contract.warmRequests);row.afterWarmScreenshot=join(job.folder,'actual-gui-after-warm.png');writeFileSync(row.afterWarmScreenshot,(await win.webContents.capturePage()).toPNG());row.measureStartResource=await activate('renderer');row.cpuBefore=await observer.call('snapshot');await phase('measured',contract.measuredRequests);row.cpuAfter=await observer.call('snapshot');row.measureEndResource=await activate('renderer');await idle('after-measured');
  row.screenshot=join(job.folder,'actual-gui-after-measurement.png');writeFileSync(row.screenshot,(await win.webContents.capturePage()).toPNG());
  row.stop=await activate('close');const stop=row.calls[row.stop.callSequence].value.value;assert.equal(stop.state,'CLOSED');assert(stop.graceful&&!stop.forced&&!stop.disposalFallback&&stop.exitCode===0&&stop.closeWitness.teardownComplete);
  row.studioWindow={contentSize:win.getContentSize(),zoomFactor:win.webContents.getZoomFactor()};assert.deepEqual(row.studioWindow.contentSize,contract.studioContentSize);assert.equal(row.studioWindow.zoomFactor,contract.studioZoomFactor);
  for(const[p,h]of Object.entries(job.hashes))assert.equal(hash(p),h,p);row.status='PASS';
 }catch(error){row.error=String(error.stack??error);}
 finally{
  const cleanupErrors=[],ownedSession=row.sessionId??row.calls.findLast(c=>c.args[1]==='player.diagnostics.start'&&c.value?.ok)?.value.value.sessionId;
  const alreadyClosed=ownedSession&&row.calls.some(c=>c.args[1]==='player.diagnostics.stop'&&c.value?.ok&&c.value.value.sessionId===ownedSession&&c.value.value.state==='CLOSED');
  try{if(ownedSession&&!alreadyClosed){row.forcedCleanup=true;row.cleanup=await js(`window.aiGameStudio.workspace.playerDiagnostic(${q(job.root)},'player.diagnostics.stop',{sessionId:${q(ownedSession)},mode:'force'})`);assert(row.cleanup.ok);}}catch(error){cleanupErrors.push({stage:'owned-session',error:String(error.stack??error)});}
  try{if(observer)await observer.close();}catch(error){cleanupErrors.push({stage:'cpu-observer',error:String(error.stack??error)});}
  try{row.projectClose=await js('window.aiGameStudio.projects.close()');assert(row.projectClose.ok);}catch(error){cleanupErrors.push({stage:'private-project',error:String(error.stack??error)});}
  if(cleanupErrors.length){row.status='FAIL';row.cleanupError=cleanupErrors;}
  row.elapsedMs=performance.now()-began;if(row.elapsedMs>contract.limits.cellSeconds*1000){row.status='FAIL';row.deadlineExceeded=true;}row.journalBytes=journalBytes;row.versions=process.versions;flush();console.log(q({id:row.id,status:row.status,elapsedMs:row.elapsedMs,slots:row.slots.length,error:row.error,cleanupError:row.cleanupError}));
  process.exitCode=row.status==='PASS'?0:1;app.quit();
 }
}
app.on('browser-window-created',(_event,window)=>{if(win)return;win=window;window.once('ready-to-show',()=>window.showInactive());win.webContents.once('did-finish-load',()=>void probe());});
await import(pathToFileURL(resolve(job.appRoot,'dist/electron/main/main.js')).href);
