const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto');
const sharp = require('sharp');
const game = path.resolve(__dirname,'../game');
const VERSION = '1.2.5 lite';   // Lite 版自己的版本号，和完整版（engine.js）分开
// 裁掉后还提到、但只在联机时才执行，单机版走不到的名字
const KNOWN = ['autoAssign','renderLobby','tellGuests','syncAll','sendSync','waitRemote','clientNext'].map(n=>'ui.js '+n);
const out = path.resolve(__dirname,'../outputs/FAF-Lite');
const read = f => fs.readFileSync(path.join(game,f),'utf8').replace(/\r\n/g,'\n');
const write = (f,data) => {const dest=path.join(out,f);fs.mkdirSync(path.dirname(dest),{recursive:true});fs.writeFileSync(dest,data)};
function cut(s,a,b,r=''){
  const i=s.indexOf(a),j=s.indexOf(b,i+1);
  if(i<0||j<0) throw Error('Check source near '+a+' / '+b);
  return s.slice(0,i)+r+s.slice(j);
}
function llm(){
 let s=read('js/llm.js');
 s=cut(s,' * 模型可以来自',' * 调用失败');
 s=cut(s,'  /** 本机 Codex','  const shortName');
 s=cut(s,'  // ---- 本机 Codex','  async function chat');
 s=cut(s,'    if (isAgent(model))','    const t0');
 s=cut(s,'    // 有外部玩家','\n  }');
 s=cut(s,'    if (isLocal(seat.model))','    // OpenRouter');
 s=cut(s,'API, isCodex','memoryOn, loadCfg','API, ');
 return s.replace(/^(.*isAgent\(|.*return codexChat).*\n/gm,'')
 .replace(/ && !isLocal\([^)]+\)/g,'').replace("'fxq.llm'","'faf.lite.models'")
 .replace("key: o.key || '', remember: o.remember !== false","key: '', remember: false")
 .replace('remember: true','remember: false').replace("key: cfg.remember ? cfg.key : '', remember: cfg.remember, ",'')
 .replace('const ctrl = typeof AbortController', "if (!key) throw new Error('请先填写 OpenRouter API key');\n    const ctrl = typeof AbortController")
 .replace("method: 'POST',","method: 'POST', redirect: 'error',");
}
function ui(){
 let s=read('js/ui.js');
 s=cut(s,'  /** 房主：玩家座位按加入顺序',"  /** 特性卡只有经典模式能开：FAF 模式里不勾、不能点，切回经典时恢复原来的选择 */");
 s=cut(s,'  /** 房主把当前设置',"  ['opt-hidden', 'opt-twolaps'",'  function sendLobby() {}\n');
 s=cut(s,"  $('lobby-copy').onclick","  $('setup-start').onclick");
 s=s.replace('    renderLobby();\n    openModal','    openModal');
 s=cut(s,'  let cardArt =','  /** 勾了“使用简笔画','  const cardArt = window.fafArt;\n');
 s=cut(s,'  // ---------- 上报问题',"  document.querySelectorAll('.modal')");
 s=cut(s,'  // ---- 本机 Codex',"  document.querySelectorAll('#opt-mode button')");
 s=cut(s,'    refreshMenu();',"  document.querySelectorAll('#modal-menu", "  }\n");
 s=cut(s,'  let roomsTimer','  async function quitToMenu');
 s=cut(s,'  // ======================== 局域网：房主','  // ---------- 卡片详情页');
 s=cut(s,'  // 刷新页面前','  // 主菜单左下角','  openMenu();\n');
 s=cut(s,'    if (!localInfo.codex',"  $('btn-llm').onclick","  }\n");
 s=cut(s,'LLM.isCodex(m.id)','escH(m.id) + (priceText');
 s=cut(s,'    if (!llmAll) { box.innerHTML','    const list =',`    if (!llmAll) { box.textContent = L('输入密钥后点“读取模型”，或直接输入模型 ID 测试。','Enter a key and load models or test a model ID.'); return; }
`);
 s=cut(s,"    if (playMode === 'lan') {\n      try { await NET.start()", "    try {\n      localStorage");
 s=s.replace(/^.*(?:LLM\.isAgent|llm-remember|refreshMenu\(\)|openRooms\(\); \}|meta: hostMeta\(\)|if \(!llmAll\) loadLLMModels).*\n/gm,'')
 .replace("  function renderLLMModels()", "  function saveKey() { LLM.saveCfg({ key: $('llm-key').value.trim() }); }\n  function renderLLMModels()")
 .replace("    llmAll = null;\n    renderLLMList();",`    saveKey();
    if (!LLM.getCfg().key) { $('llm-status').textContent=L('请先输入密钥','Enter a key first'); return; }
    $('llm-list').textContent=L('正在读取…','Loading…');`)
 .replace("llmSeats.some((c) => !LLM.isLocal(setup.llmModel[c]))","llmSeats.length")
 .replace("playMode = b.dataset.play;","playMode = 'single';")
 .replace("if (playMode === 'lan') openRooms(); else openSetup();","openSetup();")
 .replaceAll("'modal-rooms', ",'').replaceAll("'modal-report', ",'')
 .replace("$('llm-search').oninput = renderLLMList;",`$('llm-search').oninput = () => {llmPick=null; $('llm-picked').textContent='—';renderLLMList()};`)
 .replace("if (!id) { st.textContent", "if (!id || !/^[^\\s/:]+\\/[^\\s]+$/.test(id)) { st.textContent")
 .replace("location.href = 'sim.html'","window.fafSimOpen()")
 .replace("v.textContent = 'v'","v.textContent = 'FAF · v'");
 return s;
}
function markup(){
 let h=read('index.html');
 h=h.replace(/  <!-- online-icons -->[\s\S]*?<!-- \/online-icons -->\n/,'');
 h=cut(h,'      <!-- 局域网房间','      <p id="setup-error"','      </div>\n      </div>\n');   // 补上 setup-main、setup-body 的结尾
 h=cut(h,'  <!-- 局域网联机：选择房间','  <!-- 规则 -->');
 h=cut(h,'  <!-- 上报问题','  <!-- 游戏中的确认');
 h=cut(h,'      <div id="llm-local">','      <h3 data-en="OpenRouter');
 h=cut(h,'      <p class="muted" data-en="The key','      <div class="row-inline llm-row">API',`      <p class="muted" data-en="Online only. Your key stays in memory. Requests send game data and chat to OpenRouter.">仅真 AI 需要联网。密钥只在本次打开期间保留。对局信息和聊天会发给 OpenRouter。</p>\n`);
 if(h.split('<div').length!==h.split('</div>').length)throw Error('Check div balance');
 return h.replace(/^.*(?:data-play="hotseat"|data-play="lan"|data-play="net"|id="btn-report"|id="menu-report"|llm-remember|js\/net.js).*\n/gm,'')
 .replaceAll('飞行棋 · 卡片版','FAF · 单机版').replace('Flying Chess · Card Edition','FAF · Solo')
 .replace('你是红方，其他颜色由电脑或真AI 来下','你执红方。电脑可离线对战，真 AI 需要联网和密钥。')
 .replace('You play Red; the other colors are computers or Real AIs','Play Red offline against computers. Real AI needs internet and a key.')
 .replace('href="https://lite.checkcheck.my/" data-en="Go to the solo version (works offline) →">去单机版（能离线玩）→','href="https://faf.checkcheck.my/" data-en="Go to the online version (play with others) →">去网页版（能联机）→')
 .replace('重新读取','读取模型').replace('data-en="Reload"','data-en="Load models"')
 .replace(/每个颜色可以由真人.*?版本要一样）。/,'你执红方，其他颜色可选电脑、真 AI 或不参加。').replace(/^.*<b>(?:联机房间|Rooms)<\/b>.*\n/gm,'')
 .replace('联机的房主能用，不用开调试模式。踢出真人、真AI、外部玩家后，这个颜色由电脑代打，被踢的人不能再回到房间；踢出电脑','要开调试模式。踢出真 AI 后，这个颜色由电脑代打；踢出电脑')
 .replace('for the host of a room, with or without Debug Mode. After removing a human, Real AI or outside player, the computer plays that color and the person can\'t return to the room;','Debug Mode only. After removing a Real AI, the computer plays that color;')
 .replace('单机、热座、联机的房主都能用，不用开','不用开').replace('Works in single player, hot seat and for the host of a room, with or without Debug Mode.','Debug Mode isn\'t needed.')
 .replace(/联机时先按原来的人[^。]*。/,'').replace(/In a room, seats go[^.]*\. /,'').replace('（单机、联机的房主能开，默认不勾）','（默认不勾）').replace('(single player, or the host of a room; off by default)','(off by default)')
 .replace('联机时由房主选，其他人不用导入。','').replace(' In multiplayer the host chooses; nobody else needs to import it.','')
 .replace('联机时所有人都看得见；','').replace('；联机时只有房主能用命令','').replace('; in a room only the host can use them','').replace(/；联机时[^。]*/g,'').replace(/; in a room[^.]+/g,'')
 .replace(/；热座模式不能用卡片隐藏和调试模式|热座模式不能用。/g,'')
 .replace(/Each color can be played.*?versions match\)\./,'You play Red against computers or Real AIs.')
 .replace('Everyone in the room sees it, and ','').replace(/; Hidden Cards and Debug Mode aren't available in hot seat| Not available in hot seat\./g,'')
 .replace('<div class="menu-list">','<div class="menu-list"><small id="offline" role="status"></small>')
 .replace('<link rel="stylesheet" href="css/style.css">',()=>'<style>'+read('css/style.css')+'\n#offline{color:var(--muted);font-size:12px}.llm-row{flex-wrap:wrap}#llm-picked,.llm-chip{overflow-wrap:anywhere}#llm-list{height:auto;max-height:25vh}#llm-key,#llm-search{font-size:16px}</style>');
}
/** 裁掉的代码里定义的名字，留下的代码不能再用到（不然点到那里才报错） */
function checkCut(before,after,file){
 const names=s=>new Set([...s.matchAll(/^  (?:async )?(?:function\*? |const |let )(\w+)/gm)].map(m=>m[1])), left=names(after);
 const code=after.replace(/\/\*[\s\S]*?\*\//g,'').replace(/^\s*\/\/.*$/gm,'');
 const bad=[...names(before)].filter(n=>!left.has(n)&&new RegExp('(?<![\\w.$\'"-])'+n+'(?![\\w$\'":-])').test(code));
 return bad.map(n=>file+' '+n);
}
async function build(){
 const cards=require('../game/tools/cardart.js'), src=cards.pickSources(), man=cards.readManifest();
 const art={}, inline={}, files=['index.html','manifest.webmanifest'];
 if(Object.keys(man).length!==99)throw Error('Check card count');
 for(const [id,m] of Object.entries(man)){
   if(src[id] && (src[id].file!==m.src||src[id].size!==m.size)) throw Error('Update art '+id);
   const data=fs.readFileSync(path.join(game,'img/cards',id+'.jpg'));
   const info=await sharp(data).metadata();
   if(info.width!==560||info.height!==720)throw Error(id);
   art[id]='cards/'+id+'.jpg'; files.push(art[id]);write('web/'+art[id],data);
   inline[id]=data.toString('base64');
 }
 const icon=path.join(__dirname,'faf-icon.png');
 const icons=[];
 for(const n of [32,180,192,512,384]){
   const mask=n===384, name=mask?'faf-kaen-maskable.png':'faf-kaen-'+n+'.png';
   const pad=mask?68:n===180?7:0;
   let img=sharp(icon).resize(n-2*pad);
   if(pad){
     const size=n-2*pad;
     const alpha=Buffer.alloc(size*size*4,255);
     for(let y=0;y<size;y++)for(let x=0;x<size;x++){
       const fade=Math.min(x,y,size-1-x,size-1-y);
       alpha[4*(y*size+x)+3]=Math.round(255*Math.min(1,fade/(size*.032)));
     }
     const face=await img.composite([{input:alpha,raw:{width:size,height:size,channels:4},blend:'dest-in'}]).png().toBuffer();
     const bg=Buffer.from('<svg width="'+n+'" height="'+n+'" xmlns="http://www.w3.org/2000/svg"><linearGradient id="g" x2="0" y2="100%"><stop stop-color="#ffde12"/><stop offset="100%" stop-color="#ff7400"/></linearGradient><rect width="100%" height="100%" fill="url(#g)"/></svg>');
     img=sharp(bg).composite([{input:face,top:pad,left:pad}]).removeAlpha();
   }
   const bytes=await img.png().toBuffer();
   write('web/'+name,bytes);
   // Keep previously installed shortcuts working.
   write('web/'+name.replace('kaen-',''),bytes);
   if([180,192,512].includes(n))write('web/'+n+'.png',bytes);
   // iOS“添加到主屏幕”会自己找这两个固定的名字
   if(n===180){for(const f of ['apple-touch-icon.png','apple-touch-icon-precomposed.png'])write('web/'+f,bytes);files.push('apple-touch-icon.png');}
   files.push(name);
   if(n>=192)icons.push({src:name,sizes:n+'x'+n,type:'image/png',purpose:mask?'maskable':'any'});
 }
 write('web/manifest.webmanifest',JSON.stringify({name:'FAF · 单机版',short_name:'FAF',start_url:'./index.html',scope:'./',display:'standalone',background_color:'#172848',theme_color:'#172848',icons}));
 const scripts={ui:ui(),llm:llm()};
 const lost=[...checkCut(read('js/ui.js'),scripts.ui,'ui.js'),...checkCut(read('js/llm.js'),scripts.llm,'llm.js')].filter(x=>!KNOWN.includes(x));
 if(lost.length)throw Error('裁掉了还在用的代码：'+lost.join('、'));
 const worker=['engine','ai','tactics','strategy','strategy-worker'].map(n=>read('js/'+n+'.js').replace(/^importScripts.*$/m,'').replace(/const VERSION = '[^']+'/,"const VERSION = '"+VERSION+"'")).join('\n;\n');
 scripts.ui=scripts.ui.replace("!window.Worker || location.protocol === 'file:'","!window.Worker").replace("new Worker('js/strategy-worker.js')","new Worker(window.fafWorker)");
 const page=markup().replace(/<script src="js\/(\w+).js"><\/script>/g,(_,n)=>{
   const code=(scripts[n]||read('js/'+n+'.js')).replace(/const VERSION = '[^']+'/,"const VERSION = '"+VERSION+"'"); new Function(code);
   return '<script data-js="'+n+'">'+code.replace(/<\/script/gi,'<\\/script')+'</script>';
 });
 const simPage=read('sim.html');
 const sim={css:read('css/sim.css'),body:simPage.slice(simPage.indexOf('<header'),simPage.indexOf('<script')),js:[read('js/sim.js'),read('js/sim-ui.js')],worker:read('js/sim-worker.js').replace(/^importScripts.*$/m,'')};
 for(const web of [true,false]){
   const head=web?'<link rel="icon" sizes="32x32" href="./faf-kaen-32.png"><link rel="manifest" href="./manifest.webmanifest"><link rel="apple-touch-icon" sizes="180x180" href="./apple-touch-icon.png"><meta name="apple-mobile-web-app-title" content="FAF"><meta name="theme-color" content="#172848">':'<link rel="icon" href="data:image/png;base64,'+fs.readFileSync(path.join(out,'web/faf-kaen-32.png')).toString('base64')+'">';
   const init='window.fafWorker=URL.createObjectURL(new Blob(['+JSON.stringify(worker)+'],{type:"text/javascript"}));window.fafArt='+JSON.stringify(web?art:inline)+';window.fafSim='+JSON.stringify(sim).replace(/<\/(script|style)/gi,'<\\/$1')+';'+fs.readFileSync(path.join(__dirname,'sim-open.js'),'utf8');
   const local=`for(const [id,b] of Object.entries(fafArt))fafArt[id]=URL.createObjectURL(new Blob([Uint8Array.from(atob(b),c=>c.charCodeAt(0))],{type:'image/jpeg'}));`;
   const status=web?fs.readFileSync(path.join(__dirname,'install.js'),'utf8'):"document.getElementById('offline').textContent='离线资源已内置 · Offline';";
   write(web?'web/index.html':'FAF-Lite.html',page.replace('</head>',()=>head+'</head>').replace('<script data-js=',()=>'<script>'+init+(web?'':local)+status+'</script>\n<script data-js='));
 }
 const hash=crypto.createHash('sha256'), prints={};
 for(const f of files){const data=fs.readFileSync(path.join(out,'web',f));hash.update(data);prints[f]=crypto.createHash('sha256').update(data).digest('hex').slice(0,12);}
 const sw=fs.readFileSync(path.join(__dirname,'sw.js'),'utf8').replace(/\r\n/g,'\n');
 write('web/sw.js','const version="'+hash.update(sw).digest('hex').slice(0,16)+'", assets='+JSON.stringify(prints)+';\n'+sw);
}
build().catch(e=>{console.error(e);process.exitCode=1});






