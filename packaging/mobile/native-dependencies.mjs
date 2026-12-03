// Cold Android linker closure. Only the declared NDK runtime is redistributable.
const system=new Set(['libc.so','libm.so','libdl.so','liblog.so','libandroid.so','libaaudio.so','libEGL.so','libGLESv2.so','libGLESv3.so','libvulkan.so','libz.so']);
// llvm-readelf prints the ARM64 Android NDK note descriptor as little-endian bytes.
export function androidLibraryMinimumApi(notes, library, projectMinimum) {
  const bytes = /\bNT_ANDROID_TYPE_IDENT\s*\r?\n\s*description data:\s*((?:[\da-f]{2}[ \t]+){3}[\da-f]{2})\b/iu.exec(notes)?.[1];
  if (!bytes) throw Error(`无法确认 ${library} 的 Android 原生最低版本，请重新构建 Player。`);
  const api = Buffer.from(bytes.replace(/\s/gu,''),'hex').readUInt32LE();
  if (!api || api > projectMinimum) throw Error(`${library} 需要 Android API ${api}，项目最低版本为 API ${projectMinimum}。请选择兼容的 Player。`);
  return api;
}
export function androidDependencies(dynamic) {
  if(typeof dynamic!=='string'||dynamic.length>1024*1024)throw Error('MOBILE_NATIVE_DEPENDENCY_CAPACITY');
  const needed=[...dynamic.matchAll(/\(NEEDED\)\s+Shared library: \[([^\]\r\n]+)\]/gu)].map(m=>m[1]);
  if(needed.length>32)throw Error('MOBILE_NATIVE_DEPENDENCY_CAPACITY');
  for(const name of needed)if(!system.has(name)&&name!=='libc++_shared.so')throw Error('MOBILE_NATIVE_DEPENDENCY_UNSUPPORTED:'+name);
  return {needed:[...new Set(needed)],bundled:needed.includes('libc++_shared.so')?['libc++_shared.so']:[]};
}
