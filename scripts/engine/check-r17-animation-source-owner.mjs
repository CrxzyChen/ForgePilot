import assert from 'node:assert/strict';
import {join,resolve} from 'node:path';
import {build} from 'esbuild';
import {PlayerDiagnosticService} from '../../studio/workspace/player-diagnostic-service.ts';
import {hashFile,readJson,runEngineGate} from './evidence.ts';
import {walk} from '../r10/architecture-inventory.ts';
import {animationSourceFixture} from './r17-animation-source-fixture.mjs';
const {out,root,target,inputs}=animationSourceFixture('owner');
const manifest=readJson(join(root,'scripts/runtime.json')),catalog=readJson(join(root,manifest.resource_catalog)),entry=catalog.resources.find(r=>r.id===target.resource.meshId),resource={path:entry.projectPath,contentSha256:entry.sourceHash};
const scene=readJson(join(root,manifest.scene)),object=scene.objects.find(o=>o.components.length),sourcePath=readJson(join(root,manifest.animation.skins)).bindings.find(b=>b.skinId===target.resource.skinId).sourcePath;
const inherited=[
 {command:'controller-source',target:{format:'native-player-controller-upload-source-target/1',role:'animation',resource:{path:sourcePath,contentSha256:target.resource.sourceSha256}}},
 {command:'mesh-source',target:{format:'native-player-mesh-upload-source-target/1',kind:'resource',role:'mesh',resource}},
 {command:'static-source',target:{format:'native-player-static-upload-source-target/1',category:'static-mesh-vertices',resource}},
 {command:'source',target:{format:'native-player-upload-source-target/1',source:{format:'native-scene-source-address/1',selection:null,sceneId:scene.id,path:manifest.scene,sourceSha256:hashFile(join(root,manifest.scene)),sourceRevision:'a'.repeat(64)},objectId:object.id,componentId:object.components[0].id,field:null},reject:'PLAYER_UPLOAD_SOURCE_MEMBERSHIP'},
 {command:'frame-source',target:{format:'native-player-frame-image-source-target/1',role:'image',resource:{id:'image:missing',contentSha256:'a'.repeat(64)}},reject:'PLAYER_FRAME_IMAGE_SOURCE_MEMBERSHIP'}
];
const hashes=Object.fromEntries(walk(root).map(p=>[p,hashFile(p)]));
const deps=await build({entryPoints:[process.argv[1],'studio/workspace/player-diagnostic-worker.ts'],bundle:true,platform:'node',format:'esm',packages:'external',write:false,outdir:join(out,'unused'),metafile:true,logLevel:'silent'});
await runEngineGate('R17','r17-studio-ai-delivery/1','animation-source-owner','SCOPED_REAL_HOST_LIFECYCLE',[{id:'six-source-families-retirement-and-closed-history',async run(){
 const service=new PlayerDiagnosticService({projectRoot:root,executable:resolve('target/debug/ai-game-player.exe'),uiFontPath:resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf')});
 try{
  const first=await service.execute('player.diagnostics.start',{version:'native-player-diagnostic-session/15'});assert.equal(first.state,'RUNNING');const sessionId=first.sessionId;
  const pending=service.execute('player.diagnostics.animation-source',{sessionId,target});
  for(const item of [{command:'animation-source',target},...inherited])await assert.rejects(service.execute('player.diagnostics.'+item.command,{sessionId,target:item.target}),{code:'PLAYER_UPLOAD_SOURCE_BUSY'});
  const receipt=await pending;assert.equal(receipt.format,'native-player-animation-upload-source-verification/1');
  for(const item of inherited){const request=service.execute('player.diagnostics.'+item.command,{sessionId,target:item.target}),checked=item.reject?assert.rejects(request,{code:item.reject}):request;await assert.rejects(service.execute('player.diagnostics.animation-source',{sessionId,target}),{code:'PLAYER_UPLOAD_SOURCE_BUSY'});await checked;}
  const stopped=await service.execute('player.diagnostics.stop',{sessionId});assert(stopped.graceful&&!stopped.forced&&stopped.exitCode===0&&stopped.closeWitness.teardownComplete);
  assert.deepEqual(await service.execute('player.diagnostics.animation-source',{sessionId,target}),receipt);
  const late=service.execute('player.diagnostics.animation-source',{sessionId,target}),checked=assert.rejects(late,{code:'PLAYER_DIAGNOSTIC_SESSION_STALE'});
  const second=await service.execute('player.diagnostics.start',{version:'native-player-diagnostic-session/15'});await checked;assert.notEqual(second.sessionId,sessionId);
  await assert.rejects(service.execute('player.diagnostics.animation-source',{sessionId,target}),{code:'PLAYER_DIAGNOSTIC_SESSION_STALE'});
  const closed=await service.execute('player.diagnostics.stop',{sessionId:second.sessionId});assert(closed.graceful&&!closed.forced&&closed.exitCode===0&&closed.closeWitness.teardownComplete);
  const disposed=service.execute('player.diagnostics.animation-source',{sessionId:second.sessionId,target}),check=assert.rejects(disposed,{code:'WORKSPACE_CLOSED'});service.dispose();await check;
  for(const[p,h]of Object.entries(hashes))assert.equal(hashFile(p),h,p);
  return{normalCloses:2,sourceFamilies:6,crossBusyRejections:11,closedHistory:true,replacedOwnerDuringIo:true,disposedDuringIo:true,sourceUnchanged:true};
 }finally{const s=service.status();if(s.sessionId&&s.state!=='CLOSED')await service.execute('player.diagnostics.stop',{sessionId:s.sessionId}).catch(()=>{});service.dispose();}
}}],[process.argv[1],'docs/design/R17-ANIMATION-UPLOAD-SOURCE-v1.json','target/debug/ai-game-player.exe',...inputs,...Object.keys(deps.metafile.inputs)]);
