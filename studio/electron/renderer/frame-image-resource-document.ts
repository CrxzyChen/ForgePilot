import type {FrameImageUploadResource} from '../static-upload-resource.ts';
import type {FrameImageSourceTarget,FrameImageSourceVerification} from '../../contracts/native-player-frame-image-source.ts';
const invalid=()=>Error('PLAYER_FRAME_IMAGE_SOURCE_PROTOCOL: 图片来源校验结果无效。');
const hash=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{64}$/u.test(v);
const path=(v:unknown):v is string=>typeof v==='string'&&!!v&&new TextEncoder().encode(v).length<=4096&&!/[\\:<>"|?*\p{Cc}\p{Cs}]/u.test(v)&&v.split('/').every(p=>!!p&&p!=='.'&&p!=='..'&&!/[. ]$/u.test(p)&&!/^\.(?:aigame|git)$/iu.test(p)&&!/^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/iu.test(p));
function exact(value:unknown,keys:string[]):Record<string,unknown>{if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).length!==keys.length||Object.keys(value).some(k=>!keys.includes(k)))throw invalid();return value as Record<string,unknown>;}
export function admitFrameImageSourceReceipt(value:unknown,target:FrameImageSourceTarget,sessionId:string):FrameImageSourceVerification{
 const t=exact(target,['format','role','resource']),resource=exact(t.resource,['id','contentSha256']);
 if(t.format!=='native-player-frame-image-source-target/1'||t.role!=='image'||typeof resource.id!=='string'||new TextEncoder().encode(resource.id).length>4096||!/^[a-z][a-z0-9_-]*:[a-z0-9][a-z0-9_./-]*$/u.test(resource.id)||!hash(resource.contentSha256))throw invalid();
 const v=exact(value,['format','sessionId','target','resolved','bytes','assetKind','mapping','scope']),r=exact(v.resolved,['path','contentSha256']);
 if(v.format!=='native-player-frame-image-source-verification/1'||v.sessionId!==sessionId||JSON.stringify(v.target)!==JSON.stringify(target)||!path(r.path)||!/\.(png|jpe?g)$/iu.test(r.path)||!hash(r.contentSha256)||r.contentSha256!==target.resource.contentSha256||!Number.isSafeInteger(v.bytes)||Number(v.bytes)<0||Number(v.bytes)>67108864||v.assetKind!=='image'||v.scope!=='CURRENT_CATALOG_MAPPING_AND_RESOURCE_BYTES_NOT_EVENT_AUTHENTICATION')throw invalid();
 const m=exact(v.mapping,['manifestSha256','catalog']),c=exact(m.catalog,['path','sha256']);if(!hash(m.manifestSha256)||!path(c.path)||!hash(c.sha256))throw invalid();
 return structuredClone(value) as FrameImageSourceVerification;
}
export type FrameImageResourceDocument={target:FrameImageSourceTarget;resolved:FrameImageSourceVerification['resolved'];mapping:FrameImageSourceVerification['mapping'];contentSha256:string;bytes:number;display:'image';preview:string;truncated:false;width:number;height:number};
/** Recheck fresh membership and hash copied bytes before allocating a revocable URL. */
export async function prepareFrameImageResourceDocument(value:FrameImageUploadResource,target:FrameImageSourceTarget,receipt:FrameImageSourceVerification,current:()=>boolean):Promise<FrameImageResourceDocument|null>{
 if(!current())return null;
 const expected=admitFrameImageSourceReceipt(receipt,target,receipt.sessionId);
 exact(value,['format','target','resolved','bytes','assetKind','mapping','scope','data','image']);if(value.format!=='frame-image-upload-resource/1')throw invalid();
 const {data,image,...rest}=value;
 const fresh=admitFrameImageSourceReceipt({...rest,format:'native-player-frame-image-source-verification/1',sessionId:expected.sessionId},target,expected.sessionId);
 if(fresh.resolved.path!==expected.resolved.path||fresh.bytes!==expected.bytes||JSON.stringify(fresh.mapping)!==JSON.stringify(expected.mapping)||!(data instanceof Uint8Array)||data.byteLength!==fresh.bytes)throw invalid();
 const metadata=exact(image,['mime','width','height']),mime=/\.png$/iu.test(fresh.resolved.path)?'image/png':'image/jpeg';
 if(metadata.mime!==mime||!Number.isSafeInteger(metadata.width)||Number(metadata.width)<1||Number(metadata.width)>4096||!Number.isSafeInteger(metadata.height)||Number(metadata.height)<1||Number(metadata.height)>4096)throw invalid();
 const width=Number(metadata.width),height=Number(metadata.height),bytes=Uint8Array.from(data);
 const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
 if(!current())return null;if(digest!==expected.resolved.contentSha256)throw Error('FRAME_IMAGE_RESOURCE_HASH: 实际读取图片字节已改变。');
 return{target:expected.target,resolved:expected.resolved,mapping:expected.mapping,contentSha256:digest,bytes:bytes.length,display:'image',preview:URL.createObjectURL(new Blob([bytes],{type:mime})),truncated:false,width,height};
}
