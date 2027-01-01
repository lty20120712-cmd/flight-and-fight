const {chromium}=require('playwright'),http=require('http'),fs=require('fs'),path=require('path'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'../outputs/FAF-Lite');
// 一张和自带的都不一样的地图，用来试导入
const Maps=require('../game/js/maps'),ring=[];for(let i=2;i<15;i++)ring.push([i,2],[15,i],[17-i,15],[2,17-i]);
const testMap=Maps.autoLayout(Maps.traceLoop(ring).loop,3);testMap.cards=Maps.placeCards(testMap,4);testMap.name='测试图';const mapFile=Maps.stringify(testMap);
const server=http.createServer((req,res)=>{
 const f=req.url==='/'?'index.html':req.url.slice(1);
 if(!/^(cards\/\w+.jpg|index.html|sw.js|apple-touch-icon.png|faf-kaen-(?:\d+|maskable)\.png|manifest.webmanifest)$/.test(f))return res.writeHead(404).end();
 res.setHeader('Content-Type',({html:'text/html',js:'text/javascript',webmanifest:'application/manifest+json',jpg:'image/jpeg',png:'image/png'})[f.split('.').pop()]);
 res.end(fs.readFileSync(path.join(root,'web',f)));
});
(async()=>{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try{
 for(const web of {web:[true],file:[false]}[process.argv[2]]||[true,false]){
 const ctx=await browser.newContext({viewport:web?{width:390,height:844}:{width:1024,height:768},hasTouch:true,isMobile:true});
 const p=await ctx.newPage();p.setDefaultTimeout(4500);
 const errors=[],requests=[];
 p.on('pageerror',e=>{errors.push(e.message);console.error(e.stack.slice(0,360))});
 p.on('console',m=>{if(m.type()==='error')console.error(m.text().slice(0,150))});
 await p.exposeFunction('track',u=>requests.push(u));await p.addInitScript(()=>{window.fetch=async(u,o)=>{await window.track(u);if(o.headers.Authorization!=='Bearer dummy-key-faf')throw Error('bad key');return Response.json({choices:[{message:{content:'OK'}}]})}});
 await p.goto(web?'http://127.0.0.1:'+server.address().port+'/':require('url').pathToFileURL(root+'/FAF-Lite.html').href);
 if(web){await p.waitForFunction(()=>document.querySelector('#offline').innerText.includes('ready'));await ctx.setOffline(true);await p.goto('http://127.0.0.1:'+server.address().port+'/index.html');}
 console.log(web,await p.locator('#modal-menu').innerText());
 assert.equal(await p.getAttribute('#menu-other','href'),'https://faf.checkcheck.my/');assert.match(await p.innerText('#menu-other'),/网页版/);
 await p.click('#menu-cards');
 assert.equal(99,await p.evaluate(async()=>{const imgs=Array.from(document.querySelectorAll('#card-list img.art-img'));await Promise.all(imgs.map(i=>i.decode()));return imgs.length}));
 // 卡片详情页（无事发生）；“显示具体卡片功能”默认不勾
 await p.locator('#card-list .card-row',{hasText:'无事发生'}).locator('.card-more').click();assert.match(await p.innerText('#dt-name'),/无事发生/);assert((await p.innerText('#dt-brief')).length>1);assert((await p.innerText('#dt-desc')).length>5);
 await p.screenshot({path:path.join(process.env.TEMP||'.','faf-lite-card-'+web+'.png')});
 await p.keyboard.press('Escape');assert(!await p.isVisible('#modal-card'));assert(await p.isVisible('#modal-cards'));
 await p.evaluate(()=>document.querySelector('#modal-cards').hidden=true);
 await p.click('[data-play=single]');
 await p.click('#btn-llm');await p.click('#llm-reload');assert.equal(requests.length,0);
 
 await p.fill('#llm-key','dummy-key-faf');await p.fill('#llm-search','test/demo');await p.click('#llm-test');
 await p.waitForSelector('#llm-status.ok');assert.equal(requests.length,1);
 assert(!await p.evaluate(()=>JSON.stringify(localStorage).includes('dummy-key-faf')));
 await p.fill('#llm-key','');await p.click('#llm-done');
 const seat=p.locator('#setup-rows .setup-row').nth(1);
 await seat.getByText('真AI',{exact:true}).click();await p.click('#setup-start');
 assert.match(await p.innerText('#setup-error'),/API key/);
 await seat.getByText('电脑',{exact:true}).click();
 if(web)await ctx.setOffline(true);
 if(!web)await p.locator('#opt-mode button').last().click();
 // 地图：自带三张、默认经典、能导入和删除；这一局用巨大
 const names=()=>p.locator('#map-list .map-item b').allInnerTexts(),cap=()=>p.innerText('#setup-map .map-cap b');
 assert.equal(await cap(),'经典地图');await p.click('#setup-map');assert.deepEqual(await names(),['经典地图','小型','巨大']);assert.equal(await p.locator('.map-del').count(),0);
 await p.setInputFiles('#map-file',{name:'t.fafmap',mimeType:'application/json',buffer:Buffer.from(mapFile)});
 await p.waitForFunction(()=>document.querySelectorAll('#map-list .map-item').length===4);assert.equal(await cap(),'测试图');assert.equal(await p.locator('.map-del').count(),1);
 await p.locator('.map-del').click();await p.locator('#modal-confirm button',{hasText:'删除'}).click();await p.waitForFunction(()=>document.querySelectorAll('#map-list .map-item').length===3);assert.equal(await cap(),'经典地图');
 await p.locator('.map-pick').nth(2).click();assert.equal(await cap(),'巨大');
 await p.screenshot({path:path.join(process.env.TEMP||'.','faf-lite-setup-'+web+'.png')});
 await p.click('#setup-start');await p.waitForTimeout(750);
 console.log(await p.evaluate(()=>[FXQ.debug.state.phase,FXQ.debug.state.rules.mode,Array.from(document.querySelectorAll('.modal:not([hidden])')).map(e=>[e.id,e.innerText.slice(-80)])]));
 assert.equal(await p.evaluate(()=>FXQ.debug.state.rules.mode),web?'classic':'faf');assert.deepEqual(await p.evaluate(()=>[FXQ.debug.state.map.name,FXQ.Engine.RING,FXQ.Engine.LANE_LEN]),['巨大',68,7]);
 await p.click('#pv-ok');await p.getByText('不换',{exact:true}).click({timeout:13000});
 await p.evaluate(()=>new Promise((resolve,reject)=>{
 const w=new Worker(window.fafWorker);w.onerror=e=>reject(Error(e.message));w.onmessage=()=>{w.terminate();resolve(true)};
 w.postMessage({state:FXQ.debug.state,method:'chooseCard',level:'normal'});
 }));
 await p.evaluate(()=>{FXQ.debug.speed=.05});
 // 存档、读档：不开调试模式也能用
 const cmd=async t=>{await p.evaluate(t=>{const i=document.querySelector('#chat-input');i.value=t;document.querySelector('#chat').requestSubmit()},t);await p.waitForTimeout(100)};
 for(let k=0;k<80&&await p.evaluate(()=>{for(const q of ['.wheel-go:not([hidden])','#rolloff-ok:not([hidden])'])if(!document.querySelector('#modal-rolloff').hidden)document.querySelector(q)?.click();if(!document.querySelector('#modal-ask').hidden)document.querySelector('#ask-body .trait-strip:not(:disabled), #ask-actions button')?.click();const s=FXQ.debug.state;return !(s.phase==='start'&&FXQ.Engine.currentColor(s)==='red'&&!FXQ.debug.busy.busy)});k++)await p.waitForTimeout(100);
 const at=()=>p.evaluate(()=>{const s=FXQ.debug.state;return [s.phase,s.turnNo,s.moveNo,JSON.stringify(s.hands)]});const s0=await at();assert.equal(s0[0],'start');
 await cmd('/save 测试');await cmd('/card 7');assert.match(await p.locator('#log li').first().innerText(),/调试模式没开/);
 await p.evaluate(()=>document.querySelector('#btn-roll').click());await p.waitForTimeout(400);assert.notDeepEqual(await at(),s0);
 await cmd('/read');assert.deepEqual(await at(),s0);assert(!await p.evaluate(()=>document.querySelector('#opt-fulltext').checked));console.log(await p.locator('#log li').first().innerText());
 // 模拟对弈
 await p.evaluate(()=>{document.querySelector('#menu-sim').click()});
 const f=p.frameLocator('#faf-sim');await f.locator('#sim-go').waitFor();
 assert.deepEqual(await f.locator('[data-map] option').allInnerTexts(),['经典地图','小型','巨大']);await f.locator('[data-map]').selectOption({label:'小型'});
 await f.locator('#sim-setup input[type=number]').first().fill('4');await f.locator('#sim-go').click();await f.locator('.sim-table').first().waitFor({timeout:30000});
 console.log((await f.locator('#sim-version').innerText()),(await f.locator('#sim-out h2').allInnerTexts()).slice(0,4).join('/'));
 await p.screenshot({path:path.join(process.env.TEMP||'.','faf-lite-sim-'+web+'.png')});
 await f.locator('#sim-back').click();assert.equal(await p.locator('#faf-sim').count(),0);
 assert.deepEqual(errors,[]);assert.equal(requests.length,1);await ctx.close();
 }
 }finally{await browser.close()}
})().catch(e=>{console.error(e.message.slice(0,500));process.exitCode=1}).finally(()=>server.close());




