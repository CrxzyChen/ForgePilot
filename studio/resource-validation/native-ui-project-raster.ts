import type {NativeUiProjectRaster} from '../contracts/native-ui-project-raster.ts';
import {ProjectError} from '../contracts/project.ts';
const fail=():never=>{throw new ProjectError('NATIVE_UI_PROJECT_RASTER_INVALID','Invalid bounded native project glyph publication.');};
function record(v:unknown,keys:string[]):Record<string,unknown>{
  if(!v||typeof v!=='object'||Array.isArray(v)||(Object.getPrototypeOf(v)!==Object.prototype&&Object.getPrototypeOf(v)!==null)||Reflect.ownKeys(v).length!==keys.length||keys.some(k=>{const d=Object.getOwnPropertyDescriptor(v,k);return !d||!d.enumerable||!Object.hasOwn(d,'value');}))return fail();
  return v as Record<string,unknown>;
}
function list(v:unknown,n:number):unknown[]{if(!Array.isArray(v)||Object.getPrototypeOf(v)!==Array.prototype||v.length>n||Reflect.ownKeys(v).length!==v.length+1)return fail();for(let i=0;i<v.length;i++){const d=Object.getOwnPropertyDescriptor(v,String(i));if(!d||!d.enumerable||!Object.hasOwn(d,'value'))return fail();}return v;}
function scalar(v:unknown,min=-1e9,max=1e9):number{if(typeof v!=='number'||!Number.isFinite(v)||v<min||v>max)return fail();return v;}
function key(v:unknown):string{if(typeof v!=='string'||!v.length||v.length>256||/[\p{Cc}\p{Cs}]/u.test(v))return fail();return v;}
export function copyNativeUiProjectRaster(value:unknown):NativeUiProjectRaster {
  const r=record(value,['version','fontIdentity','scale','glyphs','runs']);
  if(r.version!=='native-ui-project-raster/1'||r.scale!==2||typeof r.fontIdentity!=='string'||!/^[a-f0-9]{64}$/u.test(r.fontIdentity))return fail();
  let bytes=0,positions=0;
  const keys=new Set<string>(),nodes=new Set<string>();
  const glyphs=list(r.glyphs,2048).map(v=>{
    const g=record(v,['key','width','height','alpha']);
    const id=key(g.key),width=scalar(g.width,1,8192),height=scalar(g.height,1,8192);
    if(keys.has(id)||!Number.isInteger(width)||!Number.isInteger(height)||(bytes+=width*height)>2*1024*1024||typeof g.alpha!=='string'||g.alpha.length!==width*height*2||!/^[a-f0-9]+$/u.test(g.alpha))return fail();
    keys.add(id);return Object.freeze({key:id,width,height,alpha:g.alpha});
  });
  const used=new Set<string>();
  const runs=list(r.runs,4096).map(v=>{
    const run=record(v,['node','width','height','baseline','glyphs']),node=key(run.node);
    if(nodes.has(node))return fail();nodes.add(node);
    const glyphs=list(run.glyphs,65536).map(v=>{
      const p=record(v,['key','x','y']),id=key(p.key);
      if(!keys.has(id)||++positions>65536)return fail();used.add(id);
      return Object.freeze({key:id,x:scalar(p.x),y:scalar(p.y)});
    });
    return Object.freeze({node,width:scalar(run.width,0),height:scalar(run.height,0),baseline:scalar(run.baseline,0),glyphs:Object.freeze(glyphs)});
  });
  if(used.size!==keys.size)return fail();
  return Object.freeze({version:r.version,fontIdentity:r.fontIdentity,scale:2,glyphs:Object.freeze(glyphs),runs:Object.freeze(runs)});
}
