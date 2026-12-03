import assert from 'node:assert/strict';import {mkdirSync,mkdtempSync,writeFileSync,readFileSync,readdirSync} from 'node:fs';
import {resolve,join} from 'node:path';import {spawnSync} from 'node:child_process';import {build} from 'esbuild';
import {prepareNativePlayerPackage} from '../../studio/workspace/player-build-service.ts';
import {validatePlayerPresentation} from '../../studio/presentation/player-preflight.ts';
import {createControllerProjectFixture} from './controller-project-fixture.ts';import {createControllerAlternateSceneFixture} from './controller-alternate-scene-fixture.ts';
import {nativeRuntimeEvidenceSources} from '../r10/native-runtime-sources.ts';import {rustInputs} from '../r10/architecture-rust-regression.ts';import {runEngineGate} from './evidence.ts';
mkdirSync('artifacts/engine-functional/r15-controller-player-delivery',{recursive:true});const out=mkdtempSync(resolve('artifacts/engine-functional/r15-controller-player-delivery/run-')),files:string[]=[];
const deps=await build({entryPoints:['scripts/engine/check-r15-controller-player-delivery.ts'],bundle:true,platform:'node',format:'esm',packages:'external',write:false,metafile:true,logLevel:'silent'});
const player=resolve('target/debug/ai-game-player.exe');let fixture:ReturnType<typeof createControllerProjectFixture>,path:string,capture:Buffer;
function run(name:string,args:string[],env:NodeJS.ProcessEnv=process.env,pkgPath=path){const c=spawnSync(player,['--package',pkgPath,...args],{encoding:'utf8',windowsHide:true,timeout:90000,maxBuffer:8*1024*1024,env});
 const raw=join(out,name+'.process.json');writeFileSync(raw,JSON.stringify({exit:c.status,error:c.error?.message,stdout:c.stdout,stderr:c.stderr}));files.push(raw);assert(!c.error,c.error?.message);return{c,raw};}
