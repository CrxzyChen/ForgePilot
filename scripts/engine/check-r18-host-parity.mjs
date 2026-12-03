import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {copyFileSync,mkdirSync,mkdtempSync,writeFileSync} from 'node:fs';
import {basename,dirname,join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {build} from 'esbuild';
import {NativeProjectSession} from '../../studio/workspace/project-session-service.ts';
import {prepareNativeProjectDefinition} from '../../studio/compiler/native-project-loader.ts';
import {hashFile,readJson,runEngineGate} from './evidence.ts';
const profilePath=process.argv[2]??'docs/testing/R18-HOST-PARITY-v2.json',profile=readJson(profilePath);
for(const ref of [profile.sourceJourney,profile.mcpDelivery,profile.studioDelivery,profile.observerAdapter,profile.observerAdapterSource])assert.equal(hashFile(ref.path),ref.sha256);
const prepared=readJson(profile.mcpDelivery.path);for(const[p,h]of Object.entries({...prepared.sources,...prepared.copied,...prepared.hashes}))assert.equal(hashFile(p),h,p);
const {envelopeClient}=await import(pathToFileURL(profile.observerAdapter.path).href);
const base=resolve('artifacts/engine-functional/r18-host-parity');mkdirSync(base,{recursive:true});const out=mkdtempSync(join(base,'run-')),artifacts=[];
const world=join(prepared.applicationRoot,'bin/game-runtime.exe'),backend={imageInspectorExecutable:join(prepared.applicationRoot,'bin/ai-game-player.exe'),uiFontPath:join(prepared.applicationRoot,'third-party/ai-game-sans-sc/AIGameSansSC.ttf')};
const sources=[];
const jobs=readJson(profile.sourceJourney.path).filter(seed=>!profile.presetSelection||profile.presetSelection.includes(seed.id)).map(seed=>{
 assert.equal(seed.status,'PASS');const roots={};for(const role of ['sdk','mcp','studio']){const root=join(out,seed.id,role);roots[role]=root;for(const[p,h]of Object.entries(seed.completedSource)){const from=join(seed.root,p),to=join(root,p);assert.equal(hashFile(from),h);mkdirSync(dirname(to),{recursive:true});copyFileSync(from,to);sources.push(from,to);}}
 const portable=join(out,seed.id,'portable');for(const[p,h]of Object.entries(seed.build.files)){const from=join(seed.build.outputDirectory,p),to=join(portable,p);assert.equal(hashFile(from),h);mkdirSync(dirname(to),{recursive:true});copyFileSync(from,to);sources.push(from,to);}
 return{seed,roots,portable};
});
const frames=Array.from({length:profile.ticks},(_,tick)=>tick===0?[]:[{action:'input:neutral',phase:'value',value:tick%5}]);
const normalize=entries=>entries.map(([k,c])=>[JSON.stringify(k),c]).sort(([a],[b])=>a.localeCompare(b));
const guard=s=>({sessionId:s.sessionId,generation:s.generation,expectedTick:s.tick});
const put=(name,value)=>{const p=join(out,name);writeFileSync(p,JSON.stringify(value,null,2)+'\n');artifacts.push(p);return p;};
const preactor=put('preactor.json',{profile,frames,jobs:jobs.map(j=>({preset:j.seed.id,roots:j.roots,portable:j.portable,sourceHashes:j.seed.completedSource})),actorsStarted:0});
const deps=await build({entryPoints:[process.argv[1]],bundle:true,platform:'node',format:'esm',packages:'external',write:false,metafile:true,logLevel:'silent'});
await runEngineGate('R18','r18-engine-qualification/1','P92-01-host-parity','COMPLETE_NATIVE_MCP_PORTABLE_COMPONENT_PARITY_STUDIO_PENDING_NOT_QUALIFICATION',jobs.map(job=>({id:job.seed.id,async run(){
 const row={preset:job.seed.id,roots:job.roots,sourceHashes:job.seed.completedSource,status:'FAIL',frames,receipts:[],mcpRequests:0};let client;
 try{
  const definition=prepareNativeProjectDefinition(job.roots.sdk,undefined,backend),keys=definition.command.components.map(([k])=>k);row.keys=keys;
  if(profile.nativeReferences?.[job.seed.id]){const ref=profile.nativeReferences[job.seed.id];assert.equal(hashFile(ref.path),ref.sha256);const prior=readJson(ref.path);assert.equal(prior.nativeClosed,true);assert.deepEqual(prior.frames,frames);assert.deepEqual(prior.sourceHashes,job.seed.completedSource);assert.deepEqual(prior.keys,keys);row.native=prior.native;row.receipts=prior.receipts;assert.equal(row.receipts.at(-1).next_tick,profile.ticks);row.nativeClosed=true;row.reusedNative=ref;}else{
  const host=await NativeProjectSession.open(job.roots.sdk,world,{observe:false,render:false,seed:profile.seed,compilerBackend:backend});
  try{for(let i=0;i<frames.length;i+=profile.batchSize){const r=await host.advance(frames.slice(i,i+profile.batchSize));assert.equal(r.failure,null);row.receipts.push(r);}const values=[];for(let i=0;i<keys.length;i+=profile.componentPageSize){const r=await host.observeNative(keys.slice(i,i+profile.componentPageSize));assert.equal(r.tick,profile.ticks);assert.equal(r.failed,false);values.push(...r.components);}row.native=normalize(values.map(v=>[v.key,v.component]));}finally{await host.close();row.nativeClosed=true;}
  }
  const transcript=join(out,job.seed.id+'-mcp.jsonl');client=envelopeClient(job.roots.mcp,transcript,prepared);artifacts.push(transcript,transcript+'-launch.json');
  const call=async(name,args={})=>{const r=await client.call(name,args,++row.mcpRequests);assert.equal(r.result.isError,false,JSON.stringify(r.result.structuredContent));return r.result.structuredContent;};
  let s=await call('runtime.run',{ticks:1,continuous:false,seed:profile.seed});assert.equal(s.tick,1);assert.equal(s.status,'paused');row.inputReceipts=[];
  while(s.tick<profile.ticks){const n=Math.min(profile.batchSize,profile.ticks-s.tick);for(let t=s.tick;t<s.tick+n;t++){const r=await call('runtime.input',{tick:t,action:'input:neutral',value:t%5,source:'automation'});assert.equal(r.tick,t);row.inputReceipts.push(r);}s=await call('runtime.advance_ticks',{...guard(s),ticks:n});assert.equal(s.status,'paused');}
  assert.equal(s.tick,profile.ticks);row.mcpFinal={...guard(s)};
  const observed=[];row.mcpPages=[];for(let i=0;i<keys.length;i+=profile.componentPageSize){const r=await call('runtime.read_trace',{components:keys.slice(i,i+profile.componentPageSize),section:'observation'});assert.equal(r.view,'observation');assert.equal(r.tick,profile.ticks);assert.equal(r.observation.tick,profile.ticks);assert.equal(r.observation.failed,false);observed.push(...r.observation.components);row.mcpPages.push({count:r.observation.components.length,traceId:r.traceId,tick:r.tick});}
  row.mcp=normalize(observed.map(v=>[v.key,v.component]));assert.deepEqual(row.mcp,row.native);const stopped=await call('runtime.stop');assert.equal(stopped.status,'stopped');assert.equal(stopped.nativeInput.id,row.inputReceipts[0].auditId);assert.equal(stopped.nativeInput.applied,profile.ticks-1);assert.equal(stopped.nativeInput.queued,0);assert.equal(stopped.nativeInput.inFlight,0);row.mcpInputAudit=stopped.nativeInput;await client.close();client=null;row.mcpClosed=true;
  const request=put(job.seed.id+'-player-request.json',{ticks:profile.ticks,inputs:frames.flatMap((f,tick)=>f.map(i=>({tick,action:i.action,value:i.value})))}),output=join(out,job.seed.id+'-player.json'),cwd=join(out,job.seed.id,'empty-cwd');mkdirSync(cwd);
  const executable=join(job.portable,basename(job.seed.build.executable));const result=spawnSync(executable,['--observe-runtime',output,'--request',request],{windowsHide:true,cwd,timeout:60000,encoding:'utf8',maxBuffer:4*1024*1024,env:{SystemRoot:process.env.SystemRoot,WINDIR:process.env.WINDIR,PATH:join(process.env.SystemRoot,'System32'),TMP:cwd,TEMP:cwd}});
  row.playerProcess={exit:result.status,signal:result.signal,error:result.error?.message,stdout:result.stdout,stderr:result.stderr,executable};assert.equal(result.status,0,result.stdout+result.stderr);artifacts.push(output);const player=readJson(output);assert.equal(player.status,'completed');assert.equal(player.tick,profile.ticks);row.player=normalize(player.components);assert.deepEqual(row.player,row.native);
  for(const root of Object.values(job.roots))for(const[p,h]of Object.entries(job.seed.completedSource))assert.equal(hashFile(join(root,p)),h);row.sourcePreserved=true;row.status='PASS';
  return{components:keys.length,ticksPerPath:profile.ticks,inputsPerPath:profile.ticks-1,paths:3,mcpPages:row.mcpPages.length,sourcePreserved:true,gameBuildReused:true,studio:'PENDING_SEPARATE_ACTUAL_WINDOW_CHECK',qualification:'NOT_RUN'};
 }catch(error){row.error=String(error.stack??error);throw error;}finally{if(client)await client.close();put(job.seed.id+'-observations.json',row);}
}})),[process.argv[1],profilePath,profile.sourceJourney.path,profile.mcpDelivery.path,profile.studioDelivery.path,profile.observerAdapter.path,preactor,...Object.values(profile.nativeReferences??{}).map(r=>r.path),...sources,...Object.keys(deps.metafile.inputs),...Object.keys(prepared.sources),...Object.keys(prepared.hashes)],()=>artifacts);
