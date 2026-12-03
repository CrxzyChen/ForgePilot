import assert from 'node:assert/strict';
import {execFileSync,spawnSync} from 'node:child_process';
import {copyFileSync,cpSync,existsSync,mkdirSync,mkdtempSync,renameSync,writeFileSync} from 'node:fs';
import {basename,dirname,join,resolve,sep} from 'node:path';
import {build} from 'esbuild';
import {NativeProjectSession} from '../../studio/workspace/project-session-service.ts';
import {StudioGameBuildService} from '../../studio/workspace/studio-game-build-service.ts';
import {prepareNativeProjectDefinition} from '../../studio/compiler/native-project-loader.ts';
import {hashFile,readJson,runEngineGate} from './evidence.ts';

const profilePath=process.argv[2]??'docs/testing/R18-CURRENT-RELEASE-ADMISSION-v1.json',profile=readJson(profilePath);
const prepareOnly=process.argv.includes('--prepare-only');
assert.equal(profile.identity,'r18-current-release-admission/1');assert.equal(profile.ticks,144);assert.equal(profile.batchSize,8);assert.equal(profile.componentPageSize,128);
const probe=resolve('scripts/engine/r18-owned-process-snapshot.py');
if(!prepareOnly){
 const status=readJson('docs/testing/R18-INDEPENDENT-CONSTRUCTION-STATUS.json'),live=readJson(status.currentLongRunExecution.path);
 const result=JSON.parse(execFileSync('python',['-c','import psutil,sys,json; p=int(sys.argv[1]); b=float(sys.argv[2]); alive=psutil.pid_exists(p) and psutil.Process(p).create_time()==b; print(json.dumps({"alive":alive}))',String(live.process.pid),String(live.process.birth)],{encoding:'utf8',windowsHide:true,timeout:10000}));
 assert.equal(result.alive,false,'LIVE_STUDIO_LONG_RUN: defer runtime admission until the current host retires');
}
for(const ref of [profile.build,profile.sourceJourney,profile.originalContract,...profile.references])assert.equal(hashFile(ref.path),ref.sha256);
const native=readJson(profile.build.path);assert.equal(native.status,'PASS_CURRENT_PRIVATE_RELEASE_BUILD_ONLY');
for(const[p,h]of Object.entries(native.sourceHashes))assert.equal(hashFile(p),h,p);
for(const item of native.executables){assert.equal(hashFile(item.path),item.sha256);assert.equal(item.compilerProfile.opt_level,'3');assert.equal(item.compilerProfile.test,false);assert.equal(item.compilerProfile.debug_assertions,false);}
const runtime=native.executables.find(x=>x.name==='game-runtime'),player=native.executables.find(x=>x.name==='ai-game-player');assert(runtime&&player);
const backend={imageInspectorExecutable:player.path,uiFontPath:resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf')};
const base=resolve('artifacts/engine-functional/r18-current-release-admission');mkdirSync(base,{recursive:true});
const out=mkdtempSync(join(base,prepareOnly?'prepared-':'run-')),artifacts=[];
const inputs=new Set([process.argv[1],profilePath,probe,process.execPath,backend.uiFontPath,profile.build.path,profile.sourceJourney.path,profile.originalContract.path,...profile.references.map(r=>r.path),...Object.keys(native.sourceHashes),...native.executables.map(x=>x.path)]);
const put=(name,value)=>{const p=join(out,name);writeFileSync(p,JSON.stringify(value,null,2)+'\n');artifacts.push(p);return p;};
const frames=Array.from({length:144},(_,tick)=>tick===0?[]:[{action:'input:neutral',phase:'value',value:tick%5}]);
const normalize=entries=>entries.map(([key,value])=>[JSON.stringify(key),value]).sort(([a],[b])=>a.localeCompare(b));
const jobs=readJson(profile.sourceJourney.path).map(seed=>{
 const reference=profile.references.map(ref=>readJson(ref.path)).find(r=>r.preset===seed.id);
 assert.equal(seed.status,'PASS');assert(reference);assert.equal(reference.nativeClosed,true);assert.deepEqual(reference.frames,frames);assert.deepEqual(reference.sourceHashes,seed.completedSource);
 assert.equal(reference.native.length,profile.componentCounts[seed.id]);
 const root=join(out,seed.id,'source');mkdirSync(root,{recursive:true});
 for(const[p,h]of Object.entries(seed.completedSource)){const from=join(seed.root,p),to=resolve(root,p);assert(to.startsWith(root+sep));assert.equal(hashFile(from),h,p);mkdirSync(dirname(to),{recursive:true});copyFileSync(from,to);inputs.add(from);inputs.add(to);}
 return{preset:seed.id,seed,reference,root};
});
assert.deepEqual(jobs.map(j=>j.preset).sort(),['2d','3d','mixed']);
const dependencies=await build({entryPoints:[process.argv[1]],bundle:true,platform:'node',format:'esm',packages:'external',write:false,metafile:true,outdir:join(out,'unused'),logLevel:'silent'});
for(const p of Object.keys(dependencies.metafile.inputs))inputs.add(p);
const preparation=put('prepared.json',{profile:{path:resolve(profilePath),sha256:hashFile(profilePath)},jobs:jobs.map(j=>({preset:j.preset,root:j.root,components:j.reference.native.length})),build:profile.build,prepareOnly,actorsStarted:0,qualification:'NOT_RUN',formalAdmission:false});inputs.add(preparation);
console.log(JSON.stringify({event:'prepared',out,prepareOnly,presets:jobs.map(j=>j.preset),runtimeActorsStarted:0}));
if(!prepareOnly)await runEngineGate('R18','r18-engine-qualification/1','current-release-sdk-admission','CURRENT_RELEASE_COMPLETE_COMPONENT_PARITY_NOT_WINDOW_OR_NUMERICAL_QUALIFICATION',jobs.map(job=>({id:job.preset,async run(){
 const row={preset:job.preset,status:'FAIL',root:job.root,frames,receipts:[],qualification:'NOT_RUN',formalAdmission:false};let host;
 try{
  const definition=prepareNativeProjectDefinition(job.root,undefined,backend),keys=definition.command.components.map(([key])=>key);
  assert.equal(keys.length,profile.componentCounts[job.preset]);assert.equal(definition.command.animation.bindings.length,32);assert.deepEqual(keys,job.reference.keys);
  host=await NativeProjectSession.open(job.root,runtime.path,{observe:false,render:false,seed:profile.seed,compilerBackend:backend});
  row.nativeOwner=JSON.parse(execFileSync('python',[probe,'snapshot',String(host.pid)],{encoding:'utf8',windowsHide:true,timeout:30000})).root;
  for(let tick=0;tick<144;tick+=8){const reply=await host.advance(frames.slice(tick,tick+8));assert.equal(reply.failure,null);assert.equal(reply.next_tick,tick+8);row.receipts.push(reply);}
  const components=[];for(let i=0;i<keys.length;i+=128){const observation=await host.observeNative(keys.slice(i,i+128));assert.equal(observation.tick,144);assert.equal(observation.failed,false);components.push(...observation.components);}
  row.native=normalize(components.map(c=>[c.key,c.component]));assert.deepEqual(row.native,job.reference.native);
  await host.close();host=null;row.nativeClosed=true;
  const identity=put(job.preset+'-native-owner.json',[row.nativeOwner]);row.nativeRetirement=JSON.parse(execFileSync('python',[probe,'retirement',identity],{encoding:'utf8',windowsHide:true,timeout:30000}));assert.deepEqual(row.nativeRetirement.alive,[]);
  const built=await new StudioGameBuildService({projectRoot:job.root,runtimeExecutablePath:player.path,uiFontPath:backend.uiFontPath,engineVersion:profile.engineVersion}).execute('build.windows',{profile:'release'});
  row.build=built;assert.equal(built.ok,true);assert.equal(built.profile,'release');assert.equal(hashFile(join(built.outputDirectory,built.executable)),player.sha256);
  assert(!Object.keys(built.files).some(p=>/\.(?:ts|js|mjs|cjs)$/iu.test(p)||/(?:AGENTS|\.aigame|node_modules|electron)/iu.test(p)));
  const portable=join(out,job.preset,'portable');cpSync(built.outputDirectory,portable,{recursive:true});
  for(const[p,h]of Object.entries(built.files)){const path=join(portable,p);assert.equal(hashFile(path),h);artifacts.push(path);}
  const request=put(job.preset+'-request.json',{ticks:144,inputs:frames.flatMap((entries,tick)=>entries.map(i=>({tick,action:i.action,value:i.value})))}),observed=join(out,job.preset+'-player.json'),cwd=join(out,job.preset,'empty-cwd');mkdirSync(cwd);
  const hidden=job.root+'-unavailable';assert(resolve(job.root).startsWith(out+sep)&&resolve(hidden).startsWith(out+sep));renameSync(job.root,hidden);
  try{
   const child=spawnSync(join(portable,basename(built.executable)),['--observe-runtime',observed,'--request',request],{cwd,windowsHide:true,timeout:60000,encoding:'utf8',maxBuffer:4*1024*1024,env:{SystemRoot:process.env.SystemRoot,WINDIR:process.env.WINDIR,PATH:join(process.env.SystemRoot,'System32'),TEMP:cwd,TMP:cwd}});
   row.playerProcess={exit:child.status,signal:child.signal,error:child.error?.message??null,stdout:child.stdout,stderr:child.stderr,sourceUnavailable:!existsSync(job.root)};
   assert.equal(child.status,0,child.stderr);assert.equal(child.error,undefined);assert.equal(child.signal,null);assert(row.playerProcess.sourceUnavailable);
  }finally{renameSync(hidden,job.root);row.sourceRestored=true;}
  artifacts.push(observed);const played=readJson(observed);assert.equal(played.status,'completed');assert.equal(played.tick,144);row.player=normalize(played.components);assert.deepEqual(row.player,row.native);
  for(const[p,h]of Object.entries(job.seed.completedSource))assert.equal(hashFile(join(job.root,p)),h,p);
  row.sourcePreserved=true;row.status='PASS';return{components:keys.length,ticksPerPath:144,inputsPerPath:143,paths:2,normalPlayerExit:true,nativeOwnerRetired:true,ordinaryReleaseBuild:true,sourceUnavailablePortable:true,qualification:'NOT_RUN'};
 }catch(error){row.error=String(error.stack??error);throw error;}finally{if(host)await host.close();put(job.preset+'-observations.json',row);}
}})),[...inputs],()=>artifacts);
