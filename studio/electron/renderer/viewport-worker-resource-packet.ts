import type {ResourceLoadState} from './model-resource-loader.ts';
import type {AnimationResourceState} from './animation-resource-loader.ts';
import type {ViewportWorkerResources} from './viewport-worker-content.ts';
import type {ViewportWorkerImages} from './viewport-worker-images.ts';

export type ViewportWorkerAssetSet={
  models:readonly ResourceLoadState[];animations:readonly AnimationResourceState[];
  assetSources:Readonly<Record<string,string>>;images:ReadonlyMap<string,HTMLImageElement>;
};

/** Equivalent resource selections may arrive in fresh runtime payload objects.
 * Compare their actual string sources before giving the viewport a new owner. */
export function createViewportAssetSourceVersion(){
  let current:Readonly<Record<string,string>>|undefined,count=0;
  return (next:Record<string,string>)=>{
    const keys=Object.keys(next);
    if(current&&keys.length===count&&keys.every(key=>Object.hasOwn(current!,key)&&current![key]===next[key]))return current;
    count=keys.length;current=Object.freeze(next);return current;
  };
}

/** Copy only admitted data, never loader AbortControllers/callbacks/local plans.
 * Clones belong to the pending send. Cancellation never closes loader bitmaps. */
export async function prepareViewportWorkerResourcePacket(input:ViewportWorkerAssetSet,signal:AbortSignal){
  const owned=new Set<ImageBitmap>(),clones=new Map<ImageBitmap,ImageBitmap>();
  const check=()=>{if(signal.aborted)throw Error('VIEWPORT_WORKER_RESOURCE_CANCELLED');};
  const close=()=>{for(const b of owned)if(b.width)b.close();owned.clear();};
  const copy=async(original:ImageBitmap)=>{
    check();const prior=clones.get(original);if(prior)return prior;
    const bitmap=await createImageBitmap(original,{imageOrientation:'none',premultiplyAlpha:'none',colorSpaceConversion:'none'});
    owned.add(bitmap);check();clones.set(original,bitmap);return bitmap;
  };
  try{
    check();
    if(input.models.length>16||input.animations.length>16||input.images.size>256)throw Error('VIEWPORT_WORKER_RESOURCE_BOUND');
    const resources:ViewportWorkerResources={version:'viewport-worker-resources/2',revision:1,models:[],animations:[],assetSources:{...input.assetSources}};
    for(const r of input.models){
      if(r.status!=='ready'||!r.data||!r.textures)throw Error('VIEWPORT_WORKER_MODEL_NOT_READY');
      const bindings=new Map<string,ImageBitmap>();for(const [id,bitmap] of r.textures.bindings)bindings.set(id,await copy(bitmap));
      resources.models.push({key:r.key,status:r.status,resourceId:r.resourceId,expectedArtifactHash:r.expectedArtifactHash,message:r.message,data:r.data,textures:{bindings}});
    }
    for(const r of input.animations){
      if(r.status!=='ready'||!r.data)throw Error('VIEWPORT_WORKER_ANIMATION_NOT_READY');
      resources.animations.push({key:r.key,status:r.status,resourceId:r.resourceId,expectedArtifactHash:r.expectedArtifactHash,message:r.message,data:r.data,
        controller:r.controller,binding:r.binding,constraints:r.constraints,morph:r.morph,animationLod:r.animationLod,boneLod:r.boneLod});
    }
    const images:ViewportWorkerImages={version:'viewport-worker-images/1',revision:1,entries:[]};
    for(const [path,image] of input.images){
      check();if(!image.complete||image.naturalWidth<1||image.naturalHeight<1||!Object.hasOwn(input.assetSources,path))throw Error('VIEWPORT_WORKER_IMAGE_NOT_READY');
      const bitmap=await createImageBitmap(image,{imageOrientation:'none',premultiplyAlpha:'none',colorSpaceConversion:'none'});owned.add(bitmap);check();
      const flipped=await createImageBitmap(image,{imageOrientation:'flipY',premultiplyAlpha:'none',colorSpaceConversion:'none'});owned.add(flipped);check();
      images.entries.push({path,bitmap,flipped});
    }
    check();return{resources,images,transfer:[...owned],close};
  }catch(error){close();throw error;}
}
