const version="c02c4b09a3dd9238", assets=["index.html","manifest.webmanifest","cards/1.jpg","cards/2.jpg","cards/3.jpg","cards/4.jpg","cards/5.jpg","cards/6.jpg","cards/7.jpg","cards/8.jpg","cards/9.jpg","cards/10.jpg","cards/11.jpg","cards/12.jpg","cards/13.jpg","cards/14.jpg","cards/15.jpg","cards/16.jpg","cards/17.jpg","cards/18.jpg","cards/19.jpg","cards/20.jpg","cards/21.jpg","cards/22.jpg","cards/23.jpg","cards/24.jpg","cards/25.jpg","cards/26.jpg","cards/27.jpg","cards/28.jpg","cards/29.jpg","cards/30.jpg","cards/31.jpg","cards/32.jpg","cards/33.jpg","cards/34.jpg","cards/35.jpg","cards/36.jpg","cards/37.jpg","cards/38.jpg","cards/39.jpg","cards/40.jpg","cards/41.jpg","cards/42.jpg","cards/43.jpg","cards/44.jpg","cards/45.jpg","cards/46.jpg","cards/47.jpg","cards/48.jpg","cards/49.jpg","cards/50.jpg","cards/51.jpg","cards/52.jpg","cards/53.jpg","cards/54.jpg","cards/55.jpg","cards/56.jpg","cards/57.jpg","cards/58.jpg","cards/59.jpg","cards/60.jpg","cards/61.jpg","cards/62.jpg","cards/63.jpg","cards/64.jpg","cards/65.jpg","cards/66.jpg","cards/67.jpg","cards/68.jpg","cards/69.jpg","cards/70.jpg","cards/71.jpg","cards/72.jpg","cards/73.jpg","cards/74.jpg","cards/75.jpg","cards/76.jpg","cards/77.jpg","cards/78.jpg","cards/79.jpg","cards/80.jpg","cards/81.jpg","cards/82.jpg","cards/B1.jpg","cards/B2.jpg","cards/B3.jpg","cards/B4.jpg","cards/B5.jpg","cards/B6.jpg","cards/B7.jpg","cards/B8.jpg","cards/B9.jpg","cards/B10.jpg","cards/B11.jpg","cards/B12.jpg","cards/B13.jpg","cards/B14.jpg","cards/B15.jpg","cards/F1.jpg","faf-kaen-32.png","apple-touch-icon.png","faf-kaen-180.png","faf-kaen-192.png","faf-kaen-512.png","faf-kaen-maskable.png"];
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
