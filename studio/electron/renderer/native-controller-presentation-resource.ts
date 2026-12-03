import type {AnimationResourcePreview} from '../model-import-preview-requests.ts';
import type {NativeControllerResourceCatalog} from '../../contracts/native-controller-resources.ts';
import {NativeControllerPalettePlan} from '../../animation/native-controller-palette.ts';
import {compileNativeControllerMorphGpuInput,nativeControllerMorphGpuPart} from '../../animation/native-controller-morph-gpu.ts';
import type {NativeControllerMorphGpuInput} from '../../contracts/native-controller-morph-gpu.ts';
import {NativeControllerBounds} from '../../animation/native-controller-bounds.ts';
import {copyNativeControllerResourceCatalog} from '../../resource-validation/native-controller-render.ts';

const admitted=new WeakSet<NativeControllerPresentationResource>();
export const isOwnedControllerPresentationResource=(value:NativeControllerPresentationResource)=>admitted.has(value);
/** Cold worker-verified inputs become private resident packing plans once per revision. */
export class NativeControllerPresentationResource {
  readonly catalog:NativeControllerResourceCatalog;
  readonly palette:NativeControllerPalettePlan;
  readonly morph:NativeControllerMorphGpuInput;
  readonly bounds:NativeControllerBounds;
  constructor(data:AnimationResourcePreview,expected:NativeControllerResourceCatalog) {
    const received=data.controller;
    if(!received||received.version!=='native-controller-resource-preview/1'||JSON.stringify(received.catalog)!==JSON.stringify(expected)
      ||data.machine||data.layerStack||data.retarget||data.morph||data.constraints||data.animationLod||data.boneLod)
      throw Error('NATIVE_CONTROLLER_PRESENTATION_RESOURCE_INVALID');
    this.catalog=copyNativeControllerResourceCatalog(received.catalog);
    const part=this.catalog.parts.find(p=>p.resource===data.resourceId&&p.skinId===data.skinId);
    if(!part||data.sourceHash!==part.animationHash||data.artifactHash!==part.sourceHash||data.parts.length!==1
      ||data.parts[0]!.vertexCount!==part.cornerCount||!data.guards.some(g=>g.path===this.catalog.controllerPath&&g.sha256===this.catalog.controllerHash)
      ||!data.guards.some(g=>g.path===this.catalog.basePath&&g.sha256===this.catalog.baseHash))
      throw Error('NATIVE_CONTROLLER_PRESENTATION_RESOURCE_INVALID');
    const profile=received.morphProfile as {cornerIds?:unknown};
    if(!Array.isArray(profile.cornerIds)||JSON.stringify(data.parts[0]!.renderVertexIds)!==JSON.stringify(profile.cornerIds.slice(part.firstCorner,part.firstCorner+part.cornerCount)))
      throw Error('NATIVE_CONTROLLER_PRESENTATION_RESOURCE_INVALID');
    const full=compileNativeControllerMorphGpuInput(received.morphProfile,this.catalog.morphHash,this.catalog.baseHash);
    this.morph=nativeControllerMorphGpuPart(full,part.firstCorner,part.cornerCount);
    this.bounds=new NativeControllerBounds(data.parts[0]!.vertexBytes,this.morph);
    this.palette=new NativeControllerPalettePlan(data.source.skins,received.actorIds,{poseSourceHash:this.catalog.poseSourceHash,
      constraintHash:this.catalog.constraintHash,morphHash:this.catalog.morphHash,baseHash:this.catalog.baseHash,targetIds:full.targetIds},this.catalog.parts.length as 1|4);
    if(!this.palette.boneIds(part.skinId).every((id,i)=>id===data.parts[0]!.boneIds[i]))
      throw Error('NATIVE_CONTROLLER_PRESENTATION_RESOURCE_INVALID');
    for(const p of this.catalog.parts)Object.freeze(p);Object.freeze(this.catalog.parts);Object.freeze(this.catalog);
    admitted.add(this);Object.freeze(this);
  }
}
