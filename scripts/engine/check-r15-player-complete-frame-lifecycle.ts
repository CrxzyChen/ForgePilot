import assert from 'node:assert/strict';
import {mkdirSync,mkdtempSync,readFileSync,readdirSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {spawnSync} from 'node:child_process';
import {build} from 'esbuild';
import {createControllerPerformanceProjectFixture} from './controller-performance-project-fixture.ts';
import {prepareNativePlayerPackage} from '../../studio/workspace/player-build-service.ts';
import {nativeRuntimeEvidenceSources} from '../r10/native-runtime-sources.ts';
import {runEngineGate} from './evidence.ts';

mkdirSync('artifacts/engine-functional/r15-player-complete-frame-lifecycle',{recursive:true});
const out=mkdtempSync(resolve('artifacts/engine-functional/r15-player-complete-frame-lifecycle/run-')),files:string[]=[];
const deps=await build({entryPoints:['scripts/engine/check-r15-player-complete-frame-lifecycle.ts'],bundle:true,platform:'node',format:'esm',packages:'external',write:false,metafile:true,logLevel:'silent'});
let before:Buffer;const f=createControllerPerformanceProjectFixture(out),compiled=prepareNativePlayerPackage(f.root,{id:'fixture:r15-player-profile-lifecycle',name:'Player profile lifecycle',version:'1'},f.manifest.scene,'functional-r15'),path=join(f.root,'lifecycle.json');writeFileSync(path,JSON.stringify(compiled.payload));
function run(name:string,profile:boolean,recovery=false){
 const png=join(out,name+'.png'),args=profile?['--native-window-input-trace','--profile-frames','12']:['--smoke','12'];
 const c=spawnSync(resolve('target/release/ai-game-player.exe'),['--package',path,...args,'--smoke-tick','600','--smoke-capture',png],{encoding:'utf8',windowsHide:true,timeout:90000,maxBuffer:32*1024*1024,env:recovery?{...process.env,AIGAME_PLAYER_SMOKE_DEVICE_LOSS_AT_FRAME:'1'}:process.env});
 const raw=join(out,name+'.process.json');writeFileSync(raw,JSON.stringify({exit:c.status,error:c.error?.message,stdout:c.stdout,stderr:c.stderr}));files.push(raw);assert(!c.error);assert.equal(c.status,0,c.stderr);
 const r=JSON.parse(c.stdout),traces=c.stderr.split(/\r?\n/u).flatMap(line=>{try{return[JSON.parse(line)];}catch{return[];}});files.push(png);
 assert.equal(r.kind,'ai-game-player/window-smoke');assert.equal(r.drawableCount,672);assert.equal(r.ticksExecuted,600);assert.equal(r.framesPresented,12);assert.equal(r.deviceRecoveryAttempts,Number(recovery));assert.equal(r.controllerWindowConstruction.residentOutputsAfterClose,0);
 assert.equal(r.controllerWindowConstruction.resources.actualSourceReads,1);assert.equal(r.controllerWindowConstruction.resources.actualMeshReads,4);assert.equal(r.controllerWindowConstruction.runtimeWork.moduleCompilations,1);
 if(profile){assert.equal(r.completeFrameTimings.status,'MEASURED');assert.equal(r.completeFrameTimings.pendingCallbacks,0);assert.equal(r.completeFrameTimings.boundaries.close,1);assert.equal(r.completeFrameTimings.rows.filter((row:any)=>row.sampled).length,12);assert(!traces.some(t=>t.failure||t.stage==='trace-truncated'));
  const p=r.completeFrameTimings,a=p.unretainedUnsampled;assert(a.presentations>0);assert.equal(p.rows.filter((row:any)=>!row.sampled).length,64);assert.equal(p.completedPresentations,p.rows.length+a.presentations);
  assert.equal(p.observedCallbacks,p.rows.reduce((sum:number,row:any)=>sum+row.hostCallbacks,0)+p.discards.reduce((sum:number,row:any)=>sum+row.observedCallbacks,0)+a.observedCallbacks);
  assert(Math.abs(p.completedCpuMs-p.rows.reduce((sum:number,row:any)=>sum+row.hostCompletePresentationMs,0)-a.observedCpuMs)<1e-6);assert(Math.abs(p.completedCpuMs+p.discardedCpuMs-p.observedCpuMs)<1e-6);
 }
 else assert.equal(r.completeFrameTimings,null);
 return{r,traces,png,raw};
}
await runEngineGate('R15','r15-render-animation/1','player-complete-frame-lifecycle','ACTUAL_RELEASE_DEFAULT_PROFILE_DEVICE_IMAGE_AND_COMPLETE_CALLBACK_LEDGER_LIFECYCLE',[
 {id:'default-off-and-observed-complete-frame-path-preserve-exact-settled-parent-png',run(){
  const d=run('default',false);before=readFileSync(d.png);const observed=run('observed',true);assert(before.equals(readFileSync(observed.png)),'Actual settled parent PNG differs when complete-frame accounting enabled');
  assert.equal(observed.r.completeFrameTimings.rows.filter((row:any)=>row.sampled&&row.capture).length,1);
  return{default:d.raw,observed:observed.raw,actualPngBytesEqual:true,sourceTick:600,drawables:672,complete:observed.r.completeFrameTimings,scope:'Actual normal Release Worker/Player surface at identical fixed committed Tick600. Complete ledger defaults off. Whole simulation/full solver state remains independently covered by original runtime/checkpoint tests, not inferred from image equality.'};
 }},
 {id:'actual-device-loss-complete-ledger-boundary-and-recreated-parent-png-preserve-default-output',run(){
  assert(before);const recovered=run('recovered',true,true);assert(before.equals(readFileSync(recovered.png)),'Actual parent PNG differs after observed real device destruction');const p=recovered.r.completeFrameTimings;
  assert.equal(p.boundaries['device-lost'],1);assert(p.rows.some((row:any)=>row.deviceGeneration===1));assert(p.rows.some((row:any)=>row.deviceGeneration===2));assert.equal(recovered.r.staticMeshResources.deviceGeneration,2);
  assert(p.discards.every((row:any)=>row.observedCallbacks>0&&row.observedCpuMs>=0));assert.equal(p.pendingCallbacks,0);assert.equal(p.pendingCpuMs,0);assert(Math.abs(p.completedCpuMs+p.discardedCpuMs-p.observedCpuMs)<1e-6);
  return{raw:recovered.raw,actualPngBytesEqual:true,actualDeviceRecreations:1,complete:p,scope:'Actual device.destroy and Recovery. Invalid/pending recovery callback cost stays separate from successful rows. Startup/source/cancel/failure/visibility/close boundary unit coverage is recorded by current Rust tests; this case does not substitute unit data for an actual device event.'};
 }}
],['scripts/engine/check-r15-player-complete-frame-lifecycle.ts',...Object.keys(deps.metafile!.inputs),...nativeRuntimeEvidenceSources(),'target/release/ai-game-player.exe','docs/design/R15-PLAYER-COMPLETE-FRAME-MEASUREMENT-CONTRACT.json','docs/design/R15-RENDER-ANIMATION-CONTRACT.json'],()=>[...files,...readdirSync(f.root,{recursive:true,withFileTypes:true}).filter(e=>e.isFile()).map(e=>join(e.parentPath,e.name))]);
