// 这个网址以前放的是能离线玩的 Lite 版，浏览器里可能还留着它的缓存。
// 旧版会来取这个文件更新自己：清掉 Lite 的缓存、注销，再把打开着的页面刷新成现在的版本。
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith('faf-lite:')) await caches.delete(k);
  await self.registration.unregister();
  for (const c of await self.clients.matchAll({ type: 'window' })) c.navigate(c.url).catch(() => {});
})()));
