(async()=>{
 const el=document.getElementById('offline');
 el.textContent='正在保存离线资源… / Saving offline';
 try{
   const reg=await navigator.serviceWorker.register('./sw.js');
   if(reg.installing)reg.installing.addEventListener('statechange',e=>{
     if(e.target.state==='redundant'&&!reg.active)el.textContent='下载失败，请联网刷新 / Retry online';
   });
   await navigator.serviceWorker.ready;
   el.textContent='离线资源已就绪 · Offline ready';
 }catch{el.textContent='请通过 HTTPS 安装 / Use HTTPS to install';}
})();
