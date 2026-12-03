import assert from 'node:assert/strict';
import {spawn,execFileSync} from 'node:child_process';
import {createServer} from 'node:net';
import {appendFileSync,copyFileSync,existsSync,mkdirSync,mkdtempSync,readFileSync,writeFileSync} from 'node:fs';
import {dirname,join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile,readJson,runEngineGate} from './evidence.ts';
import {validateViewportGeometry,viewportGeometryExpression} from './r18-viewport-geometry.mjs';

const profilePath=resolve(process.argv[2]??'docs/testing/R18-ACTUAL-VIEWPORT-GEOMETRY-v1.json'),profile=readJson(profilePath);
const deliveryPath=resolve(profile.candidate),delivery=readJson(deliveryPath),seedProfilePath=resolve('docs/testing/R18-WORKBENCH-LONG-RUN-v1.json'),seedProfile=readJson(seedProfilePath);
assert.equal(hashFile(seedProfile.sourceJourney.path),seedProfile.sourceJourney.sha256);
const seeds=readJson(seedProfile.sourceJourney.path),target=profile.target;
const base=resolve('artifacts/engine-functional/r18-actual-viewport');mkdirSync(base,{recursive:true});
const out=mkdtempSync(join(base,'run-')),artifacts=[],rows=[],inputs=new Set([process.argv[1],profilePath,deliveryPath,seedProfilePath,seedProfile.sourceJourney.path,profile.contract,profile.baseline,process.execPath,'scripts/engine/r18-viewport-geometry.mjs']);
for(const[p,h]of Object.entries({...delivery.sources,...delivery.copied,...delivery.hashes})){assert.equal(hashFile(p),h,p);inputs.add(p);}
const wrapper=resolve('scripts/engine/r18-viewport-window-main.mjs'),probe=resolve('scripts/engine/r18-owned-process-snapshot.py');inputs.add(wrapper);inputs.add(probe);
const parent=resolve('artifacts/engine-functional/r18-ik-candidate-windows/prepared-dwtdyeto/3d/main.mjs');inputs.add(parent);
const parentCode=readFileSync(parent,'utf8'),start=parentCode.indexOf('const records=[]');assert(start>0);
let bootstrapCode=parentCode.slice(start),oldOutput=JSON.stringify(resolve('artifacts/engine-functional/r18-ik-candidate-windows/prepared-dwtdyeto/3d/phases.json'));
assert.equal(bootstrapCode.split(oldOutput).length,2);bootstrapCode=bootstrapCode.replace(oldOutput,'process.env.R18_GEOMETRY_PHASES');
if(profile.bootstrapOriginalRoot){const oldUri=new URL('file:///'+profile.bootstrapOriginalRoot.replaceAll('\\','/')).href;const newUri=new URL('file:///'+delivery.applicationRoot.replaceAll('\\','/')).href;assert.equal(bootstrapCode.split(oldUri).length,2);bootstrapCode=bootstrapCode.replace(oldUri,newUri);}
const bootstrap=join(out,'candidate-bootstrap.mjs');writeFileSync(bootstrap,"import {app} from 'electron';import {writeFileSync} from 'node:fs';\n"+bootstrapCode);inputs.add(bootstrap);
const raw=join(out,'observations.json');artifacts.push(raw);
const save=()=>writeFileSync(raw,JSON.stringify({identity:profile.identity,rows,qualification:'NOT_RUN',formalAdmission:false},null,2));save();
const baseline=readJson(profile.baseline).rows[0].canvas;
assert.deepEqual([baseline.width,baseline.height,baseline.dpr],[623,260,1]);
const jobs=target.presets.map(preset=>{
 const seed=seeds.find(s=>s.id===preset);assert.equal(seed.status,'PASS');const folder=join(out,preset),root=join(folder,'project');
 for(const[p,h]of Object.entries(seed.completedSource)){const from=join(seed.root,p),to=join(root,p);assert.equal(hashFile(from),h);mkdirSync(dirname(to),{recursive:true});copyFileSync(from,to);inputs.add(from);inputs.add(to);}
 return{preset,folder,root,sourceHashes:seed.completedSource};
});
const delay=ms=>new Promise(r=>setTimeout(r,ms));
async function port(){const s=createServer();await new Promise(r=>s.listen(0,'127.0.0.1',r));const p=s.address().port;await new Promise(r=>s.close(r));return p;}
async function connect(url){const ws=new WebSocket(url);await new Promise((r,j)=>{ws.addEventListener('open',r,{once:true});ws.addEventListener('error',j,{once:true});});let id=0;const pending=new Map();ws.addEventListener('message',e=>{const m=JSON.parse(e.data),p=pending.get(m.id);if(p){pending.delete(m.id);clearTimeout(p.timer);m.error?p.reject(Error(JSON.stringify(m.error))):p.resolve(m.result);}});return{call:(method,params={})=>new Promise((resolve,reject)=>{const n=++id,timer=setTimeout(()=>{pending.delete(n);reject(Error('CDP_TIMEOUT:'+method));},20000);pending.set(n,{resolve,reject,timer});ws.send(JSON.stringify({id:n,method,params}));}),close(){for(const p of pending.values()){clearTimeout(p.timer);p.reject(Error('CDP_CLOSED'));}pending.clear();ws.close();}};}
await runEngineGate('R18','r18-engine-qualification/1','actual-viewport-geometry','ACTUAL_GAME_VIEWPORT_GEOMETRY_NOT_FRAME_PERFORMANCE',jobs.map(job=>({id:'actual-720p/'+job.preset,async run(){
 const request=join(job.folder,'request.json'),response=join(job.folder,'geometry.json'),phases=join(job.folder,'phases.json'),debugPort=await port();
 writeFileSync(request,JSON.stringify({serial:0,width:2000,height:1280}));artifacts.push(request,response,phases);
 const env={...process.env,NODE_OPTIONS:'',AIGAME_STUDIO_ROOT:delivery.applicationRoot,AIGAME_STUDIO_USER_DATA:join(job.folder,'user'),AIGAME_COMPUTE_SERVICE_DIRECTORY:join(job.folder,'compute'),AIGAME_STUDIO_UI2_GATE_PROJECT:job.root,R18_GEOMETRY_REQUEST:request,R18_GEOMETRY_RESPONSE:response,R18_GEOMETRY_PHASES:phases,R18_CANDIDATE_BOOTSTRAP:bootstrap};delete env.ELECTRON_RUN_AS_NODE;
 const child=spawn(delivery.runtimeExecutable,[wrapper,'--remote-debugging-port='+debugPort],{env,windowsHide:true,stdio:['ignore','pipe','pipe']});let terminal=false,cdp,normal=false;const exit=new Promise(r=>child.once('exit',(code,signal)=>{terminal=true;r({code,signal});}));
 const row={preset:job.preset,pid:child.pid,status:'RUNNING',attempts:[]};rows.push(row);save();const owners=new Map();
 for(const[name,stream]of[['stdout',child.stdout],['stderr',child.stderr]]){const p=join(job.folder,name+'.log');writeFileSync(p,'');artifacts.push(p);let bytes=0;stream.on('data',b=>{bytes+=b.length;if(bytes<=4*1024*1024)appendFileSync(p,b);else row.logOverflow=true;});}
 async function evaluate(expression){const r=await cdp.call('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});assert(!r.exceptionDetails,JSON.stringify(r.exceptionDetails));return r.result.value;}
 async function wait(expression){const end=performance.now()+60000;while(performance.now()<end&&!terminal){if(await evaluate(expression))return;await delay(100);}throw Error('UI_WAIT:'+expression);}
 async function command(name,args={}){const r=await evaluate(`window.aiGameStudio.workspace.execute(${JSON.stringify(name)},${JSON.stringify(args)})`);assert(r.ok,JSON.stringify(r.error));return r.value.data;}
 async function click(selector,text){assert(await evaluate(`(()=>{const e=[...document.querySelectorAll(${JSON.stringify(selector)})].find(x=>x.textContent.trim()===${JSON.stringify(text)});if(!e||e.disabled)return false;e.click();return true;})()`));}
 function processSnapshot(){const r=JSON.parse(execFileSync('python',[probe,'snapshot',String(child.pid)],{encoding:'utf8',windowsHide:true,timeout:30000}));for(const p of r.processes)if(p.status==='MEASURED'){owners.set(p.pid+':'+p.birth,{pid:p.pid,birth:p.birth,name:p.name});if(p.name.toLowerCase()==='game-runtime.exe'){const image=JSON.parse(execFileSync('python',['-c','import sys,json,psutil; p=psutil.Process(int(sys.argv[1])); print(json.dumps(dict(path=p.exe(),birth=p.create_time())))',String(p.pid)],{encoding:'utf8',windowsHide:true,timeout:10000}));assert.equal(image.birth,p.birth);assert.equal(resolve(image.path).toLowerCase(),resolve(delivery.applicationRoot,'target/debug/game-runtime.exe').toLowerCase());assert.equal(hashFile(image.path),delivery.nativeRuntime.sha256);row.nativeImage={...image,sha256:hashFile(image.path)};}}return r;}
 try{
  const end=performance.now()+90000;let page;while(performance.now()<end&&!terminal){try{page=(await(await fetch(`http://127.0.0.1:${debugPort}/json`)).json()).find(p=>p.type==='page'&&p.url.startsWith('file:'));if(page)break;}catch{}await delay(100);}assert(page,'PRIVATE_RENDERER_MISSING');cdp=await connect(page.webSocketDebuggerUrl);
  row.rendererUrl=page.url;
  if(delivery.rendererEntry)assert.equal(page.url,pathToFileURL(delivery.rendererEntry).href,'Current renderer entry must actually be loaded');
  await wait('!!document.querySelector(".main-menu")');await click('.main-menu button','运行');await click('.main-menu-popup button','Player 诊断');
  row.initial=await command('runtime.start',{ticks:1,continuous:false,seed:seedProfile.seed,recordInputs:false});assert.equal(row.initial.tick,1);
  await wait('!!document.querySelector(".game-runtime-editor .engine-viewport-webgl[data-render-tick]")');row.processes=processSnapshot();assert(row.nativeImage);
  if(profile.ordinaryExpandedPreview){
   row.normalGeometry=await evaluate(viewportGeometryExpression);
   await evaluate('window.__r18OriginalCanvas=document.querySelector(".game-runtime-editor .engine-viewport-webgl");window.__r18OriginalDetails=document.querySelector("#runtime-document-details");true');
   await click('.runtime-preview-toggle','展开预览');
   await wait('document.querySelector(".runtime-preview-toggle")?.getAttribute("aria-pressed")==="true"');
   assert(await evaluate('window.__r18OriginalCanvas===document.querySelector(".game-runtime-editor .engine-viewport-webgl")&&window.__r18OriginalDetails===document.querySelector("#runtime-document-details")&&window.__r18OriginalDetails.hidden'));
  }
  let fitted=false;
  for(let serial=0;serial<=4;serial++){
   await delay(250);const measured=await evaluate(viewportGeometryExpression),native=readJson(response);row.attempts.push({serial,native,measured});save();assert.equal(native.status,'ACTUAL_WINDOW');assert.equal(native.serial,serial);
   if(measured?.width===target.width&&measured?.height===target.height){validateViewportGeometry(measured,target);row.geometry=measured;row.window=native;fitted=true;break;}
   assert(measured&&serial<4,'ORDINARY_LAYOUT_CANNOT_REACH_720P');writeFileSync(request,JSON.stringify({serial:serial+1,width:native.content.width+target.width-measured.width,height:native.content.height+target.height-measured.height}));
   const deadline=performance.now()+3000;while(performance.now()<deadline){await delay(25);const r=readJson(response);if(r.serial===serial+1||r.status!=='ACTUAL_WINDOW')break;}
  }
  assert(fitted);const bounds=row.window.bounds,area=row.window.display.workArea;
  assert(bounds.x>=area.x&&bounds.y>=area.y&&bounds.x+bounds.width<=area.x+area.width&&bounds.y+bounds.height<=area.y+area.height,'NATIVE_WINDOW_CLIPPED');
  const before=await command('runtime.read_state');assert.deepEqual([before.sessionId,before.generation,before.tick],[row.initial.sessionId,row.initial.generation,1]);
  row.after=await command('runtime.advance_ticks',{sessionId:before.sessionId,generation:before.generation,expectedTick:before.tick,ticks:8});assert.equal(row.after.tick,9);
  await wait('document.querySelector(".game-runtime-editor .engine-viewport-webgl")?.dataset.renderTick==="9"');row.finalGeometry=await evaluate(viewportGeometryExpression);validateViewportGeometry(row.finalGeometry,target);
  const rect=row.finalGeometry.rect,capture=await cdp.call('Page.captureScreenshot',{format:'png',captureBeyondViewport:false,clip:{x:rect.x,y:rect.y,width:rect.width,height:rect.height,scale:1}}),png=Buffer.from(capture.data,'base64');assert.deepEqual([png.readUInt32BE(16),png.readUInt32BE(20)],[1280,720]);
  const screenshot=join(job.folder,'viewport.png');writeFileSync(screenshot,png);artifacts.push(screenshot);row.screenshot={path:screenshot,sha256:hashFile(screenshot)};
  if(profile.ordinaryExpandedPreview){
   await click('.runtime-preview-toggle','恢复布局');await wait('document.querySelector(".runtime-preview-toggle")?.getAttribute("aria-pressed")==="false"');
   assert(await evaluate('window.__r18OriginalCanvas===document.querySelector(".game-runtime-editor .engine-viewport-webgl")&&window.__r18OriginalDetails===document.querySelector("#runtime-document-details")&&!window.__r18OriginalDetails.hidden'));
   const restored=await command('runtime.read_state');assert.deepEqual([restored.sessionId,restored.generation,restored.tick],[row.after.sessionId,row.after.generation,9]);
   row.layoutRestoredWithoutRemount=true;
   if(job.preset==='2d'){
    row.uiLayoutChecks=[];
    for(const review of[{serial:5,width:960,height:720,zoom:1},{serial:6,width:1440,height:1080,zoom:1.5}]){
     writeFileSync(request,JSON.stringify({...review,mode:'ui-layout-check'}));
     const deadline=performance.now()+3000;while(performance.now()<deadline){await delay(25);if(readJson(response).serial===review.serial)break;}
     await delay(250);const native=readJson(response);assert.equal(native.serial,review.serial);assert.equal(native.zoomFactor,review.zoom);
     await evaluate('document.querySelector(".runtime-preview-toggle").focus({preventScroll:true});true');
     await cdp.call('Input.dispatchKeyEvent',{type:'keyDown',key:'Enter',code:'Enter',windowsVirtualKeyCode:13,text:'\r',unmodifiedText:'\r'});await cdp.call('Input.dispatchKeyEvent',{type:'keyUp',key:'Enter',code:'Enter',windowsVirtualKeyCode:13});
     await wait('document.querySelector(".runtime-preview-toggle")?.getAttribute("aria-pressed")==="true"');
     const layout=await evaluate('(()=>{const b=document.querySelector(".runtime-preview-toggle"),r=b.getBoundingClientRect(),s=getComputedStyle(b);return{rect:r.toJSON(),width:innerWidth,height:innerHeight,scrollWidth:document.documentElement.scrollWidth,focused:document.activeElement===b,fontSize:s.fontSize,outlineStyle:s.outlineStyle,canvasPreserved:window.__r18OriginalCanvas===document.querySelector(".engine-viewport-webgl"),detailsPreserved:window.__r18OriginalDetails===document.querySelector("#runtime-document-details")};})()');
     assert(layout.focused&&layout.canvasPreserved&&layout.detailsPreserved);assert(layout.rect.x>=0&&layout.rect.y>=0&&layout.rect.right<=layout.width&&layout.rect.bottom<=layout.height);assert(layout.scrollWidth<=layout.width);assert.equal(layout.fontSize,'10px');assert.notEqual(layout.outlineStyle,'none');
     const capture=await cdp.call('Page.captureScreenshot',{format:'png'}),path=join(job.folder,'layout-'+review.zoom+'.png');writeFileSync(path,Buffer.from(capture.data,'base64'));artifacts.push(path);
     row.uiLayoutChecks.push({review,native,layout,screenshot:{path,sha256:hashFile(path)},scope:'UI_ZOOM_REVIEW_NOT_NATIVE_DPI_OR_FRAME_QUALIFICATION'});
     await click('.runtime-preview-toggle','恢复布局');await wait('document.querySelector(".runtime-preview-toggle")?.getAttribute("aria-pressed")==="false"');
    }
   }
  }
  row.stopped=await command('runtime.stop');assert.equal(row.stopped.status,'stopped');for(const[p,h]of Object.entries(job.sourceHashes))assert.equal(hashFile(join(job.root,p)),h);row.sourcePreserved=true;
  await click('.main-menu button','文件');await click('.main-menu-popup button','关闭项目');await wait('!!document.querySelector(".start-shell")');await evaluate('void window.aiGameStudio.window.close();true').catch(()=>{});
  row.exit=await Promise.race([exit,delay(15000).then(()=>null)]);assert.deepEqual(row.exit,{code:0,signal:null});
  const identities=join(job.folder,'owned.json');writeFileSync(identities,JSON.stringify([...owners.values()]));artifacts.push(identities);
  const deadline=performance.now()+15000;do{row.retirement=JSON.parse(execFileSync('python',[probe,'retirement',identities],{encoding:'utf8',windowsHide:true,timeout:30000}));if(!row.retirement.alive.length)break;await delay(250);}while(performance.now()<deadline);
  assert.deepEqual(row.retirement.alive,[]);assert(!row.logOverflow);normal=true;row.status='PASS';save();return{width:1280,height:720,backingAndDrawingBufferMatch:true,normalExit:true,retiredOwners:owners.size,orderedTick:9};
 }catch(e){row.status='FAIL';row.error=String(e.stack??e);if(cdp&&!terminal)try{const screenshot=await cdp.call('Page.captureScreenshot',{format:'png'});const p=join(job.folder,'failure.png');writeFileSync(p,Buffer.from(screenshot.data,'base64'));artifacts.push(p);}catch{}save();throw e;}
 finally{if(!normal&&cdp&&!terminal){try{await command('runtime.stop');}catch{}try{await evaluate('void window.aiGameStudio.window.close();true');}catch{}}if(!terminal){const timer=setTimeout(()=>{row.forcedCleanup=true;child.kill();},15000);row.cleanupExit=await exit;clearTimeout(timer);}cdp?.close();save();}
}})),[...inputs],()=>artifacts);
console.log(JSON.stringify({raw,out}));
