import {ProjectError} from '../contracts/project.ts';
import {admitProjectFonts} from './native-ui-project-fonts.ts';
import {prepareNativeUiLayoutSourceV2} from './native-ui-prepared-source-v2.ts';
import {prepareNativeUiImagesAsyncV2} from './native-ui-images-v2.ts';
import type {RuntimeAssetReference} from '../contracts/runtime-session-protocol.ts';

const admitted = new WeakSet<object>();
/** Compiler-owned cold closure. Bytes never enter the browser renderer. */
export async function prepareNativeUiProjectSource(text:string, sha256:string, specification:unknown,
  resources:readonly RuntimeAssetReference[], read:(path:string,limit:number)=>Buffer,
  inspector:string, signal?:AbortSignal) {
  const payloads:Buffer[]=[];
  const fonts=admitProjectFonts(specification,(path,limit)=>{const bytes=read(path,limit);payloads.push(bytes);return bytes;});
  const layout=prepareNativeUiLayoutSourceV2(text,sha256);
  const document=JSON.parse(text);
  if(document.font?.face!==fonts.id)throw new ProjectError('TEXT_FONT_SET_UNAVAILABLE',fonts.id);
  let count=0;
  const texts:Readonly<{id:string;text:string}>[]=document.nodes.map((node:{id:string;text:string})=>{
    if(typeof node.text!=='string'||(count+=Buffer.byteLength(node.text))>65536)throw new ProjectError('NATIVE_UI_TEXT_INVALID','Source text capacity exceeded.');
    return Object.freeze({id:node.id,text:node.text});
  });
  const ids=[...new Set(layout.nodes.flatMap(n=>n.image?[n.image.resource]:[]))];
  const images=await prepareNativeUiImagesAsyncV2(ids,resources,read,inspector,signal);
  const source=Object.freeze({kind:'project' as const,layout,fonts,payloads:Object.freeze(payloads),texts:Object.freeze(texts),images});
  admitted.add(source);
  return source;
}
export type NativeUiProjectSource=Awaited<ReturnType<typeof prepareNativeUiProjectSource>>;
export function readNativeUiProjectSource(value:unknown):NativeUiProjectSource {
  if(!value||typeof value!=='object'||!admitted.has(value))throw new ProjectError('NATIVE_UI_RESOURCE_SOURCE_INVALID','Unrecognized project font source.');
  return value as NativeUiProjectSource;
}
