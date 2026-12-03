import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { createServer } from 'node:net';
import { appendFileSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { hashFile } from '../engine/evidence.ts';
const file=resolve(process.argv[2]),p=JSON.parse(readFileSync(file,'utf8'));
assert.equal(p.identity,'n08-native-preview-studio/1');
for(const [path,hash]of Object.entries(p.hashes))assert.equal(hashFile(path),hash,path);
const out=mkdtempSync(join(dirname(file),'capture-')),report={status:'RUNNING',cases:[],harness:{path:import.meta.filename,sha256:hashFile(import.meta.filename)}},owned=new Map();
const server=createServer();await new Promise(r=>server.listen(0,'127.0.0.1',r));const port=server.address().port;await new Promise(r=>server.close(r));
let child,exit,cdp,ended=false;
async function connect(url){const ws=new WebSocket(url);await new Promise((yes,no)=>{ws.addEventListener('open',yes,{once:true});ws.addEventListener('error',no,{once:true});});let id=0;const waiting=new Map();ws.addEventListener('close',()=>{for(const q of waiting.values()){clearTimeout(q.timer);q.reject(Error('CDP_CLOSED'));}waiting.clear();});ws.addEventListener('message',event=>{const v=JSON.parse(event.data),q=waiting.get(v.id);if(!q)return;waiting.delete(v.id);clearTimeout(q.timer);v.error?q.reject(Error(JSON.stringify(v.error))):q.resolve(v.result);});return {call(method,params={}){return new Promise((resolve,reject)=>{const next=++id,timer=setTimeout(()=>{waiting.delete(next);reject(Error('CDP_TIMEOUT:'+method));},75000);waiting.set(next,{resolve,reject,timer});ws.send(JSON.stringify({id:next,method,params}));});},close(){for(const q of waiting.values()){clearTimeout(q.timer);q.reject(Error('CDP_CLOSED'));}waiting.clear();ws.close();}};}
async function evaluate(expression){const r=await cdp.call('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});assert(!r.exceptionDetails,JSON.stringify(r.exceptionDetails));return r.result.value;}
async function wait(expression,ms=75000){const deadline=performance.now()+ms;while(performance.now()<deadline&&!ended){if(await evaluate(expression))return;await delay(100);}throw Error('WAIT_FAILED:'+expression);}
async function click(selector){assert(await evaluate(`(()=>{const e=document.querySelector(${JSON.stringify(selector)});if(!e||e.disabled)return false;e.click();return true;})()`),'UI_MISSING_OR_DISABLED:'+selector);}
async function command(action,input={}){
 const deadline=performance.now()+5000;
 for(;;){
  const r=await evaluate(`window.aiGameStudio.workspace.nativePreview(${JSON.stringify(p.project)},${JSON.stringify('player.preview.'+action)},${JSON.stringify(input)})`);
  // The UI has its own status poll. Only retry this idempotent read's explicit
  // single-flight rejection; operation failures and the original assertions remain fatal.
  if(action==='status'&&!r.ok&&r.error?.code==='NATIVE_PREVIEW_BRIDGE_BUSY'&&performance.now()<deadline){report.statusReadContention=(report.statusReadContention??0)+1;await delay(25);continue;}
  assert(r.ok,JSON.stringify(r.error));return r.value;
 }
}
async function menu(name,item){assert(await evaluate(`(()=>{const e=[...document.querySelectorAll('.main-menu button')].find(x=>x.textContent.trim()===${JSON.stringify(name)});e?.click();return !!e;})()`));assert(await evaluate(`(()=>{const e=[...document.querySelectorAll('.main-menu-popup button')].find(x=>x.textContent.trim()===${JSON.stringify(item)});e?.click();return !!e;})()`));}
function snapshot(){const data=JSON.parse(execFileSync('python',['-X','utf8',resolve('scripts/engine/r18-owned-process-snapshot.py'),'snapshot',String(child.pid)],{encoding:'utf8',windowsHide:true}));for(const r of data.processes)if(r.status==='MEASURED')owned.set(`${r.pid}:${r.birth}`,{pid:r.pid,birth:r.birth,name:r.name});return data;}
function nativeRows(s){return s.processes.filter(r=>r.status==='MEASURED'&&r.name.toLowerCase()==='ai-game-player.exe');}
async function check(name,body){const row={name,status:'RUNNING'};report.cases.push(row);row.evidence=await body();row.status='PASS';}
try{
 const env={...process.env,NODE_OPTIONS:'',AIGAME_STUDIO_ROOT:p.app,AIGAME_STUDIO_USER_DATA:join(out,'profile'),AIGAME_COMPUTE_SERVICE_DIRECTORY:join(out,'compute'),AIGAME_STUDIO_UI2_GATE_PROJECT:p.project};delete env.ELECTRON_RUN_AS_NODE;
 child=spawn(p.bootstrap,['--development',p.electron,p.entry,'--remote-debugging-address=127.0.0.1','--remote-debugging-port='+port],{env,windowsHide:true});
 exit=new Promise((r,j)=>{child.once('error',j);child.once('exit',(code,signal)=>{ended=true;r({code,signal});});});
 for(const [name,stream]of [['stdout',child.stdout],['stderr',child.stderr]]){const path=join(out,name+'.log');writeFileSync(path,'');stream.on('data',bytes=>appendFileSync(path,bytes));}
 let target;const deadline=performance.now()+90000;while(performance.now()<deadline&&!ended){try{target=(await(await fetch(`http://127.0.0.1:${port}/json`)).json()).find(t=>t.type==='page'&&t.url.startsWith('file:'));if(target)break;}catch{}await delay(100);}assert(target);cdp=await connect(target.webSocketDebuggerUrl);await wait('!!document.querySelector(".titlebar-run")');
 await check('ordinary-toolbar-single-native-owner',async()=>{
   await click('.titlebar-run button[title="运行游戏"]');await wait('document.querySelector("[data-native-preview]")?.dataset.nativePreview==="running"');
   const state=await command('status'),processes=snapshot();assert.equal(nativeRows(processes).length,1);assert(!processes.processes.some(r=>r.status==='MEASURED'&&r.name.toLowerCase()==='game-runtime.exe'));
   assert.equal(await evaluate('document.querySelectorAll(".game-runtime-editor .engine-viewport-webgl").length'),0);
   const legacy=await evaluate('window.aiGameStudio.workspace.execute("runtime.start",{})');assert(!legacy.ok);assert.equal(legacy.error.code,'NATIVE_PREVIEW_OWNS_GAME');
   return {state,processes,legacy};
 });
 await check('toolbar-pause-step-resume',async()=>{
   await click('.titlebar-run button[title="暂停"]');await wait('document.querySelector("[data-native-preview]")?.dataset.nativePreview==="paused"');const paused=await command('status');
   await delay(200);assert.equal((await command('status')).tick,paused.tick);
   await click('.titlebar-run button[title="单步执行一个固定 Tick"]');await wait(`document.querySelector('[data-native-preview] .runtime-summary-grid strong')?.textContent===${JSON.stringify(String(paused.tick+1))}`);const step=await command('status');assert.equal(step.tick,paused.tick+1);
   await click('.titlebar-run button[title="继续游戏"]');await wait('document.querySelector("[data-native-preview]")?.dataset.nativePreview==="running"');await delay(200);const resumed=await command('status');assert(resumed.tick>step.tick);return{paused,step,resumed};
 });
 await check('toolbar-restart-and-stop',async()=>{
   const before=await command('status');await click('.titlebar-run button[title="从初始 Scene 重新启动运行会话"]');await wait(`(async()=>{const r=await window.aiGameStudio.workspace.nativePreview(${JSON.stringify(p.project)},'player.preview.status');return r.ok&&r.value.status==='running'&&r.value.owner!==${JSON.stringify(before.owner)};})()`);
   const after=await command('status'),processes=snapshot();assert.equal(nativeRows(processes).length,1);assert.notEqual(after.owner,before.owner);
   assert.equal(await evaluate('document.querySelector(".status-bar").textContent.includes("running · Tick")'),true);
   const geometry=await evaluate('(()=>{const e=document.querySelector("[data-native-preview] .runtime-summary-grid");return e.getBoundingClientRect().height;})()');assert(geometry>0&&geometry<120);
   const image=await cdp.call('Page.captureScreenshot',{format:'png'});writeFileSync(join(out,'workbench.png'),Buffer.from(image.data,'base64'));
   await click('.titlebar-run button[title="停止"]');await wait('document.querySelector("[data-native-preview]")?.dataset.nativePreview==="stopped"');const stopped=await command('status');assert(stopped.processRetired&&stopped.terminal&&!stopped.forced);assert.equal(nativeRows(snapshot()).length,0);return{before,after,stopped,processes};
 });
 await check('ordinary-stop-during-preparation',async()=>{
   await click('.titlebar-run button[title="运行游戏"]');await wait('document.querySelector("[data-native-preview]")?.dataset.nativePreview==="preparing"',5000);
   await click('.titlebar-run button[title="停止"]');await wait('document.querySelector("[data-native-preview]")?.dataset.nativePreview==="stopped"');
   const stopped=await command('status');assert(stopped.processRetired&&!stopped.forced);assert.equal(stopped.error,null);await wait("!document.querySelector('.titlebar-run button[title=\"运行游戏\"]').disabled");return stopped;
 });
 await check('native-window-close-retires-host',async()=>{
   await click('.titlebar-run button[title="运行游戏"]');await wait('document.querySelector("[data-native-preview]")?.dataset.nativePreview==="running"');const row=nativeRows(snapshot())[0];assert(row);
   const close=JSON.parse(execFileSync('python',['-X','utf8',resolve('scripts/engine-product/close-owned-native-preview.py'),String(row.pid),String(row.birth),JSON.parse(readFileSync(join(p.project,'project.aigame.json'),'utf8')).name],{encoding:'utf8',windowsHide:true}));
   await wait('document.querySelector("[data-native-preview]")?.dataset.nativePreview==="stopped"');const state=await command('status');assert(state.processRetired&&state.terminal&&!state.forced);assert.equal(state.error,null);return{close,state};
 });
 if(process.argv.includes('--quit-active')) await check('app-close-retires-active-preview',async()=>{
   await click('.titlebar-run button[title="运行游戏"]');await wait('document.querySelector("[data-native-preview]")?.dataset.nativePreview==="running"');const processes=snapshot();assert.equal(nativeRows(processes).length,1);
   await evaluate('void window.aiGameStudio.window.close();true').catch(()=>{});const ended=await Promise.race([exit,delay(15000).then(()=>null)]);assert.deepEqual(ended,{code:0,signal:null});return{processes,exit:ended};
 });
 else await check('project-close-retires-preview-before-workspace',async()=>{
   await click('.titlebar-run button[title="运行游戏"]');await wait('document.querySelector("[data-native-preview]")?.dataset.nativePreview==="running"');const processes=snapshot();assert.equal(nativeRows(processes).length,1);
   await menu('文件','关闭项目');await wait('!!document.querySelector(".start-shell")');const after=snapshot();assert.equal(nativeRows(after).length,0);return{processes,after};
 });
 if(!ended)await evaluate('void window.aiGameStudio.window.close();true').catch(()=>{});report.exit=await Promise.race([exit,delay(15000).then(()=>null)]);assert.deepEqual(report.exit,{code:0,signal:null});
 const owners=join(out,'owned.json');writeFileSync(owners,JSON.stringify([...owned.values()]));report.retirement=JSON.parse(execFileSync('python',['-X','utf8',resolve('scripts/engine/r18-owned-process-snapshot.py'),'retirement',owners],{encoding:'utf8',windowsHide:true}));assert.deepEqual(report.retirement.alive,[]);report.status='PASS_ORDINARY_LIFECYCLE_NOT_PERFORMANCE';
}catch(error){report.status='FAIL';report.error=String(error.stack??error);process.exitCode=1;}
finally{if(cdp&&!ended){await command('stop').catch(()=>{});await evaluate('void window.aiGameStudio.window.close();true').catch(()=>{});}if(child&&!ended){report.cleanupExit=await Promise.race([exit,delay(15000).then(()=>null)]);if(!ended){report.forcedCleanup=true;execFileSync('taskkill.exe',['/PID',String(child.pid),'/T','/F'],{windowsHide:true});await exit;}}cdp?.close();writeFileSync(join(out,'result.json'),JSON.stringify(report,null,2));console.log(JSON.stringify({out,status:report.status,error:report.error}));}
