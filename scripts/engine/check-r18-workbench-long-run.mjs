const memoryV3=process.argv.includes('--memory-v3');
import {startMemoryObserver, memoryInputs, warmStudio, warmPlayer} from './r18-memory-observer.mjs';
import assert from 'node:assert/strict';
import {spawn,execFileSync} from 'node:child_process';
import {createServer} from 'node:net';
import {appendFileSync,copyFileSync,existsSync,mkdirSync,mkdtempSync,readFileSync,writeFileSync} from 'node:fs';
import {dirname,join,resolve} from 'node:path';
import {hashFile,readJson,runEngineGate} from './evidence.ts';

const profilePath=process.argv[2]??'docs/testing/R18-WORKBENCH-LONG-RUN-v1.json';
const profile=readJson(profilePath),preflight=process.argv.includes('--preflight');
const presetIndex=process.argv.indexOf('--preset'),selectedPreset=presetIndex<0?null:process.argv[presetIndex+1];
assert(selectedPreset===null||profile.presets.includes(selectedPreset),'Unknown preset; frozen full matrix remains required');
assert.equal(profile.identity,'r18-workbench-long-run/1');
assert.equal(profile.durationSeconds,3600);assert.equal(profile.sampleSeconds,30);
for(const ref of[profile.preparedDelivery,profile.sourceJourney,profile.originalContract])assert.equal(hashFile(ref.path),ref.sha256,ref.path);
const prepared=readJson(profile.preparedDelivery.path),seeds=readJson(profile.sourceJourney.path);
for(const[p,h]of Object.entries({...prepared.sources,...prepared.copied,...prepared.hashes}))assert.equal(hashFile(p),h,p);
const base=resolve('artifacts/engine-functional/r18-workbench-long-run');mkdirSync(base,{recursive:true});
const out=mkdtempSync(join(base,preflight?'preflight-':'run-')),raw=join(out,'observations.json'),rows=[],artifacts=[raw];
const entry=resolve('scripts/engine/r18-long-run-workbench-main.mjs'),processProbe=resolve('scripts/engine/r18-owned-process-snapshot.py');
const inputs=new Set([process.argv[1],profilePath,entry,processProbe,process.execPath,...[profile.preparedDelivery,profile.sourceJourney,profile.originalContract].map(r=>r.path),...Object.keys(prepared.sources),...Object.keys(prepared.hashes),...Object.keys(prepared.copied)]);
if(memoryV3)for(const p of memoryInputs)inputs.add(p);
const jobs=(preflight?['mixed']:selectedPreset?[selectedPreset]:profile.presets).map(preset=>{
 const seed=seeds.find(s=>s.id===preset);assert(seed?.status==='PASS');
 const root=join(out,preset,'project');mkdirSync(root,{recursive:true});
 for(const[p,h]of Object.entries(seed.completedSource)){const from=join(seed.root,p),to=join(root,p);assert.equal(hashFile(from),h);mkdirSync(dirname(to),{recursive:true});copyFileSync(from,to);inputs.add(from);inputs.add(to);}
 return{preset,root,sourceHashes:seed.completedSource};
});
const flush=()=>writeFileSync(raw,JSON.stringify({profile:profilePath,requiredPresets:profile.presets,selectedPresets:jobs.map(j=>j.preset),mode:preflight?'ACTION_PREFLIGHT_NOT_LONG_RUN':'FULL_DURATION_FUNCTIONAL_RUN',qualification:'NOT_RUN',formalAdmission:false,rows},null,2)+'\n');flush();
console.log(JSON.stringify({event:'prepared',out,mode:preflight?'preflight':'long-run',jobs:jobs.map(j=>j.preset),durationSeconds:preflight?0:profile.durationSeconds}));
const delay=ms=>new Promise(r=>setTimeout(r,ms));
async function port(){const s=createServer();await new Promise(r=>s.listen(0,'127.0.0.1',r));const p=s.address().port;await new Promise(r=>s.close(r));return p;}
async function connect(url){const socket=new WebSocket(url);await new Promise((r,j)=>{socket.addEventListener('open',r,{once:true});socket.addEventListener('error',j,{once:true});});let seq=0;const pending=new Map();socket.addEventListener('message',e=>{const v=JSON.parse(e.data),p=pending.get(v.id);if(p){pending.delete(v.id);clearTimeout(p.timer);if(v.error)p.reject(Error(JSON.stringify(v.error)));else p.resolve(v.result);}});return{call:(method,params={})=>new Promise((resolve,reject)=>{const id=++seq,timer=setTimeout(()=>{pending.delete(id);reject(Error('CDP timeout '+method));},20000);pending.set(id,{resolve,reject,timer});socket.send(JSON.stringify({id,method,params}));}),close(){for(const p of pending.values()){clearTimeout(p.timer);p.reject(Error('CDP closed'));}pending.clear();socket.close();}};}
const guard=s=>({sessionId:s.sessionId,generation:s.generation,expectedTick:s.tick});
const selected=[{object:'fixture:ui',component:'fixture:ui-state'},{object:'fixture:audio',component:'fixture:audio-bus'}];
const compact=`({status:d.status,sessionId:d.sessionId,generation:d.generation,tick:d.tick,executionRevision:d.executionRevision,nativeInput:d.nativeInput,nativeReleaseControl:d.nativeReleaseControl,diagnostics:d.diagnostics,observation:d.observation,pendingInputs:d.pendingInputs,hostPid:d.hostPid,renderWork:d.renderWork})`;

