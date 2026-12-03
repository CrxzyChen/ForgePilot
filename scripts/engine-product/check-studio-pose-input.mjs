import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { createServer } from 'node:net';
import { appendFileSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { hashFile } from '../engine/evidence.ts';
const file=resolve(process.argv[2]),p=JSON.parse(readFileSync(file,'utf8'));
assert.equal(p.identity,'studio-ordinary-pose-input/1');
for(const [path,hash]of Object.entries(p.hashes))assert.equal(hashFile(path),hash,path);
const out=mkdtempSync(join(dirname(file),'capture-')),report={status:'RUNNING',prepared:file,preparedSha256:hashFile(file),cases:[],harness:{path:import.meta.filename,sha256:hashFile(import.meta.filename)}},owned=new Map();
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

 await click('.titlebar-run button[title="运行游戏"]');
 await wait('document.querySelector("[data-native-preview]")?.dataset.nativePreview==="running"');
 const processes=snapshot(),players=nativeRows(processes);assert.equal(players.length,1);
 assert(!processes.processes.some(r=>r.status==='MEASURED'&&r.name.toLowerCase()==='game-runtime.exe'));
 assert.equal(await evaluate('document.querySelectorAll(".game-runtime-editor .engine-viewport-webgl").length'),0);
 const player=players[0];report.processes=processes;
 const started=performance.now();
 for(;;){const status=await command('status');assert.equal(status.status,'running');assert(!status.error&&!status.overloadObserved);if(status.tick>=720){report.beforeInput=status;break;}assert(performance.now()-started<90000,'SOURCE_TICK_WARMUP_TIMEOUT');await delay(100);}
 const inputOut=join(out,'input');
 const capture=await new Promise((accept,reject)=>{
  const c=spawn('python',['-X','utf8',resolve('scripts/engine-product/collect-studio-pose-input.py'),p.poseSource,String(player.pid),String(player.birth),inputOut,String(report.beforeInput.tick)],{windowsHide:true});
  let stdout='',stderr='';const timer=setTimeout(()=>{c.kill();reject(Error('INPUT_OBSERVER_TIMEOUT'));},30000);
  c.stdout.on('data',v=>{stdout=(stdout+v).slice(-65536);});c.stderr.on('data',v=>{stderr=(stderr+v).slice(-65536);});
  c.once('error',e=>{clearTimeout(timer);reject(e);});c.once('close',(code,signal)=>{clearTimeout(timer);accept({code,signal,stdout,stderr});});
 });
 report.capture=capture;assert.equal(capture.code,0,capture.stderr+capture.stdout);
 const inputPath=join(inputOut,'result.json'),input=JSON.parse(readFileSync(inputPath,'utf8'));
 assert.equal(input.status,'MEASURED');assert.equal(input.qualification,'PASS_IK_POSE_INPUT');assert.equal(input.samples.length,120);assert.deepEqual(input.failures,[]);assert.deepEqual(input.skips,[]);
 report.input={path:inputPath,sha256:hashFile(inputPath),samples:120,inputP95Ms:input.inputP95Ms,inputMaxMs:input.inputMaxMs,closeMs:input.closeMs};
 await wait('document.querySelector("[data-native-preview]")?.dataset.nativePreview==="stopped"');
 report.stopped=await command('status');assert(report.stopped.processRetired&&!report.stopped.forced&&!report.stopped.error);
 for(const key of ['workerReleased','audioReleased','rendererReleased','windowReleased'])assert.equal(report.stopped.terminal[key],true);
 assert.equal(nativeRows(snapshot()).length,0);
 report.cases.push({name:'ordinary-studio-toolbar-pose-input120-and-close',status:'PASS'});
 report.qualification=input.inputP95Ms<=100?'PASS_POSTED_COMPOSED_PIXEL':'FAIL_POSTED_COMPOSED_PIXEL';
 assert(input.inputP95Ms<=100,'INPUT_P95_EXCEEDS_100MS');
 if(!ended)await evaluate('void window.aiGameStudio.window.close();true').catch(()=>{});report.exit=await Promise.race([exit,delay(15000).then(()=>null)]);assert.deepEqual(report.exit,{code:0,signal:null});
 const owners=join(out,'owned.json');writeFileSync(owners,JSON.stringify([...owned.values()]));report.retirement=JSON.parse(execFileSync('python',['-X','utf8',resolve('scripts/engine/r18-owned-process-snapshot.py'),'retirement',owners],{encoding:'utf8',windowsHide:true}));assert.deepEqual(report.retirement.alive,[]);report.status='PASS_ORDINARY_STUDIO_POSE_INPUT';
}catch(error){report.status='FAIL';report.error=String(error.stack??error);process.exitCode=1;}
finally{if(cdp&&!ended){await command('stop').catch(()=>{});await evaluate('void window.aiGameStudio.window.close();true').catch(()=>{});}if(child&&!ended){report.cleanupExit=await Promise.race([exit,delay(15000).then(()=>null)]);if(!ended){report.forcedCleanup=true;execFileSync('taskkill.exe',['/PID',String(child.pid),'/T','/F'],{windowsHide:true});await exit;}}cdp?.close();writeFileSync(join(out,'result.json'),JSON.stringify(report,null,2));console.log(JSON.stringify({out,status:report.status,error:report.error}));}
