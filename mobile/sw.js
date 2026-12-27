const prefix='faf-lite:'+self.registration.scope+':';
const name=prefix+version;
self.addEventListener('install',e=>e.waitUntil(caches.open(name).then(c=>c.addAll(assets.map(f=>new Request(f,{cache:'reload'}))))));
self.addEventListener('activate',e=>e.waitUntil((async()=>{
 for(const k of await caches.keys())if(k.startsWith(prefix)&&k!==name)await caches.delete(k);
 await self.clients.claim();
})()));
self.addEventListener('fetch',e=>{
 const url=new URL(e.request.url);
 if(e.request.method!=='GET'||!url.href.startsWith(self.registration.scope))return;
 const f=url.pathname.slice(new URL(self.registration.scope).pathname.length)||'index.html';
 if(assets.includes(f))e.respondWith(caches.open(name).then(async c=>(await c.match(f))||fetch(e.request)));
});
