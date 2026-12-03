import type {WebGl3DInput} from './webgl3d-renderer.ts';
import type {RuntimeDrawableProjection} from '../../contracts/runtime-session-protocol.ts';
import {isPrivateRuntimeRenderData} from '../../workspace/native-runtime-publication.ts';
import {isOwnedNativeControllerRender} from '../../resource-validation/native-controller-render.ts';
import {prepareWebGlControllerDemand} from './webgl-controller-model-resource.ts';
import type {ControllerFrameBoundsCache} from './controller-frame-bounds-cache.ts';
import type {SelectedAnimatedModelRequest} from './webgl-animated-model-resource.ts';
import {animationResourceKey,type AnimationResourceState} from './animation-resource-loader.ts';
import {resourcePreviewKey,type ResourceLoadState} from './model-resource-loader.ts';

type Plan={requests:SelectedAnimatedModelRequest[];controllerDrawables:Map<string,RuntimeDrawableProjection>};
type Stamp=readonly unknown[];
/** Exact existing request construction; no context, GPU work or visibility test. */
export function collectControllerRequests(input:WebGl3DInput,
  resources=new Map((input.modelResources??[]).filter(r=>r.status==='ready').map(r=>[r.key,r])),
  animated=new Map((input.animationResources??[]).map(r=>[r.key,r])),limit=Infinity):Plan{
  const snapshot=input.snapshot,requests:SelectedAnimatedModelRequest[]=[],controllerDrawables=new Map<string,RuntimeDrawableProjection>();
  for(const drawable of snapshot.payload.drawables){
    if(!drawable.visible||drawable.space!=='3d'||!drawable.transform3d||drawable.animation?.schemaVersion!=='1.9.0'
      ||!drawable.asset?.projectPath.toLowerCase().endsWith('.glb'))continue;
    if(requests.length>=limit)throw Error('CPU_PREPARATION_REQUEST_LIMIT');
    const resource=resources.get(resourcePreviewKey({resourceId:drawable.asset.id,expectedArtifactHash:drawable.asset.derivedHash??drawable.asset.sourceHash}));
    if(!resource)throw Error('动画绘制资源尚未准备完成。');
    const animation=animated.get(animationResourceKey({resourceId:resource.resourceId,controller:snapshot.payload.controller?.catalog,
      expectedArtifactHash:resource.expectedArtifactHash,binding:drawable.animation,constraints:drawable.constraints,
      morph:drawable.morph,animationLod:drawable.animationLod,boneLod:drawable.boneLod}));
    if(!animation)throw Error('动画资源正在加载。');
    requests.push({resource,animation,drawableId:drawable.id,binding:drawable.animation,tick:snapshot.tick,rootMotion:drawable.rootMotion,constraints:drawable.constraints,decision:undefined});
    if(snapshot.payload.controller)controllerDrawables.set(drawable.id,drawable);
  }
  return{requests,controllerDrawables};
}

function resourceStamp(rows:readonly (ResourceLoadState|AnimationResourceState)[],out:unknown[]):boolean{
  if(rows.length>256)return false;
  out.push(rows.length);
  for(const row of rows){
    if(Object.getPrototypeOf(row)!==Object.prototype)return false;
    const keys=Reflect.ownKeys(row);if(keys.length>32)return false;out.push(row,keys.length);
    for(const key of keys){const field=Object.getOwnPropertyDescriptor(row,key)!;
      if(typeof key!=='string'||!field.enumerable||!Object.hasOwn(field,'value'))return false;
      out.push(key,field.value);
    }
  }
  return true;
}
function stamp(input:WebGl3DInput):Stamp|undefined{
  const s=input.snapshot;
  if(!input.presentationOwner||input.animationBatch?.enabled===false||s.payload.drawables.length>4096
    ||!isOwnedNativeControllerRender(s.payload.controller)||!isPrivateRuntimeRenderData(s.payload.drawables))return;
  const values:unknown[]=[input.presentationOwner,input.presentationEpoch,s.sessionId,s.generation,s.tick,s.payload.activeSceneId,s.payload.controller,s.payload.drawables];
  if(!resourceStamp(input.modelResources??[],values)||!resourceStamp(input.animationResources??[],values))return;
  return values;
}
const same=(a:Stamp,b:Stamp)=>a.length===b.length&&a.every((v,i)=>Object.is(v,b[i]));
// Speculation never replaces the normal transaction's ordered error reporting.
function safeStamp(input:WebGl3DInput){try{return stamp(input);}catch{return undefined;}}

/** Candidate only: one bounded CPU plan; the normal demand path stays authoritative. */
export class ControllerCpuPreparation {
  #entry:{stamp:Stamp;bounds:ControllerFrameBoundsCache;plan?:Plan}|undefined;
  #attempts=0;#prepared=0;#consumed=0;#discarded=0;#failed=0;#transforms=0;
  clear(){if(this.#entry?.plan)this.#discarded++;this.#entry=undefined;}
  prepare(input:WebGl3DInput,bounds:ControllerFrameBoundsCache):void{
    const key=safeStamp(input);if(!key){this.clear();return;}
    if(this.#entry&&same(this.#entry.stamp,key)&&this.#entry.bounds===bounds)return;
    this.clear();this.#entry={stamp:key,bounds};this.#attempts++;
    try{
      const plan=collectControllerRequests(input,undefined,undefined,128);
      const demand=prepareWebGlControllerDemand(plan.requests,input.snapshot.payload.controller!,input.snapshot.sessionId,input.snapshot.tick,()=>0,true,bounds);
      this.#transforms+=demand.work.jointCornerTransforms;this.#prepared++;this.#entry.plan=plan;
    }catch{this.#failed++;} // The original ordered validation reports any failure.
  }
  take(input:WebGl3DInput,bounds:ControllerFrameBoundsCache|undefined):Plan|undefined{
    const key=safeStamp(input),entry=this.#entry;
    if(!key||!entry?.plan||entry.bounds!==bounds||!same(key,entry.stamp)){this.clear();return;}
    this.#entry=undefined;this.#consumed++;return entry.plan;
  }
  report(){return{attempts:this.#attempts,prepared:this.#prepared,consumed:this.#consumed,discarded:this.#discarded,
    failed:this.#failed,jointCornerTransforms:this.#transforms,retainedRequests:this.#entry?.plan?.requests.length??0};}
}
