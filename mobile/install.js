(async()=>{
 const el=document.getElementById('offline'), sw=navigator.serviceWorker, KEY='faf.lite.updated';
 const say=t=>{el.textContent=t;};
 if(!sw)return say('请通过 HTTPS 安装 / Use HTTPS to install');
 say('正在保存离线资源… / Saving offline');
 // 联网时自动检查更新：打开时、切回来时、恢复联网时、每 30 分钟。
 // 新版在后台下载好以后，停在主菜单就自动刷新；正在下棋、模拟、设置时不打断，回到主菜单再换。
 let had=!!sw.controller, fresh=false;
 const shown=q=>{const e=document.querySelector(q);return e&&!e.hidden;};
 const idle=()=>shown('#modal-menu')&&document.querySelectorAll('.modal:not([hidden])').length===1
  &&!document.getElementById('faf-sim')&&!window.FXQ?.LLM?.getCfg().key;   // 填了密钥就不刷新，免得要重填
 const swap=()=>{if(fresh&&idle()){fresh=false;try{sessionStorage.setItem(KEY,'1');}catch{}location.reload();}};
 sw.addEventListener('controllerchange',()=>{
  if(!had){had=true;return;}   // 第一次装好，不是更新
  fresh=true;say('新版已下载，回到主菜单时自动更新 / Update ready');swap();
 });
 setInterval(swap,700);
 try{
  const reg=await sw.register('./sw.js',{updateViaCache:'none'});
  const watch=w=>w&&w.addEventListener('statechange',()=>{
   if(w.state==='redundant'&&!reg.active)say('下载失败，请联网刷新 / Retry online');
  });
  watch(reg.installing);
  reg.addEventListener('updatefound',()=>{if(reg.active&&had)say('发现新版，正在下载… / Updating');
   const w=reg.installing;watch(w);if(w)w.addEventListener('statechange',()=>{if(w.state==='redundant'&&reg.active&&!fresh&&reg.active!==w)say('离线资源已就绪 · Offline ready');});});
  let last=0;
  const check=()=>{if(navigator.onLine&&!document.hidden&&Date.now()-last>5000){last=Date.now();reg.update().catch(()=>{});}};
  await sw.ready;
  let done=false;try{done=sessionStorage.getItem(KEY)==='1';sessionStorage.removeItem(KEY);}catch{}
  if(!fresh&&!reg.installing)say((done?'已更新到最新版，':'')+'离线资源已就绪 · '+(done?'Updated, offline ready':'Offline ready'));
  document.addEventListener('visibilitychange',check);window.addEventListener('online',check);window.addEventListener('pageshow',check);
  setInterval(check,30*60*1000);check();
 }catch{say('请通过 HTTPS 安装 / Use HTTPS to install');}
})();
