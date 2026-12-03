import assert from 'node:assert/strict';
import {appendFileSync,readFileSync,cpSync,mkdirSync,mkdtempSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {build} from 'esbuild';
import {StudioCommandRegistry} from '../../studio/workspace/studio-command-registry.ts';
import {commandError} from '../../studio/commands/command-result.ts';
import {validatePlayerStaticUploadSnapshot} from '../../studio/contracts/native-player-static-uploads.ts';
import {measurementClient} from './r17-measurement-mcp-client.mjs';
import {animationSourceFixture} from './r17-animation-source-fixture.mjs';
import {hashFile,readJson,runEngineGate} from './evidence.ts';
import {walk} from '../r10/architecture-inventory.ts';

const contract='docs/design/R17-ANIMATION-STATIC-DELIVERY-v1.json';
const preparedPath=process.argv[2],prepared=preparedPath?readJson(preparedPath):null;if(prepared)for(const[p,h]of Object.entries({...prepared.sources,...prepared.copied,...prepared.hashes}))assert.equal(hashFile(p),h,p);
const base=resolve('artifacts/engine-functional/r17-animation-static-delivery');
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
await runEngineGate('R17','r17-studio-ai-delivery/1','animation-static-command','ACTUAL_CURRENT_ANIMATION_STATIC_DELIVERY',jobs.map(job=>({id:job.id+'/'+job.entry,async run(){
 const registry=job.entry==='human-service'?new StudioCommandRegistry({projectRoot:job.root,kernelCliPath:resolve('target/debug/kernelctl.exe'),worldRuntimePath:resolve('target/debug/game-runtime.exe'),playerExecutablePath:resolve('target/debug/ai-game-player.exe'),uiFontPath:resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf')}):null;
 const wire=join(job.root,'.aigame','local','diagnostic-wire.jsonl');mkdirSync(join(job.root,'.aigame','local'),{recursive:true});
 const client=registry?null:measurementClient(job.root,wire,job.entry,prepared,{observerRequestTimeoutMs:70000,observerWireBytesPerProcess:550*3153920},join(job.root,'.aigame','local','compute'));
 if(client)artifacts.push(wire,wire+'-launch.json');
 const row={id:job.id,entry:job.entry,root:job.root,status:'FAIL',requests:[]};rows.push(row);let session;
 async function call(command,args={}){const startedMs=performance.now();let response;if(client){const reply=(await client.call(command,args)).reply.result;response=reply.isError?{error:reply.structuredContent}:{value:reply.structuredContent};}else{try{response={value:(await registry.executeAsync(command,args)).data};}catch(error){response={error:commandError(error)};}}const item={command,args,...response};row.requests.push(item);appendFileSync(journal,JSON.stringify({id:job.id,entry:job.entry,sequence:row.requests.length,startedMs,receivedMs:performance.now(),...item})+'\n');return response;}
 try{
  row.start=await call('player.diagnostics.start',{version:'native-player-diagnostic-session/15'});session=row.start.value?.sessionId;assert.equal(row.start.value?.state,'RUNNING',JSON.stringify(row.start));row.samples=[];
  let events;
  for(let i=0;i<64;i++){
   const r=await call('player.diagnostics.static-uploads',{sessionId:session});assert.equal(r.value?.sample.status,'STATIC_UPLOADS_OBSERVED',JSON.stringify(r));validatePlayerStaticUploadSnapshot(r.value.sample.data);row.samples.push(r.value);events=r.value.sample.data.events.filter(e=>e.resource.path?.startsWith('assets/r15-part-'));if(events.length)break;await new Promise(r=>setTimeout(r,25));
  }
  assert.equal(events.length,8,'Expected four real cold immutable prototypes');row.events=events;
  const nativeSource=readJson(join(job.root,'animations/source.animation.json'));
  const catalog=readJson(join(job.root,readJson(join(job.root,'scripts/runtime.json')).resource_catalog));
  const meshIds=new Set(nativeSource.skins.map(s=>s.meshResourceId)),meshes=catalog.resources.filter(r=>meshIds.has(r.id));assert.equal(meshes.length,4);
  assert.equal(events.reduce((sum,e)=>sum+e.payloadBytes,0),92224);
  row.receipts=[];
  for(const event of events){
   const resource=event.resource;assert.equal(resource.unavailable,null);assert.equal(hashFile(join(job.root,resource.path)),resource.contentSha256);
   assert(meshes.some(m=>m.projectPath===resource.path&&m.sourceHash===resource.contentSha256));
   assert(['static-mesh-vertices','static-mesh-material-settings'].includes(event.category));
   assert.equal(event.operation,'buffer-initialize');assert.equal(event.texture,null);if(event.category==='static-mesh-material-settings')assert.equal(event.payloadBytes,16);
   const target={format:'native-player-static-upload-source-target/1',category:event.category,resource:{path:resource.path,contentSha256:resource.contentSha256}};
   const response=await call('player.diagnostics.static-source',{sessionId:session,target}),v=response.value;
   assert.equal(v?.format,'native-player-static-upload-source-verification/1',JSON.stringify(response));assert.equal(v.sessionId,session);assert.deepEqual(v.target,target);assert.equal(v.contentSha256,resource.contentSha256);assert.equal(v.bytes,readFileSync(join(job.root,resource.path)).length);assert.equal(v.assetKind,'mesh');assert.equal(v.scope,'CURRENT_RESOURCE_BYTES_NOT_EVENT_AUTHENTICATION_OR_REFERRER_PROOF');row.receipts.push(v);
  }
  assert.equal(new Set(events.map(e=>e.resource.path)).size,4);
  row.rejections=[];
  for(const receipt of row.receipts){const p=join(job.root,receipt.target.resource.path),before=readFileSync(p);try{writeFileSync(p,Buffer.concat([before,Buffer.from(' ')]));const response=await call('player.diagnostics.static-source',{sessionId:session,target:receipt.target});assert.equal(response.error?.code,'PLAYER_STATIC_UPLOAD_SOURCE_STALE');row.rejections.push(response);}finally{writeFileSync(p,before);}}
  const target=row.receipts[0].target;
  row.stale=await call('player.diagnostics.static-source',{sessionId:'player:obsolete',target});assert.equal(row.stale.error?.code,'PLAYER_DIAGNOSTIC_SESSION_STALE');
  row.inheritedFrame=await call('player.diagnostics.frame-uploads',{sessionId:session});assert.equal(row.inheritedFrame.value?.sample.data.format,'native-player-frame-upload-events/2');
  row.stop=await call('player.diagnostics.stop',{sessionId:session});assert(row.stop.value?.graceful&&!row.stop.value.forced&&row.stop.value.exitCode===0&&row.stop.value.closeWitness.teardownComplete);
  row.closedReceipts=[];for(const v of row.receipts){const result=await call('player.diagnostics.static-source',{sessionId:session,target:v.target});assert.deepEqual(result.value,v);row.closedReceipts.push(result.value);}
  const p=join(job.root,target.resource.path),before=readFileSync(p);try{writeFileSync(p,Buffer.concat([before,Buffer.from(' ')]));row.closedChanged=await call('player.diagnostics.static-source',{sessionId:session,target});assert.equal(row.closedChanged.error?.code,'PLAYER_STATIC_UPLOAD_SOURCE_STALE');}finally{writeFileSync(p,before);}
  const old=session;row.restart=await call('player.diagnostics.start',{version:'native-player-diagnostic-session/9'});session=row.restart.value?.sessionId;assert.equal(row.restart.value?.state,'RUNNING');assert.notEqual(old,session);
  row.oldVersion=await call('player.diagnostics.static-source',{sessionId:session,target});assert.equal(row.oldVersion.error?.code,'PLAYER_DIAGNOSTIC_VERSION');
  row.oldOwner=await call('player.diagnostics.static-source',{sessionId:old,target});assert.equal(row.oldOwner.error?.code,'PLAYER_DIAGNOSTIC_SESSION_STALE');
  row.finalStop=await call('player.diagnostics.stop',{sessionId:session});assert(row.finalStop.value?.graceful&&!row.finalStop.value.forced&&row.finalStop.value.exitCode===0&&row.finalStop.value.closeWitness.teardownComplete);
  for(const[p,h]of Object.entries(job.hashes))assert.equal(hashFile(p),h,p);
  row.status='PASS';return{liveReads:row.samples.length,actualStaticEvents:events.length,distinctMeshes:meshes.length,verifiedReceipts:row.receipts.length+row.closedReceipts.length,normalCloses:2,sourceChangeRejections:9};

 }catch(error){row.error=String(error.stack??error);throw error;}finally{if(session)await call('player.diagnostics.stop',{sessionId:session,mode:'force'});if(registry)registry.dispose();if(client)await client.close();flush();}
}})),[...inputs],()=>artifacts);
