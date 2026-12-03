import assert from 'node:assert/strict';
import {cpSync,mkdirSync,mkdtempSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {build} from 'esbuild';
import {PlayerDiagnosticService} from '../../studio/workspace/player-diagnostic-service.ts';
import {hashFile,readJson,runEngineGate} from './evidence.ts';
import {walk} from '../r10/architecture-inventory.ts';
const fixturePath='artifacts/engine-functional/R17/player-diagnostic-commands-v10/run-zvAHJs/result.json',report=readJson(fixturePath);
const samplePath=Object.keys(report.artifactHashes).find(p=>p.endsWith('observations.json'));assert.equal(hashFile(samplePath),report.artifactHashes[samplePath]);const row=readJson(samplePath)[0],event=row.samples.flatMap(s=>s.sample.data.events)[0];
const base=resolve('artifacts/engine-functional/r17-static-upload-source');mkdirSync(base,{recursive:true});const out=mkdtempSync(join(base,'owner-')),root=join(out,'project');cpSync(row.root,root,{recursive:true,filter:p=>!p.split(/[\\/]/u).includes('.aigame')});
const hashes=Object.fromEntries(walk(root).map(p=>[p,hashFile(p)]));
const target={format:'native-player-static-upload-source-target/1',category:event.category,resource:{path:event.resource.path,contentSha256:event.resource.contentSha256}};
const sprite={format:'native-player-upload-source-target/1',source:row.samples[0].sample.data.context.source,objectId:'fixture:sprite-0',componentId:'instance:sprite2d',field:'texture'};
const deps=await build({entryPoints:[process.argv[1],'studio/workspace/player-diagnostic-worker.ts'],bundle:true,platform:'node',format:'esm',packages:'external',write:false,outdir:join(out,'unused'),metafile:true,logLevel:'silent'});
await runEngineGate('R17','r17-studio-ai-delivery/1','static-upload-source-owner','SCOPED_REAL_HOST_LIFECYCLE',[{id:'concurrent-source-verification-closed-history-new-owner-and-dispose',async run(){
 const service=new PlayerDiagnosticService({projectRoot:root,executable:resolve('target/debug/ai-game-player.exe'),uiFontPath:resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf')});
 try{
  const first=await service.execute('player.diagnostics.start',{version:'native-player-diagnostic-session/10'});assert.equal(first.state,'RUNNING');const sessionId=first.sessionId;
  const pending=service.execute('player.diagnostics.static-source',{sessionId,target});await assert.rejects(service.execute('player.diagnostics.static-source',{sessionId,target}),{code:'PLAYER_UPLOAD_SOURCE_BUSY'});await assert.rejects(service.execute('player.diagnostics.source',{sessionId,target:sprite}),{code:'PLAYER_UPLOAD_SOURCE_BUSY'});assert.equal((await pending).format,'native-player-static-upload-source-verification/1');
  const spritePending=service.execute('player.diagnostics.source',{sessionId,target:sprite});await assert.rejects(service.execute('player.diagnostics.static-source',{sessionId,target}),{code:'PLAYER_UPLOAD_SOURCE_BUSY'});assert.equal((await spritePending).format,'native-player-upload-source-verification/1');
  const stopped=await service.execute('player.diagnostics.stop',{sessionId});assert(stopped.graceful&&!stopped.forced&&stopped.exitCode===0);
  assert.equal((await service.execute('player.diagnostics.static-source',{sessionId,target})).sessionId,sessionId);
  const late=service.execute('player.diagnostics.static-source',{sessionId,target});const checked=assert.rejects(late,{code:'PLAYER_DIAGNOSTIC_SESSION_STALE'});
  const second=await service.execute('player.diagnostics.start',{version:'native-player-diagnostic-session/10'});await checked;assert.notEqual(second.sessionId,sessionId);
  await assert.rejects(service.execute('player.diagnostics.static-source',{sessionId,target}),{code:'PLAYER_DIAGNOSTIC_SESSION_STALE'});
  const closed=await service.execute('player.diagnostics.stop',{sessionId:second.sessionId});assert(closed.graceful&&!closed.forced);
  const cancelled=service.execute('player.diagnostics.static-source',{sessionId:second.sessionId,target});const cancelledCheck=assert.rejects(cancelled,{code:'WORKSPACE_CLOSED'});service.dispose();await cancelledCheck;
  for(const[p,h]of Object.entries(hashes))assert.equal(hashFile(p),h,p);
  return{normalStarts:2,normalCloses:2,busyRejected:true,crossCommandBusyBothDirections:true,closedHistory:true,replacedOwnerDuringIo:true,disposedDuringIo:true,sourceUnchanged:true};
 }finally{const state=service.status();if(state.sessionId&&state.state!=='CLOSED')await service.execute('player.diagnostics.stop',{sessionId:state.sessionId,mode:'force'}).catch(()=>{});service.dispose();}
}}],[process.argv[1],fixturePath,samplePath,'docs/design/R17-STATIC-UPLOAD-SOURCE-v1.json','target/debug/ai-game-player.exe',...Object.keys(hashes),...Object.keys(deps.metafile.inputs)]);
