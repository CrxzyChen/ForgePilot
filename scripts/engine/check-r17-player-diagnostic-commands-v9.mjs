import assert from 'node:assert/strict';
import {cpSync,mkdirSync,mkdtempSync,readFileSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {build} from 'esbuild';
import {StudioCommandRegistry} from '../../studio/workspace/studio-command-registry.ts';
import {commandError} from '../../studio/commands/command-result.ts';
import {measurementClient} from './r17-measurement-mcp-client.mjs';
import {hashFile,readJson,runEngineGate} from './evidence.ts';
import {walk} from '../r10/architecture-inventory.ts';

const contract='docs/design/R17-PLAYER-DIAGNOSTIC-COMMANDS-v9.json';
const fixturePath='artifacts/engine-functional/r17-sprite-upload-events/lifecycle-fixture-VHJIlA/fixture.json';
const fixture=readJson(fixturePath),base=resolve('artifacts/engine-functional/r17-player-diagnostic-commands-v9');
mkdirSync(base,{recursive:true});const out=mkdtempSync(join(base,'run-')),raw=join(out,'observations.json'),rows=[],artifacts=[raw];
const prepared=process.argv[2]?readJson(process.argv[2]):null;
if(prepared)for(const[p,h]of Object.entries(prepared.hashes))assert.equal(hashFile(p),h,p);
const inputs=new Set([process.argv[1],contract,fixturePath,process.execPath,'target/debug/ai-game-player.exe','target/debug/game-runtime.exe']);
const deps=await build({entryPoints:[process.argv[1],'studio/server/engine-mcp-server.ts','studio/workspace/player-diagnostic-worker.ts'],bundle:true,platform:'node',format:'esm',packages:'external',write:false,outdir:join(out,'unused'),metafile:true,logLevel:'silent'});
for(const p of Object.keys(deps.metafile.inputs))inputs.add(p);
if(prepared){inputs.add(process.argv[2]);for(const p of Object.keys(prepared.hashes))inputs.add(p);}
const jobs=fixture.packages.flatMap((f,index)=>(prepared?['packaged-mcp']:['human-service','source-mcp']).map(entry=>{
 const root=join(out,`sprite-${index}`,entry);cpSync(f.root,root,{recursive:true,filter:p=>!p.split(/[\\/]/u).includes('.aigame')});
 const hashes={};for(const p of walk(root)){hashes[p]=hashFile(p);inputs.add(p);}return{root,entry,id:`sprite-${index}`,hashes};
}));
const flush=()=>writeFileSync(raw,JSON.stringify(rows,null,2)+'\n');flush();
await runEngineGate('R17','r17-studio-ai-delivery/1','player-diagnostic-commands-v9','BASELINE',jobs.map(job=>({id:job.id+'/'+job.entry,async run(){
 const registry=job.entry==='human-service'?new StudioCommandRegistry({projectRoot:job.root,kernelCliPath:resolve('target/debug/kernelctl.exe'),worldRuntimePath:resolve('target/debug/game-runtime.exe'),playerExecutablePath:resolve('target/debug/ai-game-player.exe'),uiFontPath:resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf')}):null;
 const wire=join(job.root,'.aigame','local','diagnostic-wire.jsonl');mkdirSync(join(job.root,'.aigame','local'),{recursive:true});
 const client=registry?null:measurementClient(job.root,wire,job.entry,prepared,{observerRequestTimeoutMs:70000,observerWireBytesPerProcess:16*1024*1024},join(job.root,'.aigame','local','compute'));
 if(client)artifacts.push(wire,wire+'-launch.json');
 const row={id:job.id,entry:job.entry,root:job.root,status:'FAIL',requests:[]};rows.push(row);let session;
 async function call(command,args={}){let response;if(client){const reply=(await client.call(command,args)).reply.result;response=reply.isError?{error:reply.structuredContent}:{value:reply.structuredContent};}else{try{response={value:(await registry.executeAsync(command,args)).data};}catch(error){response={error:commandError(error)};}}row.requests.push({command,args,...response});flush();return response;}
 try{
  row.start=await call('player.diagnostics.start',{version:'native-player-diagnostic-session/9'});session=row.start.value?.sessionId;
  assert.equal(row.start.value?.state,'RUNNING',JSON.stringify(row.start));assert.equal(row.start.value.version,'native-player-diagnostic-session/9');
  row.samples=[];
  for(let i=0;i<8;i++){
   const r=await call('player.diagnostics.uploads',{sessionId:session});assert.equal(r.value?.sample.status,'UPLOADS_OBSERVED',JSON.stringify(r));
   const v=r.value,d=v.sample.data,c=d.context,s=c.source;
   assert.equal(v.version,'native-player-diagnostic-session/9');assert.equal(v.sessionId,session);assert.equal(v.projectRevision,row.start.value.projectRevision);assert.equal(v.sample.owner,row.start.value.playerOwner);
   assert.equal(v.scope,'next-render-attempt-sprite-cpu-upload-calls');assert.equal(d.format,'native-player-sprite-upload-events/1');assert.equal(d.timing,'CPU_API_CALLS_NOT_GPU_COMPLETION');
   assert.equal(d.qualification,'NOT_EVALUATED');assert(d.complete&&d.droppedEvents===0&&d.unattributedEvents===0);assert.equal(s.format,'native-scene-source-address/1');assert.equal(hashFile(join(job.root,s.path)),s.sourceSha256);
   const scene=JSON.parse(readFileSync(join(job.root,s.path),'utf8'));assert.equal(scene.id,s.sceneId);assert.equal(s.selection,null);
   assert(c.sourceTick>=0&&c.deviceGeneration>0&&c.renderAttempt>0);if(row.samples.length)assert(c.renderAttempt>row.samples.at(-1).sample.data.context.renderAttempt);
   for(const e of d.events){const obj=scene.objects.find(o=>o.id===e.objectId);assert(obj);const component=obj.components.find(c=>c.id===e.componentId);assert(component);assert.equal(component.type,'render:sprite2d');for(const dep of e.sourceDependencies)assert(Object.hasOwn(component.data,dep.field));}
   assert(Buffer.byteLength(JSON.stringify(d))<=524288);assert(Buffer.byteLength(JSON.stringify(v))<=1048576);row.samples.push(v);
  }
  assert(row.samples.reduce((n,s)=>n+s.sample.data.events.length,0)>0,'actual changed sprite uploads required');
  row.stale=await call('player.diagnostics.uploads',{sessionId:'player:obsolete'});assert.equal(row.stale.error?.code,'PLAYER_DIAGNOSTIC_SESSION_STALE');
  row.read=await call('player.diagnostics.read',{sessionId:session});assert.equal(row.read.value?.sample.status,'OBSERVED');
  row.renderer=await call('player.diagnostics.renderer',{sessionId:session});assert.equal(row.renderer.value?.sample.data.format,'native-player-renderer-resources/3');
  row.gpu=await call('player.diagnostics.gpu',{sessionId:session});assert.equal(row.gpu.value?.sample.data.format,'native-player-gpu-observation/2');
  row.controller=await call('player.diagnostics.controller-gpu',{sessionId:session});assert.equal(row.controller.error?.code,'PLAYER_CONTROL_CONTROLLER_UNAVAILABLE');
  row.audio=await call('player.diagnostics.audio',{sessionId:session});assert.equal(row.audio.value?.version,'native-player-diagnostic-session/9');
  row.stop=await call('player.diagnostics.stop',{sessionId:session});assert.equal(row.stop.value?.state,'CLOSED');assert(row.stop.value.graceful&&!row.stop.value.forced&&row.stop.value.exitCode===0);assert(row.stop.value.closeWitness.teardownComplete);
  row.closed=await call('player.diagnostics.uploads',{sessionId:session});assert.equal(row.closed.error?.code,'PLAYER_DIAGNOSTIC_SESSION_CLOSED');
  const old=session;row.restart=await call('player.diagnostics.start',{version:'native-player-diagnostic-session/8'});session=row.restart.value?.sessionId;assert.equal(row.restart.value?.state,'RUNNING');assert.notEqual(old,session);
  row.oldVersion=await call('player.diagnostics.uploads',{sessionId:session});assert.equal(row.oldVersion.error?.code,'PLAYER_DIAGNOSTIC_VERSION');
  row.oldRenderer=await call('player.diagnostics.renderer',{sessionId:session});assert.equal(row.oldRenderer.value?.sample.data.format,'native-player-renderer-resources/3');
  row.finalStop=await call('player.diagnostics.stop',{sessionId:session});assert(row.finalStop.value?.graceful&&!row.finalStop.value.forced);
  for(const[p,h]of Object.entries(job.hashes))assert.equal(hashFile(p),h,p);
  row.status='PASS';return{liveReads:8,events:row.samples.reduce((n,s)=>n+s.sample.data.events.length,0),normalCloses:2};
 }catch(error){row.error=String(error.stack??error);throw error;}finally{if(session)await call('player.diagnostics.stop',{sessionId:session,mode:'force'});if(registry)registry.dispose();if(client)await client.close();flush();}
}})),[...inputs],()=>artifacts);
