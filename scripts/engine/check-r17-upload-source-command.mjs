import assert from 'node:assert/strict';
import {cpSync,mkdirSync,mkdtempSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {build} from 'esbuild';
import {StudioCommandRegistry} from '../../studio/workspace/studio-command-registry.ts';
import {commandError} from '../../studio/commands/command-result.ts';
import {measurementClient} from './r17-measurement-mcp-client.mjs';
import {hashFile,readJson,runEngineGate} from './evidence.ts';
import {walk} from '../r10/architecture-inventory.ts';
const fixturePath='artifacts/engine-functional/r17-sprite-upload-events/lifecycle-fixture-VHJIlA/fixture.json',fixture=readJson(fixturePath);
const contract='docs/design/R17-UPLOAD-SOURCE-NAVIGATION-v1.json',base=resolve('artifacts/engine-functional/r17-upload-source-navigation');mkdirSync(base,{recursive:true});
const out=mkdtempSync(join(base,'commands-')),rows=[],raw=join(out,'observations.json'),artifacts=[raw];
const prepared=process.argv[2]?readJson(process.argv[2]):null;if(prepared)for(const[p,h]of Object.entries(prepared.hashes))assert.equal(hashFile(p),h,p);
const inputs=new Set([process.argv[1],fixturePath,contract,process.execPath,'target/debug/ai-game-player.exe','target/debug/game-runtime.exe']);
const deps=await build({entryPoints:[process.argv[1],'studio/server/engine-mcp-server.ts','studio/workspace/player-diagnostic-worker.ts'],bundle:true,platform:'node',format:'esm',packages:'external',write:false,outdir:join(out,'unused'),metafile:true,logLevel:'silent'});for(const p of Object.keys(deps.metafile.inputs))inputs.add(p);
if(prepared){inputs.add(process.argv[2]);for(const p of Object.keys(prepared.hashes))inputs.add(p);}
const jobs=fixture.packages.flatMap((f,index)=>(prepared?['packaged-mcp']:['human-service','source-mcp']).map(entry=>{const root=join(out,`sprite-${index}`,entry);cpSync(f.root,root,{recursive:true,filter:p=>!p.split(/[\\/]/u).includes('.aigame')});const hashes=Object.fromEntries(walk(root).map(p=>[p,hashFile(p)]));for(const p of Object.keys(hashes))inputs.add(p);return{root,entry,id:`sprite-${index}`,hashes};}));
const flush=()=>writeFileSync(raw,JSON.stringify(rows,null,2)+'\n');flush();
await runEngineGate('R17','r17-studio-ai-delivery/1','upload-source-command','BASELINE',jobs.map(job=>({id:job.id+'/'+job.entry,async run(){
 const registry=job.entry==='human-service'?new StudioCommandRegistry({projectRoot:job.root,kernelCliPath:resolve('target/debug/kernelctl.exe'),worldRuntimePath:resolve('target/debug/game-runtime.exe'),playerExecutablePath:resolve('target/debug/ai-game-player.exe'),uiFontPath:resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf')}):null;
 mkdirSync(join(job.root,'.aigame/local'),{recursive:true});const wire=join(job.root,'.aigame/local/source-wire.jsonl');
 const client=registry?null:measurementClient(job.root,wire,job.entry,prepared,{observerRequestTimeoutMs:70000,observerWireBytesPerProcess:16*1024*1024},join(job.root,'.aigame/local/compute'));if(client)artifacts.push(wire,wire+'-launch.json');
 const row={id:job.id,entry:job.entry,root:job.root,requests:[],status:'FAIL'};rows.push(row);let session;
 async function call(command,args={}){let response;if(client){const r=(await client.call(command,args)).reply.result;response=r.isError?{error:r.structuredContent}:{value:r.structuredContent};}else{try{response={value:(await registry.executeAsync(command,args)).data};}catch(e){response={error:commandError(e)};}}row.requests.push({command,args,...response});flush();return response;}
 try{
  row.start=await call('player.diagnostics.start',{version:'native-player-diagnostic-session/9'});session=row.start.value?.sessionId;assert.equal(row.start.value?.state,'RUNNING');
  row.reads=[];let observation,event;
  for(let i=0;i<8&&!event;i++){const r=await call('player.diagnostics.uploads',{sessionId:session});assert.equal(r.value?.sample.status,'UPLOADS_OBSERVED');row.reads.push(r.value);observation=r.value.sample.data;event=observation.events.find(e=>e.sourceDependencies.some(d=>d.field==='tint'));}
  assert(event,'An actual tint-dependent upload is required');
  const target={format:'native-player-upload-source-target/1',source:observation.context.source,objectId:event.objectId,componentId:event.componentId,field:'tint'};row.target=target;
  row.source=await call('player.diagnostics.source',{sessionId:session,target});assert.equal(row.source.value?.format,'native-player-upload-source-verification/1',JSON.stringify(row.source));assert.deepEqual(row.source.value.target,target);assert.equal(row.source.value.sourceSha256,target.source.sourceSha256);assert.equal(row.source.value.sessionId,session);
  row.stale=await call('player.diagnostics.source',{sessionId:'player:obsolete',target});assert.equal(row.stale.error?.code,'PLAYER_DIAGNOSTIC_SESSION_STALE');
  const p=join(job.root,target.source.path),before=await import('node:fs').then(fs=>fs.readFileSync(p));
  try{writeFileSync(p,Buffer.concat([before,Buffer.from(' \n')]));row.changed=await call('player.diagnostics.source',{sessionId:session,target});assert.equal(row.changed.error?.code,'PLAYER_UPLOAD_SOURCE_STALE');}finally{writeFileSync(p,before);}
  row.stop=await call('player.diagnostics.stop',{sessionId:session});assert(row.stop.value?.graceful&&!row.stop.value.forced);
  row.closedSource=await call('player.diagnostics.source',{sessionId:session,target});assert.equal(row.closedSource.value?.format,'native-player-upload-source-verification/1');
  for(const[p,h]of Object.entries(job.hashes))assert.equal(hashFile(p),h,p);row.status='PASS';return{actualSourceVerified:true,changedSourceRejected:true,closedHistoryVerified:true};
 }catch(e){row.error=String(e.stack??e);throw e;}finally{if(session)await call('player.diagnostics.stop',{sessionId:session,mode:'force'});if(registry)registry.dispose();if(client)await client.close();flush();}
}})),[...inputs],()=>artifacts);
