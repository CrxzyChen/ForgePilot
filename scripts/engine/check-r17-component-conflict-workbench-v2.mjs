import assert from 'node:assert/strict';
import {spawn,spawnSync} from 'node:child_process';
import {createServer} from 'node:net';
import {copyFileSync,cpSync,existsSync,mkdirSync,mkdtempSync,readFileSync,readdirSync,renameSync,writeFileSync} from 'node:fs';
import {resolve,join,dirname,basename,relative,sep} from 'node:path';
import {StudioCommandRegistry} from '../../studio/workspace/studio-command-registry.ts';
import {WORKSPACE_FINGERPRINT_EXCLUDED} from '../../studio/workspace/workspace-fingerprint.ts';
import {NativeProjectSession} from '../../studio/workspace/project-session-service.ts';
import {prepareNativeProjectDefinition} from '../../studio/compiler/native-project-loader.ts';
import {hashFile,readJson,runEngineGate} from './evidence.ts';
const preparedPath=process.argv[2];assert(preparedPath);const prepared=readJson(preparedPath);
for(const[p,h]of Object.entries({...prepared.sources,...prepared.copied,...prepared.hashes}))assert.equal(hashFile(p),h,p);
const contractPath='docs/design/R17-COMPONENT-EXPECTED-DATA-v1.json',contract=readJson('docs/design/R17-WORKBENCH-AUTHORING-JOURNEY-v1.json'),fixture=readJson(contract.fixture);
const base=resolve('artifacts/engine-functional/r17-component-conflict-workbench');mkdirSync(base,{recursive:true});const out=mkdtempSync(join(base,'run-')),raw=join(out,'observations.json'),rows=[],artifacts=[raw];
const visibilityEntry=resolve('scripts/engine/r17-player-diagnostic-workbench-main.mjs');
const inputs=new Set([process.argv[1],visibilityEntry,preparedPath,contractPath,contract.fixture,process.execPath,...Object.keys(prepared.hashes),...Object.keys(prepared.sources)]);
const source=root=>{const result={};function walk(dir){for(const e of readdirSync(dir,{withFileTypes:true})){if(e.isDirectory()&&WORKSPACE_FINGERPRINT_EXCLUDED.has(e.name))continue;const p=join(dir,e.name);if(e.isDirectory())walk(p);else result[relative(root,p).replaceAll('\\','/')]=hashFile(p);}}walk(root);return result;};
const jobs=fixture.presets.map(seed=>{const root=join(out,seed.preset,'project'),reference=join(out,seed.preset,'reference');for(const dest of[root,reference]){mkdirSync(dest,{recursive:true});for(const[p,h]of Object.entries(seed.sourceHashes)){const from=join(seed.root,p);assert.equal(hashFile(from),h);inputs.add(from);const target=join(dest,p);mkdirSync(dirname(target),{recursive:true});copyFileSync(from,target);}}return{id:seed.preset,root,reference,cycles:fixture.inputs.find(v=>v.preset===seed.preset).cycles};});
const flush=()=>writeFileSync(raw,JSON.stringify(rows,null,2)+'\n');flush();
const normalize=entries=>entries.map(([key,value])=>[JSON.stringify(key),value]).sort(([a],[b])=>a.localeCompare(b));
const frames=Array.from({length:24},(_,tick)=>[{action:'input:neutral',phase:'value',value:tick%5}]);
const delay=ms=>new Promise(r=>setTimeout(r,ms));
async function port(){const server=createServer();await new Promise(r=>server.listen(0,'127.0.0.1',r));const value=server.address().port;await new Promise(r=>server.close(r));return value;}
async function connect(url){const socket=new WebSocket(url);await new Promise((r,j)=>{socket.addEventListener('open',r,{once:true});socket.addEventListener('error',j,{once:true});});let seq=0;const pending=new Map();socket.addEventListener('message',event=>{const v=JSON.parse(event.data);const p=pending.get(v.id);if(p){pending.delete(v.id);clearTimeout(p.timer);v.error?p.reject(Error(JSON.stringify(v.error))):p.resolve(v.result);}});return{call:(method,params={})=>new Promise((resolve,reject)=>{const id=++seq,timer=setTimeout(()=>{pending.delete(id);reject(Error('CDP timeout: '+method));},20000);pending.set(id,{resolve,reject,timer});socket.send(JSON.stringify({id,method,params}));}),close(){for(const p of pending.values()){clearTimeout(p.timer);p.reject(Error('CDP closed'));}pending.clear();socket.close();}};}

