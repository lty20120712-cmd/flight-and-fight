const {chromium}=require('playwright'),http=require('http'),fs=require('fs'),path=require('path'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'../outputs/FAF-Lite');
const server=http.createServer((req,res)=>{
 const f=req.url==='/'?'index.html':req.url.slice(1);
 if(!/^(cards\/\w+.jpg|index.html|sw.js|faf-kaen-(?:\d+|maskable)\.png|manifest.webmanifest)$/.test(f))return res.writeHead(404).end();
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
 await p.click('#menu-cards');
 assert.equal(98,await p.evaluate(async()=>{const imgs=Array.from(document.querySelectorAll('#card-list img.art-img'));await Promise.all(imgs.map(i=>i.decode()));return imgs.length}));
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
 await p.click('#setup-start');await p.waitForTimeout(750);
 console.log(await p.evaluate(()=>[FXQ.debug.state.phase,FXQ.debug.state.rules.mode,Array.from(document.querySelectorAll('.modal:not([hidden])')).map(e=>[e.id,e.innerText.slice(-80)])]));
 assert.equal(await p.evaluate(()=>FXQ.debug.state.rules.mode),web?'classic':'faf');
 await p.click('#pv-ok');await p.getByText('不换',{exact:true}).click({timeout:13000});
 await p.evaluate(()=>new Promise((resolve,reject)=>{
 const w=new Worker(window.fafWorker);w.onerror=e=>reject(Error(e.message));w.onmessage=()=>{w.terminate();resolve(true)};
 w.postMessage({state:FXQ.debug.state,method:'chooseCard',level:'normal'});
 }));
 await p.waitForTimeout(500);
 assert.deepEqual(errors,[]);assert.equal(requests.length,1);await ctx.close();
 }
 }finally{await browser.close()}
})().catch(e=>{console.error(e.message.slice(0,500));process.exitCode=1}).finally(()=>server.close());




