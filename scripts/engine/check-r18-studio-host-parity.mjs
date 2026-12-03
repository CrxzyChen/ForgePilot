import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createServer} from 'node:net';
import {existsSync,mkdirSync,mkdtempSync,readdirSync,writeFileSync} from 'node:fs';
import {resolve,join,relative} from 'node:path';
import {WORKSPACE_FINGERPRINT_EXCLUDED} from '../../studio/workspace/workspace-fingerprint.ts';
import {hashFile,readJson,runEngineGate} from './evidence.ts';
const contractPath=process.argv[2]??'docs/testing/R18-HOST-PARITY-STUDIO-v1.json',contract=readJson(contractPath);
const preparedPath=contract.preparedDelivery.path,prepared=readJson(preparedPath);
for(const[p,h]of Object.entries({...prepared.sources,...prepared.copied,...prepared.hashes}))assert.equal(hashFile(p),h,p);
assert.equal(hashFile(preparedPath),contract.preparedDelivery.sha256);
const base=resolve('artifacts/engine-functional/r18-host-parity-studio');mkdirSync(base,{recursive:true});const out=mkdtempSync(join(base,'run-')),raw=join(out,'observations.json'),rows=[],artifacts=[raw];
const visibilityEntry=resolve('scripts/engine/r17-player-diagnostic-workbench-main.mjs');
const inputs=new Set([process.argv[1],visibilityEntry,preparedPath,contractPath,process.execPath,...Object.keys(prepared.hashes),...Object.keys(prepared.sources)]);
const source=root=>{const result={};function walk(dir){for(const e of readdirSync(dir,{withFileTypes:true})){if(e.isDirectory()&&WORKSPACE_FINGERPRINT_EXCLUDED.has(e.name))continue;const p=join(dir,e.name);if(e.isDirectory())walk(p);else result[relative(root,p).replaceAll('\\','/')]=hashFile(p);}}walk(root);return result;};
const jobs=contract.references.map(ref=>{assert.equal(hashFile(ref.path),ref.sha256);inputs.add(ref.path);const row=readJson(ref.path);assert.equal(row.status,'PASS');assert.deepEqual(source(row.roots.studio),row.sourceHashes);for(const path of Object.keys(row.sourceHashes))inputs.add(join(row.roots.studio,path));return{id:row.preset,root:row.roots.studio,before:row.sourceHashes,keys:row.keys,expected:row.native,frames:row.frames};});
const normalize=entries=>entries.map(([k,c])=>[JSON.stringify(k),c]).sort(([a],[b])=>a.localeCompare(b));
const flush=()=>writeFileSync(raw,JSON.stringify(rows,null,2)+'\n');flush();
const delay=ms=>new Promise(r=>setTimeout(r,ms));
async function port(){const server=createServer();await new Promise(r=>server.listen(0,'127.0.0.1',r));const value=server.address().port;await new Promise(r=>server.close(r));return value;}
async function connect(url){const socket=new WebSocket(url);await new Promise((r,j)=>{socket.addEventListener('open',r,{once:true});socket.addEventListener('error',j,{once:true});});let seq=0;const pending=new Map();socket.addEventListener('message',event=>{const v=JSON.parse(event.data);const p=pending.get(v.id);if(p){pending.delete(v.id);clearTimeout(p.timer);if(v.error)p.reject(Error(JSON.stringify(v.error)));else p.resolve(v.result);}});return{call:(method,params={})=>new Promise((resolve,reject)=>{const id=++seq,timer=setTimeout(()=>{pending.delete(id);reject(Error('CDP timeout: '+method));},20000);pending.set(id,{resolve,reject,timer});socket.send(JSON.stringify({id,method,params}));}),close(){for(const p of pending.values()){clearTimeout(p.timer);p.reject(Error('CDP closed'));}pending.clear();socket.close();}};}

