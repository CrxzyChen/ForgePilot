/** Host delivery contracts. These are not additional game SDK namespaces. */
export const MOBILE_TARGETS = ['aarch64-linux-android', 'aarch64-apple-ios-sim', 'aarch64-apple-ios'] as const;
export type MobileTarget = typeof MOBILE_TARGETS[number];
export const MOBILE_CONTENT_LIMITS = {files:4096, fileBytes:64*1024*1024, packageBytes:512*1024*1024, indexBytes:1024*1024} as const;
export interface MobileContentIndex {
  version:'mobile-content-index/1'|'mobile-content-index/2';
  files:Array<{path:string;bytes:number;sha256:string}>;
}
// Count Unicode scalar encodings without a DOM or Node host dependency.
// Lone UTF-16 surrogates use the same three-byte replacement as UTF-8 encoders.
const utf8Bytes=(text:string)=>{
  let bytes=0;
  for(const point of text) {
    const value=point.codePointAt(0)!;
    bytes+=value<=0x7f?1:value<=0x7ff?2:value<=0xffff?3:4;
  }
  return bytes;
};
export function mobileRelativePath(value:string):void {
  if(!value || utf8Bytes(value)>512 || (/[\\:]/u.test(value) || value.includes(String.fromCharCode(0))) || value.startsWith('/') ||
    value.split('/').some(p=>!p || p==='.' || p==='..' || utf8Bytes(p)>255 || /[. ]$/u.test(p))) throw Error('MOBILE_INVALID_PATH');
}
export function admitMobileIndex(index:MobileContentIndex):void {
  const l=MOBILE_CONTENT_LIMITS;
  if(Object.keys(index).sort().join()!=='files,version'||(index.version!=='mobile-content-index/1'&&index.version!=='mobile-content-index/2')||!Array.isArray(index.files)||!index.files.length||index.files.length>l.files)throw Error('MOBILE_PACKAGE_CAPACITY');
  const packageBytes=index.version==='mobile-content-index/2'?768*1024*1024:l.packageBytes;
  const names=new Set<string>();let bytes=0;
  for(const row of index.files) {
    if(Object.keys(row).sort().join()!=='bytes,path,sha256')throw Error('MOBILE_INVALID_CONTENT');
    mobileRelativePath(row.path);const key=row.path.toLowerCase();
    if(names.has(key))throw Error('MOBILE_DUPLICATE_PATH');names.add(key);
    if(!/^[a-f0-9]{64}$/u.test(row.sha256)||!Number.isSafeInteger(row.bytes)||row.bytes<0||row.bytes>l.fileBytes)throw Error('MOBILE_INVALID_CONTENT');
    bytes+=row.bytes;if(bytes>packageBytes)throw Error('MOBILE_PACKAGE_CAPACITY');
  }
  if(utf8Bytes(JSON.stringify(index))>l.indexBytes)throw Error('MOBILE_INDEX_CAPACITY');
}
