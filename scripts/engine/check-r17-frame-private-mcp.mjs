import assert from 'node:assert/strict';
import {appendFileSync,cpSync,mkdirSync,mkdtempSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {build} from 'esbuild';
import {StudioCommandRegistry} from '../../studio/workspace/studio-command-registry.ts';
import {commandError} from '../../studio/commands/command-result.ts';
import {validatePlayerFrameUploadSnapshot} from '../../studio/contracts/native-player-frame-uploads.ts';
import {measurementClient} from './r17-measurement-mcp-client.mjs';
import {createAudio2PublicFixture} from './audio2-public-fixture.ts';
import {hashFile,readJson,runEngineGate} from './evidence.ts';
import {walk} from '../r10/architecture-inventory.ts';

const contract='docs/design/R17-PLAYER-DIAGNOSTIC-COMMANDS-v14.json';
const controllerPath='artifacts/engine-functional/r17-controller-texture-window/fixture-9tQlPk/fixture.json';
const preparedPath=process.argv[2],prepared=readJson(preparedPath);for(const[p,h]of Object.entries({...prepared.sources,...prepared.copied,...prepared.hashes}))assert.equal(hashFile(p),h,p);
const controller=readJson(controllerPath),base=resolve('artifacts/engine-functional/r17-player-diagnostic-commands-v14');
mkdirSync(base,{recursive:true});const out=mkdtempSync(join(base,'run-')),raw=join(out,'observations.json'),rows=[],journal=join(out,'operations.jsonl'),artifacts=[raw,journal];
writeFileSync(journal,'');
const ui=createAudio2PublicFixture(join(out,'authored-ui2'),'mixed');
assert.equal(ui.manifest.version,'game-project/10');assert.equal(ui.document.version,'native-ui-document/2');
const inputs=new Set([process.argv[1],contract,controllerPath,process.execPath,'target/debug/ai-game-player.exe','target/debug/game-runtime.exe','third-party/ai-game-sans-sc/AIGameSansSC.ttf',...ui.files]);
const deps=await build({entryPoints:[process.argv[1],'studio/server/engine-mcp-server.ts','studio/workspace/player-diagnostic-worker.ts'],bundle:true,platform:'node',format:'esm',packages:'external',write:false,outdir:join(out,'unused'),metafile:true,logLevel:'silent'});
for(const p of Object.keys(deps.metafile.inputs))inputs.add(p);
inputs.add(preparedPath);for(const p of Object.keys({...prepared.sources,...prepared.copied,...prepared.hashes}))inputs.add(p);
const jobs=[{id:'controller',root:controller.root},{id:'ui2',root:ui.root}].flatMap(f=>['packaged-mcp'].map(entry=>{
 const root=join(out,f.id,entry);cpSync(f.root,root,{recursive:true,filter:p=>!p.split(/[\\/]/u).includes('.aigame')});
 const hashes={};for(const p of walk(root)){hashes[p]=hashFile(p);inputs.add(p);}return{root,entry,id:f.id,hashes};
}));
const flush=()=>writeFileSync(raw,JSON.stringify(rows,null,2)+'\n');flush();
await runEngineGate('R17','r17-studio-ai-delivery/1','frame-private-mcp','ACTUAL_FRAME_UPLOAD_HOST_DELIVERY',jobs.map(job=>({id:job.id+'/'+job.entry,async run(){
 const registry=job.entry==='human-service'?new StudioCommandRegistry({projectRoot:job.root,kernelCliPath:resolve('target/debug/kernelctl.exe'),worldRuntimePath:resolve('target/debug/game-runtime.exe'),playerExecutablePath:resolve('target/debug/ai-game-player.exe'),uiFontPath:resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf')}):null;
 const wire=join(job.root,'.aigame','local','diagnostic-wire.jsonl');mkdirSync(join(job.root,'.aigame','local'),{recursive:true});
 const client=registry?null:measurementClient(job.root,wire,job.entry,prepared,{observerRequestTimeoutMs:70000,observerWireBytesPerProcess:550*3153920},join(job.root,'.aigame','local','compute'));
 if(client)artifacts.push(wire,wire+'-launch.json');
 const row={id:job.id,entry:job.entry,root:job.root,status:'FAIL',requests:[]};rows.push(row);let session;
 async function call(command,args={}){const startedMs=performance.now();let response;if(client){const reply=(await client.call(command,args)).reply.result;response=reply.isError?{error:reply.structuredContent}:{value:reply.structuredContent};}else{try{response={value:(await registry.executeAsync(command,args)).data};}catch(error){response={error:commandError(error)};}}const item={command,args,...response};row.requests.push(item);appendFileSync(journal,JSON.stringify({id:job.id,entry:job.entry,sequence:row.requests.length,startedMs,receivedMs:performance.now(),...item})+'\n');return response;}
 try{
  row.start=await call('player.diagnostics.start',{version:'native-player-diagnostic-session/14'});session=row.start.value?.sessionId;
  assert.equal(row.start.value?.state,'RUNNING',JSON.stringify(row.start));assert.equal(row.start.value.version,'native-player-diagnostic-session/14');row.samples=[];
  for(let i=0;i<512;i++){
   const r=await call('player.diagnostics.frame-uploads',{sessionId:session});assert.equal(r.value?.sample.status,'FRAME_UPLOADS_OBSERVED',JSON.stringify(r));const v=r.value,d=v.sample.data,c=d.context;validatePlayerFrameUploadSnapshot(d);
   assert.equal(v.version,'native-player-diagnostic-session/14');assert.equal(v.sessionId,session);assert.equal(v.projectRevision,row.start.value.projectRevision);assert.equal(v.sample.owner,row.start.value.playerOwner);assert.equal(v.scope,'next-render-attempt-frame-cpu-upload-calls');assert(d.complete&&d.droppedEvents===0);
   assert(c.sourceTick>=0&&c.deviceGeneration>0&&c.renderAttempt>0&&c.sourceSession.startsWith('session:'));assert.equal(c.sceneId,readJson(join(job.root,readJson(join(job.root,'scripts/runtime.json')).scene)).id);
   if(row.samples.length)assert(c.renderAttempt>row.samples.at(-1).sample.data.context.renderAttempt);
   assert(Buffer.byteLength(JSON.stringify(d))<=524288);assert(Buffer.byteLength(JSON.stringify(v))<=1048576);row.samples.push(v);await new Promise(r=>setTimeout(r,25));
  }
  const events=row.samples.flatMap(s=>s.sample.data.events);for(const category of ['camera2d-uniform','scene3d-uniform','point-light-uniform','shadow-settings'])assert(events.some(e=>e.category===category),category);
  row.textures={image:events.filter(e=>e.category==='ui-image-texture'),glyph:events.filter(e=>e.category==='ui-glyph-texture')};
  if(job.id==='ui2'){
   assert(row.textures.glyph.length>0,'ordinary UI2 changed text must yield actual glyph uploads');
   for(const e of row.textures.image){assert.equal(e.resource.id,ui.imageResource.id);assert.equal(e.resource.contentSha256,hashFile(join(job.root,ui.imageResource.projectPath)));}
   row.imageColdCoverage=row.textures.image.length?'OBSERVED_ACTUAL_CALLS':'NOT_OBSERVED_NO_FORCED_UPLOAD';
   assert(row.samples.some(s=>s.sample.data.events.every(e=>!e.category.startsWith('ui-'))),'warm retained UI should not require repeating uploads');
  }
  row.stale=await call('player.diagnostics.frame-uploads',{sessionId:'player:obsolete'});assert.equal(row.stale.error?.code,'PLAYER_DIAGNOSTIC_SESSION_STALE');
  row.extra=await call('player.diagnostics.frame-uploads',{sessionId:session,history:true});assert.equal(row.extra.error?.code,'PLAYER_DIAGNOSTIC_ARGUMENT');
  row.read=await call('player.diagnostics.read',{sessionId:session});assert.equal(row.read.value?.sample.status,'OBSERVED');
  row.renderer=await call('player.diagnostics.renderer',{sessionId:session});assert.equal(row.renderer.value?.sample.data.format,'native-player-renderer-resources/3');
  for(const [name,format]of [['controller-uploads','native-player-controller-upload-events/2'],['mesh-uploads','native-player-mesh-upload-events/1'],['static-uploads','native-player-static-upload-events/1'],['uploads','native-player-sprite-upload-events/1']]){row[name]=await call('player.diagnostics.'+name,{sessionId:session});assert.equal(row[name].value?.sample.data.format,format,JSON.stringify(row[name]));}
  row.gpu=await call('player.diagnostics.gpu',{sessionId:session});if(row.gpu.error)assert.equal(row.gpu.error.code,'PLAYER_CONTROL_GPU_FRAME_DEFERRED');else assert.equal(row.gpu.value?.sample.data.format,'native-player-gpu-observation/2');
  if(job.id==='controller'){row.compute=await call('player.diagnostics.controller-gpu',{sessionId:session});assert.equal(row.compute.value?.sample.data.format,'native-player-controller-gpu/1');}
  row.audio=await call('player.diagnostics.audio',{sessionId:session});assert.equal(row.audio.value?.version,'native-player-diagnostic-session/14');
  for(const[name,code]of [['source','PLAYER_UPLOAD_SOURCE_ARGUMENT'],['static-source','PLAYER_STATIC_UPLOAD_SOURCE_ARGUMENT'],['mesh-source','PLAYER_MESH_UPLOAD_SOURCE_ARGUMENT'],['controller-source','PLAYER_CONTROLLER_UPLOAD_SOURCE_ARGUMENT']]){row[name]=await call('player.diagnostics.'+name,{sessionId:session,target:{}});assert.equal(row[name].error?.code,code);}
  row.stop=await call('player.diagnostics.stop',{sessionId:session});assert.equal(row.stop.value?.state,'CLOSED');assert(row.stop.value.graceful&&!row.stop.value.forced&&row.stop.value.exitCode===0&&row.stop.value.closeWitness.teardownComplete);
  row.closed=await call('player.diagnostics.frame-uploads',{sessionId:session});assert.equal(row.closed.error?.code,'PLAYER_DIAGNOSTIC_SESSION_CLOSED');
  const old=session;row.restart=await call('player.diagnostics.start',{version:'native-player-diagnostic-session/13'});session=row.restart.value?.sessionId;assert.equal(row.restart.value?.state,'RUNNING');assert.notEqual(old,session);
  row.oldVersion=await call('player.diagnostics.frame-uploads',{sessionId:session});assert.equal(row.oldVersion.error?.code,'PLAYER_DIAGNOSTIC_VERSION');
  row.oldController=await call('player.diagnostics.controller-uploads',{sessionId:session});assert.equal(row.oldController.value?.sample.data.format,'native-player-controller-upload-events/2');
  row.oldOwner=await call('player.diagnostics.frame-uploads',{sessionId:old});assert.equal(row.oldOwner.error?.code,'PLAYER_DIAGNOSTIC_SESSION_STALE');
  row.finalStop=await call('player.diagnostics.stop',{sessionId:session});assert(row.finalStop.value?.graceful&&!row.finalStop.value.forced);
  for(const[p,h]of Object.entries(job.hashes))assert.equal(hashFile(p),h,p);
  row.status='PASS';return{liveReads:512,events:events.length,textureImageCalls:row.textures.image.length,textureGlyphCalls:row.textures.glyph.length,normalCloses:2};
 }catch(error){row.error=String(error.stack??error);throw error;}finally{if(session)await call('player.diagnostics.stop',{sessionId:session,mode:'force'});if(registry)registry.dispose();if(client)await client.close();flush();}
}})),[...inputs],()=>artifacts);
