/** Full saved-source -> native package -> source-free gameplay acceptance. */
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {spawn,spawnSync} from 'node:child_process';
import {readFileSync,writeFileSync,mkdirSync,existsSync,cpSync,renameSync,readdirSync} from 'node:fs';
import {join,resolve,dirname,relative,sep} from 'node:path';
import {StudioGameBuildService} from '../studio/workspace/studio-game-build-service.ts';
import {extractPortablePackageZip} from '../studio/workspace/portable-package-archive.ts';
import {runtimeProjectRevision} from '../studio/runtime-host/runtime-input-log.ts';
import {NativePreviewService} from '../studio/workspace/native-preview-service.ts';
import {NativeGameHostClient} from '../studio/runtime-host/adapters/native-game-host-client.ts';
import {compositionTape,compositionState,assertComposition} from './n15-structured-progress-source.mjs';
const [bindingArg,sourceArg,attempt]=process.argv.slice(2);assert(bindingArg&&sourceArg&&attempt);
// The new functional tape uses a declared settlement interval; no latency claim.
const loadReleaseMs=2000;
function deliveryTape(restore){return compositionTape(restore);}
const out=resolve('artifacts/engine-product/N15/07-e2e-delivery',attempt);assert(!existsSync(out));mkdirSync(out,{recursive:true});
const sha=p=>createHash('sha256').update(readFileSync(p)).digest('hex');
const put=(p,v)=>writeFileSync(join(out,p),JSON.stringify(v,null,2)+'\n');
const binding=JSON.parse(readFileSync(bindingArg)),executable=resolve(dirname(bindingArg),binding.executable);assert.equal(sha(executable),binding.sha256);assert.equal(binding.buildProfile,'release');
for(const[p,h]of Object.entries(binding.sources))assert.equal(sha(p),h,p);
const inputFile='artifacts/engine-product/N15/07-e2e-delivery/sources-candidate-01.json';
const hostSources=JSON.parse(readFileSync(inputFile)).host;
const checkSources={...binding.sources,...hostSources,...Object.fromEntries(['scripts/check-n15-e2e-campaign-delivery.mjs','scripts/n15-structured-progress-source.mjs'].map(p=>[p,sha(p)]))};
for(const[p,h]of Object.entries(checkSources))assert.equal(sha(p),h,p);put('check-sources.json',checkSources);
const copy=(from,to)=>cpSync(from,to,{recursive:true,filter:p=>!relative(from,p).split(sep).some(x=>['.git','.aigame','out','node_modules'].includes(x))});
const inventory=root=>Object.fromEntries(readdirSync(root,{recursive:true,withFileTypes:true}).filter(e=>e.isFile()).map(e=>{const p=join(e.parentPath,e.name);return[relative(root,p).replaceAll('\\','/'),sha(p)]}).sort(([a],[b])=>a<b?-1:1));
const root=join(out,'project'),rebuildRoot=join(out,'saved-source-reopened');copy(resolve(sourceArg),root);copy(root,rebuildRoot);
const sources=inventory(root);put('source.json',{source:sourceArg,files:sources,revision:runtimeProjectRevision(root),binding:bindingArg});
const uiFontPath=resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf');
const builder=r=>new StudioGameBuildService({projectRoot:r,runtimeExecutablePath:executable,uiFontPath,engineVersion:'0.4.0-preview.1'});
const handoff=r=>({version:'studio-source-handoff/1',projectRoot:r,files:Object.entries(sources).filter(([p])=>!p.endsWith('.md')).map(([path,hash])=>({path,hash}))});
const delay=ms=>new Promise(r=>setTimeout(r,ms));
const bounded=async(p,ms=120000)=>{let t;try{return await Promise.race([p,new Promise((_,no)=>t=setTimeout(()=>no(Error('TIMEOUT '+ms)),ms))])}finally{clearTimeout(t)}};
function decoded(v){if(typeof v==='string'&&v.startsWith('{')){try{return decoded(JSON.parse(v))}catch{}}if(Array.isArray(v))return v.map(decoded);if(v&&typeof v==='object')return Object.fromEntries(Object.entries(v).map(([k,x])=>[k,decoded(x)]));return v;}
function find(v,p){if(v&&typeof v==='object'){if(p(v))return v;for(const x of Object.values(v)){const f=find(x,p);if(f)return f;}}return null;}
const reports=[],rows=[];
async function gameplay(host,bundle,exe){
 const runRoot=join(out,host);mkdirSync(runRoot);const saves=host==='studio'?join(root,'.aigame/local/native-preview-saves'):join(runRoot,'player-data');
 for(const restore of [false,true]){
  const phase=restore?'new-process-load':'goal-save',observation=join(runRoot,phase);mkdirSync(observation);
  let service,child,client,closed,stdout='',stderr='';const prev=process.env.AIGAME_NATIVE_INPUT_REPLAY;process.env.AIGAME_NATIVE_INPUT_REPLAY=JSON.stringify(deliveryTape(restore));
  try{
   let state;
   if(host==='studio'){
    service=new NativePreviewService({projectRoot:root,executable,uiFontPath,observation:{version:'native-game-host-observation/1',frames:32768,directory:observation}});
    assert.equal((await bounded(service.execute('player.preview.start',{}))).status,'running');state=async()=>{const r=await service.execute('player.preview.status',{});assert(['running','paused'].includes(r.status)&&r.error===null&&!r.processRetired,JSON.stringify(r));return r;};
   }else{
    const env={PATH:process.platform==='win32'?join(process.env.SystemRoot,'System32'):'/usr/bin:/bin',SystemRoot:process.env.SystemRoot,WINDIR:process.env.WINDIR,HOME:saves,LOCALAPPDATA:saves,XDG_DATA_HOME:saves,DISPLAY:process.env.DISPLAY,XAUTHORITY:process.env.XAUTHORITY,XDG_RUNTIME_DIR:process.env.XDG_RUNTIME_DIR,WAYLAND_DISPLAY:process.env.WAYLAND_DISPLAY,AIGAME_NATIVE_INPUT_REPLAY:process.env.AIGAME_NATIVE_INPUT_REPLAY};
    const owner='preview:n15-pause-composition';
    // No --package: exercise the actual portable default package lookup.
    child=spawn(exe,['--native-host-stdio','native-game-host/1','--native-host-owner',owner,'--save-root',saves,'--native-host-observation',JSON.stringify({version:'native-game-host-observation/1',frames:32768,report:join(observation,'player.json')})],{cwd:bundle,env,windowsHide:true,stdio:['pipe','pipe','pipe']});
    child.stdout.on('data',b=>stdout=(stdout+b).slice(-2*1024*1024));child.stderr.on('data',b=>stderr+=b);closed=new Promise((ok,no)=>{child.once('error',no);child.once('close',(code,signal)=>ok({code,signal}))});client=new NativeGameHostClient(child,owner);await bounded(client.ready);
    state=async()=>{const r=(await client.request('read-state')).state;assert(!r.failed,JSON.stringify(r));return r;};
   }
   const saved=join(saves,restore?'exitproof.json':'composition.json');await bounded((async()=>{while(!existsSync(saved)){await state();await delay(180)}})(),100000);
   const checkpoint=decoded(JSON.parse(readFileSync(saved)));put(host+'-'+phase+'-checkpoint.json',checkpoint);
   const composition=compositionState(checkpoint);assertComposition(assert,composition,restore);
   const character=find(checkpoint,v=>Object.hasOwn(v,'clip')&&Object.hasOwn(v,'changes')&&Object.hasOwn(v,'hideHeld'));assert.equal(character.clip,0);assert.equal(character.changes,0);assert.equal(character.hidden,false);
   if(service){const r=await service.execute('player.preview.stop',{});assert(r.processRetired&&!r.forced)}else{await client.request('close');assert.deepEqual(await bounded(closed),{code:0,signal:null})}
   const files=readdirSync(observation).filter(p=>p.endsWith('.json'));assert.equal(files.length,1);const r=JSON.parse(readFileSync(join(observation,files[0])));assert.equal(r.failure,null);assert(r.framesPresented>0);assert(Object.values(r.retirement).every(x=>x===true));
   assert(r.nativeUiRetirement.before.retained.find(n=>n.id==='pause-status').text.startsWith(restore?'Paused':'Running'));assert.equal(r.nativeUiRetirement.after.glyphResidency.entries,0);const wave=r.nativeUiRetirement.before.retained.find(n=>n.id==='wave-status');assert(wave.text.startsWith('Prefab wave 5 / 128 actors / 640 created / active'));
   assert(r.nativeUiRetirement.before.retained.some(n=>n.id==='progress-status'&&n.text==='Inventory 64 / Quests 32'));assert(r.nativeUiRetirement.before.retained.some(n=>n.id==='wave-toggle'&&n.text==='Toggle actor wave (B)')); 
   rows.push({host,phase,status:'PASS',frames:r.framesPresented,retirement:r.retirement,character,composition,font:r.nativeUiRetirement.before.fontSet});put('partial.json',{reports,rows});console.log('PASS',host,phase);
  }finally{if(prev===undefined)delete process.env.AIGAME_NATIVE_INPUT_REPLAY;else process.env.AIGAME_NATIVE_INPUT_REPLAY=prev;await service?.dispose();client?.detach();if(child&&child.exitCode===null){child.kill();await bounded(closed)}writeFileSync(join(observation,'stdout.log'),stdout);writeFileSync(join(observation,'stderr.log'),stderr)}
 }
}
try{
 for(const profile of ['development','release']){
  const r=await builder(root).build(profile,handoff(root));put(profile+'-report.json',r);
  assert.equal(r.gameVersion,'1.0.0');assert.equal(r.projectRevision,runtimeProjectRevision(rebuildRoot));assert.equal(sha(r.zipPath),r.zipSha256);assert.equal(sha(join(r.outputDirectory,r.executable)),binding.sha256);
  for(const[p,h]of Object.entries(r.files)){assert.equal(sha(join(r.outputDirectory,p)),h,p);assert(!/(^|\/)(?:\.aigame|\.ai|\.codex|AGENTS\.md|node_modules|studio)(\/|$)/i.test(p),p);if(profile==='release')assert(!/(^|\/)(?:diagnostics|tests|replays)(\/|$)|\.(ts|tsx|map)$/i.test(p),p)}
  assert(r.files['ANIMATION-EXPORT-COMPATIBILITY.json']);assert(r.files['NATIVE-RESOURCE-CATALOG.json']);const catalog=JSON.parse(readFileSync(join(root,'ui/catalog.json')));for(const f of catalog.font.fonts)assert.equal(r.files['game/'+f.path],f.sha256);
  const rebuilt=await builder(rebuildRoot).build(profile,handoff(rebuildRoot));assert.equal(rebuilt.reproducibleCoreHash,r.reproducibleCoreHash);assert.deepEqual(rebuilt.files,r.files);assert.notEqual(rebuilt.buildId,r.buildId);put(profile+'-rebuilt.json',rebuilt);
  const dest=join(out,'unpacked-'+profile);mkdirSync(dest);
  if(process.platform==='win32'){
   const e=spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',"Add-Type -AssemblyName System.IO.Compression.FileSystem; [IO.Compression.ZipFile]::ExtractToDirectory($env:N14_ZIP,$env:N14_DEST)"],{env:{...process.env,N14_ZIP:r.zipPath,N14_DEST:dest},encoding:'utf8',windowsHide:true});assert.equal(e.status,0,e.stderr);
  }else extractPortablePackageZip(readFileSync(r.zipPath),r.packageName,dest,r.executable);
  const bundle=join(dest,r.packageName),actual=inventory(bundle);assert.deepEqual(Object.keys(actual).sort(),[...Object.keys(r.files),'BUILD-MANIFEST.json'].sort());for(const[p,h]of Object.entries(r.files))assert.equal(actual[p],h,p);
  const pack=JSON.parse(readFileSync(join(bundle,'game/player-package.json')));assert.equal(pack.inputActions.find(a=>a.id==='input:collect').keys[0],'KeyG');assert(pack.runtime.native.scene_catalog['fixture:recovered']);for(let i=1;i<=8;i++)assert(pack.runtime.native.scene_catalog['chapter:room'+i]);
  reports.push({profile,core:r.reproducibleCoreHash,zip:r.zipSha256,files:r.fileCount,target:r.target,rebuildCore:rebuilt.reproducibleCoreHash});
  // Both build source locations become unavailable while the extracted player runs.
  renameSync(root,root+'-offline');renameSync(rebuildRoot,rebuildRoot+'-offline');
  try{assert(!existsSync(root)&&!existsSync(rebuildRoot));await gameplay(profile,bundle,join(bundle,r.executable));}finally{renameSync(rebuildRoot+'-offline',rebuildRoot);renameSync(root+'-offline',root)}
  const reportPath=join(root,'.aigame/local/builds',profile+'.json'),reportHash=sha(reportPath),zipHash=sha(r.zipPath);
  const rejected=new StudioGameBuildService({projectRoot:root,runtimeExecutablePath:executable,uiFontPath,engineVersion:'x'.repeat(512*1024)});
  await assert.rejects(rejected.build(profile,handoff(root)),error=>{
   assert.equal(error.code,'BUILD_REPORT_BUDGET_EXCEEDED');
   const candidate=error.details.outputDirectory;assert.equal(typeof candidate,'string');
   assert.notEqual(candidate,r.outputDirectory);assert(!existsSync(candidate));return true;
  });
  assert.equal(sha(reportPath),reportHash);assert.equal(sha(r.zipPath),zipHash);
  assert.deepEqual(inventory(r.outputDirectory),actual);
  for(const[p,h]of Object.entries(sources))assert.equal(sha(join(root,p)),h,p);
  const recovered=await builder(root).build(profile,handoff(root));assert.equal(recovered.reproducibleCoreHash,r.reproducibleCoreHash);assert.deepEqual(recovered.files,r.files);
  put(profile+'-failure-recovery.json',{status:'PASS',trigger:'Oversized engine version at ordinary build constructor; no runtime bypass',code:'BUILD_REPORT_BUDGET_EXCEEDED',priorReportHash:reportHash,priorZipHash:zipHash,partialBundleRetired:true,sourceUnchanged:true,recoveredCore:recovered.reproducibleCoreHash});
 }
 await gameplay('studio',null,null);
 for(const[p,h]of Object.entries(checkSources))assert.equal(sha(p),h,p);
 put('result.json',{status:'PASS',target:process.platform,source:sourceArg,sourceFiles:sources,binding:bindingArg,reports,rows,loadReleaseMs,scope:'Saved source, deterministic payload, extracted source-free ordinary windows and new-process saves. Semantic input; performance/devices/signing independent.'});
 console.log(JSON.stringify({status:'PASS',out,paths:rows.length}));
}catch(e){put('failure.json',{status:'FAIL',reports,rows,error:String(e),stack:e.stack});throw e}
