import { utf8ByteLength } from './utf8.ts';
import { ProjectError } from './project.ts';
import { assertJsonReturnBudget } from './json-return-budget.ts';
export type ControllerUploadCategory='controller-transform'|'controller-skin-input'|'controller-morph-deltas'|'controller-vertex-attributes'|'controller-dispatch-parameters'|'controller-palette'|'controller-weights';
export type ControllerUploadResource={resource:string;contentSha256:string;skinId:string;animationPath:string;animationSha256:string}|{unavailable:'CONTROLLER_RESOURCE_METADATA_UNAVAILABLE'};
export type PlayerControllerUploadSnapshot={
 format:'native-player-controller-upload-events/1';
 context:{sourceSession:string|null;sourceGeneration:number|null;sourceTick:number|null;sceneId:string|null;revision:string|null;deviceGeneration:number;renderAttempt:number;resources:{controller:{path:string;sha256:string};base:{path:string;sha256:string};poseSourceHash:string;constraintHash:string;morphHash:string}|null;attribution:'COMMITTED_CONTROLLER_NOT_CAUSAL_PROOF'|'CONTROLLER_METADATA_UNAVAILABLE_OR_BUDGET'};
 contextAppliesTo:'all-events-in-this-attempt';events:{category:ControllerUploadCategory;operation:'buffer-initialize'|'buffer-write';payloadBytes:number;instanceId:string|null;resources:ControllerUploadResource[];attribution:'PARTIAL_OR_UNAVAILABLE'|'DECLARED_CONTROLLER_DEPENDENCIES_NOT_UNIQUE_DRAW'}[];
 complete:boolean;droppedEvents:number;unattributedEvents:number;maxEvents:256;maxReturnedBytes:524288;timing:'CPU_API_CALLS_NOT_GPU_COMPLETION';outcome:'PRESENTED_OR_OFFSCREEN_RENDERED'|'DEFERRED'|'FAILED';error:string|null;errorTruncated:boolean;excludes:string[];qualification:'NOT_EVALUATED';
};
type ControllerMaterialEvent={category:'controller-material-settings';operation:'buffer-initialize';payloadBytes:16;instanceId:null;resources:ControllerUploadResource[];attribution:'PARTIAL_OR_UNAVAILABLE'|'DECLARED_CONTROLLER_DEPENDENCIES_NOT_UNIQUE_DRAW'}|{category:'controller-material-texture';operation:'texture-write';payloadBytes:number;instanceId:null;resources:ControllerUploadResource[];attribution:'PARTIAL_OR_UNAVAILABLE'|'DECLARED_CONTROLLER_DEPENDENCIES_NOT_UNIQUE_DRAW';texture:{width:number;height:number;mipLevel:number;colorSpace:'srgb'|'linear'}};
export type PlayerControllerUploadSnapshotV2=Omit<PlayerControllerUploadSnapshot,'format'|'events'> & {format:'native-player-controller-upload-events/2';events:(PlayerControllerUploadSnapshot['events'][number]|ControllerMaterialEvent)[]};
export type PlayerControllerUploadObservation=PlayerControllerUploadSnapshot|PlayerControllerUploadSnapshotV2;
const failure=()=>new ProjectError('PLAYER_CONTROL_PROTOCOL','Invalid controller CPU upload observation.');
const invalid=():never=>{throw failure();};
function exact(value:unknown,keys:string[]):Record<string,unknown>{if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).length!==keys.length||Object.keys(value).some(k=>!keys.includes(k)))return invalid();return value as Record<string,unknown>;}
const uint=(v:unknown):v is number=>Number.isSafeInteger(v)&&Number(v)>=0;
const hash=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{64}$/u.test(v);
const semantic=(v:unknown):v is string=>typeof v==='string'&&utf8ByteLength(v)<=4096&&/^[a-z][a-z0-9_-]*:[a-z0-9][a-z0-9_./-]*$/u.test(v);
const path=(v:unknown):v is string=>typeof v==='string'&&!!v&&utf8ByteLength(v)<=4096&&!/[\\:\p{Cc}\p{Cs}]/u.test(v)&&v.split('/').every(p=>!!p&&p!=='.'&&p!=='..'&&!/[. ]$/u.test(p));
const excludes=['gpu-compute-generated-geometry','allocation-only-buffers','gpu-copies-and-readback','controller-material-uploads','sprite-static-mesh-instances-internal-ui-and-other-uploads'];
const sizes:Record<string,number[]>={'controller-transform':[144],'controller-skin-input':[49152,196608],'controller-morph-deltas':[36864,147456],'controller-vertex-attributes':[23040,92160],'controller-dispatch-parameters':[16],'controller-palette':[1024],'controller-weights':[16]};
/** Detached native claims only; validation does not authenticate events or current files. */
export function validatePlayerControllerUploadSnapshot(value:unknown):asserts value is PlayerControllerUploadSnapshot{
 validate(value,false);
}
export function validatePlayerControllerUploadSnapshotV2(value:unknown):asserts value is PlayerControllerUploadSnapshotV2{
 validate(value,true);
}
function validate(value:unknown,materials:boolean){
 assertJsonReturnBudget(value,524288,{exceeded:failure,invalid:failure});
 const v=exact(value,['format','context','contextAppliesTo','events','complete','droppedEvents','unattributedEvents','maxEvents','maxReturnedBytes','timing','outcome','error','errorTruncated','excludes','qualification']);
 if(v.format!==(materials?'native-player-controller-upload-events/2':'native-player-controller-upload-events/1')||v.contextAppliesTo!=='all-events-in-this-attempt'||v.maxEvents!==256||v.maxReturnedBytes!==524288||v.timing!=='CPU_API_CALLS_NOT_GPU_COMPLETION'||v.qualification!=='NOT_EVALUATED'||JSON.stringify(v.excludes)!==JSON.stringify(materials?excludes.filter(v=>v!=='controller-material-uploads'):excludes)||!uint(v.droppedEvents)||!uint(v.unattributedEvents)||v.complete!==(v.droppedEvents===0)||!Array.isArray(v.events)||v.events.length>256||!['PRESENTED_OR_OFFSCREEN_RENDERED','DEFERRED','FAILED'].includes(v.outcome as string)||typeof v.errorTruncated!=='boolean')return invalid();
 if(v.outcome==='FAILED'){if(typeof v.error!=='string')return invalid();let n=0;for(const ch of v.error){const cp=ch.codePointAt(0)!;if(cp>=0xd800&&cp<=0xdfff||++n>1024)return invalid();}if(v.errorTruncated&&n!==1024)return invalid();}else if(v.error!==null||v.errorTruncated)return invalid();
 const c=exact(v.context,['sourceSession','sourceGeneration','sourceTick','sceneId','revision','deviceGeneration','renderAttempt','resources','attribution']);
 if(!uint(c.deviceGeneration)||c.deviceGeneration<1||!uint(c.renderAttempt)||c.renderAttempt<1)return invalid();
 for(const key of ['sourceGeneration','sourceTick'])if(c[key]!==null&&!uint(c[key]))return invalid();
 if(c.sourceSession!==null&&(!semantic(c.sourceSession)||!c.sourceSession.startsWith('session:'))||c.sceneId!==null&&!semantic(c.sceneId)||c.revision!==null&&!hash(c.revision))return invalid();
 if(c.attribution!==(c.resources===null?'CONTROLLER_METADATA_UNAVAILABLE_OR_BUDGET':'COMMITTED_CONTROLLER_NOT_CAUSAL_PROOF'))return invalid();
 if(c.resources!==null){const r=exact(c.resources,['controller','base','poseSourceHash','constraintHash','morphHash']);for(const key of ['controller','base']){const a=exact(r[key],['path','sha256']);if(!path(a.path)||!hash(a.sha256))return invalid();}for(const key of ['poseSourceHash','constraintHash','morphHash'])if(!hash(r[key]))return invalid();}
 let missing=0;
 for(const raw of v.events){
  const texture=materials&&raw?.category==='controller-material-texture',settings=materials&&raw?.category==='controller-material-settings';
  const e=exact(raw,['category','operation','payloadBytes','instanceId','resources','attribution',...(texture?['texture']:[])]);
  if(typeof e.category!=='string'||!uint(e.payloadBytes)||!Array.isArray(e.resources))return invalid();
  if(texture){
   const t=exact(e.texture,['width','height','mipLevel','colorSpace']);
   if(!uint(t.width)||t.width<1||!uint(t.height)||t.height<1||!uint(t.mipLevel)||t.mipLevel>31||!['srgb','linear'].includes(t.colorSpace as string)||!Number.isSafeInteger(t.width*t.height*4)||e.payloadBytes!==t.width*t.height*4)return invalid();
  }else if(settings){if(e.payloadBytes!==16)return invalid();}
  else if(!Object.hasOwn(sizes,e.category)||!sizes[e.category].includes(e.payloadBytes))return invalid();
  const hot=e.category==='controller-palette'||e.category==='controller-weights',actor=hot||e.category==='controller-dispatch-parameters';
  if(e.operation!==(texture?'texture-write':hot?'buffer-write':'buffer-initialize')||e.instanceId!==null&&!semantic(e.instanceId)||!actor&&e.instanceId!==null)return invalid();
  const count=e.resources.length;
  if(e.category==='controller-palette'?(count<1||count>4):['controller-transform','controller-weights'].includes(e.category)?count!==0:count!==1)return invalid();
  let partial=c.resources===null||c.sourceSession===null||c.sourceTick===null||hot&&e.instanceId===null;
  const identities=new Set<string>();
  for(const rawResource of e.resources){
   if(rawResource&&typeof rawResource==='object'&&'unavailable' in rawResource){const r=exact(rawResource,['unavailable']);if(r.unavailable!=='CONTROLLER_RESOURCE_METADATA_UNAVAILABLE')return invalid();partial=true;}
   else{const r=exact(rawResource,['resource','contentSha256','skinId','animationPath','animationSha256']);if(!semantic(r.resource)||!semantic(r.skinId)||!hash(r.contentSha256)||!path(r.animationPath)||!hash(r.animationSha256))return invalid();const id=JSON.stringify([r.resource,r.skinId]);if(identities.has(id))return invalid();identities.add(id);}
  }
  if(e.attribution!==(partial?'PARTIAL_OR_UNAVAILABLE':'DECLARED_CONTROLLER_DEPENDENCIES_NOT_UNIQUE_DRAW'))return invalid();
  if(partial)missing++;
 }
 if(missing!==v.unattributedEvents)return invalid();
}
