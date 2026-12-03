import {createHash} from 'node:crypto';
import {ProjectError} from '../contracts/project.ts';
import type {TextFontSet} from '../contracts/text-font-set.ts';
import {prepareNativeUiLayoutSourceV2} from './native-ui-prepared-source-v2.ts';
import {prepareNativeUiImagesV2} from './native-ui-images-v2.ts';
import type {RuntimeAssetReference} from '../contracts/runtime-session-protocol.ts';

const fail=():never=>{throw new ProjectError('TEXT_FONT_SET_INVALID','Expected text-font-set/1 and verified project font bytes.');};
function record(value:unknown,keys?:string[]):Record<string,unknown> {
  if(!value||typeof value!=='object'||Array.isArray(value))return fail();
  const r=value as Record<string,unknown>;
  if(keys&&(Object.keys(r).length!==keys.length||keys.some(k=>!Object.hasOwn(r,k))))return fail();
  return r;
}
const semantic=(v:unknown):v is string=>typeof v==='string'&&v.length<=256&&/^[a-z][a-z0-9_-]*:[a-z0-9][a-z0-9_./-]*$/u.test(v);
export function admitProjectFonts(value:unknown,read:(path:string,limit:number)=>Uint8Array):TextFontSet {
  const s=record(value,['version','id','fonts','fallback','language','direction','features']);
  if(s.version!=='text-font-set/1'||!semantic(s.id)||!Array.isArray(s.fonts)||s.fonts.length<1||s.fonts.length>16||!Array.isArray(s.fallback)||s.fallback.length<1||s.fallback.length>16||typeof s.language!=='string'||!/^[a-zA-Z0-9-]{1,63}$/u.test(s.language)||!['auto','ltr','rtl'].includes(String(s.direction)))return fail();
  const tags=(v:unknown,limit:number,integer:boolean)=>{const r=record(v);if(Object.keys(r).length>limit||Object.entries(r).some(([k,v])=>!/^[a-zA-Z0-9]{4}$/u.test(k)||typeof v!=='number'||!Number.isFinite(v)||(integer&&(!Number.isInteger(v)||v<0||v>0xffffffff))))return fail();return r as Record<string,number>;};
  const ids=new Set<string>();let total=0;
  const fonts=s.fonts.map(v=>{
    const f=record(v,['id','path','sha256','bytes','index','variations']);
    if(!semantic(f.id)||ids.has(f.id)||typeof f.path!=='string'||f.path.length>1024||/[\\:\p{Cc}]/u.test(f.path)||f.path.split('/').some(s=>!s||s==='.'||s==='..')||typeof f.sha256!=='string'||!/^[0-9a-f]{64}$/u.test(f.sha256)||typeof f.bytes!=='number'||!Number.isInteger(f.bytes)||f.bytes<1||f.bytes>32*1024*1024||typeof f.index!=='number'||!Number.isInteger(f.index)||f.index<0||f.index>0xffffffff)return fail();
    ids.add(f.id);total+=f.bytes;if(total>64*1024*1024)return fail();
    const variations=tags(f.variations,16,false);const bytes=read(f.path,f.bytes+1);
    if(bytes.byteLength!==f.bytes||createHash('sha256').update(bytes).digest('hex')!==f.sha256)throw new ProjectError('TEXT_FONT_CHANGED',f.path);
    return {id:f.id,path:f.path,sha256:f.sha256,bytes:f.bytes,index:f.index,variations};
  });
  if(new Set(s.fallback).size!==s.fallback.length||s.fallback.some(id=>typeof id!=='string'||!ids.has(id)))return fail();
  return {version:'text-font-set/1',id:s.id,fonts,fallback:s.fallback as string[],language:s.language,direction:s.direction as TextFontSet['direction'],features:tags(s.features,32,true)};
}
/** Compiler validates byte closure and source grammar. Native Text is the sole shaping oracle. */
export function prepareProjectFontResources(font:unknown,documents:readonly {text:string;sha256:string}[],resources:readonly RuntimeAssetReference[],read:(path:string,limit:number)=>Uint8Array,inspector:string) {
  const admitted=admitProjectFonts(font,read);
  const imageIds=new Set<string>();
  for(const row of documents){
    const layout=prepareNativeUiLayoutSourceV2(row.text,row.sha256);
    if(JSON.parse(row.text).font?.face!==admitted.id)throw new ProjectError('TEXT_FONT_SET_UNAVAILABLE',admitted.id);
    for(const node of layout.nodes)if(node.image)imageIds.add(node.image.resource);
  }
  const images=prepareNativeUiImagesV2([...imageIds],resources,read,inspector);
  return {font:admitted,images,sources:resources.filter(r=>imageIds.has(r.id))};
}
