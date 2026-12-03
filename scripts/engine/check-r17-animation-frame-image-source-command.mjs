import assert from 'node:assert/strict';
import {appendFileSync,readFileSync,cpSync,mkdirSync,mkdtempSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {build} from 'esbuild';
import {StudioCommandRegistry} from '../../studio/workspace/studio-command-registry.ts';
import {commandError} from '../../studio/commands/command-result.ts';
import {validatePlayerFrameUploadSnapshotV2} from '../../studio/contracts/native-player-frame-uploads.ts';
import {measurementClient} from './r17-measurement-mcp-client.mjs';
import {createAudio2PublicFixture} from './audio2-public-fixture.ts';
import {hashFile,readJson,runEngineGate} from './evidence.ts';
import {walk} from '../r10/architecture-inventory.ts';

const contract='docs/design/R17-PLAYER-DIAGNOSTIC-COMMANDS-v15.json';
const controllerPath='artifacts/engine-functional/r17-controller-texture-window/fixture-9tQlPk/fixture.json';
const preparedPath=process.argv[2],prepared=preparedPath?readJson(preparedPath):null;if(prepared)for(const[p,h]of Object.entries({...prepared.sources,...prepared.copied,...prepared.hashes}))assert.equal(hashFile(p),h,p);
const base=resolve('artifacts/engine-functional/r17-player-diagnostic-commands-v15');
mkdirSync(base,{recursive:true});const out=mkdtempSync(join(base,'run-')),raw=join(out,'observations.json'),rows=[],journal=join(out,'operations.jsonl'),artifacts=[raw,journal];
writeFileSync(journal,'');
const ui=createAudio2PublicFixture(join(out,'authored-ui2'),'mixed');
assert.equal(ui.manifest.version,'game-project/10');assert.equal(ui.document.version,'native-ui-document/2');
const inputs=new Set([process.argv[1],contract,controllerPath,process.execPath,'target/debug/ai-game-player.exe','target/debug/game-runtime.exe','third-party/ai-game-sans-sc/AIGameSansSC.ttf',...ui.files]);
const deps=await build({entryPoints:[process.argv[1],'studio/server/engine-mcp-server.ts','studio/workspace/player-diagnostic-worker.ts'],bundle:true,platform:'node',format:'esm',packages:'external',write:false,outdir:join(out,'unused'),metafile:true,logLevel:'silent'});
for(const p of Object.keys(deps.metafile.inputs))inputs.add(p);
if(prepared){inputs.add(preparedPath);for(const p of Object.keys({...prepared.sources,...prepared.copied,...prepared.hashes}))inputs.add(p);}
const jobs=[{id:'ui2',root:ui.root}].flatMap(f=>(prepared?['packaged-mcp']:['human-service','source-mcp']).map(entry=>{
 const root=join(out,f.id,entry);cpSync(f.root,root,{recursive:true,filter:p=>!p.split(/[\\/]/u).includes('.aigame')});
 const hashes={};for(const p of walk(root)){hashes[p]=hashFile(p);inputs.add(p);}return{root,entry,id:f.id,hashes};
}));
const flush=()=>writeFileSync(raw,JSON.stringify(rows,null,2)+'\n');flush();
await runEngineGate('R17','r17-studio-ai-delivery/1','animation-frame-image-source-command','ACTUAL_CURRENT_IMAGE_SOURCE_DELIVERY',jobs.map(job=>({id:job.id+'/'+job.entry,async run(){
 const registry=job.entry==='human-service'?new StudioCommandRegistry({projectRoot:job.root,kernelCliPath:resolve('target/debug/kernelctl.exe'),worldRuntimePath:resolve('target/debug/game-runtime.exe'),playerExecutablePath:resolve('target/debug/ai-game-player.exe'),uiFontPath:resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf')}):null;
 const wire=join(job.root,'.aigame','local','diagnostic-wire.jsonl');mkdirSync(join(job.root,'.aigame','local'),{recursive:true});
 const client=registry?null:measurementClient(job.root,wire,job.entry,prepared,{observerRequestTimeoutMs:70000,observerWireBytesPerProcess:550*3153920},join(job.root,'.aigame','local','compute'));
 if(client)artifacts.push(wire,wire+'-launch.json');
 const row={id:job.id,entry:job.entry,root:job.root,status:'FAIL',requests:[]};rows.push(row);let session;
 async function call(command,args={}){const startedMs=performance.now();let response;if(client){const reply=(await client.call(command,args)).reply.result;response=reply.isError?{error:reply.structuredContent}:{value:reply.structuredContent};}else{try{response={value:(await registry.executeAsync(command,args)).data};}catch(error){response={error:commandError(error)};}}const item={command,args,...response};row.requests.push(item);appendFileSync(journal,JSON.stringify({id:job.id,entry:job.entry,sequence:row.requests.length,startedMs,receivedMs:performance.now(),...item})+'\n');return response;}
 try{
  row.start=await call('player.diagnostics.start',{version:'native-player-diagnostic-session/15'});session=row.start.value?.sessionId;assert.equal(row.start.value?.state,'RUNNING',JSON.stringify(row.start));row.samples=[];
  let event;
  for(let i=0;i<512;i++){
   const r=await call('player.diagnostics.frame-uploads',{sessionId:session});assert.equal(r.value?.sample.status,'FRAME_UPLOADS_OBSERVED',JSON.stringify(r));validatePlayerFrameUploadSnapshotV2(r.value.sample.data);row.samples.push(r.value);event=r.value.sample.data.events.find(e=>e.category==='ui-image-texture'&&e.resource.kind==='image');if(event)break;await new Promise(r=>setTimeout(r,25));
  }
  assert(event,'Actual UI2 image upload not captured');
  const target={format:'native-player-frame-image-source-target/1',role:'image',resource:{id:event.resource.id,contentSha256:event.resource.contentSha256}};row.target=target;
  const manifestPath=join(job.root,'scripts/runtime.json'),manifestBytes=readFileSync(manifestPath),manifest=JSON.parse(manifestBytes),catalogPath=join(job.root,manifest.resource_catalog),catalogBytes=readFileSync(catalogPath),catalog=JSON.parse(catalogBytes),entry=catalog.resources.find(r=>r.id===target.resource.id),imagePath=join(job.root,entry.projectPath),imageBytes=readFileSync(imagePath);
  row.source=await call('player.diagnostics.frame-source',{sessionId:session,target});assert.equal(row.source.value?.format,'native-player-frame-image-source-verification/1',JSON.stringify(row.source));assert.equal(row.source.value.sessionId,session);assert.equal(row.source.value.resolved.path,entry.projectPath);assert.equal(row.source.value.resolved.contentSha256,hashFile(imagePath));assert.equal(row.source.value.bytes,imageBytes.length);assert.deepEqual(row.source.value.mapping,{manifestSha256:hashFile(manifestPath),catalog:{path:manifest.resource_catalog,sha256:hashFile(catalogPath)}});
  try{writeFileSync(imagePath,Buffer.concat([imageBytes,Buffer.from('x')]));row.changedImage=await call('player.diagnostics.frame-source',{sessionId:session,target});assert.equal(row.changedImage.error?.code,'PLAYER_FRAME_IMAGE_SOURCE_STALE');}finally{writeFileSync(imagePath,imageBytes);}
  try{const c=structuredClone(catalog);c.resources.find(r=>r.id===target.resource.id).kind='mesh';writeFileSync(catalogPath,JSON.stringify(c));row.changedCatalog=await call('player.diagnostics.frame-source',{sessionId:session,target});assert.equal(row.changedCatalog.error?.code,'PLAYER_FRAME_IMAGE_SOURCE_MEMBERSHIP');}finally{writeFileSync(catalogPath,catalogBytes);}
  try{writeFileSync(manifestPath,JSON.stringify({...manifest,version:'game-project/9'}));row.changedManifest=await call('player.diagnostics.frame-source',{sessionId:session,target});assert.equal(row.changedManifest.error?.code,'PLAYER_FRAME_IMAGE_SOURCE_MEMBERSHIP');}finally{writeFileSync(manifestPath,manifestBytes);}
  row.stale=await call('player.diagnostics.frame-source',{sessionId:'player:obsolete',target});assert.equal(row.stale.error?.code,'PLAYER_DIAGNOSTIC_SESSION_STALE');
  row.extra=await call('player.diagnostics.frame-source',{sessionId:session,target,history:true});assert.equal(row.extra.error?.code,'PLAYER_DIAGNOSTIC_ARGUMENT');
  row.invalidTarget=await call('player.diagnostics.frame-source',{sessionId:session,target:{...target,role:'font'}});assert.equal(row.invalidTarget.error?.code,'PLAYER_FRAME_IMAGE_SOURCE_ARGUMENT');
  row.stop=await call('player.diagnostics.stop',{sessionId:session});assert.equal(row.stop.value?.state,'CLOSED');assert(row.stop.value.graceful&&!row.stop.value.forced&&row.stop.value.exitCode===0&&row.stop.value.closeWitness.teardownComplete);
  row.closedSource=await call('player.diagnostics.frame-source',{sessionId:session,target});assert.deepEqual(row.closedSource.value,row.source.value);
  try{writeFileSync(imagePath,Buffer.concat([imageBytes,Buffer.from('x')]));row.closedChangedImage=await call('player.diagnostics.frame-source',{sessionId:session,target});assert.equal(row.closedChangedImage.error?.code,'PLAYER_FRAME_IMAGE_SOURCE_STALE');}finally{writeFileSync(imagePath,imageBytes);}
  const old=session;row.restart=await call('player.diagnostics.start',{version:'native-player-diagnostic-session/13'});session=row.restart.value?.sessionId;assert.equal(row.restart.value?.state,'RUNNING');assert.notEqual(old,session);
  row.oldVersion=await call('player.diagnostics.frame-source',{sessionId:session,target});assert.equal(row.oldVersion.error?.code,'PLAYER_DIAGNOSTIC_VERSION');
  row.oldOwner=await call('player.diagnostics.frame-source',{sessionId:old,target});assert.equal(row.oldOwner.error?.code,'PLAYER_DIAGNOSTIC_SESSION_STALE');
  row.finalStop=await call('player.diagnostics.stop',{sessionId:session});assert(row.finalStop.value?.graceful&&!row.finalStop.value.forced);
  for(const[p,h]of Object.entries(job.hashes))assert.equal(hashFile(p),h,p);
  row.status='PASS';return{liveReads:row.samples.length,actualImage:target.resource,normalCloses:2,runningAndClosedSource:true,sourceChangeRejections:4};

 }catch(error){row.error=String(error.stack??error);throw error;}finally{if(session)await call('player.diagnostics.stop',{sessionId:session,mode:'force'});if(registry)registry.dispose();if(client)await client.close();flush();}
}})),[...inputs],()=>artifacts);
