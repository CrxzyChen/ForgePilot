import assert from 'node:assert/strict';
import {cpSync,mkdirSync,mkdtempSync,readFileSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {build} from 'esbuild';
import {StudioCommandRegistry} from '../../studio/workspace/studio-command-registry.ts';
import {commandError} from '../../studio/commands/command-result.ts';
import {measurementClient} from './r17-measurement-mcp-client.mjs';
import {hashFile,readJson,runEngineGate} from './evidence.ts';
import {walk} from '../r10/architecture-inventory.ts';
const fixturePath='artifacts/engine-functional/R17/player-diagnostic-commands-v12/run-eBw4tk/result.json',fixture=readJson(fixturePath);
const samplePath=Object.keys(fixture.artifactHashes).find(p=>p.endsWith('observations.json'));assert.equal(hashFile(samplePath),fixture.artifactHashes[samplePath]);
const observed=readJson(samplePath).filter(r=>r.entry==='human-service');
const contract='docs/design/R17-CONTROLLER-UPLOAD-SOURCE-v1.json',base=resolve('artifacts/engine-functional/r17-controller-upload-source');mkdirSync(base,{recursive:true});
const out=mkdtempSync(join(base,'commands-')),rows=[],raw=join(out,'observations.json'),artifacts=[raw];
const prepared=process.argv[2]&&!process.argv[2].startsWith('--')?readJson(process.argv[2]):null;
if(prepared)for(const[p,h]of Object.entries(prepared.hashes))assert.equal(hashFile(p),h,p);
const inputs=new Set([process.argv[1],fixturePath,samplePath,contract,process.execPath,'target/debug/ai-game-player.exe','target/debug/game-runtime.exe']);
const deps=await build({entryPoints:[process.argv[1],'studio/server/engine-mcp-server.ts','studio/workspace/player-diagnostic-worker.ts'],bundle:true,platform:'node',format:'esm',packages:'external',write:false,outdir:join(out,'unused'),metafile:true,logLevel:'silent'});for(const p of Object.keys(deps.metafile.inputs))inputs.add(p);
if(prepared){inputs.add(process.argv[2]);for(const p of Object.keys(prepared.hashes))inputs.add(p);}
const jobs=observed.flatMap((f,index)=>(prepared?['packaged-mcp']:['human-service','source-mcp']).map(entry=>{
 const root=join(out,`controller-${index}`,entry);cpSync(f.root,root,{recursive:true,filter:p=>!p.split(/[\\/]/u).includes('.aigame')});
 const hashes=Object.fromEntries(walk(root).map(p=>[p,hashFile(p)]));for(const p of Object.keys(hashes))inputs.add(p);
 const samples=f.samples.map(v=>v.sample.data),context=samples.find(s=>s.context.resources).context;
 const dependencies=[...new Map(samples.flatMap(s=>s.events.flatMap(e=>e.resources)).filter(r=>'resource' in r).map(r=>[r.resource,r])).values()];assert.equal(dependencies.length,4);
 const target=(role,resource)=>({format:'native-player-controller-upload-source-target/1',role,resource});
 const targets=[...['controller','base'].map(role=>target(role,{path:context.resources[role].path,contentSha256:context.resources[role].sha256})),target('animation',{path:dependencies[0].animationPath,contentSha256:dependencies[0].animationSha256}),...dependencies.map(r=>target('mesh',{id:r.resource,contentSha256:r.contentSha256}))];
 return{root,entry,id:`controller-${index}`,hashes,targets};
}));
const flush=()=>writeFileSync(raw,JSON.stringify(rows,null,2)+'\n');flush();
await runEngineGate('R17','r17-studio-ai-delivery/1','controller-upload-source-command',process.argv.includes('--baseline')?'BASELINE':'ACTUAL_SOURCE_VERIFICATION',jobs.map(job=>({id:job.id+'/'+job.entry,async run(){
 const registry=job.entry==='human-service'?new StudioCommandRegistry({projectRoot:job.root,kernelCliPath:resolve('target/debug/kernelctl.exe'),worldRuntimePath:resolve('target/debug/game-runtime.exe'),playerExecutablePath:resolve('target/debug/ai-game-player.exe'),uiFontPath:resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf')}):null;
 mkdirSync(join(job.root,'.aigame/local'),{recursive:true});const wire=join(job.root,'.aigame/local/source-wire.jsonl');
 const client=registry?null:measurementClient(job.root,wire,job.entry,prepared,{observerRequestTimeoutMs:70000,observerWireBytesPerProcess:16*1024*1024},join(job.root,'.aigame/local/compute'));if(client)artifacts.push(wire,wire+'-launch.json');
 const row={id:job.id,entry:job.entry,root:job.root,requests:[],status:'FAIL'};rows.push(row);let session;
 async function call(command,args={}){let response;if(client){const r=(await client.call(command,args)).reply.result;response=r.isError?{error:r.structuredContent}:{value:r.structuredContent};}else{try{response={value:(await registry.executeAsync(command,args)).data};}catch(e){response={error:commandError(e)};}}row.requests.push({command,args,...response});flush();return response;}
 try{
  row.start=await call('player.diagnostics.start',{version:'native-player-diagnostic-session/12'});session=row.start.value?.sessionId;assert.equal(row.start.value?.state,'RUNNING');
  row.targets=job.targets;row.verified=[];
  for(const target of job.targets){
   const response=await call('player.diagnostics.controller-source',{sessionId:session,target}),v=response.value;assert.equal(v?.format,'native-player-controller-upload-source-verification/1',JSON.stringify(response));
   assert.deepEqual(v.target,target);assert.equal(v.sessionId,session);assert.equal(v.resolved.contentSha256,target.resource.contentSha256);assert.equal(hashFile(join(job.root,v.resolved.path)),target.resource.contentSha256);assert.equal(v.bytes,readFileSync(join(job.root,v.resolved.path)).length);
   assert.equal(v.assetKind,target.role==='mesh'?'mesh':'json');assert.equal(v.scope,target.role==='mesh'?'CURRENT_CATALOG_MAPPING_AND_RESOURCE_BYTES_NOT_EVENT_AUTHENTICATION':'CURRENT_RESOURCE_BYTES_NOT_EVENT_AUTHENTICATION_OR_REFERRER_PROOF');
   if(target.role==='mesh'){const manifest=readJson(join(job.root,'scripts/runtime.json'));assert.equal(v.mapping.manifestSha256,hashFile(join(job.root,'scripts/runtime.json')));assert.deepEqual(v.mapping.catalog,{path:manifest.resource_catalog,sha256:hashFile(join(job.root,manifest.resource_catalog))});const matches=readJson(join(job.root,manifest.resource_catalog)).resources.filter(r=>r.id===target.resource.id);assert.equal(matches.length,1);assert.equal(matches[0].projectPath,v.resolved.path);assert.equal(matches[0].sourceHash,target.resource.contentSha256);}else{assert.equal(v.mapping,null);assert.equal(v.resolved.path,target.resource.path);}
   row.verified.push(v);
  }
  const target=job.targets[0];row.stale=await call('player.diagnostics.controller-source',{sessionId:'player:obsolete',target});assert.equal(row.stale.error?.code,'PLAYER_DIAGNOSTIC_SESSION_STALE');
  row.changed=[];for(const v of row.verified){const p=join(job.root,v.resolved.path),before=readFileSync(p);try{writeFileSync(p,Buffer.concat([before,Buffer.from(' \n')]));const response=await call('player.diagnostics.controller-source',{sessionId:session,target:v.target});assert.equal(response.error?.code,'PLAYER_CONTROLLER_UPLOAD_SOURCE_STALE');row.changed.push(response);}finally{writeFileSync(p,before);}}
  row.stop=await call('player.diagnostics.stop',{sessionId:session});assert(row.stop.value?.graceful&&!row.stop.value.forced&&row.stop.value.exitCode===0&&row.stop.value.closeWitness.teardownComplete);
  row.closedSource=await call('player.diagnostics.controller-source',{sessionId:session,target});assert.equal(row.closedSource.value?.format,'native-player-controller-upload-source-verification/1');
  const old=session;row.restart=await call('player.diagnostics.start',{version:'native-player-diagnostic-session/11'});session=row.restart.value?.sessionId;assert.equal(row.restart.value?.state,'RUNNING');
  row.replaced=await call('player.diagnostics.controller-source',{sessionId:old,target});assert.equal(row.replaced.error?.code,'PLAYER_DIAGNOSTIC_SESSION_STALE');
  row.older=await call('player.diagnostics.controller-source',{sessionId:session,target});assert.equal(row.older.error?.code,'PLAYER_DIAGNOSTIC_VERSION');
  row.finalStop=await call('player.diagnostics.stop',{sessionId:session});assert(row.finalStop.value?.graceful&&!row.finalStop.value.forced&&row.finalStop.value.exitCode===0&&row.finalStop.value.closeWitness.teardownComplete);
  for(const[p,h]of Object.entries(job.hashes))assert.equal(hashFile(p),h,p);row.status='PASS';return{observedTargetsVerified:7,changedResourcesRejected:7,closedHistoryVerified:true,normalCloses:2};
 }catch(e){row.error=String(e.stack??e);throw e;}finally{if(session)row.cleanup=await call('player.diagnostics.stop',{sessionId:session});if(registry)registry.dispose();if(client)await client.close();flush();}
}})),[...inputs],()=>artifacts);
