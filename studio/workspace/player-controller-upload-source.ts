import { createHash } from 'node:crypto';
import { lstat, open, realpath } from 'node:fs/promises';
import { isAbsolute, join, relative, sep } from 'node:path';
import { ProjectError } from '../contracts/project.ts';
import { controllerSourcePath, parseControllerUploadSourceTarget, type ControllerUploadSourceVerification } from '../contracts/native-player-controller-upload-source.ts';
export const CONTROLLER_UPLOAD_JSON_BYTES=4194304;
export const CONTROLLER_UPLOAD_MESH_BYTES=67108864;
export const CONTROLLER_UPLOAD_MANIFEST_BYTES=1048576;
export const CONTROLLER_UPLOAD_SOURCE_CHUNK=65536;
const fail=(suffix:string)=>new ProjectError(`PLAYER_CONTROLLER_UPLOAD_SOURCE_${suffix}`,'控制器资源已改变、不可读取或无法精确定位。');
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
    const digest = createHash('sha256'), chunk = Buffer.alloc(CONTROLLER_UPLOAD_SOURCE_CHUNK);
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
/** Current raw-file claims only. This is not event authentication or a runtime recompile. */
async function verify(root:string,input:unknown,assertCurrent:()=>void,collect:boolean){
 const target=parseControllerUploadSourceTarget(input);
 try{
  let path:string,mapping:ControllerUploadSourceVerification['mapping']=null;
  if(target.role==='mesh'){
   const manifest=await read(root,'scripts/runtime.json',CONTROLLER_UPLOAD_MANIFEST_BYTES,assertCurrent,true);assertCurrent();
   const m=json(manifest.data);
   if(m.version!=='game-project/9'||!controllerSourcePath(m.resource_catalog))throw fail('MEMBERSHIP');
   const catalog=await read(root,m.resource_catalog,CONTROLLER_UPLOAD_JSON_BYTES,assertCurrent,true);assertCurrent();
   const c=json(catalog.data);
   if(c.version!=='native-resource-catalog/3'||!Array.isArray(c.resources))throw fail('MEMBERSHIP');
   const matches=c.resources.filter(r=>object(r)&&r.id===target.resource.id);
   if(matches.length!==1)throw fail('MEMBERSHIP');
   const r=matches[0];
   if(!object(r)||r.kind!=='mesh'||r.sourceHash!==target.resource.contentSha256||!controllerSourcePath(r.projectPath)||!/\.(obj|glb)$/iu.test(r.projectPath))throw fail('MEMBERSHIP');
   path=r.projectPath;mapping={manifestSha256:manifest.contentSha256,catalog:{path:catalog.path,sha256:catalog.contentSha256}};
  }else path=target.resource.path;
  const verified=await read(root,path,target.role==='mesh'?CONTROLLER_UPLOAD_MESH_BYTES:CONTROLLER_UPLOAD_JSON_BYTES,assertCurrent,collect);assertCurrent();
  if(verified.contentSha256!==target.resource.contentSha256)throw fail('STALE');
  if(mapping){
   const manifest=await read(root,'scripts/runtime.json',CONTROLLER_UPLOAD_MANIFEST_BYTES,assertCurrent,false);assertCurrent();
   const catalog=await read(root,mapping.catalog.path,CONTROLLER_UPLOAD_JSON_BYTES,assertCurrent,false);assertCurrent();
   if(manifest.contentSha256!==mapping.manifestSha256||catalog.contentSha256!==mapping.catalog.sha256)throw fail('STALE');
  }
  assertCurrent();
  return {data:verified.data,target,resolved:{path,contentSha256:verified.contentSha256},bytes:verified.bytes,assetKind:target.role==='mesh'?'mesh' as const:'json' as const,mapping,
   scope:target.role==='mesh'?'CURRENT_CATALOG_MAPPING_AND_RESOURCE_BYTES_NOT_EVENT_AUTHENTICATION' as const:'CURRENT_RESOURCE_BYTES_NOT_EVENT_AUTHENTICATION_OR_REFERRER_PROOF' as const};
 }catch(cause){if(cause instanceof ProjectError)throw cause;throw fail('READ');}
}

export async function verifyPlayerControllerUploadSource(root:string,input:unknown,assertCurrent:()=>void){
 const {data: _data,...result}=await verify(root,input,assertCurrent,false);assertCurrent();return result;
}
/** Only the explicit byte-open port opts into a bounded full-file allocation. */
export async function readPlayerControllerUploadResource(root:string,input:unknown,assertCurrent:()=>void){
 const result=await verify(root,input,assertCurrent,true);assertCurrent();if(!result.data)throw fail('READ');return {...result,data:result.data};
}