function validate(r:any){
 assert.equal(r.kind,'ai-game-player/window-smoke');assert.equal(r.renderer,'wgpu-surface');assert.equal(r.ticksExecuted,150);assert.equal(r.drawableCount,640);
 const c=r.controllerWindowConstruction;assert(c);assert.equal(c.resources.actualSourceReads,1);assert.equal(c.resources.actualMeshReads,4);assert.equal(c.runtimeWork.moduleCompilations,1);
 assert.equal(c.presentation.work.coldVertexUploads,4);assert.equal(c.presentation.work.coldDeltaUploads,4);assert.equal(c.presentation.work.coldAttributeUploads,4);assert.equal(c.presentation.work.hotVertexUploads,0);
 assert(c.presentation.work.publications>=1);assert(c.presentation.work.gpuPayloadBytes<=256*1024*1024);assert(c.passes.mainSubmissions>0);assert(c.passes.shadowSubmissions>0);
 assert.equal(r.staticMeshResources.animationReadWork.physicalReads,0);assert.equal(r.staticMeshResources.selectedAnimationResources.work.sourceReads,0);assert.equal(r.staticMeshResources.selectedAnimationResources.work.meshReads,0);
 assert.equal(r.staticMeshResources.selectedAnimationCadence.residentActors,0);assert.equal(r.staticMeshResources.selectedAnimationCadence.deformations,0);assert.equal(c.residentOutputsAfterClose,0);return c;
}
await runEngineGate('R15','r15-render-animation/1','controller-player-delivery','ACTUAL_NORMAL_COMPILER_PREFLIGHT_PLAYERAPP_WORKER_WINDOW_CONSUMER_PARTIAL_PARENT_QUALIFICATION_PENDING',[
 {id:'normal-sdk2-compiler13-seven-file-closure-and-default-player-window1280x720-main-shadow-no-private-probe-or-basic-sampling',run(){
  fixture=createControllerProjectFixture(out);const compiled=prepareNativePlayerPackage(fixture.root,{id:'fixture:r15-controller-delivery',name:'Controller delivery',version:'1'},fixture.manifest.scene,'functional-r15');
  assert.equal(compiled.payload.sdkVersion,'game-sdk/2');assert.equal(compiled.payload.runtime.native.version,'native-player/13');assert.equal(compiled.payload.runtime.native.controller?.version,'native-controller-player/1');assert.equal(compiled.animationClosure.files.length,7);
  path=join(fixture.root,'delivery.json');writeFileSync(path,JSON.stringify(compiled.payload));const png=join(out,'controller.png');
  const verification=run('verify',['--verify']);assert.equal(verification.c.status,0,verification.c.stdout+verification.c.stderr);assert.equal(JSON.parse(verification.c.stdout).renderer,'wgpu-controller-resident');
  const {c,raw}=run('window',['--smoke','10','--smoke-tick','150','--smoke-capture',png,'--native-debug-controls']);assert.equal(c.status,0,c.stdout+c.stderr);
  const r=JSON.parse(c.stdout.trim()),receipt=join(out,'window.receipt.json');writeFileSync(receipt,JSON.stringify(r));files.push(receipt,png);const controller=validate(r);assert.equal(r.framesPresented,10);
  capture=readFileSync(png);assert.equal(capture.readUInt32BE(16),1280);assert.equal(capture.readUInt32BE(20),720);assert(capture.length>10000);
  files.push(...readdirSync(fixture.root,{recursive:true,withFileTypes:true}).filter(e=>e.isFile()).map(e=>join(e.parentPath,e.name)));
  return{raw,receipt,png,verification:verification.raw,closure:compiled.animationClosure,controller,adapter:r.staticMeshResources.adapter,scope:'Actual normal compiler and presentation preflight produce13; default PlayerApp/Worker/renderer main+shadow consume owned resident geometry. No staging switch or manual compiled input. PNG size is not parent pixel-reference or performance acceptance.',formalP82_02:'NOT_RUN'};
 }},
 {id:'normal-device-destruction-reuses-verified-cpu-owner-and-final-settled-png-matches',run(){
  const png=join(out,'recovered.png');const {c,raw}=run('recovery',['--smoke','12','--smoke-tick','150','--smoke-capture',png,'--native-debug-controls'],{...process.env,AIGAME_PLAYER_SMOKE_DEVICE_LOSS_AT_FRAME:'1'});
  assert.equal(c.status,0,c.stdout+c.stderr);const r=JSON.parse(c.stdout.trim()),receipt=join(out,'recovery.receipt.json');writeFileSync(receipt,JSON.stringify(r));files.push(receipt,png);const controller=validate(r);
  assert.equal(r.deviceRecoveryAttempts,1);assert.equal(r.staticMeshResources.deviceGeneration,2);assert(capture.equals(readFileSync(png)),'Actual settled PNG bytes differ after normal device recreation');
  return{raw,receipt,png,controller,recreations:1,actualFinalPngBytesEqual:true,scope:'Default path uses real device.destroy and existing Recovery; counts cover latest device only. No driver allocator/live-memory or parent performance qualification.',formalP82_02:'NOT_RUN'};
 }},
 {id:'normal-preflight-and-window-reject-missing-or-foreign-controller-selection-and14-keeps-unused-full-scene-explicit',run(){
  let rejects=0;for(let mode=0;mode<3;mode++){const d=structuredClone(fixture.definition);if(mode===0)delete d.controllerResources;if(mode===1)delete d.rendering;if(mode===2)(d.controllerResources!.parts[3] as any).privateIndex=4;assert.throws(()=>validatePlayerPresentation(d),/controller|Controller/);rejects++;}
  const pkg=JSON.parse(readFileSync(path,'utf8'));for(let mode=0;mode<3;mode++){const p=structuredClone(pkg);if(mode===0)delete p.runtime.native.controller;if(mode===1)p.runtime.native.version='native-player/11';if(mode===2)p.runtime.native.controller.catalog.parts[3].sourceHash='f'.repeat(64);
   const bad=join(fixture.root,'bad-'+mode+'.json');writeFileSync(bad,JSON.stringify(p));files.push(bad);const result=run('window-selection-'+mode,['--smoke','1'],process.env,bad);assert.notEqual(result.c.status,0);assert.match(result.c.stderr,/NATIVE_CONTROLLER_PLAYER_(?:INVALID|SELECTION_REQUIRED)/);rejects++;
  }
  const alternate=createControllerAlternateSceneFixture(out),mixed=prepareNativePlayerPackage(alternate.root,{id:'fixture:r15-controller-catalog',name:'Controller catalog',version:'1'},alternate.manifest.scene,'functional-r15');
  assert.equal(mixed.payload.runtime.native.version,'native-player/14');assert.equal(mixed.payload.runtime.native.scene_catalog?.['fixture:basic']?.native.version,'native-player/11');assert.equal(mixed.payload.runtime.native.scene_catalog?.['fixture:controller']?.native.version,'native-player/13');
  const mixedPath=join(alternate.root,'catalog.json');writeFileSync(mixedPath,JSON.stringify(mixed.payload));const result=run('catalog-cold-verify',['--verify'],process.env,mixedPath);assert.equal(result.c.status,0,result.c.stdout+result.c.stderr);
  files.push(...readdirSync(alternate.root,{recursive:true,withFileTypes:true}).filter(e=>e.isFile()).map(e=>join(e.parentPath,e.name)));
  return{rejects,compiledCatalog:'native-player/14',catalogVerification:result.raw,actualSceneReplacement:'NOT_RUN',formalP82_02:'NOT_RUN'};
 }}
],['scripts/engine/check-r15-controller-player-delivery.ts',...Object.keys(deps.metafile!.inputs),...nativeRuntimeEvidenceSources(),...rustInputs(),player,'target/debug/game-runtime.exe','docs/design/R15-CONTROLLER-PLAYER-CONTRACT.json','docs/design/R15-CONTROLLER-PLAYER-RESIDENCY-CONTRACT.json'],()=>files);
