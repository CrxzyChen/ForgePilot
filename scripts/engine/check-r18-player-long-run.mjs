import {startMemoryObserver, memoryInputs, warmStudio, warmPlayer} from './r18-memory-observer.mjs';
import assert from 'node:assert/strict';
import {spawn,execFileSync} from 'node:child_process';
import {appendFileSync,copyFileSync,existsSync,mkdirSync,mkdtempSync,writeFileSync} from 'node:fs';
import {basename,dirname,join,resolve} from 'node:path';
import {build} from 'esbuild';
import {NativePlayerControlClient} from '../../studio/runtime-host/adapters/native-player-control-client.ts';
import {hashFile,readJson,runEngineGate} from './evidence.ts';

const profilePath=process.argv[2]??'docs/testing/R18-PLAYER-LONG-RUN-v4.json',profile=readJson(profilePath);
const memoryV3=process.argv.includes('--memory-v3');
const preflight=process.argv.includes('--preflight'),prepareOnly=process.argv.includes('--prepare-only');
const selectedIndex=process.argv.indexOf('--preset'),preset=selectedIndex<0?'mixed':process.argv[selectedIndex+1];
assert.equal(profile.identity,'r18-player-long-run/4');assert(profile.presets.includes(preset));assert.equal(profile.durationSeconds,3600);assert.equal(profile.sampleSeconds,30);
assert.deepEqual(profile.startupObserver,{windowDiscoveryTimeoutMs:10000,frameReadyTimeoutMs:10000,framePollMs:250,audioInventoryMaximumAttempts:2});
for(const ref of[profile.sourceJourney,profile.originalContract])assert.equal(hashFile(ref.path),ref.sha256);
const seed=readJson(profile.sourceJourney.path).find(r=>r.id===preset);assert.equal(seed.status,'PASS');
const base=resolve('artifacts/engine-functional/r18-player-long-run');mkdirSync(base,{recursive:true});
const out=mkdtempSync(join(base,prepareOnly?'prepared-':preflight?'preflight-':'run-')),root=join(out,'portable'),cwd=join(out,'empty-cwd');mkdirSync(root);mkdirSync(cwd);
const processProbe=resolve('scripts/engine/r18-owned-process-snapshot.py'),windowProbe=resolve('scripts/engine/r18-player-window-observation.py');
const inputs=new Set([process.argv[1],profilePath,profile.sourceJourney.path,profile.originalContract.path,process.execPath,processProbe,windowProbe]);
if(memoryV3)for(const p of memoryInputs)inputs.add(p);
for(const[p,h]of Object.entries(seed.build.files)){const from=join(seed.build.outputDirectory,p),to=join(root,p);assert.equal(hashFile(from),h,p);mkdirSync(dirname(to),{recursive:true});copyFileSync(from,to);inputs.add(from);inputs.add(to);}
const windowTitle=readJson(join(root,'game/player-package.json')).project.name;assert.equal(typeof windowTitle,'string');assert(windowTitle.length>0);
const dependencies=await build({entryPoints:[process.argv[1]],bundle:true,platform:'node',format:'esm',packages:'external',write:false,metafile:true,outdir:join(out,'unused'),logLevel:'silent'});
for(const p of Object.keys(dependencies.metafile.inputs))inputs.add(p);
const preparation={profile:{path:resolve(profilePath),sha256:hashFile(profilePath)},preset,requiredPresets:profile.presets,executable:join(root,basename(seed.build.executable)),packageFiles:seed.build.files,prepareOnly,preflight,actorsStarted:0,qualification:'NOT_RUN',formalAdmission:false};
writeFileSync(join(out,'prepared.json'),JSON.stringify(preparation,null,2)+'\n');inputs.add(join(out,'prepared.json'));
console.log(JSON.stringify({event:'prepared',out,preset,prepareOnly,preflight,requiredSeconds:3600}));
if(!prepareOnly){
 const raw=join(out,'observations.json'),samples=join(out,'samples.jsonl'),stdoutPath=join(out,'stdout.jsonl'),stderrPath=join(out,'stderr.txt');
 const artifacts=[raw,samples,stdoutPath,stderrPath];for(const p of[samples,stdoutPath,stderrPath])writeFileSync(p,'');
 const row={preset,status:'NOT_STARTED',mode:preflight?'ACTION_PREFLIGHT_NOT_LONG_RUN':'FULL_DURATION_FUNCTIONAL_RUN',requiredPresets:profile.presets,qualification:'NOT_RUN',formalAdmission:false,events:[],samples:0};
 const flush=()=>writeFileSync(raw,JSON.stringify(row,null,2)+'\n');flush();
 const delay=ms=>new Promise(r=>setTimeout(r,ms));
 await runEngineGate('R18','r18-engine-qualification/1',preflight?'P91-01-player-long-run-action-preflight':'P91-01-player-long-run','ORDINARY_PORTABLE_WINDOW_CONTINUOUS_OWNER_LIFECYCLE_NOT_NUMERICAL_QUALIFICATION',[{id:preset,async run(){
  // The original window rule requires sequential hosts. Refuse a live Studio
  // run registered by this workflow; do not infer termination from stale JSON.
  const studioStatus=readJson(profile.studioExecutionStatus);
  const activePath=resolve(studioStatus.currentLongRunExecution.path);
  assert(existsSync(activePath),'Missing latest Studio execution identity');
  {
   const active=readJson(activePath),identities=join(out,'studio-identities.json');writeFileSync(identities,JSON.stringify([{pid:active.process.pid,birth:active.process.birth,name:'electron.exe'}]));artifacts.push(identities);
   const alive=JSON.parse(execFileSync('python',[processProbe,'retirement',identities],{encoding:'utf8',windowsHide:true,timeout:30000}));assert.deepEqual(alive.alive,[],'Registered Studio long-run is still live; preserve sequential windows');
  }
  const args=['--observe-player-resource-decode','native-player-live-decode/1','--player-control-stdio','native-player-control/13'];
  const child=spawn(preparation.executable,args,{cwd,windowsHide:false,stdio:['pipe','pipe','pipe'],env:{SystemRoot:process.env.SystemRoot,WINDIR:process.env.WINDIR,PATH:join(process.env.SystemRoot,'System32'),TEMP:cwd,TMP:cwd}});
  row.pid=child.pid;row.args=args;row.status='RUNNING';flush();
  let memory;let exited=false,normal=false,logError,started,birth,initialResources,previousTick=-1,previousFrame=-1;
  const exit=new Promise(r=>child.once('close',(code,signal)=>{exited=true;r({code,signal});}));
  for(const{stream,path}of[{stream:child.stdout,path:stdoutPath},{stream:child.stderr,path:stderrPath}]){let bytes=0;stream.on('data',b=>{bytes+=b.length;if(bytes<=profile.logLimitBytes)appendFileSync(path,b);else logError=Error('OBSERVER_LOG_LIMIT');});}
  const client=new NativePlayerControlClient(child,{protocol:'native-player-control/13',timeoutMs:30000}),owners=new Map();
  function processes(){const value=JSON.parse(execFileSync('python',[processProbe,'snapshot',String(child.pid)],{encoding:'utf8',windowsHide:true,timeout:30000,maxBuffer:2*1024*1024}));for(const p of value.processes)if(p.status==='MEASURED')owners.set(p.pid+':'+p.birth,{pid:p.pid,birth:p.birth,name:p.name});return value;}
  function window(mode,...args){return JSON.parse(execFileSync('python',[windowProbe,String(child.pid),String(birth),mode,...args.map(String),'--title',windowTitle],{encoding:'utf8',windowsHide:true,timeout:30000,maxBuffer:1048576}));}
  let audioState,audioSequence=0;
  async function currentAudio(){
   audioState??=client.audioSnapshot;assert(audioState,'Audio owner unavailable');
   row.audioInventory??=[];
   for(let attempt=0;attempt<profile.startupObserver.audioInventoryMaximumAttempts;attempt++){
    const reply=await client.audioRequest({protocol:'native-audio-device/1',requestId:'long:inventory:'+ ++audioSequence,hostSession:audioState.hostSession,inventoryRevision:audioState.inventoryRevision,operation:{op:'inventory'}});
    assert.equal(reply.status,'AUDIO');audioState=reply.data;row.audioInventory.push(reply.data);flush();
    if(audioState.error===null){assert.equal(audioState.status,'ready');assert(audioState.selected);return audioState;}
    assert.equal(audioState.error.code,'NATIVE_AUDIO_INVENTORY_STALE');
   }
   throw Error('Audio inventory did not reach a current reply');
  }
  async function firstPresentedFrame(){
   const path=join(out,'startup-frame-attempts.jsonl');writeFileSync(path,'');artifacts.push(path);
   const opened=performance.now(),until=opened+profile.startupObserver.frameReadyTimeoutMs;
   do{
    const reply=await client.readFrameUploads();appendFileSync(path,JSON.stringify({elapsedMs:performance.now()-opened,reply})+'\n');
    assert.equal(reply.status,'FRAME_UPLOADS_OBSERVED');assert.equal(reply.data.error,null);
    if(reply.data.outcome==='PRESENTED_OR_OFFSCREEN_RENDERED'&&reply.data.context.sourceTick>0){row.firstPresentedFrame=reply.data.context;return;}
    assert.equal(reply.data.outcome,'DEFERRED');await delay(profile.startupObserver.framePollMs);
   }while(performance.now()<until);
   throw Error('Player did not present within the startup observer deadline');
  }
  async function sample(label,checkProgress=true){
   if(logError)throw logError;assert(!exited,'Owned Player exited early');
   const frame=await client.readFrameUploads(),renderer=await client.readRendererResources();
   assert.equal(frame.status,'FRAME_UPLOADS_OBSERVED');assert.equal(renderer.status,'RENDERER_OBSERVED');
   const f=frame.data,r=renderer.data;assert.equal(f.outcome,'PRESENTED_OR_OFFSCREEN_RENDERED');assert.equal(f.complete,true);assert.equal(f.droppedEvents,0);assert.equal(f.error,null);
   assert.equal(r.format,'native-player-renderer-resources/3');assert.equal(r.complete,true);assert.equal(r.droppedRecords,0);assert.equal(r.sourceAliasesTruncated,false);assert.equal(r.drawItemsTruncated,0);
   assert(Number.isSafeInteger(f.context.sourceTick)&&f.context.sourceTick>0);assert(Number.isSafeInteger(f.context.renderAttempt));
   if(checkProgress){assert(f.context.sourceTick>previousTick,'Authoritative Player Tick made no progress');assert(f.context.renderAttempt>previousFrame,'Player frame made no progress');}
   previousTick=f.context.sourceTick;previousFrame=f.context.renderAttempt;
   const geometry=window('read');assert.equal(geometry.dpi,96);assert.deepEqual([geometry.width,geometry.height],[1280,720]);
   assert.equal(client.state.pendingRequests,0);assert.equal(client.state.bufferedBytes,0);assert.equal(client.state.timerActive,false);
   const value={label,elapsedMs:started===undefined?null:performance.now()-started,frame,renderer,geometry,processes:processes(),control:client.state};appendFileSync(samples,JSON.stringify(value)+'\n');row.samples++;row.lastSample={label,elapsedMs:value.elapsedMs,tick:previousTick,renderAttempt:previousFrame};flush();return value;
  }
  function capture(name){const path=join(out,name+'.png'),geometry=window('capture',path);artifacts.push(path);return{path,sha256:hashFile(path),geometry};}
  async function event(kind){
   const value={kind,status:'STARTED',startedMs:performance.now()-started};row.events.push(value);flush();
   if(kind==='default-audio-recover'){
    const audio=await currentAudio();assert.equal(audio.selected,row.initialAudio.selected);const before=audio.generation;
    const reply=await client.audioRequest({protocol:'native-audio-device/1',requestId:'long:recover',hostSession:audio.hostSession,inventoryRevision:audio.inventoryRevision,operation:{op:'recover',device:audio.selected}});
    assert.equal(reply.status,'AUDIO');assert.equal(reply.data.error,null);assert.equal(reply.data.status,'ready');assert.equal(reply.data.selected,audio.selected);assert(reply.data.generation>before);audioState=reply.data;value.audio=reply.data;
   }else if(kind==='surface-target-rebuild'){
    value.expanded=window('resize',1281,721);assert.deepEqual([value.expanded.width,value.expanded.height],[1281,721]);
    // A complete ordinary render request witnesses the larger target before it
    // is restored; no smaller resolution or reduced content is introduced.
    const expanded=await client.readRendererResources();assert.equal(expanded.status,'RENDERER_OBSERVED');value.expandedTargets=expanded.data.frameTargets;
    assert(value.expandedTargets.some(t=>t.role!=='shadow-depth'&&t.width===1281&&t.height===721));
    value.restored=window('resize',1280,720);const restored=await client.readRendererResources();assert.equal(restored.status,'RENDERER_OBSERVED');
    assert.deepEqual(restored.data.frameTargets,initialResources.frameTargets);assert.equal(restored.data.frameTargetPayloadBytes,initialResources.frameTargetPayloadBytes);value.restoredTargets=restored.data.frameTargets;
   }else throw Error('Unknown frozen Player event');
   await sample('after-'+kind,false);value.status='PASS';value.completedMs=performance.now()-started;flush();console.log(JSON.stringify({event:'invalidation-completed',preset,kind,elapsedSeconds:value.completedMs/1000}));
  }
  try{
   if(memoryV3){memory=await startMemoryObserver({pid:child.pid,folder:out,host:'Player',preset,preflight,inputs});artifacts.push(memory.receipt);}
   row.owner=await client.ready;const firstProcesses=processes();birth=firstProcesses.root.birth;row.birth=birth;
   row.windowPlacement=window('place',1280,720);assert.equal(row.windowPlacement.dpi,96);
   await firstPresentedFrame();row.initialAudio=await currentAudio();const first=await sample('initial',false);initialResources=first.renderer.data;
   if(memory){row.memoryWarmup=await warmPlayer(client);await memory.begin(row.memoryWarmup);}
   row.startImage=capture('start');started=performance.now();row.startedAt=new Date().toISOString();await sample('start',false);
   if(preflight){for(const action of profile.events){await delay(1000);await event(action.kind);}}
   else{let index=0,next=profile.sampleSeconds*1000;while(performance.now()-started<profile.durationSeconds*1000){
    if(index<profile.events.length&&performance.now()-started>=profile.events[index].atSeconds*1000)await event(profile.events[index++].kind);
    if(performance.now()-started>=next){await sample('interval');next+=profile.sampleSeconds*1000;assert(performance.now()-started-next<profile.sampleSeconds*1000,'Observer missed more than one interval');if(row.samples%10===0)console.log(JSON.stringify({event:'progress',preset,...row.lastSample}));}await delay(1000);
   }assert.equal(index,profile.events.length);assert(performance.now()-started>=3600000);}
   row.elapsedMs=performance.now()-started;if(memory)memory.end(row.events,row.elapsedMs);await sample('final',false);row.endImage=capture('end');
   if(memory){await memory.stop();row.memoryObservation=memory.receipt;}
   row.close=await client.requestClose();assert.equal(row.close.status,'CLOSED');assert.deepEqual(client.closeWitness,row.close.data);
   for(const key of['teardownComplete','workerReleased','audioReleased','rendererReleased','windowReleased'])assert.equal(row.close.data[key],true);assert(row.close.data.tick>=previousTick);
   row.applicationExit=await Promise.race([exit,delay(15000).then(()=>null)]);assert.deepEqual(row.applicationExit,{code:0,signal:null});
   const ownerPath=join(out,'owned-identities.json');writeFileSync(ownerPath,JSON.stringify([...owners.values()]));artifacts.push(ownerPath);
   row.retirement=JSON.parse(execFileSync('python',[processProbe,'retirement',ownerPath],{encoding:'utf8',windowsHide:true,timeout:30000}));assert.deepEqual(row.retirement.alive,[]);
   if(memory)memory.retire();
   for(const[p,h]of Object.entries(seed.build.files))assert.equal(hashFile(join(root,p)),h,p);row.packagePreserved=true;normal=true;row.status='PASS';flush();
   return{elapsedMs:row.elapsedMs,requiredMs:preflight?0:3600000,preflightOnly:preflight,samples:row.samples,events:row.events.map(e=>({kind:e.kind,status:e.status})),normalExit:true,teardownWitness:true,packagePreserved:true,qualification:'NOT_RUN'};
  }catch(error){row.status='FAIL';row.error=String(error.stack??error);flush();throw error;}
  finally{if(memory)await memory.stop();if(!normal&&!exited){try{await client.requestClose();}catch{}const timer=setTimeout(()=>{row.forcedCleanup=true;child.kill();},10000);row.cleanupExit=await Promise.race([exit,delay(15000).then(()=>({timeout:true}))]);clearTimeout(timer);}client.detach();child.stdout.destroy();child.stderr.destroy();flush();}
 }}],[...inputs],()=>artifacts);
}
