import { createHash } from 'node:crypto';
import { lstat, open, realpath } from 'node:fs/promises';
import { isAbsolute, join, relative, sep } from 'node:path';
import { ProjectError } from '../contracts/project.ts';
import {controllerSourcePath} from '../contracts/native-player-controller-upload-source.ts';
import {parseAnimationUploadSourceTarget} from '../contracts/native-player-animation-upload-source.ts';
export const ANIMATION_UPLOAD_JSON_BYTES=4194304;
export const ANIMATION_UPLOAD_MESH_BYTES=67108864;
export const ANIMATION_UPLOAD_MANIFEST_BYTES=1048576;
export const ANIMATION_UPLOAD_SOURCE_CHUNK=65536;
const fail=(suffix:string)=>new ProjectError(`PLAYER_ANIMATION_UPLOAD_SOURCE_${suffix}`,'动画上传资源已改变、不可读取或无法精确定位。');
const inside=(root:string,file:string)=>{const p=relative(root,file);return p!=='..'&&!p.startsWith(`..${sep}`)&&!isAbsolute(p);};
const object=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
async function read(root: string, path: string, limit: number, assertCurrent: () => void, collect: boolean) {
  if (!controllerSourcePath(path)) throw fail('PATH');
  assertCurrent();
  const canonical = await realpath(root); assertCurrent();
  async function checkedPath() {
    let file = canonical;
    for (const part of path.split('/')) {
      file = join(file, part);
      const stat = await lstat(file); assertCurrent();
      if (stat.isSymbolicLink()) throw fail('PATH');
      const resolved = await realpath(file); assertCurrent();
      if (!inside(canonical, resolved)) throw fail('PATH');
    }
    return file;
  }
  const file = await checkedPath(); assertCurrent();
  const before = await lstat(file, { bigint: true }); assertCurrent();
  if (!before.isFile() || before.isSymbolicLink()) throw fail('PATH');
  if (before.size > BigInt(limit)) throw fail('BUDGET');
  const matches = (s: typeof before) => s.isFile() && !s.isSymbolicLink() && s.dev === before.dev && s.ino === before.ino && s.size === before.size && s.mtimeNs === before.mtimeNs && s.ctimeNs === before.ctimeNs;
  const handle = await open(file, 'r');
  try {
    assertCurrent();
    const opened = await handle.stat({ bigint: true }); assertCurrent();
    if (!matches(opened)) throw fail('STALE');
    const digest = createHash('sha256'), chunk = Buffer.alloc(ANIMATION_UPLOAD_SOURCE_CHUNK);
    const size = Number(before.size);
    const data = collect ? Buffer.alloc(size) : undefined;
    let bytes = 0;
    while (bytes <= size) {
      const result = await handle.read(chunk, 0, Math.min(chunk.length, size + 1 - bytes), null); assertCurrent();
      if (!result.bytesRead) break;
      bytes += result.bytesRead;
      if (bytes > size) throw fail('STALE');
      digest.update(chunk.subarray(0, result.bytesRead));
      data?.set(chunk.subarray(0, result.bytesRead), bytes - result.bytesRead);
    }
    const afterHandle = await handle.stat({ bigint: true }); assertCurrent();
    await checkedPath(); assertCurrent();
    const afterPath = await lstat(file, { bigint: true }); assertCurrent();
    if (bytes !== size || !matches(afterHandle) || !matches(afterPath)) throw fail('STALE');
    const contentSha256 = digest.digest('hex');

    return { path, contentSha256, bytes, data };
  } finally { await handle.close(); }
}
function json(data:Buffer|undefined):Record<string,unknown>{
 try{const value:unknown=JSON.parse(new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(data));if(!object(value))throw fail('FORMAT');return value;}
 catch(cause){if(cause instanceof ProjectError)throw cause;throw fail('FORMAT');}
}
/** Current raw membership only; never scans project directories or recompiles a game. */
async function verify(root:string,input:unknown,assertCurrent:()=>void,collect:boolean){
 const target=parseAnimationUploadSourceTarget(input),r=target.resource;
 try{
  const manifest=await read(root,'scripts/runtime.json',ANIMATION_UPLOAD_MANIFEST_BYTES,assertCurrent,true);
  const m=json(manifest.data),a=m.animation;
  if(m.version!=='game-project/10'||!object(a)||!['native-scene-animation/2','native-scene-animation/3'].includes(String(a.version))||!controllerSourcePath(a.skins)||a.skins.length>256||!a.skins.endsWith('.json')||!controllerSourcePath(m.resource_catalog))throw fail('MEMBERSHIP');
  const skins=await read(root,a.skins,ANIMATION_UPLOAD_JSON_BYTES,assertCurrent,true),s=json(skins.data);
  if(s.version!=='native-animation-skins/1'||!Array.isArray(s.bindings))throw fail('MEMBERSHIP');
  const matches=s.bindings.filter(b=>object(b)&&b.skinId===r.skinId&&b.sourceHash===r.sourceSha256);
  if(!matches.length)throw fail('MEMBERSHIP');
  const paths=new Set<string>();
  for(const b of matches){
   if(!object(b)||!controllerSourcePath(b.sourcePath)||b.sourcePath.length>240||!/^animations\/[a-zA-Z0-9_./-]+\.animation\.json$/u.test(b.sourcePath))throw fail('MEMBERSHIP');
   paths.add(b.sourcePath);
  }
  if(paths.size!==1)throw fail('MEMBERSHIP');
  const animation=await read(root,[...paths][0]!,ANIMATION_UPLOAD_JSON_BYTES,assertCurrent,true);
  if(animation.contentSha256!==r.sourceSha256)throw fail('STALE');
  const source=json(animation.data);
  if(!['1.0.0','1.1.0','1.2.0','1.3.0'].includes(String(source.schemaVersion))||source.animationId!==r.animationId||!Array.isArray(source.skins))throw fail('MEMBERSHIP');
  const members=source.skins.filter(b=>object(b)&&b.id===r.skinId);
  if(members.length!==1||members[0].meshResourceId!==r.meshId)throw fail('MEMBERSHIP');
  const catalog=await read(root,m.resource_catalog,ANIMATION_UPLOAD_JSON_BYTES,assertCurrent,true),c=json(catalog.data);
  if(c.version!=='native-resource-catalog/3'||!Array.isArray(c.resources))throw fail('MEMBERSHIP');
  const meshes=c.resources.filter(v=>object(v)&&v.id===r.meshId);
  if(meshes.length!==1)throw fail('MEMBERSHIP');
  const entry=meshes[0];
  if(entry.kind!=='mesh'||entry.sourceHash!==r.meshSha256||!controllerSourcePath(entry.projectPath)||!/\.(obj|glb)$/iu.test(entry.projectPath))throw fail('MEMBERSHIP');
  const mesh=await read(root,entry.projectPath,ANIMATION_UPLOAD_MESH_BYTES,assertCurrent,collect&&target.role==='mesh');
  if(mesh.contentSha256!==r.meshSha256)throw fail('STALE');
  for(const{file,limit}of [{file:manifest,limit:ANIMATION_UPLOAD_MANIFEST_BYTES},{file:skins,limit:ANIMATION_UPLOAD_JSON_BYTES},{file:animation,limit:ANIMATION_UPLOAD_JSON_BYTES},{file:catalog,limit:ANIMATION_UPLOAD_JSON_BYTES},{file:mesh,limit:ANIMATION_UPLOAD_MESH_BYTES}]){
   const after=await read(root,file.path,limit,assertCurrent,false);
   if(after.contentSha256!==file.contentSha256)throw fail('STALE');
  }
  assertCurrent();
  const selected=target.role==='animation'?animation:mesh;
  const identity=(f:typeof animation)=>({path:f.path,sha256:f.contentSha256,bytes:f.bytes});
  return {data:collect?selected.data:undefined,target,resolved:{path:selected.path,contentSha256:selected.contentSha256},bytes:selected.bytes,assetKind:target.role==='animation'?'json' as const:'mesh' as const,
   inputs:{animation:identity(animation),mesh:identity(mesh)},mapping:{manifestSha256:manifest.contentSha256,skins:{path:skins.path,sha256:skins.contentSha256},catalog:{path:catalog.path,sha256:catalog.contentSha256}},
   scope:'CURRENT_SKIN_SOURCE_MESH_MAPPING_AND_BYTES_NOT_EVENT_AUTHENTICATION' as const};
 }catch(cause){if(cause instanceof ProjectError)throw cause;throw fail('READ');}
}
export async function verifyPlayerAnimationUploadSource(root:string,input:unknown,assertCurrent:()=>void){const {data:_data,...result}=await verify(root,input,assertCurrent,false);return result;}
/** Only an explicit owner-bound file opening may collect the selected resource bytes. */
export async function readPlayerAnimationUploadResource(root:string,input:unknown,assertCurrent:()=>void){const result=await verify(root,input,assertCurrent,true);if(!result.data)throw fail('READ');return {...result,data:result.data};}
