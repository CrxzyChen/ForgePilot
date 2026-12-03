import type {RuntimeRenderSnapshot} from '../../contracts/runtime-session-protocol.ts';
import type {SelectedAnimatedModelRequest} from './webgl-animated-model-resource.ts';
import type {NativeControllerPaletteFrame} from '../../animation/native-controller-palette.ts';
import {ownNativeControllerRender} from '../../resource-validation/native-controller-render.ts';
import {isOwnedControllerPresentationResource,type NativeControllerPresentationResource} from './native-controller-presentation-resource.ts';
import {selectedSkinModelsTransaction,type SelectedSkinModelRequest} from './selected-skin-model-resource.ts';
import {webGlModelResource} from './webgl-model-resource.ts';
import type {WebGlCpuPhaseObserver} from './webgl-cpu-phase-observer.ts';
import type {RenderBounds} from '../../engine-math/conservative-frustum.ts';
import type {ControllerFrameBoundsCache} from './controller-frame-bounds-cache.ts';

type Packet=NonNullable<RuntimeRenderSnapshot['payload']['controller']>;
type State={generation:string;resource:NativeControllerPresentationResource;actors:Map<string,NativeControllerPaletteFrame>};
const packets=new WeakMap<object,Packet>(),states=new WeakMap<WebGL2RenderingContext,State>();
const demandFrames=new WeakMap<object,WeakMap<NativeControllerPresentationResource,NativeControllerPaletteFrame>>();
const demandOwners=new WeakMap<ControllerDemand,{packet:Packet;resource:NativeControllerPresentationResource}>();
const matchedCatalogs=new WeakMap<object,WeakSet<NativeControllerPresentationResource>>();
function matchesCatalog(cold:NativeControllerPresentationResource,catalog:Packet['catalog']){
 let matched=matchedCatalogs.get(catalog);if(!matched){matched=new WeakSet();matchedCatalogs.set(catalog,matched);}if(matched.has(cold))return true;
 if(JSON.stringify(cold.catalog)!==JSON.stringify(catalog))return false;matched.add(cold);return true;
}
export type ControllerDemand={frame:NativeControllerPaletteFrame;bounds:ReadonlyMap<string,RenderBounds>;needed:ReadonlySet<string>;
  work:{parts:number;jointCornerTransforms:number;actors:number;excludedActors:number;mainConsumers:number;shadowConsumers:number}};
