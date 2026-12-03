import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createServer} from 'node:net';
import {existsSync,mkdirSync,mkdtempSync,readdirSync,writeFileSync} from 'node:fs';
import {resolve,join,relative} from 'node:path';
import {WORKSPACE_FINGERPRINT_EXCLUDED} from '../../studio/workspace/workspace-fingerprint.ts';
import {hashFile,readJson,runEngineGate} from './evidence.ts';
const contractPath=process.argv[2]??'docs/testing/R18-WORKBENCH-VISIBLE-PREVIEW-v1.json',contract=readJson(contractPath);
const preparedPath=contract.preparedDelivery.path,prepared=readJson(preparedPath);
for(const[p,h]of Object.entries({...prepared.sources,...prepared.copied,...prepared.hashes}))assert.equal(hashFile(p),h,p);
assert.equal(hashFile(contract.fixture),contract.fixtureSha256);assert.equal(hashFile(preparedPath),contract.preparedDelivery.sha256);
const base=resolve('artifacts/engine-functional/r18-workbench-visible-preview');mkdirSync(base,{recursive:true});const out=mkdtempSync(join(base,'run-')),raw=join(out,'observations.json'),rows=[],artifacts=[raw];
const visibilityEntry=resolve('scripts/engine/r17-player-diagnostic-workbench-main.mjs');
const inputs=new Set([process.argv[1],visibilityEntry,preparedPath,contractPath,contract.fixture,process.execPath,...Object.keys(prepared.hashes),...Object.keys(prepared.sources)]);
const source=root=>{const result={};function walk(dir){for(const e of readdirSync(dir,{withFileTypes:true})){if(e.isDirectory()&&WORKSPACE_FINGERPRINT_EXCLUDED.has(e.name))continue;const p=join(dir,e.name);if(e.isDirectory())walk(p);else result[relative(root,p).replaceAll('\\','/')]=hashFile(p);}}walk(root);return result;};
assert.equal(hashFile(contract.observations.path),contract.observations.sha256);assert.equal(hashFile(contract.journey.path),contract.journey.sha256);
inputs.add(contract.observations.path);inputs.add(contract.journey.path);
const jobs=readJson(contract.observations.path).map(row=>{assert.equal(row.status,'PASS');assert.deepEqual(source(row.root),row.completedSource);for(const path of Object.keys(row.completedSource))inputs.add(join(row.root,path));return{id:row.id,root:row.root,before:row.completedSource};});
const flush=()=>writeFileSync(raw,JSON.stringify(rows,null,2)+'\n');flush();
const delay=ms=>new Promise(r=>setTimeout(r,ms));
async function port(){const server=createServer();await new Promise(r=>server.listen(0,'127.0.0.1',r));const value=server.address().port;await new Promise(r=>server.close(r));return value;}
async function connect(url){const socket=new WebSocket(url);await new Promise((r,j)=>{socket.addEventListener('open',r,{once:true});socket.addEventListener('error',j,{once:true});});let seq=0;const pending=new Map();socket.addEventListener('message',event=>{const v=JSON.parse(event.data);const p=pending.get(v.id);if(p){pending.delete(v.id);clearTimeout(p.timer);if(v.error)p.reject(Error(JSON.stringify(v.error)));else p.resolve(v.result);}});return{call:(method,params={})=>new Promise((resolve,reject)=>{const id=++seq,timer=setTimeout(()=>{pending.delete(id);reject(Error('CDP timeout: '+method));},20000);pending.set(id,{resolve,reject,timer});socket.send(JSON.stringify({id,method,params}));}),close(){for(const p of pending.values()){clearTimeout(p.timer);p.reject(Error('CDP closed'));}pending.clear();socket.close();}};}

