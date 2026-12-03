import assert from 'node:assert/strict';import {mkdirSync,mkdtempSync,writeFileSync,readFileSync,readdirSync} from 'node:fs';
import {resolve,join} from 'node:path';import {spawnSync} from 'node:child_process';import {build} from 'esbuild';
import {createControllerProjectFixture} from './controller-project-fixture.ts';import {controllerPlayerFixture} from './controller-player-fixture.ts';
import {nativeRuntimeEvidenceSources} from '../r10/native-runtime-sources.ts';import {rustInputs} from '../r10/architecture-rust-regression.ts';import {runEngineGate} from './evidence.ts';
mkdirSync('artifacts/engine-functional/r15-controller-player-window',{recursive:true});const out=mkdtempSync(resolve('artifacts/engine-functional/r15-controller-player-window/run-')),files:string[]=[];
const deps=await build({entryPoints:['scripts/engine/check-r15-controller-player-window.ts'],bundle:true,platform:'node',format:'esm',packages:'external',write:false,metafile:true,logLevel:'silent'});
const player=resolve('target/debug/ai-game-player.exe');let fixture:ReturnType<typeof createControllerProjectFixture>,path:string,capture:Buffer;
function run(name:string,args:string[],env:NodeJS.ProcessEnv=process.env){const c=spawnSync(player,['--package',path,...args],{encoding:'utf8',windowsHide:true,timeout:90000,maxBuffer:8*1024*1024,env});
 const raw=join(out,name+'.process.json');writeFileSync(raw,JSON.stringify({exit:c.status,error:c.error?.message,stdout:c.stdout,stderr:c.stderr}));files.push(raw);assert(!c.error,c.error?.message);return{c,raw};}
function validate(r:any){
 assert.equal(r.kind,'ai-game-player/window-smoke');assert.equal(r.renderer,'wgpu-surface');assert.equal(r.ticksExecuted,150);assert.equal(r.drawableCount,640);
 const c=r.controllerWindowConstruction;assert(c);assert.equal(c.resources.actualSourceReads,1);assert.equal(c.resources.actualMeshReads,4);assert.equal(c.runtimeWork.moduleCompilations,1);
 assert.equal(c.presentation.work.coldVertexUploads,4);assert.equal(c.presentation.work.coldDeltaUploads,4);assert.equal(c.presentation.work.coldAttributeUploads,4);assert.equal(c.presentation.work.hotVertexUploads,0);
 assert(c.presentation.work.publications>=1);assert(c.presentation.work.gpuPayloadBytes<=256*1024*1024);assert(c.passes.mainSubmissions>0);assert(c.passes.shadowSubmissions>0);
 assert.equal(r.staticMeshResources.animationReadWork.physicalReads,0);assert.equal(r.staticMeshResources.selectedAnimationResources.work.sourceReads,0);assert.equal(r.staticMeshResources.selectedAnimationResources.work.meshReads,0);
 assert.equal(r.staticMeshResources.selectedAnimationCadence.residentActors,0);assert.equal(r.staticMeshResources.selectedAnimationCadence.deformations,0);
 assert.equal(c.residentOutputsAfterClose,0);
 return c;
}
await runEngineGate('R15','r15-render-animation/1','controller-player-window','STAGED_REAL_PLAYERAPP_WINDOW_MAIN_SHADOW_CONSUMER_PARTIAL_DEFAULT_DELIVERY_GUARD_RETAINED',[
 {id:'actual-staged-normal-playerapp1280x720-source7-worker150tick-main-and-shadow-owned-resident-native-geometry-no-basic-sampling',run(){
  fixture=createControllerProjectFixture(out);const pkg=controllerPlayerFixture(fixture);path=join(fixture.root,'window.json');writeFileSync(path,JSON.stringify(pkg));const png=join(out,'controller.png');
  const {c,raw}=run('window',['--controller-window-probe','--smoke','10','--smoke-tick','150','--smoke-capture',png,'--native-debug-controls']);assert.equal(c.status,0,c.stdout+c.stderr);
  const r=JSON.parse(c.stdout.trim()),receipt=join(out,'window.receipt.json');writeFileSync(receipt,JSON.stringify(r));files.push(receipt,png);const controller=validate(r);assert.equal(r.framesPresented,10);
  capture=readFileSync(png);assert.equal(capture.readUInt32BE(16),1280);assert.equal(capture.readUInt32BE(20),720);assert(capture.length>10000);
  files.push(...readdirSync(fixture.root,{recursive:true,withFileTypes:true}).filter(e=>e.isFile()).map(e=>join(e.parentPath,e.name)));
  return{raw,receipt,png,controller,adapter:r.staticMeshResources.adapter,scope:'Staged bounded smoke uses real normal PlayerApp/Worker/renderer main+shadow geometry consumer. Manual proposed compiled input; ordinary compiler/preflight/default window remain guarded. PNG size is not pixel-reference or FPS/performance acceptance.',formalP82_02:'NOT_RUN'};
 }},
 {id:'actual-device-destruction-recreates-from-same-verified-cpu-owner-and-final-pixels-match-with-default-and-unbounded-probe-guards',run(){
  const png=join(out,'recovered.png');const {c,raw}=run('recovery',['--controller-window-probe','--smoke','12','--smoke-tick','150','--smoke-capture',png,'--native-debug-controls'],{...process.env,AIGAME_PLAYER_SMOKE_DEVICE_LOSS_AT_FRAME:'1'});
  assert.equal(c.status,0,c.stdout+c.stderr);const r=JSON.parse(c.stdout.trim()),receipt=join(out,'recovery.receipt.json');writeFileSync(receipt,JSON.stringify(r));files.push(receipt,png);const controller=validate(r);
  assert.equal(r.deviceRecoveryAttempts,1);assert.equal(r.staticMeshResources.deviceGeneration,2);assert(capture.equals(readFileSync(png)),'Actual settled PNG bytes differ after device recreation');
  const guard=run('default-window-guard',['--smoke','1']);assert.notEqual(guard.c.status,0);assert.match(guard.c.stderr,/NATIVE_CONTROLLER_PLAYER_WINDOW_UNAVAILABLE/);
  const bounded=run('probe-bound-guard',['--controller-window-probe']);assert.notEqual(bounded.c.status,0);assert.match(bounded.c.stderr,/NATIVE_CONTROLLER_PLAYER_WINDOW_PROBE_REQUIRES_BOUNDED_SMOKE/);
  return{raw,receipt,png,controller,recreations:1,actualFinalPngBytesEqual:true,guards:[guard.raw,bounded.raw],scope:'Actual device.destroy callback and existing Recovery create a new hardware device; same retained cold CPU version feeds new owned buffers. No driver allocator/live-memory or parent performance qualification.',formalP82_02:'NOT_RUN'};
 }}
],['scripts/engine/check-r15-controller-player-window.ts',...Object.keys(deps.metafile!.inputs),...nativeRuntimeEvidenceSources(),...rustInputs(),player,'target/debug/game-runtime.exe','docs/design/R15-CONTROLLER-PLAYER-CONTRACT.json','docs/design/R15-CONTROLLER-PLAYER-RESIDENCY-CONTRACT.json'],()=>files);
