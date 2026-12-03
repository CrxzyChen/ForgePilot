import {NativeRenderEncoder,NativeRenderDecoder} from '../../presentation/native-render-bridge.ts';
import {packNativeControllerRenderPatch} from '../../presentation/native-controller-render-transport.ts';
import {NativeWorkerControllerLayoutEncoder} from '../../presentation/native-worker-controller-layout.ts';
import {NativeWorkerRenderFieldEncoder} from '../../presentation/native-worker-render-fields.ts';
import {createRuntimeRenderPayloadOwner} from '../../workspace/native-runtime-publication.ts';
import {RUNTIME_PROTOCOL_VERSION,type RuntimeRenderSnapshot} from '../../contracts/runtime-session-protocol.ts';
import type {NativeWorkerRenderDelivery} from '../../contracts/native-worker-render-delivery.ts';
import {modelResourceUsage,type ResourceLoadState} from './model-resource-loader.ts';
import type {AnimationResourceState} from './animation-resource-loader.ts';
import {NativeControllerPresentationResource} from './native-controller-presentation-resource.ts';

type Model = Omit<ResourceLoadState,'textures'> & {textures?:{bindings:Map<string,ImageBitmap>}};
type Animation = Omit<AnimationResourceState,'controllerPresentation'>;
export type ViewportWorkerResources = {
  version:'viewport-worker-resources/1'|'viewport-worker-resources/2'; revision:number;
  models:Model[]; animations:Animation[]; assetSources:Record<string,string>;
};
export type ViewportWorkerIdentity = {session:string;revision:string;generation:number};
export type ViewportWorkerFrame = {
  version:'viewport-worker-frame/1';serial:number;resourceRevision:number;identity:ViewportWorkerIdentity;
  snapshot:Omit<RuntimeRenderSnapshot,'payload'>;render:NativeWorkerRenderDelivery|null|undefined;
};
const validRevision=(value:number)=>Number.isSafeInteger(value)&&value>0;
const sameIdentity=(a:ViewportWorkerIdentity,b:ViewportWorkerIdentity)=>a.session===b.session&&a.revision===b.revision&&a.generation===b.generation;
function identity(value:ViewportWorkerIdentity){
  if(!value||typeof value.session!=='string'||!/^session:[a-z0-9][a-z0-9_./-]*$/u.test(value.session)||value.session.length>160||
    typeof value.revision!=='string'||!value.revision.length||value.revision.length>256||!Number.isSafeInteger(value.generation)||value.generation<0)
    throw Error('VIEWPORT_WORKER_IDENTITY');
}
function keys(value:object,expected:string[]){
  if(!value||typeof value!=='object'||Reflect.ownKeys(value).length!==expected.length||expected.some(key=>!Object.hasOwn(value,key)))throw Error('VIEWPORT_WORKER_FIELDS');
}
/** Count the structured data retained by this receiver; no caller object history. */
function resourceBytes(value:unknown):number{
  const pending=[value],seen=new WeakSet<object>();let bytes=0,objects=0;
  while(pending.length){
    const v=pending.pop();bytes+=8;
    if(typeof v==='string')bytes+=v.length*2;
    else if(typeof v==='function'||typeof v==='symbol'||typeof v==='bigint')throw Error('VIEWPORT_WORKER_RESOURCE_DATA');
    else if(v&&typeof v==='object'&&!seen.has(v)){
      seen.add(v);if(++objects>500000)throw Error('VIEWPORT_WORKER_RESOURCE_BOUND');bytes+=64;
      if(v instanceof ArrayBuffer)bytes+=v.byteLength;
      else if(ArrayBuffer.isView(v))bytes+=v.byteLength;
      else{
        if(!Array.isArray(v)&&Object.getPrototypeOf(v)!==Object.prototype&&Object.getPrototypeOf(v)!==null)throw Error('VIEWPORT_WORKER_RESOURCE_DATA');
        for(const [key,child] of Object.entries(v)){bytes+=key.length*2;pending.push(child);}
      }
    }
    if(bytes>128*1024*1024)throw Error('VIEWPORT_WORKER_RESOURCE_BOUND');
  }
  return bytes;
}

/** Installed private receiver only. Takes ownership of cloned resource data and
 * bitmaps. The viewport must retire its active GPU transaction before replacing
 * this revision; this owner itself never stores or exposes a GPU handle. */
