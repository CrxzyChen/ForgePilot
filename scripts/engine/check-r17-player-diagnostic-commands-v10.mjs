import assert from 'node:assert/strict';
import {appendFileSync,cpSync,mkdirSync,mkdtempSync,readFileSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {build} from 'esbuild';
import {StudioCommandRegistry} from '../../studio/workspace/studio-command-registry.ts';
import {createHash} from 'node:crypto';
import {performance} from 'node:perf_hooks';
import {modelPng} from '../fixtures/model-png.ts';
import {commandError} from '../../studio/commands/command-result.ts';
import {measurementClient} from './r17-measurement-mcp-client.mjs';
import {hashFile,readJson,runEngineGate} from './evidence.ts';
import {walk} from '../r10/architecture-inventory.ts';

const contract='docs/design/R17-PLAYER-DIAGNOSTIC-COMMANDS-v10.json';
const fixturePath='artifacts/engine-functional/r17-static-upload-events/fixture-c5ldLO/fixture.json';
const fixture=readJson(fixturePath),base=resolve('artifacts/engine-functional/r17-player-diagnostic-commands-v10');
mkdirSync(base,{recursive:true});const out=mkdtempSync(join(base,'run-')),raw=join(out,'observations.json'),rows=[],journal=join(out,'operations.jsonl'),artifacts=[raw,journal];
writeFileSync(journal,'');
const prepared=process.argv[2]?readJson(process.argv[2]):null;
if(prepared)for(const[p,h]of Object.entries(prepared.hashes))assert.equal(hashFile(p),h,p);
const inputs=new Set([process.argv[1],contract,'docs/design/R17-STATIC-UPLOAD-HOST-FIXTURE-v1.json','docs/design/R17-STATIC-UPLOAD-SAMPLING-v2.json','docs/design/R17-STATIC-UPLOAD-GPU-OUTCOME-CASE-v1.json',fixturePath,process.execPath,'target/debug/ai-game-player.exe','target/debug/game-runtime.exe']);
const deps=await build({entryPoints:[process.argv[1],'studio/server/engine-mcp-server.ts','studio/workspace/player-diagnostic-worker.ts'],bundle:true,platform:'node',format:'esm',packages:'external',write:false,outdir:join(out,'unused'),metafile:true,logLevel:'silent'});
for(const p of Object.keys(deps.metafile.inputs))inputs.add(p);
if(prepared){inputs.add(process.argv[2]);for(const p of Object.keys(prepared.hashes))inputs.add(p);}
const jobs=Array.from({length:2},()=>fixture).flatMap((f,index)=>(prepared?['packaged-mcp']:['human-service','source-mcp']).map(entry=>{
 const root=join(out,`sprite-${index}`,entry);cpSync(f.root,root,{recursive:true,filter:p=>!p.split(/[\\/]/u).includes('.aigame')});
 const catalogPath=join(root,'assets/resources.json'),catalog=JSON.parse(readFileSync(catalogPath,'utf8'));
 for(let i=0;i<5;i++){const pixels=modelPng(64,255,64,[40+i*30,200-i*20,80+i*15],()=>[40+i*30,200-i*20,80+i*15],()=>255);const projectPath=`assets/static-alternative-${i}.png`;writeFileSync(join(root,projectPath),pixels);catalog.resources.push({id:`image:static-alternative-${i}`,kind:'image',projectPath,sourceHash:createHash('sha256').update(pixels).digest('hex')});}
 writeFileSync(catalogPath,JSON.stringify(catalog,null,2)+'\n');
 const script=join(root,'scripts/sprites.ts');assert(readFileSync(script,'utf8').includes('ctx.tick/15'));
 writeFileSync(script,`import {defineSystem} from '@aigame/sdk';export const update=defineSystem({onFixedUpdate(ctx){for(let i=0;i<5;i++)ctx.writeField('fixture:sprite-'+i,'instance:sprite2d','/texture',Math.floor((ctx.tick+i)/5)%2?'image:static-alternative-'+i:'image:r15-atlas');}});`);
 if(index===1){const source=join(root,fixture.source.path);writeFileSync(source,readFileSync(source,'utf8')+'\n');}
 const hashes={};for(const p of walk(root)){hashes[p]=hashFile(p);inputs.add(p);}return{root,entry,id:`sprite-${index}`,hashes};
}));
const flush=()=>writeFileSync(raw,JSON.stringify(rows,null,2)+'\n');flush();
await runEngineGate('R17','r17-studio-ai-delivery/1','player-diagnostic-commands-v10','BASELINE',jobs.map(job=>({id:job.id+'/'+job.entry,async run(){
 const registry=job.entry==='human-service'?new StudioCommandRegistry({projectRoot:job.root,kernelCliPath:resolve('target/debug/kernelctl.exe'),worldRuntimePath:resolve('target/debug/game-runtime.exe'),playerExecutablePath:resolve('target/debug/ai-game-player.exe'),uiFontPath:resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf')}):null;
 const wire=join(job.root,'.aigame','local','diagnostic-wire.jsonl');mkdirSync(join(job.root,'.aigame','local'),{recursive:true});
 const client=registry?null:measurementClient(job.root,wire,job.entry,prepared,{observerRequestTimeoutMs:70000,observerWireBytesPerProcess:16*1024*1024},join(job.root,'.aigame','local','compute'));
 if(client)artifacts.push(wire,wire+'-launch.json');
 const row={id:job.id,entry:job.entry,root:job.root,status:'FAIL',requests:[]};rows.push(row);let session;
 async function call(command,args={}){const startedMs=performance.now();let response;if(client){const reply=(await client.call(command,args)).reply.result;response=reply.isError?{error:reply.structuredContent}:{value:reply.structuredContent};}else{try{response={value:(await registry.executeAsync(command,args)).data};}catch(error){response={error:commandError(error)};}}const item={command,args,...response};row.requests.push(item);appendFileSync(journal,JSON.stringify({id:job.id,entry:job.entry,sequence:row.requests.length,startedMs,receivedMs:performance.now(),...item})+'\n');return response;}
 try{
  row.start=await call('player.diagnostics.start',{version:'native-player-diagnostic-session/10'});session=row.start.value?.sessionId;
  assert.equal(row.start.value?.state,'RUNNING',JSON.stringify(row.start));assert.equal(row.start.value.version,'native-player-diagnostic-session/10');
  row.samples=[];
  for(let i=0;i<512;i++){
   const r=await call('player.diagnostics.static-uploads',{sessionId:session});assert.equal(r.value?.sample.status,'STATIC_UPLOADS_OBSERVED',JSON.stringify(r));
   const v=r.value,d=v.sample.data,c=d.context,s=c.source;
   assert.equal(v.version,'native-player-diagnostic-session/10');assert.equal(v.sessionId,session);assert.equal(v.projectRevision,row.start.value.projectRevision);assert.equal(v.sample.owner,row.start.value.playerOwner);
   assert.equal(v.scope,'next-render-attempt-static-resource-cpu-upload-calls');assert.equal(d.format,'native-player-static-upload-events/1');assert.equal(d.timing,'CPU_API_CALLS_NOT_GPU_COMPLETION');
   assert.equal(d.qualification,'NOT_EVALUATED');assert(d.complete&&d.droppedEvents===0&&d.unavailableResourceEvents===0);assert.equal(s.format,'native-scene-source-address/1');assert.equal(hashFile(join(job.root,s.path)),s.sourceSha256);
   const scene=JSON.parse(readFileSync(join(job.root,s.path),'utf8'));assert.equal(scene.id,s.sceneId);assert.equal(s.selection,null);
   assert(c.sourceTick>=0&&c.deviceGeneration>0&&c.renderAttempt>0);if(row.samples.length)assert(c.renderAttempt>row.samples.at(-1).sample.data.context.renderAttempt);
   for(const e of d.events){assert.equal(e.category,'static-texture');assert.equal(e.operation,'texture-write');assert.equal(e.payloadBytes,16384);assert.equal(e.resource.unavailable,null);assert(['assets/atlas.png','assets/replacement.png',...Array.from({length:5},(_,i)=>`assets/static-alternative-${i}.png`)].includes(e.resource.path));assert.equal(hashFile(join(job.root,e.resource.path)),e.resource.contentSha256);}
   assert(Buffer.byteLength(JSON.stringify(d))<=524288);assert(Buffer.byteLength(JSON.stringify(v))<=1048576);row.samples.push(v);await new Promise(r=>setTimeout(r,25));
  }
  assert(row.samples.reduce((n,s)=>n+s.sample.data.events.length,0)>0,'actual static uploads required');
  row.stale=await call('player.diagnostics.static-uploads',{sessionId:'player:obsolete'});assert.equal(row.stale.error?.code,'PLAYER_DIAGNOSTIC_SESSION_STALE');
  row.read=await call('player.diagnostics.read',{sessionId:session});assert.equal(row.read.value?.sample.status,'OBSERVED');
  row.renderer=await call('player.diagnostics.renderer',{sessionId:session});assert.equal(row.renderer.value?.sample.data.format,'native-player-renderer-resources/3');
  row.gpu=await call('player.diagnostics.gpu',{sessionId:session});
  // A static decode may defer this actual attempt. Inherited GPU contract
  // explicitly reports this error; it is not a fabricated zero timing sample.
  if(row.gpu.error){assert.equal(row.gpu.error.code,'PLAYER_CONTROL_GPU_FRAME_DEFERRED');row.gpuTiming='DEFERRED_NO_TIMING_SAMPLE';}
  else{assert.equal(row.gpu.value?.sample.data.format,'native-player-gpu-observation/2');row.gpuTiming='ACTUAL_PASS_TIMING';}
  row.controller=await call('player.diagnostics.controller-gpu',{sessionId:session});assert.equal(row.controller.error?.code,'PLAYER_CONTROL_CONTROLLER_UNAVAILABLE');
  row.sprites=await call('player.diagnostics.uploads',{sessionId:session});assert.equal(row.sprites.value?.sample.data.format,'native-player-sprite-upload-events/1');
  row.sourceClaim=await call('player.diagnostics.source',{sessionId:session,target:{format:'native-player-upload-source-target/1',source:row.samples.at(-1).sample.data.context.source,objectId:'fixture:sprite-0',componentId:'instance:sprite2d',field:'texture'}});assert.equal(row.sourceClaim.value?.format,'native-player-upload-source-verification/1');
  row.audio=await call('player.diagnostics.audio',{sessionId:session});assert.equal(row.audio.value?.version,'native-player-diagnostic-session/10');
  row.stop=await call('player.diagnostics.stop',{sessionId:session});assert.equal(row.stop.value?.state,'CLOSED');assert(row.stop.value.graceful&&!row.stop.value.forced&&row.stop.value.exitCode===0);assert(row.stop.value.closeWitness.teardownComplete);
  row.closed=await call('player.diagnostics.static-uploads',{sessionId:session});assert.equal(row.closed.error?.code,'PLAYER_DIAGNOSTIC_SESSION_CLOSED');
  const old=session;row.restart=await call('player.diagnostics.start',{version:'native-player-diagnostic-session/9'});session=row.restart.value?.sessionId;assert.equal(row.restart.value?.state,'RUNNING');assert.notEqual(old,session);
  row.oldVersion=await call('player.diagnostics.static-uploads',{sessionId:session});assert.equal(row.oldVersion.error?.code,'PLAYER_DIAGNOSTIC_VERSION');
  row.oldRenderer=await call('player.diagnostics.renderer',{sessionId:session});assert.equal(row.oldRenderer.value?.sample.data.format,'native-player-renderer-resources/3');
  row.finalStop=await call('player.diagnostics.stop',{sessionId:session});assert(row.finalStop.value?.graceful&&!row.finalStop.value.forced);
  for(const[p,h]of Object.entries(job.hashes))assert.equal(hashFile(p),h,p);
  row.status='PASS';return{liveReads:512,events:row.samples.reduce((n,s)=>n+s.sample.data.events.length,0),normalCloses:2};
 }catch(error){row.error=String(error.stack??error);throw error;}finally{if(session)await call('player.diagnostics.stop',{sessionId:session,mode:'force'});if(registry)registry.dispose();if(client)await client.close();flush();}
}})),[...inputs],()=>artifacts);
