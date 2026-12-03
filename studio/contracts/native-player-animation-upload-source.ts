import { utf8ByteLength } from './utf8.ts';
import {ProjectError} from './project.ts';
import {assertJsonReturnBudget} from './json-return-budget.ts';
export type AnimationUploadSourceTarget={
 format:'native-player-animation-upload-source-target/1';role:'animation'|'mesh';
 resource:{animationId:string;skinId:string;meshId:string;sourceSha256:string;meshSha256:string};
};
type FileIdentity={path:string;sha256:string;bytes:number};
export type AnimationUploadSourceVerification={
 format:'native-player-animation-upload-source-verification/1';sessionId:string;target:AnimationUploadSourceTarget;
 resolved:{path:string;contentSha256:string};bytes:number;assetKind:'json'|'mesh';
 inputs:{animation:FileIdentity;mesh:FileIdentity};
 mapping:{manifestSha256:string;skins:{path:string;sha256:string};catalog:{path:string;sha256:string}};
 scope:'CURRENT_SKIN_SOURCE_MESH_MAPPING_AND_BYTES_NOT_EVENT_AUTHENTICATION';
};
const invalid=()=>new ProjectError('PLAYER_ANIMATION_UPLOAD_SOURCE_ARGUMENT','动画上传来源定位参数无效。');
function exact(value:unknown,keys:string[]):Record<string,unknown>{if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).length!==keys.length||Object.keys(value).some(k=>!keys.includes(k)))throw invalid();return value as Record<string,unknown>;}
export function parseAnimationUploadSourceTarget(value:unknown):AnimationUploadSourceTarget{
 assertJsonReturnBudget(value,16384,{exceeded:invalid,invalid});
 const t=exact(value,['format','role','resource']),r=exact(t.resource,['animationId','skinId','meshId','sourceSha256','meshSha256']);
 if(t.format!=='native-player-animation-upload-source-target/1'||!['animation','mesh'].includes(String(t.role)))throw invalid();
 for(const k of ['animationId','skinId','meshId'])if(typeof r[k]!=='string'||utf8ByteLength(r[k])>4096||!/^[a-z][a-z0-9_-]*:[a-z0-9][a-z0-9_./-]*$/u.test(r[k]))throw invalid();
 for(const k of ['sourceSha256','meshSha256'])if(typeof r[k]!=='string'||!/^[a-f0-9]{64}$/u.test(r[k]))throw invalid();
 return structuredClone(value) as AnimationUploadSourceTarget;
}