await runEngineGate('R18','r18-engine-qualification/1','P92-01-studio-host-parity','ACTUAL_STUDIO_FIXED_INPUT_COMPONENT_AND_VISIBLE_FRAME_PARITY_NOT_QUALIFICATION',jobs.map(job=>({id:job.id,async run(){
 const folder=join(out,job.id);mkdirSync(folder);const debugPort=await port(),env={...process.env,NODE_OPTIONS:'',AIGAME_STUDIO_ROOT:prepared.applicationRoot,AIGAME_STUDIO_USER_DATA:join(folder,'profile'),AIGAME_COMPUTE_SERVICE_DIRECTORY:join(folder,'compute'),AIGAME_STUDIO_UI2_GATE_PROJECT:job.root};delete env.ELECTRON_RUN_AS_NODE;
 const child=spawn(prepared.runtimeExecutable,[visibilityEntry,'--remote-debugging-port='+debugPort],{windowsHide:true,env,stdio:['ignore','pipe','pipe']});let stdout='',stderr='',exited=false,cdp;
 const closed=new Promise(r=>child.once('exit',(code,signal)=>{exited=true;r({code,signal});}));child.stdout.on('data',b=>{stdout=(stdout+b).slice(-524288);writeFileSync(join(folder,'stdout.txt'),stdout);});child.stderr.on('data',b=>{stderr=(stderr+b).slice(-524288);writeFileSync(join(folder,'stderr.txt'),stderr);});
 const row={id:job.id,root:job.root,status:'FAIL',mainPid:child.pid,steps:[]};rows.push(row);flush();
 async function evaluate(expression){const v=await cdp.call('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});if(v.exceptionDetails)throw Error(JSON.stringify(v.exceptionDetails));return v.result.value;}
 async function wait(expression,ms=60000){const until=Date.now()+ms;while(Date.now()<until){if(exited)throw Error('Electron exited early: '+stderr.slice(-4000));if(await evaluate(expression))return;await delay(50);}throw Error('UI wait failed: '+expression+'\n'+await evaluate('document.body.innerText.slice(-4000)'));}
 async function clickText(selector,text){assert(await evaluate(`(()=>{const e=[...document.querySelectorAll(${JSON.stringify(selector)})].find(e=>e.textContent.trim()===${JSON.stringify(text)});if(!e||e.disabled)return false;e.click();return true;})()`),'Missing or disabled '+text);}
 async function screenshot(name){const r=await cdp.call('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});const p=join(folder,name+'.png');writeFileSync(p,Buffer.from(r.data,'base64'));artifacts.push(p);}
 async function menu(name,action){await clickText('.main-menu button',name);await clickText('.main-menu-popup button',action);}
 try{
  const deadline=Date.now()+120000;let target;while(Date.now()<deadline&&!exited){try{const targets=await(await fetch(`http://127.0.0.1:${debugPort}/json`)).json();target=targets.find(t=>t.type==='page'&&t.url.startsWith('file:'));if(target)break;}catch{}await delay(100);}assert(target,'No actual renderer target: '+stderr);cdp=await connect(target.webSocketDebuggerUrl);
  await wait(`!!document.querySelector('.main-menu')`);
  async function command(name,args={},observation=false){return evaluate(`(async()=>{const r=await window.aiGameStudio.workspace.execute(${JSON.stringify(name)},${JSON.stringify(args)});if(!r.ok)throw Error(JSON.stringify(r.error));const d=r.value.data;return ${observation?'d.observation':"({sessionId:d.sessionId,generation:d.generation,tick:d.tick,status:d.status,nativeInput:d.nativeInput})"};})()`);}
  let state=await command('runtime.start',{ticks:1,continuous:false,seed:contract.seed});assert.equal(state.tick,1);assert.equal(state.status,'paused');row.initial=state;row.inputReceipts=[];
  await menu('运行','Player 诊断');
  while(state.tick<contract.ticks){
   const n=Math.min(contract.batchSize,contract.ticks-state.tick),from=state.tick;
   const receipts=await evaluate(`(async()=>{const rows=[];for(let tick=${from};tick<${from+n};tick++){const r=await window.aiGameStudio.workspace.runtimeInput({tick,action:'input:neutral',value:tick%5,source:'automation'},{projectRoot:${JSON.stringify(job.root)},sessionId:${JSON.stringify(state.sessionId)},generation:${state.generation}});if(!r.ok)throw Error(JSON.stringify(r.error));rows.push(r.value);}return rows;})()`);
   assert.equal(receipts.length,n);for(const [i,r]of receipts.entries())assert.equal(r.tick,from+i);row.inputReceipts.push(...receipts);
   state=await command('runtime.advance_ticks',{sessionId:state.sessionId,generation:state.generation,expectedTick:from,ticks:n});assert.equal(state.status,'paused');assert.equal(state.tick,from+n);
  }
  row.final=state;assert.equal(state.nativeInput.applied,contract.ticks-1);assert.equal(state.nativeInput.queued,0);assert.equal(state.nativeInput.inFlight,0);flush();
  const observed=[];row.pages=[];
  for(let i=0;i<job.keys.length;i+=contract.componentPageSize){const r=await command('runtime.read_trace',{components:job.keys.slice(i,i+contract.componentPageSize)},true);assert.equal(r.tick,contract.ticks);assert.equal(r.failed,false);observed.push(...r.components);row.pages.push({tick:r.tick,count:r.components.length});}
  row.components=normalize(observed.map(v=>[v.key,v.component]));assert.deepEqual(row.components,job.expected);
  await wait(`(()=>{const e=document.querySelector('.game-runtime-editor .engine-viewport[data-engine-viewport="game"][data-viewport-visible="true"]');const c=e?.querySelector('.engine-viewport-webgl');const r=c?.getBoundingClientRect();return !!(c&&r.width>0&&r.height>0&&Number(c.dataset.renderTick)===${contract.ticks}&&!document.querySelector('.engine-model-resource-status'));})()`);
  row.frame=await evaluate(`(()=>{const e=document.querySelector('.game-runtime-editor .engine-viewport');const c=e.querySelector('.engine-viewport-webgl');return{tick:Number(c.dataset.renderTick),width:c.width,height:c.height,viewport:{...e.dataset}};})()`);await screenshot('fixed-tick-game-frame');
  row.stopped=await command('runtime.stop');assert.equal(row.stopped.status,'stopped');assert.deepEqual(source(job.root),job.before);row.sourcePreserved=true;row.status='PASS';
  return{components:row.components.length,tick:contract.ticks,seed:contract.seed,inputs:row.inputReceipts.length,visiblePausedTick:row.frame.tick,sourcePreserved:true,scope:'Actual Studio public IPC and visible Game viewport match the three-path reference. No physical-input or numerical qualification.'};
 }catch(error){row.error=String(error.stack??error);flush();if(cdp)try{await screenshot('failure');row.body=await evaluate('document.body.innerText.slice(-5000)');}catch{}throw error;}
 finally{
  if(cdp&&!exited){try{await evaluate('window.aiGameStudio.projects.close()');await evaluate('void window.aiGameStudio.window.close();true');}catch{}}
  const timer=setTimeout(()=>child.kill(),10000);row.applicationExit=await Promise.race([closed,delay(15000).then(()=>({code:null,signal:null,cleanupTimedOut:true}))]);clearTimeout(timer);cdp?.close();child.stdout.destroy();child.stderr.destroy();for(const name of['stdout.txt','stderr.txt'])if(existsSync(join(folder,name)))artifacts.push(join(folder,name));flush();
 }
}})),[...inputs],()=>artifacts);
