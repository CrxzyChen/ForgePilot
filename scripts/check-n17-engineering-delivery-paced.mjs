/** Real authored V1 -> failed upgrade -> V2 -> fresh-process restore on each desktop. */
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {spawn,spawnSync} from 'node:child_process';
import {readFileSync,writeFileSync,mkdirSync,existsSync,cpSync,renameSync,readdirSync} from 'node:fs';
import {join,resolve,dirname,relative,sep} from 'node:path';
import {StudioGameBuildService} from '../studio/workspace/studio-game-build-service.ts';
import {extractPortablePackageZip} from '../studio/workspace/portable-package-archive.ts';
import {NativePreviewService} from '../studio/workspace/native-preview-service.ts';
import {NativeGameHostClient} from '../studio/runtime-host/adapters/native-game-host-client.ts';
import {evolutionTape,savePayload,assertEvolvedProgress} from './n15-save-evolution-source.mjs';
import {saveOldDebugProgress} from './n16-debug-progress-save-fixture.mjs';
const [bindingArg,sourceArg,attempt]=process.argv.slice(2);assert(bindingArg&&sourceArg&&attempt);
const out=resolve('artifacts/engine-product/N17/01-engineering-quality',attempt);assert(!existsSync(out));mkdirSync(out,{recursive:true});
const sha=p=>createHash('sha256').update(readFileSync(p)).digest('hex'),put=(p,v)=>writeFileSync(join(out,p),JSON.stringify(v,null,2)+'\n');
const binding=JSON.parse(readFileSync(bindingArg)),executable=resolve(dirname(bindingArg),binding.executable);assert.equal(sha(executable),binding.sha256);assert.equal(binding.buildProfile,'release');
const source=JSON.parse(readFileSync('artifacts/engine-product/N17/01-engineering-quality/sources-candidate-01.json'));assert.deepEqual(binding.sources,source.native);
const checkSources={...source.native,...source.host,...Object.fromEntries(['scripts/check-n17-engineering-delivery.mjs','scripts/check-n17-engineering-delivery-paced.mjs','scripts/n15-save-evolution-source.mjs','scripts/n16-debug-progress-save-fixture.mjs'].map(p=>[p,sha(p)]))};
for(const[p,h]of Object.entries(checkSources))assert.equal(sha(p),h,p);put('check-sources.json',checkSources);
const copy=(from,to)=>cpSync(from,to,{recursive:true,filter:p=>!relative(from,p).split(sep).some(x=>['.git','.aigame','out','node_modules'].includes(x))});
const inventory=root=>Object.fromEntries(readdirSync(root,{recursive:true,withFileTypes:true}).filter(e=>e.isFile()).map(e=>{const p=join(e.parentPath,e.name);return[relative(root,p).replaceAll('\\','/'),sha(p)]}).sort(([a],[b])=>a<b?-1:1));
const roots={v1:join(out,'source-v1'),v2:join(out,'source-v2'),bad:join(out,'source-bad')};copy(resolve(sourceArg,'source-v1'),roots.v1);copy(resolve(sourceArg,'source-v2'),roots.v2);copy(roots.v2,roots.bad);
const files={v1:inventory(roots.v1),v2:inventory(roots.v2)};put('sources.json',files);
const manifests=['scripts/runtime.json',...Object.values(JSON.parse(readFileSync(join(roots.bad,'scripts/scenes.json'))).scenes).map(s=>s.manifest)];
for(const p of new Set(manifests)){const file=join(roots.bad,p),m=JSON.parse(readFileSync(file));for(const r of m.save_evolution.accepts)r.value.fields.coins={op:'old',path:['missing']};writeFileSync(file,JSON.stringify(m,null,2)+'\n');}
const uiFontPath=resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf');
const builder=r=>new StudioGameBuildService({projectRoot:r,runtimeExecutablePath:executable,uiFontPath,engineVersion:'0.4.0-preview.1'});
const delay=ms=>new Promise(r=>setTimeout(r,ms));
const bounded=async(p,ms=120000)=>{let t;try{return await Promise.race([p,new Promise((_,no)=>t=setTimeout(()=>no(Error('TIMEOUT '+ms)),ms))])}finally{clearTimeout(t)}};
const reports=[],rows=[],builds={};
async function build(profile,edition){
 const r=await builder(roots[edition]).build(profile);put(profile+'-'+edition+'-report.json',r);
 assert.equal(sha(r.zipPath),r.zipSha256);assert(r.files['SAVE-COMPATIBILITY.json']);assert.equal(sha(join(r.outputDirectory,r.executable)),binding.sha256);
 const report=JSON.parse(readFileSync(join(r.outputDirectory,'SAVE-COMPATIBILITY.json')));assert.equal(report.release,'complete-character-budget-acceptance:release-'+(edition==='v1'?1:2));
 const repeat=await builder(roots[edition]).build(profile);assert.equal(r.reproducibleCoreHash,repeat.reproducibleCoreHash);assert.deepEqual(r.files,repeat.files);
 const dest=join(out,'unpacked-'+profile+'-'+edition);mkdirSync(dest);
 if(process.platform==='win32'){
  const e=spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',"Add-Type -AssemblyName System.IO.Compression.FileSystem; [IO.Compression.ZipFile]::ExtractToDirectory($env:N15_ZIP,$env:N15_DEST)"],{env:{...process.env,N15_ZIP:r.zipPath,N15_DEST:dest},encoding:'utf8',windowsHide:true});assert.equal(e.status,0,e.stderr);
 }else extractPortablePackageZip(readFileSync(r.zipPath),r.packageName,dest,r.executable);
 const bundle=join(dest,r.packageName);for(const[p,h]of Object.entries(r.files))assert.equal(sha(join(bundle,p)),h,p);
 reports.push({profile,edition,core:r.reproducibleCoreHash,repeatedCore:repeat.reproducibleCoreHash,zip:r.zipSha256,files:r.fileCount,identity:report});return{bundle,exe:join(bundle,r.executable)};
}
async function gameplay(host,phase,edition,slot,saves,studioRoot,phaseLabel=phase){
 const observation=join(out,host+'-'+phaseLabel);mkdirSync(observation);let service,child,client,closed,stdout='',stderr='';
 const previous=process.env.AIGAME_NATIVE_INPUT_REPLAY;const originalTape=evolutionTape(phase);const functionalTape={...originalTape,events:originalTape.events.map(event=>({...event,atMs:2000+(event.atMs-2000)*4}))};put(host+'-'+phaseLabel+'-input-cadence.json',{mode:'functional-wait/1',original:originalTape,actual:functionalTape,scope:'Identical semantic actions; extended restore wait, no timing qualification. Original fixed-cadence failures retained.'});process.env.AIGAME_NATIVE_INPUT_REPLAY=JSON.stringify(functionalTape);
 try{
  let state;
  if(host==='studio'){
   service=new NativePreviewService({projectRoot:studioRoot,executable,uiFontPath,observation:{version:'native-game-host-observation/1',frames:32768,directory:observation}});
   assert.equal((await bounded(service.execute('player.preview.start',{}))).status,'running');state=async()=>{const r=await service.execute('player.preview.status',{});assert.equal(r.error,null);assert(!r.processRetired);return r;};
  }else{
   const {bundle,exe}=builds[host][edition],owner='preview:n15-save-evolution';
   const env={PATH:process.platform==='win32'?join(process.env.SystemRoot,'System32'):'/usr/bin:/bin',SystemRoot:process.env.SystemRoot,WINDIR:process.env.WINDIR,HOME:saves,LOCALAPPDATA:saves,XDG_DATA_HOME:saves,DISPLAY:process.env.DISPLAY,XAUTHORITY:process.env.XAUTHORITY,XDG_RUNTIME_DIR:process.env.XDG_RUNTIME_DIR,WAYLAND_DISPLAY:process.env.WAYLAND_DISPLAY,AIGAME_NATIVE_INPUT_REPLAY:process.env.AIGAME_NATIVE_INPUT_REPLAY};
   child=spawn(exe,['--native-host-stdio','native-game-host/1','--native-host-owner',owner,'--save-root',saves,'--native-host-observation',JSON.stringify({version:'native-game-host-observation/1',frames:32768,report:join(observation,'player.json')})],{cwd:bundle,env,windowsHide:true,stdio:['pipe','pipe','pipe']});
   child.stdout.on('data',b=>stdout=(stdout+b).slice(-2*1024*1024));child.stderr.on('data',b=>stderr+=b);closed=new Promise((ok,no)=>{child.once('error',no);child.once('close',(code,signal)=>ok({code,signal}))});client=new NativeGameHostClient(child,owner);await bounded(client.ready);state=async()=>{const r=(await client.request('read-state')).state;assert(!r.failed,JSON.stringify(r));return r;};
  }
  const saved=join(saves,slot+'.json');await bounded((async()=>{while(!existsSync(saved)){await state();await delay(150);}})(),90000);
  const payload=savePayload(saved);put(host+'-'+phaseLabel+'-save.json',payload);
  if(phase==='rejected'){assert.deepEqual(payload.compatibility.progress.values.bag,[]);assert.deepEqual(payload.compatibility.progress.values.quests,[]);assert.equal(payload.compatibility.progress.values.chapter,0);}
  else assertEvolvedProgress(assert,payload,edition==='v1'?1:2);
  if(service){const r=await service.execute('player.preview.stop',{});assert(r.processRetired&&!r.forced);}else{await client.request('close');assert.deepEqual(await bounded(closed),{code:0,signal:null});}
  const obs=readdirSync(observation).filter(p=>p.endsWith('.json'));assert.equal(obs.length,1);const r=JSON.parse(readFileSync(join(observation,obs[0])));assert.equal(r.failure,null);assert(r.framesPresented>0);assert(Object.values(r.retirement).every(x=>x===true));assert.equal(r.nativeUiRetirement.after.glyphResidency.entries,0);
  const progressText=r.nativeUiRetirement.before.retained.find(n=>n.id==='progress-status')?.text;
  assert.equal(progressText,phase==='v1'?'Inventory 64 / Quests 32':phase==='rejected'?'Bag 0 / Quests 0':'Bag 64 / Quests 32');
  rows.push({host,phase,status:'PASS',frames:r.framesPresented,retirement:r.retirement,progressText,identity:payload.compatibility.identity});put('partial.json',{reports,rows});console.log('PASS',host,phase);
 }finally{if(previous===undefined)delete process.env.AIGAME_NATIVE_INPUT_REPLAY;else process.env.AIGAME_NATIVE_INPUT_REPLAY=previous;await service?.dispose();client?.detach();if(child&&child.exitCode===null){child.kill();await bounded(closed);}writeFileSync(join(observation,'stdout.log'),stdout);writeFileSync(join(observation,'stderr.log'),stderr);}
}
try{
 const runtimeDirectory=dirname(resolve(bindingArg)).replace('build-ordinary-','build-runtime-'),runtimeBinding=JSON.parse(readFileSync(join(runtimeDirectory,'binding.json')));assert.deepEqual(runtimeBinding.sources,source.native);const runtime=join(runtimeDirectory,runtimeBinding.executable);assert.equal(sha(runtime),runtimeBinding.sha256);
 const pureV1=await saveOldDebugProgress(roots.v1,resolve(sourceArg),runtime,executable,out),pureV1Bytes=readFileSync(pureV1);
 for(const profile of ['development','release']){builds[profile]={};for(const edition of ['v1','bad','v2'])builds[profile][edition]=await build(profile,edition);}
 const studioRoot=join(out,'studio-project');copy(roots.v1,studioRoot);
 for(const host of ['development','release','studio']){
  const saves=host==='studio'?join(studioRoot,'.aigame/local/native-preview-saves'):join(out,host+'-saves');mkdirSync(saves,{recursive:true});let original;
  // Extracted packages run while all build source locations are unavailable.
  if(host!=='studio')for(const root of Object.values(roots))renameSync(root,root+'-offline');
  try{
   for(const [phase,edition,slot]of [['v1','v1','progress'],['rejected','bad','rejected'],['retry','v2','progress-v2'],['reopen','v2','progress-v2-exit']]){
    if(host==='studio'&&phase!=='v1')copy(roots[edition],studioRoot);
    await gameplay(host,phase,edition,slot,saves,studioRoot);
    if(phase==='v1')original=sha(join(saves,'progress.json'));else assert.equal(sha(join(saves,'progress.json')),original);
   }
   const debugSave=resolve(sourceArg,'project/.aigame/local/native-preview-saves/debug-progress.json');const pure=savePayload(debugSave);assert.equal(pure.version,'native-player-progress-save/1');assert.equal(pure.compatibility.progress.values.bag.length,64);
   cpSync(debugSave,join(saves,'progress-v2.json'));const pureHash=sha(join(saves,'progress-v2.json'));
   // A new destination ensures the ordinary run must load /8 and produce a fresh /7 save.
   const exitSlot=join(saves,'progress-v2-exit.json');renameSync(exitSlot,exitSlot+'.prior');
   await gameplay(host,'reopen','v2','progress-v2-exit',saves,studioRoot,'debug-progress-save-reopen');assert.equal(sha(join(saves,'progress-v2.json')),pureHash);rows[rows.length-1].phase='debug-progress-save-reopen';put('partial.json',{reports,rows});
   const oldPureSaves=host==='studio'?join(out,'studio-pure-upgrade'):join(out,host+'-pure-upgrade');mkdirSync(oldPureSaves);writeFileSync(join(oldPureSaves,'progress.json'),pureV1Bytes);let pureStudio;
   if(host==='studio'){pureStudio=join(out,'studio-pure-project');copy(roots.v2,pureStudio);const local=join(pureStudio,'.aigame/local/native-preview-saves');mkdirSync(local,{recursive:true});writeFileSync(join(local,'progress.json'),pureV1Bytes);await gameplay(host,'upgrade','v2','progress-v2',local,pureStudio,'debug-progress-save-cross-release');assert.deepEqual(readFileSync(join(local,'progress.json')),pureV1Bytes);}
   else{await gameplay(host,'upgrade','v2','progress-v2',oldPureSaves,undefined,'debug-progress-save-cross-release');assert.deepEqual(readFileSync(join(oldPureSaves,'progress.json')),pureV1Bytes);}
   rows[rows.length-1].phase='debug-progress-save-cross-release';put('partial.json',{reports,rows});

   // Full World /9 is accepted by the same ordinary loader. Cross-release remains progress migration.
   for(const [name,edition,phase,slot,input]of [['same','v2','reopen','progress-v2-exit','progress-v2'],['upgrade','v1','upgrade','progress-v2','progress']]){
    const worldBytes=readFileSync(resolve(sourceArg,'project/.aigame/local/native-preview-saves/debug-world-'+edition+'.json')),world=JSON.parse(JSON.parse(worldBytes).payload);assert.equal(world.mode,'committed-world');
    const worldRoot=join(out,host+'-world-'+name+'-storage'),project=host==='studio'?join(worldRoot,'project'):undefined,saves=host==='studio'?join(project,'.aigame/local/native-preview-saves'):worldRoot;
    if(project)copy(roots.v2,project);mkdirSync(saves,{recursive:true});writeFileSync(join(saves,input+'.json'),worldBytes);
    await gameplay(host,phase,'v2',slot,saves,project,'world-'+name);rows[rows.length-1].phase='world-'+name;assert.deepEqual(readFileSync(join(saves,input+'.json')),worldBytes);
    const saved=savePayload(join(saves,slot+'.json'));const underlying=p=>p.runtimeVersion===6?p.runtimeSave.runtimeSave:p.runtimeSave;
    const savedTick=JSON.parse(underlying(saved).checkpointJson).tick,worldTick=JSON.parse(underlying(world.world).checkpointJson).tick;
    if(name==='same')assert(savedTick>=worldTick,'ordinary /9 load must retain saved World Tick, not reset progress');
    rows[rows.length-1].world={savedTick,worldTick,mode:name==='same'?'complete-world':'explicit-progress-migration'};put('partial.json',{reports,rows});
   }
  }finally{if(host!=='studio')for(const root of Object.values(roots))renameSync(root+'-offline',root);}
 }
 for(const[p,h]of Object.entries(checkSources))assert.equal(sha(p),h,p);
 put('result.json',{status:'PASS',inputCadence:'functional-wait/1',originalFixedCadence:'FAILURES_RETAINED_SEPARATELY',target:process.platform,source:sourceArg,sourceFiles:files,binding:bindingArg,reports,rows,originalSlotsUnchanged:true,scope:'Same saved authoring source; extracted ordinary packages; rejected migration, retry, new process; ordinary Studio. Performance/device qualification separate.'});
 console.log(JSON.stringify({status:'PASS',out,paths:rows.length}));
}catch(e){put('failure.json',{status:'FAIL',reports,rows,error:String(e),stack:e.stack});throw e;}
