import assert from 'node:assert/strict';
import {spawn,execFileSync} from 'node:child_process';
import {createServer} from 'node:net';
import {appendFileSync,existsSync,mkdtempSync,writeFileSync} from 'node:fs';
import {dirname,join,resolve} from 'node:path';
import {hashFile,readJson,runEngineGate} from './evidence.ts';

const preparedPath=resolve(process.argv[2]),p=readJson(preparedPath);
for(const [file,h]of Object.entries({...p.sourceHashes,...p.artifactHashes}))assert.equal(hashFile(file),h,file);
const out=mkdtempSync(join(dirname(preparedPath),'capture-')),raw=join(out,'result.json'),ledgerPath=join(out,'ledger.json');
const geometryPath=join(out,'geometry.json'),probe=resolve('scripts/engine/r18-owned-process-snapshot.py');
const delay=ms=>new Promise(r=>setTimeout(r,ms));
const server=createServer();await new Promise(r=>server.listen(0,'127.0.0.1',r));const port=server.address().port;await new Promise(r=>server.close(r));
let cdp,child,terminal=false,exitPromise,normal=false;
const state={status:'NOT_STARTED',qualification:'NOT_RUN',formalAdmission:false},owned=new Map();
const artifacts=[raw];const save=()=>writeFileSync(raw,JSON.stringify(state,null,2));save();
async function connect(url){const ws=new WebSocket(url);await new Promise((r,j)=>{ws.addEventListener('open',r,{once:true});ws.addEventListener('error',j,{once:true});});let id=0;const waiting=new Map();ws.addEventListener('message',e=>{const m=JSON.parse(e.data),w=waiting.get(m.id);if(w){waiting.delete(m.id);clearTimeout(w.timer);if(m.error)w.reject(Error(JSON.stringify(m.error)));else w.resolve(m.result);}});return{call:(method,params={})=>new Promise((resolve,reject)=>{const n=++id;const timer=setTimeout(()=>{waiting.delete(n);reject(Error('CDP_TIMEOUT:'+method));},20000);waiting.set(n,{resolve,reject,timer});ws.send(JSON.stringify({id:n,method,params}));}),close(){for(const w of waiting.values()){clearTimeout(w.timer);w.reject(Error('CDP_CLOSED'));}waiting.clear();ws.close();}};}
async function evaluate(expression){const r=await cdp.call('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});assert(!r.exceptionDetails,JSON.stringify(r.exceptionDetails));return r.result.value;}
async function wait(expression,seconds=60){const end=performance.now()+seconds*1000;while(performance.now()<end&&!terminal){if(await evaluate(expression))return;await delay(200);}throw Error('WAIT_FAILED:'+expression);}
async function command(name,args={}){const r=await evaluate(`window.aiGameStudio.workspace.execute(${JSON.stringify(name)},${JSON.stringify(args)})`);assert(r.ok,JSON.stringify(r.error));return r.value.data;}
async function click(selector,text){assert(await evaluate(`(()=>{const e=[...document.querySelectorAll(${JSON.stringify(selector)})].find(x=>x.textContent.trim()===${JSON.stringify(text)});if(!e||e.disabled)return false;e.click();return true;})()`),'MISSING_UI:'+text);}
function snapshot(){const r=JSON.parse(execFileSync('python',[probe,'snapshot',String(child.pid)],{encoding:'utf8',windowsHide:true,timeout:30000}));for(const x of r.processes)if(x.status==='MEASURED'){
 owned.set(x.pid+':'+x.birth,{pid:x.pid,birth:x.birth,name:x.name});
 if(x.name.toLowerCase()==='game-runtime.exe'){
  const binary=JSON.parse(execFileSync('python',['-c','import sys,json,psutil; p=psutil.Process(int(sys.argv[1])); print(json.dumps(dict(executable=p.exe(),birth=p.create_time())))',String(x.pid)],{encoding:'utf8',windowsHide:true,timeout:10000}));
  assert.equal(binary.birth,x.birth);assert.equal(resolve(binary.executable).toLowerCase(),resolve(p.app,'target/debug/game-runtime.exe').toLowerCase());assert.equal(hashFile(binary.executable),p.runtime.sha256);x.executable=binary.executable;
 }
 }return r;}
await runEngineGate('R18','r18-engine-qualification/1','studio-continuous-collection','ORDINARY_WORKBENCH_DRAW_LEDGER_COLLECTION_NOT_PRESENTATION_QUALIFICATION',[{id:'actual-workbench-4200-draws-contiguous-ledger-normal-retirement',async run(){
 try{
 const env={...process.env,NODE_OPTIONS:'',AIGAME_STUDIO_ROOT:p.app,AIGAME_STUDIO_USER_DATA:join(out,'profile'),AIGAME_COMPUTE_SERVICE_DIRECTORY:join(out,'compute'),AIGAME_STUDIO_UI2_GATE_PROJECT:p.project,R18_LEDGER:ledgerPath,R18_GEOMETRY:geometryPath};delete env.ELECTRON_RUN_AS_NODE;
 child=spawn(p.electron,[p.entry,'--remote-debugging-port='+port],{env,windowsHide:true,stdio:['ignore','pipe','pipe']});exitPromise=new Promise(r=>child.once('exit',(code,signal)=>{terminal=true;r({code,signal});}));state.pid=child.pid;state.status='RUNNING';save();
 for(const {name,stream}of [{name:'stdout',stream:child.stdout},{name:'stderr',stream:child.stderr}]){const file=join(out,name+'.log');writeFileSync(file,'');artifacts.push(file);let size=0;stream.on('data',b=>{size+=b.length;if(size<=4*1024*1024)appendFileSync(file,b);else state.logOverflow=true;});}
 let target;const until=performance.now()+90000;while(performance.now()<until&&!terminal){try{target=(await(await fetch(`http://127.0.0.1:${port}/json`)).json()).find(t=>t.type==='page'&&t.url.startsWith('file:'));if(target)break;}catch{}await delay(200);}assert(target,'PRIVATE_RENDERER_MISSING');cdp=await connect(target.webSocketDebuggerUrl);
 await wait('!!document.querySelector(".main-menu")');state.geometry=readJson(geometryPath);artifacts.push(geometryPath);assert.equal(state.geometry.scaleFactor,1);assert.equal(state.geometry.content.width,1280);assert.equal(state.geometry.content.height,720);
 await click('.main-menu button','运行');await click('.main-menu-popup button','Player 诊断');
 state.initial=await command('runtime.start',{ticks:1,continuous:false,seed:p.seed,recordInputs:false});
 await wait('!!document.querySelector(".game-runtime-editor .engine-viewport-webgl[data-render-tick]")');
 state.beforeProcesses=snapshot();
 assert(await evaluate('window.__r18BeginDraws()'));
 await command('runtime.resume',{ticks:1,continuous:true});
 const start=performance.now();let captured;
 while(performance.now()-start<180000&&!terminal){
  const r=await evaluate('(()=>{const r=window.__r18Draws.report();return{status:r.status,frames:r.frames.length,attempts:r.attempts,failure:r.failure};})()');
  state.progress=r;save();assert.notEqual(r.status,'INVALID',JSON.stringify(r));if(r.status==='CAPTURED'){captured=true;break;}await delay(2000);
 }
 assert(captured,'4200_DRAW_CAPTURE_TIMEOUT');state.elapsedMs=performance.now()-start;
 state.draws=await evaluate('window.__r18Draws.report()');state.finalPaused=await command('runtime.pause');
 const picture=await cdp.call('Page.captureScreenshot',{format:'png'}),picturePath=join(out,'workbench.png');writeFileSync(picturePath,Buffer.from(picture.data,'base64'));artifacts.push(picturePath);
 state.afterProcesses=snapshot();await command('runtime.stop');assert(existsSync(ledgerPath),'MISSING_RETIRED_LEDGER');state.ledger=readJson(ledgerPath);artifacts.push(ledgerPath);assert.equal(state.ledger.finalCount,1);assert.equal(state.ledger.report.status,'COMPLETE');
 for(const [file,h]of Object.entries(p.projectHashes))assert.equal(hashFile(join(p.project,file)),h,file);state.sourcePreserved=true;
 await click('.main-menu button','文件');await click('.main-menu-popup button','关闭项目');await wait('!!document.querySelector(".start-shell")');
 await evaluate('void window.aiGameStudio.window.close();true').catch(()=>{});state.exit=await Promise.race([exitPromise,delay(15000).then(()=>null)]);assert.deepEqual(state.exit,{code:0,signal:null});
 const ids=join(out,'owned.json');writeFileSync(ids,JSON.stringify([...owned.values()]));artifacts.push(ids);
 const deadline=performance.now()+15000;do{state.retirement=JSON.parse(execFileSync('python',[probe,'retirement',ids],{encoding:'utf8',windowsHide:true,timeout:30000}));if(!state.retirement.alive.length)break;await delay(500);}while(performance.now()<deadline);
 assert.deepEqual(state.retirement.alive,[]);assert(!state.logOverflow);normal=true;state.status='PASS';save();return{draws:state.draws.frames.length,commits:state.ledger.report.commits.length,normalExit:true,retiredOwners:owned.size,receipt:raw};
 }catch(e){state.status='FAIL';state.error=String(e.stack??e);save();throw e;}
 finally{if(!normal&&cdp&&!terminal){try{await command('runtime.stop');}catch{}try{await evaluate('void window.aiGameStudio.window.close();true');}catch{}}if(child&&!terminal){const timer=setTimeout(()=>child.kill(),15000);state.cleanupExit=await exitPromise;clearTimeout(timer);}cdp?.close();save();}
}}],[process.argv[1],preparedPath,probe,'docs/testing/R18-STUDIO-CONTINUOUS-COLLECTION-v1.json',p.electron,...Object.keys(p.sourceHashes),...Object.keys(p.artifactHashes)],()=>artifacts);
console.log(JSON.stringify({raw}));
