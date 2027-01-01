// 前面由 build.cjs 写上 version 和 assets（{文件: 内容指纹}）
const prefix='faf-lite:'+self.registration.scope+':';
const name=prefix+version, list='__files';
// 新版下载完马上接手，不等旧页面关掉；页面自己决定什么时候刷新（install.js）。
// 有一个文件没下载成就整个不算，继续用旧版。内容没变的文件从旧版那里拿，不重复下载。
self.addEventListener('install',e=>e.waitUntil((async()=>{
 const c=await caches.open(name), old=[];
 for(const k of await caches.keys())if(k.startsWith(prefix)&&k!==name){
  const o=await caches.open(k), r=await o.match(list);
  if(r)old.push([o,await r.json()]);
 }
 await Promise.all(Object.entries(assets).map(async([f,h])=>{
  for(const [o,had] of old)if(had[f]===h){const r=await o.match(f);if(r)return c.put(f,r);}
  const r=await fetch(new Request(f,{cache:'reload'}));
  if(!r.ok)throw Error(f+' '+r.status);
  await c.put(f,r);
 }));
 await c.put(list,new Response(JSON.stringify(assets)));
 await self.skipWaiting();
})()));
self.addEventListener('activate',e=>e.waitUntil((async()=>{
 for(const k of await caches.keys())if(k.startsWith(prefix)&&k!==name)await caches.delete(k);
 await self.clients.claim();
})()));
self.addEventListener('fetch',e=>{
 const url=new URL(e.request.url);
 if(e.request.method!=='GET'||!url.href.startsWith(self.registration.scope))return;
 const f=url.pathname.slice(new URL(self.registration.scope).pathname.length)||'index.html';
 if(Object.hasOwn(assets,f))e.respondWith(caches.open(name).then(async c=>(await c.match(f))||fetch(e.request)));
});
