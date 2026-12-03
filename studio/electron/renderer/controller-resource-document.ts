import type { ControllerUploadResource } from '../static-upload-resource.ts';
import type { ControllerUploadSourceTarget, ControllerUploadSourceVerification } from '../../contracts/native-player-controller-upload-source.ts';
const invalid=()=>Error('PLAYER_CONTROLLER_UPLOAD_SOURCE_PROTOCOL: 资源来源校验结果无效。');
const hash=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{64}$/u.test(v);
const path=(v:unknown):v is string=>typeof v==='string'&&!!v&&new TextEncoder().encode(v).length<=4096&&!/[\\:<>"|?*\p{Cc}\p{Cs}]/u.test(v)&&v.split('/').every(p=>!!p&&p!=='.'&&p!=='..'&&!/[. ]$/u.test(p)&&!/^\.(?:aigame|git)$/iu.test(p)&&!/^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/iu.test(p));
function exact(value:unknown,keys:string[]):Record<string,unknown>{if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).length!==keys.length||Object.keys(value).some(k=>!keys.includes(k)))throw invalid();return value as Record<string,unknown>;}
export function admitControllerSourceReceipt(value:unknown,target:ControllerUploadSourceTarget,sessionId:string):ControllerUploadSourceVerification{
 const v=exact(value,['format','sessionId','target','resolved','bytes','assetKind','mapping','scope']);
 const mesh=target.role==='mesh',r=exact(v.resolved,['path','contentSha256']);
 if(v.format!=='native-player-controller-upload-source-verification/1'||v.sessionId!==sessionId||JSON.stringify(v.target)!==JSON.stringify(target)||!path(r.path)||!hash(r.contentSha256)||r.contentSha256!==target.resource.contentSha256||!Number.isSafeInteger(v.bytes)||Number(v.bytes)<0||Number(v.bytes)>(mesh?67108864:4194304)||v.assetKind!==(mesh?'mesh':'json')||v.scope!==(mesh?'CURRENT_CATALOG_MAPPING_AND_RESOURCE_BYTES_NOT_EVENT_AUTHENTICATION':'CURRENT_RESOURCE_BYTES_NOT_EVENT_AUTHENTICATION_OR_REFERRER_PROOF'))throw invalid();
 if(mesh){const m=exact(v.mapping,['manifestSha256','catalog']),c=exact(m.catalog,['path','sha256']);if(!hash(m.manifestSha256)||!path(c.path)||!hash(c.sha256)||!/\.(glb|obj)$/iu.test(r.path))throw invalid();}
 else if(v.mapping!==null||r.path!==target.resource.path||!/\.json$/iu.test(r.path))throw invalid();
 return structuredClone(value) as ControllerUploadSourceVerification;
}
export type ControllerResourceDocument={target:ControllerUploadSourceTarget;resolved:ControllerUploadSourceVerification['resolved'];mapping:ControllerUploadSourceVerification['mapping'];contentSha256:string;bytes:number;display:'text'|'hex';preview:string;truncated:boolean};
/** Recheck a fresh byte read against the earlier mapping and hash detached displayed bytes. */
export async function prepareControllerResourceDocument(value:ControllerUploadResource,target:ControllerUploadSourceTarget,receipt:ControllerUploadSourceVerification,current:()=>boolean):Promise<ControllerResourceDocument|null>{
 if(!current())return null;
 const expected=admitControllerSourceReceipt(receipt,target,receipt.sessionId);
 exact(value,['format','target','resolved','bytes','assetKind','mapping','scope','data']);
 if(value.format!=='controller-upload-resource/1')throw invalid();
 const {data,...rest}=value;
 const fresh=admitControllerSourceReceipt({...rest,format:'native-player-controller-upload-source-verification/1',sessionId:expected.sessionId},target,expected.sessionId);
 if(fresh.resolved.path!==expected.resolved.path||fresh.bytes!==expected.bytes||JSON.stringify(fresh.mapping)!==JSON.stringify(expected.mapping)||!(data instanceof Uint8Array)||data.byteLength!==fresh.bytes)throw invalid();
 const bytes=Uint8Array.from(data);
 const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
 if(!current())return null;
 if(digest!==expected.resolved.contentSha256)throw Error('CONTROLLER_UPLOAD_RESOURCE_HASH: 实际读取字节已改变。');
 const common={target:expected.target,resolved:expected.resolved,mapping:expected.mapping,contentSha256:digest,bytes:bytes.length};
 if(expected.assetKind==='json'||/\.obj$/iu.test(expected.resolved.path)){
  try{const truncated=bytes.length>65536;const preview=new TextDecoder('utf-8',{fatal:true}).decode(bytes.subarray(0,65536),{stream:truncated});return {...common,display:'text',preview,truncated};}catch{/* Invalid text remains inspectable as raw bytes. */}
 }
 const lines=[];for(let offset=0;offset<Math.min(bytes.length,256);offset+=16)lines.push(offset.toString(16).padStart(8,'0')+'  '+Array.from(bytes.subarray(offset,Math.min(offset+16,256)),b=>b.toString(16).padStart(2,'0')).join(' '));
 return {...common,display:'hex',preview:lines.join('\n'),truncated:bytes.length>256};
}
