import assert from 'node:assert/strict';
import {appendFileSync,readFileSync,cpSync,mkdirSync,mkdtempSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {build} from 'esbuild';
import {StudioCommandRegistry} from '../../studio/workspace/studio-command-registry.ts';
import {commandError} from '../../studio/commands/command-result.ts';
import {validatePlayerFrameUploadSnapshotV2} from '../../studio/contracts/native-player-frame-uploads.ts';
import {measurementClient} from './r17-measurement-mcp-client.mjs';
import {animationSourceFixture} from './r17-animation-source-fixture.mjs';
import {hashFile,readJson,runEngineGate} from './evidence.ts';
import {walk} from '../r10/architecture-inventory.ts';

const contract='docs/design/R17-ANIMATION-UPLOAD-SOURCE-v1.json';
const preparedPath=process.argv[2],prepared=preparedPath?readJson(preparedPath):null;if(prepared)for(const[p,h]of Object.entries({...prepared.sources,...prepared.copied,...prepared.hashes}))assert.equal(hashFile(p),h,p);
const base=resolve('artifacts/engine-functional/r17-animation-upload-source');
mkdirSync(base,{recursive:true});const out=mkdtempSync(join(base,'run-')),raw=join(out,'observations.json'),rows=[],journal=join(out,'operations.jsonl'),artifacts=[raw,journal];
writeFileSync(journal,'');
const fixture=animationSourceFixture('command-fixture');
const inputs=new Set([process.argv[1],contract,process.execPath,'target/debug/ai-game-player.exe','target/debug/game-runtime.exe','third-party/ai-game-sans-sc/AIGameSansSC.ttf',...fixture.inputs]);
const deps=await build({entryPoints:[process.argv[1],'studio/server/engine-mcp-server.ts','studio/workspace/player-diagnostic-worker.ts'],bundle:true,platform:'node',format:'esm',packages:'external',write:false,outdir:join(out,'unused'),metafile:true,logLevel:'silent'});
for(const p of Object.keys(deps.metafile.inputs))inputs.add(p);
if(prepared){inputs.add(preparedPath);for(const p of Object.keys({...prepared.sources,...prepared.copied,...prepared.hashes}))inputs.add(p);}
const jobs=[{id:'animation',root:fixture.root}].flatMap(f=>(prepared?['packaged-mcp']:['human-service','source-mcp']).map(entry=>{
 const root=join(out,f.id,entry);cpSync(f.root,root,{recursive:true,filter:p=>!p.split(/[\\/]/u).includes('.aigame')});
 const hashes={};for(const p of walk(root)){hashes[p]=hashFile(p);inputs.add(p);}return{root,entry,id:f.id,hashes};
}));
const flush=()=>writeFileSync(raw,JSON.stringify(rows,null,2)+'\n');flush();
await runEngineGate('R17','r17-studio-ai-delivery/1','animation-source-command','ACTUAL_CURRENT_ANIMATION_SOURCE_DELIVERY',jobs.map(job=>({id:job.id+'/'+job.entry,async run(){
 const registry=job.entry==='human-service'?new StudioCommandRegistry({projectRoot:job.root,kernelCliPath:resolve('target/debug/kernelctl.exe'),worldRuntimePath:resolve('target/debug/game-runtime.exe'),playerExecutablePath:resolve('target/debug/ai-game-player.exe'),uiFontPath:resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf')}):null;
 const wire=join(job.root,'.aigame','local','diagnostic-wire.jsonl');mkdirSync(join(job.root,'.aigame','local'),{recursive:true});
 const client=registry?null:measurementClient(job.root,wire,job.entry,prepared,{observerRequestTimeoutMs:70000,observerWireBytesPerProcess:550*3153920},join(job.root,'.aigame','local','compute'));
 if(client)artifacts.push(wire,wire+'-launch.json');
 const row={id:job.id,entry:job.entry,root:job.root,status:'FAIL',requests:[]};rows.push(row);let session;
 async function call(command,args={}){const startedMs=performance.now();let response;if(client){const reply=(await client.call(command,args)).reply.result;response=reply.isError?{error:reply.structuredContent}:{value:reply.structuredContent};}else{try{response={value:(await registry.executeAsync(command,args)).data};}catch(error){response={error:commandError(error)};}}const item={command,args,...response};row.requests.push(item);appendFileSync(journal,JSON.stringify({id:job.id,entry:job.entry,sequence:row.requests.length,startedMs,receivedMs:performance.now(),...item})+'\n');return response;}
 try{
  row.start=await call('player.diagnostics.start',{version:'native-player-diagnostic-session/15'});session=row.start.value?.sessionId;assert.equal(row.start.value?.state,'RUNNING',JSON.stringify(row.start));row.samples=[];
  let events;
  for(let i=0;i<512;i++){
   const r=await call('player.diagnostics.frame-uploads',{sessionId:session});assert.equal(r.value?.sample.status,'FRAME_UPLOADS_OBSERVED',JSON.stringify(r));validatePlayerFrameUploadSnapshotV2(r.value.sample.data);row.samples.push(r.value);events=r.value.sample.data.events.filter(e=>e.category.startsWith('animation-')&&e.resource.kind==='animation-derived');if(events.length)break;await new Promise(r=>setTimeout(r,25));
  }
  assert(events.length,'Actual selected animation upload not captured');row.events=events;
  const resources=[...new Map(events.map(e=>[e.resource.skinId,e.resource])).values()];row.receipts=[];
  for(const resource of resources)for(const role of ['animation','mesh']){
   const {animationId,skinId,meshId,sourceSha256,meshSha256}=resource,target={format:'native-player-animation-upload-source-target/1',role,resource:{animationId,skinId,meshId,sourceSha256,meshSha256}};
   const response=await call('player.diagnostics.animation-source',{sessionId:session,target}),v=response.value;assert.equal(v?.format,'native-player-animation-upload-source-verification/1',JSON.stringify(response));assert.equal(v.sessionId,session);assert.deepEqual(v.target,target);assert.equal(v.inputs.animation.sha256,sourceSha256);assert.equal(v.inputs.mesh.sha256,meshSha256);for(const input of Object.values(v.inputs))assert.equal(hashFile(join(job.root,input.path)),input.sha256);assert.equal(hashFile(join(job.root,v.resolved.path)),v.resolved.contentSha256);assert.equal(readFileSync(join(job.root,v.resolved.path)).length,v.bytes);row.receipts.push(v);
  }
  const receipt=row.receipts[0],target=receipt.target;row.target=target;
  const files={manifest:join(job.root,'scripts/runtime.json'),skins:join(job.root,receipt.mapping.skins.path),catalog:join(job.root,receipt.mapping.catalog.path),animation:join(job.root,receipt.inputs.animation.path),mesh:join(job.root,receipt.inputs.mesh.path)};
  row.rejections=[];
  for(const field of ['animation','mesh'])for(const role of ['animation','mesh']){const p=files[field],before=readFileSync(p);try{writeFileSync(p,Buffer.concat([before,Buffer.from(' ')]));const response=await call('player.diagnostics.animation-source',{sessionId:session,target:{...target,role}});assert.equal(response.error?.code,'PLAYER_ANIMATION_UPLOAD_SOURCE_STALE');row.rejections.push({field,role,...response});}finally{writeFileSync(p,before);}}
  for(const field of ['manifest','skins','catalog']){const p=files[field],before=readFileSync(p),d=JSON.parse(before);if(field==='manifest')d.version='game-project/9';else if(field==='skins')d.bindings=[];else d.resources=[];try{writeFileSync(p,JSON.stringify(d));const response=await call('player.diagnostics.animation-source',{sessionId:session,target});assert.equal(response.error?.code,'PLAYER_ANIMATION_UPLOAD_SOURCE_MEMBERSHIP');row.rejections.push({field,...response});}finally{writeFileSync(p,before);}}
  row.stale=await call('player.diagnostics.animation-source',{sessionId:'player:obsolete',target});assert.equal(row.stale.error?.code,'PLAYER_DIAGNOSTIC_SESSION_STALE');
  row.extra=await call('player.diagnostics.animation-source',{sessionId:session,target,history:true});assert.equal(row.extra.error?.code,'PLAYER_DIAGNOSTIC_ARGUMENT');
  row.invalidTarget=await call('player.diagnostics.animation-source',{sessionId:session,target:{...target,role:'font'}});assert(row.invalidTarget.error);assert(['PLAYER_ANIMATION_UPLOAD_SOURCE_ARGUMENT','COMMAND_ARGUMENT_INVALID'].includes(row.invalidTarget.error.code),JSON.stringify(row.invalidTarget));
  row.stop=await call('player.diagnostics.stop',{sessionId:session});assert(row.stop.value?.graceful&&!row.stop.value.forced&&row.stop.value.exitCode===0&&row.stop.value.closeWitness.teardownComplete);
  row.closedReceipts=[];for(const v of row.receipts){const result=await call('player.diagnostics.animation-source',{sessionId:session,target:v.target});assert.deepEqual(result.value,v);row.closedReceipts.push(result.value);}
  const before=readFileSync(files.mesh);try{writeFileSync(files.mesh,Buffer.concat([before,Buffer.from(' ')]));row.closedChangedMesh=await call('player.diagnostics.animation-source',{sessionId:session,target});assert.equal(row.closedChangedMesh.error?.code,'PLAYER_ANIMATION_UPLOAD_SOURCE_STALE');}finally{writeFileSync(files.mesh,before);}
  const old=session;row.restart=await call('player.diagnostics.start',{version:'native-player-diagnostic-session/14'});session=row.restart.value?.sessionId;assert.equal(row.restart.value?.state,'RUNNING');assert.notEqual(old,session);
  row.oldVersion=await call('player.diagnostics.animation-source',{sessionId:session,target});assert.equal(row.oldVersion.error?.code,'PLAYER_DIAGNOSTIC_VERSION');
  row.oldOwner=await call('player.diagnostics.animation-source',{sessionId:old,target});assert.equal(row.oldOwner.error?.code,'PLAYER_DIAGNOSTIC_SESSION_STALE');
  row.finalStop=await call('player.diagnostics.stop',{sessionId:session});assert(row.finalStop.value?.graceful&&!row.finalStop.value.forced&&row.finalStop.value.exitCode===0&&row.finalStop.value.closeWitness.teardownComplete);
  for(const[p,h]of Object.entries(job.hashes))assert.equal(hashFile(p),h,p);
  row.status='PASS';return{liveReads:row.samples.length,actualDerivedEvents:events.length,distinctSkins:resources.length,verifiedReceipts:row.receipts.length+row.closedReceipts.length,normalCloses:2,sourceChangeRejections:8};

 }catch(error){row.error=String(error.stack??error);throw error;}finally{if(session)await call('player.diagnostics.stop',{sessionId:session,mode:'force'});if(registry)registry.dispose();if(client)await client.close();flush();}
}})),[...inputs],()=>artifacts);
