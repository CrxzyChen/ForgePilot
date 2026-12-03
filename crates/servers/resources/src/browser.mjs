// Content closure and integrity owner; the injected provider supplies only bytes.
const hash=async bytes=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),n=>n.toString(16).padStart(2,'0')).join('');
export async function loadBrowserPackage(provider){
  const manifest=JSON.parse(new TextDecoder().decode(await provider.read('integrity.json',64*1024)));
  if(manifest.version!=='web-offline-package/1'||!manifest.files||Object.keys(manifest.files).length>32||manifest.identity!==await hash(new TextEncoder().encode(JSON.stringify(manifest.files))))throw Error('WEB_CONTENT_MANIFEST');
  for(const [path,digest]of Object.entries(manifest.files))if(!/^[\w./-]+$/.test(path)||path.includes('..')||typeof digest!=='string'||!/^[a-f0-9]{64}$/.test(digest))throw Error('WEB_CONTENT_MANIFEST');
  const read=async(path,limit)=>{const bytes=await provider.read(path,limit);if(await hash(bytes)!==manifest.files[path])throw Error('WEB_CONTENT_HASH');return bytes};
  const game=await read('game.json',8*1024*1024),wasm=await read('aigame_web.wasm',64*1024*1024);
  return {package:JSON.parse(new TextDecoder().decode(game)),wasm:wasm.buffer,identity:manifest.identity};
}
