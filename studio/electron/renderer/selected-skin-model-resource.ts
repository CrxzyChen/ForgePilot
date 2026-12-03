import type { AnimationSceneBinding } from '../../contracts/animation-bindings.ts';
import type { AnimationFrameCache } from '../../animation/animation-frame-cache.ts';
import { sampleAnimationInstance } from '../../animation/animation-instance-sampling.ts';
import { animationSkinPalette } from '../../animation/animation-skinning.ts';
import type { AnimationResourceState } from './animation-resource-loader.ts';
import type { ResourceLoadState } from './model-resource-loader.ts';
import type { webGlModelResource } from './webgl-model-resource.ts';
import { SelectedSkinOutputPool, type SelectedSkinLease, type SelectedSkinRequest } from './selected-skin-output-pool.ts';
import type { SelectedFramePaletteCache } from './selected-frame-palette-cache.ts';
import type { WebGlCpuPhaseObserver } from './webgl-cpu-phase-observer.ts';
import {isOwnedNativeControllerPaletteFrame,type NativeControllerPaletteFrame} from '../../animation/native-controller-palette.ts';
import {isOwnedNativeControllerMorphGpuInput} from '../../animation/native-controller-morph-gpu.ts';
import type {NativeControllerMorphGpuInput} from '../../contracts/native-controller-morph-gpu.ts';
import type {NativeControllerResourceCatalog} from '../../contracts/native-controller-resources.ts';
import {createControllerSkinPaletteBatch,type ControllerSkinPaletteBatch} from './selected-skin-palette-admission.ts';

type Entry = { key: string; frame: string; leases: Map<string, SelectedSkinLease>;controllerFrame?:NativeControllerPaletteFrame };
type State = { pool: SelectedSkinOutputPool; entries: Map<string, Entry>; heldParts: number };
const states = new WeakMap<WebGL2RenderingContext, State>();
// Tokens identify an admitted preview object AND exact version/skin/part mapping.
// Their copied numeric input is private to the context pool, never returned.
const owners = new WeakMap<object, Map<string, object>>();

export function selectedSkinModelWork(gl: WebGL2RenderingContext) {
  const state = states.get(gl);
  return state ? { ...state.pool.report(), residentDrawables: state.entries.size,
    reusedParts: state.heldParts } : undefined;
}
export function retainSelectedSkinModels(gl: WebGL2RenderingContext, ids: ReadonlySet<string>) {
  const state = states.get(gl);
  if (!state) return;
  for (const [id, entry] of state.entries) if (!ids.has(id)) {
    for (const lease of entry.leases.values()) lease.release();
    state.entries.delete(id);
  }
  // Last lease release already frees every input kernel/output buffer. Keep the
  // empty pool's numeric counters for this context, including later generations.
  // The WeakMap owns no GPU history and disappears with the context itself.
}