await runEngineGate('R17','r17-studio-ai-delivery/1','component-conflict-workbench-v2','SCOPED',jobs.map(job=>({id:job.id,async run(){
 const folder=dirname(job.root),debugPort=await port(),env={...process.env,NODE_OPTIONS:'',AIGAME_STUDIO_ROOT:prepared.applicationRoot,AIGAME_STUDIO_USER_DATA:join(folder,'profile'),AIGAME_COMPUTE_SERVICE_DIRECTORY:join(folder,'compute'),AIGAME_STUDIO_UI2_GATE_PROJECT:job.root};delete env.ELECTRON_RUN_AS_NODE;
 const child=spawn(prepared.runtimeExecutable,[visibilityEntry,'--remote-debugging-port='+debugPort],{windowsHide:true,env,stdio:['ignore','pipe','pipe']});let stdout='',stderr='',exited=false,cdp;
 const closed=new Promise(r=>child.once('exit',(code,signal)=>{exited=true;r({code,signal});}));child.stdout.on('data',b=>{stdout=(stdout+b).slice(-524288);writeFileSync(join(folder,'stdout.txt'),stdout);});child.stderr.on('data',b=>{stderr=(stderr+b).slice(-524288);writeFileSync(join(folder,'stderr.txt'),stderr);});
 const registry=new StudioCommandRegistry({projectRoot:job.reference,kernelCliPath:resolve('target/debug/kernelctl.exe'),worldRuntimePath:resolve('target/debug/game-runtime.exe'),playerExecutablePath:resolve('target/debug/ai-game-player.exe'),uiFontPath:resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf')});
 const row={id:job.id,root:job.root,status:'FAIL',mainPid:child.pid,steps:[]};rows.push(row);flush();
 async function evaluate(expression){const v=await cdp.call('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});if(v.exceptionDetails)throw Error(JSON.stringify(v.exceptionDetails));return v.result.value;}
 async function wait(expression,ms=60000){const until=Date.now()+ms;while(Date.now()<until){if(exited)throw Error('Electron exited early: '+stderr.slice(-4000));if(await evaluate(expression))return;await delay(50);}throw Error('UI wait failed: '+expression+'\n'+await evaluate('document.body.innerText.slice(-4000)'));}
 async function click(selector){assert(await evaluate(`(()=>{const e=document.querySelector(${JSON.stringify(selector)});if(!e||e.disabled)return false;e.click();return true;})()`),'Missing or disabled '+selector);}
 async function clickText(selector,text){assert(await evaluate(`(()=>{const e=[...document.querySelectorAll(${JSON.stringify(selector)})].find(e=>e.textContent.trim()===${JSON.stringify(text)});if(!e||e.disabled)return false;e.click();return true;})()`),'Missing or disabled '+text);}
 async function screenshot(name){const r=await cdp.call('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});const p=join(folder,name+'.png');writeFileSync(p,Buffer.from(r.data,'base64'));artifacts.push(p);}
 async function call(method,...args){const r=await evaluate(`window.aiGameStudio.workspace.changeSets.${method}(${args.map(JSON.stringify).join(',')})`);assert(r.ok,JSON.stringify(r));return r.value;}
 const audit=()=>existsSync(join(job.root,'.aigame/local/workspace-history.json'))?readJson(join(job.root,'.aigame/local/workspace-history.json')).entries:[];
 async function menu(name,action){await clickText('.main-menu button',name);await clickText('.main-menu-popup button',action);}
 async function runtime(){const r=await evaluate('window.aiGameStudio.workspace.snapshot()');assert(r.ok);return r.value.runtime;}
 try{
  const deadline=Date.now()+120000;let target;while(Date.now()<deadline&&!exited){try{const targets=await(await fetch(`http://127.0.0.1:${debugPort}/json`)).json();target=targets.find(t=>t.type==='page'&&t.url.startsWith('file:'));if(target)break;}catch{}await delay(100);}assert(target,'No actual renderer target: '+stderr);cdp=await connect(target.webSocketDebuggerUrl);
  await wait(`!!document.querySelector('.main-menu')`);row.initialRuntime=await runtime();
  await click('.document-tab-select[title="scenes/main.game.json"]');await wait(`!!document.querySelector('.outline-object-select')`);
  const scene='scenes/main.game.json', scenePath=join(job.root,scene);
  const saved=()=>readJson(scenePath);
  const changeEvents=()=>audit().filter(e=>e.label==='scene.component.update');
  async function select(objectId){await clickText('.outline-object-select',objectId);await wait(`document.querySelector('.object-properties code')?.textContent===${JSON.stringify(objectId)}||[...document.querySelectorAll('.inspector-content code')].some(e=>e.textContent===${JSON.stringify(objectId)})`);}
  async function type(selector,value){await evaluate(`(()=>{const e=document.querySelector(${JSON.stringify(selector)});if(!e||e.disabled)throw Error('Missing editable input');e.scrollIntoView({block:'center'});e.focus();e.select();})()`);await cdp.call('Input.insertText',{text:value});await delay(60);}
  async function enter(){await cdp.call('Input.dispatchKeyEvent',{type:'keyDown',key:'Enter',code:'Enter',windowsVirtualKeyCode:13});await cdp.call('Input.dispatchKeyEvent',{type:'keyUp',key:'Enter',code:'Enter',windowsVirtualKeyCode:13});}
  async function escape(){await cdp.call('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});await cdp.call('Input.dispatchKeyEvent',{type:'keyUp',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});}
  await select('fixture:body');const mass='.generic-component input[aria-label="mass"]';
  const original=hashFile(scenePath);await type(mass,'2.5');assert.equal(hashFile(scenePath),original);assert.equal(changeEvents().length,0);
  const external=saved();external.objects.find(o=>o.id==='fixture:body').components.find(c=>c.id==='fixture:rigidbody').data.mass=7;
  writeFileSync(scenePath,JSON.stringify(external,null,2)+'\n');const externalHash=hashFile(scenePath);row.externalHash=externalHash;row.beforeCommitDraft=await evaluate(`document.querySelector(${JSON.stringify(mass)}).value`);assert.equal(row.beforeCommitDraft,'2.5');flush();
  await enter();await delay(300);await wait(`document.querySelector(${JSON.stringify(mass)})?.disabled===false`);
  row.afterCommitHash=hashFile(scenePath);row.afterCommitHistory=changeEvents();row.afterCommitDraft=await evaluate(`document.querySelector(${JSON.stringify(mass)}).value`);row.alert=await evaluate(`document.querySelector('.component-field-error [role=alert]')?.textContent??null`);await screenshot('external-conflict');flush();
  assert.equal(row.afterCommitHash,externalHash,'Stale Inspector must preserve external bytes');assert.equal(row.afterCommitHistory.length,0,'Stale Inspector must not add a successful transaction');assert.equal(row.afterCommitDraft,'2.5');assert(row.alert,'Conflict must be visible');
  row.focusBeforeRecovery=await evaluate(`({tag:document.activeElement?.tagName,label:document.activeElement?.getAttribute('aria-label'),hasFocus:document.hasFocus()})`);flush();await wait(`document.activeElement===document.querySelector(${JSON.stringify(mass)})`,10000);await escape();await wait(`document.querySelector(${JSON.stringify(mass)}).value==='7'`,10000);assert.equal(await evaluate(`document.querySelector(${JSON.stringify(mass)}).value`),'7','Reset must show reloaded source');await type(mass,'9');await enter();await delay(300);await wait(`document.querySelector(${JSON.stringify(mass)})?.disabled===false`);
  const final=saved();assert.equal(final.objects.find(o=>o.id==='fixture:body').components.find(c=>c.id==='fixture:rigidbody').data.mass,9);assert.equal(changeEvents().length,1);const entry=changeEvents()[0];assert.equal(JSON.parse(entry.before[0].content).objects.find(o=>o.id==='fixture:body').components.find(c=>c.id==='fixture:rigidbody').data.mass,7);row.recoveryTransaction=entry;row.completedSource=source(job.root);artifacts.push(scenePath,join(job.root,'.aigame/local/workspace-history.json'));await screenshot('recovered');
  await menu('文件','关闭项目');await wait(`!!document.querySelector('.start-shell')`);await clickText('.start-nav button','打开与最近项目');await wait(`!!document.querySelector('.recent-projects')`);
  assert(await evaluate(`(()=>{const e=[...document.querySelectorAll('.recent-projects button')].find(b=>b.querySelector('small')?.textContent===${JSON.stringify(job.root)});if(!e)return false;e.click();return true;})()`));await wait(`!!document.querySelector('.main-menu')`);await click('.document-tab-select[title="scenes/main.game.json"]');await wait(`!!document.querySelector('.outline-object-select')`);await select('fixture:body');assert.equal(await evaluate(`document.querySelector(${JSON.stringify(mass)}).value`),'9');assert.deepEqual(source(job.root),row.completedSource);row.reopened=true;row.finalRuntime=await runtime();assert.equal(row.finalRuntime.tick,0);assert.equal(row.finalRuntime.status,'stopped');row.status='PASS';return{externalConflictRejected:true,sourceBytesPreserved:true,failedTransactions:0,recoveryTransactions:1,reopened:true,qualification:'NOT_RUN'};

 }catch(error){row.error=String(error.stack??error);flush();if(cdp)try{await screenshot('failure');row.body=await evaluate('document.body.innerText.slice(-5000)');}catch{}throw error;}
 finally{
  registry.dispose();if(cdp&&!exited){try{await evaluate('window.aiGameStudio.projects.close()');await evaluate('void window.aiGameStudio.window.close();true');}catch{}}
  const timer=setTimeout(()=>child.kill(),10000);row.applicationExit=await Promise.race([closed,delay(15000).then(()=>({code:null,signal:null,cleanupTimedOut:true}))]);clearTimeout(timer);cdp?.close();child.stdout.destroy();child.stderr.destroy();for(const name of['stdout.txt','stderr.txt'])if(existsSync(join(folder,name)))artifacts.push(join(folder,name));flush();
 }
}})),[...inputs],()=>artifacts);
