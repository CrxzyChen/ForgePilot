import assert from 'node:assert/strict';
import {cpSync,mkdirSync,mkdtempSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {build} from 'esbuild';
import {PlayerDiagnosticService} from '../../studio/workspace/player-diagnostic-service.ts';
import {hashFile,readJson,runEngineGate} from './evidence.ts';
import {walk} from '../r10/architecture-inventory.ts';
const fixturePath='artifacts/engine-functional/r17-controller-upload-events/fixture-3s39lc/fixture.json',f=readJson(fixturePath);
const base=resolve('artifacts/engine-functional/r17-controller-upload-source');mkdirSync(base,{recursive:true});const out=mkdtempSync(join(base,'owner-')),root=join(out,'project');cpSync(f.root,root,{recursive:true,filter:p=>!p.split(/[\\/]/u).includes('.aigame')});
const hashes=Object.fromEntries(walk(root).map(p=>[p,hashFile(p)]));
const resource={path:'assets/r15-part-0.glb',contentSha256:hashFile(join(root,'assets/r15-part-0.glb'))};
const target={format:'native-player-controller-upload-source-target/1',role:'controller',resource:{path:'animations/controllers.json',contentSha256:hashFile(join(root,'animations/controllers.json'))}};
const mesh={format:'native-player-mesh-upload-source-target/1',kind:'resource',role:'mesh',resource};
const staticClaim={format:'native-player-static-upload-source-target/1',category:'static-mesh-vertices',resource};
const manifest=readJson(join(root,'scripts/runtime.json')),scene=readJson(join(root,manifest.scene)),object=scene.objects.find(o=>o.components.length);
const sprite={format:'native-player-upload-source-target/1',source:{format:'native-scene-source-address/1',selection:null,sceneId:scene.id,path:manifest.scene,sourceSha256:hashFile(join(root,manifest.scene)),sourceRevision:'a'.repeat(64)},objectId:object.id,componentId:object.components[0].id,field:null};
const deps=await build({entryPoints:[process.argv[1],'studio/workspace/player-diagnostic-worker.ts'],bundle:true,platform:'node',format:'esm',packages:'external',write:false,outdir:join(out,'unused'),metafile:true,logLevel:'silent'});
await runEngineGate('R17','r17-studio-ai-delivery/1','controller-upload-source-owner','SCOPED_REAL_HOST_LIFECYCLE',[{id:'shared-source-slot-closed-history-owner-replacement-and-dispose',async run(){
 const service=new PlayerDiagnosticService({projectRoot:root,executable:resolve('target/debug/ai-game-player.exe'),uiFontPath:resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf')});
 try{
  const first=await service.execute('player.diagnostics.start',{version:'native-player-diagnostic-session/12'});assert.equal(first.state,'RUNNING');const sessionId=first.sessionId;
  const pending=service.execute('player.diagnostics.controller-source',{sessionId,target});
  for(const {command,target:t} of [{command:'controller-source',target},{command:'mesh-source',target:mesh},{command:'static-source',target:staticClaim},{command:'source',target:sprite}]){assert(typeof command==='string');await assert.rejects(service.execute('player.diagnostics.'+command,{sessionId,target:t}),{code:'PLAYER_UPLOAD_SOURCE_BUSY'});}
  assert.equal((await pending).format,'native-player-controller-upload-source-verification/1');
  for(const{command,target:t}of [{command:'mesh-source',target:mesh},{command:'static-source',target:staticClaim},{command:'source',target:sprite}]){
   assert(typeof command==='string');
   const inherited=service.execute('player.diagnostics.'+command,{sessionId,target:t});const result=command==='source'?assert.rejects(inherited,{code:'PLAYER_UPLOAD_SOURCE_MEMBERSHIP'}):inherited;
   await assert.rejects(service.execute('player.diagnostics.controller-source',{sessionId,target}),{code:'PLAYER_UPLOAD_SOURCE_BUSY'});await result;
  }
  const stopped=await service.execute('player.diagnostics.stop',{sessionId});assert(stopped.graceful&&!stopped.forced&&stopped.exitCode===0&&stopped.closeWitness.teardownComplete);
  assert.equal((await service.execute('player.diagnostics.controller-source',{sessionId,target})).sessionId,sessionId);
  const late=service.execute('player.diagnostics.controller-source',{sessionId,target}),checked=assert.rejects(late,{code:'PLAYER_DIAGNOSTIC_SESSION_STALE'});
  const second=await service.execute('player.diagnostics.start',{version:'native-player-diagnostic-session/12'});await checked;assert.notEqual(second.sessionId,sessionId);
  await assert.rejects(service.execute('player.diagnostics.controller-source',{sessionId,target}),{code:'PLAYER_DIAGNOSTIC_SESSION_STALE'});
  const closed=await service.execute('player.diagnostics.stop',{sessionId:second.sessionId});assert(closed.graceful&&!closed.forced&&closed.exitCode===0&&closed.closeWitness.teardownComplete);
  const disposed=service.execute('player.diagnostics.controller-source',{sessionId:second.sessionId,target});const check=assert.rejects(disposed,{code:'WORKSPACE_CLOSED'});service.dispose();await check;
  for(const[p,h]of Object.entries(hashes))assert.equal(hashFile(p),h,p);
  return{normalStarts:2,normalCloses:2,sourceFamilies:4,crossBusyRejections:7,closedHistory:true,replacedOwnerDuringIo:true,disposedDuringIo:true,sourceUnchanged:true};
 }finally{const state=service.status();if(state.sessionId&&state.state!=='CLOSED')await service.execute('player.diagnostics.stop',{sessionId:state.sessionId}).catch(()=>{});service.dispose();}
}}],[process.argv[1],fixturePath,'docs/design/R17-CONTROLLER-UPLOAD-SOURCE-v1.json','target/debug/ai-game-player.exe',...Object.keys(hashes),...Object.keys(deps.metafile.inputs)]);