await runEngineGate('R18','r18-engine-qualification/1','P91-01-visible-preview-baseline','VISIBLE_STUDIO_GAME_VIEWPORT_NOT_NUMERIC_OR_PHYSICAL_DEVICE_QUALIFICATION',jobs.map(job=>({id:job.id,async run(){
 const folder=join(out,job.id);mkdirSync(folder);const debugPort=await port(),env={...process.env,NODE_OPTIONS:'',AIGAME_STUDIO_ROOT:prepared.applicationRoot,AIGAME_STUDIO_USER_DATA:join(folder,'profile'),AIGAME_COMPUTE_SERVICE_DIRECTORY:join(folder,'compute'),AIGAME_STUDIO_UI2_GATE_PROJECT:job.root};delete env.ELECTRON_RUN_AS_NODE;
 const child=spawn(prepared.runtimeExecutable,[visibilityEntry,'--remote-debugging-port='+debugPort],{windowsHide:true,env,stdio:['ignore','pipe','pipe']});let stdout='',stderr='',exited=false,cdp;
 const closed=new Promise(r=>child.once('exit',(code,signal)=>{exited=true;r({code,signal});}));child.stdout.on('data',b=>{stdout=(stdout+b).slice(-524288);writeFileSync(join(folder,'stdout.txt'),stdout);});child.stderr.on('data',b=>{stderr=(stderr+b).slice(-524288);writeFileSync(join(folder,'stderr.txt'),stderr);});
 const row={id:job.id,root:job.root,status:'FAIL',mainPid:child.pid,steps:[]};rows.push(row);flush();
 async function evaluate(expression){const v=await cdp.call('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});if(v.exceptionDetails)throw Error(JSON.stringify(v.exceptionDetails));return v.result.value;}
 async function wait(expression,ms=60000){const until=Date.now()+ms;while(Date.now()<until){if(exited)throw Error('Electron exited early: '+stderr.slice(-4000));if(await evaluate(expression))return;await delay(50);}throw Error('UI wait failed: '+expression+'\n'+await evaluate('document.body.innerText.slice(-4000)'));}
 async function click(selector){assert(await evaluate(`(()=>{const e=document.querySelector(${JSON.stringify(selector)});if(!e||e.disabled)return false;e.click();return true;})()`),'Missing or disabled '+selector);}
 async function clickText(selector,text){assert(await evaluate(`(()=>{const e=[...document.querySelectorAll(${JSON.stringify(selector)})].find(e=>e.textContent.trim()===${JSON.stringify(text)});if(!e||e.disabled)return false;e.click();return true;})()`),'Missing or disabled '+text);}
 async function screenshot(name){const r=await cdp.call('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});const p=join(folder,name+'.png');writeFileSync(p,Buffer.from(r.data,'base64'));artifacts.push(p);}
 async function menu(name,action){await clickText('.main-menu button',name);await clickText('.main-menu-popup button',action);}
 async function runtime(){const r=await evaluate('window.aiGameStudio.workspace.snapshot()');assert(r.ok);return r.value.runtime;}
 try{
  const deadline=Date.now()+120000;let target;while(Date.now()<deadline&&!exited){try{const targets=await(await fetch(`http://127.0.0.1:${debugPort}/json`)).json();target=targets.find(t=>t.type==='page'&&t.url.startsWith('file:'));if(target)break;}catch{}await delay(100);}assert(target,'No actual renderer target: '+stderr);cdp=await connect(target.webSocketDebuggerUrl);
  await wait(`!!document.querySelector('.main-menu')`);
  await click('.titlebar-run button[title="运行游戏"]');
  const frame=`(()=>{const e=document.querySelector('.game-runtime-editor .engine-viewport[data-engine-viewport="game"][data-viewport-visible="true"]');const c=e?.querySelector('.engine-viewport-webgl');const r=c?.getBoundingClientRect();return !!(c&&r.width>0&&r.height>0&&Number(c.dataset.renderTick)>0&&!document.querySelector('.engine-model-resource-status'));})()`;
  await wait(frame);row.running=await runtime();
  const inspect=`(()=>{const e=document.querySelector('.game-runtime-editor .engine-viewport');const c=e.querySelector('.engine-viewport-webgl');const r=c.getBoundingClientRect();return{tick:Number(c.dataset.renderTick),width:c.width,height:c.height,visibleWidth:r.width,visibleHeight:r.height,viewport:{...e.dataset},pending:c.dataset.renderPending??null};})()`;
  row.firstFrame=await evaluate(inspect);flush();
  await wait(`Number(document.querySelector('.game-runtime-editor .engine-viewport-webgl')?.dataset.renderTick)>${row.firstFrame.tick}`);row.secondFrame=await evaluate(inspect);await screenshot('visible-running');
  await menu('运行','暂停');await wait(`(async()=>{const r=await window.aiGameStudio.workspace.snapshot();return r.ok&&r.value.runtime.status==='paused';})()`);row.paused=await runtime();
  await wait(`Number(document.querySelector('.game-runtime-editor .engine-viewport-webgl')?.dataset.renderTick)===${row.paused.tick}`);row.pausedFrame=await evaluate(inspect);await screenshot('visible-paused');
  await menu('运行','停止');await wait(`(async()=>{const r=await window.aiGameStudio.workspace.snapshot();return r.ok&&r.value.runtime.status==='stopped';})()`);
  assert.deepEqual(source(job.root),job.before);row.sourcePreserved=true;row.status='PASS';return{firstFrame:row.firstFrame,secondFrame:row.secondFrame,pausedTick:row.paused.tick,sourcePreserved:true,scope:'Actual visible Studio viewport only; no Player window or numeric qualification'};
 }catch(error){row.error=String(error.stack??error);flush();if(cdp)try{await screenshot('failure');row.body=await evaluate('document.body.innerText.slice(-5000)');}catch{}throw error;}
 finally{
  if(cdp&&!exited){try{await evaluate('window.aiGameStudio.projects.close()');await evaluate('void window.aiGameStudio.window.close();true');}catch{}}
  const timer=setTimeout(()=>child.kill(),10000);row.applicationExit=await Promise.race([closed,delay(15000).then(()=>({code:null,signal:null,cleanupTimedOut:true}))]);clearTimeout(timer);cdp?.close();child.stdout.destroy();child.stderr.destroy();for(const name of['stdout.txt','stderr.txt'])if(existsSync(join(folder,name)))artifacts.push(join(folder,name));flush();
 }
}})),[...inputs],()=>artifacts);
