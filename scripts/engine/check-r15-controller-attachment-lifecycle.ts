import assert from 'node:assert/strict';
import {mkdirSync,mkdtempSync,readFileSync,readdirSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {spawnSync} from 'node:child_process';
import {build} from 'esbuild';
import {createControllerAttachmentProjectFixture} from './controller-attachment-project-fixture.ts';
import {controllerSha} from './controller-project-resource-fixture.ts';
import {NativeProjectSession} from '../../studio/workspace/project-session-service.ts';
import {PlayerSaveStore} from '../../studio/runtime-host/player-save-store.ts';
import {prepareNativeProjectDefinition} from '../../studio/compiler/native-project-loader.ts';
import {prepareNativePlayerPackage} from '../../studio/workspace/player-build-service.ts';
import {NativeControllerRenderProjection} from '../../studio/presentation/native-controller-render-projection.ts';
import {captureControllerViewport} from '../fixtures/controller-viewport-capture.ts';
import {runEngineGate} from './evidence.ts';
import {rustInputs} from '../r10/architecture-rust-regression.ts';
import {nativeRuntimeEvidenceSources} from '../r10/native-runtime-sources.ts';
const base='artifacts/engine-functional/r15-controller-attachment-lifecycle';mkdirSync(base,{recursive:true});const out=mkdtempSync(resolve(base,'run-')),files:string[]=[],player=resolve(process.argv[2]??'target/debug/ai-game-player.exe'),runtime=resolve('target/debug/game-runtime.exe');
const deps=await build({entryPoints:['scripts/engine/check-r15-controller-attachment-lifecycle.ts','studio/electron/renderer/EngineViewport.tsx','studio/model/model-import-preview-worker.ts'],bundle:true,platform:'node',format:'esm',packages:'external',write:false,outdir:'unused-attachment-lifecycle',metafile:true,logLevel:'silent'});
let f:ReturnType<typeof createControllerAttachmentProjectFixture>,definition:ReturnType<typeof prepareNativeProjectDefinition>,snapshot:any;const store=new PlayerSaveStore(join(out,'saves'),'attachment-lifecycle');
await runEngineGate('R15','r15-render-animation/1','controller-attachment-lifecycle','ACTUAL_DEVICE_REOPEN_REVISION_AND_SYNTHETIC_LATE_PRESENTATION_FAILURE_COMPONENT',[
 {id:'ordinary-thirtytwo-followers-real-studio-resize-context-loss-and-independent-player-device-destroy',async run(){
  f=createControllerAttachmentProjectFixture(join(out,'project'));definition=prepareNativeProjectDefinition(f.root);const host=await NativeProjectSession.open(f.root,runtime,{render:true});
  try{for(let tick=0;tick<600;tick++)assert.equal((await host.advance([[]])).failure,null);snapshot=host.renderSnapshot(1,600)!;assert.equal((await host.savePersistent(store,'complete')).status,'saved');}finally{await host.close();}
  const raw=await captureControllerViewport(join(out,'studio'),f.root,[snapshot],files,true),r=JSON.parse(readFileSync(raw,'utf8'));assert.equal(r.lifecycle.resized.width,640);assert.equal(r.lifecycle.resized.height,360);assert.equal(r.lifecycle.returned.width,1280);assert(r.lifecycle.device.actualDeviceLost&&r.lifecycle.device.actualDeviceRestored);assert.deepEqual(r.lifecycle.beforeCalls,r.lifecycle.afterCalls);assert(readFileSync(join(out,'studio/before-device.png')).equals(readFileSync(join(out,'studio/after-device.png'))));assert.equal(r.release.owned,0);
  const compiled=prepareNativePlayerPackage(f.root,{id:'fixture:r15-attachment-lifecycle',name:'Attachment lifecycle',version:'1'},f.manifest.scene,'functional-r15'),path=join(f.root,'lifecycle-player.json');writeFileSync(path,JSON.stringify(compiled.payload));let before:Buffer|undefined;const reports:any[]=[];
  for(const recovery of [false,true]){const name=recovery?'restored':'normal',png=join(out,name+'.png'),c=spawnSync(player,['--package',path,'--smoke','12','--smoke-tick','600','--smoke-capture',png,'--native-debug-controls'],{encoding:'utf8',windowsHide:true,timeout:120000,maxBuffer:8*1024*1024,env:recovery?{...process.env,AIGAME_PLAYER_SMOKE_DEVICE_LOSS_AT_FRAME:'1'}:process.env});
   const processReport=join(out,name+'.process.json');writeFileSync(processReport,JSON.stringify({exit:c.status,error:c.error?.message,stdout:c.stdout,stderr:c.stderr}));files.push(processReport);assert(!c.error);assert.equal(c.status,0,c.stderr);const receipt=JSON.parse(c.stdout);assert.equal(receipt.drawableCount,672);assert.equal(receipt.nativeDebugRender.tick,600);assert.equal(receipt.deviceRecoveryAttempts,Number(recovery));assert.equal(receipt.controllerWindowConstruction.residentOutputsAfterClose,0);assert.equal(receipt.controllerWindowConstruction.presentation.work.hotVertexUploads,0);
   const image=readFileSync(png);if(recovery)assert(before!.equals(image),'Player follower device rebuild pixels differ');else before=image;files.push(png);reports.push({processReport,recovery,sourceTick:600,followers:32,closedOutputs:0});}
  return{raw,reports,followers:32,sourceTicks:600,studioDeviceRebuild:'ACTUAL_EXACT_PNG',playerDeviceRebuild:'ACTUAL_EXACT_PNG',resize:[640,360,1280,720],deviceSourceRereads:0};
 }},
 {id:'ordinary-reopen-explicit-local-matrix-revision-invalidates-full-save-and-stale-source-hash-rejects',async run(){
  assert(f&&snapshot);let host=await NativeProjectSession.open(f.root,runtime,{render:true});let initial:any;
  try{initial=host.renderSnapshot(1,0)!;assert.equal((await host.loadPersistent(store,'complete')).status,'loaded');assert.equal(host.tick,600);assert.deepEqual(host.renderSnapshot(1,600)!.payload.drawables.filter(d=>d.objectId.startsWith('attachment:')),snapshot.payload.drawables.filter((d:any)=>d.objectId.startsWith('attachment:')));}finally{await host.close();}
  const doc=structuredClone(f.document);doc.attachments.bindings[31]!.localMatrix[12]=.5;const text=JSON.stringify(doc,null,2)+'\n';f.put('animations/controllers.json',text);f.put('scripts/runtime.json',{...f.manifest,animation:{...f.manifest.animation,controllerHash:controllerSha(text)}});
  const revised=prepareNativeProjectDefinition(f.root);assert.notEqual(revised.command.project_revision,definition.command.project_revision);host=await NativeProjectSession.open(f.root,runtime,{render:true});
  try{const after=host.renderSnapshot(1,0)!,a=after.payload.drawables.find(d=>d.objectId==='attachment:cube-31')!,before=initial.payload.drawables.find((d:any)=>d.objectId==='attachment:cube-31');assert(Math.abs(a.worldMatrix![12]-before.worldMatrix[12]-.5)<1e-10);await assert.rejects(()=>host.loadPersistent(store,'complete'),(e:any)=>e.code==='NATIVE_SAVE_REVISION_CONFLICT');assert.equal(host.tick,0);assert.equal((await host.advance([[]])).failure,null);}finally{await host.close();}
  f.put('animations/controllers.json',text+' ');assert.throws(()=>prepareNativeProjectDefinition(f.root),(e:any)=>e.code==='NATIVE_CONTROLLER_RESOURCE_INVALID');f.put('animations/controllers.json',text);
  return{reopenTick:600,newScopeTick:0,changedLocalMatrixOnly:true,staleCompleteSave:'REJECTED_BEFORE_RESTORE',staleDocumentBytes:'REJECTED',rejectedSaveKeepsNewSessionUsable:true};
 }},
 {id:'detached-studio-projection-late-affine-failure-preserves-entire-previous-publication',run(){
  assert(f&&snapshot);const world:any={objectPresentation(object:string){const binding=definition.command.animation!.bindings.find(b=>b.key.object===object)!;const owner=snapshot.payload.drawables.find((d:any)=>d.animation?.state.instanceId===binding.id),m=owner.worldMatrix;return{matrix3d:[m[0],m[1],m[2],m[4],m[5],m[6],m[8],m[9],m[10],m[12],m[13],m[14]]};}};
  // Isolated derived fault injection. Ordinary hosts/device checks are above.
  const base:any={snapshot(){return snapshot;},work:{convertedObjects:0,orderingPasses:0,resourceOrderingPasses:0}};
  const port=new NativeControllerRenderProjection(f.scene,world,definition.resources,definition.rendering!,definition.controllerResources!,definition.command.animation!.bindings,base,f.document.attachments as any),observation=snapshot.payload.controller.observation;
  port.acceptPoses(observation);const before=port.snapshot(snapshot.sessionId,1,600,600)!;assert(before);const bad=structuredClone(observation);bad.actors[0].socketWorld[12]+=100;bad.actors[31].socketWorld[0]=0;assert.throws(()=>port.acceptPoses(bad),/Singular|nonaffine|attachment/i);assert.deepEqual(port.snapshot(snapshot.sessionId,1,600,600),before);assert.equal(port.snapshot('session:foreign',1,600,600),undefined);
  return{actualFixtureActors:32,lateActor:31,priorWholePublication:'PRESERVED',foreignSession:'UNAVAILABLE',scope:'Synthetic late candidate fault on disposable Studio projection; no authoritative/solver/VM/GPU rollback claim.'};
 }}
],['scripts/engine/check-r15-controller-attachment-lifecycle.ts',...Object.keys(deps.metafile!.inputs),...rustInputs(),...nativeRuntimeEvidenceSources(),player,runtime,'docs/design/R15-CONTROLLER-ATTACHMENT-CONTRACT.json'],()=>[...files,...readdirSync(out,{recursive:true,withFileTypes:true}).filter(e=>e.isFile()).map(e=>join(e.parentPath,e.name))]);