export type SelectedSkinModelRequest = {
  resource:ResourceLoadState;animation:AnimationResourceState;drawableId:string;
  binding:AnimationSceneBinding;tick:number;base:ReturnType<typeof webGlModelResource>;
  frameCache?:AnimationFrameCache;paletteFrame?:SelectedFramePaletteCache;observer?:WebGlCpuPhaseObserver;
  /** Explicit private controller path. Ordinary basic animation callers remain separate. */
  controller?:{catalog:NativeControllerResourceCatalog;frame:NativeControllerPaletteFrame;instance:string;morphInput:NativeControllerMorphGpuInput};
};
function modelPlan(gl:WebGL2RenderingContext,request:SelectedSkinModelRequest,paletteBatch?:ControllerSkinPaletteBatch){
  const {resource,animation,drawableId,binding,tick,base,frameCache,paletteFrame,observer}=request;
  const identityStarted=observer?performance.now():0,data=animation.data!;
  const controller=request.controller;
  if(controller){
    const {catalog,frame}=controller;
    const part=catalog.parts.find(p=>p.resource===data.resourceId&&p.skinId===data.skinId),morph=controller.morphInput;
    if(!['native-controller-resources/1','native-controller-resources/2'].includes(catalog.version)||!part||part.sourceHash!==data.artifactHash||part.animationHash!==data.sourceHash
      ||!isOwnedNativeControllerPaletteFrame(frame)||frame.tick!==tick||controller.instance!==binding.state.instanceId
      ||!isOwnedNativeControllerMorphGpuInput(morph)||morph.profileHash!==catalog.morphHash||morph.baseHash!==catalog.baseHash
      ||morph.deltas.length!==part.cornerCount*24||data.parts.length!==1||data.parts[0]!.vertexCount!==part.cornerCount
      ||!frame.matchesBoneIds(binding.skinId,data.parts[0]!.boneIds)
      ||!frame.matchesPins({poseSourceHash:catalog.poseSourceHash,constraintHash:catalog.constraintHash,morphHash:catalog.morphHash,baseHash:catalog.baseHash,targetIds:morph.targetIds}))
      throw Error('SELECTED_CONTROLLER_MODEL_INVALID');
  } else if (animation.controller || animation.controllerPresentation || data.controller)
    throw Error('SELECTED_CONTROLLER_MODEL_EXPLICIT_PORT_REQUIRED');
  const key=JSON.stringify([resource.key,data.revision,data.sourceHash,data.artifactHash,data.resourceId,data.skinId,
    ...(controller?[controller.catalog.controllerHash,controller.catalog.poseSourceHash,controller.catalog.constraintHash,controller.catalog.morphHash,controller.catalog.baseHash]:[])]);
  const frame=JSON.stringify(controller?[tick,controller.instance]:[tick,binding]);
  const state=states.get(gl)??{pool:new SelectedSkinOutputPool(gl),entries:new Map<string,Entry>(),heldParts:0};
  states.set(gl,state);
  const previous=state.entries.get(drawableId),seen=new Set<string>();
  for(const part of data.parts){
    if(seen.has(part.partId)||!base.parts.some(p=>p.partId===part.partId&&p.count===part.vertexCount))
      throw Error('动画网格与绘制资源不一致。');
    seen.add(part.partId);
  }
  observer?.cost('selected_skin_identity_geometry',performance.now()-identityStarted);
  const held=previous?.key===key&&previous.frame===frame&&previous.controllerFrame===controller?.frame;
  const requests:{partId:string;skin:SelectedSkinRequest}[]=[];
  if(!held){
    const paletteStarted=observer?performance.now():0;
    // Packed playback validates each current request itself. The legacy/internal
    // caller without a frame palette keeps the original sampler and packing.
    const matrices=controller||paletteFrame?undefined:(()=>{const sample=frameCache?frameCache.sample(data.source,data.sourceHash,binding.state,tick)
      :sampleAnimationInstance(data.source,binding.state,tick);
      return animationSkinPalette(data.source,binding.skinId,new Map(sample.poses.map(p=>[p.id,p.pose])));})();
    observer?.cost('selected_palette',performance.now()-paletteStarted);
    const tokens=owners.get(data)??new Map<string,object>();owners.set(data,tokens);
    for(const part of data.parts){
      let packStarted=observer?performance.now():0;
      const onResolved=observer?()=>{const ended=performance.now();observer.cost('selected_palette',ended-packStarted);packStarted=ended;}:undefined;
      const palette=controller?(paletteBatch?.get(controller.frame,controller.instance,binding.skinId)??controller.frame.packedPalette(controller.instance,binding.skinId)):paletteFrame?paletteFrame.playbackPackedPalette(data.source,data.sourceHash,binding.skinId,binding.state,
        tick,part.boneIds,frameCache,onResolved):new Uint8Array(new Float32Array(part.boneIds.flatMap(id=>{
          const matrix=matrices!.get(id);if(!matrix)throw Error('动画骨骼映射已失效。');return matrix;})).buffer);
      const tokenKey=JSON.stringify([key,part.partId,part.boneIds]),token=tokens.get(tokenKey)??Object.freeze({});
      tokens.set(tokenKey,token);
      requests.push({partId:part.partId,skin:{owner:token,vertices:part.vertexBytes,boneCount:part.boneIds.length,palette,
        ...(controller?{morph:{input:controller.morphInput,weights:controller.frame.morphWeights(controller.instance)}}:{})}});
      observer?.cost('selected_palette_pack',performance.now()-packStarted);
    }
  }
  return{request,state,key,frame,previous,held,requests};
}
function derivedModel(request:SelectedSkinModelRequest,entry:Entry){
  const {resource,animation,base,observer}=request,data=animation.data!;
  const derivedStarted=observer?performance.now():0;
  const parts = base.parts.map(part => {
    const lease = entry.leases.get(part.partId);
    return lease ? { ...part, deformedBuffer: lease.buffer,deformedByteOffset:lease.byteOffset,influenceBuffer: lease.influenceBuffer,
      influenceBoneIds: data.parts.find(p => p.partId === part.partId)!.boneIds,
      sortCenter: lease.bounds.min.map((v, i) => (v + lease.bounds.max[i]) / 2) } : part;
  });
  const bounds: { min: [number, number, number]; max: [number, number, number] } = {
    min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] };
  for (const mesh of resource.data!.preview.draw.geometry.meshes) {
    const partBounds = entry.leases.get(mesh.partId)?.bounds ?? mesh.bounds;
    for (let axis = 0; axis < 3; axis++) {
      bounds.min[axis] = Math.min(bounds.min[axis], partBounds.min[axis]);
      bounds.max[axis] = Math.max(bounds.max[axis], partBounds.max[axis]);
    }
  }
  observer?.cost('selected_parts_bounds',performance.now()-derivedStarted);
  return { ...base, parts, bounds };
}

