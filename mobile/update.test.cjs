// 单机版自动更新：node mobile/update.test.cjs [旧版 web 文件夹]
// 给了旧版文件夹，再试一遍从那一版升上来（旧版页面自己不会刷新，手动刷新一次就是新版）。
const {chromium}=require('playwright'),http=require('http'),fs=require('fs'),path=require('path'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'../outputs/FAF-Lite/web'),types={html:'text/html',js:'text/javascript',webmanifest:'application/manifest+json',jpg:'image/jpeg',png:'image/png'};
let dir=root,build=0,broken=false,hits=[];
// build>0：假装是更新的一版，只有 index.html 变了
const server=http.createServer((req,res)=>{
 const f=req.url==='/'?'index.html':req.url.slice(1).split('?')[0],file=path.join(dir,f);hits.push(f);
 if(!file.startsWith(dir)||!fs.existsSync(file)||(broken&&f==='index.html'))return res.writeHead(404).end();
 let data=fs.readFileSync(file);
 if(build&&f==='index.html')data=data.toString().replace('<head>','<head><meta name="build" content="'+build+'">');
 if(build&&f==='sw.js')data=data.toString().replace(/version="\w+"/,'version="test'+build+'"').replace(/"index.html":"\w+"/,'"index.html":"test'+build+'"');
 res.setHeader('Cache-Control','no-cache');res.setHeader('Content-Type',types[f.split('.').pop()]);res.end(data);
});
(async()=>{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const url='http://127.0.0.1:'+server.address().port+'/',browser=await chromium.launch({channel:'chrome',headless:true});
 const open=async()=>{const ctx=await browser.newContext({viewport:{width:390,height:844}}),p=await ctx.newPage();p.setDefaultTimeout(15000);p.errors=[];p.on('pageerror',e=>p.errors.push(e.message));await p.goto(url);await ready(p);return p};
 const ready=p=>p.waitForFunction(()=>document.querySelector('#offline')?.textContent.includes('ready'));
 const ver=p=>p.evaluate(()=>document.querySelector('meta[name=build]')?.content||'0');
 const is=(p,v)=>p.waitForFunction(v=>document.querySelector('meta[name=build]')?.content===v,String(v));
 const check=async p=>{await p.waitForTimeout(5200);await p.evaluate(()=>window.dispatchEvent(new Event('online')))};
 try{
  const p=await open();await p.evaluate(()=>localStorage.setItem('keep','1'));
  assert.equal(await ver(p),'0');
  // 停在主菜单：自动换上，只重新下载变了的文件，存着的东西还在
  hits=[];build=1;await check(p);await is(p,1);await ready(p);
  assert.match(await p.textContent('#offline'),/已更新/);assert.equal(hits.filter(f=>f.startsWith('cards/')).length,0);assert.equal(await p.evaluate(()=>localStorage.getItem('keep')),'1');
  await p.waitForTimeout(1500);assert.equal(await p.evaluate(()=>performance.getEntriesByType('navigation')[0].type),'reload');
  console.log('✓ 在主菜单自动换上新版，只下载变了的文件');
  // 下棋时不打断，回到主菜单再换
  await p.click('[data-play=single]');await p.click('#setup-start');await p.waitForFunction(()=>FXQ.debug.state&&!document.querySelector('#modal-preview').hidden);
  build=2;await check(p);await p.waitForFunction(()=>document.querySelector('#offline').textContent.includes('Update ready'));await p.waitForTimeout(2000);assert.equal(await ver(p),'1');
  await p.click('#pv-ok');await p.waitForTimeout(500);assert.equal(await ver(p),'1');
  await p.evaluate(()=>document.querySelector('#btn-new').click());await p.locator('#modal-confirm button.primary, #modal-confirm button.danger').first().click();await is(p,2);
  console.log('✓ 下棋时不打断，回到主菜单再换');
  // 填了密钥时不刷新
  await ready(p);await p.evaluate(()=>FXQ.LLM.saveCfg({key:'dummy'}));build=3;await check(p);await p.waitForFunction(()=>document.querySelector('#offline').textContent.includes('Update ready'));await p.waitForTimeout(1500);assert.equal(await ver(p),'2');
  await p.evaluate(()=>FXQ.LLM.saveCfg({key:''}));await is(p,3);
  console.log('✓ 填着密钥时不刷新');
  // 新版没下载全：继续用旧版，断网也能开；恢复后再更新
  await ready(p);build=4;broken=true;await check(p);await p.waitForTimeout(2000);assert.equal(await ver(p),'3');
  await p.context().setOffline(true);await p.reload();await p.waitForTimeout(500);assert.equal(await ver(p),'3');await p.context().setOffline(false);
  broken=false;await check(p);await is(p,4);await ready(p);
  await p.context().setOffline(true);await p.reload();assert.equal(await ver(p),'4');
  console.log('✓ 下载失败时保留旧版，恢复后更新，离线能开');
  assert.deepEqual(p.errors,[]);await p.context().close();
  if(process.argv[2]){
   build=0;dir=path.resolve(process.argv[2]);const q=await open(),lite=()=>q.evaluate(()=>document.querySelector('#modal-menu').textContent.match(/v[\d.]+ lite/)[0]),from=await lite();
   dir=root;await q.reload();await q.waitForTimeout(4000);await q.reload();await ready(q);
   const want='v'+fs.readFileSync(path.join(__dirname,'build.cjs'),'utf8').match(/VERSION = '([^']+)'/)[1];
   assert.equal(await lite(),want);console.log('✓ 从 '+from+' 升到 '+want);
  }
 }finally{await browser.close();server.close()}
})().catch(e=>{console.error(e.stack.slice(0,900));process.exitCode=1;server.close()});
