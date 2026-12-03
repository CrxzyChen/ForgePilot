import { utf8ByteLength } from './utf8.ts';
import { ProjectError } from './project.ts';
import { assertJsonReturnBudget } from './json-return-budget.ts';

export type PlayerFrameUploadSnapshot = {
  format: 'native-player-frame-upload-events/1';
  context: {sourceSession:string|null;sourceGeneration:number|null;sourceTick:number|null;sceneId:string|null;deviceGeneration:number;renderAttempt:number};
  contextAppliesTo: 'all-events-in-this-attempt';
  contextMeaning: 'COMMITTED_PRESENTATION_NOT_RESOURCE_IMPORT_TIME_OR_CAUSAL_REFERRER';
  events: {category:string;operation:'buffer-initialize'|'buffer-write'|'texture-write';payloadBytes:number;resource:{kind:'engine'|'image'|'font';id:string;contentSha256?:string}|{unavailable:'UI_IMAGE_IDENTITY_UNAVAILABLE'};texture:{width:number;height:number;mipLevel:0;colorSpace:'srgb'}|null;attribution:'SHARED_RESOURCE_CALL_NOT_UNIQUE_DRAW_OR_CAUSAL_SOURCE'}[];
  complete:boolean;droppedEvents:number;maxEvents:256;maxReturnedBytes:524288;timing:'CPU_API_CALLS_NOT_GPU_COMPLETION';outcome:'PRESENTED_OR_OFFSCREEN_RENDERED'|'DEFERRED'|'FAILED';error:string|null;errorTruncated:boolean;excludes:string[];qualification:'NOT_EVALUATED';
};
export type PlayerAnimationUploadResource = {kind:'animation-derived';animationId:string;skinId:string;meshId:string;sourceSha256:string;meshSha256:string;meaning:'ADMITTED_DERIVATION_INPUTS_NOT_UPLOADED_BYTES_HASH'}|{unavailable:'ANIMATION_DERIVATION_IDENTITY_UNAVAILABLE'};
export type PlayerFrameUploadSnapshotV2 = Omit<PlayerFrameUploadSnapshot,'format'|'events'> & {
  format:'native-player-frame-upload-events/2';
  events:(PlayerFrameUploadSnapshot['events'][number]|{category:'animation-skin-vertices'|'animation-skin-palette'|'animation-original-attributes';operation:'buffer-initialize';payloadBytes:number;resource:PlayerAnimationUploadResource;texture:null;attribution:'SHARED_RESOURCE_CALL_NOT_UNIQUE_DRAW_OR_CAUSAL_SOURCE'})[];
};
export type PlayerFrameUploadObservation = PlayerFrameUploadSnapshot|PlayerFrameUploadSnapshotV2;
const failure=()=>new ProjectError('PLAYER_CONTROL_PROTOCOL','Invalid frame CPU upload observation.');
const invalid=():never=>{throw failure();};
function exact(value:unknown,keys:string[]):Record<string,unknown>{if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).length!==keys.length||Object.keys(value).some(k=>!keys.includes(k)))return invalid();return value as Record<string,unknown>;}
const uint=(v:unknown):v is number=>Number.isSafeInteger(v)&&Number(v)>=0;
const semantic=(v:unknown,prefix:string):v is string=>typeof v==='string'&&utf8ByteLength(v)<=4096&&v.startsWith(prefix)&&/^[a-z][a-z0-9_-]*:[a-z0-9][a-z0-9_./-]*$/u.test(v);
const hash=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{64}$/u.test(v);
const excludes=['renderer-construction-before-request','sprite-static-mesh-controller-upload-families','selected-animation-derived-uploads','gpu-generated-data-allocation-only-copies-readback','uncovered-other-upload-sites'];
const excludesV2=['renderer-construction-before-request','sprite-static-mesh-controller-upload-families','nonselected-animation-derived-uploads','animation-static-prototype-uploads','gpu-generated-data-allocation-only-copies-readback','uncovered-other-upload-sites'];
const animationSizes:Record<string,[number,number]>={'animation-skin-vertices':[128,1000000],'animation-skin-palette':[64,16384],'animation-original-attributes':[60,1000000]};
const sizes:Record<string,number>={'camera2d-uniform':32,'scene3d-uniform':128,'point-light-uniform':128,'shadow-matrix':64,'shadow-settings':16,'shadow-fallback-instance':148};
/** Validates detached claims; it neither authenticates resource files nor establishes causality. */
export function validatePlayerFrameUploadSnapshot(value:unknown):asserts value is PlayerFrameUploadSnapshot{
  validate(value,1);
}
export function validatePlayerFrameUploadSnapshotV2(value:unknown):asserts value is PlayerFrameUploadSnapshotV2{
  validate(value,2);
}
function validate(value:unknown,version:1|2):void{
  assertJsonReturnBudget(value,524288,{exceeded:failure,invalid:failure});
  const v=exact(value,['format','context','contextAppliesTo','contextMeaning','events','complete','droppedEvents','maxEvents','maxReturnedBytes','timing','outcome','error','errorTruncated','excludes','qualification']);
  if(v.format!==`native-player-frame-upload-events/${version}`||v.contextAppliesTo!=='all-events-in-this-attempt'||v.contextMeaning!=='COMMITTED_PRESENTATION_NOT_RESOURCE_IMPORT_TIME_OR_CAUSAL_REFERRER'||v.maxEvents!==256||v.maxReturnedBytes!==524288||v.timing!=='CPU_API_CALLS_NOT_GPU_COMPLETION'||v.qualification!=='NOT_EVALUATED'||JSON.stringify(v.excludes)!==JSON.stringify(version===1?excludes:excludesV2)||!uint(v.droppedEvents)||v.complete!==(v.droppedEvents===0)||!Array.isArray(v.events)||v.events.length>256||!['PRESENTED_OR_OFFSCREEN_RENDERED','DEFERRED','FAILED'].includes(v.outcome as string)||typeof v.errorTruncated!=='boolean')return invalid();
  if(v.outcome==='FAILED'){
    if(typeof v.error!=='string'||/[\p{Cs}]/u.test(v.error)||Array.from(v.error).length>1024||(v.errorTruncated&&Array.from(v.error).length!==1024))return invalid();
  }else if(v.error!==null||v.errorTruncated)return invalid();
  const c=exact(v.context,['sourceSession','sourceGeneration','sourceTick','sceneId','deviceGeneration','renderAttempt']);
  if((c.sourceSession!==null&&!semantic(c.sourceSession,'session:'))||(c.sceneId!==null&&!semantic(c.sceneId,''))||!uint(c.deviceGeneration)||c.deviceGeneration===0||!uint(c.renderAttempt)||c.renderAttempt===0)return invalid();
  for(const k of ['sourceGeneration','sourceTick'])if(c[k]!==null&&!uint(c[k]))return invalid();
  for(const raw of v.events){
    const e=exact(raw,['category','operation','payloadBytes','resource','texture','attribution']);
    if(!uint(e.payloadBytes)||e.payloadBytes===0||e.attribution!=='SHARED_RESOURCE_CALL_NOT_UNIQUE_DRAW_OR_CAUSAL_SOURCE')return invalid();
    if(version===2&&typeof e.category==='string'&&Object.hasOwn(animationSizes,e.category)){
      const [stride,count]=animationSizes[e.category]!;
      if(e.operation!=='buffer-initialize'||e.texture!==null||e.payloadBytes%stride!==0||e.payloadBytes>stride*count)return invalid();
      if(e.resource&&typeof e.resource==='object'&&'unavailable' in e.resource){
        if(exact(e.resource,['unavailable']).unavailable!=='ANIMATION_DERIVATION_IDENTITY_UNAVAILABLE')return invalid();
      }else{
        const r=exact(e.resource,['kind','animationId','skinId','meshId','sourceSha256','meshSha256','meaning']);
        if(r.kind!=='animation-derived'||!semantic(r.animationId,'')||!semantic(r.skinId,'')||!semantic(r.meshId,'')||!hash(r.sourceSha256)||!hash(r.meshSha256)||r.meaning!=='ADMITTED_DERIVATION_INPUTS_NOT_UPLOADED_BYTES_HASH')return invalid();
      }
    }else if(e.category==='ui-image-texture'||e.category==='ui-glyph-texture'){
      const t=exact(e.texture,['width','height','mipLevel','colorSpace']);
      if(e.operation!=='texture-write'||!uint(t.width)||!uint(t.height)||t.width===0||t.height===0||t.width>0xffffffff||t.height>0xffffffff||t.mipLevel!==0||t.colorSpace!=='srgb'||!Number.isSafeInteger(t.width*t.height*4)||e.payloadBytes!==t.width*t.height*4)return invalid();
      if(e.category==='ui-image-texture'&&e.resource&&typeof e.resource==='object'&&'unavailable' in e.resource){
        if(exact(e.resource,['unavailable']).unavailable!=='UI_IMAGE_IDENTITY_UNAVAILABLE')return invalid();
      }else{
        const r=exact(e.resource,['kind','id','contentSha256']);
        if(!hash(r.contentSha256))return invalid();
        if(e.category==='ui-image-texture'){if(r.kind!=='image'||!semantic(r.id,''))return invalid();}
        else if(r.kind!=='font'||r.id!=='font:noto-sans-sc'||r.contentSha256!=='b8d7a285f42eaba2878dc9555a25b8fea229635824a002afd834f5ffc2baecb1')return invalid();
      }
    }else{
      const r=exact(e.resource,['kind','id']);
      if(typeof e.category!=='string'||r.kind!=='engine'||r.id!==`engine:${e.category}`||e.texture!==null)return invalid();
      if(e.category==='world-rectangle-instances'||e.category==='ui-rectangle-instances'){
        if(e.payloadBytes%52!==0||!['buffer-initialize','buffer-write'].includes(e.operation as string))return invalid();
      }else if(!Object.hasOwn(sizes,e.category)||e.payloadBytes!==sizes[e.category]||e.operation!==(e.category==='shadow-fallback-instance'?'buffer-initialize':'buffer-write'))return invalid();
    }
  }
}
