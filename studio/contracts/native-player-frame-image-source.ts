import { utf8ByteLength } from './utf8.ts';
import {ProjectError} from './project.ts';
import {assertJsonReturnBudget} from './json-return-budget.ts';
export type FrameImageSourceTarget={format:'native-player-frame-image-source-target/1';role:'image';resource:{id:string;contentSha256:string}};
export type FrameImageSourceVerification={format:'native-player-frame-image-source-verification/1';sessionId:string;target:FrameImageSourceTarget;resolved:{path:string;contentSha256:string};bytes:number;assetKind:'image';mapping:{manifestSha256:string;catalog:{path:string;sha256:string}};scope:'CURRENT_CATALOG_MAPPING_AND_RESOURCE_BYTES_NOT_EVENT_AUTHENTICATION'};
const invalid=()=>new ProjectError('PLAYER_FRAME_IMAGE_SOURCE_ARGUMENT','UI 图片来源定位参数无效。');
function exact(v:unknown,keys:string[]):Record<string,unknown>{if(!v||typeof v!=='object'||Array.isArray(v)||Object.keys(v).length!==keys.length||Object.keys(v).some(k=>!keys.includes(k)))throw invalid();return v as Record<string,unknown>;}
export function parseFrameImageSourceTarget(value:unknown):FrameImageSourceTarget{
 assertJsonReturnBudget(value,8192,{exceeded:invalid,invalid});
 const t=exact(value,['format','role','resource']),r=exact(t.resource,['id','contentSha256']);
 if(t.format!=='native-player-frame-image-source-target/1'||t.role!=='image'||typeof r.id!=='string'||utf8ByteLength(r.id)>4096||!/^[a-z][a-z0-9_-]*:[a-z0-9][a-z0-9_./-]*$/u.test(r.id)||typeof r.contentSha256!=='string'||!/^[a-f0-9]{64}$/u.test(r.contentSha256))throw invalid();
 return structuredClone(value) as FrameImageSourceTarget;
}
