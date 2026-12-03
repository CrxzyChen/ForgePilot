import assert from 'node:assert/strict';
import{mkdirSync,mkdtempSync,readFileSync,readdirSync}from'node:fs';
import{join,resolve}from'node:path';
import{build}from'esbuild';
import{createControllerAttachmentProjectFixture}from'./controller-attachment-project-fixture.ts';
import{NativeProjectSession}from'../../studio/workspace/project-session-service.ts';
import{captureControllerViewport}from'../fixtures/controller-viewport-capture.ts';
import{nativeRuntimeEvidenceSources}from'../r10/native-runtime-sources.ts';
import{runEngineGate}from'./evidence.ts';
import type{RuntimeRenderSnapshot}from'../../studio/contracts/runtime-session-protocol.ts';
mkdirSync('artifacts/engine-functional/r15-controller-async-short-frames',{recursive:true});
const out=mkdtempSync(resolve('artifacts/engine-functional/r15-controller-async-short-frames/run-')),files:string[]=[];
const deps=await build({entryPoints:['scripts/engine/check-r15-controller-async-short-frames.ts','studio/electron/renderer/EngineViewport.tsx','studio/model/model-import-preview-worker.ts'],bundle:true,platform:'node',format:'esm',packages:'external',write:false,outdir:'unused-async-short',metafile:true,logLevel:'silent'});
const percentile=(a:number[],p:number)=>[...a].sort((x,y)=>x-y)[Math.ceil(a.length*p)-1]!;
await runEngineGate('R15','r15-render-animation/1','controller-async-short-frames','SHORT_DEFAULT_CPU_DIAGNOSTIC_NOT_PARENT_120WARM600_THREE_RUN_QUALIFICATION',[
 {id:'actual-source7-joint15-default-owner-workers-total-submission-poll-and-draw-CPU',async run(){
  const f=createControllerAttachmentProjectFixture(out),host=await NativeProjectSession.open(f.root,resolve('target/release/game-runtime.exe'),{render:true}),snapshots:RuntimeRenderSnapshot[]=[];
  try{for(let tick=1;tick<=213;tick++){assert.equal((await host.advance([[]])).failure,null);if(tick>=150)snapshots.push(host.renderSnapshot(1,tick)!);}}finally{await host.close();}
  files.push(...readdirSync(f.root,{recursive:true,withFileTypes:true}).filter(e=>e.isFile()).map(e=>join(e.parentPath,e.name)));
  const raw=await captureControllerViewport(out,f.root,snapshots,files,false,false,'cpu'),r=JSON.parse(readFileSync(raw,'utf8')),p=r.frameProfile;
  assert.equal(r.samples.length,64);assert(p.rows.length>120);assert.deepEqual(p.queryWork,{created:0,deleted:0,polled:0,results:0});assert.equal(r.release.owned,0);assert.deepEqual(r.before,r.after);assert.deepEqual(r.stable.before.work,r.stable.after.work);
  const rows=p.rows.slice(120);assert(rows.every((v:any)=>v.processingMs>=v.handlerMs&&Number.isFinite(v.processingMs)));assert(rows.some((v:any)=>v.deferredCallbacks>0));
  return{raw,committedTicks:213,sourceFrames:64,actualFrames:p.rows.length,warmFrames:120,measuredFrames:rows.length,processingP95Ms:percentile(rows.map((v:any)=>v.processingMs),.95),processingP99Ms:percentile(rows.map((v:any)=>v.processingMs),.99),completionHandlerP95Ms:percentile(rows.map((v:any)=>v.handlerMs),.95),maxAllCallbackMs:Math.max(...p.callbackRows.map((v:any)=>v.handlerMs)),totalActualCallbacks:p.callbackRows.length,trackedAfterClose:0,parentPerformance:'NOT_RUN',scope:'Short uninstrumented-default GPU-method CPU diagnostic. Real RAF timings include all submission/pending/completion callbacks per presented frame. No phase observer, GPU timer or injected wait. Below600 samples/one run: cannot accept parent budgets.'};
 }}
],['scripts/engine/check-r15-controller-async-short-frames.ts',...Object.keys(deps.metafile!.inputs),...nativeRuntimeEvidenceSources(),'target/release/game-runtime.exe','target/debug/kernelctl.exe','target/debug/ai-game-player.exe'],()=>files);
