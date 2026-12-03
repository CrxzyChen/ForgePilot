/** Instrument existing callbacks only; no additional GPU polling or scheduling. */
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,writeFileSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const source=resolve('scripts/engine-product/prepare-studio-engine-profile.mjs');
const contract=resolve('docs/development/contracts/N08-INSTANCE-DEMAND-STAGES.json');
for(const row of JSON.parse(readFileSync(contract,'utf8')).sources)assert.equal(hashFile(row.path),row.sha256);
const out=mkdtempSync(resolve('artifacts/engine-product/N08/current-presentation-queue-build-adapter-'));
let code=readFileSync(source,'utf8');
const hook=`
if(resolve(file)===resolve('studio/electron/renderer/viewport-frame-source.ts')){
 const before='      frame = next;',after='      frame = next;(globalThis as any).__n08FenceTrace?.event(10,0,next.tick,0);';
 assert.equal(code.split(before).length,2);edits.push({path:resolve(file),before,after});return code.replace(before,after);
}

if(resolve(file)===resolve('studio/electron/renderer/webgl-cpu-phase-observer.ts')){
 const changes=[
 ['private samples: { tick: number;', 'private samples: { instanceId: number; tick: number;'],
 ['this.samples.push({ tick: this.pending.tick,', 'this.samples.push({ instanceId:(globalThis as {__n08FenceTrace?:{report():{instances:{active:number}}}}).__n08FenceTrace?.report().instances.active??0,tick: this.pending.tick,'],
 ];
 for(const[before,after]of changes){assert.equal(code.split(before).length,2,before);edits.push({path:resolve(file),before,after});code=code.replace(before,after);}return code;
}
if(resolve(file)===resolve('studio/electron/renderer/webgl-controller-model-resource.ts')){
 const changes=[["forceFull=false,frameBounds?:ControllerFrameBoundsCache):ControllerDemand{", "forceFull=false,frameBounds?:ControllerFrameBoundsCache,observer?:WebGlCpuPhaseObserver):ControllerDemand{let stageAt=performance.now();const stage=(name:string)=>{const now=performance.now();observer?.cost('demand_stage_'+name,now-stageAt);stageAt=now;};"], [" let frames=demandFrames.get(raw);", " stage('admission');let frames=demandFrames.get(raw);"], [" const bounds=new Map<string,RenderBounds>()", " stage('palette');const bounds=new Map<string,RenderBounds>()"], [" for(const request of requests){const mask=test(request,bounds.get(request.drawableId)!);", " stage('bounds');for(const request of requests){const mask=test(request,bounds.get(request.drawableId)!);"], [" const result={frame,bounds,needed,work:", " stage('visibility');const result={frame,bounds,needed,work:"], [" demandOwners.set(result,{packet,resource});return result;", " demandOwners.set(result,{packet,resource});stage('completion');return result;"]];
 for(const[before,after]of changes){assert.equal(code.split(before).length,2,before);edits.push({path:resolve(file),before,after});code=code.replace(before,after);}return code;
}
if(resolve(file)===resolve('studio/electron/renderer/webgl3d-renderer.ts')){
 const changes=[
  ["if(previous.fence.poll(previous.fence.identity).status==='pending')return false;", "if(previous.fence.poll(previous.fence.identity).status==='pending'){(globalThis as any).__n08FenceTrace?.event(15,0,previous.input.snapshot.tick,input.snapshot.tick);return false;}"],
  ["    return step.value==='draw-ready'?'ready':'pending';", "    if(step.value==='draw-ready')(globalThis as any).__n08FenceTrace?.event(13,0,pending.input.snapshot.tick,0);return step.value==='draw-ready'?'ready':'pending';"],
  ["    return{status:'ready',snapshot:pending.input.snapshot,presentationEpoch:pending.input.presentationEpoch,regions:step.value};", "    (globalThis as any).__n08FenceTrace?.event(14,0,pending.input.snapshot.tick,0);return{status:'ready',snapshot:pending.input.snapshot,presentationEpoch:pending.input.presentationEpoch,regions:step.value};"],
  ["  const owner=input.presentationOwner;","  (globalThis as any).__n08FenceTrace?.event(12,0,input.snapshot.tick,0);const owner=input.presentationOwner;"],
  ["  pendingPresentations.set(input.canvas,{input,scope,stage:'gpu-pending',task:drawWebGl3DTransaction(input,scope+'/'+input.snapshot.sequence+'/'+input.snapshot.tick)});","  (globalThis as any).__n08FenceTrace?.event(11,0,input.snapshot.tick,0);pendingPresentations.set(input.canvas,{input,scope,stage:'gpu-pending',task:drawWebGl3DTransaction(input,scope+'/'+input.snapshot.sequence+'/'+input.snapshot.tick)});"]
 ];

 changes.push(["pendingPresentations.set(input.canvas,pending);}", "(globalThis as any).__n08Frames.start(pending,1);pendingPresentations.set(input.canvas,pending);}"]);
 changes.push(["pendingPresentations.set(input.canvas,{input,scope,stage:'gpu-pending',task:drawWebGl3DTransaction(input,scope+'/'+input.snapshot.sequence+'/'+input.snapshot.tick)});", "const tracePending={input,scope,stage:'gpu-pending' as const,task:drawWebGl3DTransaction(input,scope+'/'+input.snapshot.sequence+'/'+input.snapshot.tick)};(globalThis as any).__n08Frames.start(tracePending,0);pendingPresentations.set(input.canvas,tracePending);"]);
 changes.push(["pendingPresentations.delete(canvas);pending.task.return([]);", "(globalThis as any).__n08Frames.cancel(pending);pendingPresentations.delete(canvas);pending.task.return([]);"]);
 changes.push(["fence:new ControllerGpuCandidate(drawnGl,identity,{validateAndPublish(){},cancel(){}},undefined,'pending')", "fence:(globalThis as any).__n08Frames.main(pending,()=>new ControllerGpuCandidate(drawnGl,identity,{validateAndPublish(){},cancel(){}},undefined,'pending'))"]);
 changes.push(["(globalThis as any).__n08FenceTrace?.event(14,0,pending.input.snapshot.tick,0);", "(globalThis as any).__n08Frames.publish(pending);(globalThis as any).__n08FenceTrace?.event(14,0,pending.input.snapshot.tick,0);"]);
 changes.push(["  cpuPhases?.begin(snapshot.tick);", "  cpuPhases?.begin(snapshot.tick);let resourceStageAt=cpuPhases?.activeNow()??0;const resourceStage=(name:string)=>{const now=cpuPhases?.activeNow()??0;cpuPhases?.cost('resource_stage_'+name,now-resourceStageAt);resourceStageAt=now;};"]);
 changes.push(["  const camera =\\r\\n", "  resourceStage('resource_indexes');const camera =\\r\\n"]);
 changes.push(["  let actorInputs=selectedPresenter.controls.actors(", "  resourceStage('camera');let actorInputs=selectedPresenter.controls.actors("]);
 changes.push(["  const selectedActive=actorInputs.length>0;", "  resourceStage('actor_controls');const selectedActive=actorInputs.length>0;"]);
 changes.push(["  const otherResourceBytes = assertViewportResourceBudget(", "  resourceStage('projection_setup');const otherResourceBytes = assertViewportResourceBudget("]);
 changes.push(["  const directionalLights = snapshot.payload.lights.filter(", "  resourceStage('resource_budget');const directionalLights = snapshot.payload.lights.filter("]);
 changes.push(["  const requests:SelectedAnimatedModelRequest[]=[];", "  resourceStage('shadow_setup');const requests:SelectedAnimatedModelRequest[]=[];"]);
 changes.push(["  const reference=controllerDemandReferences.get(gl),", "  resourceStage('request_build');const reference=controllerDemandReferences.get(gl),"]);
 changes.push(["  const animationBytes = (selectedActive", "  resourceStage('demand_and_cadence');const animationBytes = (selectedActive"]);
 changes.push(["  if(selectedActive && input.animationBatch?.enabled!==false){\\r\\n    const allowance=", "  resourceStage('animation_budget');if(selectedActive && input.animationBatch?.enabled!==false){\\r\\n    const allowance="]);
 changes.push(["  // The detached transaction owns this list across the draw-ready barrier.", "  resourceStage('animation_prepare'); // The detached transaction owns this list across the draw-ready barrier."]);
 changes.push(["    cpuPhases?.mark('resources_camera');", "    resourceStage('closure_setup');cpuPhases?.mark('resources_camera');"]);
 changes.push(["},forceFull,numericOwner?.controllerBounds):undefined;", "},forceFull,numericOwner?.controllerBounds,cpuPhases):undefined;"]);
 for(const[before,after]of changes){assert.equal(code.split(before).length,2,before);edits.push({path:resolve(file),before,after});code=code.replace(before,after);}const before='pending.task.next()',after='(globalThis as any).__n08Frames.step(pending,()=>pending.task.next())';assert.equal(code.split(before).length,4);edits.push({path:resolve(file),before,after,count:3});code=code.replaceAll(before,after);return code;
}
if(resolve(file)===resolve('studio/electron/renderer/controller-gpu-candidate.ts')){
  const patch=(before,after)=>{assert.equal(code.split(before).length,2,before);edits.push({path:resolve(file),before,after});code=code.replace(before,after);};
  patch('  private sync:WebGLSync|null=null;','  private readonly traceId=(globalThis as any).__n08FenceTrace?.next()??0;\\n  private sync:WebGLSync|null=null;');
  patch('      gl.flush();','      gl.flush();(globalThis as any).__n08FenceTrace?.event(1,this.traceId,this.timeoutPolicy==="pending"?1:0,0);(globalThis as any).__n08Frames.fence(this.traceId,this.timeoutPolicy==="pending"?1:0);');
  patch('      const status=this.gl.clientWaitSync(this.sync!,0,0);','      const status=this.gl.clientWaitSync(this.sync!,0,0);(globalThis as any).__n08FenceTrace?.event(2,this.traceId,status,elapsed);');
  patch('      const value=this.transaction.validateAndPublish();','      (globalThis as any).__n08FenceTrace?.event(3,this.traceId,0,0);const value=this.transaction.validateAndPublish();(globalThis as any).__n08FenceTrace?.event(4,this.traceId,0,0);');
  return code;
}
if(resolve(file)===resolve('studio/electron/renderer/EngineViewport.tsx')){
  const before='      draw,',after='      draw:()=>{(globalThis as any).__n08FenceTrace?.event(5,0,0,0);draw();(globalThis as any).__n08FenceTrace?.event(6,0,Number(webGlCanvas.dataset.renderTick??-1),webGlCanvas.dataset.renderPending==="true"?1:0);},';
  assert.equal(code.split(before).length,2);edits.push({path:resolve(file),before,after});return code.replace(before,after);
}
if(resolve(file)===resolve('studio/electron/renderer/viewport-presentation-scheduler.ts')){
  const changes=[
    ["    task = clock.task(() => {", "    traceTaskId=(globalThis as any).__n08FenceTrace?.nextSchedule()??0;(globalThis as any).__n08FenceTrace?.event(18,traceTaskId,attempts===0?0:4,0);task = clock.task(() => {(globalThis as any).__n08FenceTrace?.event(19,traceTaskId,0,0);traceTaskId=0;"],
    ["    frame = clock.frame(() => {", "    traceFrameId=(globalThis as any).__n08FenceTrace?.nextSchedule()??0;(globalThis as any).__n08FenceTrace?.event(16,traceFrameId,0,0);frame = clock.frame(() => {(globalThis as any).__n08FenceTrace?.event(17,traceFrameId,0,0);traceFrameId=0;"],
    ['  let frame: number | undefined, task: number | undefined, attempts = 0, disposed = false;', '(globalThis as any).__n08FenceTrace?.work("created");let traceFrameId=0,traceTaskId=0;  let frame: number | undefined, task: number | undefined, attempts = 0, disposed = false;'],
    ['if (task !== undefined) clock.cancelTask(task);','if (task !== undefined) { (globalThis as any).__n08FenceTrace?.work("cancelTask");(globalThis as any).__n08FenceTrace?.event(21,traceTaskId,0,0);traceTaskId=0;clock.cancelTask(task); }'],
    ['if (frame !== undefined) clock.cancelFrame(frame);','if (frame !== undefined) { (globalThis as any).__n08FenceTrace?.work("cancelFrame");(globalThis as any).__n08FenceTrace?.event(20,traceFrameId,0,0);traceFrameId=0;clock.cancelFrame(frame); }'],
    ['    install(callbacks: Callbacks) {','    install(callbacks: Callbacks) { (globalThis as any).__n08FenceTrace?.work("installed");'],
    ['return () => { if (current === callbacks) current = undefined; };','return () => { if (current === callbacks) { (globalThis as any).__n08FenceTrace?.work("uninstalled");current = undefined; } };'],
  ];
  for(const[before,after]of changes){assert.equal(code.split(before).length,2,before);edits.push({path:resolve(file),before,after});code=code.replace(before,after);}

  const before="try { if (callbacks.prepare() === 'pending') prepare(); }",after="try { (globalThis as any).__n08FenceTrace?.event(7,0,0,0);const result=callbacks.prepare();(globalThis as any).__n08FenceTrace?.event(8,0,result==='pending'?0:result==='ready'?1:2,0);if(result==='pending')prepare(); }";
  assert.equal(code.split(before).length,2);edits.push({path:resolve(file),before,after});return code.replace(before,after);
}

`;
let append=`
import {observeWebGlCpuPhases,webGlCpuPhases} from "D:/game-creator/studio/electron/renderer/webgl3d-renderer.ts";
{const canvas=()=>document.querySelector(".game-runtime-editor .engine-viewport-webgl") as HTMLCanvasElement;Object.assign(globalThis,{__n08CpuStart:()=>observeWebGlCpuPhases(canvas()),__n08CpuReport:()=>webGlCpuPhases(canvas())});}

{let enabled=false,next=0,schedule=0,overflow=0;const work:Record<string,number>={created:0,installed:0,uninstalled:0,cancelFrame:0,cancelTask:0};const rows:number[][]=[];
Object.assign(globalThis,{__n08FenceTrace:{work:(name:string)=>{if(enabled){if(!Object.hasOwn(work,name))throw Error("N08_TRACE_WORK_KEY");work[name]++;}},nextSchedule:()=>enabled?++schedule:0,next:()=>enabled?++next:0,event:(kind:number,id:number,value:number,extra:number)=>{if(!enabled||(kind<5||kind>=16)&&!id)return;if(rows.length>=32768){overflow++;return;}rows.push([kind,performance.now(),id,value,extra]);},begin:()=>{if(enabled||rows.length)throw Error('N08_TRACE_ALREADY_STARTED');enabled=true;},report:()=>({version:'n08-current-presentation-queue/1',rows,overflow,candidates:next,schedules:schedule,work:{...work}}),end:()=>{enabled=false;}}});}
`;
append += "import {installPresentationInstanceTrace} from \"D:/game-creator/scripts/engine-product/diagnostic-presentation-instance-trace.ts\";installPresentationInstanceTrace();";
// Add transformations to the underlying ordinary builder before it is emitted.
const insertAt=code.indexOf("code = code.replace(/(^import");assert(insertAt>0);
code=code.slice(0,insertAt)+`replace('  if (resolve(file) === main) {',${JSON.stringify(hook+"  if (resolve(file) === main) {")});
replace("const edits = [];",${JSON.stringify("const edits = [];\nbindings["+JSON.stringify(import.meta.filename)+"]=hashFile("+JSON.stringify(import.meta.filename)+");bindings["+JSON.stringify(contract)+"]=hashFile("+JSON.stringify(contract)+");")});
replace('return code + append;',${JSON.stringify('return code + append + '+JSON.stringify(append)+';')});
`+code.slice(insertAt);
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,prefix,_q,p)=>prefix+JSON.stringify(pathToFileURL(resolve(dirname(source),p)).href));
const generated=join(out,'prepare.mjs');writeFileSync(generated,code);
writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sha256:hashFile(source),contract,contractSha256:hashFile(contract),generated,generatedSha256:hashFile(generated),hook,append},null,2));
await import(pathToFileURL(generated).href);