await runEngineGate('R18','r18-engine-qualification/1',preflight?'P91-01-long-run-action-preflight':'P91-01-workbench-long-run',
 'ACTUAL_WORKBENCH_LONG_RUN_INVALIDATION_AND_RETIREMENT_NOT_NUMERICAL_QUALIFICATION',jobs.map(job=>({id:job.preset,async run(){
 const folder=dirname(job.root),debugPort=await port(),geometry=join(folder,'geometry.json');
 writeFileSync(geometry,JSON.stringify({status:'NOT_OBSERVED'}));
 const env={...process.env,NODE_OPTIONS:'',AIGAME_STUDIO_ROOT:prepared.applicationRoot,AIGAME_STUDIO_USER_DATA:join(folder,'profile'),AIGAME_COMPUTE_SERVICE_DIRECTORY:join(folder,'compute'),AIGAME_STUDIO_UI2_GATE_PROJECT:job.root,AIGAME_LONG_RUN_GEOMETRY:geometry};delete env.ELECTRON_RUN_AS_NODE;
 const child=spawn(prepared.runtimeExecutable,[entry,'--remote-debugging-port='+debugPort],{windowsHide:true,env,stdio:['ignore','pipe','pipe']});
 let memory;let exited=false,cdp,started,logError,closedNormally=false;const exit=new Promise(r=>child.once('exit',(code,signal)=>{exited=true;r({code,signal});}));
 const row={preset:job.preset,root:job.root,status:'RUNNING',mainPid:child.pid,events:[],samples:0,mode:preflight?'PREFLIGHT':'LONG_RUN'};rows.push(row);flush();
 const owned=new Map(),sampleFile=join(folder,'samples.jsonl');writeFileSync(sampleFile,'');artifacts.push(sampleFile,geometry);
 for(const{name,stream}of[{name:'stdout',stream:child.stdout},{name:'stderr',stream:child.stderr}]){const p=join(folder,name+'.txt');writeFileSync(p,'');artifacts.push(p);let bytes=0;stream.on('data',b=>{bytes+=b.length;if(bytes<=profile.logLimitBytes)appendFileSync(p,b);else logError=Error('OBSERVER_LOG_LIMIT:'+name);});}
 const scenePath=join(job.root,'scenes/main.game.json'),audioPath=join(job.root,'assets/neutral-tone.wav');
 const originalScene=readFileSync(scenePath),originalAudio=readFileSync(audioPath);
 const bus=JSON.parse(originalScene).objects.flatMap(o=>o.components).find(c=>c.id==='fixture:audio-bus');assert(bus);
 async function evaluate(expression){if(logError)throw logError;const v=await cdp.call('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});if(v.exceptionDetails)throw Error(JSON.stringify(v.exceptionDetails));return v.result.value;}
 async function wait(expression,ms=60000){const until=performance.now()+ms;while(performance.now()<until){if(exited)throw Error('Private Electron exited before completion');if(await evaluate(expression))return;await delay(100);}throw Error('UI wait failed: '+expression+'\n'+await evaluate('document.body.innerText.slice(-2500)'));}
 async function command(name,args={},mode='state',expectedCode){
  const result=await evaluate(`(async()=>{const r=await window.aiGameStudio.workspace.execute(${JSON.stringify(name)},${JSON.stringify(args)});if(!r.ok)return{error:r.error};const d=r.value.data;return{data:${mode==='raw'?'d':compact}};})()`);
  if(expectedCode){assert.equal(result.error?.code,expectedCode,JSON.stringify(result));return result.error;}
  assert.equal(result.error,undefined,JSON.stringify(result.error));return result.data;
 }
 async function clickText(selector,text){assert(await evaluate(`(()=>{const e=[...document.querySelectorAll(${JSON.stringify(selector)})].find(e=>e.textContent.trim()===${JSON.stringify(text)});if(!e||e.disabled)return false;e.click();return true;})()`),'Missing '+text);}
 async function game(){await clickText('.main-menu button','运行');await clickText('.main-menu-popup button','Player 诊断');}
 async function closeProject(){await clickText('.main-menu button','文件');await clickText('.main-menu-popup button','关闭项目');await wait(`!!document.querySelector('.start-shell')`);}
 async function reopenProject(){await clickText('.start-nav button','打开与最近项目');await wait(`!!document.querySelector('.recent-projects')`);assert(await evaluate(`(()=>{const e=[...document.querySelectorAll('.recent-projects button')].find(b=>b.querySelector('small')?.textContent===${JSON.stringify(job.root)});if(!e)return false;e.click();return true;})()`));await wait(`!!document.querySelector('.main-menu')`);}
 async function visible(tick){await wait(`(()=>{const e=document.querySelector('.game-runtime-editor .engine-viewport[data-viewport-visible="true"]');const c=e?.querySelector('.engine-viewport-webgl');const r=c?.getBoundingClientRect();return !!(c&&r.width>0&&r.height>0&&Number(c.dataset.renderTick)${tick===undefined?'>0':'==='+tick}&&!document.querySelector('.engine-model-resource-status')&&!c.getContext('webgl2').isContextLost());})()`);}
 async function screenshot(name,viewport=false){let clip;if(viewport)clip=await evaluate(`(()=>{const r=document.querySelector('.game-runtime-editor .engine-viewport').getBoundingClientRect();return{x:r.x,y:r.y,width:r.width,height:r.height,scale:1};})()`);const capture=await cdp.call('Page.captureScreenshot',{format:'png',captureBeyondViewport:false,...(clip?{clip}:{})});const p=join(folder,name+'.png');writeFileSync(p,Buffer.from(capture.data,'base64'));artifacts.push(p);return{path:p,sha256:hashFile(p)};}
 function processSnapshot(){const p=JSON.parse(execFileSync('python',[processProbe,'snapshot',String(child.pid)],{encoding:'utf8',windowsHide:true,timeout:30000,maxBuffer:2*1024*1024}));for(const x of p.processes)if(x.status==='MEASURED')owned.set(x.pid+':'+x.birth,{pid:x.pid,birth:x.birth,name:x.name});return p;}
 async function retirement(identities,label){const p=join(folder,label+'-identities.json');writeFileSync(p,JSON.stringify(identities));artifacts.push(p);let value;const until=performance.now()+15000;do{value=JSON.parse(execFileSync('python',[processProbe,'retirement',p],{encoding:'utf8',windowsHide:true,timeout:30000}));if(!value.alive.length)return value;await delay(500);}while(performance.now()<until);assert.deepEqual(value.alive,[],label);return value;}
 const nativeOwners=()=>[...owned.values()].filter(x=>x.name.toLowerCase()==='game-runtime.exe');
 async function snapshot(label){const state=await command('runtime.read_state'),view=await evaluate(`(()=>{const e=document.querySelector('.game-runtime-editor .engine-viewport'),c=e?.querySelector('.engine-viewport-webgl');return{tick:c?.dataset.renderTick?Number(c.dataset.renderTick):null,viewport:e?{...e.dataset}:null,width:innerWidth,height:innerHeight,dpr:devicePixelRatio,resourceError:document.querySelector('.engine-model-resource-status')?.textContent??null};})()`);assert.equal(Math.round(view.width*view.dpr),1280);assert.equal(Math.round(view.height*view.dpr),720);const sample={label,elapsedMs:started===undefined?null:performance.now()-started,state,view,processes:processSnapshot()};appendFileSync(sampleFile,JSON.stringify(sample)+'\n');row.samples++;row.lastSample={label,elapsedMs:sample.elapsedMs,tick:state.tick,status:state.status,viewTick:view.tick};flush();return sample;}
 async function paused(){const state=await command('runtime.pause');assert.equal(state.status,'paused');assert.equal(state.nativeInput.queued,0);assert.equal(state.nativeInput.inFlight,0);assert.equal(state.nativeReleaseControl.pending,0);await visible(state.tick);return state;}
 const initialArgs={ticks:1,continuous:false,seed:profile.seed,recordInputs:false};
 let initialComponents,baselineLog,baselineReplay;
 async function recorded144(name){let state=await command(name,{ticks:8,continuous:false,seed:profile.seed,recordInputs:true});while(state.tick<144)state=await command('runtime.advance_ticks',{...guard(state),ticks:Math.min(8,144-state.tick)});assert.equal(state.tick,144);return state;}
 async function fresh(old){const state=await command('runtime.restart',initialArgs);assert.equal(state.tick,1);assert.equal(state.status,'paused');if(old){assert.notEqual(state.sessionId,old.sessionId);await command('runtime.advance_ticks',{...guard(old),ticks:1},'state','RUNTIME_CHECKPOINT_CONFLICT');}const trace=await command('runtime.read_trace',{components:selected});assert.deepEqual(trace.observation.components,initialComponents);return state;}
 async function resume(){const before=await command('runtime.resume',{ticks:1,continuous:true});assert.equal(before.status,'running');await visible();await wait(`(async()=>{const r=await window.aiGameStudio.workspace.execute('runtime.read_state',{});return r.ok&&r.value.data.status==='running'&&r.value.data.tick>${before.tick};})()`);return before;}
 async function event(kind){
  const event={kind,startedMs:started===undefined?null:performance.now()-started,status:'STARTED'};row.events.push(event);flush();
  const old=await paused();event.before=old;await snapshot('before-'+kind);
  if(kind==='project-reopen'){
   const oldOwners=nativeOwners();await closeProject();event.retirement=await retirement(oldOwners,'project-retired');
   await reopenProject();await game();event.recovered=await fresh(old);
  }else if(kind==='resource-revision'){
   const changed=Buffer.from(originalAudio);changed[44]^=1;writeFileSync(audioPath,changed);
   event.rejection=await command('runtime.restart',initialArgs,'state','NATIVE_RESOURCE_HASH_MISMATCH');
   const failed=await command('runtime.read_trace',{components:selected});assert.equal(failed.status,'failed');assert.equal(failed.sessionId,undefined);assert.equal(failed.observation,null);event.failed=failed;
   event.retirement=await retirement(nativeOwners(),'resource-retired');writeFileSync(audioPath,originalAudio);event.recovered=await fresh(old);
  }else if(kind==='source-revision'){
   const volume=bus.data.volume===0.5?0.25:0.5;
   await command('scene.component.update',{scene:'scenes/main.game.json',objectId:'fixture:audio',componentId:'fixture:audio-bus',data:{volume}},'raw');
   event.revised=await command('runtime.restart',initialArgs);assert.notEqual(event.revised.executionRevision,old.executionRevision);
   const trace=await command('runtime.read_trace',{components:selected});assert.equal(trace.observation.components.find(c=>c.key.component==='fixture:audio-bus').component.value.volume,volume);
   await command('runtime.run_replay',{inputLogId:baselineLog.inputLogId},'raw','NATIVE_INPUT_LOG_REVISION_CONFLICT');
   await command('scene.component.update',{scene:'scenes/main.game.json',objectId:'fixture:audio',componentId:'fixture:audio-bus',data:{volume:bus.data.volume}},'raw');
   assert(readFileSync(scenePath).equals(originalScene));event.recovered=await fresh(old);
  }else if(kind==='webgl-context-rebuild'){
   event.beforeImage=await screenshot('before-device',true);
   await evaluate(`(()=>{const c=document.querySelector('.game-runtime-editor .engine-viewport-webgl'),g=c.getContext('webgl2'),extension=g.getExtension('WEBGL_lose_context');if(!extension)throw Error('CONTEXT_LOSS_EXTENSION_UNAVAILABLE');window.__r18Context={extension,lost:false,restored:false};c.addEventListener('webglcontextlost',()=>{window.__r18Context.lost=true;},{once:true});c.addEventListener('webglcontextrestored',()=>{window.__r18Context.restored=true;},{once:true});extension.loseContext();return true;})()`);
   await wait('window.__r18Context.lost===true');await evaluate('window.__r18Context.extension.restoreContext();true');await wait('window.__r18Context.restored===true');await visible(old.tick);
   event.afterImage=await screenshot('after-device',true);assert.equal(event.afterImage.sha256,event.beforeImage.sha256,'Paused compositor viewport differs after context rebuild');
   await evaluate('delete window.__r18Context;true');event.recovered=await command('runtime.read_state');assert.deepEqual(guard(event.recovered),guard(old));
  }else if(kind==='seed-and-replay'){
   const recorded=await recorded144('runtime.restart');
   const log=await command('runtime.export_input_log',guard(recorded),'raw');assert.equal(log.inputLogId,baselineLog.inputLogId);
   const replay=await command('runtime.run_replay',{inputLogId:log.inputLogId},'raw');assert.equal(replay.status,'completed');assert.equal(replay.tick,144);assert.deepEqual(replay.hashes,baselineReplay.hashes);assert.deepEqual(replay.diagnostics,[]);event.replay={inputLogId:log.inputLogId,ticks:replay.tick,hashes:replay.hashes};
   event.recovered=await fresh(old);
  }else throw Error('Unknown frozen event');
  await visible(event.recovered.tick);await resume();event.status='PASS';event.completedMs=started===undefined?null:performance.now()-started;await snapshot('after-'+kind);flush();
  console.log(JSON.stringify({event:'invalidation-completed',preset:job.preset,kind,elapsedSeconds:event.completedMs===null?null:event.completedMs/1000}));
 }
 try{
  if(memoryV3){memory=await startMemoryObserver({pid:child.pid,folder,host:'Studio',preset:job.preset,preflight,inputs});artifacts.push(memory.receipt);}
  const until=performance.now()+120000;let target;while(performance.now()<until&&!exited){try{target=(await(await fetch(`http://127.0.0.1:${debugPort}/json`)).json()).find(t=>t.type==='page'&&t.url.startsWith('file:'));if(target)break;}catch{}await delay(100);}assert(target,'No private renderer');cdp=await connect(target.webSocketDebuggerUrl);
  await wait(`!!document.querySelector('.main-menu')`);assert(existsSync(geometry));row.geometry=readJson(geometry);assert.equal(row.geometry.status,'ACTUAL_WINDOW');
  await game();
  const recorded=await recorded144('runtime.start');baselineLog=await command('runtime.export_input_log',guard(recorded),'raw');
  baselineReplay=await command('runtime.run_replay',{inputLogId:baselineLog.inputLogId},'raw');assert.equal(baselineReplay.status,'completed');assert.equal(baselineReplay.tick,144);assert.deepEqual(baselineReplay.diagnostics,[]);row.baselineReplay={inputLogId:baselineLog.inputLogId,hashes:baselineReplay.hashes};
  const initial=await command('runtime.restart',initialArgs);assert.equal(initial.tick,1);initialComponents=(await command('runtime.read_trace',{components:selected})).observation.components;row.initialComponents=initialComponents;
  await resume();await visible();if(memory){row.memoryWarmup=await warmStudio(evaluate,wait);await memory.begin(row.memoryWarmup);}row.startImage=await screenshot('start');started=performance.now();row.startedAt=new Date().toISOString();await snapshot('start');
  if(preflight){for(const action of profile.events){await delay(1000);await event(action.kind);}}
  else{
   let index=0,nextSample=profile.sampleSeconds*1000,lastTick=0,lastViewTick=0,lastSession;
   while(performance.now()-started<profile.durationSeconds*1000){
    const elapsed=performance.now()-started;
    if(index<profile.events.length&&elapsed>=profile.events[index].atSeconds*1000){await event(profile.events[index++].kind);lastSession=undefined;}
    if(performance.now()-started>=nextSample){const sample=await snapshot('interval');assert.equal(sample.state.status,'running');assert.equal(sample.view.resourceError,null);assert(sample.view.tick>0);if(lastSession===sample.state.sessionId){assert(sample.state.tick>lastTick,'Authoritative tick made no progress');assert(sample.view.tick>lastViewTick,'Visible frame made no progress');}lastSession=sample.state.sessionId;lastTick=sample.state.tick;lastViewTick=sample.view.tick;nextSample+=profile.sampleSeconds*1000;assert(performance.now()-started-nextSample<profile.sampleSeconds*1000,'Observation fell more than one interval behind');if(row.samples%10===0)console.log(JSON.stringify({event:'progress',preset:job.preset,...row.lastSample}));}
    await delay(1000);
   }
   assert.equal(index,profile.events.length);assert(performance.now()-started>=profile.durationSeconds*1000);
  }
  row.elapsedMs=performance.now()-started;if(memory)memory.end(row.events,row.elapsedMs);row.finalPaused=await paused();await snapshot('final-paused');row.endImage=await screenshot('end');row.stopped=await command('runtime.stop');assert.equal(row.stopped.status,'stopped');
  for(const[p,h]of Object.entries(job.sourceHashes))assert.equal(hashFile(join(job.root,p)),h);row.sourcePreserved=true;
  await closeProject();row.nativeRetirement=await retirement(nativeOwners(),'final-native-retired');
  if(memory){await memory.stop();row.memoryObservation=memory.receipt;}
  await evaluate('void window.aiGameStudio.window.close();true').catch(()=>{});
  row.applicationExit=await Promise.race([exit,delay(15000).then(()=>null)]);assert.deepEqual(row.applicationExit,{code:0,signal:null});
  row.allObservedRetirement=await retirement([...owned.values()],'all-observed-retired');if(memory)memory.retire();closedNormally=true;row.status='PASS';flush();
  return{actualElapsedMs:row.elapsedMs,requiredElapsedMs:preflight?0:3600000,preflightOnly:preflight,events:row.events.map(e=>({kind:e.kind,status:e.status})),samples:row.samples,sourcePreserved:true,normalExit:true,observedOwnersRetired:owned.size,qualification:'NOT_RUN'};
 }catch(error){row.status='FAIL';row.error=String(error.stack??error);flush();if(cdp&&!exited)try{row.failureImage=await screenshot('failure');}catch{}throw error;}
 finally{
  if(memory)await memory.stop();
  writeFileSync(scenePath,originalScene);writeFileSync(audioPath,originalAudio);
  if(!closedNormally){if(cdp&&!exited){try{await command('runtime.stop');}catch{}try{await evaluate('window.aiGameStudio.projects.close()');}catch{}try{await evaluate('void window.aiGameStudio.window.close();true');}catch{}}if(!exited){const timer=setTimeout(()=>{row.forcedCleanup=true;child.kill();},10000);row.cleanupExit=await Promise.race([exit,delay(15000).then(()=>({timeout:true}))]);clearTimeout(timer);}}
  cdp?.close();child.stdout.destroy();child.stderr.destroy();flush();
 }
 }})),[...inputs],()=>artifacts);
