import assert from 'node:assert/strict';
import {mkdirSync,mkdtempSync,writeFileSync,readFileSync,readdirSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {spawnSync} from 'node:child_process';
import {build} from 'esbuild';
import {createControllerPerformanceProjectFixture} from './controller-performance-project-fixture.ts';
import {prepareNativePlayerPackage} from '../../studio/workspace/player-build-service.ts';
import {nativeRuntimeEvidenceSources} from '../r10/native-runtime-sources.ts';
import {runEngineGate} from './evidence.ts';
mkdirSync('artifacts/engine-functional/r15-gpu-profile-capacity-window',{recursive:true});const output=mkdtempSync(resolve('artifacts/engine-functional/r15-gpu-profile-capacity-window/run-')),files:string[]=[];
const deps=await build({entryPoints:['scripts/engine/check-r15-player-gpu-profile-capacity-window.ts'],bundle:true,platform:'node',format:'esm',packages:'external',write:false,metafile:true,logLevel:'silent'});
await runEngineGate('R15','r15-render-animation/1','player-gpu-profile-capacity-window','ACTUAL_NORMAL_FULL_PARENT_RELEASE2400FRAME_TIMESTAMP_CAPACITY_NOT_PERFORMANCE_QUALIFICATION',[
 {id:'normal-source7-512static32actor128part-parent-2400-frame-profile-complete-window-capture-and-close',run(){
  const f=createControllerPerformanceProjectFixture(output),compiled=prepareNativePlayerPackage(f.root,{id:'fixture:r15-query-capacity',name:'Neutral GPU timestamp capacity',version:'1'},f.manifest.scene,'functional-r15'),path=join(f.root,'query-capacity-window.json'),png=join(output,'window.png');writeFileSync(path,JSON.stringify(compiled.payload));
  const args=['--package',path,'--native-window-input-trace','--profile-frames','2400','--smoke-tick','720','--smoke-capture',png],run=spawnSync(resolve('target/release/ai-game-player.exe'),args,{encoding:'utf8',windowsHide:true,timeout:180000,maxBuffer:32*1024*1024}),raw=join(output,'process.json');writeFileSync(raw,JSON.stringify({exit:run.status,error:run.error?.message,stdout:run.stdout,stderr:run.stderr,args}));files.push(raw,path);
  assert(!run.error,run.error?.message);assert.equal(run.status,0,run.stderr);const receipt=JSON.parse(run.stdout),report=join(output,'window.json');writeFileSync(report,JSON.stringify(receipt));files.push(report,png);
  assert.equal(receipt.kind,'ai-game-player/window-smoke');assert.equal(receipt.renderer,'wgpu-surface');assert.equal(receipt.framesPresented,2400);assert.equal(receipt.ticksExecuted,720);assert.equal(receipt.drawableCount,672);assert.equal(receipt.capturedGpuFrame,true);
  const gpu=receipt.gpuFrameTimings;assert.equal(gpu.status,'MEASURED');assert.equal(gpu.readback,'AFTER_WINDOW_LOOP');assert.equal(gpu.samples.length,2400);assert(gpu.samples.every((s:any,i:number)=>s.frame===i+1&&Number.isFinite(s.renderPassMs)&&s.renderPassMs>=0));
  const controller=receipt.controllerWindowConstruction;assert.equal(controller.resources.actualSourceReads,1);assert.equal(controller.resources.actualMeshReads,4);assert.equal(controller.runtimeWork.moduleCompilations,1);assert.equal(controller.residentOutputsAfterClose,0);assert.equal(controller.presentation.work.hotVertexUploads,0);assert(controller.passes.mainSubmissions>=2400);assert(controller.passes.shadowSubmissions>=2400);
  const complete=receipt.completeFrameTimings;assert.equal(complete.status,'MEASURED');assert.equal(complete.rows.filter((r:any)=>r.sampled).length,2400);assert.equal(complete.pendingCallbacks,0);assert.equal(complete.boundaries.close,1);
  const image=readFileSync(png);assert.equal(image.readUInt32BE(16),1280);assert.equal(image.readUInt32BE(20),720);assert(image.length>10000);
  files.push(...readdirSync(f.root,{recursive:true,withFileTypes:true}).filter(e=>e.isFile()).map(e=>join(e.parentPath,e.name)));
  return{raw,report,png,actualFrames:2400,actualSourceTicks:720,gpuSamples:gpu.samples.length,actualDrawables:672,mainSubmissions:controller.passes.mainSubmissions,shadowSubmissions:controller.passes.shadowSubmissions,closedControllerOutputs:0,scope:'Actual ordinary full parent Release Player window. 720 committed source ticks, then unchanged pose until2400 actual presentations. Capacity proof, not live600frame performance, posted input or independent image qualification.'};
 }}
],['scripts/engine/check-r15-player-gpu-profile-capacity-window.ts',...Object.keys(deps.metafile!.inputs),...nativeRuntimeEvidenceSources(),'crates/player/src/window_gpu_profile.rs','target/release/ai-game-player.exe','docs/design/R15-PLAYER-GPU-PROFILE-CAPACITY-CONTRACT.json','docs/design/R15-RENDER-ANIMATION-CONTRACT.json'],()=>files);
