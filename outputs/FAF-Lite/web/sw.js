const version="55dc74f1cc8f01ec", assets={"index.html":"daed86c8f1fe","manifest.webmanifest":"fdbb77f59e37","cards/1.jpg":"a3b29d0059a8","cards/2.jpg":"17953f812346","cards/3.jpg":"eabc5e71a9d4","cards/4.jpg":"cf584d4ec87b","cards/5.jpg":"330219ce8895","cards/6.jpg":"e72e59f06fcc","cards/7.jpg":"2658501dd4eb","cards/8.jpg":"afad9c783045","cards/9.jpg":"8c025c7509d1","cards/10.jpg":"5bc15fd52363","cards/11.jpg":"2729cc931706","cards/12.jpg":"e87bc5b60429","cards/13.jpg":"26fe3bcefee1","cards/14.jpg":"774d91d367a4","cards/15.jpg":"1e0a6926f3dc","cards/16.jpg":"a4d67b1b7198","cards/17.jpg":"227869d89ded","cards/18.jpg":"384c89b3e22c","cards/19.jpg":"fdcfc4718cea","cards/20.jpg":"af77ede294fb","cards/21.jpg":"39712420d43c","cards/22.jpg":"503086affd1a","cards/23.jpg":"05404d1a6436","cards/24.jpg":"e45b6bca87b5","cards/25.jpg":"51a45a420f6d","cards/26.jpg":"880f8933f35d","cards/27.jpg":"1f61e76bcb53","cards/28.jpg":"7d3a28378b99","cards/29.jpg":"99b0e38a922d","cards/30.jpg":"15cc2599f81e","cards/31.jpg":"772c5c9712de","cards/32.jpg":"eafa4905fe70","cards/33.jpg":"088be126eaf9","cards/34.jpg":"687a7b153bf5","cards/35.jpg":"c2763ebb1eb6","cards/36.jpg":"265818c9b6a1","cards/37.jpg":"fb4ab0c95a19","cards/38.jpg":"014131e128fa","cards/39.jpg":"f7b6a5f04c76","cards/40.jpg":"8a59f4d610e1","cards/41.jpg":"4d7795471244","cards/42.jpg":"03c184f54efd","cards/43.jpg":"f82165fc3c37","cards/44.jpg":"978bd6d7d543","cards/45.jpg":"f6053d6feedf","cards/46.jpg":"ad4599c09d7e","cards/47.jpg":"c4450a79ed97","cards/48.jpg":"77ab854e1210","cards/49.jpg":"04a3f03294a2","cards/50.jpg":"c6e4cb47d479","cards/51.jpg":"5f2a3895692a","cards/52.jpg":"02b52f24fd15","cards/53.jpg":"5a58d87c8bcd","cards/54.jpg":"a1d01208b7b2","cards/55.jpg":"b65f6e85e4d6","cards/56.jpg":"3dbe5e501dc0","cards/57.jpg":"f453a5c4aa60","cards/58.jpg":"ed04ff8d573d","cards/59.jpg":"67c916ddfaa2","cards/60.jpg":"4037e1ec1d5e","cards/61.jpg":"1c8ab1346f4d","cards/62.jpg":"f2d18c79fe17","cards/63.jpg":"c1645e315f80","cards/64.jpg":"d55ca6da0002","cards/65.jpg":"b8f80820394d","cards/66.jpg":"9c6f47f4b6ec","cards/67.jpg":"743c1d553a1e","cards/68.jpg":"67f8818f3ed3","cards/69.jpg":"494bfd7a7a2c","cards/70.jpg":"fbc80dbd2216","cards/71.jpg":"dc8a0a42c305","cards/72.jpg":"aeac4da38667","cards/73.jpg":"f5991d883fd2","cards/74.jpg":"d4451f247e2f","cards/75.jpg":"c54c16c5b323","cards/76.jpg":"58cb1ea9a261","cards/77.jpg":"4c3a16b8ea09","cards/78.jpg":"af0647ba22ed","cards/79.jpg":"c3dd523e2953","cards/80.jpg":"7b3d8a468163","cards/81.jpg":"b089454ac2c0","cards/82.jpg":"ce71ce8cbc37","cards/83.jpg":"11e02ccc3690","cards/B1.jpg":"f02e8ea497e2","cards/B2.jpg":"97530062cc68","cards/B3.jpg":"9c738c168c64","cards/B4.jpg":"edf29741bfdc","cards/B5.jpg":"c25ca82820a5","cards/B6.jpg":"c6bcd3f247f8","cards/B7.jpg":"8da50542c5d6","cards/B8.jpg":"b5a5227cc521","cards/B9.jpg":"f23bd415e679","cards/B10.jpg":"ad37166d4a9d","cards/B11.jpg":"e43d0b0c871e","cards/B12.jpg":"83b2ca0fb3b9","cards/B13.jpg":"a79ff3278046","cards/B14.jpg":"d7ad204fe2fe","cards/B15.jpg":"35c31f3bfa2c","cards/F1.jpg":"34979bf0aca5","faf-kaen-32.png":"e45c9876a0f0","apple-touch-icon.png":"3d4783c34f02","faf-kaen-180.png":"3d4783c34f02","faf-kaen-192.png":"55b23da1f076","faf-kaen-512.png":"7807b8dc99ca","faf-kaen-maskable.png":"9a65bd633073"};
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
