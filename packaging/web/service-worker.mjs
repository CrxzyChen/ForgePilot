// Per-export content identity; install completes only after every local member
// is fetched and hashed. No network fallback for executable package members.
const manifest=/* EXPORT_MANIFEST */ null;
const cachePrefix='aigame-web:'+self.registration.scope+':';
const cacheName=cachePrefix+manifest.identity;
self.addEventListener('install',event=>event.waitUntil((async()=>{
  const cache=await caches.open(cacheName);
  try { for(const [path,hash]of Object.entries(manifest.files)){
    if(!/^[\w./-]+$/.test(path)||path.includes('..'))throw Error('WEB_PACKAGE_PATH');
    const response=await fetch('./'+path,{cache:'no-store'});if(!response.ok)throw Error('WEB_OFFLINE_FETCH');
    const bytes=await response.clone().arrayBuffer(),digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),n=>n.toString(16).padStart(2,'0')).join('');
    if(digest!==hash)throw Error('WEB_OFFLINE_INTEGRITY');await cache.put(new URL('./'+path,self.location),response);
  }
  await cache.put(new URL('./integrity.json',self.location),new Response(JSON.stringify(manifest),{headers:{'Content-Type':'application/json'}}));
  }catch(error){await caches.delete(cacheName);throw error;}
  await self.skipWaiting();
})()));
self.addEventListener('activate',event=>event.waitUntil((async()=>{for(const name of await caches.keys())if(name.startsWith(cachePrefix)&&name!==cacheName)await caches.delete(name);await self.clients.claim();})()));
self.addEventListener('fetch',event=>{
  const url=new URL(event.request.url),base=new URL('.',self.location);if(url.origin!==base.origin||!url.pathname.startsWith(base.pathname))return;
  const path=url.pathname.slice(base.pathname.length)||'index.html';
  if(path==='integrity.json'||Object.hasOwn(manifest.files,path))event.respondWith(caches.open(cacheName).then(c=>c.match(new URL('./'+path,self.location))).then(r=>r??new Response('WEB_OFFLINE_MEMBER_MISSING',{status:503})));
});