/** Synchronous caller retains its original individual output acquisition path. */
export function selectedSkinModelResource(
  gl:WebGL2RenderingContext,resource:ResourceLoadState,animation:AnimationResourceState,
  drawableId:string,binding:AnimationSceneBinding,tick:number,base:ReturnType<typeof webGlModelResource>,
  frameCache?:AnimationFrameCache,paletteFrame?:SelectedFramePaletteCache,observer?:WebGlCpuPhaseObserver,
){
  const plan=modelPlan(gl,{resource,animation,drawableId,binding,tick,base,frameCache,paletteFrame,observer});
  if(plan.held){const result=derivedModel(plan.request,plan.previous!);plan.state.heldParts+=plan.previous!.leases.size;return result;}
  const leases=new Map<string,SelectedSkinLease>();
  try{
    for(const item of plan.requests){const started=observer?performance.now():0,r=item.skin;
      if(!(r.palette instanceof Uint8Array))throw Error('SELECTED_SKIN_SYNC_PALETTE_OWNERSHIP_INVALID');
      leases.set(item.partId,plan.state.pool.acquire(r.owner,r.vertices,r.boneCount,r.palette));
      observer?.cost('selected_output_acquire',performance.now()-started);}
    const entry={key:plan.key,frame:plan.frame,leases,controllerFrame:plan.request.controller?.frame},result=derivedModel(plan.request,entry);
    plan.state.entries.set(drawableId,entry);
    if(plan.previous)for(const lease of plan.previous.leases.values())lease.release();return result;
  }catch(error){for(const lease of leases.values())lease.release();throw error;}
}
/** All current admission and CPU plans precede one GPU transaction and any entry publication. */
export function selectedSkinModelsBatch(gl:WebGL2RenderingContext,requests:readonly SelectedSkinModelRequest[],gpuAllowance:number){
  const task=selectedSkinModelsTransaction(gl,requests,gpuAllowance),step=task.next();
  if(!step.done){task.return(new Map());throw Error('SELECTED_SKIN_SYNC_TRANSACTION_INCOMPLETE');}return step.value;
}
/** Internal suspended transaction. Original synchronous callers use the same validation. */
export function* selectedSkinModelsTransaction(gl:WebGL2RenderingContext,requests:readonly SelectedSkinModelRequest[],gpuAllowance:number,identity?:string):Generator<void,Map<string,ReturnType<typeof derivedModel>>,void>{
  if(requests.length>4096)throw Error('SELECTED_SKIN_BATCH_REQUEST_BUDGET');
  const ids=new Set<string>();for(const request of requests){if(ids.has(request.drawableId))throw Error('SELECTED_SKIN_BATCH_DUPLICATE_DRAWABLE');ids.add(request.drawableId);}
  const paletteBatch=createControllerSkinPaletteBatch();
  let plans:ReturnType<typeof modelPlan>[];
  try{plans=requests.map(request=>modelPlan(gl,request,paletteBatch));}
  finally{paletteBatch.clear();}
  const state=plans[0]?.state;if(!state)return new Map<string,ReturnType<typeof derivedModel>>();
  const skins=plans.flatMap(plan=>plan.requests.map(item=>item.skin));
  const observer=requests[0]?.observer,started=observer?.activeNow()??0;
  let leases:SelectedSkinLease[];
  if(identity&&skins.length){
    const candidate=state.pool.beginAsyncInstancedBatch(skins,identity,gpuAllowance);
    try{
      // Always return to input dispatch after submission, even on a fast device.
      yield;
      while(true){const result=candidate.poll(identity);if(result.status==='ready'){leases=result.value;break;}yield;}
    }finally{candidate.cancel();}
  }else leases=state.pool.acquireAll(skins,gpuAllowance);
  observer?.cost('selected_output_acquire',observer.activeNow()-started);
  const committed:typeof plans=[];
  try{
    let offset=0;
    const entries=plans.map(plan=>plan.held?plan.previous!:{key:plan.key,frame:plan.frame,controllerFrame:plan.request.controller?.frame,
      leases:new Map(plan.requests.map(item=>[item.partId,leases[offset++]]))});
    // Derived part/bounds construction can still fail; keep old entries until every result is ready.
    const results=new Map(plans.map((plan,i)=>[plan.request.drawableId,derivedModel(plan.request,entries[i])]));
    plans.forEach((plan,i)=>{if(!plan.held){state.entries.set(plan.request.drawableId,entries[i]);committed.push(plan);}});
    for(const plan of plans){if(plan.held)state.heldParts+=plan.previous!.leases.size;
      else if(plan.previous)for(const lease of plan.previous.leases.values())lease.release();}
    return results;
  }catch(error){
    for(const plan of committed){if(plan.previous)state.entries.set(plan.request.drawableId,plan.previous);else state.entries.delete(plan.request.drawableId);}
    for(const lease of leases)lease.release();throw error;
  }
}