function packetFor(raw:Packet,session:string,tick:number){
 let packet=packets.get(raw);if(!packet){packet=ownNativeControllerRender(raw);packets.set(raw,packet);}
 if(packet.observation.session!==session||packet.observation.tick!==tick)throw Error('NATIVE_CONTROLLER_VIEWPORT_IDENTITY_INVALID');return packet;
}
/** Whole CPU demand validation precedes any skin/morph GPU transaction. */
export function prepareWebGlControllerDemand(requests:readonly SelectedAnimatedModelRequest[],raw:Packet,session:string,tick:number,
 test:(request:SelectedAnimatedModelRequest,bounds:RenderBounds)=>0|1|2|3,forceFull=false,frameBounds?:ControllerFrameBoundsCache):ControllerDemand{
 const packet=packetFor(raw,session,tick),resource=requests[0]?.animation.controllerPresentation;
 if(!resource||!isOwnedControllerPresentationResource(resource))throw Error('NATIVE_CONTROLLER_VIEWPORT_RESOURCE_UNAVAILABLE');
 const seen=new Set<string>(),actors=new Set<string>(),known=new Set(packet.observation.actors.map(a=>a.instance));
 for(const request of requests){const cold=request.animation.controllerPresentation,part=packet.catalog.parts.find(p=>p.resource===request.resource.resourceId&&p.skinId===request.binding.skinId);
  if(seen.has(request.drawableId)||!known.has(request.binding.state.instanceId)||request.tick!==tick||request.binding.schemaVersion!=='1.9.0'
    ||request.animation.status!=='ready'||request.resource.status!=='ready'||!request.animation.data||!cold||!isOwnedControllerPresentationResource(cold)
    ||!matchesCatalog(cold,packet.catalog)||!part||part.sourceHash!==request.resource.expectedArtifactHash
    ||part.animationHash!==request.binding.sourceHash||part.animationPath!==request.binding.sourcePath||request.rootMotion||request.constraints)
   throw Error('NATIVE_CONTROLLER_VIEWPORT_REQUEST_INVALID');seen.add(request.drawableId);actors.add(request.binding.state.instanceId);
 }
 let frames=demandFrames.get(raw);if(!frames){frames=new WeakMap();demandFrames.set(raw,frames);}let frame=frames.get(resource);
 if(!frame){frame=resource.palette.prepare(packet.observation.actors,tick);frames.set(resource,frame);}
 const bounds=new Map<string,RenderBounds>(),needed=new Set<string>();let transforms=0,main=0,shadow=0;
 // Complete the bounds candidate before callbacks can admit any cold materials.
 frameBounds?.begin();
 for(const request of requests){const cold=request.animation.controllerPresentation!.bounds,instance=request.binding.state.instanceId,skin=request.binding.skinId;
  const result=frameBounds?frameBounds.transformed(cold,frame,instance,skin):cold.transformed(frame.packedPalette(instance,skin));bounds.set(request.drawableId,result.bounds);transforms+=result.jointCornerTransforms;}
 for(const request of requests){const mask=test(request,bounds.get(request.drawableId)!);if(!Number.isInteger(mask)||mask<0||mask>3)throw Error('NATIVE_CONTROLLER_VIEWPORT_DEMAND_INVALID');
  if(mask||forceFull)needed.add(request.binding.state.instanceId);if(mask&1)main++;if(mask&2)shadow++;
 }
 const result={frame,bounds,needed,work:{parts:requests.length,jointCornerTransforms:transforms,actors:actors.size,excludedActors:actors.size-needed.size,mainConsumers:main,shadowConsumers:shadow}};
 demandOwners.set(result,{packet,resource});return result;
}
export function clearWebGlControllerModels(gl:WebGL2RenderingContext){states.delete(gl);}
/** Explicit full-controller presentation; no basic clip/graph/IK evaluation. */
export function prepareWebGlControllerModels(gl:WebGL2RenderingContext,requests:readonly SelectedAnimatedModelRequest[],raw:Packet,
  generation:string,session:string,tick:number,gpuAllowance:number,observer?:WebGlCpuPhaseObserver,demand?:ControllerDemand){
  const task=controllerModelsTransaction(gl,requests,raw,generation,session,tick,gpuAllowance,observer,demand),step=task.next();
  if(!step.done){task.return(new Map());throw Error('NATIVE_CONTROLLER_SYNC_TRANSACTION_INCOMPLETE');}return step.value;
}
export function* controllerModelsTransaction(gl:WebGL2RenderingContext,requests:readonly SelectedAnimatedModelRequest[],raw:Packet,
  generation:string,session:string,tick:number,gpuAllowance:number,observer?:WebGlCpuPhaseObserver,demand?:ControllerDemand,identity?:string):Generator<void,Map<string,ReturnType<typeof webGlModelResource>>,void>{
  let packet=packets.get(raw);
  if(!packet){packet=ownNativeControllerRender(raw);packets.set(raw,packet);}
  if(packet.observation.session!==session||packet.observation.tick!==tick)
    throw Error('NATIVE_CONTROLLER_VIEWPORT_IDENTITY_INVALID');
  if(!requests.length){states.delete(gl);return new Map<string,ReturnType<typeof webGlModelResource>>();}
  const resource=requests[0]!.animation.controllerPresentation;
  if(!resource||!isOwnedControllerPresentationResource(resource))throw Error('NATIVE_CONTROLLER_VIEWPORT_RESOURCE_UNAVAILABLE');
  if(demand){const owner=demandOwners.get(demand);if(owner?.packet!==packet||owner.resource!==resource)throw Error('NATIVE_CONTROLLER_VIEWPORT_DEMAND_INVALID');}
  const c=packet.catalog,rc=resource.catalog;
  if(c.controllerHash!==rc.controllerHash||c.controllerPath!==rc.controllerPath||c.baseHash!==rc.baseHash||c.basePath!==rc.basePath
    ||c.poseSourceHash!==rc.poseSourceHash||c.constraintHash!==rc.constraintHash||c.morphHash!==rc.morphHash)
    throw Error('NATIVE_CONTROLLER_VIEWPORT_RESOURCE_INVALID');
  const known=new Map(packet.observation.actors.map(p=>[p.instance,p]));
  const decisions=new Map<string,NonNullable<SelectedAnimatedModelRequest['decision']>>();
  for(const request of requests){
    const cold=request.animation.controllerPresentation,actor=request.binding.state.instanceId,d=request.decision;
    const sourceHash=request.binding.schemaVersion==='1.9.0'?request.binding.sourceHash:undefined;
    if(request.animation.status!=='ready'||request.resource.status!=='ready'||!request.animation.data||!cold||!isOwnedControllerPresentationResource(cold)
      ||request.binding.schemaVersion!=='1.9.0'||request.tick!==tick||(!d&&(!demand||demand.needed.has(actor)))||!known.has(actor)||request.rootMotion||request.constraints
      ||cold.catalog.controllerHash!==rc.controllerHash||cold.catalog.baseHash!==rc.baseHash
      ||!c.parts.some(p=>p.resource===request.resource.resourceId&&p.sourceHash===request.resource.expectedArtifactHash
        &&p.skinId===request.binding.skinId&&p.animationPath===request.binding.sourcePath&&p.animationHash===sourceHash))
      throw Error('NATIVE_CONTROLLER_VIEWPORT_REQUEST_INVALID');
    const previous=decisions.get(actor);
    if(previous&&d&&(previous.refresh!==d.refresh||previous.sampledTick!==d.sampledTick||previous.cadence!==d.cadence))
      throw Error('NATIVE_CONTROLLER_VIEWPORT_PART_DECISION_INVALID');
    if(d)decisions.set(actor,d);
  }
  const old=states.get(gl),same=old?.generation===generation&&old.resource===resource;
  const actors=new Map<string,NativeControllerPaletteFrame>();
  const requested=new Set(requests.map(r=>r.binding.state.instanceId));
  const refreshed=[...requested].filter(actor=>{
    const d=decisions.get(actor);
    const prior=same?old.actors.get(actor):undefined;
    if(prior&&demand&&!demand.needed.has(actor)){actors.set(actor,prior);return false;}
    if(prior&&d&&!d.refresh&&prior.tick===d.sampledTick){actors.set(actor,prior);return false;}
    if(d?.sampledTick!==tick&&!(demand&&!demand.needed.has(actor)&&!prior))throw Error('NATIVE_CONTROLLER_VIEWPORT_HELD_FRAME_MISSING');
    return true;
  }).map(actor=>known.get(actor)!);
  const started=observer?performance.now():0;
  const frame=refreshed.length?(demand?.frame??resource.palette.prepare(refreshed,tick)):undefined;
  if(frame){for(const pose of refreshed)actors.set(pose.instance,frame);
    for(const[name,value]of Object.entries(frame.report()))observer?.count('controller_'+name,value);}
  observer?.cost('controller_palette',performance.now()-started);
  const plans:SelectedSkinModelRequest[]=requests.map(request=>{
    const instance=request.binding.state.instanceId,frame=actors.get(instance)!;
    return{...request,tick:frame.tick,base:webGlModelResource(gl,request.resource),observer,
      controller:{catalog:rc,frame,instance,morphInput:request.animation.controllerPresentation!.morph}};
  });
  // A failed whole GPU transaction leaves the prior owned actor frames intact.
  const result=yield* selectedSkinModelsTransaction(gl,plans,gpuAllowance,identity);
  if(demand)for(const request of requests)if(!demand.needed.has(request.binding.state.instanceId)){
    const binding=result.get(request.drawableId);if(!binding)throw Error('NATIVE_CONTROLLER_VIEWPORT_BATCH_MISSING');
    const bounds=demand.bounds.get(request.drawableId)!;result.set(request.drawableId,{...binding,bounds:{min:[...bounds.min] as [number,number,number],max:[...bounds.max] as [number,number,number]}});
  }
  states.set(gl,{generation,resource,actors});
  return result;
}
