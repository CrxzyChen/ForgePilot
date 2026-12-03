import type { AnimationUploadResource } from '../static-upload-resource.ts';
import type { AnimationUploadSourceTarget, AnimationUploadSourceVerification } from '../../contracts/native-player-animation-upload-source.ts';
const invalid=()=>Error('PLAYER_ANIMATION_UPLOAD_SOURCE_PROTOCOL: 资源来源校验结果无效。');
const hash=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{64}$/u.test(v);
const path=(v:unknown):v is string=>typeof v==='string'&&!!v&&new TextEncoder().encode(v).length<=4096&&!/[\\:<>"|?*\p{Cc}\p{Cs}]/u.test(v)&&v.split('/').every(p=>!!p&&p!=='.'&&p!=='..'&&!/[. ]$/u.test(p)&&!/^\.(?:aigame|git)$/iu.test(p)&&!/^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/iu.test(p));
function exact(value:unknown,keys:string[]):Record<string,unknown>{if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).length!==keys.length||Object.keys(value).some(k=>!keys.includes(k)))throw invalid();return value as Record<string,unknown>;}
export function admitAnimationSourceReceipt(value:unknown,target:AnimationUploadSourceTarget,sessionId:string):AnimationUploadSourceVerification{
 const t=exact(target,['format','role','resource']),identity=exact(t.resource,['animationId','skinId','meshId','sourceSha256','meshSha256']);
 if(t.format!=='native-player-animation-upload-source-target/1'||!['animation','mesh'].includes(String(t.role)))throw invalid();
 for(const k of ['animationId','skinId','meshId'])if(typeof identity[k]!=='string'||new TextEncoder().encode(identity[k]).length>4096||!/^[a-z][a-z0-9_-]*:[a-z0-9][a-z0-9_./-]*$/u.test(identity[k]))throw invalid();
 if(!hash(identity.sourceSha256)||!hash(identity.meshSha256))throw invalid();
 const v=exact(value,['format','sessionId','target','resolved','bytes','assetKind','inputs','mapping','scope']);
 const mesh=target.role==='mesh',r=exact(v.resolved,['path','contentSha256']),inputs=exact(v.inputs,['animation','mesh']);
 const a=exact(inputs.animation,['path','sha256','bytes']),m=exact(inputs.mesh,['path','sha256','bytes']);
 for(const [f,limit]of [[a,4194304],[m,67108864]] as const)if(!path(f.path)||!hash(f.sha256)||!Number.isSafeInteger(f.bytes)||Number(f.bytes)<0||Number(f.bytes)>limit)throw invalid();
 if(typeof a.path!=='string'||a.path.length>240||!/^animations\/[a-zA-Z0-9_./-]+\.animation\.json$/u.test(a.path)||!(/\.(glb|obj)$/iu.test(String(m.path)))||a.sha256!==target.resource.sourceSha256||m.sha256!==target.resource.meshSha256)throw invalid();
 const selected=mesh?m:a;
 if(v.format!=='native-player-animation-upload-source-verification/1'||v.sessionId!==sessionId||JSON.stringify(v.target)!==JSON.stringify(target)||r.path!==selected.path||r.contentSha256!==selected.sha256||v.bytes!==selected.bytes||v.assetKind!==(mesh?'mesh':'json')||v.scope!=='CURRENT_SKIN_SOURCE_MESH_MAPPING_AND_BYTES_NOT_EVENT_AUTHENTICATION')throw invalid();
 const mapping=exact(v.mapping,['manifestSha256','skins','catalog']);if(!hash(mapping.manifestSha256))throw invalid();
 for(const key of ['skins','catalog']){const f=exact(mapping[key],['path','sha256']);if(!path(f.path)||!hash(f.sha256))throw invalid();if(key==='skins'&&(f.path.length>256||!f.path.endsWith('.json')))throw invalid();}

 return structuredClone(value) as AnimationUploadSourceVerification;
}
export type AnimationResourceDocument={target:AnimationUploadSourceTarget;resolved:AnimationUploadSourceVerification['resolved'];mapping:AnimationUploadSourceVerification['mapping'];inputs:AnimationUploadSourceVerification['inputs'];contentSha256:string;bytes:number;display:'text'|'hex';preview:string;truncated:boolean};
/** Recheck a fresh byte read against the earlier mapping and hash detached displayed bytes. */
export async function prepareAnimationResourceDocument(value:AnimationUploadResource,target:AnimationUploadSourceTarget,receipt:AnimationUploadSourceVerification,current:()=>boolean):Promise<AnimationResourceDocument|null>{
 if(!current())return null;
 const expected=admitAnimationSourceReceipt(receipt,target,receipt.sessionId);
 exact(value,['format','target','resolved','bytes','assetKind','inputs','mapping','scope','data']);
 if(value.format!=='animation-upload-resource/1')throw invalid();
 const {data,...rest}=value;
 const fresh=admitAnimationSourceReceipt({...rest,format:'native-player-animation-upload-source-verification/1',sessionId:expected.sessionId},target,expected.sessionId);
 if(fresh.resolved.path!==expected.resolved.path||fresh.bytes!==expected.bytes||JSON.stringify(fresh.mapping)!==JSON.stringify(expected.mapping)||JSON.stringify(fresh.inputs)!==JSON.stringify(expected.inputs)||!(data instanceof Uint8Array)||data.byteLength!==fresh.bytes)throw invalid();
 const bytes=Uint8Array.from(data);
 const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
 if(!current())return null;
 if(digest!==expected.resolved.contentSha256)throw Error('ANIMATION_UPLOAD_RESOURCE_HASH: 实际读取字节已改变。');
 const common={target:expected.target,resolved:expected.resolved,mapping:expected.mapping,inputs:expected.inputs,contentSha256:digest,bytes:bytes.length};
 if(expected.assetKind==='json'||/\.obj$/iu.test(expected.resolved.path)){
  try{const truncated=bytes.length>65536;const preview=new TextDecoder('utf-8',{fatal:true}).decode(bytes.subarray(0,65536),{stream:truncated});return {...common,display:'text',preview,truncated};}catch{/* Invalid text remains inspectable as raw bytes. */}
 }
 const lines=[];for(let offset=0;offset<Math.min(bytes.length,256);offset+=16)lines.push(offset.toString(16).padStart(8,'0')+'  '+Array.from(bytes.subarray(offset,Math.min(offset+16,256)),b=>b.toString(16).padStart(2,'0')).join(' '));
 return {...common,display:'hex',preview:lines.join('\n'),truncated:bytes.length>256};
}
