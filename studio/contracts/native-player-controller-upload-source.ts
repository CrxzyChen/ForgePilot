import { utf8ByteLength } from './utf8.ts';
import { ProjectError } from './project.ts';
import { assertJsonReturnBudget } from './json-return-budget.ts';

export type ControllerUploadSourceTarget = {
 format:'native-player-controller-upload-source-target/1';role:'controller'|'base'|'animation';resource:{path:string;contentSha256:string};
}|{format:'native-player-controller-upload-source-target/1';role:'mesh';resource:{id:string;contentSha256:string}};
export type ControllerUploadSourceVerification = {
 format:'native-player-controller-upload-source-verification/1';sessionId:string;target:ControllerUploadSourceTarget;
 resolved:{path:string;contentSha256:string};bytes:number;assetKind:'json'|'mesh';
 mapping:{manifestSha256:string;catalog:{path:string;sha256:string}}|null;
 scope:'CURRENT_RESOURCE_BYTES_NOT_EVENT_AUTHENTICATION_OR_REFERRER_PROOF'|'CURRENT_CATALOG_MAPPING_AND_RESOURCE_BYTES_NOT_EVENT_AUTHENTICATION';
};
const invalid=()=>new ProjectError('PLAYER_CONTROLLER_UPLOAD_SOURCE_ARGUMENT','控制器上传来源定位参数无效。');
export function controllerSourcePath(v:unknown):v is string {
 return typeof v==='string'&&!!v&&utf8ByteLength(v)<=4096&&!/[\\:<>"|?*\p{Cc}\p{Cs}]/u.test(v)&&!v.split('/').some(p=>!p||p==='.'||p==='..'||/[. ]$/u.test(p)||/^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/iu.test(p)||/^\.(?:aigame|git)$/iu.test(p));
}
const hash=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{64}$/u.test(v);
function exact(v:unknown,keys:string[]):Record<string,unknown>{if(!v||typeof v!=='object'||Array.isArray(v)||Object.keys(v).length!==keys.length||Object.keys(v).some(k=>!keys.includes(k)))throw invalid();return v as Record<string,unknown>;}
export function parseControllerUploadSourceTarget(value:unknown):ControllerUploadSourceTarget{
 assertJsonReturnBudget(value,8192,{exceeded:invalid,invalid});
 const t=exact(value,['format','role','resource']);
 if(t.format!=='native-player-controller-upload-source-target/1'||!['controller','base','animation','mesh'].includes(t.role as string))throw invalid();
 const r=exact(t.resource,t.role==='mesh'?['id','contentSha256']:['path','contentSha256']);
 if(!hash(r.contentSha256))throw invalid();
 if(t.role==='mesh'){if(typeof r.id!=='string'||utf8ByteLength(r.id)>4096||!/^mesh:[a-z0-9][a-z0-9_./-]*$/u.test(r.id))throw invalid();}
 else if(!controllerSourcePath(r.path)||!/\.json$/iu.test(r.path))throw invalid();
 return structuredClone(value) as ControllerUploadSourceTarget;
}
