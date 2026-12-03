import { utf8ByteLength } from './utf8.ts';
import { ProjectError } from './project.ts';
import { assertJsonReturnBudget } from './json-return-budget.ts';
import type { PlayerUploadSnapshot } from './native-player-uploads.ts';
export type PlayerMeshUploadResource = { role: 'mesh' | 'normal' | 'metallicRoughness' } & ({path:string;contentSha256:string}|{unavailable:'RESOURCE_IDENTITY_UNAVAILABLE'});
export type PlayerMeshUploadEvent = {
  category:'mesh-instance';operation:'buffer-initialize'|'buffer-write';payloadBytes:148;
  renderId:string|null;objectId:string|null;meshComponentId:string|null;materialComponentId:string|null;
  changedOutputFields:string[];attribution:'PARTIAL_OR_UNAVAILABLE'|'KNOWN_DRAW_COMPONENTS_NOT_CAUSAL_PROOF';
  unresolvedDependencies:string[];callScope:'ONE_ACTUAL_PART_BUFFER_NO_PUBLIC_PART_INDEX';
}|{
  category:'material-data-settings';operation:'buffer-initialize';payloadBytes:16;
  resources:PlayerMeshUploadResource[];attribution:'SHARED_BINDING_NOT_UNIQUE_DRAW';
  changedOutputFields:['occlusionStrength','toonDirection'];fieldMeaning:'UPLOADED_PACKED_SETTINGS_NOT_AUTHORED_CHANGE_OR_CAUSAL_PROOF';
};
export type PlayerMeshUploadSnapshot = {
  format:'native-player-mesh-upload-events/1';events:PlayerMeshUploadEvent[];context:PlayerUploadSnapshot['context'];
  contextAppliesTo:'all-events-in-this-attempt';contextMeaning:'COMMITTED_PRESENTATION_NOT_CAUSAL_REFERRER';
  complete:boolean;droppedEvents:number;unattributedEvents:number;omittedIdentityBindings:number;
  maxEvents:256;maxReturnedBytes:524288;timing:'CPU_API_CALLS_NOT_GPU_COMPLETION';
  outcome:'PRESENTED_OR_OFFSCREEN_RENDERED'|'DEFERRED'|'FAILED';error:string|null;errorTruncated:boolean;
  unaccountedCategories:string[];qualification:'NOT_EVALUATED';
};
const failure = () => new ProjectError('PLAYER_CONTROL_PROTOCOL', 'Invalid mesh upload observation.');
const invalid = (): never => { throw failure(); };
function exact(value: unknown, keys: string[]): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).length !== keys.length || Object.keys(value).some(k => !keys.includes(k))) return invalid();
  return value as Record<string, unknown>;
}
const uint = (v: unknown): v is number => Number.isSafeInteger(v) && Number(v) >= 0;
const hash = (v: unknown): v is string => typeof v === 'string' && /^[a-f0-9]{64}$/u.test(v);
const semantic = (v: unknown): v is string => typeof v === 'string' && utf8ByteLength(v) <= 4096 && /^[a-z][a-z0-9_-]*:[a-z0-9][a-z0-9_./-]*$/u.test(v);
function scalarCount(value: string, limit: number): number {
  let count = 0;
  for (const ch of value) {
    const point = ch.codePointAt(0)!;
    if ((point >= 0xd800 && point <= 0xdfff) || ++count > limit) return invalid();
  }
  return count;
}
function path(value: unknown, maxBytes = 524288): value is string {
  if (typeof value !== 'string' || !value || utf8ByteLength(value) > maxBytes || /[\\:\p{Cc}\p{Cs}]/u.test(value) || value.split('/').some(p => !p || p === '.' || p === '..' || /[. ]$/u.test(p))) return false;
  return true;
}
const exclusions=['sprite-instance-and-affine','static-textures-and-meshes','controller-and-dynamic-geometry','internal-default-resources','ui-and-other-uploads'];
const fields=['worldMatrix','color','alphaCutoff','toon','toonShadow','outline','emissive','materialFactors'];
/** Admit detached native claims; this is not event authentication or current-file proof. */
export function validatePlayerMeshUploadSnapshot(value:unknown):asserts value is PlayerMeshUploadSnapshot {
  assertJsonReturnBudget(value,524288,{exceeded:failure,invalid:failure});
  const v=exact(value,['format','events','context','contextAppliesTo','contextMeaning','complete','droppedEvents','unattributedEvents','omittedIdentityBindings','maxEvents','maxReturnedBytes','timing','outcome','error','errorTruncated','unaccountedCategories','qualification']);
  if(v.format!=='native-player-mesh-upload-events/1'||v.contextAppliesTo!=='all-events-in-this-attempt'||v.contextMeaning!=='COMMITTED_PRESENTATION_NOT_CAUSAL_REFERRER'||v.timing!=='CPU_API_CALLS_NOT_GPU_COMPLETION'||v.qualification!=='NOT_EVALUATED'||v.maxEvents!==256||v.maxReturnedBytes!==524288||JSON.stringify(v.unaccountedCategories)!==JSON.stringify(exclusions)||!Array.isArray(v.events)||v.events.length>256||!uint(v.droppedEvents)||!uint(v.unattributedEvents)||!uint(v.omittedIdentityBindings)||v.complete!==(v.droppedEvents===0)||!['PRESENTED_OR_OFFSCREEN_RENDERED','DEFERRED','FAILED'].includes(v.outcome as string)||typeof v.errorTruncated!=='boolean')return invalid();
  if(v.outcome==='FAILED'){if(typeof v.error!=='string'||(scalarCount(v.error,1024)!==1024&&v.errorTruncated))return invalid();}
  else if(v.error!==null||v.errorTruncated)return invalid();
  const c = exact(v.context, ['source','sourceTick','sourceSession','sourceGeneration','deviceGeneration','renderAttempt']);
  if (!uint(c.deviceGeneration) || c.deviceGeneration < 1 || !uint(c.renderAttempt) || c.renderAttempt < 1 ||
      (c.sourceTick !== null && !uint(c.sourceTick)) || (c.sourceGeneration !== null && !uint(c.sourceGeneration)) ||
      (c.sourceSession !== null && (!semantic(c.sourceSession) || !c.sourceSession.startsWith('session:')))) return invalid();
  if (c.source && typeof c.source === 'object' && 'format' in c.source) {
    const s = exact(c.source, ['format','selection','sceneId','path','sourceSha256','sourceRevision']);
    if (s.format !== 'native-scene-source-address/1' || (s.selection !== null && !semantic(s.selection)) || !semantic(s.sceneId) || !path(s.path) ||
        !hash(s.sourceSha256) || !hash(s.sourceRevision) || c.sourceTick === null || c.sourceSession === null || c.sourceGeneration === null) return invalid();
  } else {
    const s = exact(c.source, ['unavailable']);
    if (typeof s.unavailable !== 'string' || !/^[A-Z0-9_]{1,128}$/u.test(s.unavailable)) return invalid();
  }
  let unattributed=0;
  for(const raw of v.events){
    if(raw?.category==='mesh-instance'){
      const e=exact(raw,['category','operation','payloadBytes','renderId','objectId','meshComponentId','materialComponentId','changedOutputFields','attribution','unresolvedDependencies','callScope']);
      if(e.payloadBytes!==148||!['buffer-write','buffer-initialize'].includes(e.operation as string)||e.callScope!=='ONE_ACTUAL_PART_BUFFER_NO_PUBLIC_PART_INDEX'||JSON.stringify(e.unresolvedDependencies)!==JSON.stringify(['world-transform-ancestors-constraints-and-attachments','imported-part-material-contributors']))return invalid();
      for(const key of ['renderId','objectId','meshComponentId','materialComponentId'])if(e[key]!==null&&!semantic(e[key]))return invalid();
      if((e.renderId===null&&e.objectId!==null)||(e.objectId===null&&(e.meshComponentId!==null||e.materialComponentId!==null)))return invalid();
      const partial=e.meshComponentId===null||!(c.source&&typeof c.source==='object'&&'format' in c.source);
      if(e.attribution!==(partial?'PARTIAL_OR_UNAVAILABLE':'KNOWN_DRAW_COMPONENTS_NOT_CAUSAL_PROOF'))return invalid();
      if(partial)unattributed++;
      if(!Array.isArray(e.changedOutputFields)||e.changedOutputFields.length===0)return invalid();
      let previous=-1;
      for(const field of e.changedOutputFields){const index=fields.indexOf(field);if(index<=previous)return invalid();previous=index;}
      if(e.operation==='buffer-initialize'&&JSON.stringify(e.changedOutputFields)!==JSON.stringify(fields))return invalid();
    }else{
      const e=exact(raw,['category','operation','payloadBytes','resources','attribution','changedOutputFields','fieldMeaning']);
      if(e.category!=='material-data-settings'||e.operation!=='buffer-initialize'||e.payloadBytes!==16||e.attribution!=='SHARED_BINDING_NOT_UNIQUE_DRAW'||e.fieldMeaning!=='UPLOADED_PACKED_SETTINGS_NOT_AUTHORED_CHANGE_OR_CAUSAL_PROOF'||JSON.stringify(e.changedOutputFields)!==JSON.stringify(['occlusionStrength','toonDirection'])||!Array.isArray(e.resources)||e.resources.length<1||e.resources.length>3)return invalid();
      const roles:string[]=[];let missing=false,missingMesh=false;
      for(const rawResource of e.resources){
        const unavailable=!!rawResource&&typeof rawResource==='object'&&'unavailable' in rawResource;
        const r=exact(rawResource,unavailable?['role','unavailable']:['role','path','contentSha256']);
        if(!['mesh','normal','metallicRoughness'].includes(r.role as string)||roles.includes(r.role as string))return invalid();
        roles.push(r.role as string);
        if(unavailable){if(r.unavailable!=='RESOURCE_IDENTITY_UNAVAILABLE')return invalid();missing=true;if(r.role==='mesh')missingMesh=true;}
        else if(!path(r.path,4096)||!hash(r.contentSha256))return invalid();
      }
      if(!roles.includes('mesh'))return invalid();
      // Native imported identity comes first; absent imported identity is appended
      // after optional image dependencies. Neither order establishes a referrer.
      const ordered=['mesh','normal','metallicRoughness'].filter(r=>roles.includes(r));
      const absentOrder=[...ordered.filter(r=>r!=='mesh'),'mesh'];
      if(JSON.stringify(roles)!==JSON.stringify(ordered)&&!(missingMesh&&JSON.stringify(roles)===JSON.stringify(absentOrder)))return invalid();
      if(missing)unattributed++;
    }
  }
  if(v.unattributedEvents!==unattributed)return invalid();
}
