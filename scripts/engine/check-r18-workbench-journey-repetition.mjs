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
const contractPath=process.argv[2]??'docs/testing/R18-WORKBENCH-JOURNEY-REPETITION-2-v1.json',contract=readJson(contractPath),fixture=readJson(contract.fixture);
const preparedPath=contract.preparedDelivery.path,prepared=readJson(preparedPath);
for(const[p,h]of Object.entries({...prepared.sources,...prepared.copied,...prepared.hashes}))assert.equal(hashFile(p),h,p);
assert.equal(hashFile(contract.fixture),contract.fixtureSha256);assert.equal(hashFile(preparedPath),contract.preparedDelivery.sha256);
const base=resolve('artifacts/engine-functional/r18-workbench-journey');mkdirSync(base,{recursive:true});const out=mkdtempSync(join(base,'run-')),raw=join(out,'observations.json'),rows=[],artifacts=[raw];
const visibilityEntry=resolve('scripts/engine/r17-player-diagnostic-workbench-main.mjs');
const inputs=new Set([process.argv[1],visibilityEntry,preparedPath,contractPath,contract.fixture,process.execPath,...Object.keys(prepared.hashes),...Object.keys(prepared.sources)]);
const source=root=>{const result={};function walk(dir){for(const e of readdirSync(dir,{withFileTypes:true})){if(e.isDirectory()&&WORKSPACE_FINGERPRINT_EXCLUDED.has(e.name))continue;const p=join(dir,e.name);if(e.isDirectory())walk(p);else result[relative(root,p).replaceAll('\\','/')]=hashFile(p);}}walk(root);return result;};
const jobs=fixture.presets.map(seed=>{const root=join(out,seed.preset,'project'),reference=join(out,seed.preset,'reference');for(const dest of[root,reference]){mkdirSync(dest,{recursive:true});for(const[p,h]of Object.entries(seed.sourceHashes)){const from=join(seed.root,p);assert.equal(hashFile(from),h);inputs.add(from);const target=join(dest,p);mkdirSync(dirname(target),{recursive:true});copyFileSync(from,target);}}return{id:seed.preset,root,reference,cycles:fixture.inputs.find(v=>v.preset===seed.preset).cycles};});
const flush=()=>writeFileSync(raw,JSON.stringify(rows,null,2)+'\n');flush();
const normalize=entries=>entries.map(([key,value])=>[JSON.stringify(key),value]).sort(([a],[b])=>a.localeCompare(b));
const frames=Array.from({length:contract.replayTicks},(_,tick)=>[{action:'input:neutral',phase:'value',value:tick%5}]);
const delay=ms=>new Promise(r=>setTimeout(r,ms));
async function port(){const server=createServer();await new Promise(r=>server.listen(0,'127.0.0.1',r));const value=server.address().port;await new Promise(r=>server.close(r));return value;}
async function connect(url){const socket=new WebSocket(url);await new Promise((r,j)=>{socket.addEventListener('open',r,{once:true});socket.addEventListener('error',j,{once:true});});let seq=0;const pending=new Map();socket.addEventListener('message',event=>{const v=JSON.parse(event.data);const p=pending.get(v.id);if(p){pending.delete(v.id);clearTimeout(p.timer);if(v.error)p.reject(Error(JSON.stringify(v.error)));else p.resolve(v.result);}});return{call:(method,params={})=>new Promise((resolve,reject)=>{const id=++seq,timer=setTimeout(()=>{pending.delete(id);reject(Error('CDP timeout: '+method));},20000);pending.set(id,{resolve,reject,timer});socket.send(JSON.stringify({id,method,params}));}),close(){for(const p of pending.values()){clearTimeout(p.timer);p.reject(Error('CDP closed'));}pending.clear();socket.close();}};}

