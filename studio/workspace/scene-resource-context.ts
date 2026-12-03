import { createHash } from 'node:crypto';
import { lstat, open, realpath, type FileHandle } from 'node:fs/promises';
import { isAbsolute, join, relative, sep } from 'node:path';
import type { BigIntStats } from 'node:fs';
import { ProjectError } from '../contracts/project.ts';
import { SCENE_RESOURCE_CONTEXT_LIMITS as LIMITS, type SceneResourceContext } from '../contracts/scene-resource-context.ts';
import { readNativeResourceCatalog } from '../compiler/native-resource-catalog.ts';
import { validateNativeSceneCatalog } from '../compiler/native-scene-catalog.ts';
import { parseNativeRenderSelection } from '../resource-validation/native-render-policy.ts';
import { assertWorkspaceSourcesReadable } from './transactions/read-guard.ts';

const fail=(code:string)=>new ProjectError(`SCENE_RESOURCE_CONTEXT_${code}`,'场景资源目录不可用、已变化或超过读取范围。');
const hash=(bytes:Uint8Array|string)=>createHash('sha256').update(bytes).digest('hex');
const validPath=(v:unknown):v is string=>typeof v==='string'&&v.length>0&&v.length<=1024&&!/[\\:\p{Cc}]/u.test(v)&&!v.startsWith('.aigame/')&&v.split('/').every(p=>p!==''&&p!=='.'&&p!=='..');
const record=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const same=(a:BigIntStats,b:BigIntStats)=>b.isFile()&&!b.isSymbolicLink()&&a.dev===b.dev&&a.ino===b.ino&&a.size===b.size&&a.mtimeNs===b.mtimeNs&&a.ctimeNs===b.ctimeNs;

/** One asynchronous metadata operation. No resource content, compilation, retained history or writes. */
export class SceneResourceContextReader {
  #busy=false;
  #fileClosed?: Promise<void>;

  /** The synchronous Windows commit must start on the same turn as the
   * closed-handle check. Taking the workspace write lock first would also
   * block the event loop that delivers the reader's close. */
  async afterFileClose<T>(commit: () => T): Promise<T> {
    while (this.#fileClosed) await this.#fileClosed;
    return commit();
  }

  async #withFile<T>(path: string, read: (fd: FileHandle) => Promise<T>): Promise<T> {
    const closed = Promise.withResolvers<void>();
    this.#fileClosed = closed.promise;
    try {
      const fd = await open(path, 'r');
      try { return await read(fd); }
      finally { await fd.close(); }
    } finally {
      this.#fileClosed = undefined;
      closed.resolve();
    }
  }

