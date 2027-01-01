const CACHE='run-vtx-offline-v1';
const OFFLINE='/runvtx/offline.html';
self.addEventListener('install',event=>{
 event.waitUntil(caches.open(CACHE).then(cache=>cache.add(OFFLINE)).then(()=>self.skipWaiting()));
});
self.addEventListener('activate',event=>{
 event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(key=>key.startsWith('run-vtx-offline-')&&key!==CACHE).map(key=>caches.delete(key)))).then(()=>self.clients.claim()));
});
self.addEventListener('fetch',event=>{
 const request=event.request,url=new URL(request.url);
 // No runner data, organizer data, API responses or GPX downloads are stored.
 if(request.method!=='GET'||request.mode!=='navigate'||url.origin!==self.location.origin||!['/runvtx/','/runvtx/index.html'].includes(url.pathname))return;
 event.respondWith(fetch(request).catch(()=>caches.match(OFFLINE).then(response=>response||Response.error())));
});