await runEngineGate('R18','r18-engine-qualification/1','P91-01-workbench-journey-repetition-'+contract.repetition,'REQUIRED_FULL_JOURNEY_REPETITION_WITH_VISIBLE_GAME_NOT_NUMERICAL_QUALIFICATION',jobs.map(job=>({id:job.id,async run(){
 const folder=dirname(job.root),debugPort=await port(),env={...process.env,NODE_OPTIONS:'',AIGAME_STUDIO_ROOT:prepared.applicationRoot,AIGAME_STUDIO_USER_DATA:join(folder,'profile'),AIGAME_COMPUTE_SERVICE_DIRECTORY:join(folder,'compute'),AIGAME_STUDIO_UI2_GATE_PROJECT:job.root};delete env.ELECTRON_RUN_AS_NODE;
 const child=spawn(prepared.runtimeExecutable,[visibilityEntry,'--remote-debugging-port='+debugPort],{windowsHide:true,env,stdio:['ignore','pipe','pipe']});let stdout='',stderr='',exited=false,cdp;
 const closed=new Promise(r=>child.once('exit',(code,signal)=>{exited=true;r({code,signal});}));child.stdout.on('data',b=>{stdout=(stdout+b).slice(-524288);writeFileSync(join(folder,'stdout.txt'),stdout);});child.stderr.on('data',b=>{stderr=(stderr+b).slice(-524288);writeFileSync(join(folder,'stderr.txt'),stderr);});
 const registry=new StudioCommandRegistry({projectRoot:job.reference,kernelCliPath:resolve('target/debug/kernelctl.exe'),worldRuntimePath:resolve('target/debug/game-runtime.exe'),playerExecutablePath:resolve('target/debug/ai-game-player.exe'),uiFontPath:resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf')});
 const row={id:job.id,repetition:contract.repetition,root:job.root,status:'FAIL',mainPid:child.pid,steps:[]};rows.push(row);flush();
 async function evaluate(expression){const v=await cdp.call('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});if(v.exceptionDetails)throw Error(JSON.stringify(v.exceptionDetails));return v.result.value;}
 async function wait(expression,ms=60000){const until=Date.now()+ms;while(Date.now()<until){if(exited)throw Error('Electron exited early: '+stderr.slice(-4000));if(await evaluate(expression))return;await delay(50);}throw Error('UI wait failed: '+expression+'\n'+await evaluate('document.body.innerText.slice(-4000)'));}
 async function click(selector){assert(await evaluate(`(()=>{const e=document.querySelector(${JSON.stringify(selector)});if(!e||e.disabled)return false;e.click();return true;})()`),'Missing or disabled '+selector);}
 async function clickText(selector,text){assert(await evaluate(`(()=>{const e=[...document.querySelectorAll(${JSON.stringify(selector)})].find(e=>e.textContent.trim()===${JSON.stringify(text)});if(!e||e.disabled)return false;e.click();return true;})()`),'Missing or disabled '+text);}
 async function screenshot(name){const r=await cdp.call('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});const p=join(folder,name+'.png');writeFileSync(p,Buffer.from(r.data,'base64'));artifacts.push(p);}
 async function call(method,...args){const r=await evaluate(`window.aiGameStudio.workspace.changeSets.${method}(${args.map(JSON.stringify).join(',')})`);assert(r.ok,JSON.stringify(r));return r.value;}
 const audit=()=>readFileSync(join(job.root,'.aigame/audit.jsonl'),'utf8').trim().split('\n').filter(Boolean).map(JSON.parse);
 async function menu(name,action){await clickText('.main-menu button',name);await clickText('.main-menu-popup button',action);}
 async function runtime(){const r=await evaluate('window.aiGameStudio.workspace.snapshot()');assert(r.ok);return r.value.runtime;}
 try{
  const deadline=Date.now()+120000;let target;while(Date.now()<deadline&&!exited){try{const targets=await(await fetch(`http://127.0.0.1:${debugPort}/json`)).json();target=targets.find(t=>t.type==='page'&&t.url.startsWith('file:'));if(target)break;}catch{}await delay(100);}assert(target,'No actual renderer target: '+stderr);cdp=await connect(target.webSocketDebuggerUrl);
  await wait(`!!document.querySelector('.main-menu')`);row.initialRuntime=await runtime();await click('.activity-bar button[aria-label="源代码管理"]');
  for(const cycle of job.cycles)for(const[slot,operation]of cycle.operations.entries()){
   const before=source(job.root);assert.deepEqual(before,source(job.reference));
   const proposal=await call('propose',{summary:`Neutral ${job.id} cycle ${cycle.cycle} operation ${slot+1}`,operations:[operation]});
   assert.equal(proposal.status,'awaitingApproval');assert.equal(proposal.reviewProtocol,'changeset-review/2');assert.deepEqual(source(job.root),before);
   const step={cycle:cycle.cycle,slot:slot+1,operation,proposal,before,status:'STARTED'};row.steps.push(step);flush();
   const card=`.changeset-card[data-change-id="${proposal.id}"]`;
   await wait(`!!document.querySelector(${JSON.stringify(card+' [data-change-action="complete-review"]')})`);
   await click(card+' [data-change-action="complete-review"]');
   const confirm='.complete-change-review [data-review-action="confirm"]',approve='.complete-change-review [data-review-action="approve"]';
   await wait(`document.querySelector(${JSON.stringify(confirm)})?.disabled===false`);assert(await evaluate(`document.querySelector(${JSON.stringify(approve)}).disabled`));
   await click(confirm);step.reviewedFiles=[];
   for(const file of proposal.files){
    await click(`.complete-review-body nav button[title=${JSON.stringify(file.path)}]`);
    await wait(`document.querySelector(${JSON.stringify(confirm)})?.disabled===false`);
    assert.deepEqual(source(job.root),before);step.reviewedFiles.push(file.path);
    if(slot===7)await screenshot(`cycle-${cycle.cycle}-complete-review`);
    await click(confirm);await wait(`document.querySelector(${JSON.stringify(confirm)})?.textContent==='已确认'`);
   }
   await wait(`document.querySelector(${JSON.stringify(approve)})?.disabled===false`);await click(approve);
   await wait(`!document.querySelector('.complete-change-review')`);
   await wait(`document.querySelector(${JSON.stringify(card)})?.dataset.status==='applied'`);
   registry.execute(operation.command,operation.input);const after=source(job.root);assert.notDeepEqual(after,before);assert.deepEqual(after,source(job.reference));
   step.applied=(await call('list')).find(p=>p.id===proposal.id);assert.equal(step.applied.status,'applied');assert.equal(step.applied.proposalHash,proposal.proposalHash);
   step.events=audit().filter(e=>e.changeId===proposal.id);
   for(const action of['changeset.propose','changeset.approve','changeset.apply'])assert.equal(step.events.filter(e=>e.action===action&&e.status==='ok'&&e.proposalHash===proposal.proposalHash).length,1,action);
   assert.equal(step.events.find(e=>e.action==='changeset.apply').approvalAuthority.kind,'human');step.after=after;step.status='PASS';flush();
  }
  assert.equal(row.steps.length,contract.changesPerJourney);row.completedSource=source(job.root);await screenshot('completed-authoring');
  await menu('文件','关闭项目');await wait(`!!document.querySelector('.start-shell')`);
  await clickText('.start-nav button','打开与最近项目');await wait(`!!document.querySelector('.recent-projects')`);
  assert(await evaluate(`(()=>{const e=[...document.querySelectorAll('.recent-projects button')].find(b=>b.querySelector('small')?.textContent===${JSON.stringify(job.root)});if(!e)return false;e.click();return true;})()`));await wait(`!!document.querySelector('.main-menu')`);
  assert.deepEqual(source(job.root),row.completedSource);row.reopenedChanges=await call('list');assert.equal(row.reopenedChanges.filter(p=>p.status==='applied').length,contract.changesPerJourney);row.reopenedSourcePreserved=true;flush();
  await menu('运行','Player 诊断');
  await menu('运行','运行 / 继续');await wait(`(async()=>{const r=await window.aiGameStudio.workspace.snapshot();return r.ok&&r.value.runtime.status==='running'&&r.value.runtime.tick>0;})()`);row.running=await runtime();
  await wait(`(async()=>{const r=await window.aiGameStudio.workspace.snapshot();return r.ok&&r.value.runtime.tick>${row.running.tick};})()`);row.advanced=await runtime();
  await wait(`(()=>{const e=document.querySelector('.game-runtime-editor .engine-viewport[data-engine-viewport="game"][data-viewport-visible="true"] .engine-viewport-webgl');const r=e?.getBoundingClientRect();return !!(e&&r.width>0&&r.height>0&&Number(e.dataset.renderTick)>0&&!document.querySelector('.engine-model-resource-status'));})()`);
  row.visibleRunning=await evaluate(`({tick:Number(document.querySelector('.game-runtime-editor .engine-viewport-webgl').dataset.renderTick)})`);await screenshot('running-preview');
  await menu('运行','暂停');await wait(`(async()=>{const r=await window.aiGameStudio.workspace.snapshot();return r.ok&&r.value.runtime.status==='paused';})()`);row.paused=await runtime();
  await wait(`Number(document.querySelector('.game-runtime-editor .engine-viewport-webgl')?.dataset.renderTick)===${row.paused.tick}&&!document.querySelector('.engine-model-resource-status')`);
  row.visiblePaused=await evaluate(`({tick:Number(document.querySelector('.game-runtime-editor .engine-viewport-webgl').dataset.renderTick)})`);assert.equal(row.visiblePaused.tick,row.paused.tick);await screenshot('paused-preview');
  await menu('运行','停止');await wait(`(async()=>{const r=await window.aiGameStudio.workspace.snapshot();return r.ok&&r.value.runtime.status==='stopped';})()`);row.stopped=await runtime();flush();
  await click('.activity-bar button[aria-label="构建"]');const started=performance.now();await clickText('.side-tool button','Development');await wait(`!!document.querySelector('.build-report-editor pre')`);row.buildMs=performance.now()-started;assert(row.buildMs<=contract.buildDeadlineMs);row.build=JSON.parse(await evaluate(`document.querySelector('.build-report-editor pre').textContent`));await screenshot('development-build');
  assert(!Object.keys(row.build.files).some(p=>/\.(?:ts|js|mjs|cjs)$/iu.test(p)||/(?:AGENTS|\.aigame|\.ai[/]|node_modules|electron)/iu.test(p)));
  await menu('文件','关闭项目');await wait(`!!document.querySelector('.start-shell')`);
  const backend={imageInspectorExecutable:resolve('target/debug/ai-game-player.exe'),uiFontPath:resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf')};
  const definition=prepareNativeProjectDefinition(job.root,undefined,backend),host=await NativeProjectSession.open(job.root,resolve('target/debug/game-runtime.exe'),{observe:false,render:false,seed:contract.seed,compilerBackend:backend});
  try{for(let start=0;start<frames.length;start+=8){const r=await host.advance(frames.slice(start,start+8));assert.equal(r.failure,null);}const keys=definition.command.components.map(([key])=>key),observed=[];for(let start=0;start<keys.length;start+=contract.componentQueryPageSize){const page=await host.observeNative(keys.slice(start,start+contract.componentQueryPageSize));assert.equal(page.tick,contract.replayTicks);assert.equal(page.failed,false);observed.push(...page.components);}row.nativeComponents=normalize(observed.map(v=>[v.key,v.component]));assert.equal(host.tick,contract.replayTicks);}finally{await host.close();}
  const portable=join(folder,'portable');cpSync(row.build.outputDirectory,portable,{recursive:true});for(const[p,h]of Object.entries(row.build.files))assert.equal(hashFile(join(portable,p)),h);
  const cwd=join(folder,'empty-working-directory');mkdirSync(cwd);const request=join(folder,'player-request.json'),observedPath=join(folder,'player-observed.json');writeFileSync(request,JSON.stringify({ticks:contract.replayTicks,inputs:frames.map((frame,tick)=>({tick,action:frame[0].action,value:frame[0].value}))}));artifacts.push(request);
  const executable=join(portable,basename(row.build.executable)),hidden=job.root+'-temporarily-unavailable';assert(resolve(job.root).startsWith(out+sep)&&resolve(hidden).startsWith(out+sep));renameSync(job.root,hidden);
  try{const r=spawnSync(executable,['--observe-runtime',observedPath,'--request',request],{windowsHide:true,cwd,timeout:60000,encoding:'utf8',maxBuffer:4*1024*1024,env:{SystemRoot:process.env.SystemRoot,WINDIR:process.env.WINDIR,PATH:join(process.env.SystemRoot,'System32'),TMP:cwd,TEMP:cwd}});row.portableProcess={exit:r.status,stdout:r.stdout,stderr:r.stderr,error:r.error?.message,executable,sha256:hashFile(executable),sourceUnavailable:true};assert.equal(r.status,0,r.stdout+r.stderr);}finally{renameSync(hidden,job.root);}
  artifacts.push(observedPath);row.player=readJson(observedPath);assert.equal(row.player.status,'completed');assert.equal(row.player.tick,contract.replayTicks);assert.deepEqual(normalize(row.player.components),row.nativeComponents);assert.deepEqual(source(job.root),row.completedSource);
  row.status='PASS';return{changes:contract.changesPerJourney,reviewedFiles:row.steps.reduce((n,v)=>n+v.reviewedFiles.length,0),reopened:true,previewRunPauseStop:true,guiBuild:true,fixedReplayTicks:contract.replayTicks,selectedSemanticComponentsMatched:row.nativeComponents.length,qualification:'NOT_RUN'};
 }catch(error){row.error=String(error.stack??error);flush();if(cdp)try{await screenshot('failure');row.body=await evaluate('document.body.innerText.slice(-5000)');}catch{}throw error;}
 finally{
  registry.dispose();if(cdp&&!exited){try{await evaluate('window.aiGameStudio.projects.close()');await evaluate('void window.aiGameStudio.window.close();true');}catch{}}
  const timer=setTimeout(()=>child.kill(),10000);row.applicationExit=await Promise.race([closed,delay(15000).then(()=>({code:null,signal:null,cleanupTimedOut:true}))]);clearTimeout(timer);cdp?.close();child.stdout.destroy();child.stderr.destroy();for(const name of['stdout.txt','stderr.txt'])if(existsSync(join(folder,name)))artifacts.push(join(folder,name));flush();
 }
}})),[...inputs],()=>artifacts);