  async read(root:string,path:unknown,isCurrent:()=>boolean):Promise<SceneResourceContext> {
    if(this.#busy)throw fail('BUSY');
    if(!validPath(path)||!/(?:\.game|\.scene)\.json$/u.test(path))throw fail('PATH');
    this.#busy=true;
    const current=()=>{if(!isCurrent())throw fail('STALE');};
    try {
      assertWorkspaceSourcesReadable(root);
      current();const canonical=await realpath(root);current();
      const cache=new Map<string,{bytes:Buffer;stat:BigIntStats;sha256:string}>();
      let total=0;
      const checkedPath=async(p:string)=>{
        if(!validPath(p))throw fail('PATH');let file=canonical;
        for(const part of p.split('/')){file=join(file,part);const stat=await lstat(file);current();if(stat.isSymbolicLink())throw fail('PATH');const resolved=await realpath(file);current();const within=relative(canonical,resolved);if(within==='..'||within.startsWith('..'+sep)||isAbsolute(within))throw fail('PATH');}
        return file;
      };
      const read=async(p:string,limit:number=LIMITS.metadataFileBytes)=>{
        const cached=cache.get(p);if(cached){if(cached.bytes.length>limit)throw fail('BUDGET');return cached.bytes;}
        const file=await checkedPath(p),before=await lstat(file,{bigint:true});current();
        if(!before.isFile()||before.isSymbolicLink())throw fail('PATH');
        if(before.size>BigInt(limit)||before.size>BigInt(LIMITS.metadataBytes-total))throw fail('BUDGET');
        const bytes=await this.#withFile(file,async fd=>{
          current();if(!same(before,await fd.stat({bigint:true})))throw fail('STALE');current();
          const bytes=Buffer.alloc(Number(before.size));let offset=0;
          while(offset<bytes.length){const r=await fd.read(bytes,offset,Math.min(65536,bytes.length-offset),offset);current();if(!r.bytesRead)throw fail('STALE');offset+=r.bytesRead;}
          const extra=await fd.read(Buffer.alloc(1),0,1,bytes.length);current();if(extra.bytesRead||!same(before,await fd.stat({bigint:true})))throw fail('STALE');current();
          if(await checkedPath(p)!==file||!same(before,await lstat(file,{bigint:true})))throw fail('STALE');current();
          return bytes;
        });
        current();total+=bytes.length;cache.set(p,{bytes,stat:before,sha256:hash(bytes)});return bytes;
      };
      const json=async(p:string,limit:number=LIMITS.metadataFileBytes)=>JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(await read(p,limit)));
      const scene=await json(path,LIMITS.sceneBytes);
      if(!record(scene)||scene.schemaVersion!=='2.0.0-alpha.1'||typeof scene.id!=='string'||scene.id.length>256||!Array.isArray(scene.objects))throw fail('SCENE');
      const manifestPaths=new Set(['scripts/runtime.json']);
      let absentCatalog=false;
      try{await lstat(join(canonical,'scripts/scenes.json'));current();}
      catch(error){if((error as NodeJS.ErrnoException).code==='ENOENT'){current();absentCatalog=true;}else throw error;}
      if(!absentCatalog){const catalog=validateNativeSceneCatalog(canonical,await json('scripts/scenes.json'));for(const p of catalog.values()){if(!validPath(p))throw fail('PATH');manifestPaths.add(p);}}
      if(manifestPaths.size>LIMITS.manifests)throw fail('BUDGET');
      let entryVersion='',selected:{path:string;manifest:Record<string,unknown>}|undefined;
      for(const p of manifestPaths){
        const manifest=await json(p);
        if(!record(manifest)||typeof manifest.version!=='string'||!/^game-project\/(?:[2-9]|10)$/u.test(manifest.version)||!validPath(manifest.scene))throw fail('MANIFEST');
        if(p==='scripts/runtime.json')entryVersion=manifest.version;
        if(manifest.scene===path){if(selected)throw fail('AMBIGUOUS');selected={path:p,manifest};}
      }
      let resources:SceneResourceContext['resources']=[],rendering:SceneResourceContext['rendering']=null;
      if(selected){
        const m=selected.manifest,selection=parseNativeRenderSelection(m.rendering,m.version);rendering=selection&&(selection.lightProbes||selection.localReflections||selection.cameraExposure)?selection:selection?.version??null;
        if(m.resource_catalog!==undefined){if(!validPath(m.resource_catalog))throw fail('PATH');await read(m.resource_catalog);}
        resources=readNativeResourceCatalog(m.resource_catalog,m.version,(p,limit)=>{const bytes=cache.get(p)?.bytes;if(!bytes||bytes.length>limit)throw fail('BUDGET');return new TextDecoder('utf-8',{fatal:true}).decode(bytes);});
      }
      const result:SceneResourceContext={format:'scene-resource-context/1',source:{path,sceneId:scene.id,rawSha256:cache.get(path)!.sha256,jsonSha256:hash(JSON.stringify(scene))},state:selected?'BOUND':'UNBOUND',manifest:selected?.path??null,version:selected?selected.manifest.version as string:entryVersion,rendering,resources,dependencies:[...cache].map(([p,v])=>({path:p,sha256:v.sha256,bytes:v.bytes.length}))};
      if(Buffer.byteLength(JSON.stringify(result),'utf8')>LIMITS.returnedBytes)throw fail('BUDGET');
      for(const[p,v]of cache){const file=await checkedPath(p);if(!same(v.stat,await lstat(file,{bigint:true})))throw fail('STALE');current();}
      if(absentCatalog){try{await lstat(join(canonical,'scripts/scenes.json'));throw fail('STALE');}catch(error){if((error as NodeJS.ErrnoException).code!=='ENOENT')throw error;}current();}
      current();
      assertWorkspaceSourcesReadable(root);
      return result;
    } catch(error){if(error instanceof ProjectError)throw error;throw fail('READ');}
    finally{this.#busy=false;}
  }
}
