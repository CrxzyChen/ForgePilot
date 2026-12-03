// Ordinary Player / NativePreviewService only. Invoke through this directory's run-streaming-v3.py with a pinned review.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {spawn} from 'node:child_process';
import {Worker} from 'node:worker_threads';
import {copyFileSync,existsSync,lstatSync,mkdirSync,readFileSync,readdirSync,statSync,writeFileSync} from 'node:fs';
import {dirname,isAbsolute,join,relative,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {parseArgs} from 'node:util';
import {NativePreviewService} from '../../../studio/workspace/native-preview-service.ts';
import {NativeGameHostClient} from '../../../studio/runtime-host/adapters/native-game-host-client.ts';
import {prepareNativeTextures} from '../../../studio/workspace/native-texture-preparation.ts';
import {selectedPackageContract} from '../../../artifacts/c11-frontier-dust-20261107/package-contract.mjs';
import {capturePrepared,studioPackage} from '../../../artifacts/c11-frontier-dust-20261107/package-evidence.mjs';
import {captureClosure} from '../../../artifacts/c11-frontier-motion-continuity-20261106/save-closure.mjs';

const options=Object.fromEntries(['mode','label','exe','project','replay','controls','seconds','slot','diagnostic','backend','backend-validation','gpu-pass-profile'].map(k=>[k,{type:'string'}]));
const {values:a}=parseArgs({options,allowPositionals:false});
for(const k of Object.keys(options))assert(a[k],`Missing --${k}`);
assert(['player','studio'].includes(a.mode));assert(/^[a-z0-9-]+$/u.test(a.label));assert(/^[a-zA-Z0-9_-]+$/u.test(a.slot));
const base=resolve('artifacts/engine-product/N11/ordinary'),out=join(base,a.label),duration=Number(a.seconds),frames=32768;
const declared=JSON.parse(readFileSync(join(base,'recording-'+a.label+'.json'),'utf8')).methods[a.label];
assert(declared);assert.equal(declared.buildProfile,'release');assert.equal(declared.presentationPacing,'uncapped');assert.equal(process.env.RESIDENT_RENDER_PACING,declared.presentationPacing);assert.equal(process.env.AIGAME_PRESENTATION_PACING,'monitor');assert.equal(a.mode,declared.mode);assert.equal(a.diagnostic,declared.diagnostic);
assert(['vulkan','dx12'].includes(a.backend));assert.equal(a.backend,declared.backend);assert.equal(process.env.AIGAME_GRAPHICS_BACKEND,a.backend);
assert(['on','off'].includes(a['backend-validation']));assert.equal(a['backend-validation'],declared.backendValidation);assert.equal(process.env.AIGAME_BACKEND_VALIDATION,a['backend-validation']);
assert(['on','off'].includes(a['gpu-pass-profile']));assert.equal(a['gpu-pass-profile'],declared.gpuPassProfile);assert.equal(process.env.AIGAME_GPU_PASS_PROFILE,'off');assert.equal(process.env.GPU_WORK_WINDOW_PROFILE,a['gpu-pass-profile']);
delete process.env.AIGAME_GPU_PASS_PROFILE;process.env.AIGAME_GPU_PASS_PROFILE='off';
assert.equal(duration,79.5,'Use recording-method-02: both modes keep all original controls and use the same finite 79.5 second observation window.');
const executable=resolve(a.exe),source=resolve(a.project),replayPath=resolve(a.replay),controlsPath=resolve(a.controls);
const childPath=(parent,p)=>{const r=relative(parent,p);return r&&!r.startsWith('..')&&!isAbsolute(r);};
assert.equal(source,resolve('artifacts/c11-frontier-dust-20261107/candidate-01/project'),'Use the final source-bound dust candidate.');
assert.equal(replayPath,fileURLToPath(new URL('../../../artifacts/c04-current-source-verification-20261106/frontier-replay.json',import.meta.url)));
assert.equal(controlsPath,fileURLToPath(new URL('../../../artifacts/c04-current-source-verification-20261106/frontier-controls.json',import.meta.url)));assert.equal(a.slot,'frontier-v1');
assert(!childPath(source,out)&&!childPath(out,source));
for(const p of [executable,replayPath,controlsPath])assert(lstatSync(p).isFile());
assert(!lstatSync(source).isSymbolicLink());assert(!existsSync(out),'Preserve previous attempts.');mkdirSync(out);
const sha=p=>createHash('sha256').update(readFileSync(p)).digest('hex');
assert.equal(sha(join(base,'recording-'+a.label+'.json')),process.env.N11_RECORDING_SHA256);
const write=(name,v)=>writeFileSync(join(out,name),JSON.stringify(v,null,2)+'\n',{flag:'wx'});
const replay=JSON.parse(readFileSync(replayPath,'utf8')),controls=JSON.parse(readFileSync(controlsPath,'utf8'));
assert.equal(replay.version,'native-input-replay/1');assert(Array.isArray(replay.events)&&replay.events.length>0&&replay.events.length<=512);
assert(Array.isArray(controls)&&controls.length<=64);
let last=-1;for(const event of replay.events){assert(Number.isFinite(event.atMs)&&event.atMs>=last&&event.atMs<duration*1000);last=event.atMs;assert(typeof event.action==='string'&&Number.isFinite(event.value));}
last=-1;for(const c of controls){assert(Number.isFinite(c.atMs)&&c.atMs>=last&&c.atMs<duration*1000);last=c.atMs;assert(['pause','resume','read-state'].includes(c.operation));}
const root=join(out,'project'),sources={},excluded=new Set(['.git','.aigame','.ai','.codex','node_modules','build','dist','out','logs','saves','NVIDIA Corporation']);
let total=0,count=0;
function copy(folder='') {for(const item of readdirSync(join(source,folder),{withFileTypes:true})){
 assert(!item.isSymbolicLink(),'No linked fixture paths.');const p=join(folder,item.name);
 if(item.isDirectory()){if(!excluded.has(item.name))copy(p);continue;}
 if(/\.(?:log|etl|tmp|dmp)$/iu.test(item.name)||item.name.endsWith('.player.json'))continue;
 assert(item.isFile());const from=join(source,p),target=join(root,p),size=lstatSync(from).size;
 assert(++count<=4096&&(total+=size)<=1024*1024*1024,'Fixture source copy exceeds its finite bound.');
 const h=sha(from);mkdirSync(dirname(target),{recursive:true});copyFileSync(from,target);assert.equal(sha(from),h);assert.equal(sha(target),h);sources[p.replaceAll('\\','/')]=h;
}}
copy();
const fixtureBindingPath=join(dirname(source),'source-binding.json'),fixtureBinding=JSON.parse(readFileSync(fixtureBindingPath,'utf8'));
assert.equal(resolve(fixtureBinding.root),source);
const excludedAuthoringFiles={};
assert.deepEqual(sources,fixtureBinding.sources,'All prepared authored runtime/media files must match the selected source binding exactly.');
const authoredPackageContract=selectedPackageContract(root);
write('authored-package-contract.json',{...authoredPackageContract,fixtureBindingPath,fixtureBindingSha256:sha(fixtureBindingPath),excludedAuthoringFiles});
for(const key of ['AI_GAME_PLAYER_TAIL_WARMUP','AI_GAME_PLAYER_RENDER_TIMELINE','AI_GAME_PLAYER_WORKER_PROFILE','AIGAME_NATIVE_INPUT_REPLAY','AI_GAME_RESTORE_PROFILE','C09_RESOURCE_DIAGNOSTIC'])delete process.env[key];
assert(['off','tails'].includes(a.diagnostic));
assert.equal(process.env.INSTANCE_RENDER_TIMELINE,a.diagnostic);
assert.equal(process.env.INSTANCE_RENDER_TAIL_WARMUP,declared.tailWarmup===null?'':String(declared.tailWarmup));
process.env.AIGAME_NATIVE_INPUT_REPLAY=JSON.stringify(replay);
const uiFontPath=resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf'),saveRoot=a.mode==='studio'?join(root,'.aigame/local/native-preview-saves'):join(out,'player-saves');
assert(!existsSync(saveRoot),'Save root must be fresh.');
write('method.json',{version:'frontier-gpu-work-replay/1',mode:a.mode,label:a.label,tier:'high',duration,frames,recordingMethod:{path:join(base,'recording-'+a.label+'.json'),sha256:sha(join(base,'recording-'+a.label+'.json'))},source,root,sources,sourceFileCount:count,sourceBytes:total,fixtureBindingPath,fixtureBindingSha256:sha(fixtureBindingPath),authoredPackageContract,excludedAuthoringFiles,
 executable,executableSha256:sha(executable),uiFontPath,uiFontSha256:sha(uiFontPath),replayPath,controlsPath,replay,controls,
 replaySha256:sha(replayPath),controlsSha256:sha(controlsPath),runnerSha256:sha(fileURLToPath(import.meta.url)),saveRoot,saveSlot:a.slot,
 diagnostics:{renderTimeline:a.diagnostic,workerProfile:false,restoreProfile:false},
 tailWarmupRequest:{environment:'AI_GAME_PLAYER_TAIL_WARMUP',value:declared.tailWarmup},
 gpuPassProfileRequest:{environment:'AIGAME_GPU_PASS_PROFILE',value:declared.gpuPassProfile},
 presentationPacingRequest:{environment:'AIGAME_PRESENTATION_PACING',value:declared.presentationPacing},buildProfile:declared.buildProfile,
 backendValidationRequest:{environment:'AIGAME_BACKEND_VALIDATION',value:a['backend-validation']},
 backendRequest:{environment:'AIGAME_GRAPHICS_BACKEND',value:a.backend,expectedObservedBackend:a.backend==='vulkan'?'Vulkan':'Dx12',desiredMaximumFrameLatency:1},
 instrumentation:'Artifact-only spawn/spawnSync environment instrumentation in main and preparation Worker: exact bound EXE, helpers off, bounded window method request. Not an uninstrumented harness.',
 scope:'Ordinary Player or NativePreviewService with a fresh copied fixture/save root. Synthetic semantic input; not Workbench UI, physical input-to-photon, controlled I/O input, or listening qualification.',stable60Hz:'NOT_QUALIFIED'});
let service,child,client,exit,worker,started,stdout='',stderr='',failure=null,retirementFailure=null;
const bounded=async(p,ms,name)=>{let t;try{return await Promise.race([p,new Promise((_,reject)=>{t=setTimeout(()=>reject(Error(`${name} timed out after ${ms} ms`)),ms);})]);}finally{clearTimeout(t);}};
const recordFailure=(name,error)=>write(name,{message:String(error),stack:error?.stack});
function captureSaves(prefix){
 if(!existsSync(saveRoot))return;
 const names=readdirSync(saveRoot).filter(n=>n.endsWith('.json'));assert(names.length<=8);
 for(const name of names){const path=join(saveRoot,name);assert(lstatSync(path).isFile()&&!lstatSync(path).isSymbolicLink()&&statSync(path).size<=4*1024*1024);if(authoredPackageContract.projectId==='local:game-7f6be94fca')captureClosure(path,join(saveRoot,'.'+name.slice(0,-5)+'.parts'),join(out,prefix+name));else copyFileSync(path,join(out,prefix+name));}
}
function dependencyInventory(){
 const folder=join(saveRoot,`.${a.slot}.parts`);if(!existsSync(folder))return null;
 const names=readdirSync(folder).filter(n=>/^[a-f0-9]{64}\.(?:part|pack)$/u.test(n));assert(names.length<=4096);
 return names.sort().map(name=>({name,bytes:statSync(join(folder,name)).size,mtime:statSync(join(folder,name)).mtimeMs}));
}
try {
 if(a.mode==='studio'){
  const directory=join(out,'window-observation');mkdirSync(directory);
  service=new NativePreviewService({projectRoot:root,executable,uiFontPath,observation:{version:'native-game-host-observation/1',frames,directory}});
  const ready=await bounded(service.execute('player.preview.start',{quality:'high'}),120000,'Studio prepare/start');write('ready.json',ready);started=Date.now();assert.equal(ready.status,'running');assert.equal(ready.renderQuality,'high');
  studioPackage({out,ready,executable,contract:authoredPackageContract,write});
 }else{
  const scratch=join(out,'stage');mkdirSync(scratch);mkdirSync(saveRoot);
  const prepared=await bounded(new Promise((accept,reject)=>{
   worker=new Worker(new URL('../../../studio/workspace/player-diagnostic-worker.ts',import.meta.url),{workerData:{root,scratch,executable,uiFontPath}});
   worker.once('message',m=>m.error?reject(Error(JSON.stringify(m.error))):accept(m));worker.once('error',reject);worker.once('exit',c=>{if(c!==0)reject(Error('Preparation exit '+c));});
  }),90000,'Player preparation');write('prepared.json',prepared);
  const packagePath=join(scratch,'player.json'),contract=JSON.parse(readFileSync(packagePath,'utf8'));
  write('package-contract.json',{...selectedPackageContract(root,contract),packageSha256:sha(packagePath)});
  copyFileSync(packagePath,join(out,'package-before.json'));
  const receipt=await prepareNativeTextures(executable,packagePath);write('texture-preparation.json',receipt);
  capturePrepared({out,packagePath,contract:authoredPackageContract,write,receipt,beforePath:join(out,'package-before.json')});
  const owner=`preview:c11-a1-${a.label}`;
  child=spawn(executable,['--package',join(scratch,'player.json'),'--render-quality','high','--native-host-stdio','native-game-host/1','--native-host-owner',owner,'--save-root',saveRoot,'--native-host-observation',JSON.stringify({version:'native-game-host-observation/1',frames,report:join(out,'observation.json')})],{cwd:scratch,windowsHide:true,stdio:['pipe','pipe','pipe']});
  write('process.json',{pid:child.pid,owner,executable,startedAt:new Date().toISOString()});
  child.stdout.on('data',b=>stdout+=b.toString());child.stderr.on('data',b=>stderr+=b.toString());
  exit=new Promise((accept,reject)=>{child.once('error',reject);child.once('exit',(code,signal)=>accept({code,signal}));});
  client=new NativeGameHostClient(child,owner);const ready=await client.ready;write('ready.json',ready);started=Date.now();assert.equal(ready.renderQuality,'high');
 }
 console.log(JSON.stringify({stage:'READY',mode:a.mode,label:a.label,duration,startedUnixMs:started,requestedBackend:a.backend,backendValidation:a['backend-validation'],gpuPassProfile:declared.gpuPassProfile}));
 assert(started);const recorded=[];let index=0;
 for(const command of controls){
  await new Promise(r=>setTimeout(r,Math.max(0,command.atMs-(Date.now()-started))));
  const result=service?await service.execute(`player.preview.${command.operation==='read-state'?'status':command.operation}`,{}):await client.request(command.operation);
  const row={command,elapsedMs:Date.now()-started,result};recorded.push(row);write(`control-${String(++index).padStart(2,'0')}.json`,row);
  captureSaves(`checkpoint-${command.atMs}-`);
  if(command.operation==='pause'){const inventory=dependencyInventory();if(inventory!==null)write('dependency-before.json',inventory);}
 }
 write('controls.json',recorded);await new Promise(r=>setTimeout(r,Math.max(0,duration*1000-(Date.now()-started))));
 write('before-close.json',service?await service.execute('player.preview.status',{}):await client.request('read-state'));
}catch(error){failure=String(error);recordFailure('failure.json',error);}
finally {
 try{
  if(worker)await worker.terminate();
  if(service){
   const stopped=await bounded(service.execute('player.preview.stop',{}),20000,'Studio retirement');write('lifecycle.json',stopped);await bounded(service.dispose(),20000,'Studio dispose');
   const observed=readdirSync(join(out,'window-observation')).filter(n=>n.endsWith('.json'));
   assert.equal(observed.length,1,'Expected exactly one ordinary observation.');copyFileSync(join(out,'window-observation',observed[0]),join(out,'observation.json'));
   const logs=readdirSync(join(out,'window-observation')).filter(n=>n.endsWith('.stderr.log'));if(logs.length===1)copyFileSync(join(out,'window-observation',logs[0]),join(out,'stderr.log'));
   assert.equal(stopped.processRetired,true);assert.equal(stopped.error,null);assert.equal(stopped.forced,false);
  }else if(child){
   try{if(client&&!client.terminal&&child.exitCode===null)await client.request('close');}
   finally{const terminal=await bounded(exit,20000,'Player process retirement');write('exit.json',terminal);write('lifecycle.json',{terminal:client?.terminal,error:client?.terminalError});assert.equal(terminal.code,0);assert.equal(terminal.signal,null);}
   assert(client.terminal);assert.equal(client.terminalError,null);
  }
 }catch(error){retirementFailure=String(error);recordFailure('retirement-failure.json',error);if(child&&child.exitCode===null)child.kill();}
 if(child){writeFileSync(join(out,'stdout.log'),stdout,{flag:'wx'});writeFileSync(join(out,'stderr.log'),stderr,{flag:'wx'});}
 try{
  const logs=readdirSync(out).filter(n=>/^profile-child-env-[0-9]+-[0-9]+[.]jsonl$/u.test(n));
  const rows=logs.flatMap(n=>readFileSync(join(out,n),'utf8').trim().split('\n').filter(Boolean).map(line=>JSON.parse(line)));
  const windows=rows.filter(v=>v.kind==='bounded-window'),helpers=rows.filter(v=>v.kind==='preparation-helper'),queries=rows.filter(v=>v.kind==='non-native');
  assert.equal(windows.length,1);assert.equal(rows.length,windows.length+helpers.length+queries.length);assert([...windows,...helpers].every(v=>v.executable===executable&&v.pid>0&&!v.spawnError));
  assert(queries.every(v=>v.gpuPassProfile==='off'&&v.presentationPacing==='monitor'&&v.environmentChanged===false&&v.pid>0&&!v.spawnError));
  assert(windows[0].isMainThread&&windows[0].gpuPassProfile===declared.gpuPassProfile&&windows[0].presentationPacing===declared.presentationPacing);
  assert.equal(windows[0].renderTimeline,declared.diagnostic);assert.equal(windows[0].tailWarmup,declared.tailWarmup);
  assert(helpers.every(v=>v.renderTimeline==='off'&&v.tailWarmup===null));
  assert(helpers.every(v=>v.gpuPassProfile==='off'&&v.presentationPacing==='monitor')); // A cache hit need not spawn a helper.
  write('profile-child-env-review.json',{status:'PASS_ENVIRONMENT_ROUTING',windowCount:windows.length,helperCount:helpers.length,nonNativeCount:queries.length,rows,
   logs:logs.map(name=>({path:join(out,name),sha256:sha(join(out,name))})),scope:'Actual options passed at spawn/spawnSync; effective child admission is checked from raw node coverage. Instrumented harness, not unobserved production performance.'});
 }catch(error){retirementFailure??=String(error);recordFailure('profile-child-env-failure.json',error);}
 captureSaves('saved-');
 const slot=join(saveRoot,`${a.slot}.json`);if(existsSync(slot))copyFileSync(slot,join(out,`${a.slot}.json`));
 const inventory=dependencyInventory();if(inventory!==null)write('dependency-after.json',inventory);
 const mismatches=Object.entries(sources).filter(([p,h])=>!existsSync(join(source,p))||sha(join(source,p))!==h).map(([p])=>p);
 for(const[p,v]of Object.entries(excludedAuthoringFiles))if(!existsSync(join(source,p))||sha(join(source,p))!==v.sha256)mismatches.push(p);
 const copiedMismatches=Object.entries(sources).filter(([p,h])=>!existsSync(join(root,p))||sha(join(root,p))!==h).map(([p])=>p);
 write('source-after.json',{unchanged:mismatches.length===0&&copiedMismatches.length===0,mismatches,copiedMismatches});
 write('runner-result.json',{status:failure||retirementFailure||mismatches.length||copiedMismatches.length?'FAIL':'COMPLETED_REQUIRES_ANALYSIS',failure,retirementFailure,sourceUnchanged:mismatches.length===0&&copiedMismatches.length===0,
  scope:'Exit/retirement is necessary, not sufficient. Analyze actual input receipts, pause/resume, save/load, presentation, and resource retirement before reporting acceptance.'});
 process.exitCode=failure||retirementFailure||mismatches.length||copiedMismatches.length?1:0;
 console.log(JSON.stringify({stage:'RETIRED',mode:a.mode,label:a.label,failed:!!process.exitCode}));
}