export class ViewportWorkerResourceOwner {
  #current:{revision:number;models:ResourceLoadState[];animations:AnimationResourceState[];assetSources:Record<string,string>;bitmaps:Set<ImageBitmap>;bytes:number;decoded:number;gpu:number}|undefined;
  #closed=false;
  get work(){const v=this.#current;return{revision:v?.revision??0,models:v?.models.length??0,animations:v?.animations.length??0,bitmaps:v?.bitmaps.size??0,bytes:v?.bytes??0,decodedBytes:v?.decoded??0,gpuBytes:v?.gpu??0};}
  current(revision:number){if(this.#closed||!this.#current||revision!==this.#current.revision)throw Error('VIEWPORT_WORKER_RESOURCE_REVISION');return this.#current;}
  install(packet:ViewportWorkerResources){
    const incoming=new Set<ImageBitmap>();
    // Capture handles before validation so a rejected complete packet is retired.
    if(Array.isArray(packet?.models))for(const model of packet.models)if(model?.textures?.bindings instanceof Map)
      for(const bitmap of model.textures.bindings.values())if(typeof ImageBitmap!=='undefined'&&bitmap instanceof ImageBitmap)incoming.add(bitmap);
    try{
      if(this.#closed)throw Error('VIEWPORT_WORKER_CLOSED');
      keys(packet,['version','revision','models','animations','assetSources']);
      if(!['viewport-worker-resources/1','viewport-worker-resources/2'].includes(packet.version)||!validRevision(packet.revision)||packet.revision<=(this.#current?.revision??0))throw Error('VIEWPORT_WORKER_RESOURCE_REVISION');
      if(!Array.isArray(packet.models)||!Array.isArray(packet.animations)||packet.models.length>16||packet.animations.length>16||
        !packet.assetSources||typeof packet.assetSources!=='object'||Array.isArray(packet.assetSources)||Object.values(packet.assetSources).some(v=>typeof v!=='string'))throw Error('VIEWPORT_WORKER_RESOURCE_BOUND');
      let bytes=resourceBytes(packet.assetSources),decoded=0,gpu=0;
      const modelKeys=new Set<string>(),animationKeys=new Set<string>();
      const models=packet.models.map(model=>{
        if(!model||model.status!=='ready'||!model.data||!model.textures||!(model.textures.bindings instanceof Map)||
          typeof model.key!=='string'||model.key.length>32768||modelKeys.has(model.key)||model.key!==model.resourceId+'@'+model.expectedArtifactHash)throw Error('VIEWPORT_WORKER_MODEL');
        modelKeys.add(model.key);const {textures,...data}=model;bytes+=resourceBytes(data);
        const usage=modelResourceUsage(model.data);decoded+=usage.decoded;gpu+=usage.gpu;
        const images=new Map(model.data.preview.images.map(image=>[image.sha256,image]));
        const expected=new Map(model.data.preview.draw.textures.map(t=>[t.resourceId,images.get(t.imageHash)]));
        if(expected.size!==model.data.preview.draw.textures.length||textures.bindings.size!==expected.size||[...textures.bindings].some(([id,b])=>{
          const image=expected.get(id);return !image||!incoming.has(b)||b.width<1||b.height<1||b.width!==image.width||b.height!==image.height;
        }))throw Error('VIEWPORT_WORKER_TEXTURE');
        return {...data,textures:{bindings:textures.bindings,close:()=>{}}};
      });
      const animations=packet.animations.map(animation=>{
        if(!animation||animation.status!=='ready'||!animation.data||(packet.version==='viewport-worker-resources/1'&&!animation.controller)||typeof animation.key!=='string'||animation.key.length>32768||animationKeys.has(animation.key))throw Error('VIEWPORT_WORKER_ANIMATION');
        animationKeys.add(animation.key);bytes+=resourceBytes(animation);
        return {...animation,controllerPresentation:animation.controller?new NativeControllerPresentationResource(animation.data,animation.controller):undefined};
      });
      if(!Number.isSafeInteger(bytes)||bytes>128*1024*1024||!Number.isSafeInteger(decoded)||decoded>256*1024*1024||!Number.isSafeInteger(gpu)||gpu>384*1024*1024)throw Error('VIEWPORT_WORKER_RESOURCE_BOUND');
      const previous=this.#current;
      this.#current={revision:packet.revision,models,animations,assetSources:packet.assetSources,bitmaps:incoming,bytes,decoded,gpu};
      for(const bitmap of previous?.bitmaps??[])if(!incoming.has(bitmap))bitmap.close();
    }catch(error){for(const bitmap of incoming)if(!this.#current?.bitmaps.has(bitmap))bitmap.close();throw error;}
  }
  dispose(){if(this.#closed)return;this.#closed=true;const old=this.#current;this.#current=undefined;for(const bitmap of old?.bitmaps??[])bitmap.close();}
}

/** Private transfer producer. It owns a previous immutable baseline, never live
 * simulation state. A failed send invalidates the owning channel, not this frame. */
export class ViewportWorkerFrameEncoder {
  #encoder=new NativeRenderEncoder();#layout=new NativeWorkerControllerLayoutEncoder();#fields=new NativeWorkerRenderFieldEncoder();#serial=0;
  readonly #identity:ViewportWorkerIdentity;
  constructor(owner:ViewportWorkerIdentity){identity(owner);this.#identity={...owner};}
  encode(snapshot:RuntimeRenderSnapshot,resourceRevision:number):ViewportWorkerFrame{
    if(!validRevision(resourceRevision)||snapshot.sessionId!==this.#identity.session||snapshot.generation!==this.#identity.generation)throw Error('VIEWPORT_WORKER_IDENTITY');
    // Host-only observations must stay attached to the original host snapshot.
    // Structural typing does not remove those extra fields at runtime.
    const {payload,protocolVersion,kind,sessionId,generation,sequence,tick,correlationId}=snapshot;
    const header={protocolVersion,kind,sessionId,generation,sequence,tick,...(correlationId===undefined?{}:{correlationId})};
    const render=this.#fields.encode(this.#layout.encode(packNativeControllerRenderPatch(this.#encoder.encode(payload))),{session:this.#identity.session,revision:this.#identity.revision,tick:snapshot.tick});
    if(!Number.isSafeInteger(++this.#serial))throw Error('VIEWPORT_WORKER_SERIAL');
    return{version:'viewport-worker-frame/1',serial:this.#serial,resourceRevision,identity:{...this.#identity},snapshot:header,render};
  }
}

/** Full installed numeric/patch admission with immutable presentation leaves.
 * Any failed frame poisons the owner; no continuation after partial decoder work. */
export class ViewportWorkerFrameOwner {
  #decoder:NativeRenderDecoder|undefined=new NativeRenderDecoder('native-presentation-transfer/1');
  #own=createRuntimeRenderPayloadOwner('message-port-transfer/1');
  #serial=0;#tick=-1;#sequence=-1;readonly #identity:ViewportWorkerIdentity;
  constructor(owner:ViewportWorkerIdentity){identity(owner);this.#identity={...owner};}
  get work(){return{frames:this.#serial,tick:this.#tick,failedOrClosed:!this.#decoder};}
  accept(frame:ViewportWorkerFrame,resources:ViewportWorkerResourceOwner):RuntimeRenderSnapshot{
    if(!this.#decoder)throw Error('VIEWPORT_WORKER_FRAME_CLOSED');
    try{
      keys(frame,['version','serial','resourceRevision','identity','snapshot','render']);
      const header=frame.snapshot;
      keys(frame.identity,['session','revision','generation']);
      keys(header,['protocolVersion','kind','sessionId','generation','sequence','tick',...(Object.hasOwn(header??{},'correlationId')?['correlationId']:[])]);
      if(frame.version!=='viewport-worker-frame/1'||!Number.isSafeInteger(frame.serial)||frame.serial!==this.#serial+1||!sameIdentity(frame.identity,this.#identity)||
        !header||header.protocolVersion!==RUNTIME_PROTOCOL_VERSION||header.kind!=='render.snapshot'||header.sessionId!==this.#identity.session||header.generation!==this.#identity.generation||
        !Number.isSafeInteger(header.tick)||header.tick<this.#tick||header.tick<0||!Number.isSafeInteger(header.sequence)||header.sequence<=this.#sequence||Object.hasOwn(header,'payload'))throw Error('VIEWPORT_WORKER_FRAME_IDENTITY');
      resources.current(frame.resourceRevision);
      this.#decoder.apply(frame.render,{session:this.#identity.session,revision:this.#identity.revision,tick:header.tick});
      const payload=this.#decoder.payload;if(!payload)throw Error('VIEWPORT_WORKER_FRAME_EMPTY');
      if(payload.controller&&(payload.controller.observation.session!==this.#identity.session||payload.controller.observation.revision!==this.#identity.revision||payload.controller.observation.tick!==header.tick))throw Error('VIEWPORT_WORKER_FRAME_IDENTITY');
      const snapshot=Object.freeze({...header,payload:this.#own(payload)});
      this.#serial=frame.serial;this.#tick=header.tick;this.#sequence=header.sequence;return snapshot;
    }catch(error){this.dispose();throw error;}
  }
  dispose(){this.#decoder=undefined;}
}
