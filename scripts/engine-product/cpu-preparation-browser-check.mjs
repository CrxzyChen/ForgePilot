/** Runs once on the actual cold-ready ordinary frame, before any timing window. */
import {ControllerCpuPreparation,collectControllerRequests} from '../../studio/electron/renderer/controller-cpu-preparation.ts';
import {ControllerFrameBoundsCache} from '../../studio/electron/renderer/controller-frame-bounds-cache.ts';
import {prepareWebGlControllerDemand} from '../../studio/electron/renderer/webgl-controller-model-resource.ts';
import {createRuntimeRenderPayloadOwner,isPrivateRuntimeRenderData} from '../../studio/workspace/native-runtime-publication.ts';
import {isOwnedNativeControllerRender} from '../../studio/resource-validation/native-controller-render.ts';

export function checkCpuPreparation(input){
 const check=(v,m)=>{if(!v)throw Error('CPU_PREPARATION_CHECK:'+m);},cases=[];
 const run=(name,fn)=>{const data=fn();cases.push({name,status:'PASS',data});};
 check(input&&isOwnedNativeControllerRender(input.snapshot.payload.controller)&&isPrivateRuntimeRenderData(input.snapshot.payload.drawables),'actual private input');
 const demand=(value,plan,bounds)=>prepareWebGlControllerDemand(plan.requests,value.snapshot.payload.controller,value.snapshot.sessionId,value.snapshot.tick,()=>3,false,bounds);
 const fingerprint=d=>JSON.stringify({report:d.frame.report(),bounds:[...d.bounds],needed:[...d.needed],palettes:[...d.needed].map(actor=>input.snapshot.payload.controller.catalog.parts.map(p=>Array.from(d.frame.packedPalette(actor,p.skinId))))});
 const error=fn=>{try{fn();return null;}catch(e){return String(e);}};
 const cpu=new ControllerCpuPreparation(),bounds=new ControllerFrameBoundsCache();
 run('actual-128-requests-exact-palette-bounds-and-no-second-consumption',()=>{
  const plan=collectControllerRequests(input),baseline=demand(input,plan,new ControllerFrameBoundsCache());check(plan.requests.length===128,'128 parts');
  cpu.prepare(input,bounds);cpu.prepare(input,bounds);check(cpu.report().attempts===1,'one preparation');
  const warmed=cpu.take(input,bounds);check(warmed?.requests.length===128,'consumed');
  check(warmed.requests.every((r,i)=>r.resource===plan.requests[i].resource&&r.animation===plan.requests[i].animation&&r.binding===plan.requests[i].binding&&r.tick===plan.requests[i].tick&&r.drawableId===plan.requests[i].drawableId),'request identity');
  const after=demand(input,warmed,bounds);check(fingerprint(baseline)===fingerprint(after),'full palette and bounds parity');
  check(after.work.jointCornerTransforms===0&&baseline.work.jointCornerTransforms>0,'bounds work moved');check(cpu.take(input,bounds)===undefined,'single consume');
  return{requests:128,baselineTransforms:baseline.work.jointCornerTransforms,consumedTransforms:after.work.jointCornerTransforms};
 });
 const snapshot=(field,value)=>({...input,snapshot:{...input.snapshot,[field]:value}});
 const invalidations=[['session',snapshot('sessionId','foreign')],['generation',snapshot('generation',input.snapshot.generation+1)],['tick',snapshot('tick',input.snapshot.tick+1)],['owner',{...input,presentationOwner:{}}],['epoch',{...input,presentationEpoch:{}}],['scene',{...input,snapshot:{...input.snapshot,payload:{...input.snapshot.payload,activeSceneId:'other'}}}],['drawable-identity',{...input,snapshot:{...input.snapshot,payload:createRuntimeRenderPayloadOwner('message-port-transfer/1')({...input.snapshot.payload,drawables:[...input.snapshot.payload.drawables]})}}],['model-row',{...input,modelResources:input.modelResources.map(r=>({...r}))}],['animation-row',{...input,animationResources:input.animationResources.map(r=>({...r}))}],['disabled',{...input,animationBatch:{enabled:false}}]];
 for(const[name,changed]of invalidations)run('invalidate-'+name,()=>{cpu.prepare(input,bounds);check(!cpu.take(changed,bounds),name);check(cpu.report().retainedRequests===0,'released');});
 run('resource-property-in-place-and-bounds-owner',()=>{
  const rows=input.animationResources.map(r=>({...r})),value={...input,animationResources:rows};cpu.prepare(value,bounds);rows[0].status='error';check(!cpu.take(value,bounds),'mutated resource');
  cpu.prepare(input,bounds);check(!cpu.take(input,new ControllerFrameBoundsCache()),'foreign cache');
 });
 run('foreign-mutable-and-accessor-throws-fallback',()=>{
  for(const value of [{...input,snapshot:structuredClone(input.snapshot)},{...input,modelResources:[new Proxy({}, {getPrototypeOf(){throw Error('probe');}})]},{...input,modelResources:Array(257).fill(input.modelResources[0])}]){
   const n=cpu.report().attempts;cpu.prepare(value,bounds);check(cpu.report().attempts===n&&!cpu.take(value,bounds),'foreign fallback');
  }
 });
 run('failure-order-original-validation-and-recovery',()=>{
  const value={...input,modelResources:[]},before=error(()=>collectControllerRequests(value)),n=cpu.report().failed;
  cpu.prepare(value,bounds);check(cpu.report().failed===n+1&&!cpu.take(value,bounds),'failed result not published');
  check(before&&before===error(()=>collectControllerRequests(value)),'same original error');
  cpu.prepare(input,bounds);check(cpu.take(input,bounds),'recover');
 });
 run('bounded-request-plan-and-cleanup',()=>{
  const animated=input.snapshot.payload.drawables.filter(d=>d.animation?.schemaVersion==='1.9.0');
  const value={...input,snapshot:{...input.snapshot,payload:createRuntimeRenderPayloadOwner('message-port-transfer/1')({...input.snapshot.payload,drawables:[...animated,animated[0]]})}};
  const n=cpu.report().failed;cpu.prepare(value,bounds);check(cpu.report().failed===n+1&&cpu.report().retainedRequests===0,'129 request bounded');
  check(error(()=>collectControllerRequests(value,undefined,undefined,128))?.includes('CPU_PREPARATION_REQUEST_LIMIT'),'exact cap');
  cpu.prepare(input,bounds);cpu.clear();check(!cpu.take(input,bounds)&&cpu.report().retainedRequests===0,'cancel releases');bounds.clear();check(bounds.report().retainedBytesEstimate===0,'bounds released');
 });
 return{status:'PASS',cases,work:cpu.report(),fixture:{tick:input.snapshot.tick,drawables:input.snapshot.payload.drawables.length,parts:128}};
}
