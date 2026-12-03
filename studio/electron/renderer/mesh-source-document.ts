import type { MeshUploadComponentTarget } from '../../contracts/native-player-mesh-upload-source.ts';
/** Validate the exact text going into the document, independently of host receipt. */
export async function verifyMeshSourceDocument(value:{path:string;source:string;hash:string}, target:MeshUploadComponentTarget, current:()=>boolean):Promise<boolean> {
  if(!current())return false;
  target=structuredClone(target);
  const source=value.source;
  const bytes=new TextEncoder().encode(source);
  if(value.path!==target.source.path||bytes.length>4194304||value.hash!==target.source.sourceSha256)throw Error('PLAYER_MESH_UPLOAD_SOURCE_STALE: 来源文件已改变。');
  const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
  if(!current())return false;
  if(digest!==target.source.sourceSha256)throw Error('PLAYER_MESH_UPLOAD_SOURCE_STALE: 实际打开的场景字节不一致。');
  const scene=JSON.parse(source),objects=Array.isArray(scene?.objects)?scene.objects.filter((o:{id?:string})=>o?.id===target.objectId):[];
  const components=objects.length===1&&Array.isArray(objects[0]?.components)?objects[0].components.filter((c:{id?:string})=>c?.id===target.componentId):[];
  if(scene?.schemaVersion!=='2.0.0-alpha.1'||scene.id!==target.source.sceneId||objects.length!==1||components.length!==1||components[0].type!==target.componentType||!components[0].data||typeof components[0].data!=='object'||Array.isArray(components[0].data))throw Error('PLAYER_MESH_UPLOAD_SOURCE_MEMBERSHIP: 无法精确定位来源组件。');
  return current();
}
