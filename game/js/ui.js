/* 界面：画棋盘、动画、玩家操作、卡片 */
(function () {
  'use strict';
  const { Engine: E, Board: B, AI } = window.FXQ;
  const NS = 'http://www.w3.org/2000/svg';
  const $ = (id) => document.getElementById(id);
  const I18N = window.FXQ.I18N;
  /** 按当前语言取一句：L('中文', 'English') */
  const L = I18N.L;
  const EN = () => I18N.lang === 'en';
  /** 触屏设备（手机、iPad）：没有鼠标悬停 */
  const TOUCH = () => window.matchMedia('(hover: none)').matches;
  const COLOR_EN = { red: 'Red', blue: 'Blue', yellow: 'Yellow', green: 'Green' };

  const TEXT = { red: '#d10000', blue: '#1414e0', yellow: '#9a8200', green: '#007a00' };
  const FLY = { red: '#ff0000', blue: '#0000ff', yellow: '#e8c400', green: '#008800' }; // 虚线航线（黄色加深，浅底上才看得清）
  /** 默认名称“红方”等；玩家可以在新游戏窗口里改名，颜色不变 */
  const DEFAULT_NAME = (c) => (EN() ? COLOR_EN[c] : E.COLORS[c].name + '方');
  const cleanName = (v) => String(v || '').replace(/[<>&"'`]/g, '').trim().slice(0, 8);
  let savedNames = {};
  try { savedNames = JSON.parse(localStorage.getItem('fxq.names') || '{}') || {}; } catch (e) { savedNames = {}; }
  let gameNames = {};   // 本局用的名字
  const NAME = (c) => gameNames[c] || DEFAULT_NAME(c);
  /** 卡名、卡面说明、补充说明（按语言） */
  const CN = (card) => (EN() && I18N.CARD_EN[card] ? I18N.CARD_EN[card][0] : E.CARDS[card].name);
  const DESC = (card) => (EN() && I18N.CARD_EN[card] ? E.mapText(I18N.CARD_EN[card][1]) : E.mapText(E.CARDS[card].desc));
  const NOTE = (card) => E.mapText(EN() && I18N.CARD_EN[card] ? I18N.CARD_EN[card][2] : E.CARDS[card].note || '');
  /** 勾了“显示具体卡片功能”：对局里看这局的规则，没开局时看设置。勾了就到处写完整的功能，不用简略说明 */
  const fullText = () => !!(state ? state.rules.fullText : setup.fullText);
  const BRIEF = (card) => (EN() && I18N.BRIEF_EN[card] ? I18N.BRIEF_EN[card] : E.CARDS[card].brief || DESC(card));
  const durText = (k) => (k.forever ? L('一直持续', 'permanent') : k.dur ? L(`持续 ${k.dur} 轮`, `${k.dur} round${k.dur === 1 ? '' : 's'}`) : '');
  /** 卡片下面的说明（HTML）：简略说明里不写轮数，持续几轮、能不能被动用另外标出来 */
  function briefHtml(card) {
    if (fullText()) return escH(DESC(card));
    const k = E.CARDS[card];
    return escH(BRIEF(card)) + [durText(k), k.react ? L('可被动', 'passive') : ''].filter(Boolean).map((t) => ` <span class="brief-tag">${t}</span>`).join('');
  }
  /** 鼠标悬停在卡上：只写功能（勾了“显示具体卡片功能”时连补充说明一起写） */
  const hoverText = (card) => `${CN(card)}${L('：', ': ')}${DESC(card)}${fullText() && NOTE(card) ? '\n\n' + NOTE(card) : ''}`;
  // 特性卡
  const TN = (id) => (EN() && I18N.TRAIT_EN[id] ? I18N.TRAIT_EN[id][0] : E.TRAITS[id].name);
  const TD = (id) => (EN() && I18N.TRAIT_EN[id] ? I18N.TRAIT_EN[id][1] : E.TRAITS[id].desc);
  const TNOTE = (id) => (EN() && I18N.TRAIT_EN[id] ? I18N.TRAIT_EN[id][2] : E.TRAITS[id].note || '');
  const traitTag = (id) => (EN() ? ` "${E.TRAITS[id].icon} ${TN(id)}"` : `「${E.TRAITS[id].icon} ${TN(id)}」`);
  const TRAP = { block: ['🚧', '路障', '#e67e22', 'roadblock'], ice: ['🧊', '冰障', '#3fa9f5', 'ice wall'], bomb: ['💣', '炸弹', '#c0392b', 'bomb'], thin: ['⚠️', '险路', '#8e44ad', 'thin ice'] };
  const TRAP_CN = (k) => (TRAP[k] ? L(TRAP[k][1], TRAP[k][3]) : L('陷阱', 'trap'));
  const planeName = (c, i) => L(`${NAME(c)} ${i + 1} 号机`, `${NAME(c)} plane ${i + 1}`);
  // 图标和分类来自 卡片表.xlsx
  const ICON = {}, CAT = {};
  E.CARD_IDS.forEach((id) => { ICON[id] = E.CARDS[id].icon; CAT[id] = E.CARDS[id].cat; });
  /** 效果剩余时间的说法；长远投资只在目标自己的回合有效 */
  /** 效果显示的剩余轮数：对别人用的卡内部多记 1 轮（late），显示时减掉 */
  const fxRounds = (e) => Math.max(1, e.left - (e.late || 0));
  const fxLeft = (e) => (e.left >= E.FOREVER ? L('一直有效', 'permanent') : e.left === null ? (e.target === E.currentColor(state) ? L('本回合有效', 'this turn') : L('在其回合生效', 'on their turn')) : L(`剩 ${fxRounds(e)} 轮`, `${fxRounds(e)} round${fxRounds(e) === 1 ? '' : 's'} left`));
  /** 场地效果：作用于地图或地图格，显示在棋盘中间 */
  const FIELD_FX = E.FIELD_FX;
  /** 效果框的详细说明（鼠标悬停 / 触屏点一下） */
  function fxTip(e) {
    const head = `${ICON[e.card]} ${CN(e.card)}`;
    const bits = [];
    if (e.by !== e.target && E.CARDS[e.card]) bits.push(L(`${NAME(e.by)}用的`, `from ${NAME(e.by)}`));
    if (e.plane !== undefined && e.plane !== null) bits.push(L(`${e.plane + 1} 号机`, `plane ${e.plane + 1}`));
    if (e.card === 'despair') bits.push(L(`${NAME(e.target)}的终点格`, `${NAME(e.target)}'s finish`));
    bits.push(fxLeft(e));
    const off = !FIELD_FX.includes(e.card) && !E.fxOn(state, e) ? '\n' + L('（暂时不起作用）', '(suppressed for now)') : '';
    return `${head} · ${bits.join(' · ')}\n${DESC(e.card)}${off}`;
  }
  const fxTile = (e) => `<span class="fx-tile" title="${escH(fxTip(e))}"><i>${ICON[e.card]}</i><b>${e.left >= E.FOREVER ? '∞' : fxRounds(e)}</b></span>`;
  /** 棋盘中间（左上方那块空白）画场地效果框 */
  function renderField() {
    if (!layerField || !state) return;
    layerField.innerHTML = '';
    const list = state.effects.filter((e) => FIELD_FX.includes(e.card));
    const S = 46, G = 8, per = 3, [cx, cy] = B.field;
    const rows = Math.ceil(list.length / per);
    list.forEach((e, k) => {
      const r = Math.floor(k / per), n = Math.min(per, list.length - r * per), c = k % per;
      const x = cx + (c - (n - 1) / 2) * (S + G), y = cy + (r - (rows - 1) / 2) * (S + G);
      const g = el('g', { class: 'fx-field', transform: `translate(${x} ${y})` }, layerField);
      el('rect', { x: -S / 2, y: -S / 2, width: S, height: S, rx: 9, fill: '#33373e', stroke: '#3b82f6', 'stroke-width': 3 }, g);
      el('text', { y: -6, 'font-size': 20 }, g).textContent = ICON[e.card];
      el('text', { y: 14, 'font-size': 13, 'font-weight': 700, fill: '#fff' }, g).textContent = e.left >= E.FOREVER ? '∞' : fxRounds(e);
      el('title', {}, g).textContent = fxTip(e);
    });
  }
  const SRC_ZH = { start: '开局', chest: '宝箱', cell: '抽卡格', stay: '停留抽卡格', finish: '到达终点', draw2: '多多益善', invest: '长远投资', recycle: '循环利用', pity: '久未起飞的补偿', firstHit: '第一次被撞的补偿', steal: '拿来主义', fake: '鱼目混珠', share: '有福同享', supply: '基础卡补给点', shop: '卡片商店', promo: '卡片交易所', fort: '据点', trade: '自由买卖', trait: '特性卡', traitGift: '特性卡', finance: '理财大师' };
  const SRC_EN = { start: 'starting hand', chest: 'chest', cell: 'supply cell', stay: 'staying on a supply cell', finish: 'reaching the finish', draw2: 'The More the Merrier', invest: 'Long-Term Investment', recycle: 'Recycle', pity: 'pity reward', firstHit: 'first-hit reward', steal: 'Finders Keepers', fake: 'Fool\'s Gold', share: 'Share the Wealth', supply: 'basic-card depot', shop: 'card shop', promo: 'Card Exchange', fort: 'stronghold', trade: 'free trade', trait: 'trait card', traitGift: 'trait card', finance: 'Money Master' };
  const SRC = new Proxy({}, { get: (_, k) => (EN() ? SRC_EN : SRC_ZH)[k] });
  /** 血量变化的原因 */
  const HP_SRC = (src) => (src === 'shop' ? L('交易所促销', 'Exchange promotion') : src === 'finish' ? L('飞机到达终点', 'a plane finishing') : src === 'crash' ? L('撞子', 'collision') : E.CARDS[src] ? L(`「${CN(src)}」`, `"${CN(src)}"`) : '');
  const HOME_CAUSE_ZH = { capture: '被撞', strike: '被卡片撞', bomb: '踩到炸弹', thin: '险路塌了', fake: '打开了假宝箱' };
  const HOME_CAUSE_EN = { capture: 'was hit', strike: 'was hit by a card', bomb: 'stepped on a bomb', thin: 'fell through thin ice', fake: 'opened a fake chest' };
  const HOME_CAUSE = new Proxy({}, { get: (_, k) => (EN() ? HOME_CAUSE_EN : HOME_CAUSE_ZH)[k] });
  /** 电脑、预览只知道自己放的假宝箱：模拟前把别人的去掉 */
  function myView(st, color) {
    if (!(st.fakes || []).some((x) => x.by !== color)) return st;
    const v = E.clone(st);
    v.fakes = v.fakes.filter((x) => x.by === color);
    return v;
  }
  /** 被撞的飞机：用了金蝉脱壳的写“回到起飞点” */
  const victimsText = (vs) => vs.map((v) => (EN() ? COLOR_EN[v.color][0] : NAME(v.color).slice(0, 1)) + (v.plane + 1) + (v.to === E.TAKEOFF ? L('（金蝉脱壳，回到起飞点）', ' (Shed the Shell: back to the launch pad)') : '')).join(L('、', ', '));

  const MEDAL = ['🥇', '🥈', '🥉'];

  let state = null;
  let busy = false;
  let speed = 1.8;
  let gen = 0;               // 新开一局时自增，用来取消旧的定时器
  let setup = {
    seats: { red: 'human', blue: 'ai', yellow: 'ai', green: 'ai' },
    levels: Object.fromEntries(E.ORDER.map(c => [c, 'normal'])),
    llmModel: {},    // 真AI 座位用的模型 id
    speed: 1.8,
    mode: 'classic', // 'faf' 带血量 / 'classic' 经典飞行棋（默认）
    hidden: true,    // 卡片隐藏（热座模式不能用）
    twoLaps: true,   // 4号机跑两圈
    traits: true,    // 启用特性卡
    ban: true,       // 卡片随机 Ban
    sketch: false,   // 使用简笔画卡面（不用 card-art 的卡面图）
    fullText: false, // 显示具体卡片功能（不用简略说明）
    map: null,       // 自制地图；null 是经典地图
    debug: false,    // 调试模式：能输改局面的斜杠命令（单机，或联机的房主）
  };   // 规则每次打开都是默认值，不记住上次的选择
  let selCard = null;        // 选中的手牌序号
  let handColor = null;      // 手牌区正在显示谁的牌
  let targeting = null;      // {kind:'cell'|'piece', choices, resolve}
  let askDone = null;
  let storeGains = null;     // 逛店期间买到的公开卡，关店后一起弹出
  let storeView = false;      // 玩家在商店里：整个逛店期间弹窗不关，每次提问原地刷新        // 当前提问弹窗的关闭函数
  let viewerColor = null;    // 卡片隐藏：最近操作的那位玩家（几名玩家轮流用一台电脑时）

  // ======================== 模式与联机 ========================
  // 局域网、互联网只差房间在哪台服务器上，玩法一样：对局在房主的浏览器里跑（规则、电脑、真AI 都在房主这边）；客人只显示房主发来的状态，
  // 自己的操作（掷骰、走棋、用卡、回答提问）发给房主执行。服务器（serve.js）只管房间和转发。
  const NET = window.FXQ.NET;
  let playMode = 'single';   // 'single' 单机 / 'hotseat' 热座 / 'lan' 联机（局域网、互联网都是）
  let netKind = 'lan';       // 联机：'lan' 局域网 / 'net' 互联网
  let role = null;           // 局域网：'host' 房主 / 'guest' 客人；单机、热座是 null
  let myColor = null;        // 局域网：本机玩家的颜色
  let inGame = false;        // 正在一局里（主菜单、房间等待时不算）
  let room = { id: '', pid: '', members: [], started: false };   // 服务器发来的房间信息
  let assign = {};           // 房主：“玩家”座位 -> 成员 pid
  let seatOf = {};           // 房主：对局里由客人操作的颜色 -> pid
  let awaySeat = {};         // 房主：退出了但还能回来的客人 pid -> 颜色
  const offSince = {};       // pid -> 掉线的时间
  let netMeta = {};          // 客人：每个座位是谁在下 {kind, model, off}
  let guestSetup = null;     // 客人：房主发来的设置（只读）
  let hostBusy = false;      // 客人：房主那边正在执行一个行动，先别操作
  let netInfo = null;        // 服务器给的局域网地址；null 表示不能联机
  const REMOTE_WAIT = 30000; // 客人掉线这么久，轮到他时由电脑代打
  const TIMED = { react: false, tradeOffer: false, tradeRaise: null, tradeCounter: false };   // 客人那边 10 秒倒计时的提问：太久没回音按“不用”
  const SERVER_EN = { '没有这个房间': 'No such room', '这个房间已经开始游戏了': 'That room has already started', '房间满了（最多 4 人）': 'The room is full (4 players at most)', '不在房间里（房间可能已经解散）': 'Not in the room (it may have been closed)', '只有房主能开始游戏': 'Only the host can start the game', '只接受局域网内的请求': 'Only requests from the local network are accepted', '操作太频繁，过一分钟再试': 'Too many requests; try again in a minute', '房间太多了，过一会儿再试': 'Too many rooms right now; try again later', '你被房主移出了这个房间': 'The host removed you from this room', '连不上互联网联机服务器': 'Can\'t reach the online server', '只有房主能踢人': 'Only the host can remove players', '这个人不在房间里': 'That person is not in the room' };
  const onWeb = () => !!(netInfo && netInfo.public);   // 页面来自网站（serve.js --public），不是家里的电脑
  const netErr = (e) => {
    if (!EN()) return e.message;
    const v = /^版本不同：房间是 (.+)，你是 (.+)。/.exec(e.message);
    return v ? `Different versions: the room is ${v[1]}, you have ${v[2]}. Reload the page or update the game` : SERVER_EN[e.message] || e.message;
  };

  const svg = $('board');
  const pieces = {};         // color -> [{g, rot, x, y, h}]
  let layerHL, layerPieces, layerMarks, layerPick, layerGhosts, layerField;
  const ghosts = {};         // 灵魂出窍：效果 uid -> {g, x, y}

  function el(tag, attrs, parent) {
    const n = document.createElementNS(NS, tag);
    for (const k in attrs) n.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(n);
    return n;
  }
  const pts = (poly) => poly.map((p) => p[0].toFixed(2) + ',' + p[1].toFixed(2)).join(' ');
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms * speed));
  const playerOf = (c) => state.players.find((p) => p.color === c);
  /** 房主这边：这个颜色由局域网里的客人操作 */
  const isRemote = (c) => role === 'host' && !!seatOf[c] && playerOf(c).type === 'human';
  /** 这台设备上的玩家（客人只有自己的颜色） */
  const isHuman = (c) => (role === 'guest' ? c === myColor : playerOf(c).type === 'human' && !isRemote(c));
  /** 客人掉线太久：轮到他时先由电脑代打（回来后接着自己下） */
  const remoteWaiting = (c) => isRemote(c) && !(offSince[seatOf[c]] && Date.now() - offSince[seatOf[c]] >= REMOTE_WAIT);
  const toGuests = (m) => { if (role === 'host' && inGame) NET.send('all', m); };
  const toSeat = (c, m) => { if (role === 'host' && seatOf[c]) NET.send(seatOf[c], m); };

  // ======================== 真AI（OpenRouter 上的大模型） ========================
  const LLM = window.FXQ.LLM;
  LLM.loadCfg();
  const escH = (s) => String(s).replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));
  /** 真AI 玩家（连续出错改由电脑代打后就不算了） */
  const isLLM = (c) => role !== 'guest' && playerOf(c).type === 'llm' && LLM.isLLM(c);
  /** 从这台设备看，这个座位是谁在下：'me' 本机玩家（局域网）/ 'human' 玩家 / 'llm' 真AI / 'llmOff' 真AI 改由电脑代打 / 'ai' 电脑 */
  function seatKind(c) {
    if (role === 'guest') return c === myColor ? 'me' : (netMeta[c] || {}).kind || 'ai';
    const p = playerOf(c);
    if (p.type === 'human') return role && c === myColor ? 'me' : 'human';
    if (p.type === 'llm') return LLM.isLLM(c) ? 'llm' : 'llmOff';
    return 'ai';
  }
  const seatModel = (c) => (role === 'guest' ? (netMeta[c] || {}).model || '' : LLM.shortName((LLM.seatInfo(c) || {}).model));
  function seatOffline(c) {
    if (role === 'guest') return !!(netMeta[c] || {}).off;
    const pid = role === 'host' && seatOf[c];
    return !!(pid && offSince[pid]);
  }
  const difficultyNames = () => ({easy:L('简单','Easy'),normal:L('普通','Normal'),hard:L('困难','Hard'),master:L('大师','Master')});
  const difficulty = c => playerOf(c).type === 'ai' ? state.levels?.[c] || 'easy' : 'easy';
  const localAI = c => playerOf(c).type === 'ai' ? window.FXQ.Strategy : AI;
  function typeLabel(c) {
    const k = seatKind(c);
    if (k === 'me') return L('你', 'You');
    if (k === 'human') return L('玩家', 'Player') + (seatOffline(c) ? L('（掉线）', ' (offline)') : '');
    if (k === 'llm') return L('真AI', 'Real AI');
    if (k === 'llmOff') return L('真AI（电脑代打）', 'Real AI (computer standing in)');
    return L('电脑', 'Computer') + ' · ' + difficultyNames()[difficulty(c)];
  }
  let thinking = null;       // 正在等模型回答的玩家
  /** 等模型回答：期间界面显示“思考中”，不让别的操作插进来 */
  let thinkStop = null;      // 房主踢出正在想的真AI：不等它了
  async function think(c, fn, instead = () => null) {
    const was = busy, myGen = gen;
    busy = true;
    thinking = c;
    toGuests({ t: 'think', c });
    if (state) renderSide();
    const stop = new Promise((r) => { thinkStop = () => r(true); });
    const mine = thinkStop;
    try { return await Promise.race([fn(), stop.then(instead)]); } finally {
      if (thinkStop === mine) thinkStop = null;
      if (myGen === gen) {   // 回溯、读档以后，这一次想的就不算了
      thinking = null;
      toGuests({ t: 'think', c: null });
      busy = was;
      if (state) renderSide();
      }
    }
  }
  /** 规则要点（从规则窗口取文字）；经典模式不给血量那一节 */
  function rulesText(mode) {
    const out = [];
    let skip = false;
    for (const node of $('modal-rules').querySelector('.lang-zh').children) {
      if (node.tagName === 'H3') {
        skip = mode === 'classic' && /FAF/.test(node.textContent);
        if (!skip) out.push('## ' + node.textContent.trim());
        continue;
      }
      if (skip || !/^(OL|UL)$/.test(node.tagName)) continue;
      [...node.children].forEach((li, k) => out.push(`${node.tagName === 'OL' ? k + 1 + '.' : '-'} ${li.textContent.replace(/\s+/g, ' ').trim()}`));
    }
    return out.join('\n');
  }
  /** 最近的对局记录（给模型看）：不含别的真AI的想法；别人看不见的得卡换成“看不见的卡” */
  let logSeq = 0;
  /** 对局记录里编号大于 since 的条目（按时间顺序，最多 80 条），不含真AI 的想法；别人看不见的得卡换成“看不见的卡” */
  function recentFor(me, since = 0) {
    const items = [...$('log').children].filter((li) => !li.classList.contains('llm') && Number(li.dataset.seq) > since).slice(0, 80).reverse();
    const lines = items.map((li) => {
      if (li.dataset.owner && li.dataset.owner !== me) return li.dataset.alt;
      return li.textContent.replace(/\s+/g, ' ').trim();
    }).filter(Boolean);
    return { lines, seq: logSeq };
  }
  LLM.init({
    NAME: (c) => NAME(c),
    ctxText: (ctx) => ctxText(ctx).replace(/<[^>]+>/g, ''),
    recent: (st, me, since) => recentFor(me || (thinking || E.currentColor(st)), since || 0),
    rules: (st) => rulesText(st.rules.mode),
    // 真AI 的想法不显示：它会提到自己的手牌，开了“卡片隐藏”就等于把牌亮出来了
    onThought: () => {},
    onFallback: (c, why, gaveUp) => {
      if (!state || !inGame || !LLM.seatInfo(c)) return;   // 已经被踢出，或者不在对局里了
      log(L(`⚠️ ${who(c)} 的真AI${gaveUp ? '连续出错，本局剩下的由电脑代打' : '这一步出错，由电脑代打'}：${escH(why)}`, `⚠️ ${who(c)}'s Real AI ${gaveUp ? 'failed repeatedly; the computer plays for it for the rest of the game' : 'failed this step; the computer played it'}: ${escH(why)}`), 'bad');
      toast(L(`${NAME(c)}的真AI出错：${why}`, `${NAME(c)}'s Real AI failed: ${why}`));
      if (gaveUp && state) renderSide();
    },
    onUsage: () => { if (state) renderPlayers(); },
    // 外部玩家（对局接口）主动说的话：所有人都看得见
    onSay: (c, text) => log(`💬 ${who(c)}：${escH(text)}`, 'say'),
  });

  // ======================== 棋盘 ========================
  /** 标记放在格子正中（在棋子下面） */
  function markPos(n) {
    return B.byId[String(n)].c;
  }

  function drawBoard() {
    B.use(state ? state.map : null);
    B.computeLabels();
    $('legend-ring').textContent = `1–${E.RING}`;
    $('legend-lane').textContent = `RL1–RL${E.LANE_LEN}`;
    $('legend-cards').textContent = E.CARD_CELLS.join('/');
    svg.innerHTML = '';
    const defs = el('defs', {}, svg);
    E.ORDER.forEach((c) => {
      const m = el('marker', { id: 'arr-' + c, viewBox: '0 0 10 10', refX: 6, refY: 5, markerWidth: 3.2, markerHeight: 3.2, orient: 'auto' }, defs);
      el('path', { d: 'M0,0 L10,5 L0,10 z', fill: FLY[c] }, m);
    });
    const f = el('filter', { id: 'pshadow', x: '-50%', y: '-50%', width: '200%', height: '200%' }, defs);
    el('feDropShadow', { dx: 0, dy: 2, stdDeviation: 1.8, 'flood-color': '#000', 'flood-opacity': 0.45 }, f);

    el('rect', { x: 2.5, y: 2.5, width: 945, height: 945, rx: 25, fill: '#fff', stroke: '#1d2433', 'stroke-width': 5 }, svg);

    const gCells = el('g', { stroke: '#fff', 'stroke-width': 3, 'stroke-linejoin': 'round' }, svg);
    // 格子：浅色纯色块，白色缝隙分隔
    B.hangars.forEach((h) => el('polygon', { points: pts(h.poly), fill: B.LIGHT[h.color] }, gCells));
    B.arrows.forEach((a) => el('polygon', { points: pts(a.poly), fill: B.LIGHT[a.color] }, gCells));
    B.cells.filter((c) => c.kind === 'ring')   // 入口格画在箭头上面，单独成一格
      .forEach((c) => el('polygon', { points: pts(c.poly), fill: B.LIGHT[c.color] }, gCells));

    // 起飞点：更浅的底 + 虚线框 + 飞机标记
    B.takeoffs.forEach((t) => {
      el('polygon', {
        points: pts(t.poly), fill: B.LIGHT[t.color], 'fill-opacity': 0.45,
        stroke: B.INK[t.color], 'stroke-opacity': 0.6, 'stroke-width': 3, 'stroke-dasharray': '6 4',
      }, svg);
    });

    // 停机坪、跑道、终点保留圆点；外圈 1–52 是纯色格，不画圆点
    const gSpots = el('g', {}, svg);
    B.cells.forEach((c) => {
      const ink = B.INK[c.owner];
      if (c.kind === 'ring') return;
      if (c.kind === 'takeoff') {
        planeMark(gSpots, c.c, B.headingFor(c.owner, E.TAKEOFF), ink, 0.45, 1);
        return;
      }
      el('circle', { cx: c.c[0], cy: c.c[1], r: c.r, fill: '#fff', stroke: ink, 'stroke-opacity': 0.25, 'stroke-width': 1.5 }, gSpots);
      if (c.kind === 'hangar') planeMark(gSpots, c.c, B.headingFor(c.owner, -1, Number(c.id.slice(2)) - 1), ink, 0.22, 1.1);
      if (c.kind === 'finish') {
        el('circle', { cx: c.c[0], cy: c.c[1], r: c.r - 4, fill: 'none', stroke: ink, 'stroke-width': 2.5, 'stroke-opacity': 0.6 }, gSpots);
        el('circle', { cx: c.c[0], cy: c.c[1], r: 4, fill: ink, 'fill-opacity': 0.7 }, gSpots);
      }
    });

    // 虚线飞行航线
    const gFly = el('g', { fill: 'none', 'stroke-linecap': 'round' }, svg);
    B.flights.forEach((fl) => {
      const [x1, y1] = fl.from, [x2, y2] = fl.to;
      const len = Math.hypot(x2 - x1, y2 - y1), ux = (x2 - x1) / len, uy = (y2 - y1) / len;
      const a = [x1 + ux * 22, y1 + uy * 22], b = [x2 - ux * 26, y2 - uy * 26];
      el('line', { x1: a[0], y1: a[1], x2: b[0], y2: b[1], stroke: '#fff', 'stroke-width': 13, 'stroke-opacity': 0.55 }, gFly);
      el('line', {
        x1: a[0], y1: a[1], x2: b[0], y2: b[1], stroke: FLY[fl.color], 'stroke-width': 7,
        'stroke-dasharray': '14 14', 'stroke-linecap': 'butt', 'marker-end': `url(#arr-${fl.color})`,
      }, gFly);
    });

    // 自制地图：小三角指明从哪里上外圈、从哪里拐进跑道
    if (B.turns.length) el('g', {}, svg).innerHTML = B.turns.map(B.turnSvg).join('');

    // 编号
    const gLab = el('g', { 'text-anchor': 'middle', 'dominant-baseline': 'central', 'font-weight': 600 }, svg);
    B.cells.forEach((c) => {
      const t = el('text', {
        x: c.label.x, y: c.label.y, 'font-size': c.fs,
        fill: B.INK[c.kind === 'ring' ? c.color : c.owner], 'fill-opacity': 0.6,
        'font-family': 'Consolas, "Cascadia Mono", "Segoe UI", monospace',
      }, gLab);
      t.textContent = c.id;
    });

    layerMarks = el('g', { 'text-anchor': 'middle', 'dominant-baseline': 'central' }, svg);
    layerField = el('g', { 'text-anchor': 'middle', 'dominant-baseline': 'central' }, svg);   // 场地效果：棋盘中间的空白处
    layerHL = el('g', {}, svg);
    layerPieces = el('g', {}, svg);
    layerGhosts = el('g', { 'pointer-events': 'none' }, svg);   // 灵魂飘在棋子上面
    layerPick = el('g', {}, svg);
  }

  function planeMark(parent, [x, y], heading, fill, opacity, scale) {
    const g = el('g', { transform: `translate(${x} ${y}) rotate(${heading}) scale(${scale})` }, parent);
    el('path', { d: B.PLANE_PATH, fill, 'fill-opacity': opacity }, g);
    return g;
  }

  /** 一格里有几个标记时各自的位置（相对格子中心）和大小 */
  const MARK_LAYOUT = {
    1: { r: 17, f: 21, at: [[0, 0]] },
    2: { r: 11.5, f: 14, at: [[-9, -9], [9, 9]] },
    3: { r: 9.5, f: 11.5, at: [[0, -11], [-11, 7.5], [11, 7.5]] },
    4: { r: 9.5, f: 11.5, at: [[-10, -10], [10, -10], [-10, 10], [10, 10]] },
  };

  /** 抽卡格、宝箱、陷阱（路障、冰障）：同一格有多个标记时缩小后一起显示 */
  function renderMarks() {
    if (!layerMarks) return;
    layerMarks.innerHTML = '';
    const cells = {}, at = {};
    const add = (n, m) => (cells[n] = cells[n] || []).push(m);
    // 经济大萧条只关别人：按“我”（没有人类玩家时按当前回合的玩家）画开关
    const slump = state && state.players && E.slumped(state, viewer() || E.currentColor(state));
    (state && state.shops ? state.shops : []).forEach((n) => add(n, slump ? { icon: '🛒', closed: true, title: L('卡片商店格（经济大萧条，关闭中）', 'Card shop (closed: Great Depression)') }
      : { icon: '🛒', fill: '#ffe8f3', stroke: '#c2408a', title: L(`卡片商店格：停在这里随机 ${E.STORE_SIZE} 张卡按价值买，也可以卖卡（每张 ${E.SELL_PRICE} 金币）`, `Card shop: stop here to buy from ${E.STORE_SIZE} random cards at their value, or sell cards (${E.SELL_PRICE} coin each)`) }));
    (state && state.coinPiles ? state.coinPiles : []).forEach((n) => add(n, { icon: '🪙', fill: '#fff6d6', stroke: '#b8860b', title: L('散落的金币：停在这里随机得 2~4 枚', 'Scattered coins: stop here for 2–4 coins') }));
    // 终点格：绝望时刻关闭的画 ⛔；四通八达生效时画 🔀
    if (state && state.rules.cards) E.ORDER.forEach((c) => {
      const k = 'F-' + c;
      if (E.closedF(state, c)) { at[k] = B.coordFor(c, E.FINISH); add(k, { icon: '⛔', fill: '#ffe3e3', stroke: '#b00020', title: L(`${NAME(c)}的终点格被「绝望时刻」关闭：停上去不算到达`, `${NAME(c)}'s finish is closed by Moment of Despair: stopping here doesn't finish`) }); }
      else if (E.hubOn(state)) { at[k] = B.coordFor(c, E.FINISH); add(k, { icon: '🔀', fill: '#eef', stroke: '#5050c0', title: L('四通八达：走过终点不退回，穿到对面的终点格', 'Crossroads: overshooting planes cross to the opposite finish') }); }
    });
    // 据点格：各色跑道的 L3，本轮开放的高亮
    if (state && state.rules.cards) E.ORDER.forEach((c) => {
      const k = 'L3-' + c, open = (state.forts || []).includes(c);
      at[k] = B.coordFor(c, E.LANE_START + E.L3);
      add(k, open && !slump ? { icon: '🏯', fill: '#ffd76a', stroke: '#c43c00', glow: true, title: L('据点（本轮开放）：停在这里得 1 张卡', 'Stronghold (open this round): stop here for 1 card') } : { icon: '🔒', closed: true, title: L('据点（本轮关闭）', 'Stronghold (closed this round)') });
    });
    E.CARD_CELLS.forEach((n) => add(n, slump ? { icon: '🃏', closed: true, title: L('抽卡格（经济大萧条，关闭中）', 'Supply cell (closed: Great Depression)') } : { icon: '🃏', faint: true, title: L('抽卡格：停在这里抽 2 张选 1 张；整回合停着没动再拿 1 张（不二选一）', 'Supply cell: stop here, draw 2 and keep 1; staying a whole turn gives 1 more card (no choice)') }));
    (state && state.supplies ? state.supplies : []).forEach((n) => add(n, { icon: '📦', fill: '#e3f0ff', stroke: '#3b6fb6', title: L('基础卡补给点：停在这里得 2 张基础卡（不会消失）', 'Basic-card depot: stop here for 2 basic cards (stays)') }));
    // 鱼目混珠的假宝箱和普通宝箱画得一模一样
    (state ? state.chests.concat((state.fakes || []).map((x) => x.cell)) : []).sort((a, b) => a - b)
      .forEach((n) => add(n, { icon: '🎁', fill: '#fff3c4', stroke: '#c48a00', title: L('宝箱', 'Chest') }));
    (state ? state.barriers : []).forEach((b) => {
      const [icon, cn, stroke] = TRAP[b.kind];
      add(b.cell, { icon, fill: '#fff', stroke, title: L(`${NAME(b.by)}放的${cn}（陷阱）`, `${NAME(b.by)}'s ${TRAP[b.kind][3]} (trap)`) });
    });
    for (const n in cells) {
      const list = cells[n];
      const lay = MARK_LAYOUT[Math.min(list.length, 4)];
      const [cx, cy] = at[n] || markPos(n);
      list.slice(0, 4).forEach((m, k) => {
        const x = cx + lay.at[k][0], y = cy + lay.at[k][1];
        const g = el('g', {}, layerMarks);
        if (m.closed) {
          el('circle', { cx: x, cy: y, r: lay.r * 0.75, fill: '#e4e4e4', 'fill-opacity': 0.7, stroke: '#9a9a9a', 'stroke-width': 1.5, 'stroke-dasharray': '3 2' }, g);
          el('text', { x, y: y + 1, 'font-size': lay.f * 0.7, opacity: 0.6 }, g).textContent = m.icon;
        } else if (m.faint) {
          el('text', { x, y: y + 1, 'font-size': lay.f + 1, opacity: 0.45 }, g).textContent = m.icon;
        } else {
          if (m.glow) el('circle', { cx: x, cy: y, r: lay.r + 5, fill: 'none', stroke: m.stroke, 'stroke-width': 2, 'stroke-opacity': 0.45 }, g);
          el('circle', { cx: x, cy: y, r: lay.r, fill: m.fill, 'fill-opacity': 0.9, stroke: m.stroke, 'stroke-width': list.length > 1 ? 2 : 2.5 }, g);
          el('text', { x, y: y + 1, 'font-size': lay.f }, g).textContent = m.icon;
        }
        el('title', {}, g).textContent = m.title;
      });
    }
  }

  // ======================== 棋子 ========================
  function createPieces() {
    E.useMap(state.map);
    if (B.id !== E.mapId) drawBoard();   // 这局用的地图和现在画着的不一样
    layerPieces.innerHTML = '';
    layerGhosts.innerHTML = '';
    for (const k in ghosts) delete ghosts[k];
    for (const k in pieces) delete pieces[k];
    state.players.forEach(({ color }) => {
      pieces[color] = state.planes[color].map((_, i) => {
        const g = el('g', { class: 'piece' }, layerPieces);
        el('circle', { class: 'halo', r: 24, fill: 'none', stroke: '#1d2433', 'stroke-width': 3, 'stroke-dasharray': '5 4' }, g);
        el('circle', { class: 'ice', r: 21, fill: '#bfe6ff', 'fill-opacity': 0.6, stroke: '#3fa9f5', 'stroke-width': 4 }, g);
        el('circle', { r: 16.5, fill: B.HEX[color], stroke: color === 'yellow' ? '#8a7400' : '#fff', 'stroke-width': 2.5, filter: 'url(#pshadow)' }, g);
        const rot = el('g', {}, g);
        el('path', { d: B.PLANE_PATH, fill: color === 'yellow' ? '#4d4000' : '#fff', transform: 'scale(.72)' }, rot);
        const title = el('title', {}, g);
        let lap = null;
        if (state.rules.twoLaps && i === E.LAP_PLANE) {
          lap = el('g', { class: 'lap-badge', transform: 'translate(15 -15)' }, g);
          el('rect', { x: -12, y: -8, width: 24, height: 15, rx: 7, fill: '#1d2433', stroke: '#fff', 'stroke-width': 1.5 }, lap);
          lap.t = el('text', { x: 0, y: 3.5, 'text-anchor': 'middle', 'font-size': 10, 'font-weight': 700, fill: '#fff' }, lap);
        }
        g.addEventListener('click', () => onPieceClick(color, i));
        g.addEventListener('mouseenter', () => onPieceHover(color, i, true));
        g.addEventListener('mouseleave', () => onPieceHover(color, i, false));
        return { g, rot, title, lap, x: 0, y: 0, h: 0, s: 1 };
      });
    });
    layoutPieces(false);
  }

  // ---------- 灵魂出窍：半透明的灵魂棋子 ----------
  // 灵魂和飞机一样放在格子正中；和别的飞机同一格时，像几架飞机叠在一格一样错开（位置在 layoutPieces 里算好）
  const GHOST_OFF = [0, 0];
  const ghostSlot = {};
  function ghostAt(e) {
    const g = ghostSlot[e.uid];
    if (g && g.pos === e.pos) return g.xy;
    return B.coordFor(e.target, e.pos, e.plane);
  }
  function syncGhosts() {
    if (!layerGhosts || !state) return;
    const live = new Set();
    state.effects.filter((e) => (e.card === 'soul' || e.card === 'spirit') && e.pos !== undefined).forEach((e) => {
      live.add(String(e.uid));
      let gh = ghosts[e.uid];
      if (!gh) {
        const g = el('g', { class: 'ghost-piece' }, layerGhosts);
        el('circle', { r: 15, fill: B.HEX[e.target], 'fill-opacity': 0.28, stroke: B.HEX[e.target], 'stroke-width': 2.5, 'stroke-dasharray': '4 3' }, g);
        el('path', { d: B.PLANE_PATH, fill: B.HEX[e.target], 'fill-opacity': 0.55, transform: 'scale(.6)' }, g);
        el('text', { y: -15, 'text-anchor': 'middle', 'font-size': 11 }, g).textContent = e.card === 'spirit' ? '🕊️' : '👤';
        el('title', {}, g).textContent = L(`${NAME(e.target)} ${e.plane + 1} 号机的${e.card === 'spirit' ? '永久灵魂（我怎么飞起来了）' : '灵魂（灵魂出窍）'}`, `${NAME(e.target)} plane ${e.plane + 1}'s ${e.card === 'spirit' ? 'permanent ghost (Why Am I Flying?)' : 'ghost (Out of Body)'}`);
        gh = ghosts[e.uid] = { g, x: 0, y: 0 };
        const [x, y] = ghostAt(e);
        placeGhost(gh, x, y);
      }
    });
    for (const k in ghosts) if (!live.has(k)) { ghosts[k].g.remove(); delete ghosts[k]; }
  }
  function placeGhost(gh, x, y) { gh.x = x; gh.y = y; gh.g.setAttribute('transform', `translate(${x.toFixed(1)} ${y.toFixed(1)})`); }
  function tweenGhost(gh, x, y, dur) {
    const x0 = gh.x, y0 = gh.y;
    return tween(dur, (k) => { const e = ease(k); placeGhost(gh, x0 + (x - x0) * e, y0 + (y - y0) * e); });
  }
  function layoutGhosts() {
    syncGhosts();
    state.effects.filter((e) => (e.card === 'soul' || e.card === 'spirit') && ghosts[e.uid]).forEach((e) => { const [x, y] = ghostAt(e); placeGhost(ghosts[e.uid], x, y); });
  }

  function setPiece(pc, x, y, h, s = 1) {
    pc.x = x; pc.y = y; pc.h = h; pc.s = s;
    pc.g.setAttribute('transform', `translate(${x.toFixed(2)} ${y.toFixed(2)}) scale(${s.toFixed(3)})`);
    pc.rot.setAttribute('transform', `rotate(${h.toFixed(1)})`);
  }

  const OFFSETS = {
    1: [[0, 0]],
    2: [[-6, -5], [6, 5]],
    3: [[-7, -5], [7, -5], [0, 7]],
    4: [[-7, -7], [7, -7], [-7, 7], [7, 7]],
  };

  /** 按当前 state 把所有棋子放到位（同格叠放时错开） */
  function layoutPieces(animate) {
    const groups = {};
    state.players.forEach(({ color }) => {
      state.planes[color].forEach((p, i) => {
        if (p === E.GONE) { pieces[color][i].g.style.display = 'none'; return; }   // 变成永久灵魂的本体不在棋盘上
        const id = B.cellIdFor(color, p, i);
        (groups[id] = groups[id] || []).push([color, i, p]);
      });
    });
    // 灵魂也占一个位置，和同一格的飞机一起错开
    state.effects.filter((e) => (e.card === 'soul' || e.card === 'spirit') && e.pos != null).forEach((e) => {
      const id = B.cellIdFor(e.target, e.pos, e.plane);
      if (B.byId[id]) (groups[id] = groups[id] || []).push(['ghost', e.uid, e.pos]);
    });
    const jobs = [];
    for (const id in groups) {
      const list = groups[id];
      const offs = OFFSETS[Math.min(list.length, 4)];
      list.forEach(([color, i, p], k) => {
        const [cx, cy] = B.byId[id].c;
        const [ox, oy] = offs[k] || [0, 0];
        if (color === 'ghost') { ghostSlot[i] = { pos: p, xy: [cx + ox, cy + oy] }; return; }
        const pc = pieces[color][i];
        pc.g.style.display = p === E.GONE ? 'none' : '';
        const back = E.isInFlight(p) && E.dirOf(state, color, i) < 0;
        const h = B.headingFor(color, p, i, back);
        const fz = state.frozen && state.frozen[color][i];
        const hid = E.isInFlight(p) && E.isHidden(state, color, i);
        const dg = state.danger && state.danger.some((d) => d.color === color && d.plane === i && d.pos === state.planes[color][i]);
        pc.g.classList.toggle('frozen', !!fz);
        pc.g.classList.toggle('hidden-plane', hid);
        pc.g.classList.toggle('danger', !!dg);
        pc.g.classList.toggle('reversed', back);
        const lapN = pc.lap ? state.passes[color][i] : null;
        if (pc.lap) {
          pc.lap.style.display = E.isInFlight(p) && !E.laneOf(color, p) ? '' : 'none';
          pc.lap.t.textContent = `${Math.min(lapN, E.LAPS)}/${E.LAPS}`;
        }
        pc.title.textContent = EN()
          ? `${NAME(color)} plane ${i + 1} · ${id}${pc.lap ? (lapN >= E.LAPS ? ' · both laps done' : ` · passed its lane entry ${lapN} time${lapN === 1 ? '' : 's'} (turns in on pass ${E.LAPS})`) : ''}${fz ? ' · frozen' : ''}${hid ? ' · stealthed' : ''}${back ? ' · moving backward' : ''}${dg ? ' · on thin ice' : ''}`
          : `${NAME(color)} ${i + 1} 号机 · ${id}${pc.lap ? (lapN >= E.LAPS ? ' · 两圈已跑完' : ` · 已经过自家跑道入口 ${lapN} 次（第 ${E.LAPS} 次才拐进跑道）`) : ''}${fz ? ' · 被冻住' : ''}${hid ? ' · 隐形' : ''}${back ? ' · 倒着走' : ''}${dg ? ' · 在险路上' : ''}`;
        if (animate) jobs.push(tweenPiece(pc, cx + ox, cy + oy, { dur: 160, heading: h }));
        else setPiece(pc, cx + ox, cy + oy, h);
      });
    }
    layoutGhosts();
    return Promise.all(jobs);
  }

  const ease = (k) => (k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2);
  function tween(dur, fn) {
    return new Promise((res) => {
      const t0 = performance.now();
      const total = Math.max(1, dur * speed);
      function frame(t) {
        const k = Math.min(1, (t - t0) / total);
        fn(k);
        if (k < 1) requestAnimationFrame(frame); else res();
      }
      requestAnimationFrame(frame);
    });
  }
  function tweenPiece(pc, x, y, { dur = 200, lift = 0, heading = null } = {}) {
    const x0 = pc.x, y0 = pc.y, h0 = pc.h;
    let dh = heading === null ? 0 : heading - h0;
    dh = ((dh % 360) + 540) % 360 - 180;
    layerPieces.appendChild(pc.g);
    return tween(dur, (k) => {
      const e = ease(k);
      setPiece(pc, x0 + (x - x0) * e, y0 + (y - y0) * e, h0 + dh * Math.min(1, k * 2.5), 1 + lift * Math.sin(Math.PI * k));
    });
  }
  const angleTo = (pc, [x, y]) => (Math.atan2(y - pc.y, x - pc.x) * 180) / Math.PI + 90;

  function flash([x, y], color) {
    const c = el('circle', { cx: x, cy: y, r: 26, fill: 'none', stroke: color, 'stroke-width': 6, class: 'flash' }, layerHL);
    setTimeout(() => c.remove(), 800);
  }
  /** 飞机到终点：终点上蹦出一个小 🎉，四周撒几片彩纸 */
  function party([x, y], color) {
    const g = el('g', { class: 'party', transform: `translate(${x} ${y})` }, $('board'));   // 放在最上面，不被飞机挡住
    const paper = [color, '#f5c518', '#e53935', '#1e88e5', '#43a047', '#8e24aa'];
    for (let k = 0; k < 14; k++) {
      const a = (k / 14) * Math.PI * 2 + Math.random() * 0.3, r = 44 + Math.random() * 30;
      const bit = el('rect', { x: -4, y: -2.5, width: 8, height: 5, rx: 1, fill: paper[k % paper.length], class: 'party-bit' }, g);
      bit.style.setProperty('--dx', `${Math.cos(a) * r}px`);
      bit.style.setProperty('--dy', `${Math.sin(a) * r}px`);
      bit.style.setProperty('--spin', `${Math.round(Math.random() * 720 - 360)}deg`);
    }
    el('text', { class: 'party-pop', 'text-anchor': 'middle', 'dominant-baseline': 'central', 'font-size': 46 }, g).textContent = '🎉';
    setTimeout(() => g.remove(), 1300);
  }

  // ======================== 事件播放 ========================
  async function sendHome(victims) {
    await Promise.all(victims.map((v) => {
      const vp = pieces[v.color][v.plane];
      flash([vp.x, vp.y], '#c0392b');
      const dest = v.to === undefined ? E.HANGAR : v.to;
      const to = B.coordFor(v.color, dest, v.plane);
      return tweenPiece(vp, to[0], to[1], { dur: 650, lift: 0.5, heading: B.headingFor(v.color, dest, v.plane) });
    }));
  }

  /** 出牌展示：棋盘中央弹出放大的卡面，像大富翁那样亮一下 */
  async function showcase(ev) {
    if (covered()) return;   // 规则、菜单等窗口开着：不弹
    const wrap = document.querySelector('.board-wrap');
    wrap.querySelectorAll('.showcase').forEach((n) => n.remove());
    const box = document.createElement('div');
    box.className = 'showcase';
    box.style.setProperty('--pc', B.HEX[ev.color]);
    box.style.setProperty('--pt', TEXT[ev.color]);
    const head = document.createElement('div');
    head.className = 'sc-head';
    head.innerHTML = `<b>${NAME(ev.color)}</b> ${ev.react ? L('打出', 'plays') : L('使用', 'uses')}`;
    const tail = document.createElement('div');
    tail.className = 'sc-tail';
    tail.innerHTML = cardTargetText(ev).replace(/^[，、]/, '').replace(/^, /, '').replace(/^ → /, '→ ') || briefHtml(ev.card);
    box.append(head, cardEl(ev.card, { big: true }), tail);
    wrap.appendChild(box);
    const hold = (ev.react ? 900 : 1300) * speed;
    requestAnimationFrame(() => box.classList.add('in'));
    await new Promise((r) => setTimeout(r, hold));
    box.classList.add('out');
    await new Promise((r) => setTimeout(r, 220));
    box.remove();
  }

  /** 得到的卡：棋盘中间弹出，和出牌的样子区分开（彩色标题条、虚线框、从下往上浮起）。
   *  卡片隐藏时，看不见的卡弹灰色问号 */
  async function showGain(list) {
    if (covered()) return;
    const ev = list[0];
    const wrap = document.querySelector('.board-wrap');
    wrap.querySelectorAll('.showcase').forEach((n) => n.remove());
    const box = document.createElement('div');
    box.className = 'showcase gain';
    box.style.setProperty('--pc', B.HEX[ev.color]);
    box.style.setProperty('--pt', TEXT[ev.color]);
    const head = document.createElement('div');
    head.className = 'sc-head';
    head.innerHTML = L(`＋ <b>${NAME(ev.color)}</b> 获得 ${list.length > 1 ? list.length + ' 张卡' : '卡片'}`, `＋ <b>${NAME(ev.color)}</b> gets ${list.length > 1 ? list.length + ' cards' : 'a card'}`);
    const row = document.createElement('div');
    row.className = 'gain-row' + (list.length > 2 ? ' many' : '');
    list.forEach((g) => row.appendChild(cardEl(seesGain(g) ? g.card : null, { big: true })));
    const tail = document.createElement('div');
    tail.className = 'sc-tail';
    const from = SRC[ev.src] || ev.src;
    tail.textContent = !hiddenRule() ? L(`来自${from}`, `from ${from}`)
      : !ev.hidden ? L(`👁 公开 · 来自${from}`, `👁 public · from ${from}`)
        : seesGain(ev) ? L(`🔒 只有你看得见 · 来自${from}`, `🔒 only you can see it · from ${from}`)
          : L(`🔒 看不见 · 来自${from}`, `🔒 hidden · from ${from}`);
    box.append(head, row, tail);
    wrap.appendChild(box);
    requestAnimationFrame(() => box.classList.add('in'));
    await new Promise((r) => setTimeout(r, (900 + 250 * Math.min(list.length - 1, 4)) * speed));
    box.classList.add('out');
    await new Promise((r) => setTimeout(r, 220));
    box.remove();
  }

  async function play(events) {
    for (let ei = 0; ei < events.length; ei++) {
      const ev = events[ei];
      const pc = ev.plane !== undefined && pieces[ev.color] ? pieces[ev.color][ev.plane] : null;
      switch (ev.type) {
        case 'roll':
          lastDice = ev.value;
          drawDice(ev.value);
          if (ev.forced === 'ones' || ev.forced === 'sixes') { toast(L(`「${CN(ev.forced)}」：点数固定为 ${ev.value}`, `"${CN(ev.forced)}": the roll is fixed at ${ev.value}`)); await sleep(500); }
          if (ev.forced === 'whim') { toast(L(`「随心所欲」：选了 ${ev.value} 点`, `"As You Wish": chose ${ev.value}`)); await sleep(400); }
          if (ev.forced === 'twoDice' && ev.pair) { toast(L(`「三心二意」：掷出 ${ev.pair[0]} 和 ${ev.pair[1]}，选了 ${ev.value}`, `"Two Minds": rolled ${ev.pair[0]} and ${ev.pair[1]}, chose ${ev.value}`)); await sleep(500); }
          if (ev.ghost !== undefined) { toast(L(`👻 这一次走 ${ev.ghost + 1} 号机的灵魂`, `👻 This roll moves plane ${ev.ghost + 1}'s ghost`)); await sleep(300); }
          break;
        case 'card':
          renderSide();
          if (ev.cell) flash(B.byId[String(ev.cell)].c, '#1d2433');
          await showcase(ev);
          break;
        case 'negated': toast(L(`「${CN(ev.ctx.card)}」被${NAME(ev.by)}作废了`, `"${CN(ev.ctx.card)}" was cancelled by ${NAME(ev.by)}`)); await sleep(600); break;
        case 'shielded': toast(L(`${NAME(ev.color)}有「无懈可击」护体，「${CN(ev.ctx.card)}」无效`, `${NAME(ev.color)} is shielded by Ironclad: "${CN(ev.ctx.card)}" has no effect`)); await sleep(600); break;
        case 'boatsFree': toast(L(`⚓ 破釜沉舟：${NAME(ev.color)}第一次被撞，不丢金币`, `⚓ Burn the Boats: ${NAME(ev.color)}'s first collision costs no coins`)); await sleep(600); break;
        case 'calm': toast(L(`🍵 无事发生：全场 ${ev.n} 个效果都清掉了`, `🍵 Nothing Happened: all ${ev.n} effect${ev.n === 1 ? '' : 's'} cleared`)); await sleep(600); break;
        case 'disarmed': renderSide(); toast(L(`🫴 除你武器：${NAME(ev.color)}抢走了${NAME(ev.from)}打出的「${CN(ev.card)}」`, `🫴 Expelliarmus!: ${NAME(ev.color)} snatches the "${CN(ev.card)}" ${NAME(ev.from)} just played`)); await sleep(700); break;
        case 'evict': if (pc) pc.g.classList.add('frozen'); toast(L(`🚷 驱逐令：${planeName(ev.color, ev.plane)}冻住一回合，之后必须离开 ${ev.at} 号格`, `🚷 Eviction Notice: ${planeName(ev.color, ev.plane)} is frozen for a turn and must then leave cell ${ev.at}`)); await sleep(600); break;
        case 'evictHit': toast(L(`🚷 驱逐令：${planeName(ev.color, ev.plane)}没离开 ${ev.at} 号格，受到一次碰撞`, `🚷 Eviction Notice: ${planeName(ev.color, ev.plane)} didn't leave cell ${ev.at} and takes a collision`)); await sleep(600); break;
        case 'immune': toast(ev.trait ? L(`⚓ 破釜沉舟：${NAME(ev.color)}免除第一次碰撞`, `⚓ Burn the Boats: ${NAME(ev.color)} ignores the first collision`) : L(`${NAME(ev.color)}「无法选中」，免除碰撞`, `${NAME(ev.color)} is Untargetable: the collision is cancelled`)); await sleep(600); break;
        // ---- 第十一批：特性卡、新卡 ----
        case 'trait': renderSide(); toast(L(`${E.TRAITS[ev.trait].icon} ${NAME(ev.color)}选了特性「${TN(ev.trait)}」`, `${E.TRAITS[ev.trait].icon} ${NAME(ev.color)} picks the trait "${TN(ev.trait)}"`)); await sleep(700); break;
        case 'boatsStart': await layoutPieces(true); renderSide(); toast(L(`⚓ 破釜沉舟：${NAME(ev.color)}只剩 4 号机`, `⚓ Burn the Boats: ${NAME(ev.color)} has only plane 4`)); await sleep(600); break;
        case 'subsidy': renderSide(); toast(L(`🧧 消费补贴：${NAME(ev.color)}得 ${ev.amount} 金币`, `🧧 Shopping Subsidy: ${NAME(ev.color)} gets ${nCoins(ev.amount)}`)); await sleep(400); break;
        case 'surprise': toast(L(`🎁 小惊喜：${NAME(ev.color)}得到一张卡`, `🎁 Little Surprise: ${NAME(ev.color)} gets a card`)); await sleep(500); break;
        case 'storeRefresh': storeGains = []; toast(L(`🦊 小机灵鬼：${NAME(ev.color)}刷新了商店`, `🦊 Clever Clogs: ${NAME(ev.color)} refreshed the shop`)); await sleep(400); break;
        case 'ambition': toast(ev.win ? L(`🏆 胸怀大志：${NAME(ev.color)}第一个到达终点，得 3 张卡和 5 金币`, `🏆 High Hopes: ${NAME(ev.color)} finished first and gets 3 cards and 5 coins`) : L(`🏆 胸怀大志：${NAME(ev.by)}先到了终点，${NAME(ev.color)}扣 5 金币`, `🏆 High Hopes: ${NAME(ev.by)} finished first, ${NAME(ev.color)} loses 5 coins`)); await sleep(700); break;
        case 'hoarder': if (!ev.ok) { toast(L(`📚 卡片收藏家：${NAME(ev.color)}手牌少于 7 张，这回合不能主动用卡`, `📚 Card Hoarder: ${NAME(ev.color)} has fewer than 7 cards and can't play cards this turn`)); await sleep(500); } break;
        case 'patient': await layoutPieces(true); renderSide(); toast(L(`🧘 忍耐者：${NAME(ev.color)}的 1~3 号机到达终点，4 号机到了跑道入口`, `🧘 The Patient One: ${NAME(ev.color)}'s planes 1–3 reach the finish and plane 4 moves into the lane`)); await sleep(900); break;
        case 'finance': toast(L(`📈 理财大师：${NAME(ev.color)}金币到了 10，得到一张卡`, `📈 Money Master: ${NAME(ev.color)} reached 10 coins and gets a card`)); await sleep(400); break;
        case 'safekeep': renderSide(); toast(L(`🔒 妥善保管：${NAME(ev.color)}的手牌都藏起来了`, `🔒 Safekeeping: ${NAME(ev.color)}'s cards are all hidden`)); await sleep(500); break;
        case 'pieWait': toast(L(`🍰 分一杯羹：${NAME(ev.color)}还在等，不走棋`, `🍰 A Slice of the Pie: ${NAME(ev.color)} waits and doesn't move`)); await sleep(400); break;
        case 'pie': toast(L(`🍰 分一杯羹：${NAME(ev.by)}有飞机到终点，${NAME(ev.color)}的一架飞机也到终点`, `🍰 A Slice of the Pie: ${NAME(ev.by)} finished a plane, so one of ${NAME(ev.color)}'s planes finishes too`)); await layoutPieces(true); await sleep(700); break;
        case 'wind': toast(L(`🌪️ 呼风唤雨：${NAME(ev.color)}要走 ${ev.steps} 步`, `🌪️ Ride the Wind: ${NAME(ev.color)} goes ${ev.steps} steps`)); await sleep(500); break;
        case 'windCut': toast(L(`🌪️ 金币不够，只走 ${ev.steps} 步`, `🌪️ Not enough coins: only ${ev.steps} steps`)); await sleep(500); break;
        case 'equal': renderSide(); toast(L(`⚖️ 均富卡：大家的金币平分，每人 ${ev.base}${ev.lucky.length ? `，${ev.lucky.map(NAME).join('、')}多 1` : ''}`, `⚖️ Share Alike: coins split evenly, ${ev.base} each${ev.lucky.length ? `, +1 for ${ev.lucky.map(NAME).join(', ')}` : ''}`)); await sleep(700); break;
        case 'reveal': renderSide(); toast(L(`🔍 显而易见：${NAME(ev.target)}的手牌全部公开`, `🔍 Plain Sight: ${NAME(ev.target)}'s cards are all revealed`)); await sleep(600); break;
        case 'together': toast(L(`🫂 有难同当：${NAME(ev.color)}拉${NAME(ev.target)}下水`, `🫂 Misery Loves Company: ${NAME(ev.color)} drags ${NAME(ev.target)} down too`)); await sleep(700); break;
        case 'sweep': renderMarks(); if (ev.cells && ev.cells[0]) flash(markPos(ev.cells[0]), '#2e7d32'); toast(L(`🧹 为民除害：去掉了 ${ev.cells.join('、')} 号格的${ev.what === 'trap' ? TRAP_CN(ev.kind) : ev.what === 'chest' ? '宝箱' : '散落金币'}`, `🧹 Clean Sweep: removed the ${ev.what === 'trap' ? TRAP_CN(ev.kind) : ev.what === 'chest' ? 'chest' : 'scattered coins'} on cell ${ev.cells.join(', ')}`)); await sleep(600); break;
        case 'linkFollow': toast(L(`🔗 我们联合：${planeName(ev.target, ev.plane)}跟着走 ${ev.steps} 步`, `🔗 Joined at the Wing: ${planeName(ev.target, ev.plane)} follows for ${ev.steps} steps`)); await sleep(400); break;
        case 'linkStay': toast(L(`🔗 ${planeName(ev.target, ev.plane)}被冻住，没有跟着走`, `🔗 ${planeName(ev.target, ev.plane)} is frozen and doesn't follow`)); await sleep(400); break;
        case 'trapIgnore': toast(L(`⚓ 破釜沉舟：无视${TRAP_CN(ev.kind)}`, `⚓ Burn the Boats: ignores the ${TRAP_CN(ev.kind)}`)); await sleep(400); break;
        case 'fakeFree': renderMarks(); toast(L(`⚓ 破釜沉舟：是假宝箱，但照样领两张卡`, `⚓ Burn the Boats: a fake chest, but it still gives two cards`)); await sleep(600); break;
        case 'mult':
          toast(L(`步数 ${stepFormula(ev)}`, `Steps ${stepFormula(ev)}`));
          await sleep(500);
          break;
        case 'takeoff': {
          const to = B.coordFor(ev.color, E.TAKEOFF, ev.plane);
          await tweenPiece(pc, to[0], to[1], { dur: 420, lift: 0.3, heading: B.headingFor(ev.color, E.TAKEOFF) });
          break;
        }
        case 'walk':
          for (const p of ev.path) {
            const to = B.coordFor(ev.color, p, ev.plane);
            await tweenPiece(pc, to[0], to[1], { dur: 170, lift: 0.14, heading: angleTo(pc, to) });
          }
          break;
        case 'laneOut':
          if (!ev.cross) toast(L(`${planeName(ev.color, ev.plane)}${ev.ghost ? '的灵魂' : ''}退出了跑道，算错过终点，顺时针接着走`, `${planeName(ev.color, ev.plane)}${ev.ghost ? "'s ghost" : ''} backed out of the lane: it missed the finish and carries on clockwise`));
          break;
        case 'jump': {
          const to = B.coordFor(ev.color, ev.to, ev.plane);
          await sleep(80);
          await tweenPiece(pc, to[0], to[1], { dur: 420, lift: 0.4, heading: angleTo(pc, to) });
          if (ev.lapped) { toast(L('跳过了跑道入口，要再绕一圈', 'Hopped past the lane entry: one more lap')); await sleep(500); }
          break;
        }
        case 'fly': case 'promote': case 'ascend': {
          if (ev.type === 'ascend' && ev.ghost) { toast(L(`🪜 一步登天！${planeName(ev.color, ev.plane)}的灵魂直接到终点`, `🪜 Skyrocket! ${planeName(ev.color, ev.plane)}'s ghost goes straight to the finish`)); await sleep(500); break; }
          if (ev.type === 'ascend') toast(L(`🪜 一步登天！${planeName(ev.color, ev.plane)}直接到终点`, `🪜 Skyrocket! ${planeName(ev.color, ev.plane)} goes straight to the finish`));
          const to = B.coordFor(ev.color, ev.to, ev.plane);
          await sleep(80);
          await tweenPiece(pc, to[0], to[1], { dur: 700, lift: 0.55, heading: angleTo(pc, to) });
          break;
        }
        case 'teleport': {
          if (ev.soul) toast(L(`👤 灵魂出窍结束：${planeName(ev.color, ev.plane)}传送到灵魂的位置`, `👤 Out of Body ends: ${planeName(ev.color, ev.plane)} teleports to its ghost`));
          const tp = pieces[ev.color][ev.plane];
          const to = B.coordFor(ev.color, ev.to, ev.plane);
          flash([tp.x, tp.y], '#6c3fd1');
          await tweenPiece(tp, to[0], to[1], { dur: 650, lift: 0.7, heading: angleTo(tp, to) });
          flash(to, '#6c3fd1');
          break;
        }
        case 'bombed':
          flash(markPos(ev.cell), '#c0392b');
          toast(L(`💣 ${planeName(ev.color, ev.plane)}踩到炸弹，${ev.to === E.TAKEOFF ? '金蝉脱壳回到起飞点' : '回到机库'}`, `💣 ${planeName(ev.color, ev.plane)} stepped on a bomb: ${ev.to === E.TAKEOFF ? 'Shed the Shell, back to the launch pad' : 'back to the hangar'}`));
          await sendHome([{ color: ev.color, plane: ev.plane, to: ev.to }]);
          break;
        case 'thin': toast(L(`⚠️ ${planeName(ev.color, ev.plane)}停在险路上：下回合第一次掷骰必须大于 3`, `⚠️ ${planeName(ev.color, ev.plane)} is on thin ice: its first roll next turn must be over 3`)); await sleep(700); break;
        case 'thinFail':
          toast(L(`⚠️ 掷出 ${ev.value}，险路塌了！${planeName(ev.color, ev.plane)}${ev.to === E.TAKEOFF ? '金蝉脱壳回到起飞点' : '回到机库'}`, `⚠️ Rolled ${ev.value}: the ice broke! ${planeName(ev.color, ev.plane)} ${ev.to === E.TAKEOFF ? 'uses Shed the Shell, back to the launch pad' : 'goes back to the hangar'}`));
          await sendHome([{ color: ev.color, plane: ev.plane, to: ev.to }]);
          break;
        case 'thinPass': toast(L(`掷出 ${ev.value}，${planeName(ev.color, ev.plane)}安全离开险路`, `Rolled ${ev.value}: ${planeName(ev.color, ev.plane)} gets off the thin ice safely`)); await sleep(500); break;
        case 'uturn': toast(L(`${planeName(ev.color, ev.plane)}${ev.back ? '从此倒着走' : '恢复正着走'}`, `${planeName(ev.color, ev.plane)} ${ev.back ? 'now moves backward' : 'moves forward again'}`)); await layoutPieces(true); await sleep(400); break;
        case 'backfire': toast(L(`「适得其反」：${ev.steps} 步 ≥ 4，不走`, `"Backfire": ${ev.steps} steps ≥ 4, no move`)); await sleep(600); break;
        case 'nogo': toast(L(`✋ ${NAME(ev.by)}：「你不许走」！${NAME(ev.color)}这次掷骰作废`, `✋ ${NAME(ev.by)}: "You Shall Not Pass"! ${NAME(ev.color)}'s roll is cancelled`)); await sleep(800); break;
        case 'bounced': toast(L(`🪞 ${NAME(ev.by)}把「${CN(ev.card)}」反弹给了${NAME(ev.target)}`, `🪞 ${NAME(ev.by)} reflected "${CN(ev.card)}" back at ${NAME(ev.target)}`)); await sleep(800); break;
        case 'steal': toast(L(`${NAME(ev.color)}从${NAME(ev.from)}手里拿走了「${CN(ev.card)}」`, `${NAME(ev.color)} took "${CN(ev.card)}" from ${NAME(ev.from)}`)); renderSide(); await sleep(600); break;
        case 'localize': toast(L(`${planeName(ev.color, ev.plane)}${ev.ghost ? '的灵魂' : ''}要拐进${NAME(ev.lane)}的跑道`, `${planeName(ev.color, ev.plane)}${ev.ghost ? '\'s ghost' : ''} turns into ${NAME(ev.lane)}'s lane`)); await sleep(500); break;
        case 'noGain': toast(L(`${NAME(ev.color)}睡着了，${ev.src === 'pile' ? '捡不到金币' : ev.src === 'shop' ? '不能进商店' : '拿不到卡'}`, `${NAME(ev.color)} is asleep: ${ev.src === 'pile' ? 'can\'t pick up coins' : ev.src === 'shop' ? 'can\'t enter the shop' : 'gets no card'}`)); await sleep(400); break;
        case 'capture':
          if (ev.at) flash(B.byId[String(ev.at)].c, '#1d2433');
          toast(L(`${ev.l3 ? `飞过${NAME(ev.lane)}跑道 L${(ev.j ?? 2) + 1}，` : ev.line ? `飞过 ${ev.at} 号格，` : ev.rampage ? '所向披靡！' : ''}${NAME(ev.color)}撞回了 ${victimsText(ev.victims)}！`, `${ev.l3 ? `Flying over ${NAME(ev.lane)}'s L${(ev.j ?? 2) + 1}: ` : ev.line ? `Flying over cell ${ev.at}: ` : ev.rampage ? 'Unstoppable! ' : ''}${NAME(ev.color)} knocked back ${victimsText(ev.victims)}!`));
          await sendHome(ev.victims);
          break;
        case 'strike':
          toast(L(`${CN(ev.card || 'strike')}！${victimsText(ev.victims)}${ev.victims.every((v) => v.to === E.TAKEOFF) ? '' : '回到机库'}`, `${CN(ev.card || 'strike')}! ${victimsText(ev.victims)}${ev.victims.every((v) => v.to === E.TAKEOFF) ? '' : ' back to the hangar'}`));
          await sendHome(ev.victims);
          break;
        case 'molt': toast(L(`🦋 金蝉脱壳：${planeName(ev.color, ev.plane)}改为回到起飞点`, `🦋 Shed the Shell: ${planeName(ev.color, ev.plane)} goes to the launch pad instead`)); await sleep(300); break;
        case 'fakeHit':
          flash(markPos(ev.at), '#c48a00');
          renderMarks();
          break;
        case 'faked':
          toast(L(`🐟 是假宝箱！${planeName(ev.color, ev.plane)}${ev.to === E.TAKEOFF ? '金蝉脱壳回到起飞点' : '回到机库'}，拿 2 张卡`, `🐟 A fake chest! ${planeName(ev.color, ev.plane)} ${ev.to === E.TAKEOFF ? 'uses Shed the Shell, back to the launch pad' : 'goes back to the hangar'}; its owner gets 2 cards`));
          await sendHome([{ color: ev.color, plane: ev.plane, to: ev.to }]);
          break;
        case 'swap': {
          const a = pieces[ev.color][ev.plane], b = pieces[ev.target][ev.plane2];
          const ta = B.coordFor(ev.color, state.planes[ev.color][ev.plane], ev.plane), tb = B.coordFor(ev.target, state.planes[ev.target][ev.plane2], ev.plane2);
          flash([a.x, a.y], '#1f8a4c'); flash([b.x, b.y], '#1f8a4c');
          await Promise.all([tweenPiece(a, ta[0], ta[1], { dur: 650, lift: 0.5 }), tweenPiece(b, tb[0], tb[1], { dur: 650, lift: 0.5 })]);
          break;
        }
        case 'gift': renderMarks(); flash(markPos(ev.at), '#c48a00'); break;
        case 'fakeSet': renderMarks(); break;
        case 'rotate': toast(L('🎡 风水轮流转：所有人的手牌传给下一位', '🎡 Tables Turn: everyone passes their hand to the next player')); renderSide(); await sleep(700); break;
        case 'regret': toast(L(`😢 ${NAME(ev.color)}失去了 ${ev.cards.length} 张牌`, `😢 ${NAME(ev.color)} lost ${ev.cards.length} card${ev.cards.length === 1 ? '' : 's'}`)); renderSide(); await sleep(600); break;
        case 'fight': toast(L(`🥊 ${NAME(ev.winner)}赢了！`, `🥊 ${NAME(ev.winner)} wins!`)); await sleep(700); break;
        case 'rolloff': await showRolloff(ev); break;
        case 'turnOrder': renderSide(); toast(L(`🎡 回合顺序：${ev.order.map(NAME).join(' → ')}`, `🎡 Turn order: ${ev.order.map(NAME).join(' → ')}`)); await sleep(900); break;
        case 'bet': toast(L(`🎰 ${NAME(ev.winner)}赢了赌约，${NAME(ev.loser)}付 ${ev.amount} 金币`, `🎰 ${NAME(ev.winner)} wins the bet: ${NAME(ev.loser)} pays ${nCoins(ev.amount)}`)); await sleep(700); break;
        case 'credit': toast(L(`💳 ${NAME(ev.color)}用「超前消费」，这次可以欠着买`, `💳 ${NAME(ev.color)} uses Buy Now, Pay Later: this purchase can go below zero`)); await sleep(500); break;
        case 'creditBack': toast(L(`💳 没成交，「超前消费」还给${NAME(ev.color)}`, `💳 No deal: Buy Now, Pay Later goes back to ${NAME(ev.color)}`)); await sleep(500); break;
        case 'repay': renderSide(); toast(L(`💸 ${NAME(ev.color)}金币是负数，这次掷骰不走棋，偿还 1 金币（现在 ${ev.coins}）`, `💸 ${NAME(ev.color)} is in debt: this roll doesn't move and repays 1 coin (now ${ev.coins})`)); await sleep(700); break;
        case 'ghost': syncGhosts(); { const gh = Object.values(ghosts).pop(); if (gh) flash([gh.x, gh.y], B.HEX[ev.color]); } break;
        case 'ghostWalk': {
          syncGhosts();
          const gh = ghosts[ev.uid];
          if (!gh) break;
          for (const p of ev.path) {
            const [x, y] = B.coordFor(ev.color, p, ev.plane);
            await tweenGhost(gh, x + GHOST_OFF[0], y + GHOST_OFF[1], 170);
          }
          break;
        }
        case 'ghostJump': {
          const gh = ghosts[ev.uid];
          if (!gh) break;
          const [x, y] = B.coordFor(ev.color, ev.to, ev.plane);
          await sleep(80);
          await tweenGhost(gh, x + GHOST_OFF[0], y + GHOST_OFF[1], ev.kind === 'fly' ? 650 : 420);
          break;
        }
        case 'barrierHit':
          renderMarks();
          (ev.cells || [ev.cell]).forEach((n) => flash(B.byId[String(n)].c, TRAP[ev.kind][2]));
          break;
        case 'stopped':
          toast(L(`${NAME(ev.color)}被${TRAP_CN(ev.kind)}拦下，回合结束`, `${NAME(ev.color)} was stopped by a ${TRAP_CN(ev.kind)}: turn over`));
          await sleep(600);
          break;
        case 'frozen': if (pc) pc.g.classList.add('frozen'); break;
        case 'chest':
          renderMarks();
          if (ev.coins) toast(L(`🎁 宝箱里是 ${ev.coins} 金币！`, `🎁 The chest holds ${nCoins(ev.coins)}!`));
          flash(markPos(ev.at), '#c48a00');
          break;
        case 'chestSpawn':
          renderMarks();
          flash(markPos(ev.at), '#c48a00');
          toast(L(`${ev.at} 号格出现了宝箱`, `A chest appeared on cell ${ev.at}`));
          await sleep(400);
          break;
        case 'gain': {
          renderSide();
          if (ev.src === 'shop' && storeGains) { storeGains.push(ev); break; }   // 逛店期间先攒着，关店后一起弹
          if (ev.src === 'shop' && storeView) break;
          // 连着的、同一来源、同样公开或隐藏的得卡合成一次展示
          const list = [ev];
          while (events[ei + 1] && events[ei + 1].type === 'gain' && events[ei + 1].color === ev.color && events[ei + 1].src === ev.src && !events[ei + 1].hidden === !ev.hidden) list.push(events[++ei]);
          await showGain(list);
          break;
        }
        case 'discard': case 'effect': case 'expire':
          renderSide();
          if (ev.effect && ['slump', 'hub', 'despair'].includes(ev.effect.card)) renderMarks();
          if (ev.type === 'expire' && ev.effect.card === 'spirit') syncGhosts();
          break;
        case 'skip': case 'skipSelf':
          toast(L(`${NAME(ev.color)}的回合被跳过`, `${NAME(ev.color)}'s turn is skipped`));
          await sleep(700);
          break;
        case 'extra':
          toast(E.TRAITS[ev.card] ? L(`${E.TRAITS[ev.card].icon} ${TN(ev.card)}：掷出 6，${NAME(ev.color)}再掷一次`, `${E.TRAITS[ev.card].icon} ${TN(ev.card)}: a 6, ${NAME(ev.color)} rolls again`) : ev.card === 'soul' || ev.card === 'spirit' ? L(`「${CN(ev.card)}」：${NAME(ev.color)}再掷一次，只走 ${ev.plane + 1} 号机的灵魂`, `"${CN(ev.card)}": ${NAME(ev.color)} rolls again, moving only plane ${ev.plane + 1}'s ghost`) : L(`「${CN(ev.card)}」：${NAME(ev.color)}再掷一次`, `"${CN(ev.card)}": ${NAME(ev.color)} rolls again`));
          break;
        case 'invest': toast(L(`「长远投资」：不移动，获得 ${ev.value} 张卡`, `"Long-Term Investment": no move, draw ${ev.value} card${ev.value === 1 ? '' : 's'}`)); await sleep(500); break;
        case 'firstHit': toast(L(`${NAME(ev.color)}第一次被撞回机库，得到补偿`, `${NAME(ev.color)}'s first plane knocked back to the hangar: a reward`)); await sleep(400); break;
        case 'pity': toast(L(`${NAME(ev.color)}连续 6 次没掷出 6，得到补偿`, `${NAME(ev.color)} missed a 6 six times in a row: a pity reward`)); await sleep(400); break;
        // ---- 金币 ----
        case 'coins': renderSide(); floatCoins(ev.color, ev.delta); break;
        case 'coinSpawn': renderMarks(); flash(markPos(ev.at), '#b8860b'); toast(L(`🪙 ${ev.at} 号格出现了散落的金币`, `🪙 Scattered coins appeared on cell ${ev.at}`)); await sleep(400); break;
        case 'coinPick': renderMarks(); flash(markPos(ev.at), '#b8860b'); toast(L(`🪙 ${NAME(ev.color)}${ev.ghost ? '的灵魂' : ''}捡到 ${ev.amount} 金币`, `🪙 ${NAME(ev.color)}${ev.ghost ? '\'s ghost' : ''} picked up ${nCoins(ev.amount)}`)); await sleep(500); break;
        case 'storeClose': {
          let got = storeGains; storeGains = null;
          // 逛店时已经卖掉（或用掉）的卡不再弹：按手里还剩几张同名卡算
          if (got && got.length && state.hands[ev.color]) {
            const left = {};
            state.hands[ev.color].forEach((c) => { left[c] = (left[c] || 0) + 1; });
            got = got.filter((g) => left[g.card] > 0 && left[g.card]--);
          }
          if (!got || !got.length) break;
          closeKeptStore();
          await showGain(got);
          break;
        }
        case 'storeOpen': storeGains = []; if (ev.src === 'portable') toast(L(`🏪 ${NAME(ev.color)}打开了便携卡片商店`, `🏪 ${NAME(ev.color)} opened a Pocket Card Shop`)); break;
        case 'sell': renderSide(); break;
        case 'closed': renderMarks(); toast(L(`📉 经济大萧条：${{ store: '商店', supply: '补给点', fort: '据点' }[ev.what] || ''}关闭中`, `📉 Great Depression: the ${{ store: 'shop', supply: 'supply cell', fort: 'stronghold' }[ev.what] || 'place'} is closed`)); await sleep(400); break;
        case 'exchangeClosed': toast(L('📉 经济大萧条：卡片交易所这次不开张', '📉 Great Depression: the Card Exchange stays closed this time')); await sleep(800); break;
        case 'tradeOpen': toast(L('🤝 自由买卖开始：依次向对手问价', '🤝 Free trade: players make offers in turn')); await sleep(700); break;
        case 'tradeAsk': toast(L(`🤝 ${NAME(ev.color)}出 ${ev.price} 金币，想买${NAME(ev.owner)}的「${CN(ev.card)}」`, `🤝 ${NAME(ev.color)} offers ${nCoins(ev.price)} for ${NAME(ev.owner)}'s "${CN(ev.card)}"`)); await sleep(500); break;
        case 'tradeDeal': renderSide(); toast(L(`🤝 成交：${NAME(ev.color)}${ev.free ? '用免费主义' : `花 ${ev.price} 金币`}买下${NAME(ev.owner)}的「${CN(ev.card)}」`, `🤝 Deal: ${NAME(ev.color)} bought ${NAME(ev.owner)}'s "${CN(ev.card)}" ${ev.free ? 'with Freebie' : `for ${nCoins(ev.price)}`}`)); await sleep(800); break;
        case 'tradeFail': toast(ev.why === 'counterNo' ? L(`🤝 ${NAME(ev.color)}不接受 ${ev.price} 金币的要价，没买「${CN(ev.card)}」`, `🤝 ${NAME(ev.color)} turns down the ${ev.price}-coin asking price for "${CN(ev.card)}"`) : ev.why === 'firm' ? L(`🤝 ${NAME(ev.owner)}坚定拒绝，「${CN(ev.card)}」不卖`, `🤝 ${NAME(ev.owner)} firmly refuses: "${CN(ev.card)}" is not for sale`) : L(`🤝 ${NAME(ev.owner)}不卖，${NAME(ev.color)}买不到「${CN(ev.card)}」`, `🤝 ${NAME(ev.owner)} won't sell: ${NAME(ev.color)} doesn't get "${CN(ev.card)}"`)); await sleep(600); break;
        case 'tradeReply': if (ev.counter) { toast(L(`🤝 ${NAME(ev.color)}要价 ${ev.counter} 金币`, `🤝 ${NAME(ev.color)} asks ${nCoins(ev.counter)}`)); await sleep(500); } break;
        case 'unspirit': syncGhosts(); layoutPieces(false); flash(B.coordFor(ev.color, ev.at, ev.plane), B.HEX[ev.color]); toast(L(`${planeName(ev.color, ev.plane)}现形，变回普通飞机`, `${planeName(ev.color, ev.plane)} turns back into a normal plane`)); await sleep(500); break;
        case 'spirit': layoutPieces(false); syncGhosts(); { const gh = Object.values(ghosts).pop(); if (gh) flash([gh.x, gh.y], B.HEX[ev.color]); } toast(L(`🕊️ ${planeName(ev.color, ev.plane)}变成了永久灵魂`, `🕊️ ${planeName(ev.color, ev.plane)} became a permanent ghost`)); await sleep(600); break;
        case 'soulStay': syncGhosts(); toast(L(`${planeName(ev.color, ev.plane)}不传送，灵魂消失`, `${planeName(ev.color, ev.plane)} stays; the ghost disappears`)); await sleep(400); break;
        case 'bountyClaim': toast(L(`📜 悬赏兑现：${planeName(ev.target, ev.plane)}被${NAME(ev.color)}撞了`, `📜 Bounty paid: ${planeName(ev.target, ev.plane)} was hit by ${NAME(ev.color)}`)); await sleep(700); break;
        case 'bully': if (ev.amount) toast(L(`😈 ${NAME(ev.color)}抢走了${NAME(ev.from)}的 ${ev.amount} 金币`, `😈 ${NAME(ev.color)} took ${NAME(ev.from)}'s ${nCoins(ev.amount)}`)); await sleep(600); break;
        case 'free': toast(L(`🆓 ${NAME(ev.color)}用「免费主义」${ev.why === 'bully' ? '，钱没被抢走' : ev.why === 'loss' ? '，金币没丢' : '，这次不用付钱'}`, `🆓 ${NAME(ev.color)} uses Freebie: ${ev.why === 'bully' ? 'the coins stay' : ev.why === 'loss' ? 'no coins lost' : 'no payment this time'}`)); await sleep(600); break;
        case 'coinLoss': toast(L(`💸 ${planeName(ev.color, ev.plane)}回机库，${NAME(ev.color)}要丢 ${ev.amount} 金币`, `💸 ${planeName(ev.color, ev.plane)} went back to the hangar: ${NAME(ev.color)} loses ${ev.amount} coin${ev.amount === 1 ? '' : 's'}`)); await sleep(500); break;
        case 'dole': toast(L(`🍚 低保：${NAME(ev.color)}得 ${ev.amount} 金币`, `🍚 Welfare: ${NAME(ev.color)} gets ${nCoins(ev.amount)}`)); await sleep(400); break;
        case 'muteDiscard': renderSide(); toast(L(`🔇 有懈可击：${NAME(ev.color)}弃掉了「${CN(ev.card)}」`, `🔇 ${CN('mute')}: ${NAME(ev.color)} discards "${CN(ev.card)}"`)); await sleep(600); break;
        case 'spiteWin': toast(L(`😤 你气不气：${NAME(ev.target)}还是没掷出 6，${NAME(ev.color)}得 5 金币`, `😤 Mad Yet?: ${NAME(ev.target)} still hasn't rolled a 6, ${NAME(ev.color)} gets 5 coins`)); await sleep(700); break;
        case 'lastDanceWin': toast(L(`💃 最后一舞：${NAME(ev.color)}得 3 金币`, `💃 Last Dance: ${NAME(ev.color)} gets 3 coins`)); await sleep(500); break;
        case 'reopen': toast(L(`${NAME(ev.lane)}的终点重新开放，${planeName(ev.color, ev.plane)}到达终点`, `${NAME(ev.lane)}'s finish reopens: ${planeName(ev.color, ev.plane)} finishes`)); await sleep(500); break;
        case 'rank':
          renderSide();
          if (!ev.last) { toast(L(`🏁 ${NAME(ev.color)}全部到达终点，获得第 ${ev.place} 名！`, `🏁 ${NAME(ev.color)} has all planes home: place ${ev.place}!`)); await sleep(1200); }
          break;
        case 'finish':
          flash(B.coordFor(ev.color, E.FINISH), B.HEX[ev.color]);
          party(B.coordFor(ev.color, E.FINISH), B.HEX[ev.color]);
          await sleep(600);   // 先看到特效，再弹得卡、结算
          break;
        // ---- 血量 ----
        case 'attack':
          toast(ev.pierce ? L(`🪓 ${NAME(ev.target)}受到 ${ev.dmg} 点真实伤害`, `🪓 ${NAME(ev.target)} takes ${ev.dmg} true damage`)
            : L(`${ev.card === 'crash' ? '💥' : ICON[ev.card]} ${NAME(ev.target)}${ev.card === 'crash' ? '被撞' : ''}：攻击 ${ev.atk} − 防御 ${ev.def} = 伤害 ${ev.dmg}`, `${ev.card === 'crash' ? '💥' : ICON[ev.card]} ${NAME(ev.target)}${ev.card === 'crash' ? ' was hit' : ''}: attack ${ev.atk} − defense ${ev.def} = ${ev.dmg} damage`));
          await sleep(500);
          break;
        case 'hp':
          renderSide();
          floatHp(ev.color, ev.delta);
          if (ev.delta) await sleep(350);
          break;
        case 'maxHp':
          renderSide();
          floatHp(ev.color, ev.delta, true);
          if (ev.delta) await sleep(300);
          break;
        case 'knifeTick': toast(L(`🔪 ${NAME(ev.color)}身上的「小刀」`, `🔪 The Knife on ${NAME(ev.color)}`)); await sleep(400); break;
        case 'guarded': toast(L(`🛡️ ${NAME(ev.color)}用「普通防御术」挡住了「${CN(ev.card)}」`, `🛡️ ${NAME(ev.color)} blocked "${CN(ev.card)}" with Basic Guard`)); await sleep(600); break;
        case 'holdBlock': toast(L(`🏰 ${NAME(ev.color)}「坚守」中，「${CN(ev.card)}」无效`, `🏰 ${NAME(ev.color)} is holding fast: "${CN(ev.card)}" has no effect`)); await sleep(600); break;
        case 'holdCancel': toast(L(`🏰 「坚守」和「小刀」一起消失了`, `🏰 Hold Fast and Knife both disappear`)); renderSide(); await sleep(600); break;
        case 'refresh': toast(L(`「${CN(ev.effect.card)}」不叠加，持续时间刷新`, `"${CN(ev.effect.card)}" doesn't stack: duration refreshed`)); renderSide(); await sleep(400); break;
        case 'discardMany': toast(L(`${NAME(ev.color)}丢掉 ${ev.cards.length} 张牌`, `${NAME(ev.color)} discarded ${ev.cards.length} card${ev.cards.length === 1 ? '' : 's'}`)); renderSide(); await sleep(400); break;
        case 'dead':
          renderSide();
          pieces[ev.color].forEach((pc2) => pc2.g.classList.add('dead'));
          toast(ev.src === 'ban' ? L(`🚫 ${NAME(ev.color)}被房主淘汰了`, `🚫 The host eliminated ${NAME(ev.color)}`) : L(`💀 ${NAME(ev.color)}血量归 0，失败了`, `💀 ${NAME(ev.color)} is at 0 HP and is out`));
          await sleep(1300);
          break;
        case 'supply': flash(markPos(ev.at), '#3b6fb6'); break;
        case 'shopCell': flash(markPos(ev.at), '#c2408a'); break;
        case 'fort':
          flash(B.coordFor(ev.lane, E.LANE_START + E.L3), '#d08a00');
          toast(L(`🏯 ${NAME(ev.color)}${ev.ghost ? '的灵魂' : ''}占领据点，得 1 张卡`, `🏯 ${NAME(ev.color)}${ev.ghost ? '\'s ghost' : ''} took a stronghold: 1 card`));
          await sleep(500);
          break;
        case 'lap':
          if (ev.n <= E.LAPS) toast(L(`🔄 ${NAME(ev.color)} 4 号机${ev.ghost ? '的灵魂' : ''}第 ${ev.n} 次经过入口${ev.n < E.LAPS ? '：再绕一圈' : '：可以进跑道了'}`, `🔄 ${NAME(ev.color)} plane 4${ev.ghost ? '\'s ghost' : ''} passed its entry (${ev.n})${ev.n < E.LAPS ? ': one more lap' : ': it can turn in now'}`));
          break;
        case 'forts':
          renderMarks();
          ev.open.forEach((c) => flash(B.coordFor(c, E.LANE_START + E.L3), '#d08a00'));
          toast(L(`🏯 第 ${ev.round} 轮开放的据点：${ev.open.map((c) => NAME(c)).join('、')}跑道 L3`, `🏯 Round ${ev.round} strongholds: L3 of ${ev.open.map((c) => NAME(c)).join(', ')}`));
          await sleep(500);
          break;
        case 'supplySpawn':
          renderMarks();
          flash(markPos(ev.at), '#3b6fb6');
          toast(L(`${ev.at} 号格出现了基础卡补给点`, `A basic-card depot appeared on cell ${ev.at}`));
          await sleep(400);
          break;
        case 'shopOpen':
          toast(L(`🏛️ 第 ${ev.round} 轮结束，卡片交易所开张！`, `🏛️ End of round ${ev.round}: the Card Exchange opens!`));
          await sleep(900);
          break;
        case 'buy': renderSide(); if (storeView) break; toast(L(`🛒 ${NAME(ev.color)}${ev.free ? '用免费主义' : `花 ${ev.cost} 金币`}买了「${CN(ev.card)}」`, `🛒 ${NAME(ev.color)} bought "${CN(ev.card)}" ${ev.free ? 'with Freebie' : `for ${nCoins(ev.cost)}`}`)); await sleep(500); break;
        default:
      }
    }
  }

  // ======================== 拼点 ========================
  const ROLL_WHY = (w) => ({
    start: L('开局拼点：点数从大到小就是整局的回合顺序', 'Roll-off: highest to lowest sets the turn order for the whole game'),
    shop: L('交易所拼点：促销和自由买卖都按这个顺序', 'Exchange roll-off: the promotion and free trade both use this order'),
    fight: L('你们为什么要打架：拼点，赢的一方撞击另一方', 'Why Are You Fighting?: the roll-off winner collides with the other'),
    bet: L('不公平赌约：拼点，输的付钱', 'Rigged Bet: the roll-off loser pays'),
  })[w] || '';
  let rollOpen = false, rollHeld = false, rollSkip = null;
  /** 一个轮盘：真人点“开始”（10 秒不点自动转），电脑自动转；数字飞快跳动后停在引擎定好的点数 */
  async function spinOne(cell, value, human, myGen) {
    const num = cell.querySelector('.wheel-num'), btn = cell.querySelector('.wheel-go');
    cell.classList.remove('done', 'tie');
    num.textContent = '?';
    if (human) {
      btn.hidden = false;
      let left = 10000, go = false;
      btn.onclick = () => { go = true; btn.hidden = true; };   // 马上藏起来：热座里连按空格，下一次开下一个人的
      while (!go && left > 0 && myGen === gen && !rollSkip) {
        btn.innerHTML = L(`开始（${Math.ceil(left / 1000)}） <kbd>空格</kbd>`, `Spin (${Math.ceil(left / 1000)}) <kbd>Space</kbd>`);
        await sleep(100);
        if (!covered()) left -= 100;   // 看规则等界面时不倒计时
      }
      btn.hidden = true;
    } else await sleep(250 + Math.random() * 550);
    cell.classList.add('spinning');
    const dur = rollSkip ? 0 : 1300, t0 = performance.now();
    while (performance.now() - t0 < dur && myGen === gen && !rollSkip) {
      num.textContent = String(Math.floor(Math.random() * 100));
      await sleep(40 + 160 * ((performance.now() - t0) / dur));
    }
    num.textContent = String(value);
    cell.classList.remove('spinning');
    cell.classList.add('done');
  }
  async function showRolloff(ev) {
    const myGen = gen;
    while (covered() && myGen === gen) await sleep(200);   // 别的界面开着：等关掉再弹
    if (myGen !== gen) return;
    rollSkip = null;
    $('rolloff-title').textContent = '🎡 ' + ROLL_WHY(ev.why);
    const box = $('rolloff-wheels');
    box.innerHTML = '';
    const cells = {};
    ev.players.forEach((c) => {
      const d = document.createElement('div');
      d.className = 'wheel';
      d.style.setProperty('--pc', B.HEX[c]);
      d.innerHTML = `<div class="wheel-name" style="color:${TEXT[c]}">${NAME(c)}</div><div class="wheel-disc"><span class="wheel-num">${ev.sure.includes(c) ? '🍀' : '?'}</span></div><button class="primary wheel-go" hidden></button><div class="wheel-rank"></div>`;
      if (ev.sure.includes(c)) d.classList.add('sure');
      box.appendChild(d);
      cells[c] = d;
    });
    const note = $('rolloff-note');
    note.textContent = ev.sure.length ? L(`${ev.sure.map(NAME).join('、')}用了「胜券在握」，不用转，直接排在最前${ev.sure.length > 1 ? '（他们之间再拼一次）' : ''}`, `${ev.sure.map(NAME).join(', ')} used Sure Thing: no spin, straight to the front${ev.sure.length > 1 ? ' (they roll off among themselves)' : ''}`) : L('点数 0~99，从大到小排顺序；同点数的人重新转', 'Values 0–99, ordered highest first; ties spin again');
    $('rolloff-ok').hidden = true;
    rollOpen = true;
    if (covered()) rollHeld = true; else $('modal-rolloff').hidden = false;
    for (let ri = 0; ri < ev.rounds.length; ri++) {
      const rd = ev.rounds[ri];
      if (ri > 0) {
        rd.players.forEach((c) => cells[c].classList.add('tie'));
        note.textContent = L(`${rd.players.map(NAME).join('、')}点数一样，重新转`, `${rd.players.map(NAME).join(', ')} tied: spin again`);
        await sleep(rollSkip ? 0 : 900);
      }
      await Promise.all(rd.players.map((c) => spinOne(cells[c], rd.values[c], isHuman(c), myGen)));
      if (myGen !== gen) { rollOpen = false; $('modal-rolloff').hidden = true; return; }
      await sleep(rollSkip ? 0 : 400);
    }
    ev.order.forEach((c, k) => {
      cells[c].querySelector('.wheel-rank').textContent = L(`第 ${k + 1}`, `#${k + 1}`);
      cells[c].classList.toggle('first', k === 0);
      cells[c].style.order = k;
    });
    note.textContent = L(`顺序：${ev.order.map(NAME).join(' → ')}`, `Order: ${ev.order.map(NAME).join(' → ')}`);
    const ok = $('rolloff-ok');
    ok.hidden = false;
    let done = false;
    ok.onclick = () => { done = true; };
    for (let t = 0; t < 25 && !done && myGen === gen; t++) await sleep(100);
    while (covered() && !done && myGen === gen) await sleep(200);
    rollOpen = false; rollHeld = false;
    $('modal-rolloff').hidden = true;
  }

  // ======================== 记录 ========================
  /** 金币数：负数写成红色的 −N */
  const coinStr = (n) => (n < 0 ? `<span class="neg-coin">−${-n}</span>` : String(n));
  /** 英文金币数：1 coin / 2 coins */
  function nCoins(n) { return `${n} coin${Math.abs(n) === 1 ? '' : 's'}`; }
  const cellTag = (id) => `<span class="cell">${id}</span>`;
  const who = (c) => `<span class="who" style="color:${TEXT[c]}">${NAME(c)}</span>`;
  const COIN_SRC_ZH11 = { subsidy: '消费补贴', windBack: '呼风唤雨被作废，退钱', ambition: '胸怀大志', hoarder: '卡片收藏家' };
  const COIN_SRC_EN11 = { subsidy: 'Shopping Subsidy', windBack: 'Ride the Wind cancelled, refund', ambition: 'High Hopes', hoarder: 'Card Hoarder' };
  const cardTag = (c) => (EN() ? (c === 'crash' ? ' "collision"' : ` "${CN(c)}"`) : c === 'crash' ? '「撞子」' : `「${CN(c)}」`);
  const COIN_SRC = (ev) => (EN()
    ? { firstHit: 'first-hit reward', pity: 'pity reward', sell: 'selling a card', shop: 'shop', promo: 'Exchange promotion', trade: 'free trade', pile: 'scattered coins', chest: 'chest', dole: 'welfare', loss: 'plane sent to the hangar', repay: 'repaying debt', free: 'Freebie refund' }
    : { firstHit: '第一次被撞的补偿', pity: '久未起飞的补偿', sell: '卖卡', shop: '商店', promo: '交易所促销', trade: '自由买卖', dole: '低保', loss: '飞机回机库', repay: '偿还', free: '免费主义退款' })[ev.src] || (EN() ? COIN_SRC_EN11 : COIN_SRC_ZH11)[ev.src] || (E.CARDS[ev.src] ? CN(ev.src) : ev.src);
  function log(html, cls = '') {
    const li = document.createElement('li');
    li.dataset.seq = ++logSeq;   // 编号：真AI 的整局记忆按它取“上次以来发生的事”
    li.innerHTML = html;
    if (cls) li.className = cls;
    $('log').prepend(li);
    return li;
  }
  /** 步数算式（先加算后乘算）：[6 + 6×(+200% 远走高飞 +50% 胜天半子) + 3 快人一步] × 3 一鼓作气 = 72 */
  const pctStr = (x) => `${x >= 0 ? '+' : '−'}${Math.round(Math.abs(x) * 100)}%`;
  function stepFormula(ev, tags = false) {
    const nm = (c) => (tags ? cardTag(c) : CN(c));
    let sum = `${ev.value}`;
    if (ev.factors.length) sum += ` + ${ev.value}×(${ev.factors.map((f) => `${pctStr(f.pct)} ${nm(f.card)}`).join(' ')})`;
    if (ev.add) sum += ` + ${ev.add} ${nm('quick')}`;
    const muls = ev.muls || [];
    if (!muls.length) return `${sum} = ${ev.steps}`;
    return `[${sum}] ${muls.map((m) => `× ${m.m} ${nm(m.card)}`).join(' ')} = ${ev.steps}`;
  }
  function cardTargetText(ev) {
    if (EN()) return cardTargetTextEN(ev);
    if (ev.react) return ev.target && ev.target !== ev.color ? ` → ${NAME(ev.target)}` : ev.card === 'molt' && ev.plane !== undefined ? `，${ev.plane + 1} 号机` : '';
    if (ev.card === 'fake') return '';   // 放在哪一格不公开
    if (ev.card === 'swap') return `，${ev.plane + 1} 号机 ⇄ ${planeName(ev.target, ev.plane2)}`;
    if (ev.card === 'fight') return `，${ev.plane + 1} 号机 vs ${planeName(ev.target, ev.plane2)}`;
    if (ev.card === 'teleport') return ` → ${planeName(ev.target, ev.plane)} 传到 ${ev.cell} 号格`;
    if (ev.card === 'thin') return `，放在 ${ev.cell}、${ev.cell % E.RING + 1} 号格`;
    if (ev.card === 'extend') return ev.taken ? `，延长${NAME(ev.taken.target)}身上的${cardTag(ev.taken.card)}` : '';
    if (ev.card === 'convert') return ev.pick ? `，把${cardTag(ev.pick)}变成「遥控骰子」` : '';
    if (ev.card === 'sweep') return ev.cell ? `，${ev.cell} 号格` : '';
    if (ev.card === 'refresh') return ev.picks ? `，换 ${ev.picks} 张手牌` : '';
    switch (E.CARDS[ev.card].target) {
      case 'value': return `，点数 ${ev.value}`;
      case 'player': return ev.target === ev.color ? '（对自己）' : ` → ${NAME(ev.target)}`;
      case 'cell': return `，放在 ${ev.cell} 号格`;
      case 'ownPiece': return `，${ev.plane + 1} 号机`;
      case 'enemyPiece': case 'piece': return ` → ${planeName(ev.target, ev.plane)}`;
      case 'effect': return ev.taken ? `，去掉${(ev.taken.target === 'all' ? '全场' : ev.taken.card === 'despair' ? NAME(ev.taken.target) + '终点' : NAME(ev.taken.target) + '身上')}的${cardTag(ev.taken.card)}效果，复制一张收入手牌` : '';
      default: return '';
    }
  }
  function cardTargetTextEN(ev) {
    if (ev.react) return ev.target && ev.target !== ev.color ? ` → ${NAME(ev.target)}` : ev.card === 'molt' && ev.plane !== undefined ? `, plane ${ev.plane + 1}` : '';
    if (ev.card === 'fake') return '';
    if (ev.card === 'swap') return `, plane ${ev.plane + 1} ⇄ ${planeName(ev.target, ev.plane2)}`;
    if (ev.card === 'fight') return `, plane ${ev.plane + 1} vs ${planeName(ev.target, ev.plane2)}`;
    if (ev.card === 'teleport') return ` → ${planeName(ev.target, ev.plane)} to cell ${ev.cell}`;
    if (ev.card === 'thin') return `, on cells ${ev.cell} and ${ev.cell % E.RING + 1}`;
    if (ev.card === 'extend') return ev.taken ? `, extending${cardTag(ev.taken.card)} on ${NAME(ev.taken.target)}` : '';
    if (ev.card === 'convert') return ev.pick ? `, turning${cardTag(ev.pick)} into "Remote Dice"` : '';
    if (ev.card === 'sweep') return ev.cell ? `, cell ${ev.cell}` : '';
    if (ev.card === 'refresh') return ev.picks ? `, swapping ${ev.picks} card${ev.picks === 1 ? '' : 's'}` : '';
    switch (E.CARDS[ev.card].target) {
      case 'value': return `, value ${ev.value}`;
      case 'player': return ev.target === ev.color ? ' (on self)' : ` → ${NAME(ev.target)}`;
      case 'cell': return `, on cell ${ev.cell}`;
      case 'ownPiece': return `, plane ${ev.plane + 1}`;
      case 'enemyPiece': case 'piece': return ` → ${planeName(ev.target, ev.plane)}`;
      case 'effect': return ev.taken ? `, removing ${(ev.taken.target === 'all' ? 'the board-wide' : ev.taken.card === 'despair' ? NAME(ev.taken.target) + "'s finish" : NAME(ev.taken.target) + "'s")}${cardTag(ev.taken.card)} effect and copying the card to hand` : '';
      default: return '';
    }
  }
  function logEvents(events) { return EN() ? logEventsEN(events) : logEventsZH(events); }
  function logEventsZH(events) {
    let li = null, line = '';
    const flush = () => { if (li) li.innerHTML = line; };
    let outAt = null;   // 灵魂刚退出跑道的格子：下一段灵魂移动接在同一行
    const startMove = (c, plane) => { line = `${who(c)} ${plane + 1} 号机 `; li = log(line); };
    // 跳格、飞行接在这一步后面；中间插了别的记录（比如先进了商店），就另起一行写从哪格接着跳/飞
    const moveOn = (ev, from) => { if (li) { line += '，'; return; } startMove(ev.color, ev.plane); line += `${from} ${cellTag(B.cellIdFor(ev.color, ev.from, ev.plane))} `; };
    for (const ev of events) {
      const id = (p) => cellTag(B.cellIdFor(ev.color, p, ev.plane));
      switch (ev.type) {
        case 'roll': li = null; log(`${who(ev.color)} ${ev.ghost !== undefined ? `为 ${ev.ghost + 1} 号机的灵魂` : ''}掷出 <b>${ev.value}</b>${ev.pair ? `（${cardTag('twoDice')}：${ev.pair.join(' 和 ')} 里选的）` : ev.forced === 'boats' ? `（${traitTag('boats')}）` : ev.forced ? `（${cardTag(ev.forced)}）` : ''}`, 'sys'); break;
        case 'traitOffer': log(`特性卡：${ev.options.map(traitTag).join(' ')}；按顺序选：${ev.order.map((c) => NAME(c)).join(' → ')}`, 'sys'); break;
        case 'trait': log(`${who(ev.color)} 选了特性${traitTag(ev.trait)}`, 'sys'); break;
        case 'boatsStart': log(`${who(ev.color)} ${traitTag('boats')}：1~3 号机直接到终点，只剩 4 号机${ev.hp !== undefined ? `，血量 ${ev.hp} / ${ev.max}` : ''}`, 'sys'); break;
        case 'subsidy': log(`${traitTag('subsidy')}：${who(ev.color)} 进商店得 ${ev.amount} 金币`, 'sys'); break;
        case 'surprise': log(`${traitTag('surprise')}：${who(ev.color)} 第 ${ev.round} 轮得到一张卡`, 'sys'); break;
        case 'ready': if (ev.colors.length) log(`${ev.colors.map((c) => who(c)).join('、')} 看完了本局预览`, 'sys'); break;
        case 'deal': log('开始抽卡：每人 3 张', 'sys'); break;
        case 'storeRefresh': li = null; log(`${traitTag('clever')}：${who(ev.color)} 刷新了商店：${ev.offers.map((c, k) => cardTag(c) + E.discounted(E.valueOf(c), (ev.offs || [])[k] || 0) + ((ev.offs || [])[k] ? `（−${ev.offs[k]}%）` : '')).join(' ')}`, 'sys'); break;
        case 'ambition': log(ev.win ? `${traitTag('ambition')}：${who(ev.color)} 的飞机全场第一个到达终点，得 3 张卡和 5 金币` : `${traitTag('ambition')}：${who(ev.by)} 的飞机先到了终点，${who(ev.color)} 扣 5 金币`, 'sys'); break;
        case 'hoarder': log(ev.ok ? `${traitTag('hoarder')}：${who(ev.color)} 有 ${ev.n} 张手牌，得 1 金币` : `${traitTag('hoarder')}：${who(ev.color)} 只有 ${ev.n} 张手牌，这回合不能主动用卡`, 'sys'); break;
        case 'patient': log(`${traitTag('patient')}：第 61 轮还没有冠军，${who(ev.color)} 的 ${ev.planes.length ? ev.planes.map((i) => i + 1).join('、') + ' 号机到达终点' : ''}${ev.four ? `${ev.planes.length ? '，' : ''}4 号机${ev.four.soul ? '的灵魂' : ''}移到自家跑道 L1` : ''}`, 'sys'); break;
        case 'finance': log(`${traitTag('finance')}：${who(ev.color)} 的金币到了 10，得到一张卡`, 'sys'); break;
        case 'safekeep': log(`${traitTag('safekeep')}：${who(ev.color)} 的手牌全部藏起来了`, 'sys'); break;
        case 'pieWait': log(`${traitTag('pie')}：${who(ev.color)} 还在等对手的飞机到终点，不走棋`, 'sys'); break;
        case 'pie': log(`${traitTag('pie')}：${who(ev.by)} 有飞机到终点，${who(ev.color)} ${ev.plane >= 0 ? `${ev.plane + 1} 号机` : ''}也直接到终点`); break;
        case 'wind': log(`${who(ev.color)} ${cardTag('wind')}：这次走 <b>${ev.steps}</b> 步`, 'sys'); break;
        case 'windCut': log(`${who(ev.color)} 金币不够，只走 ${ev.steps} 步`, 'sys'); break;
        case 'equal': log(`${cardTag('equal')}：金币共 ${ev.total}，每人 ${ev.base}${ev.lucky.length ? `，余下的给 ${ev.lucky.map((c) => NAME(c)).join('、')} 各 1` : ''}`, 'sys'); break;
        case 'reveal': log(`${cardTag('reveal')}：${who(ev.target)} 的手牌全部公开`, 'sys'); break;
        case 'together': log(`${cardTag('together')}：${who(ev.color)} 拉 ${who(ev.target)} 下水${ev.what === 'coins' ? `，少 ${ev.amount} 金币` : ev.what === 'hp' ? `，受 ${ev.amount} 点真实伤害` : `，${ev.plane + 1} 号机${ev.collision ? '按碰撞算' : ''}${ev.what === 'takeoff' ? '回到起飞点' : '回机库'}`}`); break;
        case 'sweep': log(`${cardTag('sweep')}：去掉 ${ev.cells.join('、')} 号格的${ev.what === 'trap' ? TRAP_CN(ev.kind) : ev.what === 'chest' ? '宝箱' : '散落金币'}`, 'sys'); break;
        case 'refreshHand': log(`${who(ev.color)} 换掉了 ${ev.n} 张手牌`, 'sys'); break;
        case 'linkFollow': li = null; log(`${cardTag('link')}：${planeName(ev.target, ev.plane)} 跟着走 ${ev.steps} 步`, 'sys'); break;
        case 'linkStay': log(`${cardTag('link')}：${planeName(ev.target, ev.plane)} 被冻住，没跟着走`, 'sys'); break;
        case 'trapIgnore': line += `，无视${TRAP_CN(ev.kind)}（${traitTag('boats')}）`; flush(); break;
        case 'fakeFree': line += `，是假宝箱，照样领两张卡（${traitTag('boats')}）`; flush(); break;
        case 'ghostWalk': if (li && outAt === ev.from) line += ` → ${id(ev.to)}`; else { line = `${who(ev.color)} ${ev.plane + 1} 号机的灵魂 ${id(ev.from)} → ${id(ev.to)}`; li = log(line, 'sys'); } outAt = null; break;
        case 'laneOut': line += ev.cross ? '，出了跑道，顺时针接着走' : '，出了跑道，算错过终点，顺时针接着走'; outAt = ev.at; break;
        case 'ghostJump': if (!li) { line = `${who(ev.color)} ${ev.plane + 1} 号机的灵魂 从 ${id(ev.from)} `; li = log(line, 'sys'); } else line += '，'; line += `${ev.kind === 'fly' ? '沿虚线飞' : '跳格'} → ${id(ev.to)}`; break;
        case 'ascend': line += '，一步登天'; break;
        case 'fakeHit': if (!li) startMove(ev.color, ev.plane); line += `，在 ${cellTag(ev.at)} 打开宝箱`; break;
        case 'faked': line += `，<span class="bad">是假宝箱！${ev.to === E.TAKEOFF ? '金蝉脱壳回到起飞点' : '回到机库'}</span>`; break;
        case 'mult': log(`步数 ${stepFormula(ev, true)}`, 'sys'); break;
        case 'noMove': log(`${who(ev.color)} 没有可以走的飞机`, 'sys'); break;
        case 'takeoff': startMove(ev.color, ev.plane); line += `起飞 → ${id(E.TAKEOFF)}${ev.card ? `（${cardTag(ev.card)}）` : ''}`; break;
        case 'walk': if (!li) { startMove(ev.color, ev.plane); line += `${id(ev.from)} → ${id(ev.to)}`; } else line += outAt !== null ? ` → ${id(ev.to)}` : `，接着走 → ${id(ev.to)}`; outAt = null; line += `${ev.bounced ? '（到终点后退回）' : ''}${E.atFCell(ev.color, ev.to) ? (state.cross[ev.color][ev.plane] ? '（四通八达，停在别家终点格）' : '（终点关着，停在上面不算到达）') : ''}`; break;
        case 'jump': moveOn(ev, '从'); line += `跳格 → ${id(ev.to)}${ev.lapped ? '（错过跑道，再绕一圈）' : ''}`; break;
        case 'fly': moveOn(ev, '从'); line += `沿虚线飞 → ${id(ev.to)}`; break;
        case 'capture':
          if (!li) startMove(ev.color, 0);
          line += `，<span class="bad">${ev.l3 ? `飞过${NAME(ev.lane)}跑道 L${(ev.j ?? 2) + 1}，` : ev.line ? `飞过 ${ev.at} 号格，` : ev.rampage ? '所向披靡，' : ''}撞回 ${victimsText(ev.victims)}</span>`; break;
        case 'finish': line += '，<b>到达终点！</b>'; break;
        case 'barrierHit':
          if (!li) startMove(ev.color, ev.plane);
          line += `，在 ${cellTag(ev.cell)} 碰到${TRAP_CN(ev.kind)}`; break;
        case 'bombed': line += `，<span class="bad">${ev.to === E.TAKEOFF ? '被炸，金蝉脱壳回到起飞点' : '被炸回机库'}</span>`; break;
        case 'thin': line += '，停在险路上'; break;
        case 'stopped': line += '，停下，回合结束'; break;
        case 'frozen': line += '，被冻住一回合'; break;
        case 'chest': line += (ev.ghost ? '，灵魂打开宝箱' : '，打开宝箱') + (ev.coins ? `，得 ${ev.coins} 金币` : ''); break;
        case 'coinPick': line += `，${ev.ghost ? '灵魂' : ''}捡到 ${ev.amount} 金币`; break;
        case 'cardCell': line += ev.ghost ? '，灵魂停在抽卡格' : '，停在抽卡格'; break;
        case 'supply': line += ev.ghost ? '，灵魂停在基础卡补给点' : '，停在基础卡补给点'; break;
        case 'shopCell': line += ev.ghost ? '，灵魂停在卡片商店格' : '，停在卡片商店格'; break;
        case 'fort': line += `，占领${NAME(ev.lane)}跑道的据点`; break;
        default: break;
      }
      flush();
      switch (ev.type) {
        case 'card': li = null; log(`${who(ev.color)} 使用${cardTag(ev.card)}${ev.save ? '（血量归 0，救命）' : cardTargetText(ev)}`); break;
        case 'negated': li = null; log(`${cardTag(ev.ctx.card)}被 ${who(ev.by)} 用「无懈可击」作废`, 'bad'); break;
        case 'shielded': li = null; log(`${who(ev.color)} 有「无懈可击」护体，${cardTag(ev.ctx.card)}无效`, 'sys'); break;
        case 'boatsFree': log(`${who(ev.color)} ${traitTag('boats')}：第一次被撞，不丢金币`, 'sys'); break;
        case 'disarmed': li = null; log(`${who(ev.color)} 用「除你武器」抢走了 ${who(ev.from)} 打出的${cardTag(ev.card)}，那张卡不生效`, 'bad'); break;
        case 'evict': li = null; log(`${planeName(ev.color, ev.plane)} 被 ${who(ev.by)} 的「驱逐令」冻住一回合，之后必须离开 ${ev.at} 号格`, 'sys'); break;
        case 'evictHold': li = null; log(`${planeName(ev.color, ev.plane)} 被驱逐令冻住，${ev.at} 号格这回合不触发`, 'sys'); break;
        case 'evictHit': li = null; log(`${planeName(ev.color, ev.plane)} 没离开 ${ev.at} 号格，受到驱逐令的碰撞`, 'bad'); break;
        case 'immune': li = null; log(ev.trait ? `${who(ev.color)} ${traitTag('boats')}：免除第一次碰撞` : `${who(ev.color)} 无法选中，免除碰撞`, 'sys'); break;
        case 'strike': li = null; log(`<span class="bad">${victimsText(ev.victims)} 被${cardTag(ev.card || 'strike')}撞${ev.victims.every((v) => v.to === E.TAKEOFF) ? '' : '，回到机库'}</span>`); break;
        case 'molt': li = null; log(`${planeName(ev.color, ev.plane)} 金蝉脱壳，改为回到起飞点`, 'sys'); break;
        case 'swap': li = null; log(`${planeName(ev.color, ev.plane)} 和 ${planeName(ev.target, ev.plane2)} 交换位置（${cellTag(ev.from)} ⇄ ${cellTag(ev.to)}）`, 'sys'); break;
        case 'gift': log(`${cellTag(ev.at)} 放下了宝箱`, 'sys'); break;
        case 'rotate': li = null; log(`所有人的手牌传给顺时针下一位（${ev.order.map((c) => NAME(c)).join(' → ')} → ${NAME(ev.order[0])}）`, 'sys'); break;
        case 'regret': li = null; log(`${who(ev.color)} 失去了 ${ev.cards.length} 张牌：${ev.cards.map(cardTag).join('')}`, 'bad'); break;
        case 'fight': li = null; log(`🥊 拼点 ${who(ev.winner)} 赢`); break;
        case 'rolloff': li = null; log(`🎡 ${{ start: '开局拼点', shop: '交易所拼点', fight: '打架拼点', bet: '对赌拼点' }[ev.why] || '拼点'}：${ev.sure.length ? ev.sure.map((c) => who(c) + ' 🍀').join('、') + '；' : ''}${ev.rounds.map((rd) => rd.players.map((c) => `${who(c)} ${rd.values[c]}`).join('、')).join('；平局重转 ')}。顺序：${ev.order.map((c) => NAME(c)).join(' → ')}`, 'sys'); break;
        case 'turnOrder': log(`🎡 整局回合顺序：${ev.order.map((c) => NAME(c)).join(' → ')}`); break;
        case 'bet': li = null; log(`🎰 不公平赌约：${who(ev.winner)} 赢，${who(ev.loser)} 付 ${ev.amount} 金币`); break;
        case 'credit': log(`💳 ${who(ev.color)} 用「超前消费」${ev.where === 'wind' || ev.where === 'lastDance' ? '付' : '买'}${cardTag(ev.card)}（${ev.price} 金币），金币可以变成负数`, 'sys'); break;
        case 'creditBack': log(`💳 没成交，「超前消费」还给 ${who(ev.color)}`, 'sys'); break;
        case 'repay': log(`💸 ${who(ev.color)} 掷出 ${ev.value}，金币是负数，不走棋，偿还 1 金币（现在 ${coinStr(ev.coins)}）`, 'sys'); break;
        case 'ghost': li = null; log(`${planeName(ev.color, ev.plane)} 的灵魂出现在 ${cellTag(B.cellIdFor(ev.color, ev.pos, ev.plane))}`, 'sys'); break;
        case 'promote': li = null; log(`${who(ev.color)} ${ev.plane + 1} 号机 飞黄腾达 → ${cellTag(B.cellIdFor(ev.color, ev.to, ev.plane))}`); break;
        case 'gain':
          if (ev.src === 'steal') break;
          if (!seesGain(ev)) log(`${who(ev.color)} 获得 1 张看不见的卡（${SRC[ev.src] || ev.src}）`, 'sys');
          else {
            const li2 = log(`${who(ev.color)} 获得${cardTag(ev.card)}（${SRC[ev.src] || ev.src}${ev.hidden ? '，🔒 别人看不见' : ''}）`, 'sys');
            if (ev.hidden) { li2.dataset.owner = ev.color; li2.dataset.alt = `${NAME(ev.color)} 获得 1 张看不见的卡（${SRC[ev.src] || ev.src}）`; }
          }
          break;
        case 'pick': if (ev.other) log(`${who(ev.color)} 二选一：留下${cardTag(ev.card)}，放回${cardTag(ev.other)}`, 'sys'); break;
        case 'discard': log(`${who(ev.color)} 手牌超过 8 张，弃掉${cardTag(ev.card)}`, 'sys'); break;
        case 'stay': li = null; log(`${who(ev.color)} ${ev.plane + 1} 号机 整回合停在 ${cellTag(ev.at)}，${ev.shop ? '再逛一次商店（没有折扣）' : '再拿 1 张卡（不二选一）'}`, 'sys'); break;
        case 'lap': li = null; log(`${planeName(ev.color, ev.plane)}${ev.ghost ? ' 的灵魂' : ''} 第 ${ev.n} 次经过自家跑道入口${ev.n < E.LAPS ? '，不拐进去，再绕一圈' : ev.n === E.LAPS ? '，跑够两圈，可以拐进跑道' : ''}`, 'sys'); break;
        case 'forts': log(`🏯 本轮开放的据点：${ev.open.map((c) => NAME(c) + '跑道 L3').join('、')}`, 'sys'); break;
        case 'skip': li = null; log(`${who(ev.color)} 的回合被跳过`, 'sys'); break;
        case 'skipSelf': li = null; log(`${who(ev.color)} 跳过了自己的回合`, 'sys'); break;
        case 'extra': li = null; log(`${who(ev.color)} 再掷一次（${E.TRAITS[ev.card] ? traitTag(ev.card) + '：掷出 6' : cardTag(ev.card)}${ev.card === 'soul' || ev.card === 'spirit' ? `，走 ${ev.plane + 1} 号机的灵魂` : ''}）`, 'sys'); break;
        case 'invest': log(`${who(ev.color)} 长远投资：不移动，获得 ${ev.value} 张卡`, 'sys'); break;
        case 'pity': li = null; log(`${who(ev.color)} 场上没有飞机，连续 6 次没掷出 6，得到补偿`, 'sys'); break;
        case 'firstHit': log(`${who(ev.color)} 本局第一次被撞回机库，得到补偿`, 'sys'); break;
        case 'pityCoins': log(`${who(ev.color)} 补偿选了 ${ev.amount} 金币`, 'sys'); break;
        case 'coins': if (ev.src !== 'pile' && ev.src !== 'chest' && ev.src !== 'pity' && ev.src !== 'firstHit' && ev.src !== 'repay') log(`🪙 ${who(ev.color)} ${ev.delta > 0 ? '+' : '−'}${Math.abs(ev.delta)} 金币（${COIN_SRC(ev)}），现在 ${coinStr(ev.coins)}`, 'sys'); break;
        case 'coinSpawn': log(`🪙 ${cellTag(ev.at)} 出现了散落的金币`, 'sys'); break;
        case 'storeOpen': li = null; log(`${ev.src === 'portable' ? '🏪 ' + who(ev.color) + ' 打开便携卡片商店' : '🛒 ' + who(ev.color) + (ev.ghost ? ' 的灵魂' : '') + ' 进了 ' + cellTag(ev.at) + ' 的卡片商店'}：${ev.offers.map((c, k) => cardTag(c) + E.discounted(E.CARDS[c].value, (ev.offs || [])[k] || 0) + ((ev.offs || [])[k] ? `（−${ev.offs[k]}%）` : '')).join(' ')}`, 'sys'); break;
        case 'storeClose': closeKeptStore(); break;
        case 'sell': {
          const li2 = log(`🛒 ${who(ev.color)} 卖掉${cardTag(ev.card)}，得 ${ev.price} 金币`, 'sys');
          if (hiddenRule()) { li2.dataset.owner = ev.color; li2.dataset.alt = `🛒 ${NAME(ev.color)} 卖掉 1 张牌，得 ${ev.price} 金币`; if (viewer() !== null && viewer() !== ev.color) li2.innerHTML = li2.dataset.alt; }
          break;
        }
        case 'closed': log(`📉 经济大萧条：${{ store: '商店', supply: '补给点', fort: '据点' }[ev.what] || ''}关闭，${who(ev.color)} 什么也没得到`, 'sys'); break;
        case 'exchangeClosed': log('📉 经济大萧条：卡片交易所不开张', 'sys'); break;
        case 'tradeOpen': log(`🤝 自由买卖，问价顺序（拼点）：${ev.order.map((c) => NAME(c)).join(' → ')}`, 'sys'); break;
        case 'tradeSkip': log(`🤝 ${who(ev.color)} ${ev.why === 'none' ? '没有能问价的卡（金币不够或看不见）' : '跳过'}`, 'sys'); break;
        case 'tradeAsk': log(`🤝 ${who(ev.color)} ${ev.raise ? '加价到' : '出价'} ${ev.price} 金币，想买 ${who(ev.owner)} 的${cardTag(ev.card)}（价值 ${ev.value}）`, 'sys'); break;
        case 'tradeReply': log(`🤝 ${who(ev.color)} ${ev.yes ? '同意' : ev.firm ? '坚定拒绝' : ev.counter ? `要价 ${ev.counter} 金币` : '拒绝'}`, 'sys'); break;
        case 'tradeCounterYes': log(`🤝 ${who(ev.color)} 接受 ${ev.price} 金币的要价`, 'sys'); break;
        case 'tradeDeal': log(`🤝 成交：${who(ev.color)} ${ev.free ? '用「免费主义」不付钱' : `花 ${ev.price} 金币`}买下 ${who(ev.owner)} 的${cardTag(ev.card)}`); break;
        case 'tradeFail': log(`🤝 ${who(ev.color)} 没买到 ${who(ev.owner)} 的${cardTag(ev.card)}${ev.why === 'max' ? '（加到上限仍被拒绝）' : ev.why === 'coins' ? '（金币不够）' : ev.why === 'firm' ? '（卖家坚定拒绝）' : ev.why === 'counterNo' ? `（不接受 ${ev.price} 金币的要价）` : '（放弃）'}`, 'sys'); break;
        case 'tradeClose': log('🤝 自由买卖结束', 'sys'); break;
        case 'spirit': li = null; log(`🕊️ ${planeName(ev.color, ev.plane)} 变成永久灵魂，停在 ${cellTag(B.cellIdFor(ev.color, ev.pos, ev.plane))}`, 'sys'); break;
        case 'unspirit': log(`${planeName(ev.color, ev.plane)} 的永久灵魂效果被去掉，在 ${cellTag(B.cellIdFor(ev.color, ev.at, ev.plane))} 变回普通飞机`, 'sys'); break;
        case 'soulStay': li = null; log(`${planeName(ev.color, ev.plane)} 不传送到灵魂处，灵魂消失`, 'sys'); break;
        case 'bountyClaim': li = null; log(`📜 悬赏兑现：${planeName(ev.target, ev.plane)} 被 ${who(ev.color)} 撞了`, 'sys'); break;
        case 'bully': log(`😈 ${who(ev.color)} 抢走 ${who(ev.from)} 的 ${ev.amount} 金币`, ev.amount ? 'bad' : 'sys'); break;
        case 'free': log(`🆓 ${who(ev.color)} 用「免费主义」${ev.why === 'bully' ? '，钱没被抢走' : ev.why === 'loss' ? `，没丢 ${ev.amount} 金币` : `免掉 ${ev.amount} 金币`}`, 'sys'); break;
        case 'coinLoss': log(`💸 ${planeName(ev.color, ev.plane)} 回机库，${who(ev.color)} 要丢 ${ev.amount} 金币`, 'sys'); break;
        case 'dole': log(`🍚 低保：${who(ev.color)} 金币不多于 ${E.DOLE_MAX} 枚，得 ${ev.amount} 金币`, 'sys'); break;
        case 'muteDiscard': log(`🔇 ${who(ev.color)} 被「有懈可击」弃掉了${cardTag(ev.card)}，禁 5 轮`, 'sys'); break;
        case 'spiteWin': log(`😤 你气不气：${who(ev.target)} 3 个回合没掷出 6，补偿进度清零`, 'sys'); break;
        case 'lastDanceWin': log(`💃 最后一舞：${planeName(ev.target, ev.plane)} 到达终点`, 'sys'); break;
        case 'lastDanceNo': log(`💃 ${planeName(ev.color, ev.plane)} 没有付钱直接到终点`, 'sys'); break;
        case 'reopen': li = null; log(`${NAME(ev.lane)}的终点重新开放，${planeName(ev.color, ev.plane)} 到达终点`, 'sys'); break;
        case 'teleport': li = null; log(`${who(ev.color)} ${ev.plane + 1} 号机 ${ev.soul ? '传送到灵魂的位置' : ev.card === 'lastDance' ? '付 3 金币（最后一舞）直接到' : '被传送到'} ${cellTag(B.cellIdFor(ev.color, ev.to, ev.plane))}`, 'sys'); break;
        case 'thinFail': li = null; log(`<span class="bad">${planeName(ev.color, ev.plane)} 在险路上掷出 ${ev.value}，${ev.to === E.TAKEOFF ? '金蝉脱壳回到起飞点' : '回到机库'}</span>`); break;
        case 'thinPass': li = null; log(`${planeName(ev.color, ev.plane)} 掷出 ${ev.value}，安全离开险路`, 'sys'); break;
        case 'uturn': li = null; log(`${planeName(ev.color, ev.plane)} ${ev.back ? '从此倒着走' : '恢复正着走'}`, 'sys'); break;
        case 'backfire': log(`适得其反：${ev.steps} 步 ≥ 4，不走`, 'sys'); break;
        case 'boost': log(`${who(ev.color)} 本回合步数乘以机库里的飞机数`, 'sys'); break;
        case 'nogo': li = null; log(`<span class="bad">${who(ev.color)} 这次${ev.wind ? '呼风唤雨' : '掷骰'}被「你不许走」作废${ev.wind ? '，付的金币退回' : ''}</span>`); break;
        case 'bounced': li = null; log(`${who(ev.by)} 把${cardTag(ev.card)}反弹给 ${who(ev.target)}${ev.plane !== undefined && ev.plane !== null ? ` ${ev.plane + 1} 号机` : ''}`); break;
        case 'steal': log(`${who(ev.color)} 从 ${who(ev.from)} 手里拿走${cardTag(ev.card)}`, 'sys'); break;
        case 'stealNone': log(`${who(ev.from)} 没有手牌，什么也没拿到`, 'sys'); break;
        case 'extend': log(`${fxOwner(ev.effect)}${cardTag(ev.effect.card)}延长 ${ev.add} 轮`, 'sys'); break;
        case 'localize': log(`${planeName(ev.color, ev.plane)}${ev.ghost ? ' 的灵魂' : ''} 将拐进 ${who(ev.lane)} 的跑道`, 'sys'); break;
        case 'noGain': log(`${who(ev.color)} 睡着了，${ev.src === 'pile' ? '捡不到金币（金币留着）' : ev.src === 'shop' ? '不能进商店' : ev.src === 'pity' || ev.src === 'firstHit' ? '拿不到补偿' : '拿不到卡'}${ev.src === 'chest' ? '（宝箱留着）' : ''}`, 'sys'); break;
        case 'rank': li = null; log(`🏁 ${who(ev.color)} 第 ${ev.place} 名${ev.last ? '' : '，全部飞机到达终点'}`); break;
        case 'expire':
          if (ev.why === 'end') log(`${fxOwner(ev.effect)}${cardTag(ev.effect.card)}效果结束`, 'sys');
          if (ev.why === 'override') log(`${cardTag(ev.effect.card)}被新的效果覆盖`, 'sys');
          if (ev.why === 'calm') log(`${fxOwner(ev.effect)}${cardTag(ev.effect.card)}效果被清除`, 'sys');
          break;
        case 'chestSpawn': log(`${cellTag(ev.at)} 出现了宝箱`, 'sys'); break;
        case 'supplySpawn': log(`${cellTag(ev.at)} 出现了基础卡补给点`, 'sys'); break;
        case 'attack': li = null; log(ev.pierce ? `${who(ev.target)} 受到 ${ev.dmg} 点真实伤害（${cardTag(ev.card)}）`
          : `${cardTag(ev.card)}：攻击值 ${ev.atk} − ${who(ev.target)} 的防御值 ${ev.def} = 伤害 ${ev.dmg}`, ev.dmg ? 'bad' : 'sys'); break;
        case 'hp':
          if (ev.delta) log(`${who(ev.color)} ${ev.delta > 0 ? '回复' : '失去'} ${Math.abs(ev.delta)} 血${HP_SRC(ev.src) ? `（${HP_SRC(ev.src)}）` : ''}，现在 ${ev.hp}/${ev.max}`, 'sys');
          break;
        case 'maxHp': log(`${who(ev.color)} 血量上限${ev.delta ? ` +${ev.delta}` : '已到 ' + E.HP_CAP + '，没有提升'}，现在 ${ev.hp}/${ev.max}${HP_SRC(ev.src) ? `（${HP_SRC(ev.src)}）` : ''}`, 'sys'); break;
        case 'knifeTick': li = null; log(`${who(ev.color)} 身上的「小刀」发作${ev.by !== ev.color ? `（${NAME(ev.by)}的）` : ''}`, 'sys'); break;
        case 'guarded': li = null; log(`${who(ev.color)} 用「普通防御术」挡住了${cardTag(ev.card)}`, 'sys'); break;
        case 'holdBlock': li = null; log(`${who(ev.color)} 坚守中，${cardTag(ev.card)}无效`, 'sys'); break;
        case 'holdCancel': log(`${who(ev.color)} 的「坚守」和身上的「小刀」一起消失`, 'sys'); break;
        case 'refresh': log(`${fxOwner(ev.effect)}${cardTag(ev.effect.card)}不叠加，刷新持续时间`, 'sys'); break;
        case 'discardMany': log(`${who(ev.color)} 丢掉了 ${ev.cards.map(cardTag).join('')}`, 'sys'); break;
        case 'dead': li = null; log(ev.src === 'ban' ? `🚫 ${who(ev.color)} 被房主淘汰，不再参加对局` : `💀 ${who(ev.color)} 血量归 0，失败`, 'bad'); break;
        case 'basicDeal': log(`每人再发 ${ev.n} 张基础卡`, 'sys'); break;
        case 'shopOpen': li = null; log(`🏛️ 卡片交易所（第 ${ev.round} 轮后）促销${ev.hpCost ? `，每张另扣 ${ev.hpCost} 血` : ''}：${ev.offers.map((c, k) => cardTag(c) + `原价 ${E.CARDS[c].value} 现价 ${ev.costs[k]}`).join(' ')}；拼点顺序：${ev.order.map((c) => NAME(c)).join(' → ')}`); break;
        case 'buy': log(`🛒 ${who(ev.color)} ${ev.promo ? '促销' : ''}买了${cardTag(ev.card)}，${ev.free ? '用「免费主义」没付钱' : `花 ${ev.cost} 金币`}${ev.hpCost ? `，扣 ${ev.hpCost} 血` : ''}`, 'sys'); break;
        case 'shopSkip': log(`🏛️ ${who(ev.color)} ${ev.why === 'hp' ? `血量不高于 ${E.SHOP_COST}，不能买` : ev.why === 'sleep' ? '睡着了，跳过' : ev.why === 'slump' ? '被经济大萧条关在门外' : ev.why === 'coins' ? '金币不够，不能买' : '没有买'}`, 'sys'); break;
        case 'mulligan': log(`${who(ev.color)} 换了 ${ev.n} 张牌`, 'sys'); break;
        case 'poolEmpty': log('卡池空了，没有抽到卡', 'sys'); break;
        default: break;
      }
    }
  }

  /** 英文版对局记录（和 logEventsZH 一一对应） */
  function logEventsEN(events) {
    let li = null, line = '';
    const flush = () => { if (li) li.innerHTML = line; };
    const pl = (c, i) => `${who(c)} plane ${i + 1}`;
    const s = (n) => (n === 1 ? '' : 's');
    let outAt = null;
    const startMove = (c, plane) => { line = `${pl(c, plane)} `; li = log(line); };
    const moveOn = (ev, from) => { if (li) { line += ', '; return; } startMove(ev.color, ev.plane); line += `${from} ${cellTag(B.cellIdFor(ev.color, ev.from, ev.plane))} `; };
    const back = (ev) => (ev.to === E.TAKEOFF ? 'Shed the Shell, back to the launch pad' : 'back to the hangar');
    for (const ev of events) {
      const id = (p) => cellTag(B.cellIdFor(ev.color, p, ev.plane));
      switch (ev.type) {
        case 'roll': li = null; log(`${who(ev.color)} ${ev.ghost !== undefined ? `(for plane ${ev.ghost + 1}'s ghost) ` : ''}rolled <b>${ev.value}</b>${ev.pair ? ` (${cardTag('twoDice').trim()}: chosen from ${ev.pair.join(' and ')})` : ev.forced === 'boats' ? ` (${traitTag('boats').trim()})` : ev.forced ? ` (${cardTag(ev.forced).trim()})` : ''}`, 'sys'); break;
        case 'traitOffer': log(`Trait cards:${ev.options.map(traitTag).join(',')}; picking order: ${ev.order.map((c) => NAME(c)).join(' → ')}`, 'sys'); break;
        case 'trait': log(`${who(ev.color)} picks the trait${traitTag(ev.trait)}`, 'sys'); break;
        case 'boatsStart': log(`${who(ev.color)}${traitTag('boats')}: planes 1–3 start at the finish, only plane 4 is left${ev.hp !== undefined ? `, HP ${ev.hp} / ${ev.max}` : ''}`, 'sys'); break;
        case 'subsidy': log(`${traitTag('subsidy').trim()}: ${who(ev.color)} gets ${nCoins(ev.amount)} for entering the shop`, 'sys'); break;
        case 'surprise': log(`${traitTag('surprise').trim()}: ${who(ev.color)} gets a card in round ${ev.round}`, 'sys'); break;
        case 'ready': if (ev.colors.length) log(`${ev.colors.map((c) => who(c)).join(', ')} checked the game preview`, 'sys'); break;
        case 'deal': log('Dealing: 3 cards each', 'sys'); break;
        case 'storeRefresh': li = null; log(`${traitTag('clever').trim()}: ${who(ev.color)} refreshed the shop:${ev.offers.map((c, k) => cardTag(c) + ' ' + E.discounted(E.valueOf(c), (ev.offs || [])[k] || 0) + ((ev.offs || [])[k] ? ` (−${ev.offs[k]}%)` : '')).join(',')}`, 'sys'); break;
        case 'ambition': log(ev.win ? `${traitTag('ambition').trim()}: ${who(ev.color)}'s plane is the first to finish; +3 cards and 5 coins` : `${traitTag('ambition').trim()}: ${who(ev.by)}'s plane finished first; ${who(ev.color)} loses 5 coins`, 'sys'); break;
        case 'hoarder': log(ev.ok ? `${traitTag('hoarder').trim()}: ${who(ev.color)} has ${ev.n} cards, +1 coin` : `${traitTag('hoarder').trim()}: ${who(ev.color)} has only ${ev.n} cards and can't play cards this turn`, 'sys'); break;
        case 'patient': log(`${traitTag('patient').trim()}: no champion by round 61; ${who(ev.color)}${ev.planes.length ? `'s plane${ev.planes.length > 1 ? 's' : ''} ${ev.planes.map((i) => i + 1).join(', ')} reach the finish` : ''}${ev.four ? `${ev.planes.length ? ',' : ''} plane 4${ev.four.soul ? "'s ghost" : ''} moves to lane L1` : ''}`, 'sys'); break;
        case 'finance': log(`${traitTag('finance').trim()}: ${who(ev.color)} reached 10 coins and gets a card`, 'sys'); break;
        case 'safekeep': log(`${traitTag('safekeep').trim()}: all of ${who(ev.color)}'s cards are hidden`, 'sys'); break;
        case 'pieWait': log(`${traitTag('pie').trim()}: ${who(ev.color)} is still waiting for an opponent to finish and doesn't move`, 'sys'); break;
        case 'pie': log(`${traitTag('pie').trim()}: ${who(ev.by)} finished a plane, so ${who(ev.color)}'s ${ev.plane >= 0 ? `plane ${ev.plane + 1}` : 'plane'} finishes too`); break;
        case 'wind': log(`${who(ev.color)}${cardTag('wind')}: goes <b>${ev.steps}</b> steps this time`, 'sys'); break;
        case 'windCut': log(`${who(ev.color)} doesn't have enough coins: only ${ev.steps} steps`, 'sys'); break;
        case 'equal': log(`${cardTag('equal').trim()}: ${nCoins(ev.total)} in all, ${ev.base} each${ev.lucky.length ? `, the rest 1 each to ${ev.lucky.map((c) => NAME(c)).join(', ')}` : ''}`, 'sys'); break;
        case 'reveal': log(`${cardTag('reveal').trim()}: all of ${who(ev.target)}'s cards are revealed`, 'sys'); break;
        case 'together': log(`${cardTag('together').trim()}: ${who(ev.color)} drags ${who(ev.target)} down${ev.what === 'coins' ? `, ${nCoins(ev.amount)} lost` : ev.what === 'hp' ? `, ${ev.amount} true damage` : `: plane ${ev.plane + 1}${ev.collision ? ' is hit and goes' : ' goes'} ${ev.what === 'takeoff' ? 'back to the launch pad' : 'back to the hangar'}`}`); break;
        case 'sweep': log(`${cardTag('sweep').trim()}: removed the ${ev.what === 'trap' ? TRAP_CN(ev.kind) : ev.what === 'chest' ? 'chest' : 'scattered coins'} on cell ${ev.cells.join(', ')}`, 'sys'); break;
        case 'refreshHand': log(`${who(ev.color)} swaps out ${ev.n} card${s(ev.n)}`, 'sys'); break;
        case 'linkFollow': li = null; log(`${cardTag('link').trim()}: ${planeName(ev.target, ev.plane)} follows for ${ev.steps} steps`, 'sys'); break;
        case 'linkStay': log(`${cardTag('link').trim()}: ${planeName(ev.target, ev.plane)} is frozen and doesn't follow`, 'sys'); break;
        case 'trapIgnore': line += `, ignores the ${TRAP_CN(ev.kind)} (${traitTag('boats').trim()})`; flush(); break;
        case 'fakeFree': line += `, a fake chest, but it still gives two cards (${traitTag('boats').trim()})`; flush(); break;
        case 'ghostWalk': if (li && outAt === ev.from) line += ` → ${id(ev.to)}`; else { line = `${pl(ev.color, ev.plane)}'s ghost ${id(ev.from)} → ${id(ev.to)}`; li = log(line, 'sys'); } outAt = null; break;
        case 'laneOut': line += ev.cross ? ', out of the lane, carrying on clockwise' : ', backed out of the lane (missed the finish), carrying on clockwise'; outAt = ev.at; break;
        case 'ghostJump': if (!li) { line = `${pl(ev.color, ev.plane)}'s ghost from ${id(ev.from)} `; li = log(line, 'sys'); } else line += ', '; line += `${ev.kind === 'fly' ? 'flies' : 'hops'} → ${id(ev.to)}`; break;
        case 'ascend': line += ', Skyrocket'; break;
        case 'fakeHit': if (!li) startMove(ev.color, ev.plane); line += `, opens the chest on ${cellTag(ev.at)}`; break;
        case 'faked': line += `, <span class="bad">a fake chest! ${back(ev)}</span>`; break;
        case 'mult': log(`Steps ${stepFormula(ev, true)}`, 'sys'); break;
        case 'noMove': log(`${who(ev.color)} has no plane that can move`, 'sys'); break;
        case 'takeoff': startMove(ev.color, ev.plane); line += `takes off → ${id(E.TAKEOFF)}${ev.card ? ` (${cardTag(ev.card).trim()})` : ''}`; break;
        case 'walk': if (!li) { startMove(ev.color, ev.plane); line += `${id(ev.from)} → ${id(ev.to)}`; } else line += outAt !== null ? ` → ${id(ev.to)}` : `, then on → ${id(ev.to)}`; outAt = null; line += `${ev.bounced ? ' (bounced back from the finish)' : ''}${E.atFCell(ev.color, ev.to) ? (state.cross[ev.color][ev.plane] ? ' (Crossroads: stopped on another color\'s finish)' : ' (finish closed: stopping here doesn\'t count)') : ''}`; break;
        case 'jump': moveOn(ev, 'from'); line += `hops → ${id(ev.to)}${ev.lapped ? ' (missed the lane, one more lap)' : ''}`; break;
        case 'fly': moveOn(ev, 'from'); line += `flies → ${id(ev.to)}`; break;
        case 'capture':
          if (!li) startMove(ev.color, 0);
          line += `, <span class="bad">${ev.l3 ? `flying over ${NAME(ev.lane)}'s L${(ev.j ?? 2) + 1}, ` : ev.line ? `flying over cell ${ev.at}, ` : ev.rampage ? 'Unstoppable, ' : ''}knocks back ${victimsText(ev.victims)}</span>`; break;
        case 'finish': line += ', <b>reaches the finish!</b>'; break;
        case 'barrierHit':
          if (!li) startMove(ev.color, ev.plane);
          line += `, hits a ${TRAP_CN(ev.kind)} on ${cellTag(ev.cell)}`; break;
        case 'bombed': line += `, <span class="bad">${ev.to === E.TAKEOFF ? 'bombed: Shed the Shell, back to the launch pad' : 'bombed back to the hangar'}</span>`; break;
        case 'thin': line += ', stops on thin ice'; break;
        case 'stopped': line += ', stops: turn over'; break;
        case 'frozen': line += ', frozen for a turn'; break;
        case 'chest': line += (ev.ghost ? ', the ghost opens a chest' : ', opens a chest') + (ev.coins ? `: ${nCoins(ev.coins)}` : ''); break;
        case 'coinPick': line += `, ${ev.ghost ? 'the ghost ' : ''}picks up ${nCoins(ev.amount)}`; break;
        case 'cardCell': line += ev.ghost ? ', the ghost stops on a supply cell' : ', stops on a supply cell'; break;
        case 'supply': line += ev.ghost ? ', the ghost stops on a basic-card depot' : ', stops on a basic-card depot'; break;
        case 'shopCell': line += ev.ghost ? ', the ghost stops on a card shop' : ', stops on a card shop'; break;
        case 'fort': line += `, takes ${NAME(ev.lane)}'s stronghold`; break;
        default: break;
      }
      flush();
      switch (ev.type) {
        case 'card': li = null; log(`${who(ev.color)} uses${cardTag(ev.card)}${ev.save ? ' (at 0 HP, to survive)' : cardTargetText(ev)}`); break;
        case 'negated': li = null; log(`${cardTag(ev.ctx.card).trim()} was cancelled by ${who(ev.by)} with "Ironclad"`, 'bad'); break;
        case 'shielded': li = null; log(`${who(ev.color)} is shielded by "Ironclad":${cardTag(ev.ctx.card)} has no effect`, 'sys'); break;
        case 'boatsFree': log(`${who(ev.color)}${traitTag('boats')}: first collision, no coins lost`, 'sys'); break;
        case 'disarmed': li = null; log(`${who(ev.color)} uses "Expelliarmus!" to snatch${cardTag(ev.card)} that ${who(ev.from)} just played; it has no effect`, 'bad'); break;
        case 'evict': li = null; log(`${planeName(ev.color, ev.plane)} is frozen for a turn by ${who(ev.by)}'s "Eviction Notice" and must then leave cell ${ev.at}`, 'sys'); break;
        case 'evictHold': li = null; log(`${planeName(ev.color, ev.plane)} is frozen by the eviction: cell ${ev.at} doesn't trigger this turn`, 'sys'); break;
        case 'evictHit': li = null; log(`${planeName(ev.color, ev.plane)} didn't leave cell ${ev.at}: the eviction hits it`, 'bad'); break;
        case 'immune': li = null; log(ev.trait ? `${who(ev.color)}${traitTag('boats')}: ignores the first collision` : `${who(ev.color)} is Untargetable: the collision is cancelled`, 'sys'); break;
        case 'strike': li = null; log(`<span class="bad">${victimsText(ev.victims)} hit by${cardTag(ev.card || 'strike')}${ev.victims.every((v) => v.to === E.TAKEOFF) ? '' : ', back to the hangar'}</span>`); break;
        case 'molt': li = null; log(`${planeName(ev.color, ev.plane)} uses Shed the Shell: back to the launch pad instead`, 'sys'); break;
        case 'swap': li = null; log(`${planeName(ev.color, ev.plane)} and ${planeName(ev.target, ev.plane2)} swap places (${cellTag(ev.from)} ⇄ ${cellTag(ev.to)})`, 'sys'); break;
        case 'gift': log(`A chest was placed on ${cellTag(ev.at)}`, 'sys'); break;
        case 'rotate': li = null; log(`Everyone passes their hand clockwise (${ev.order.map((c) => NAME(c)).join(' → ')} → ${NAME(ev.order[0])})`, 'sys'); break;
        case 'regret': li = null; log(`${who(ev.color)} lost ${ev.cards.length} card${s(ev.cards.length)}:${ev.cards.map(cardTag).join(',')}`, 'bad'); break;
        case 'fight': li = null; log(`🥊 ${who(ev.winner)} wins the roll-off`); break;
        case 'rolloff': li = null; log(`🎡 ${{ start: 'Starting roll-off', shop: 'Exchange roll-off', fight: 'Fight roll-off', bet: 'Bet roll-off' }[ev.why] || 'Roll-off'}: ${ev.sure.length ? ev.sure.map((c) => who(c) + ' 🍀').join(', ') + '; ' : ''}${ev.rounds.map((rd) => rd.players.map((c) => `${who(c)} ${rd.values[c]}`).join(', ')).join('; tie, spin again: ')}. Order: ${ev.order.map((c) => NAME(c)).join(' → ')}`, 'sys'); break;
        case 'turnOrder': log(`🎡 Turn order for the game: ${ev.order.map((c) => NAME(c)).join(' → ')}`); break;
        case 'bet': li = null; log(`🎰 Rigged Bet: ${who(ev.winner)} wins, ${who(ev.loser)} pays ${ev.amount} coin${s(ev.amount)}`); break;
        case 'credit': log(`💳 ${who(ev.color)} uses "Buy Now, Pay Later" ${ev.where === 'wind' || ev.where === 'lastDance' ? 'to pay' : ''} for${cardTag(ev.card)} (${ev.price} coin${s(ev.price)}): coins may go below zero`, 'sys'); break;
        case 'creditBack': log(`💳 No deal: "Buy Now, Pay Later" goes back to ${who(ev.color)}`, 'sys'); break;
        case 'repay': log(`💸 ${who(ev.color)} rolls ${ev.value} but is in debt: no move, repays 1 coin (now ${coinStr(ev.coins)})`, 'sys'); break;
        case 'ghost': li = null; log(`${planeName(ev.color, ev.plane)}'s ghost appears on ${cellTag(B.cellIdFor(ev.color, ev.pos, ev.plane))}`, 'sys'); break;
        case 'promote': li = null; log(`${pl(ev.color, ev.plane)} Fast Track → ${cellTag(B.cellIdFor(ev.color, ev.to, ev.plane))}`); break;
        case 'gain':
          if (ev.src === 'steal') break;
          if (!seesGain(ev)) log(`${who(ev.color)} gets 1 hidden card (${SRC[ev.src] || ev.src})`, 'sys');
          else {
            const li2 = log(`${who(ev.color)} gets${cardTag(ev.card)} (${SRC[ev.src] || ev.src}${ev.hidden ? ', 🔒 hidden from others' : ''})`, 'sys');
            if (ev.hidden) { li2.dataset.owner = ev.color; li2.dataset.alt = `${NAME(ev.color)} gets 1 hidden card (${SRC[ev.src] || ev.src})`; }
          }
          break;
        case 'pick': if (ev.other) log(`${who(ev.color)} picks one of two: keeps${cardTag(ev.card)}, returns${cardTag(ev.other)}`, 'sys'); break;
        case 'discard': log(`${who(ev.color)} has more than 8 cards and discards${cardTag(ev.card)}`, 'sys'); break;
        case 'stay': li = null; log(`${pl(ev.color, ev.plane)} stayed on ${cellTag(ev.at)} for a whole turn: ${ev.shop ? 'shops again (no discounts)' : 'gets 1 card (no choice of 2)'}`, 'sys'); break;
        case 'lap': li = null; log(`${planeName(ev.color, ev.plane)}${ev.ghost ? '\'s ghost' : ''} passes its own lane entry (${ev.n})${ev.n < E.LAPS ? ': doesn\'t turn in, one more lap' : ev.n === E.LAPS ? ': two laps done, it can turn in' : ''}`, 'sys'); break;
        case 'forts': log(`🏯 Strongholds open this round: ${ev.open.map((c) => `${NAME(c)}'s L3`).join(', ')}`, 'sys'); break;
        case 'skip': li = null; log(`${who(ev.color)}'s turn is skipped`, 'sys'); break;
        case 'skipSelf': li = null; log(`${who(ev.color)} skipped their own turn`, 'sys'); break;
        case 'extra': li = null; log(`${who(ev.color)} rolls again (${E.TRAITS[ev.card] ? traitTag(ev.card).trim() + ': rolled a 6' : cardTag(ev.card).trim()}${ev.card === 'soul' || ev.card === 'spirit' ? `, moving plane ${ev.plane + 1}'s ghost` : ''})`, 'sys'); break;
        case 'invest': log(`${who(ev.color)} Long-Term Investment: no move, draws ${ev.value} card${s(ev.value)}`, 'sys'); break;
        case 'pity': li = null; log(`${who(ev.color)} has no plane out and missed a 6 six times in a row: pity reward`, 'sys'); break;
        case 'firstHit': log(`${who(ev.color)}'s first plane knocked back to the hangar this game: a reward`, 'sys'); break;
        case 'pityCoins': log(`${who(ev.color)} took ${nCoins(ev.amount)} as the reward`, 'sys'); break;
        case 'coins': if (ev.src !== 'pile' && ev.src !== 'chest' && ev.src !== 'pity' && ev.src !== 'firstHit' && ev.src !== 'repay') log(`🪙 ${who(ev.color)} ${ev.delta > 0 ? '+' : '−'}${Math.abs(ev.delta)} coin${s(Math.abs(ev.delta))} (${COIN_SRC(ev)}), now ${coinStr(ev.coins)}`, 'sys'); break;
        case 'coinSpawn': log(`🪙 Scattered coins appeared on ${cellTag(ev.at)}`, 'sys'); break;
        case 'storeOpen': li = null; log(`${ev.src === 'portable' ? '🏪 ' + who(ev.color) + ' opens a Pocket Card Shop' : '🛒 ' + who(ev.color) + (ev.ghost ? '\'s ghost' : '') + ' enters the card shop on ' + cellTag(ev.at)}:${ev.offers.map((c, k) => cardTag(c) + ' ' + E.discounted(E.CARDS[c].value, (ev.offs || [])[k] || 0) + ((ev.offs || [])[k] ? ` (−${ev.offs[k]}%)` : '')).join(',')}`, 'sys'); break;
        case 'storeClose': closeKeptStore(); break;
        case 'sell': {
          const li2 = log(`🛒 ${who(ev.color)} sold${cardTag(ev.card)} for ${ev.price} coin${s(ev.price)}`, 'sys');
          if (hiddenRule()) { li2.dataset.owner = ev.color; li2.dataset.alt = `🛒 ${NAME(ev.color)} sold 1 card for ${ev.price} coin${s(ev.price)}`; if (viewer() !== null && viewer() !== ev.color) li2.innerHTML = li2.dataset.alt; }
          break;
        }
        case 'closed': log(`📉 Great Depression: the ${{ store: 'shop', supply: 'supply cell', fort: 'stronghold' }[ev.what] || 'place'} is closed, ${who(ev.color)} gets nothing`, 'sys'); break;
        case 'exchangeClosed': log('📉 Great Depression: the Card Exchange stays closed', 'sys'); break;
        case 'tradeOpen': log(`🤝 Free trade, offer order (roll-off): ${ev.order.map((c) => NAME(c)).join(' → ')}`, 'sys'); break;
        case 'tradeSkip': log(`🤝 ${who(ev.color)} ${ev.why === 'none' ? 'has no card to bid on (not enough coins or none visible)' : 'skips'}`, 'sys'); break;
        case 'tradeAsk': log(`🤝 ${who(ev.color)} ${ev.raise ? 'raises to' : 'offers'} ${nCoins(ev.price)} for ${who(ev.owner)}'s${cardTag(ev.card)} (value ${ev.value})`, 'sys'); break;
        case 'tradeReply': log(`🤝 ${who(ev.color)} ${ev.yes ? 'accepts' : ev.firm ? 'firmly refuses' : ev.counter ? `asks ${nCoins(ev.counter)}` : 'refuses'}`, 'sys'); break;
        case 'tradeCounterYes': log(`🤝 ${who(ev.color)} accepts the ${ev.price}-coin asking price`, 'sys'); break;
        case 'tradeDeal': log(`🤝 Deal: ${who(ev.color)} buys ${who(ev.owner)}'s${cardTag(ev.card)} ${ev.free ? 'without paying (Freebie)' : `for ${nCoins(ev.price)}`}`); break;
        case 'tradeFail': log(`🤝 ${who(ev.color)} didn't get ${who(ev.owner)}'s${cardTag(ev.card)}${ev.why === 'max' ? ' (refused even at the maximum)' : ev.why === 'coins' ? ' (not enough coins)' : ev.why === 'firm' ? ' (firmly refused)' : ev.why === 'counterNo' ? ` (turned down the ${ev.price}-coin asking price)` : ' (gave up)'}`, 'sys'); break;
        case 'tradeClose': log('🤝 Free trade is over', 'sys'); break;
        case 'spirit': li = null; log(`🕊️ ${planeName(ev.color, ev.plane)} became a permanent ghost on ${cellTag(B.cellIdFor(ev.color, ev.pos, ev.plane))}`, 'sys'); break;
        case 'unspirit': log(`${planeName(ev.color, ev.plane)} loses its permanent ghost effect and turns back into a normal plane on ${cellTag(B.cellIdFor(ev.color, ev.at, ev.plane))}`, 'sys'); break;
        case 'soulStay': li = null; log(`${planeName(ev.color, ev.plane)} doesn't teleport to its ghost; the ghost disappears`, 'sys'); break;
        case 'bountyClaim': li = null; log(`📜 Bounty paid: ${planeName(ev.target, ev.plane)} was hit by ${who(ev.color)}`, 'sys'); break;
        case 'bully': log(`😈 ${who(ev.color)} takes ${who(ev.from)}'s ${ev.amount} coin${s(ev.amount)}`, ev.amount ? 'bad' : 'sys'); break;
        case 'free': log(`🆓 ${who(ev.color)} uses "Freebie"${ev.why === 'bully' ? ': the coins stay' : ev.why === 'loss' ? `: keeps ${ev.amount} coin${s(ev.amount)}` : `: ${ev.amount} coin${s(ev.amount)} waived`}`, 'sys'); break;
        case 'coinLoss': log(`💸 ${planeName(ev.color, ev.plane)} went back to the hangar: ${who(ev.color)} loses ${ev.amount} coin${s(ev.amount)}`, 'sys'); break;
        case 'dole': log(`🍚 Welfare: ${who(ev.color)} has ${nCoins(E.DOLE_MAX)} or fewer and gets ${ev.amount}`, 'sys'); break;
        case 'muteDiscard': log(`🔇 ${who(ev.color)} discards${cardTag(ev.card)} to "${CN('mute')}" and is gagged for 5 rounds`, 'sys'); break;
        case 'spiteWin': log(`😤 Mad Yet?: ${who(ev.target)} rolled no 6 in 3 turns; their pity count resets`, 'sys'); break;
        case 'lastDanceWin': log(`💃 Last Dance: ${planeName(ev.target, ev.plane)} reaches the finish`, 'sys'); break;
        case 'lastDanceNo': log(`💃 ${planeName(ev.color, ev.plane)} didn't pay to go to the finish`, 'sys'); break;
        case 'reopen': li = null; log(`${NAME(ev.lane)}'s finish reopens: ${planeName(ev.color, ev.plane)} finishes`, 'sys'); break;
        case 'teleport': li = null; log(`${pl(ev.color, ev.plane)} ${ev.soul ? 'teleports to its ghost at' : ev.card === 'lastDance' ? 'pays 3 coins (Last Dance) to go straight to' : 'is teleported to'} ${cellTag(B.cellIdFor(ev.color, ev.to, ev.plane))}`, 'sys'); break;
        case 'thinFail': li = null; log(`<span class="bad">${planeName(ev.color, ev.plane)} rolled ${ev.value} on thin ice: ${back(ev)}</span>`); break;
        case 'thinPass': li = null; log(`${planeName(ev.color, ev.plane)} rolled ${ev.value} and gets off the thin ice safely`, 'sys'); break;
        case 'uturn': li = null; log(`${planeName(ev.color, ev.plane)} ${ev.back ? 'now moves backward' : 'moves forward again'}`, 'sys'); break;
        case 'backfire': log(`Backfire: ${ev.steps} steps ≥ 4, no move`, 'sys'); break;
        case 'boost': log(`${who(ev.color)}'s steps this turn are multiplied by the planes in the hangar`, 'sys'); break;
        case 'nogo': li = null; log(`<span class="bad">${who(ev.color)}'s ${ev.wind ? 'Ride the Wind move' : 'roll'} was cancelled by "You Shall Not Pass"${ev.wind ? '; the coins are refunded' : ''}</span>`); break;
        case 'bounced': li = null; log(`${who(ev.by)} reflects${cardTag(ev.card)} back at ${who(ev.target)}${ev.plane !== undefined && ev.plane !== null ? ` plane ${ev.plane + 1}` : ''}`); break;
        case 'steal': log(`${who(ev.color)} takes${cardTag(ev.card)} from ${who(ev.from)}`, 'sys'); break;
        case 'stealNone': log(`${who(ev.from)} has no cards: nothing taken`, 'sys'); break;
        case 'extend': log(`${fxOwner(ev.effect)}${cardTag(ev.effect.card)} extended by ${ev.add} round${s(ev.add)}`, 'sys'); break;
        case 'localize': log(`${planeName(ev.color, ev.plane)}${ev.ghost ? '\'s ghost' : ''} will turn into ${who(ev.lane)}'s lane`, 'sys'); break;
        case 'noGain': log(`${who(ev.color)} is asleep: ${ev.src === 'pile' ? 'can\'t pick up coins (they stay)' : ev.src === 'shop' ? 'can\'t enter the shop' : ev.src === 'pity' || ev.src === 'firstHit' ? 'no reward' : 'no card'}${ev.src === 'chest' ? ' (the chest stays)' : ''}`, 'sys'); break;
        case 'rank': li = null; log(`🏁 ${who(ev.color)} takes place ${ev.place}${ev.last ? '' : ': all planes home'}`); break;
        case 'expire':
          if (ev.why === 'end') log(`${fxOwner(ev.effect)}${cardTag(ev.effect.card)} has ended`, 'sys');
          if (ev.why === 'override') log(`${cardTag(ev.effect.card).trim()} was replaced by a newer effect`, 'sys');
          if (ev.why === 'calm') log(`${fxOwner(ev.effect)}${cardTag(ev.effect.card)} was cleared`, 'sys');
          break;
        case 'chestSpawn': log(`A chest appeared on ${cellTag(ev.at)}`, 'sys'); break;
        case 'supplySpawn': log(`A basic-card depot appeared on ${cellTag(ev.at)}`, 'sys'); break;
        case 'attack': li = null; log(ev.pierce ? `${who(ev.target)} takes ${ev.dmg} true damage (${cardTag(ev.card).trim()})`
          : `${cardTag(ev.card).trim()}: attack ${ev.atk} − ${who(ev.target)}'s defense ${ev.def} = ${ev.dmg} damage`, ev.dmg ? 'bad' : 'sys'); break;
        case 'hp':
          if (ev.delta) log(`${who(ev.color)} ${ev.delta > 0 ? 'heals' : 'loses'} ${Math.abs(ev.delta)} HP${HP_SRC(ev.src) ? ` (${HP_SRC(ev.src)})` : ''}, now ${ev.hp}/${ev.max}`, 'sys');
          break;
        case 'maxHp': log(`${who(ev.color)} max HP${ev.delta ? ` +${ev.delta}` : ` is already ${E.HP_CAP}, no increase`}, now ${ev.hp}/${ev.max}${HP_SRC(ev.src) ? ` (${HP_SRC(ev.src)})` : ''}`, 'sys'); break;
        case 'knifeTick': li = null; log(`The Knife on ${who(ev.color)} strikes${ev.by !== ev.color ? ` (${NAME(ev.by)}'s)` : ''}`, 'sys'); break;
        case 'guarded': li = null; log(`${who(ev.color)} blocks${cardTag(ev.card)} with "Basic Guard"`, 'sys'); break;
        case 'holdBlock': li = null; log(`${who(ev.color)} is holding fast:${cardTag(ev.card)} has no effect`, 'sys'); break;
        case 'holdCancel': log(`${who(ev.color)}'s "Hold Fast" and the "Knife" on them both disappear`, 'sys'); break;
        case 'refresh': log(`${fxOwner(ev.effect)}${cardTag(ev.effect.card)} doesn't stack: duration refreshed`, 'sys'); break;
        case 'discardMany': log(`${who(ev.color)} discarded${ev.cards.map(cardTag).join(',')}`, 'sys'); break;
        case 'dead': li = null; log(ev.src === 'ban' ? `🚫 The host eliminated ${who(ev.color)} from the game` : `💀 ${who(ev.color)} is at 0 HP and is out`, 'bad'); break;
        case 'basicDeal': log(`Everyone gets ${ev.n} more basic card${s(ev.n)}`, 'sys'); break;
        case 'shopOpen': li = null; log(`🏛️ Card Exchange promotion (after round ${ev.round})${ev.hpCost ? `, ${ev.hpCost} HP each` : ''}:${ev.offers.map((c, k) => cardTag(c) + ` ${ev.costs[k]} (was ${E.CARDS[c].value})`).join(',')}; roll-off order: ${ev.order.map((c) => NAME(c)).join(' → ')}`); break;
        case 'buy': log(`🛒 ${who(ev.color)} ${ev.promo ? 'bought on promotion' : 'bought'}${cardTag(ev.card)}, ${ev.free ? 'paying nothing (Freebie)' : `for ${ev.cost} coin${s(ev.cost)}`}${ev.hpCost ? ` and ${ev.hpCost} HP` : ''}`, 'sys'); break;
        case 'shopSkip': log(`🏛️ ${who(ev.color)} ${ev.why === 'hp' ? `has ${E.SHOP_COST} HP or less and can't buy` : ev.why === 'sleep' ? 'is asleep and skips' : ev.why === 'slump' ? 'is shut out by the Great Depression' : ev.why === 'coins' ? 'doesn\'t have enough coins' : 'bought nothing'}`, 'sys'); break;
        case 'mulligan': log(`${who(ev.color)} swapped ${ev.n} card${s(ev.n)}`, 'sys'); break;
        case 'poolEmpty': log('The card pool is empty: no card drawn', 'sys'); break;
        default: break;
      }
    }
  }

  // ======================== 侧栏 ========================
  const PIPS = { 1: [4], 2: [0, 8], 3: [0, 4, 8], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8], 7: [0, 2, 3, 4, 5, 6, 8] };
  function drawDice(v) {
    const d = $('dice');
    d.innerHTML = '';
    for (let k = 0; k < 9; k++) {
      const cell = document.createElement('span');
      if (v && PIPS[v].includes(k)) cell.className = 'pip' + (v === 1 ? ' red' : '');
      d.appendChild(cell);
    }
  }
  let lastDice = null;

  function planeSvg(fill, size = 22) {
    return `<svg viewBox="-17 -18 34 36" width="${size}" height="${size}"><path d="${B.PLANE_PATH}" fill="${fill}"/></svg>`;
  }

  // ======================== 卡片隐藏 ========================
  const hiddenRule = () => !!(state && state.rules.hidden);
  /** 卡片隐藏时“我”是谁：只有一名玩家时就是他；几名玩家轮流用一台电脑时是最近操作的那位；全是电脑时什么都看得见 */
  function viewer() {
    if (role) return myColor;     // 局域网：只看得见自己的
    const humans = state.players.filter((p) => p.type === 'human').map((p) => p.color);
    if (!humans.length) return null;
    return humans.includes(viewerColor) ? viewerColor : humans[0];
  }
  const noteViewer = (c) => { if (c && isHuman(c)) viewerColor = c; };
  /** “我”能不能看见这次得到的卡 */
  const seesGain = (ev) => !ev.hidden || viewer() === null || viewer() === ev.color;
  /**
   * owner 的手牌在“我”眼里：[{card, vis}]。看不见的卡 card 是 null；
   * vis 是自己手牌上的标记（'secret' 只有自己看得见 / 'open' 所有人看得见），别人的牌不标
   */
  function handFor(owner) {
    const hand = state.hands[owner];
    if (!hiddenRule()) return hand.map((c) => ({ card: c, vis: null }));
    const me = viewer();
    const flags = E.secretFlags(state, owner);
    const mine = me === null || me === owner;
    return hand.map((c, i) => ({ card: !mine && flags[i] ? null : c, vis: mine ? (flags[i] ? 'secret' : 'open') : null }));
  }
  const VIS_TIP = new Proxy({}, { get: (_, k) => ({ secret: L('隐藏：只有自己看得见', 'Hidden: only you can see it'), open: L('公开：所有人都看得见', 'Public: everyone can see it') }[k]) });

  /** 卡面图片：game/card-art/ 里按编号放的图（服务器列出来），没有的卡用简笔画 */
  let cardArt = {};
  fetch('card-art/index.json', { cache: 'no-store' }).then((r) => (r.ok ? r.json() : {})).then((j) => {
    cardArt = j || {};
    if (!Object.keys(cardArt).length) return;
    if (!$('modal-cards').hidden) buildCardList();
    if (state) { renderSide(); renderHand(); }
  }).catch(() => { /* 直接打开 index.html 时读不到，照样用简笔画 */ });
  /** 勾了“使用简笔画卡面”：对局里看这局的规则，没开局时看设置 */
  const sketchFaces = () => !!(state ? state.rules.sketch : setup.sketch);
  const artUrl = (k) => (sketchFaces() ? null : cardArt[String(k.no).toUpperCase()] || null);

  /** 卡面。card 为 null 时画一张看不见的卡（灰色问号）；vis 在右上角贴一张隐藏/公开贴纸（出牌、得卡的弹出展示不贴） */
  function cardEl(card, { big = false, cls = '', vis = null, lazy = false } = {}) {
    if (card === null) {
      const b = document.createElement('div');
      b.className = `card back${big ? ' big' : ''}${cls ? ' ' + cls : ''}`;
      b.innerHTML = `<span class="q">?</span><span class="nm">${L('看不见', 'Hidden')}</span>`;
      b.title = L('这张卡别人看不见（卡片隐藏规则）', 'You can\'t see this card (Hidden Cards rule)');
      return b;
    }
    const d = document.createElement('div');
    const k = typeof card === 'string' ? E.CARDS[card] : card;   // 卡片 id，或表里未实现的卡的数据
    const nm = typeof card === 'string' ? CN(card) : k.name;
    const longN = EN() ? nm.length > 11 : nm.length > 6, xlongN = EN() ? nm.length > 16 : nm.length > 7;
    d.className = `card cat-${k.cat}${big ? ' big' : ''}${longN ? ' long' : ''}${xlongN ? ' xlong' : ''}${EN() ? ' en' : ''}${cls ? ' ' + cls : ''}`;
    const img = artUrl(k);
    if (img) {
      // 有卡面图：图铺满整张卡，编号和卡名浮在上面
      d.classList.add('has-img');
      d.innerHTML = `<img class="art-img"${lazy && !window.fafArt ? ' loading="lazy"' : ''} src="${img}" alt="" draggable="false"><span class="no">${k.no}</span><span class="nm">${nm}</span>`;
    } else {
      const art = typeof card === 'string' && window.FXQ.Art ? window.FXQ.Art.svg(card) : null;
      d.innerHTML = `<span class="no">${k.no}</span><span class="ic">${k.icon}</span>`
        + (art || `<span class="art art-ic">${k.icon}</span>`) + `<span class="nm">${nm}</span>`;
    }
    d.title = typeof card === 'string' ? hoverText(card) : `${nm}${L('：', ': ')}${k.desc}`;
    if (vis) {
      const v = document.createElement('span');
      v.className = 'vis ' + vis;   // 圆形贴纸，贴在卡的右上角，略微探出卡外
      d.classList.add('has-vis');
      v.textContent = vis === 'secret' ? '🔒' : '👁';
      v.title = VIS_TIP[vis];
      d.appendChild(v);
      d.title += '\n\n' + VIS_TIP[vis];
    }
    return d;
  }

  /** 弹窗里的卡：卡在上，说明在下 */
  function cardBox(card, vis) {
    const wrap = document.createElement('div');
    wrap.className = 'card-box';
    const d = cardEl(card, { big: true, cls: 'playable', vis });
    const p = document.createElement('p');
    p.className = 'card-desc';
    if (card === null) p.textContent = L('看不见这张卡，只能盲拿', 'You can\'t see this card: a blind pick');
    else p.innerHTML = briefHtml(card);
    wrap.append(d, p);
    return { wrap, d };
  }

  function canHumanPlay() {
    const color = E.currentColor(state);
    return !busy && !hostBusy && !targeting && isHuman(color) && E.canPlayCards(state, color);
  }

  function renderSide() {
    renderChat();
    const color = state.winner || E.currentColor(state);
    const human = isHuman(E.currentColor(state));
    const card = $('turn-card');
    card.style.setProperty('--turn', B.HEX[color]);
    card.style.setProperty('--turn-text', TEXT[color]);
    $('turn-name').textContent = state.phase === 'over' ? L('对局结束', 'Game over') : state.phase === 'mulligan' ? L('开局换牌', 'Mulligan') : L(`${NAME(color)}回合`, `${NAME(color)}'s turn`);
    $('turn-type').textContent = state.phase === 'over' ? '' : typeLabel(E.currentColor(state));
    $('turn-round').textContent = L(`第 ${state.round} 轮`, `Round ${state.round}`);
    drawDice(lastDice);
    const canRoll = !busy && !hostBusy && !targeting && (state.phase === 'start' || state.phase === 'roll') && human;
    $('btn-roll').disabled = !canRoll;
    $('dice').disabled = !canRoll;

    let hint = '';
    if (state.phase === 'over') hint = L('对局结束。点“返回到主菜单”开新的一局。', 'Game over. Click "Main menu" to start a new game.');
    else if (state.phase === 'mulligan') hint = L('每位玩家可以换一次开局手牌。', 'Each player may swap their starting hand once.');
    else if (thinking) hint = L(`🤖 ${NAME(thinking)}（${seatModel(thinking)}）正在思考…`, `🤖 ${NAME(thinking)} (${seatModel(thinking)}) is thinking…`);
    else if (!human) {
      const cur = E.currentColor(state), k = seatKind(cur);
      hint = k === 'human'
        ? (seatOffline(cur) ? L(`${NAME(cur)}掉线了，等他回来…（掉线 ${REMOTE_WAIT / 1000} 秒后由电脑代打）`, `${NAME(cur)} is offline; waiting… (the computer plays for them after ${REMOTE_WAIT / 1000} seconds)`) : L(`等待${NAME(cur)}操作…`, `Waiting for ${NAME(cur)}…`))
        : k === 'llm' ? L('🤖 真AI 回合', '🤖 Real AI\'s turn') : L('电脑思考中…', 'Computer is thinking…');
    }
    else if (busy) hint = '';
    else if (state.phase === 'start' || state.phase === 'roll') {
      const flying = state.planes[color].some(E.isInFlight);
      const lone = E.loneRoll(state, color);
      const gfx = state.ti.ghostRoll && state.effects.find((e) => e.uid === state.ti.ghostRoll);
      hint = state.ti.ghostRoll ? L(`${CN((gfx && gfx.card) || 'soul')}：再掷一次，这次只走灵魂。`, `${CN((gfx && gfx.card) || 'soul')}: roll again; this roll moves only the ghost.`) : state.phase === 'roll' ? L('再掷一次！', 'Roll again!') : state.rules.cards ? L('可以先用卡（点一下选中，再点一下使用，最多 2 张），再掷骰子。', 'You may use cards first (click to select, click again to use, up to 2), then roll.') : '';
      if (lone) hint += L(' 只剩永久灵魂：这次掷骰直接走它。', ' Only your ghost is left: this roll moves it.');
      hint += flying || lone || state.ti.ghostRoll ? (TOUCH() ? L(' 点骰子掷骰。', ' Tap the die to roll.') : L(' 按空格或点击骰子掷骰。', ' Press Space or click the die to roll.')) : L(' 没有在途飞机：掷出 6 才能起飞。', ' No plane in flight: roll a 6 to take off.');
    } else if (state.phase === 'move') {
      hint = state.legal.every((m) => m.kind === 'takeoff')
        ? L('掷出 6！点击机库里的飞机起飞。', 'A 6! Click a plane in the hangar to take off.')
        : state.ti.sixAgain && state.legal.some((m) => m.kind === 'takeoff')
        ? L(`守旧者二选一：走场上的飞机 ${state.steps} 步，走完再掷一次；或点机库里的飞机起飞，不续掷。`, `Old School, pick one: move a plane on the board ${state.steps} step${state.steps === 1 ? '' : 's'} and roll again, or click a plane in the hangar to take off with no extra roll.`)
        : (TOUCH()
          ? L(`走 ${state.steps} 步：点发光的飞机（虚线圈是落点）。`, `Move ${state.steps} step${state.steps === 1 ? '' : 's'}: tap a glowing plane (the dashed circle shows where it lands).`)
          : L(`走 ${state.steps} 步：点击发光的飞机（悬停可预览落点，或按数字键 1–4）。`, `Move ${state.steps} step${state.steps === 1 ? '' : 's'}: click a glowing plane (hover to preview, or press 1–4).`));
    }
    $('hint').textContent = hint;

    renderHand();
    renderPlayers();
    renderField();
  }

  function renderHand() {
    const wrap = $('hand-wrap');
    wrap.hidden = !state.rules.cards;
    if (!state.rules.cards) return;
    // 局域网：只显示自己的手牌；单机、热座：显示当前玩家的
    let color = role && inGame ? myColor : state.phase === 'mulligan' ? state.mulligan[0] : (state.winner || E.currentColor(state));
    if (!color || !state.hands[color]) color = E.currentColor(state);   // 房间里还没开局、换牌刚结束等空档
    const hand = state.hands[color];
    $('hand-title').innerHTML = L(`${who(color)} 手牌 <span class="muted">${hand.length}/${E.handMax(state, color)}</span>`, `${who(color)}'s hand <span class="muted">${hand.length}/${E.handMax(state, color)}</span>`);
    let quota = '';
    if (state.phase === 'start') quota = L(`本回合还能用 ${2 - state.ti.cards} 张`, `${2 - state.ti.cards} more card${2 - state.ti.cards === 1 ? '' : 's'} this turn`);
    else if (state.phase === 'roll' || state.phase === 'move') quota = L('已掷骰，不能再用卡', 'Rolled: no more cards');
    $('hand-quota').textContent = quota;
    $('hand-quota').hidden = !quota;
    const box = $('hand');
    box.innerHTML = '';
    const playable = canHumanPlay();
    if (handColor !== color) { handColor = color; selCard = null; }
    if (!hand.length) box.innerHTML = `<span class="empty">${L('没有手牌', 'No cards')}</span>`;
    const seen = handFor(color);
    hand.forEach((c, i) => {
      if (seen[i].card === null) { box.appendChild(cardEl(null)); return; }   // 别人看不见的卡：不能点开看
      const d = cardEl(c, { cls: (playable ? 'playable' : '') + (selCard === i ? ' sel' : ''), vis: seen[i].vis });
      // 第一次点：选中并显示说明（随时都能看）；轮到自己时再点同一张就使用
      d.onclick = () => {
        if (selCard !== i) selectCard(i);
        else if (canHumanPlay() && handColor === E.currentColor(state)) useSelected();
        else selectCard(null);
      };
      box.appendChild(d);
    });
    if (selCard !== null && selCard >= hand.length) selCard = null;
    renderDetail();
  }

  function renderDetail() {
    const box = $('card-detail');
    const card = selCard === null || !handColor ? null : state.hands[handColor][selCard];
    const seen = card ? handFor(handColor)[selCard] : null;
    if (!card || targeting || !seen || seen.card === null) { box.hidden = true; return; }
    const playable = canHumanPlay() && handColor === E.currentColor(state);
    const opt = playable ? E.cardOptions(state, handColor, card) : { ok: false, reason: '' };
    box.hidden = false;
    $('cd-name').textContent = `${ICON[card]} ${CN(card)}`;
    $('cd-desc').innerHTML = briefHtml(card);
    $('cd-more').onclick = () => openCard(card);
    $('cd-why').textContent = !playable ? (E.CARDS[card].react ? L('别人的回合里满足条件时会弹窗问你。', 'You\'ll be asked when the condition is met on someone\'s turn.') : L('轮到自己、掷骰前可以使用。', 'Usable on your turn, before rolling.'))
      : opt.ok ? (E.CARDS[card].react ? L('现在使用是第二种用法（持续生效）。再点一下这张卡使用。', 'Using it now is the second use (lasting). Click the card again to use it.') : L('再点一下这张卡使用。', 'Click the card again to use it.')) : L('现在不能用：', 'Can\'t use it now: ') + I18N.msg(opt.reason);
    $('cd-why').classList.toggle('ok', opt.ok || !playable);
  }

  /** 只改选中样式，不重画手牌 */
  function selectCard(i) {
    selCard = i;
    [...$('hand').children].forEach((d, k) => d.classList.toggle('sel', k === i));
    renderDetail();
  }

  /** 经典模式玩家栏的进度：每架飞机走了多远 */
  function planeProg(color, p) {
    if (p < 0) return 0;
    if (p === E.FINISH) return 1;
    const r = E.relOf(p);
    if (r !== null) return (r <= E.ENTRY ? r : r - E.RING) / E.FINISH;
    const ln = E.laneOf(color, p);
    if (ln) return (E.LANE_START + ln.j) / E.FINISH;
    return 0;
  }

  /** 真AI 玩家栏标签的提示：模型、调用次数、花费 */
  function llmTip(c) {
    const s = LLM.seatInfo(c);
    if (!s) return '';
    if (LLM.isAgent(s.model)) return L(`外部玩家（对局接口）\n已答 ${s.calls} 题${s.off ? '\n连续出错，已改由电脑代打' : ''}`, `Outside player (game interface)\n${s.calls} answers${s.off ? '\nFailed repeatedly; the computer plays for it now' : ''}`);
    return L(`模型 ${s.model}\n已调用 ${s.calls} 次，约 ${s.tokens} token${s.cost ? `，花费 $${s.cost.toFixed(4)}` : ''}${s.off ? '\n连续出错，已改由电脑代打' : ''}`,
      `Model ${s.model}\n${s.calls} calls, about ${s.tokens} tokens${s.cost ? `, $${s.cost.toFixed(4)} spent` : ''}${s.off ? '\nFailed repeatedly; the computer plays for it now' : ''}`);
  }

  function renderPlayers() {
    const box = $('players');
    box.innerHTML = '';
    state.players.forEach((pl, idx) => {
      const ps = state.planes[pl.color];
      const nH = ps.filter((p) => p === E.HANGAR).length;
      const nD = ps.filter((p) => p === E.FINISH).length;
      const nF = 4 - nH - nD;
      const def = E.defense(state, pl.color);
      const hp = state.hp[pl.color], mx = state.maxHp[pl.color];
      const dead = E.isDead(state, pl.color);
      const kind = seatKind(pl.color), isL = kind === 'llm' || kind === 'llmOff';
      const div = document.createElement('div');
      div.className = 'player' + (idx === state.turn && !state.winner && state.phase !== 'mulligan' ? ' active' : '');
      div.dataset.color = pl.color;
      div.style.setProperty('--pc', B.HEX[pl.color]);
      div.style.setProperty('--pt', TEXT[pl.color]);
      // 这名玩家及其飞机身上的效果：效果框；只管一个回合的卡（长远投资、一步登天、野蛮）不是效果，照旧写一行小字
      const mineFx = E.effectsOf(state, pl.color);   // 顺序就是 /clear 数的“第几个”
      const fx = mineFx.filter((e) => e.left !== null).map(fxTile);
      mineFx.filter((e) => e.left === null).forEach((e) => {
        const from = e.by !== e.target ? L(`${NAME(e.by)}的`, `${NAME(e.by)}'s `) : '';
        fx.push(`<span class="chip-fx" title="${escH(from + CN(e.card) + L('：', ': ') + DESC(e.card))}">${ICON[e.card]} ${CN(e.card)} · ${fxLeft(e)}</span>`);
      });
      const tr = state.traits && state.traits[pl.color];
      if (tr) {
        const waiting = tr === 'pie' && E.pieWait(state, pl.color) ? '\n' + L('（还在等对手的飞机到终点）', '(still waiting for an opponent to finish)') : '';
        fx.unshift(`<span class="fx-tile trait" title="${escH(`${E.TRAITS[tr].icon} ${TN(tr)} · ${L('特性卡，整局有效', 'trait, whole game')}\n${TD(tr)}${TNOTE(tr) ? '\n' + TNOTE(tr) : ''}${waiting}`)}"><i>${E.TRAITS[tr].icon}</i><b>∞</b></span>`);
      }
      if (state.skips[pl.color]) fx.push(`<span class="chip-fx bad">❄️ ${L('跳过下回合', 'skips next turn')}${state.skips[pl.color] > 1 ? ' ×' + state.skips[pl.color] : ''}</span>`);
      const place = state.ranks.indexOf(pl.color);
      if (place >= 0 || dead) div.classList.add('out');
      if (dead) div.classList.add('dead');
      const miss = state.miss[pl.color];
      if (place < 0 && miss > 0 && !ps.some(E.isInFlight)) {
        fx.push(`<span class="chip-fx" title="${L(`场上没有自家飞机时，每连续 6 次掷骰没掷出 6，补偿 1 张卡或 ${E.PITY_COINS} 金币`, `With no plane out, every 6 rolls in a row without a 6 gives 1 card or ${nCoins(E.PITY_COINS)}`)}">🎲 ${L('补偿', 'pity')} ${miss}/6</span>`);
      }
      const nFrozen = state.frozen[pl.color].filter(Boolean).length;
      if (nFrozen) fx.push(`<span class="chip-fx bad">🧊 ${L(`${nFrozen} 架被冻住`, `${nFrozen} frozen`)}</span>`);
      const chips = state.rules.cards
        ? handFor(pl.color).map(({ card: c, vis }) => (c === null
          ? `<span class="chip-card back" title="${L('看不见的卡（卡片隐藏规则）', 'Hidden card (Hidden Cards rule)')}">❓</span>`
          : `<span class="chip-card cat-${CAT[c]}${vis === 'secret' ? ' secret' : ''}" data-card="${c}" role="button" title="${escH(CN(c) + L('：', ': ') + DESC(c))}${vis ? '\n' + VIS_TIP[vis] : ''}">${vis === 'secret' ? '🔒' : ''}${ICON[c]} ${escH(CN(c))}</span>`)).join('')
        : '';
      const hpOn = state.rules.hp;
      const prog = ps.reduce((a, p) => a + planeProg(pl.color, p), 0) / 4;
      div.innerHTML = `
        <div class="swatch">${planeSvg(pl.color === 'yellow' ? '#4d4000' : '#fff')}</div>
        <div class="p-top">
          <span class="p-name">${NAME(pl.color)}</span>
          <span class="tag${isL ? ' llm' : ''}${kind === 'me' ? ' me' : ''}"${isL && role !== 'guest' ? ` title="${escH(llmTip(pl.color))}"` : ''}>${isL ? (kind === 'llm' ? '🤖 ' : L('🤖→电脑 ', '🤖→Computer ')) + escH(seatModel(pl.color)) : typeLabel(pl.color)}${thinking === pl.color ? ' 💭' : ''}</span>
          ${state.rules.cards && !dead ? `<span class="tag">🃏 ${state.hands[pl.color].length}</span><span class="tag coin${state.coins[pl.color] < 0 ? ' neg' : ''}" title="${L(state.coins[pl.color] < 0 ? '金币是负数：掷骰不走棋，每次偿还 1 金币' : '金币', state.coins[pl.color] < 0 ? 'Coins below zero: rolls don\'t move, each roll repays 1 coin' : 'Coins')}">🪙 ${coinStr(state.coins[pl.color])}</span>` : ''}
          ${place >= 0 && !dead ? `<span class="tag rank">${MEDAL[place] || '🏁'} ${L(`第 ${place + 1} 名`, `Place ${place + 1}`)}</span>` : ''}
          ${dead ? `<span class="tag dead">💀 ${L('失败', 'Out')}${place >= 0 ? L(` · 第 ${place + 1} 名`, ` · place ${place + 1}`) : ''}</span>` : ''}
          ${!hpOn ? `<span class="p-planes">${ps.map((p, i) => `<i class="mini ${p === E.FINISH ? 'done' : E.isInFlight(p) ? 'flying' : ''}" title="${L(`${i + 1} 号机`, `Plane ${i + 1}`)} · ${B.cellIdFor(pl.color, p, i)}"></i>`).join('')}</span>` : ''}
          <span ${hpOn ? '' : 'hidden '}class="p-def${def.value !== def.base ? ' mod' : ''}" title="${L(`防御力 ${def.base}（机库里 ${nH} 架飞机，每架 ${E.DEF_PER_PLANE}）${def.value !== def.base ? `，防御值 ${def.value}（高级防御术 / 对方灵巧的加成）` : ''}\n机库 ${nH} · 在途 ${nF} · 完成 ${nD}`, `Defense ${def.base} (${nH} plane${nH === 1 ? '' : 's'} in the hangar, ${E.DEF_PER_PLANE} each)${def.value !== def.base ? `, effective ${def.value} (Greater Guard / opponent's Nimble)` : ''}\nHangar ${nH} · in flight ${nF} · home ${nD}`)}">🛡️ ${def.value}</span>
        </div>
        ${!hpOn ? `<div class="p-bottom">
          <span>${L(`机库 ${nH} · 在途 ${nF} · 完成 ${nD}`, `Hangar ${nH} · in flight ${nF} · home ${nD}`)}</span>
          <span class="bar"><i style="width:${(prog * 100).toFixed(1)}%"></i></span>
        </div>` : ''}
        <div ${hpOn ? '' : 'hidden '}class="p-bottom" title="${L(`血量 ${hp} / 上限 ${mx}（上限最多 ${E.HP_CAP}）`, `HP ${hp} / max ${mx} (max can reach ${E.HP_CAP})`)}">
          <span class="hp-num">❤️ <b>${hp}</b> / ${mx}</span>
          <span class="hp-track"><span class="hp-max" style="width:${(mx / E.HP_CAP * 100).toFixed(1)}%"><i style="width:${(mx ? hp / mx * 100 : 0).toFixed(1)}%"></i></span></span>
        </div>
        <div class="fx">${fx.join('')}</div>
        <div class="chips">${chips}</div>`;
      div.querySelectorAll('.chip-card[data-card]').forEach((n) => { n.onclick = () => openCard(n.dataset.card); });
      box.appendChild(div);
    });
  }

  /** 玩家栏上的金币变化 */
  function floatCoins(color, delta) {
    const div = document.querySelector(`#players .player[data-color="${color}"] .tag.coin`);
    if (!div || !delta) return;
    div.classList.remove('bump');
    void div.offsetWidth;
    div.classList.add('bump');
    div.title = L(`金币（刚才 ${delta > 0 ? '+' : ''}${delta}）`, `Coins (just now ${delta > 0 ? '+' : ''}${delta})`);
  }
  /** 玩家栏上飘一个血量数字 */
  function floatHp(color, delta, max) {
    if (!delta) return;
    const div = document.querySelector(`#players .player[data-color="${color}"]`);
    if (!div) return;
    const sp = document.createElement('span');
    sp.className = 'hp-float' + (delta > 0 ? ' up' : '') + (max ? ' max' : '');
    sp.textContent = (max ? L('上限 ', 'max ') : '') + (delta > 0 ? '+' : '−') + Math.abs(delta);
    div.appendChild(sp);
    setTimeout(() => sp.remove(), 1400 * Math.max(1, speed * 0.7));
  }

  let toastTimer = null;
  function toast(msg) {
    if (covered()) return;
    const t = $('toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('show'), 1600 * Math.max(1, speed * 0.8));
  }

  // ======================== 弹窗提问 ========================
  /**
   * 通用提问弹窗。choices: [{label, value, cls}]；cards: [{card, value}] 以卡片形式显示
   * timeout 毫秒后自动选 timeoutValue。返回 Promise。
   * keys 快捷键：{ Escape / Enter / 'Shift+Enter' / Space / Backspace: 选的值 }
   */
  let askKeys = null;
  const KBD = (k) => ` <kbd>${k}</kbd>`;
  function ask({ title, text = '', cards = null, choices = [], timeout = 0, timeoutValue = null, bodyNode = null, cls = '', keys = null }) {
    return new Promise((resolve) => {
      if (askDone) askDone(null);
      askKeys = keys;
      const box = $('modal-ask').querySelector('.modal-card');
      const scroll = storeView && cls === 'store-card' ? box.scrollTop : 0;
      box.className = 'modal-card ask-card' + (cls ? ' ' + cls : '');
      $('ask-title').textContent = title;
      const body = $('ask-body');
      body.innerHTML = text ? `<p class="ask-body-text">${text}</p>` : '';
      let timer = null;
      const done = (v, hide = true) => {
        if (askDone !== done) return;
        askDone = null;
        askKeys = null;
        clearTimeout(timer);
        if (hide && !storeView) $('modal-ask').hidden = true;
        resolve(v);
      };
      askDone = done;
      if (cards) {
        const row = document.createElement('div');
        row.className = 'ask-cards';
        cards.forEach(({ card, value, vis }) => {
          const { wrap } = cardBox(card, vis);
          wrap.onclick = () => done(value);
          row.appendChild(wrap);
        });
        body.appendChild(row);
      }
      if (bodyNode) body.appendChild(bodyNode);
      const acts = $('ask-actions');
      acts.innerHTML = '';
      choices.forEach((c) => {
        const b = document.createElement('button');
        b.className = c.cls || 'ghost';
        b.innerHTML = c.label;
        if (c.style) Object.entries(c.style).forEach(([k, v]) => b.style.setProperty(k, v));
        b.onclick = () => done(c.value);
        acts.appendChild(b);
      });
      const bar = $('ask-timer');
      bar.hidden = !timeout;
      if (timeout) {
        const i = bar.querySelector('i');
        i.style.transition = 'none';
        i.style.transform = 'scaleX(1)';
        requestAnimationFrame(() => requestAnimationFrame(() => {
          i.style.transition = `transform ${timeout}ms linear`;
          i.style.transform = 'scaleX(0)';
        }));
        timer = setTimeout(() => done(timeoutValue), timeout);
      }
      showAskModal();
      if (scroll) box.scrollTop = scroll;
    });
  }
  /** 商店弹窗留着没关时（买卖之后），商店结束就关掉 */
  function closeKeptStore() { if (storeView) { storeView = false; if (!askDone) $('modal-ask').hidden = true; } }
  function closeAsk() { if (askDone) askDone(null); }

  function ctxTextEN(ctx) {
    const tgt = ctx.target ? NAME(ctx.target) : '';
    const q = (c) => `"${CN(c)}"`;
    switch (ctx.kind) {
      case 'play': {
        let s = `${NAME(ctx.by)} used ${q(ctx.card)}`;
        const t = E.CARDS[ctx.card].target;
        if (t === 'player') s += ctx.target === ctx.by ? ' (on themselves)' : `, target: ${tgt}`;
        if (t === 'enemyPiece' || t === 'piece' || t === 'pieceCell') s += `, target: ${tgt} plane ${ctx.plane + 1}`;
        if (t === 'pieceCell') s += `, to cell ${ctx.cell}`;
        if (t === 'cell' && ctx.cell) s += `, on cell ${ctx.cell}`;
        if (ctx.card === 'fight' || ctx.card === 'swap') s += `: ${NAME(ctx.by)} plane ${ctx.plane + 1} ${ctx.card === 'fight' ? 'vs' : '⇄'} ${tgt} plane ${ctx.plane2 + 1}`;
        else if ((t === 'ownPiece' || t === 'lanePiece') && ctx.plane !== undefined && ctx.plane !== null) s += `, plane ${ctx.plane + 1}`;
        if (t === 'finishCell') s += `, closing ${tgt}'s finish`;
        if (t === 'cell2') s += `, on cells ${ctx.cell} and ${ctx.cell % E.RING + 1}`;
        if (ctx.taken) s += ctx.card === 'extend' ? `, to extend ${q(ctx.taken)}` : `, to take ${q(ctx.taken)}`;
        return s;
      }
      case 'instance': return `${NAME(ctx.by)}'s ${q(ctx.card)} takes effect on ${tgt} this turn`;
      case 'barrier':
        if (ctx.card === 'fake') return `The chest ${tgt}'s plane opened is a fake${ctx.by ? ' placed by ' + NAME(ctx.by) : ''} (Fool's Gold, cell ${ctx.cell})`;
        return `${tgt}'s plane hit a ${TRAP_CN(ctx.card)}${ctx.by ? ' placed by ' + NAME(ctx.by) : ''} (cell ${ctx.cell})`;
      case 'molt': return `Your plane ${ctx.plane + 1} ${HOME_CAUSE[ctx.cause] || ''} and is going back to the hangar. You can send it to the launch pad instead`;
      case 'nullify': return `${NAME(ctx.by)} uses "Ironclad" to cancel: ${ctxText(ctx.vs)}`;
      case 'bounce': return `${NAME(ctx.by)} uses "Reflect" to send ${q(ctx.base)} to ${tgt}`;
      case 'nogo': return ctx.wind ? `${tgt} uses Ride the Wind to go ${ctx.wind} steps, exactly enough to reach the finish. Use "You Shall Not Pass" to cancel it (their coins are refunded)` : `${tgt} rolled ${ctx.value}, ${ctx.why === 'finish' ? 'exactly enough to reach the finish' : 'and wants to take off'}. Use "You Shall Not Pass" to cancel the roll`;
      case 'permit': return `Your plane ${ctx.plane + 1} passes ${NAME(ctx.line)}'s dashed-line start on cell ${ctx.cell}${ctx.left ? ` (${ctx.left} step${ctx.left === 1 ? '' : 's'} left)` : ''}: it can fly along the line`;
      case 'localize': return `Your plane ${ctx.plane + 1}${ctx.ghost ? '\'s ghost' : ''} ${ctx.left === 0 ? 'stops on' : 'passes'} ${NAME(ctx.lane)}'s lane entry (cell ${ctx.cell}, ${ctx.left} step${ctx.left === 1 ? '' : 's'} left): it can turn into this lane`;
      case 'attack': {
        if (ctx.card === 'halve') return `${NAME(ctx.by)} attacks you with "Cut in Half": ${Math.round(state.hp[ctx.target] / 2)} true damage`;
        const atk = E.attackValue(state, ctx.by, E.ATTACKS[ctx.card]), d = E.defense(state, ctx.target, ctx.by).value;
        return `${NAME(ctx.by)} attacks you with ${q(ctx.card)}: attack ${atk} − your defense ${d}, you'd lose ${Math.max(0, atk - d)} HP`;
      }
      case 'credit': if (ctx.where === 'wind' || ctx.where === 'lastDance') return `You don't have the ${ctx.price} coin${ctx.price === 1 ? '' : 's'} for "${CN(ctx.card)}" (you have ${ctx.coins}). Use "Buy Now, Pay Later" to pay anyway; your coins can go below zero`;
        return `You can't afford "${CN(ctx.card)}" (${ctx.price} coin${ctx.price === 1 ? '' : 's'}, you have ${ctx.coins}). Use "Buy Now, Pay Later" to buy it anyway; your coins can go below zero`;
      case 'rolloff': return `A roll-off is about to start (${{ start: 'it sets the turn order for the whole game', shop: 'it sets the Card Exchange order', fight: 'Why Are You Fighting?', bet: 'Rigged Bet' }[ctx.why] || ''}). Use "Sure Thing" to skip the spin and come first`;
      case 'pay': return `You have to pay ${ctx.amount} coin${ctx.amount === 1 ? '' : 's'} (${{ shop: 'buying in a shop', promo: 'Exchange promotion', trade: 'free trade', lastDance: 'Last Dance', bully: 'Bully taking your coins', loss: 'a plane went back to the hangar and dropped its share', bet: 'you lost a Rigged Bet' }[ctx.why] || ''})${ctx.to ? ` to ${NAME(ctx.to)}` : ''}. Use "Freebie" to pay nothing${ctx.to ? ', and they get nothing' : ''}`;
      case 'emergency': return `You have only ${ctx.coins} coin${ctx.coins === 1 ? '' : 's'} left`;
      case 'disarm': return `${tgt} just played ${q(ctx.card)}. Expelliarmus! snatches it, and it has no effect`;
      case 'spite': return `${tgt} missed a 6 six times in a row and just got a pity reward. If they still roll no 6 in their next 3 turns, you get 5 coins`;
      case 'hit': return `${NAME(ctx.by)}${ctx.viaCard ? ` (with ${q(ctx.viaCard === true ? 'strike' : ctx.viaCard)})` : ''} is about to knock your plane${ctx.planes.length > 1 ? 's' : ''} ${ctx.planes.map((p) => p + 1).join(', ')} back to the hangar`;
      default: return '';
    }
  }
  function ctxText(ctx) {
    if (!ctx) return '';
    if (EN()) return ctxTextEN(ctx);
    const tgt = ctx.target ? NAME(ctx.target) : '';
    switch (ctx.kind) {
      case 'play': {
        let s = `${NAME(ctx.by)}使用了「${CN(ctx.card)}」`;
        const t = E.CARDS[ctx.card].target;
        if (t === 'player') s += ctx.target === ctx.by ? '（对自己）' : `，目标：${tgt}`;
        if (t === 'enemyPiece' || t === 'piece' || t === 'pieceCell') s += `，目标：${tgt} ${ctx.plane + 1} 号机`;
        if (t === 'pieceCell') s += `，传到 ${ctx.cell} 号格`;
        if (t === 'cell' && ctx.cell) s += `，放在 ${ctx.cell} 号格`;
        if (ctx.card === 'fight' || ctx.card === 'swap') s += `：${NAME(ctx.by)} ${ctx.plane + 1} 号机 ${ctx.card === 'fight' ? 'vs' : '⇄'} ${tgt} ${ctx.plane2 + 1} 号机`;
        else if ((t === 'ownPiece' || t === 'lanePiece') && ctx.plane !== undefined && ctx.plane !== null) s += `，${ctx.plane + 1} 号机`;
        if (t === 'finishCell') s += `，关闭${tgt}的终点`;
        if (t === 'cell2') s += `，放在 ${ctx.cell}、${ctx.cell % E.RING + 1} 号格`;
        if (ctx.taken) s += ctx.card === 'extend' ? `，要延长「${CN(ctx.taken)}」` : `，要拿走「${CN(ctx.taken)}」`;
        return s;
      }
      case 'instance': return `${NAME(ctx.by)}的「${CN(ctx.card)}」这回合要对${tgt}生效`;
      case 'barrier':
        if (ctx.card === 'fake') return `${tgt}的飞机打开的宝箱是${ctx.by ? NAME(ctx.by) + '放的' : ''}假宝箱（鱼目混珠，${ctx.cell} 号格）`;
        return `${tgt}的飞机碰到了${ctx.by ? NAME(ctx.by) + '放的' : ''}${TRAP_CN(ctx.card)}（${ctx.cell} 号格）`;
      case 'molt': return `你的 ${ctx.plane + 1} 号机${HOME_CAUSE[ctx.cause] || ''}，要回机库了。可以改为回到起飞点`;
      case 'nullify': return `${NAME(ctx.by)}用「无懈可击」作废：${ctxText(ctx.vs)}`;
      case 'bounce': return `${NAME(ctx.by)}用「反弹」把「${CN(ctx.base)}」弹给${tgt}`;
      case 'nogo': return ctx.wind ? `${tgt}用呼风唤雨走 ${ctx.wind} 步，正好能让飞机到达终点。用「你不许走」让这次作废（他付的金币退回）` : `${tgt}掷出了 ${ctx.value}，${ctx.why === 'finish' ? '正好能让飞机到达终点' : '要起飞'}。用「你不许走」让这次掷骰作废`;
      case 'permit': return `你的 ${ctx.plane + 1} 号机经过 ${ctx.cell} 号格的${NAME(ctx.line)}虚线起点${ctx.left ? `（还剩 ${ctx.left} 步）` : ''}，可以沿虚线飞过去`;
      case 'localize': return `你的 ${ctx.plane + 1} 号机${ctx.ghost ? '的灵魂' : ''}${ctx.left === 0 ? '停在' : '经过'}${NAME(ctx.lane)}的跑道入口（${ctx.cell} 号格，还剩 ${ctx.left} 步），可以拐进这条跑道`;
      case 'attack': {
        if (ctx.card === 'halve') return `${NAME(ctx.by)}用「腰斩」攻击你：真实伤害 ${Math.round(state.hp[ctx.target] / 2)}`;
        const atk = E.attackValue(state, ctx.by, E.ATTACKS[ctx.card]), d = E.defense(state, ctx.target, ctx.by).value;
        return `${NAME(ctx.by)}用「${CN(ctx.card)}」攻击你：攻击值 ${atk} − 你的防御值 ${d}，会掉 ${Math.max(0, atk - d)} 血`;
      }
      case 'credit': if (ctx.where === 'wind' || ctx.where === 'lastDance') return `「${CN(ctx.card)}」要付 ${ctx.price} 金币，你只有 ${ctx.coins}。用「超前消费」可以照样付，金币可以变成负数`;
        return `你的金币不够买「${CN(ctx.card)}」（要 ${ctx.price}，你有 ${ctx.coins}）。用「超前消费」可以照样买下，金币可以变成负数`;
      case 'rolloff': return `要拼点了（${{ start: '决定整局的回合顺序', shop: '决定交易所的顺序', fight: '你们为什么要打架', bet: '不公平赌约' }[ctx.why] || ''}）。用「胜券在握」不用转，直接排第一`;
      case 'pay': return `你要付 ${ctx.amount} 金币（${{ shop: '商店买卡', promo: '交易所促销', trade: '自由买卖', lastDance: '最后一舞', bully: '被欺软怕硬抢钱', loss: '飞机回机库，丢了它身上那份金币', bet: '不公平赌约输了' }[ctx.why] || ''}）${ctx.to ? `给${NAME(ctx.to)}` : ''}。用「免费主义」可以不付${ctx.to ? '，对方也拿不到钱' : ''}`;
      case 'emergency': return `你的金币只剩 ${ctx.coins} 枚`;
      case 'disarm': return `${tgt}打出了「${CN(ctx.card)}」。用「除你武器」可以抢过来，那张卡不生效`;
      case 'spite': return `${tgt}连续 6 次没掷出 6，刚拿到补偿。之后对方 3 个回合还没掷出 6，你得 5 金币`;
      case 'hit': return `${NAME(ctx.by)}${ctx.viaCard ? `用「${CN(ctx.viaCard === true ? 'strike' : ctx.viaCard)}」` : ''}要把你的 ${ctx.planes.map((p) => p + 1).join('、')} 号机撞回机库`;
      default: return '';
    }
  }

  /** 回答引擎的提问：电脑自动答，玩家弹窗 */
  async function answerAsk(q) {
    noteViewer(q.player);
    if (isRemote(q.player)) return remoteAsk(q.player, q);
    if (isLLM(q.player)) return think(q.player, () => LLM.answer(state, q), () => aiAnswer(q));
    if (!isHuman(q.player)) {
      await sleep(q.kind === 'react' ? 250 : 350);
      return localAI(q.player).answer(state, q);
    }
    const nm = `<span style="color:${TEXT[q.player]}">${NAME(q.player)}</span>`;
    if (q.kind === 'trait') return humanTrait(q);
    if (q.kind === 'react' && q.card === 'together') {
      const c = q.ctx;
      const what = { coins: L(`少了 ${c.amount} 金币`, `lost ${nCoins(c.amount)}`), hp: L(`扣了 ${c.amount} 血`, `lost ${c.amount} HP`), hangar: L('有飞机回了机库', 'had a plane sent to the hangar'), takeoff: L('有飞机被送回起飞点', 'had a plane sent back to the launch pad') }[c.what];
      const home = c.what === 'hangar' || c.what === 'takeoff';
      const v = await ask({
        title: L(`${NAME(q.player)}：要用「有难同当」吗？`, `${NAME(q.player)}: use "${CN('together')}"?`),
        text: L(`${nm}刚刚${what}${home ? (c.collision ? '（碰撞）' : '（不是碰撞）') : ''}。选一名玩家受到同样的损失${home ? '，之后选他场上的一架飞机' : ''}。<br>10 秒内不选就当作不用。`, `${nm} just ${what}${home ? (c.collision ? ' (a collision)' : ' (not a collision)') : ''}. Pick a player to suffer the same${home ? '; then pick one of their planes on the board' : ''}.<br>No choice within 10 seconds means no.`),
        cards: [{ card: 'together', value: false }],
        keys: { Escape: false, ...(c.choices.length === 1 ? { Enter: c.choices[0] } : {}) },
        choices: [{ label: L('不用', 'No') + KBD('Esc'), value: false }, ...c.choices.map((p) => ({ label: NAME(p) + (c.choices.length === 1 ? KBD('Enter') : ''), value: p, cls: 'pl', style: { '--pc': B.HEX[p], '--pt': TEXT[p] } }))],
        timeout: 10000, timeoutValue: false,
      });
      return c.choices.includes(v) ? v : false;
    }
    if (q.kind === 'togetherPlane') {
      const v = await ask({
        title: L(`${NAME(q.player)}：有难同当，选${NAME(q.color)}的哪架飞机？`, `${NAME(q.player)}: which of ${NAME(q.color)}'s planes?`),
        choices: q.choices.map((i) => ({ label: L(`${i + 1} 号机`, `Plane ${i + 1}`), value: i + 1, cls: 'pl', style: { '--pc': B.HEX[q.color], '--pt': TEXT[q.color] } })),
      });
      return v ? v - 1 : q.choices[0];
    }
    if (q.kind === 'react') {
      const opts = q.options || [q.card];
      const v = await ask({
        title: L(`${NAME(q.player)}：要用「${opts.map(CN).join('」或「')}」吗？`, `${NAME(q.player)}: use ${opts.map((c) => `"${CN(c)}"`).join(' or ')}?`),
        text: ctxText(q.ctx) + L('。<br>10 秒内不选就当作不用。', '.<br>No choice within 10 seconds means no.'),
        cards: opts.map((c) => ({ card: c, value: c })),
        // Esc 不用；只有一张卡时回车使用，有几张时要点那张卡
        keys: { Escape: false, ...(opts.length === 1 ? { Enter: opts[0] } : {}) },
        choices: [{ label: L('不用', 'No') + KBD('Esc'), value: false }, ...opts.map((c) => ({ label: L(`使用「${CN(c)}」`, `Use "${CN(c)}"`) + (opts.length === 1 ? KBD('Enter') : ''), value: c, cls: 'primary' }))],
        timeout: 10000, timeoutValue: false,
      });
      if (!v) return false;
      return q.options ? v : true;
    }
    if (q.kind === 'steal') {
      const v = await ask({ title: L(`${NAME(q.player)}：拿来主义·PRO版`, `${NAME(q.player)}: Finders Keepers PRO`), text: L(`${NAME(q.from)}的手牌，点击要拿走的一张。${q.options.includes(null) ? '问号是看不见的卡，只能盲拿。' : ''}`, `${NAME(q.from)}'s hand: click the card to take.${q.options.includes(null) ? ' Question marks are hidden cards: a blind pick.' : ''}`), cards: q.options.map((c, k) => ({ card: c, value: k })) });
      return v === null ? 0 : v;
    }
    if (q.kind === 'bouncePlane') {
      const v = await ask({
        title: L(`${NAME(q.player)}：反弹给${NAME(q.color)}的哪架飞机？`, `${NAME(q.player)}: reflect onto which of ${NAME(q.color)}'s planes?`),
        text: ctxText(q.ctx),
        choices: q.choices.map((i) => ({ label: L(`${i + 1} 号机`, `Plane ${i + 1}`), value: i + 1, cls: 'pl', style: { '--pc': B.HEX[q.color], '--pt': TEXT[q.color] } })),
      });
      return v ? v - 1 : q.choices[0];
    }
    if (q.kind === 'save') {
      const v = await ask({
        title: L(`${NAME(q.player)}：血量归 0！`, `${NAME(q.player)}: 0 HP!`),
        text: L(`${nm}要用救命卡吗？不用就失败。`, `Will ${nm} use a lifesaving card? If not, they're out.`),
        cards: q.options.map((c) => ({ card: c, value: c })),
        choices: [{ label: L('不用（失败）', 'No (out)'), value: false }, ...q.options.map((c) => ({ label: L(`使用「${CN(c)}」`, `Use "${CN(c)}"`), value: c, cls: 'primary' }))],
      });
      return v || false;
    }
    if (q.kind === 'discardMany') return humanPickMany(q);
    if (q.kind === 'shop') {
      const costs = q.costs || q.options.map(() => q.cost);
      const over = (k) => costs[k] > Math.max(0, q.coins);
      const row = priceRow(q.options.map((c, k) => ({ card: c, value: k + 1, off: over(k) && !q.credit, tag: L(`<span class="promo">促销</span> <s>原价 ${q.prices[k]} 金币</s> <b>现价 ${costs[k]} 金币</b>`, `<span class="promo">Sale</span> <s>was ${q.prices[k]}</s> <b>now ${costs[k]} coin${costs[k] === 1 ? '' : 's'}</b>`) + (over(k) && q.credit ? L(' <span class="owe">💳 超前消费</span>', ' <span class="owe">💳 Pay Later</span>') : '') })), (v) => askDone && askDone(v));
      const v = await ask({
        title: L(`🏛️ ${NAME(q.player)}：卡片交易所 · 促销`, `🏛️ ${NAME(q.player)}: Card Exchange · promotion`),
        text: L(`${nm}可以买一张卡（价值 2–3 的 1 金币，4–5 的 2 金币，6 及以上 3 金币）${q.hpCost ? `，同时扣 ${q.hpCost} 血（现在 ${q.hp} 血）` : ''}。你有 🪙 ${coinStr(q.coins)}。顺序：${q.order.map((c) => NAME(c)).join(' → ')}。`, `${nm} may buy one card (value 2–3: 1 coin, 4–5: 2 coins, 6+: 3 coins)${q.hpCost ? ` and ${q.hpCost} HP (now ${q.hp} HP)` : ''}. You have 🪙 ${coinStr(q.coins)}. Order: ${q.order.map((c) => NAME(c)).join(' → ')}.`),
        bodyNode: row, cls: 'market-card',
        choices: [{ label: L('不买', 'Don\'t buy'), value: -1 }],
      });
      return v > 0 ? v - 1 : -1;
    }
    if (q.kind === 'store') return humanStore(q);
    if (q.kind === 'pity') {
      const v = await ask({
        title: L(`${NAME(q.player)}：${q.why === 'hit' ? '第一次被撞的补偿' : '久未起飞的补偿'}`, `${NAME(q.player)}: ${q.why === 'hit' ? 'first-hit reward' : 'pity reward'}`),
        text: q.why === 'hit' ? L(`${nm}本局第一次有飞机被撞回机库。选一样补偿：`, `${nm} had a plane knocked back to the hangar for the first time this game. Pick a reward:`) : L(`${nm}连续 6 次没掷出 6。选一样补偿：`, `${nm} missed a 6 six times in a row. Pick a reward:`),
        choices: [{ label: L('🃏 随机一张卡', '🃏 A random card'), value: 0, cls: 'primary' }, { label: L(`🪙 ${q.amount} 金币`, `🪙 ${nCoins(q.amount)}`), value: 1, cls: 'primary' }],
      });
      return v === 1 ? 1 : 0;
    }
    if (q.kind === 'trade') {
      const row = priceRow(q.options.map((o, k) => ({ card: o.card, value: k + 1, tag: L(`${NAME(o.owner)}的 · 价值 <b>${o.value}</b>`, `${NAME(o.owner)}'s · value <b>${o.value}</b>`) + (o.value > Math.max(0, q.coins) ? L(' <span class="owe">💳 超前消费</span>', ' <span class="owe">💳 Pay Later</span>') : '') })), (v) => askDone && askDone(v));
      const v = await ask({
        title: L(`🤝 ${NAME(q.player)}：自由买卖`, `🤝 ${NAME(q.player)}: free trade`),
        text: L(`${nm}可以向一名对手问价一张卡（只有一次机会）。先按卡片价值出价，被拒绝可以加价，最多到价值的 2 倍。你有 🪙 ${coinStr(q.coins)}。`, `${nm} may make an offer for one opponent's card (one chance only). You offer its value first; if refused you can raise, up to twice the value. You have 🪙 ${coinStr(q.coins)}.`),
        bodyNode: row, cls: 'market-card',
        choices: [{ label: L('跳过', 'Skip'), value: -1 }],
      });
      return v > 0 ? v - 1 : null;
    }
    if (q.kind === 'tradeOffer') {
      const top = q.askMax || 2 * q.value;
      const row = document.createElement('div');
      row.className = 'counter-row';
      const canAsk = top > q.price;
      if (canAsk) {
        row.innerHTML = L(`<label>要价 <input type="number" class="counter-in" min="${q.price + 1}" max="${top}" step="1" value="${Math.min(top, Math.max(q.price + 1, Math.ceil(q.value * 1.5)))}"> 金币</label> <small class="muted">（${q.price + 1}–${top}，最多价值的 2 倍）</small>`, `<label>Asking price <input type="number" class="counter-in" min="${q.price + 1}" max="${top}" step="1" value="${Math.min(top, Math.max(q.price + 1, Math.ceil(q.value * 1.5)))}"> coins</label> <small class="muted">(${q.price + 1}–${top}, at most twice the value)</small>`);
      }
      const input = row.querySelector('input');
      // 正在填要价时：Shift+Enter 按要价卖；别的快捷键不管，免得误卖、误拒
      if (input) input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.shiftKey && !e.repeat && !e.isComposing && askDone) { e.preventDefault(); askDone('ask'); } });
      const v = await ask({
        title: L(`🤝 ${NAME(q.player)}：有人问价`, `🤝 ${NAME(q.player)}: an offer`),
        text: L(`${NAME(q.buyer)}出 <b>${q.price}</b> 金币，想买你的「${CN(q.card)}」（价值 ${q.value}）。可以同意、拒绝（对方还能加价）、报一个要价让对方决定买不买，或者坚定拒绝（直接不卖）。20 秒内不选就当作拒绝。`, `${NAME(q.buyer)} offers <b>${q.price}</b> coins for your "${CN(q.card)}" (value ${q.value}). Accept, refuse (they may raise), name an asking price for them to take or leave, or refuse firmly (no sale). No choice within 20 seconds means refuse.`),
        cards: [{ card: q.card, value: 'yes' }],
        bodyNode: canAsk ? row : null, cls: 'offer-card',
        choices: [
          { label: L('坚定拒绝', 'Refuse firmly') + KBD('Backspace'), value: 'firm', cls: 'firm-no' },
          { label: L('拒绝', 'Refuse') + KBD(L('空格', 'Space')), value: false },
          ...(canAsk ? [{ label: L('按要价卖', 'Ask this price') + KBD('Shift+Enter'), value: 'ask' }] : []),
          { label: L(`同意，卖 ${q.price} 金币`, `Accept, sell for ${nCoins(q.price)}`) + KBD('Enter'), value: 'yes', cls: 'primary' },
        ],
        keys: { Enter: 'yes', Space: false, Backspace: 'firm', ...(canAsk ? { 'Shift+Enter': 'ask' } : {}) },
        timeout: 20000, timeoutValue: false,
      });
      if (v === 'yes') return true;
      if (v === 'firm') return 'firm';
      if (v === 'ask') {
        const n = Math.round(Number(input.value));
        if (n > q.price && n <= top) return { ask: n };
        toast(L(`要价要在 ${q.price + 1}–${top} 之间，这次算拒绝`, `The asking price must be ${q.price + 1}–${top}; counted as a refusal`));
      }
      return false;
    }
    if (q.kind === 'tradeCounter') {
      const v = await ask({
        title: L(`🤝 ${NAME(q.player)}：${NAME(q.owner)}报了要价`, `🤝 ${NAME(q.player)}: ${NAME(q.owner)} names a price`),
        text: L(`${NAME(q.owner)}要 <b>${q.price}</b> 金币才卖「${CN(q.card)}」（价值 ${q.value}）。买不买？不买就买不成了（你有 🪙 ${coinStr(q.coins)}${q.price > Math.max(0, q.coins) ? '，钱不够，手里有「超前消费」才买得成' : ''}）。10 秒内不选就当作不买。`, `${NAME(q.owner)} wants <b>${q.price}</b> coins for "${CN(q.card)}" (value ${q.value}). Buy it? If not, the deal is off (you have 🪙 ${coinStr(q.coins)}${q.price > Math.max(0, q.coins) ? '; not enough, it only works if you hold Buy Now, Pay Later' : ''}). No choice within 10 seconds means no.`),
        cards: [{ card: q.card, value: 'yes' }],
        choices: [{ label: L('不买', 'No'), value: false }, { label: L(`买，付 ${q.price} 金币`, `Buy for ${nCoins(q.price)}`), value: 'yes', cls: 'primary' }],
        timeout: 10000, timeoutValue: false,
      });
      return v === 'yes';
    }
    if (q.kind === 'tradeRaise') {
      const opts = [];
      for (let p = q.price + 1; p <= q.max; p++) opts.push({ label: L(`${p} 金币`, `${nCoins(p)}`), value: p, cls: 'primary' });
      const v = await ask({
        title: L(`🤝 ${NAME(q.player)}：${NAME(q.owner)}拒绝了`, `🤝 ${NAME(q.player)}: ${NAME(q.owner)} refused`),
        text: L(`「${CN(q.card)}」（价值 ${q.value}）出 ${q.price} 金币被拒绝。要加价吗？最多 ${q.max} 金币${q.coins !== undefined && q.max > Math.max(0, q.coins) ? `（超过你的 ${q.coins} 金币要用「超前消费」）` : ''}。10 秒内不选就当作放弃。`, `Your ${q.price}-coin offer for "${CN(q.card)}" (value ${q.value}) was refused. Raise it? Up to ${nCoins(q.max)}${q.coins !== undefined && q.max > Math.max(0, q.coins) ? ` (more than your ${nCoins(q.coins)} needs Buy Now, Pay Later)` : ''}. No choice within 10 seconds means you give up.`),
        choices: [{ label: L('放弃', 'Give up'), value: null }, ...opts],
        timeout: 10000, timeoutValue: null,
      });
      return v || null;
    }
    if (q.kind === 'soulEnd') {
      const v = await ask({
        title: L(`${NAME(q.player)}：灵魂出窍结束`, `${NAME(q.player)}: Out of Body ends`),
        text: L(`${q.plane + 1} 号机的灵魂在 ${B.cellIdFor(q.player, q.to, q.plane)}，本体在 ${B.cellIdFor(q.player, q.from, q.plane)}。要把本体传送到灵魂处吗？`, `Plane ${q.plane + 1}'s ghost is on ${B.cellIdFor(q.player, q.to, q.plane)} and the body on ${B.cellIdFor(q.player, q.from, q.plane)}. Teleport the body to the ghost?`),
        choices: [{ label: L('不传送', 'Stay'), value: 1 }, { label: L('传送到灵魂处', 'Teleport to the ghost'), value: 0, cls: 'primary' }],
      });
      return v === 1 ? 1 : 0;
    }
    if (q.kind === 'lastDance') {
      const v = await ask({
        title: L(`💃 ${NAME(q.player)}：最后一舞`, `💃 ${NAME(q.player)}: Last Dance`),
        text: L(`${q.plane + 1} 号机 3 轮内没到终点。付 ${q.price} 金币让它直接到终点吗？（你有 🪙 ${q.coins}${q.credit ? '，钱不够，要用「超前消费」' : ''}）`, `Plane ${q.plane + 1} didn't finish within 3 rounds. Pay ${nCoins(q.price)} to send it straight to the finish? (You have 🪙 ${q.coins}${q.credit ? '; not enough, needs Buy Now, Pay Later' : ''})`),
        choices: [{ label: L('不付', 'Don\'t pay'), value: false }, { label: L(`付 ${q.price} 金币`, `Pay ${nCoins(q.price)}`), value: true, cls: 'primary' }],
      });
      return !!v;
    }
    if (q.kind === 'pick') {
      const v = await ask({ title: L(`${NAME(q.player)}：抽到两张卡，选一张`, `${NAME(q.player)}: drew two cards, keep one`), text: L(`${nm}点击要留下的卡，另一张放回卡池。`, `${nm}, click the card to keep; the other goes back to the pool.`), cards: q.options.map((c, k) => ({ card: c, value: k })) });
      return v === null ? 0 : v;
    }
    if (q.kind === 'discard') {
      const v = await ask({ title: L(`${NAME(q.player)}：手牌超过 ${E.handMax(state, q.player)} 张`, `${NAME(q.player)}: more than ${E.handMax(state, q.player)} cards`), text: L('点击要弃掉的一张。', 'Click a card to discard.'), cards: handFor(q.player).map(({ card: c, vis }, k) => ({ card: c, vis, value: k })), cls: 'market-card' });
      return v === null ? 0 : v;
    }
    // 局域网客人：房主那边掷骰时的选择
    if (q.kind === 'rollTwo') {
      const k = await ask({ title: `${ICON.twoDice} ${CN('twoDice')}`, text: L(`掷出了 ${q.pair[0]} 和 ${q.pair[1]}，选一个作为这次的点数：`, `Rolled ${q.pair[0]} and ${q.pair[1]}: pick one for this roll:`), choices: q.pair.map((n, i) => ({ label: String(n), value: i + 1, cls: 'primary big-num' })) });
      return q.pair[k ? k - 1 : (q.pair[1] > q.pair[0] ? 1 : 0)];
    }
    if (q.kind === 'rollWhim') {
      const v = await ask({ title: `${ICON.whim} ${CN('whim')}`, text: L('选择这次掷骰的点数：', 'Choose the value of this roll:'), choices: [{ label: L('取消', 'Cancel'), value: null }, ...E.dieValues(state, q.player).map((n) => ({ label: String(n), value: n, cls: 'primary big-num' }))] });
      return v || null;
    }
    if (q.kind === 'rollWind') return windAsk(q.player, q.max);
    return 0;
  }
  /** 开局选特性：摆出的特性卡排成长条，选过的变灰 */
  async function humanTrait(q) {
    noteViewer(q.player);
    const list = document.createElement('div');
    list.className = 'trait-list';
    q.shown.forEach((id) => {
      const taken = !q.options.includes(id);
      const b = document.createElement('button');
      b.className = 'trait-strip' + (taken ? ' taken' : '');
      b.disabled = taken;
      b.title = TNOTE(id);
      b.innerHTML = `<span class="trait-icon">${E.TRAITS[id].icon}</span><span class="trait-text"><b>${escH(TN(id))}${taken ? ` <em>${L('已被选走', 'taken')}</em>` : ''}</b><small>${escH(TD(id))}</small></span>`;
      b.onclick = () => askDone && askDone(id);
      list.appendChild(b);
    });
    const v = await ask({
      title: L(`${NAME(q.player)}：选一张特性卡`, `${NAME(q.player)}: pick a trait card`),
      text: L(`特性卡整局有效，选过的别人不能再选。顺序：${q.order.map((c) => NAME(c)).join(' → ')}`, `A trait lasts the whole game; once picked, nobody else can take it. Order: ${q.order.map((c) => NAME(c)).join(' → ')}`),
      bodyNode: list, cls: 'trait-card',
    });
    return q.options.includes(v) ? v : q.options[0];
  }
  /** 呼风唤雨：选 1~max 步（每步 1 金币） */
  async function windAsk(color, max) {
    const box = document.createElement('div');
    box.className = 'wind-input';
    box.innerHTML = `<input type="number" min="1" max="${max}" step="1" value="${Math.min(max, 6)}" inputmode="numeric"><button class="primary">${L('确定', 'OK')}</button>`;
    const err = document.createElement('div');
    err.className = 'wind-err';
    const wrap = document.createElement('div');
    wrap.append(box, err);
    const inp = box.querySelector('input');
    const submit = () => {
      const n = Number(inp.value);
      if (!(Number.isInteger(n) && n >= 1 && n <= max)) { err.textContent = L(`请填 1~${max} 的整数`, `Enter a whole number from 1 to ${max}`); return; }
      if (askDone) askDone(n);
    };
    box.querySelector('button').onclick = submit;
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') submit(); });
    setTimeout(() => { inp.focus(); inp.select(); }, 50);
    const v = await ask({
      title: `${ICON.wind} ${CN('wind')}`,
      text: L(`${NAME(color)}：这次走几步？填 1~${max}，每步付 1 金币（你有 🪙 ${coinStr(state.coins[color])}）。不吃任何加成，也不受「适得其反」影响。`, `${NAME(color)}: how many steps? Enter 1–${max}; each step costs 1 coin (you have 🪙 ${coinStr(state.coins[color])}). No bonuses apply, and Backfire doesn't either.`),
      bodyNode: wrap,
      choices: [{ label: L('取消', 'Cancel'), value: null }],
    });
    return v || null;
  }

  // ---------- 开局预览：本局被 Ban、翻倍的卡，本局特性 ----------
  let previewOpen = false;
  const readyQ = new Set();   // 房主：已经点了确认的客人
  function previewBody() {
    const box = $('pv-body');
    box.innerHTML = '';
    const sec = (title, note, nodes) => {
      const d = document.createElement('div');
      d.className = 'pv-sec';
      d.innerHTML = `<h3>${title}<small>${note}</small></h3>`;
      const g = document.createElement('div');
      g.className = 'pv-grid';
      nodes.forEach((n) => g.appendChild(n));
      d.appendChild(g);
      box.appendChild(d);
    };
    const tile = (cls, icon, name, sub, tip) => {
      const d = document.createElement('div');
      d.className = 'pv-card ' + cls;
      d.title = tip;
      d.innerHTML = `<span class="pv-icon">${icon}</span><span class="pv-name">${escH(name)}</span>${sub ? `<span class="pv-n">${sub}</span>` : ''}`;
      return d;
    };
    const cardTile = (id, kind) => {
      const n = E.CARDS[id].count;
      const d = tile(kind, ICON[id] || E.CARDS[id].icon, CN(id), kind === 'ban' ? L(`${n} 张 → 0`, `${n} → 0`) : L(`${n} 张 → ${n * 2} 张`, `${n} → ${n * 2}`), `${E.CARDS[id].no}. ${CN(id)}${L('：', ': ')}${DESC(id)}`);
      d.dataset.card = id;   // 点一下进卡片详情页
      d.setAttribute('role', 'button');
      d.onclick = () => openCard(id);
      return d;
    };
    if (state.rules.ban) {
      sec(L(`被 Ban 的卡（${state.ban.length}）`, `Banned cards (${state.ban.length})`), L('本局卡池里没有，抽不到、商店里也不会出现', "Not in this game's pool: you won't draw them or see them in shops"), state.ban.map((id) => cardTile(id, 'ban')));
      sec(L(`数量翻倍的卡（${state.double.length}）`, `Doubled cards (${state.double.length})`), L('本局卡池里的张数是平时的 2 倍', "Twice as many as usual in this game's pool"), state.double.map((id) => cardTile(id, 'dbl')));
    }
    if (state.rules.traits && (state.traitOffer || []).length) {
      sec(L(`本局特性（${state.traitOffer.length}）`, `This game's traits (${state.traitOffer.length})`), L('拼点排好顺序后，每人从这里选一张', 'After the roll-off, each player picks one of these'),
        state.traitOffer.map((id) => tile('trait', E.TRAITS[id].icon, TN(id), '', `${TN(id)}：${TD(id)}${TNOTE(id) ? '\n' + TNOTE(id) : ''}`)));
    }
    $('pv-hint').textContent = L('看看本局的卡池和特性，规划一下战术。点确认后开始抽卡。点卡片可以看详情。', 'Check this game\'s card pool and traits and plan ahead. Drawing starts after you confirm. Click a card for its details.');
  }
  /** 显示预览页；canOk：这台设备上还有没确认的玩家 */
  function showPreview(canOk) {
    if (!previewOpen) { previewBody(); previewOpen = true; }
    $('modal-preview').hidden = false;   // 万一被关掉了，再打开
    $('pv-ok').hidden = !canOk;
    const others = state.preview.filter((c) => (role === 'guest' ? c !== myColor : !isHuman(c)));
    $('pv-wait').textContent = !canOk && others.length ? L(`等待其他玩家确认：${others.map((c) => NAME(c)).join('、')}`, `Waiting for: ${others.map((c) => NAME(c)).join(', ')}`) : '';
  }
  function closePreview() {
    previewOpen = false;
    $('modal-preview').hidden = true;
  }
  /** 房主、单机：客人点了确认、掉线、换成电脑代打的座位先确认；再给本机的玩家显示预览 */
  function previewStep() {
    const auto = state.preview.filter((c) => readyQ.has(c) || (isRemote(c) && !remoteWaiting(c)) || (!isHuman(c) && !isRemote(c)));
    if (auto.length) {
      if (!busy) { auto.forEach((c) => readyQ.delete(c)); runAction({ type: 'ready', colors: auto }); }
      return;
    }
    showPreview(state.preview.some((c) => isHuman(c)));
  }
  $('pv-ok').onclick = () => {
    if (!state || state.phase !== 'preview') return;
    $('pv-ok').hidden = true;
    if (role === 'guest') runAction({ type: 'ready', color: myColor });
    else runAction({ type: 'ready', colors: state.preview.filter((c) => isHuman(c)) });
  };

  // ---------- 房主：把提问转给客人，等他回答 ----------
  let askSeq = 0;
  let pendingAsk = null;     // {id, c, q, resolve, t0}
  let queuedAct = null;      // 房主正忙时客人发来的操作：忙完再执行
  let waitingRemote = null;  // 正在等哪个客人操作
  function aiAnswer(q) {
    if (q.kind === 'rollTwo') return AI.chooseRoll(state, q.pair);
    if (q.kind === 'rollWhim') return AI.chooseRoll(state);
    if (q.kind === 'rollWind') return AI.chooseSteps(state);
    return AI.answer(state, q);
  }
  function remoteAsk(c, q) {
    return new Promise((resolve) => {
      const id = ++askSeq;
      pendingAsk = { id, c, q, resolve, t0: Date.now() };
      toSeat(c, { t: 'ask', id, q });
    });
  }
  function settleAsk(v) {
    const pa = pendingAsk;
    if (!pa) return;
    pendingAsk = null;
    pa.resolve(v);
  }

  /** 一排卡，每张下面标价格（点卡就选它） */
  function priceRow(items, pickFn, cls = '') {
    const row = document.createElement('div');
    row.className = 'ask-cards' + (cls ? ' ' + cls : '');
    items.forEach(({ card, value, tag, off, vis }) => {
      const { wrap, d } = cardBox(card, vis);
      const p = document.createElement('p');
      p.className = 'price-tag' + (off ? ' off' : '');
      p.innerHTML = tag;
      wrap.appendChild(p);
      if (off) d.classList.remove('playable');
      else wrap.onclick = () => pickFn(value);
      row.appendChild(wrap);
    });
    return row;
  }
  /** 商店：买卡、卖卡，一次一个动作，直到离开 */
  async function humanStore(q) {
    const coins = q.coins;
    const head = document.createElement('div');
    const keep = (v) => askDone && askDone(v);
    storeView = true;
    const offs = q.offs || q.offers.map(() => 0), vals = q.values || q.prices;
    const disc = (k) => (offs[k] ? `<span class="disc d${offs[k]}">${offs[k] >= 100 ? L('免费', 'FREE') : '−' + offs[k] + '%'}</span> <s>${vals[k]}</s> ` : '');
    const over = (k) => q.prices[k] > Math.max(0, coins);
    const buyRow = priceRow(q.offers.map((c, k) => ({ card: c, value: 'b' + k, tag: disc(k) + L(`买 <b>${q.prices[k]}</b> 金币`, `Buy <b>${q.prices[k]}</b> coin${q.prices[k] === 1 ? '' : 's'}`) + (over(k) && q.credit ? L(' <span class="owe">💳</span>', ' <span class="owe">💳</span>') : ''), off: over(k) && !q.credit })), keep, 'store-shelf');
    offs.forEach((o, k) => { if (o) { const w = buyRow.children[k]; w.classList.add('disc-wrap', 'd' + o); w.dataset.disc = o >= 100 ? L('免费', 'FREE') : '−' + o + '%'; } });
    const h1 = document.createElement('h3'); h1.className = 'ask-sub'; h1.innerHTML = q.offers.length ? L(`货架（你有 🪙 ${coinStr(coins)}，点卡直接买下${q.credit ? '；买不起的用超前消费' : ''}）`, `Shelf (you have 🪙 ${coinStr(coins)}; click a card to buy it${q.credit ? '; 💳 Pay Later covers the rest' : ''})`) : L(`货架空了（你有 🪙 ${coinStr(coins)}）`, `The shelf is empty (you have 🪙 ${coinStr(coins)})`);
    const hand = handFor(q.player);
    const sellRow = priceRow(hand.map(({ card, vis }, k) => ({ card, vis, value: 's' + k, tag: L(`卖 ${q.sell} 金币`, `Sell ${q.sell} coin${q.sell === 1 ? '' : 's'}`) })), keep, 'store-hand');
    const h2 = document.createElement('h3'); h2.className = 'ask-sub'; h2.textContent = hand.length ? L(`你的手牌 ${hand.length} 张（点卡直接卖掉，每张 ${q.sell} 金币）`, `Your hand: ${hand.length} card${hand.length === 1 ? '' : 's'} (click a card to sell it, ${q.sell} coin each)`) : L('你没有手牌可卖', 'You have no cards to sell');
    head.append(h1, buyRow, h2, sellRow);
    if (q.free) freeBanner(q.player, q.free, () => keep('free'));
    const v = await ask({
      title: L(`🛒 ${NAME(q.player)}：${q.src === 'portable' ? '便携卡片商店' : '卡片商店'}`, `🛒 ${NAME(q.player)}: ${q.src === 'portable' ? 'Pocket Card Shop' : 'Card shop'}`),
      text: L('买卡按卡片价值付金币，有的卡打折（−25% / −50% / −75% / 免费）；卖卡每张得 1 金币，可以买卖任意张。离开后没买的卡放回卡池。', 'Buy cards at their value in coins; some are on sale (−25% / −50% / −75% / free). Sell cards for 1 coin each, as many as you like. Unbought cards go back to the pool when you leave.'),
      bodyNode: head,
      cls: 'store-card',
      choices: [...(q.refresh ? [{ label: L('🦊 刷新货架', '🦊 Refresh the shelf'), value: 'refresh' }] : []), { label: L('离开商店', 'Leave the shop'), value: 'leave', cls: 'primary' }],
    });
    hideFreeBanner();
    if (v === 'refresh') return { refresh: true };
    if (v === 'free') return { free: true };
    if (v === 'leave' || v === null) closeKeptStore();
    if (typeof v === 'string' && v[0] === 'b') return { buy: Number(v.slice(1)) };
    if (typeof v === 'string' && v[0] === 's') return { sell: Number(v.slice(1)) };
    return null;
  }
  /** 免费主义横幅：商店里刚买完一张卡时出现在棋盘上方 10 秒，不挡操作；继续买卖、离开或时间到都算不用 */
  let freeTimer = null;
  function freeBanner(color, info, use) {
    const b = $('free-banner');
    b.innerHTML = '';
    const t = document.createElement('span');
    t.innerHTML = L(`🆓 ${NAME(color)}刚买的「${CN(info.card)}」花了 <b>${info.cost}</b> 金币，要用「免费主义」免掉吗？`, `🆓 ${NAME(color)} just paid <b>${info.cost}</b> coin${info.cost === 1 ? '' : 's'} for "${CN(info.card)}". Use Freebie to get them back?`);
    const yes = document.createElement('button'); yes.className = 'primary'; yes.innerHTML = L('使用', 'Use') + KBD('Enter');
    const no = document.createElement('button'); no.className = 'ghost'; no.innerHTML = '×' + KBD('Esc'); no.title = L('不用', 'No');
    const bar = document.createElement('i'); bar.className = 'free-bar';
    yes.onclick = () => { hideFreeBanner(); use(); };
    no.onclick = hideFreeBanner;
    b.append(t, yes, no, bar);
    b.hidden = false;
    requestAnimationFrame(() => requestAnimationFrame(() => { bar.style.transform = 'scaleX(0)'; }));
    clearTimeout(freeTimer);
    freeTimer = setTimeout(hideFreeBanner, 10000);
  }
  function hideFreeBanner() { clearTimeout(freeTimer); const b = $('free-banner'); if (b) b.hidden = true; }
  /** 换局面时：横幅还开着就当点了 × */
  function dropBanner() { const b = $('free-banner'); if (b && !b.hidden) { const x = b.querySelector('button.ghost'); if (x) x.click(); else hideFreeBanner(); } }
  /** 无奈之举：选要丢的牌（至少 1 张），每张回复 per 血 */
  async function humanPickMany(q) {
    for (;;) {
      const chosen = new Set();
      const row = document.createElement('div');
      row.className = 'ask-cards';
      const marks = handFor(q.player);
      q.options.forEach((c, k) => {
        const { wrap, d } = cardBox(c, marks[k] && marks[k].vis);
        wrap.onclick = () => { chosen.has(k) ? chosen.delete(k) : chosen.add(k); d.classList.toggle('picked', chosen.has(k)); };
        row.appendChild(wrap);
      });
      const v = await ask({
        title: L(`${NAME(q.player)}：无奈之举`, `${NAME(q.player)}: Last Resort`),
        text: L(`点击要丢掉的卡（可以多选，至少 1 张），每张回复 ${q.per} 血。`, `Click the cards to discard (one or more); each restores ${q.per} HP.`),
        bodyNode: row, cls: 'market-card',
        choices: [{ label: L('丢掉选中的牌', 'Discard the selected cards'), value: 'ok', cls: 'primary' }],
      });
      if (v === null) return [0];
      if (chosen.size) return [...chosen];
      toast(L('至少选 1 张', 'Pick at least 1 card'));
    }
  }

  async function humanMulligan(color) {
    noteViewer(color);
    const hand = state.hands[color];
    const chosen = new Set();
    const row = document.createElement('div');
    row.className = 'ask-cards';
    hand.forEach((c, k) => {
      const { wrap, d } = cardBox(c);
      wrap.onclick = () => { chosen.has(k) ? chosen.delete(k) : chosen.add(k); d.classList.toggle('picked', chosen.has(k)); };
      row.appendChild(wrap);
    });
    const myGen = gen;
    const v = await ask({
      title: L(`${NAME(color)}：开局换牌`, `${NAME(color)}: mulligan`),
      text: L('点击要换掉的卡（可以多选），它们会放回卡池，再抽同样张数。只有这一次机会。', 'Click the cards to swap (any number): they go back to the pool and you draw as many again. This is your only chance.'),
      bodyNode: row,
      choices: [{ label: L('不换', 'Keep all'), value: 'none' }, { label: L('换掉选中的牌', 'Swap the selected cards'), value: 'swap', cls: 'primary' }],
    });
    if (v === null || myGen !== gen) return;
    runAction({ type: 'mulligan', color, indices: v === 'swap' ? [...chosen] : [] });
  }

  // ======================== 用卡 ========================
  async function useSelected() {
    if (selCard === null || !canHumanPlay()) return;
    const color = E.currentColor(state);
    const idx = selCard;
    const card = state.hands[color][idx];
    const opt = E.cardOptions(state, color, card);
    if (!opt.ok) { toast(L('现在不能用：', 'Can\'t use it now: ') + I18N.msg(opt.reason)); return; }
    const base = { type: 'play', index: idx };
    const title = `${ICON[card]} ${CN(card)}`;
    const cancel = { label: L('取消', 'Cancel'), value: null };
    let a = null;
    switch (opt.target) {
      case 'none': a = base; break;
      case 'value': {
        const v = await ask({ title, text: L('选择下一次掷骰的点数：', 'Choose the value of your next roll:'), choices: [cancel, ...(opt.choices || [1, 2, 3, 4, 5, 6]).map((n) => ({ label: String(n), value: n, cls: 'primary big-num' }))] });
        if (v) a = { ...base, value: v };
        break;
      }
      case 'player': {
        const v = await ask({
          title, text: L('选择目标玩家：', 'Choose a target player:'),
          choices: [cancel, ...opt.choices.map((c) => ({ label: NAME(c) + (c === color ? L('（自己）', ' (you)') : ''), value: c, cls: 'pl', style: { '--pc': B.HEX[c], '--pt': TEXT[c] } }))],
        });
        if (v) a = { ...base, target: v };
        break;
      }
      case 'effect': {
        const v = await ask({
          title, text: card === 'extend' ? L('选择要延长的生效中的卡：', 'Choose an active card to extend:') : L('选择要拿走的生效中的卡：', 'Choose an active card to take:'),
          choices: [cancel, ...state.effects.filter((e) => opt.choices.includes(e.uid)).map((e) => ({ label: EN()
            ? `${ICON[e.card]} ${e.target === 'all' ? 'board-wide' : e.card === 'despair' ? NAME(e.target) + '\'s finish:' : NAME(e.target) + '\'s'} "${CN(e.card)}" (${fxLeft(e)})`
            : `${ICON[e.card]} ${e.target === 'all' ? '全场的' : e.card === 'despair' ? NAME(e.target) + '终点的' : NAME(e.target) + '身上的'}「${CN(e.card)}」（${fxLeft(e)}）`, value: e.uid }))],
        });
        if (v) a = { ...base, effect: v };
        break;
      }
      case 'cell': {
        const what = card === 'gift' ? L('宝箱', 'a chest') : card === 'fake' ? L('假宝箱（别人看来和普通宝箱一样）', 'a fake chest (looks like a normal chest to others)') : L(TRAP_CN(card), 'a ' + TRAP_CN(card));
        const n = await pickCell(opt.choices, L(`${CN(card)}：点击外圈上的一格放置${what}`, `${CN(card)}: click an outer-ring cell to place ${what}`));
        if (n) a = { ...base, cell: n };
        break;
      }
      case 'cell2': {
        const n = await pickCell(opt.choices, L(`${CN(card)}：点击外圈上的一格，险路放在这一格和顺时针的下一格`, `${CN(card)}: click an outer-ring cell; thin ice goes on it and the next cell clockwise`));
        if (n) a = { ...base, cell: n };
        break;
      }
      case 'piece': {
        const p = await pickPiece(opt.choices, L(`${CN(card)}：点击场上的一架飞机`, `${CN(card)}: click a plane on the board`));
        if (p) a = { ...base, target: p.color, plane: p.plane };
        break;
      }
      case 'pieceCell': {
        const p = await pickPiece(opt.choices, L(`${CN(card)}：先点击要传送的飞机`, `${CN(card)}: first click the plane to teleport`));
        if (!p) break;
        const n = await pickCell(opt.cells, L(`${CN(card)}：再点击外圈上的落点`, `${CN(card)}: then click the landing cell on the outer ring`));
        if (n) a = { ...base, target: p.color, plane: p.plane, cell: n };
        break;
      }
      case 'handCard': {
        const hand = state.hands[color];
        const v = await ask({
          title, text: L('点击要变成「遥控骰子」的另一张手牌（原来那张放回卡池）：', 'Click another card in hand to turn into "Remote Dice" (the original goes back to the pool):'),
          cards: opt.choices.filter((k) => k !== idx).map((k) => ({ card: hand[k], value: k + 1 })),
          choices: [cancel],
        });
        if (v) a = { ...base, pick: v - 1 };
        break;
      }
      case 'ownPiece': {
        const what = EN() ? { promote: ' to move to the first lane cell', rampage: ' to rampage this turn', soul: ' to leave its body', spirit: ' to become a ghost for good' }[card] || '' : { promote: '要移到跑道第一格的', rampage: '本回合所向披靡的', soul: '要灵魂出窍的', spirit: '要永久变成灵魂的' }[card] || '';
        const p = await pickPiece(opt.choices.map((i) => ({ color, plane: i })), L(`${CN(card)}：点击${what}自家飞机`, `${CN(card)}: click your plane${what}`));
        if (p) a = { ...base, plane: p.plane };
        break;
      }
      case 'swap': case 'fight': {
        const mine = await pickPiece(opt.choices.map((i) => ({ color, plane: i })), L(`${CN(card)}：先点击自家飞机`, `${CN(card)}: first click your plane`));
        if (!mine) break;
        const foe = await pickPiece(opt.enemies, L(`${CN(card)}：再点击对方的飞机`, `${CN(card)}: then click an enemy plane`));
        if (foe) a = { ...base, plane: mine.plane, target: foe.color, plane2: foe.plane };
        break;
      }
      case 'lane': {
        const v = await ask({
          title, text: L('选择要关闭的终点格：', 'Choose a finish cell to close:'),
          choices: [cancel, ...opt.choices.map((c) => ({ label: L(`${NAME(c)}的终点`, `${NAME(c)}'s finish`), value: c, cls: 'pl', style: { '--pc': B.HEX[c], '--pt': TEXT[c] } }))],
        });
        if (v) a = { ...base, target: v };
        break;
      }
      case 'board': {
        // 为民除害：先点格子，同一格有几样东西再选
        const cells = [...new Set(opt.choices.flatMap((x) => x.cells || [x.cell]))];
        const n = await pickCell(cells, L(`${CN(card)}：点击有陷阱、宝箱或散落金币的一格`, `${CN(card)}: click a cell with a trap, chest or scattered coins`));
        if (!n) break;
        const here = opt.choices.filter((x) => (x.cells || [x.cell]).includes(n));
        const nameOf = (x) => (x.what === 'trap' ? `${TRAP[x.kind] ? TRAP[x.kind][0] : ''} ${TRAP_CN(x.kind)}` : x.what === 'chest' ? L('🎁 宝箱', '🎁 chest') : L('🪙 散落的金币', '🪙 scattered coins'));
        let item = here[0];
        if (here.length > 1) {
          const k = await ask({ title, text: L(`${n} 号格有几样东西，去掉哪一样？`, `Cell ${n} has several things. Remove which?`), choices: [cancel, ...here.map((x, j) => ({ label: nameOf(x), value: j + 1, cls: 'primary' }))] });
          if (!k) break;
          item = here[k - 1];
        }
        a = { ...base, cell: n, what: item.what };
        break;
      }
      case 'handCards': {
        // 焕然一新：选 1~3 张别的手牌换掉
        const hand = handFor(color);
        const chosen = new Set();
        const row = document.createElement('div');
        row.className = 'ask-cards';
        hand.forEach(({ card: c, vis }, k) => {
          if (k === idx) return;
          const { wrap, d } = cardBox(c, vis);
          wrap.onclick = () => {
            if (chosen.has(k)) chosen.delete(k); else if (chosen.size < opt.max) chosen.add(k); else return toast(L(`最多 ${opt.max} 张`, `At most ${opt.max}`));
            d.classList.toggle('picked', chosen.has(k));
          };
          row.appendChild(wrap);
        });
        const v = await ask({ title, text: L(`点击要换掉的手牌（1~${opt.max} 张）。先抽同样张数的新卡，再把它们放回卡池。`, `Click the cards to swap out (1–${opt.max}). You draw the same number of new cards first, then these go back to the pool.`), bodyNode: row, choices: [cancel, { label: L('换掉选中的牌', 'Swap the selected cards'), value: 'ok', cls: 'primary' }] });
        if (v === 'ok' && chosen.size) a = { ...base, picks: [...chosen] };
        else if (v === 'ok') toast(L('至少选 1 张', 'Pick at least 1 card'));
        break;
      }
      case 'enemyPiece': {
        const p = await pickPiece(opt.choices, L(`${CN(card)}：点击要撞回机库的对方飞机`, `${CN(card)}: click the enemy plane to knock back to the hangar`));
        if (p) a = { ...base, target: p.color, plane: p.plane };
        break;
      }
      default:
    }
    if (a) { selCard = null; runAction(a); }
  }

  function startTargeting(t, text) {
    targeting = t;
    $('target-text').textContent = text;
    $('target-bar').hidden = false;
    $('card-detail').hidden = true;
    renderSide();
  }
  function endTargeting(v) {
    if (!targeting) return;
    const t = targeting;
    targeting = null;
    layerPick.innerHTML = '';
    state.players.forEach(({ color }) => pieces[color].forEach((pc) => pc.g.classList.remove('targetable')));
    $('target-bar').hidden = true;
    renderSide();
    t.resolve(v);
  }
  function pickCell(choices, text) {
    return new Promise((resolve) => {
      startTargeting({ kind: 'cell', choices, resolve }, text);
      choices.forEach((n) => {
        const c = B.byId[String(n)];
        const p = el('polygon', { points: pts(c.poly), class: 'pick-cell on' }, layerPick);
        const t = el('title', {}, p); t.textContent = L(`${n} 号格`, `Cell ${n}`);
        p.addEventListener('click', () => endTargeting(n));
      });
    });
  }
  function pickPiece(choices, text) {
    return new Promise((resolve) => {
      startTargeting({ kind: 'piece', choices, resolve }, text);
      choices.forEach(({ color, plane }) => pieces[color][plane].g.classList.add('targetable'));
    });
  }

  // ======================== 选择与预览 ========================
  function movablePlanes() {
    if (state.phase !== 'move') return [];
    return state.legal.map((m) => m.plane);
  }
  function setHighlights() {
    const color = E.currentColor(state);
    const human = isHuman(color);
    const movable = human && !busy && !hostBusy && !targeting && !(role === 'guest' && autoChoice() !== null) ? movablePlanes() : [];
    state.players.forEach(({ color: c }) => pieces[c].forEach((pc, i) => {
      pc.g.classList.toggle('movable', c === color && movable.includes(i));
    }));
    // 触屏没有悬停：直接把每架能走的飞机的落点都标出来
    if (TOUCH()) { clearGhost(); movable.forEach((i, k) => drawMovePreview(color, i, movable.length > 1 ? k : -1)); }
  }
  function clearGhost() { layerHL.querySelectorAll('.ghost-mark').forEach((n) => n.remove()); }

  function onPieceHover(color, i, on) {
    if (TOUCH()) return;
    clearGhost();
    if (!on || busy || targeting || state.phase !== 'move' || color !== E.currentColor(state)) return;
    if (!movablePlanes().includes(i) || !isHuman(color)) return;
    drawMovePreview(color, i);
  }
  /** 画一架飞机走完以后的落点（虚线圈 + 格子编号），会撞到的格子画红圈 */
  function drawMovePreview(color, i, k = -1) {
    let after, events;
    try { ({ state: after, events } = E.applyMove(myView(state, color), i)); } catch (e) { return; }
    const p = after.planes[color][i];
    const id = B.cellIdFor(color, p, i);
    const [x, y] = B.byId[id].c;
    const g = el('g', { class: 'ghost-mark' }, layerHL);
    el('circle', { cx: x, cy: y, r: 22, fill: B.HEX[color], 'fill-opacity': 0.25, stroke: '#1d2433', 'stroke-width': 2.5, 'stroke-dasharray': '4 3' }, g);
    const t = el('text', { x, y: y - 30 - Math.max(k, 0) * 18, 'text-anchor': 'middle', 'font-size': 15, 'font-weight': 700, fill: '#1d2433', stroke: '#fff', 'stroke-width': 4, 'paint-order': 'stroke' }, g);
    // 好几架同时标出来时（触屏）写上是几号机，免得落点相同时分不清
    t.textContent = (k >= 0 ? L(`${i + 1}号`, `#${i + 1}`) : '') + '→ ' + id;
    events.filter((e) => e.type === 'capture' && e.at).forEach((e) => {
      const [cx, cy] = B.byId[String(e.at)].c;
      el('circle', { cx, cy, r: 25, fill: 'none', stroke: '#c0392b', 'stroke-width': 4 }, g);
    });
  }

  function onPieceClick(color, i) {
    if (targeting) {
      if (targeting.kind === 'piece' && targeting.choices.some((c) => c.color === color && c.plane === i)) endTargeting({ color, plane: i });
      return;
    }
    if (busy || state.phase !== 'move' || color !== E.currentColor(state)) return;
    if (!isHuman(color)) return;
    if (!movablePlanes().includes(i)) return;
    runAction({ type: 'move', plane: i });
  }

  /** 所有合法行动结果都一样（比如从机库任选一架起飞）就自动走 */
  function autoChoice() {
    const keys = new Map();
    for (const m of state.legal) {
      const after = E.applyMove(myView(state, E.currentColor(state)), m.plane).state;
      const key = JSON.stringify(state.players.map(({ color: c }) => after.planes[c].slice().sort((a, b) => a - b)));
      if (!keys.has(key)) keys.set(key, m.plane);
    }
    return keys.size === 1 ? [...keys.values()][0] : null;
  }

  /** 效果挂在谁身上：全场效果、终点格效果不是某个玩家 */
  const fxOwner = (e) => (EN()
    ? (e.target === 'all' ? 'The board-wide' : e.card === 'despair' ? `${who(e.target)}'s finish:` : `${who(e.target)}'s`)
    : e.target === 'all' ? '全场的' : e.card === 'despair' ? `${who(e.target)} 终点的` : `${who(e.target)} 身上的`);

  // ======================== 流程 ========================
  /** 逐步执行一个行动：播放事件、遇到提问就问 */
  async function runAction(action, from = null) {
    if (role === 'guest') {
      if (busy || hostBusy) return;
      busy = true;
      selCard = null;
      clearGhost();
      setHighlights();
      renderSide();
      NET.send('host', { t: 'act', a: action });
      return;
    }
    if (busy) { if (from) toSeat(from, { t: 'err', msg: '' }); return; }
    waitingRemote = null;
    busy = true;
    selCard = null;
    clearGhost();
    const myGen = gen;
    setHighlights();
    renderSide();
    let job, r;
    try {
      job = E.start(state, action);
      r = job.step();
    } catch (e) {
      busy = false;
      if (from) toSeat(from, { t: 'err', msg: e.message }); else toast(I18N.msg(e.message));
      next();
      return;
    }
    toGuests({ t: 'busy' });
    for (;;) {
      const evs = job.take();
      state = job.state;
      toGuests({ t: 'evs', evs, state, meta: hostMeta() });
      // 播放/记录出错不能卡死整局：报错后继续往下走
      try { await play(evs); } catch (e) { console.error(e); toast(L('显示出错：', 'Display error: ') + e.message); }
      if (myGen !== gen) return;
      try { logEvents(evs); await layoutPieces(true); renderMarks(); renderSide(); } catch (e) { console.error(e); }
      if (r.done) break;
      let ans;
      try { ans = await answerAsk(r.value); } catch (e) { console.error(e); toast(L('出错：', 'Error: ') + I18N.msg(e.message)); ans = null; }
      if (myGen !== gen) return;
      try { r = job.step(ans); } catch (e) { console.error(e); toast(L('出错：', 'Error: ') + I18N.msg(e.message)); break; }
    }
    busy = false;
    toGuests({ t: 'idle' });
    if (state.phase === 'over') {
      log(L(`🏆 对局结束：${state.ranks.map((c, k) => `第 ${k + 1} 名 ${who(c)}`).join('，')}`, `🏆 Game over: ${state.ranks.map((c, k) => `${k + 1}. ${who(c)}`).join(', ')}`));
      renderSide();
      setHighlights();
      showWin();
      return;
    }
    next();
  }

  const rollD6 = () => 1 + Math.floor((crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32) * 6);
  /** 掷一个骰子：与众不同的玩家是 2~7 */
  const rollDie = (color) => { const [lo, hi] = E.dieRange(state, color); return lo - 1 + Math.floor((crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32) * (hi - lo + 1)) + 1; };
  async function doRoll() {
    if (busy || hostBusy || targeting || !state || (state.phase !== 'start' && state.phase !== 'roll')) return;
    if (role === 'guest') {
      if (E.currentColor(state) !== myColor) return;
      busy = true;
      selCard = null;
      renderSide();
      $('dice').classList.add('rolling');
      NET.send('host', { t: 'act', a: { type: 'roll' } });
      return;
    }
    waitingRemote = null;
    toGuests({ t: 'rolling' });
    busy = true;
    selCard = null;
    const myGen = gen;
    renderSide();
    const color = E.currentColor(state);
    const choice = E.rollChoice(state);
    if (choice === 'wind') {
      // 呼风唤雨：自己定步数
      const max = E.windMax(state, color);
      let n;
      if (max < 1) n = 0;   // 金币付不起 1 步：走 0 步
      else if (isHuman(color)) {
        n = await windAsk(color, max);
        if (myGen !== gen) return;
        if (!n) { busy = false; renderSide(); return; }
      } else if (isRemote(color)) {
        n = await remoteAsk(color, { kind: 'rollWind', player: color, max });
        if (myGen !== gen) return;
        if (!n) { busy = false; toSeat(color, { t: 'err', msg: '' }); toGuests({ t: 'idle' }); renderSide(); return; }
      } else n = isLLM(color) ? await think(color, () => LLM.chooseSteps(state)) : await computerChoice('chooseSteps');
      if (myGen !== gen) return;
      if (max >= 1 && !(Number.isInteger(n) && n >= 1 && n <= max)) n = AI.chooseSteps(state);
      busy = false;
      await runAction({ type: 'roll', steps: n });
      return;
    }
    if (choice === 'two') {
      // 三心二意：掷两个骰子，选一个
      const pair = [rollDie(color), rollDie(color)];
      const dice = $('dice');
      dice.classList.add('rolling');
      const t0 = performance.now();
      while (performance.now() - t0 < 420 * speed) { drawDice(1 + Math.floor(Math.random() * 6)); await new Promise((r) => setTimeout(r, 70)); }
      dice.classList.remove('rolling');
      if (myGen !== gen) return;
      let v;
      if (isHuman(color)) {
        const k = await ask({ title: `${ICON.twoDice} ${CN('twoDice')}`, text: L(`掷出了 ${pair[0]} 和 ${pair[1]}，选一个作为这次的点数：`, `Rolled ${pair[0]} and ${pair[1]}: pick one for this roll:`), choices: pair.map((n, i) => ({ label: String(n), value: i + 1, cls: 'primary big-num' })) });
        v = pair[k ? k - 1 : (pair[1] > pair[0] ? 1 : 0)];
      } else if (isRemote(color)) {
        v = await remoteAsk(color, { kind: 'rollTwo', player: color, pair });
        if (!pair.includes(v)) v = AI.chooseRoll(state, pair);
      } else {
        toast(L(`三心二意：掷出 ${pair[0]} 和 ${pair[1]}`, `Two Minds: rolled ${pair[0]} and ${pair[1]}`));
        await sleep(500);
        v = isLLM(color) ? await think(color, () => LLM.chooseRoll(state, pair)) : await computerChoice('chooseRoll', pair);
        if (!pair.includes(v)) v = AI.chooseRoll(state, pair);
      }
      if (myGen !== gen) return;
      drawDice(v);
      busy = false;
      await runAction({ type: 'roll', value: v, pair });
      return;
    }
    if (choice) {
      // 随心所欲：自己选点数
      let v;
      if (isHuman(color)) {
        v = await ask({ title: `${ICON.whim} ${CN('whim')}`, text: L('选择这次掷骰的点数：', 'Choose the value of this roll:'), choices: E.dieValues(state, color).map((n) => ({ label: String(n), value: n, cls: 'primary big-num' })) });
        if (myGen !== gen) return;
        if (!v) { busy = false; renderSide(); return; }
      } else if (isRemote(color)) {
        v = await remoteAsk(color, { kind: 'rollWhim', player: color });
        if (myGen !== gen) return;
        if (!v) { busy = false; toSeat(color, { t: 'err', msg: '' }); toGuests({ t: 'idle' }); renderSide(); return; }
      } else v = isLLM(color) ? await think(color, () => LLM.chooseRoll(state), () => AI.chooseRoll(state)) : await computerChoice('chooseRoll');
      if (myGen !== gen) return;
      drawDice(v);
      busy = false;
      await runAction({ type: 'roll', value: v });
      return;
    }
    const dice = $('dice');
    dice.classList.add('rolling');
    const v = rollDie(color);
    const t0 = performance.now();
    while (performance.now() - t0 < 520 * speed) {
      drawDice(1 + Math.floor(Math.random() * 6));
      await new Promise((r) => setTimeout(r, 70));
    }
    dice.classList.remove('rolling');
    if (myGen !== gen) return;
    busy = false;
    await runAction({ type: 'roll', value: v });
  }

  // 回合串行执行。提前在动画等待期间计算，重开局后旧结果由 gen 和状态引用隔离。
  let computerWorker = null;
  function computerChoice(method,arg) {
    const snapshot = state, level = difficulty(E.currentColor(snapshot));
    if (localAI(E.currentColor(snapshot)) === AI) return Promise.resolve(AI[method](snapshot,arg));
    const fallback = () => {
      try { return window.FXQ.Strategy.decide(snapshot,method,level,arg,40); }
      catch (err) { console.error(err); return AI[method](snapshot,arg); }
    };
    if (!window.Worker || location.protocol === 'file:') return Promise.resolve(fallback());
    return new Promise(resolve => {
      // 每局最多一个正在计算的任务，新任务先释放过期任务。
      if (computerWorker?.cancel) computerWorker.cancel();
      let worker, timer;
      function stop() {
        clearTimeout(timer);
        worker?.terminate();
        computerWorker = null;
      }
      function fail(err) {
        console.warn('Computer worker',err);
        stop();
        resolve(fallback());
      }
      try {
        worker = computerWorker ||= new Worker('js/strategy-worker.js');
        worker.cancel = () => { stop(); resolve(null); };
        worker.onerror = fail;
        worker.onmessage = e => {
          clearTimeout(timer);
          worker.cancel = worker.onmessage = worker.onerror = null;
          resolve(e.data);
        };
        timer = setTimeout(() => fail('timeout'),1500);
        worker.postMessage({state:snapshot,level,method,arg});
      } catch (err) { fail(err); }
    });
  }

  function next() {
    if (role === 'guest') return clientNext();
    if (flushQueued()) return;
    noteSnap();
    renderSide();
    setHighlights();
    renderMarks();
    const myGen = gen;
    const later = (ms, fn) => setTimeout(() => { if (myGen === gen && !busy) fn(); }, ms * speed);
    if (state.phase === 'over') return;
    if (state.phase === 'preview') return previewStep();
    if (previewOpen) closePreview();
    if (state.phase === 'mulligan') {
      const c = state.mulligan[0];
      if (remoteWaiting(c)) return waitRemote(c);
      if (isHuman(c)) later(60, () => humanMulligan(c));
      else if (isLLM(c)) {
        later(300, async () => {
          const idx = await think(c, () => LLM.mulligan(state, c));
          if (myGen === gen) runAction({ type: 'mulligan', color: c, indices: Array.isArray(idx) ? idx : [] });
        });
      } else later(300, () => runAction({ type: 'mulligan', color: c, indices: localAI(c).mulligan(state, c) }));
      return;
    }
    const human = isHuman(E.currentColor(state));
    if (human) noteViewer(E.currentColor(state));
    if (state.phase === 'start' || state.phase === 'roll') {
      if (remoteWaiting(E.currentColor(state))) return waitRemote(E.currentColor(state));
      if (!human) {
        const c = E.currentColor(state);
        const before = state;
        const card = state.phase === 'start' && !isLLM(c) && E.canPlayCards(state,c) ? computerChoice('chooseCard') : null;
        later(600, async () => {
          let a = null;
          if (state.phase === 'start') {
            if (isLLM(c)) {
              a = await think(c, () => LLM.chooseCard(state));
              if (myGen !== gen) return;
              // 模型选的用法引擎不接受（极少见）：这一步改由电脑决定，免得反复问
              if (a) { try { E.start(state, a).step(); } catch (e) { a = AI.chooseCard(state); } }
            } else a = await card;
          }
          if (myGen !== gen || state !== before) return;
          if (a) runAction(a); else doRoll();
        });
      }
    } else if (state.phase === 'move') {
      const auto = localAI(E.currentColor(state)) !== AI && state.legal.length>1 ? null : autoChoice();
      if (auto !== null) later(human ? 260 : 380, () => runAction({ type: 'move', plane: auto }));
      else if (remoteWaiting(E.currentColor(state))) waitRemote(E.currentColor(state));
      else if (!human) {
        const c = E.currentColor(state);
        const before = state, move = isLLM(c) ? null : computerChoice('chooseMove');
        later(450, async () => {
          let p = isLLM(c) ? await think(c, () => LLM.chooseMove(state)) : await move;
          if (myGen !== gen || state !== before) return;
          if (!state.legal.some((m) => m.plane === p)) p = AI.chooseMove(state);
          runAction({ type: 'move', plane: p });
        });
      }
    }
  }

  // ======================== 聊天与调试命令 ========================
  // 对局记录上面的输入框：普通文字是聊天（局域网里大家都看得见，真AI 也能在对局记录里读到）；
  // 以 / 开头的是命令：/save /read（单机、热座、联机的房主）、/ban（联机的房主）随时能用；
  // 改局面的 /back /effect /clear /clearall /card /discard /tp 要勾“调试模式”（单机，或联机的房主）。
  let snaps = [];            // 调试模式：每次轮到你、掷骰子之前存一份 {turnNo, round, color, state, live, log}
  const debugOn = () => !!(state && state.rules.debug && role !== 'guest' && playMode !== 'hotseat');
  const canBan = () => role === 'host' || debugOn();
  /** 谁在说话：局域网是本机玩家；单机是你；热座是当前（或最近操作的）真人 */
  function chatColor() {
    if (!state) return null;
    if (role) return myColor;
    const cur = E.currentColor(state);
    if (playMode !== 'single' && isHuman(cur)) return cur;
    if (playMode !== 'single' && viewerColor) return viewerColor;
    const h = state.players.find((p) => p.type === 'human');
    return h ? h.color : null;
  }
  function renderChat() {
    const inp = $('chat-input');
    inp.disabled = !state || !inGame;
    const cmds = (debugOn() ? '/back /effect /clear /clearall /card /discard /tp ' : '') + '/save /read' + (canBan() ? ' /ban' : '');
    inp.placeholder = !state ? '' : role === 'guest' ? L('说点什么，按回车发送', 'Say something, press Enter to send')
      : L(`说点什么，或输入命令：${cmds}`, `Say something, or a command: ${cmds}`);
  }
  const sayLine = (c, text) => log(`💬 ${c ? who(c) : L('旁观', 'Spectator')}${L('：', ': ')}${escH(text)}`, 'say');
  /** 调试模式：轮到你、还没出卡掷骰时存一份，/back 回到这里 */
  function noteSnap() {
    if (!debugOn() || state.phase !== 'start' || !isHuman(E.currentColor(state))) return;
    const last = snaps[snaps.length - 1];
    if (last && last.turnNo === state.turnNo) return;
    snaps.push({ turnNo: state.turnNo, round: state.round, color: E.currentColor(state), state: E.clone(state), live: state, log: $('log').innerHTML });
    if (snaps.length > 300) snaps.shift();
  }
  const dbgRounds = (res) => (res.left === null ? L('不按轮数计时', 'not timed') : res.left >= E.FOREVER ? L('一直有效', 'lasts forever') : L(`${res.left} 轮`, `${res.left} round${res.left === 1 ? '' : 's'}`));
  function debugText(res) {
    const tag = (c) => cardTag(c).trim();
    switch (res.cmd) {
      case 'card': return L(`给 ${who(res.color)} ${res.items.map((x) => tag(x.card) + (x.n > 1 ? ` ×${x.n}` : '')).join('、')}${res.over ? '（超过手牌上限，下次得到卡时要弃牌）' : ''}`,
        `gave ${who(res.color)} ${res.items.map((x) => tag(x.card) + (x.n > 1 ? ` ×${x.n}` : '')).join(', ')}${res.over ? ' (over the hand limit: next time a card comes in, discard down)' : ''}`);
      case 'discard': return L(`${who(res.color)} 弃掉 ${res.cards.map(tag).join('、')}`, `${who(res.color)} discarded ${res.cards.map(tag).join(', ')}`);
      case 'effect': {
        const zh = res.card === 'hub' ? '全场' : res.card === 'despair' ? `${who(res.color)} 的终点` : res.plane !== undefined ? planeName(res.color, res.plane) : who(res.color);
        const en = res.card === 'hub' ? 'the whole board' : res.card === 'despair' ? `${who(res.color)}'s finish` : res.plane !== undefined ? planeName(res.color, res.plane) : who(res.color);
        return L(`给${zh}加上${tag(res.card)}效果（${dbgRounds(res)}）`, `gave ${en} the${cardTag(res.card)} effect (${dbgRounds(res)})`);
      }
      case 'clear': case 'clearall': {
        const names = res.cards.map(tag).join(L('、', ', '));
        if (res.cmd === 'clearall') return L(`清除全场效果：${names}`, `cleared every effect: ${names}`);
        return res.map ? L(`清除场地效果：${names}`, `cleared from the map: ${names}`) : L(`清除 ${who(res.color)} 的效果：${names}`, `cleared from ${who(res.color)}: ${names}`);
      }
      case 'tp': {
        const what = res.ghost === 'soul' ? L(`${planeName(res.color, res.plane)}的灵魂`, `${planeName(res.color, res.plane)}'s ghost`) : res.ghost === 'spirit' ? L(`${planeName(res.color, res.plane)}（永久灵魂）`, `${planeName(res.color, res.plane)} (permanent ghost)`) : planeName(res.color, res.plane);
        return L(`${what} 传送到 ${cellTag(B.cellIdFor(res.color, res.to, res.plane))}`, `${what} teleported to ${cellTag(B.cellIdFor(res.color, res.to, res.plane))}`);
      }
      default: return '';
    }
  }
  /** /back n：回到第 n 个“你掷骰子之前”。现在正停在这一回合开头、什么都没做时，这一份不算 */
  function debugBack(n) {
    const untouched = snaps.length && snaps[snaps.length - 1].live === state;
    const list = untouched ? snaps.slice(0, -1) : snaps;
    if (!list.length) throw { zh: '还没有可以回到的回合（轮到你、掷骰子之前才会存档）', en: 'Nothing to go back to yet (a save is made at the start of each of your turns, before you roll)' };
    if (n > list.length) throw { zh: `最多只能回溯 ${list.length} 回合`, en: `You can go back at most ${list.length} turn${list.length === 1 ? '' : 's'}` };
    const k = list.length - n, snap = list[k];
    snaps.length = k + 1;
    haltFlow();
    // 座位现在是谁在下不跟着回溯（有人退出、回来、被踢出）
    const now = Object.fromEntries(state.players.map((p) => [p.color, p.type]));
    state = E.clone(snap.state);
    state.players.forEach((p) => { p.type = now[p.color]; });
    snap.live = state;
    lastDice = null;
    $('log').innerHTML = snap.log;
    clearGhost();
    createPieces();
    renderMarks();
    return snap;
  }
  /** 停下正在进行的一切（动画、提问、计算、等人），准备换一个局面 */
  function haltFlow() {
    gen++;
    busy = false;
    selCard = null;
    waitingRemote = null;
    queuedAct = null;
    readyQ.clear();
    if (pendingAsk) settleAsk(null);
    if (targeting) endTargeting(null);
    storeView = false;
    storeGains = null;
    closeAsk();
    dropBanner();
    closePreview();
    $('modal-ask').hidden = true;
    closeModal('modal-win');
    winHeld = false;
    if (thinkStop) thinkStop();
    thinking = null;
    if (computerWorker && computerWorker.cancel) computerWorker.cancel();
    $('dice').classList.remove('rolling');
  }

  // ---------- /save、/read：存在这个浏览器里 ----------
  const SAVE_KEY = 'fxq.save.';
  const MAX_SAVES = 20;
  /** 全部存档，新的在前 */
  function allSaves() {
    const out = [];
    try {
      for (let k = 0; k < localStorage.length; k++) {
        const key = localStorage.key(k);
        if (!key.startsWith(SAVE_KEY)) continue;
        try { const s = JSON.parse(localStorage.getItem(key)); if (s && s.state && Array.isArray(s.state.players)) out.push({ ...s, name: key.slice(SAVE_KEY.length) }); } catch (e) { /* 坏掉的不算 */ }
      }
    } catch (e) { /* 浏览器不给存 */ }
    return out.sort((a, b) => b.at - a.at);
  }
  const saveName = (v) => String(v || '').replace(/[<>&"'`]/g, '').trim().slice(0, 20);
  function saveGame(name) {
    const saves = allSaves();
    if (saves.length >= MAX_SAVES && !saves.some((s) => s.name === name)) throw { zh: `已经有 ${MAX_SAVES} 份存档，用已有的名字覆盖：${saves.map((s) => s.name).join('、')}`, en: `There are already ${MAX_SAVES} saves; overwrite one of these names: ${saves.map((s) => s.name).join(', ')}` };
    const pids = { ...awaySeat };
    Object.entries(seatOf).forEach(([c, pid]) => { pids[pid] = c; });
    const s = {
      v: E.VERSION, at: Date.now(), round: state.round, me: chatColor(), rid: room.id, pids, names: { ...gameNames }, state, dice: lastDice, llm: LLM.exportSeats(),
      log: [...$('log').children].slice(0, 400).map((li) => li.outerHTML).join(''),
    };
    try { localStorage.setItem(SAVE_KEY + name, JSON.stringify(s)); } catch (e) { throw { zh: '浏览器存不下（空间满了，或者不允许存储）', en: 'The browser can\'t store it (storage is full or blocked)' }; }
    log(L(`💾 已存档“${escH(name)}”（第 ${s.round} 轮），存在这个浏览器里。用 <span class="cmd">/read ${escH(name)}</span> 读回来`, `💾 Saved as "${escH(name)}" (round ${s.round}) in this browser. Load it with <span class="cmd">/read ${escH(name)}</span>`), 'dbg');
  }
  /** 读档时谁坐哪个座位。联机：先按原来的人，再按名字，剩下的人补空座位，再不够就接手电脑的座位 */
  function readSeats(s, players) {
    const type = Object.fromEntries(players.map((p) => [p.color, p.type]));
    const names = { ...s.names };
    if (!role) {
      if (playMode === 'single') { const me = type[s.me] ? s.me : players[0].color; players.forEach((p) => { if (p.type === 'human' && p.color !== me) p.type = 'ai'; if (p.color === me) p.type = 'human'; }); }
      return { names, my: null, seat: {}, away: {} };
    }
    const got = {};   // pid -> 颜色
    const free = (c) => type[c] && !Object.values(got).includes(c);
    const give = (pick) => room.members.forEach((m) => { if (got[m.pid]) return; const c = pick(m); if (c && free(c)) got[m.pid] = c; });
    if (s.rid === room.id) give((m) => (m.host ? s.me : s.pids[m.pid]));
    give((m) => E.ORDER.find((c) => type[c] === 'human' && names[c] === m.name && free(c)));
    give((m) => (m.host ? s.me : null));
    give(() => E.ORDER.find((c) => type[c] === 'human' && free(c)));
    give(() => E.ORDER.find((c) => type[c] === 'ai' && free(c) && !E.isOut(s.state, c)));
    if (room.members.some((m) => !got[m.pid])) throw { zh: `这份存档只有 ${players.length} 个座位，房间里的人坐不下`, en: `This save has only ${players.length} seats, not enough for everyone in the room` };
    players.forEach((p) => { if (p.type === 'human') p.type = 'ai'; });
    const seat = {}, away = {};
    let my = null;
    room.members.forEach((m) => {
      const c = got[m.pid], p = players.find((x) => x.color === c);
      names[c] = m.name;
      if (m.left) { away[m.pid] = c; p.type = 'ai'; return; }
      p.type = 'human';
      if (m.host) my = c; else seat[c] = m.pid;
    });
    return { names, my, seat, away };
  }
  function readGame(name) {
    const saves = allSaves();
    if (!saves.length) throw { zh: '还没有存档，先用 /save 存一份', en: 'No saves yet; make one with /save' };
    const s = name ? saves.find((x) => x.name === name) : saves[0];
    if (!s) throw { zh: `没有叫“${name}”的存档。现有：${saves.map((x) => x.name).join('、')}`, en: `No save named "${name}". Saves: ${saves.map((x) => x.name).join(', ')}` };
    const st = E.clone(s.state);
    const seats = readSeats(s, st.players);
    // 存档里的真AI：这台设备上还能用的接着下，不能用的换成电脑
    const c0 = LLM.getCfg();
    const lost = [];
    const llm = (s.llm || []).filter((x) => {
      const p = st.players.find((q) => q.color === x.color);
      if (!p || p.type !== 'llm') return false;
      if (c0.models.some((m) => m.id === x.model) && (c0.key || (LLM.isLocal && LLM.isLocal(x.model)))) return true;
      lost.push(x.color);
      return false;
    });
    st.players.forEach((p) => { if (p.type === 'llm' && !llm.some((x) => x.color === p.color)) p.type = 'ai'; });
    st.levels = { ...Object.fromEntries(st.players.map((p) => [p.color, 'normal'])), ...st.levels };
    if (playMode === 'hotseat') { st.rules.hidden = false; st.rules.debug = false; }
    haltFlow();
    queued = [];
    state = st;
    gameNames = seats.names;
    seatOf = seats.seat;
    awaySeat = seats.away;
    myColor = seats.my;
    LLM.restoreSeats(llm);
    viewerColor = null;
    const h = st.players.find((p) => p.type === 'human');
    noteViewer(myColor || (h ? h.color : null));
    snaps = [];
    lastDice = s.dice === undefined ? null : s.dice;
    $('log').innerHTML = s.log || '';
    logSeq = Math.max(logSeq, ...[...$('log').children].map((li) => Number(li.dataset.seq) || 0));
    clearGhost();
    createPieces();
    renderMarks();
    renderChat();
    const when = new Date(s.at).toLocaleString(EN() ? 'en' : 'zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
    log(L(`📂 已读取存档“${escH(s.name)}”（${when} 存的，第 ${s.round} 轮）${s.v !== E.VERSION ? `。存档来自 v${escH(s.v)}，规则可能有变化` : ''}`, `📂 Loaded "${escH(s.name)}" (saved ${when}, round ${s.round})${s.v !== E.VERSION ? `. It was made in v${escH(s.v)}; rules may have changed` : ''}`), 'dbg');
    if (lost.length) log(L(`${lost.map(who).join('、')} 原来的真AI 现在用不了，换成普通电脑`, `The Real AI of ${lost.map(who).join(', ')} isn't available now; a Normal computer plays instead`), 'sys');
    if (role === 'host') {
      tellGuests(`📂 房主读取了存档，回到第 ${s.round} 轮`, `📂 The host loaded a save: back to round ${s.round}`);
      syncAll();
    }
    next();
  }

  // ---------- /ban：踢出玩家 ----------
  let queued = [];           // 正在结算时输入的 /ban、/save：这一步结束后再做
  /** 做完排队的命令；开始了一个新行动就返回 true */
  function flushQueued() {
    if (busy || !state || !inGame) return false;
    for (const q of queued.filter((x) => x.save)) { try { saveGame(q.save); } catch (err) { cmdFail(`💾 ${escH(q.save)}`, err); } }
    queued = queued.filter((x) => x.ban && !E.isOut(state, x.ban) && playerOf(x.ban).type === 'ai');
    if (!queued.length || !['start', 'roll', 'move'].includes(state.phase)) return false;
    const c = queued.shift().ban;
    if (targeting) endTargeting(null);
    closeAsk();
    runAction({ type: 'ban', color: c });
    return true;
  }
  function banPlayer(arg) {
    const c = E.colorOf(arg);
    if (!c) throw { zh: arg ? `“${arg}”不是颜色，写 r、b、y、g` : '要写颜色：/ban r、b、y、g', en: arg ? `"${arg}" is not a color; use r, b, y or g` : 'Give a color: /ban r, b, y or g' };
    const p = playerOf(c);
    if (!p) throw { zh: '这个颜色没有参加对局', en: 'That color is not in this game' };
    if (state.phase === 'over') throw { zh: '对局已经结束了', en: 'The game is over' };
    if (role ? c === myColor : p.type === 'human') throw { zh: '不能踢自己', en: 'You can\'t remove yourself' };
    const away = Object.keys(awaySeat).find((pid) => awaySeat[pid] === c);
    const pid = seatOf[c] || away;
    if (p.type !== 'ai' || pid) {
      // 真人、真AI、外部玩家：换成电脑；退出了还没回来的人：不能再回来
      const wasLLM = p.type === 'llm';
      p.type = 'ai';
      state.levels = { ...state.levels, [c]: (state.levels || {})[c] || 'normal' };
      if (wasLLM) { LLM.dropSeat(c); if (thinking === c && thinkStop) thinkStop(); }
      delete seatOf[c];
      if (away) delete awaySeat[away];
      if (pid) NET.kick(pid).catch((e) => log(L('踢人没成功：', 'Couldn\'t remove them: ') + escH(netErr(e)), 'bad'));
      log(L(`🚫 ${who(c)} 被房主踢出，由电脑代打`, `🚫 The host removed ${who(c)}; the computer plays for them`), 'sys');
      if (role === 'host') tellGuests(`🚫 ${NAME(c)} 被房主踢出，由电脑代打`, `🚫 The host removed ${NAME(c)}; the computer plays for them`);
      seatToComputer(c);
      return;
    }
    if (E.isOut(state, c)) throw { zh: '这名玩家已经不在对局里了', en: 'That player is already out' };
    if (!queued.some((x) => x.ban === c)) queued.push({ ban: c });
    if (busy || !flushQueued()) log(L(`🚫 ${who(c)} 会在这一步结束后被淘汰`, `🚫 ${who(c)} will be eliminated when this step ends`), 'dbg');
  }
  /** 一个座位换成电脑以后：没答的问题、没做的操作由电脑接着来 */
  function seatToComputer(c) {
    if (queuedAct && queuedAct.c === c) queuedAct = null;
    if (pendingAsk && pendingAsk.c === c) settleAsk(aiAnswer(pendingAsk.q));
    if (role === 'host') toGuests({ t: 'meta', meta: hostMeta() });
    if (waitingRemote === c && !busy) { waitingRemote = null; next(); } else renderSide();
  }

  function cmdFail(echo, err) {
    if (!err.zh) { console.error(err); err = { zh: err.message, en: err.message }; }
    log(`${echo}${L('：', ': ')}${escH(L(err.zh, err.en))}`, 'bad');
    toast(L(err.zh, err.en));
    return false;
  }
  function runCommand(text) {
    const me = chatColor();
    const echo = `🛠 <span class="cmd">${escH(text)}</span>`;
    if (role === 'guest') return cmdFail(echo, { zh: '只有房主能用命令', en: 'Only the host can use commands' });
    const own = /^[/／]\s*(save|read|ban)(?:\s+(.*))?$/i.exec(text);
    if (own) {
      const cmd = own[1].toLowerCase(), arg = (own[2] || '').trim();
      try {
        if (cmd === 'save') {
          const name = saveName(arg) || '1';
          if (busy) { queued.push({ save: name }); log(`${echo}${L('：这一步结束后存档', ': it will be saved when this step ends')}`, 'dbg'); } else saveGame(name);
        } else if (cmd === 'read') readGame(saveName(arg));
        else if (!canBan()) throw { zh: '/ban 只有联机的房主能用（单机要开调试模式）', en: '/ban is for the host of a room (or Debug Mode in single player)' };
        else banPlayer(arg);
      } catch (err) { return cmdFail(echo, err); }
      return true;
    }
    if (!debugOn()) {
      return cmdFail(echo, { zh: `调试模式没开，现在只能用 /save、/read${canBan() ? '、/ban' : ''}。别的命令要在开局时的“规则选择”里勾“调试模式”`, en: `Debug Mode is off: only /save, /read${canBan() ? ', /ban' : ''} work. For the others, tick "Debug Mode" in Rule options before starting` });
    }
    let r;
    try {
      r = E.debugCmd(state, text, me);
      if (r.res.cmd !== 'back' && (busy || targeting)) throw { zh: '正在结算，等这一步结束再输入（/back 随时能用）', en: 'Something is resolving; wait for it to finish (/back works any time)' };
    } catch (err) { return cmdFail(echo, err); }
    if (role === 'host') tellGuests(`🛠 房主用了命令 ${text}`, `🛠 The host used ${text}`);
    if (r.res.cmd === 'back') {
      let snap;
      try { snap = debugBack(r.res.n); } catch (err) { return cmdFail(echo, err); }
      log(`⏪ ${L(`回溯 ${r.res.n} 回合：回到第 ${snap.round} 轮 ${who(snap.color)} 掷骰子之前`, `Went back ${r.res.n} turn${r.res.n === 1 ? '' : 's'}: round ${snap.round}, before ${who(snap.color)} rolls`)}`, 'dbg');
      if (role === 'host') syncAll();
      next();
      return true;
    }
    const prev = state;
    state = r.state;
    selCard = null;
    log(`${echo}${L('：', ': ')}${debugText(r.res)}`, 'dbg');
    // 你这回合还没出卡、掷骰：命令算准备工作，存档跟着更新，/back 回到这里时命令的结果还在
    const last = snaps[snaps.length - 1];
    if (last && last.live === prev && state.phase === 'start' && last.turnNo === state.turnNo) Object.assign(last, { state: E.clone(state), live: state, log: $('log').innerHTML });
    layoutPieces(false);
    syncGhosts();
    if (role === 'host') syncAll();
    if (r.res.settle) runAction({ type: 'settle' });   // 绝望时刻清掉了：停在终点格上的飞机到达终点
    else next();
    return true;
  }
  $('chat').addEventListener('submit', (ev) => {
    ev.preventDefault();
    const inp = $('chat-input');
    const text = inp.value.trim().slice(0, 200);
    if (!text || !state) return;
    if (/^[/／]/.test(text)) { if (runCommand(text)) inp.value = ''; return; }
    inp.value = '';
    const c = chatColor();
    if (role === 'guest') { NET.send('host', { t: 'chat', text }); return; }   // 房主转给大家（也发回来），收到再显示
    sayLine(c, text);
    toGuests({ t: 'chat', c, text });
  });
  $('chat-input').addEventListener('input', (ev) => ev.target.classList.toggle('cmd-mode', /^[/／]/.test(ev.target.value)));
  $('chat-input').addEventListener('keydown', (ev) => { if (ev.key === 'Escape') ev.target.blur(); });
  renderChat();

  function startGame() {
    inGame = true;
    gen++;
    busy = false;
    selCard = null;
    if (targeting) endTargeting(null);
    closeAsk();
    speed = setup.speed;
    gameNames = {};
    seatOf = {};
    awaySeat = {};
    queued = [];
    myColor = null;
    if (playMode === 'lan') {
      // 玩家座位用房间成员的名字；房主自己那个座位是本机，其余由客人操作
      E.ORDER.forEach((c) => {
        if (setup.seats[c] !== 'human') return;
        const m = room.members.find((x) => x.pid === assign[c]);
        if (m) gameNames[c] = m.name;
        if (assign[c] === room.pid) myColor = c; else seatOf[c] = assign[c];
      });
    } else E.ORDER.forEach((c) => { const n = cleanName(savedNames[c]); if (n) gameNames[c] = n; });
    const players = E.ORDER.filter((c) => setup.seats[c] !== 'off').map((c) => ({ color: c, type: setup.seats[c], name: NAME(c) }));
    LLM.startGame(players.filter((p) => p.type === 'llm').map((p) => ({ color: p.color, model: setup.llmModel[p.color], ctx: (LLM.getCfg().models.find((m) => m.id === setup.llmModel[p.color]) || {}).ctx || 0 })));
    thinking = null;
    viewerColor = null;
    state = E.createGame({ players, mode: setup.mode, hidden: playMode === 'hotseat' ? false : setup.hidden, twoLaps: setup.twoLaps, traits: setup.traits && setup.mode !== 'faf', ban: setup.ban, sketch: setup.sketch, fullText: setup.fullText, debug: playMode !== 'hotseat' && setup.debug, preview: true, map: setup.map, field: ensureField() });
    setupField = null;   // 下一局重新摆
    state.levels = { ...setup.levels };
    // 大师电脑每局随机一种性格（含常规打法），不公开；其余难度不带偏好
    const styles = Object.keys(window.FXQ.Strategy.STYLES);
    state.styles = Object.fromEntries(players.filter((p) => p.type === 'ai' && setup.levels[p.color] === 'master')
      .map((p) => [p.color, styles[Math.floor(Math.random() * styles.length)]]));
    noteViewer(players.find((p) => p.type === 'human') ? players.find((p) => p.type === 'human').color : null);
    lastDice = null;
    $('log').innerHTML = '';
    snaps = [];
    renderChat();
    clearGhost();
    createPieces();
    renderMarks();
    logIntro();
    if (role === 'host') Object.values(seatOf).forEach((pid) => sendSync(pid, true));
    next();
  }

  /** 开局的说明（客人也用：从对局状态里读规则） */
  function logIntro() {
    const players = state.players;
    const first = E.currentColor(state);
    const mode = state.rules.hp ? 'faf' : 'classic';
    const hidden = state.rules.hidden, twoLaps = state.rules.twoLaps;
    const llmLine = (p) => (role === 'guest' ? seatModel(p.color) : setup.llmModel[p.color]);
    if (EN()) {
      log(`${mode === 'classic' ? 'Classic' : 'FAF mode'}${hidden ? ' · Hidden Cards' : ''}${twoLaps ? ' · Plane 4 Runs Two Laps' : ''}${state.rules.traits ? ' · Trait Cards' : ''}${state.rules.ban ? ' · Random Card Bans' : ''}${state.rules.debug ? ' · Debug Mode' : ''}${state.map ? ` · Map "${escH(mapName(state.map))}"` : ''}. New game: ${players.map((p) => who(p.color)).join(', ')}. A roll-off after the mulligans sets the turn order. `
        + (mode === 'classic'
          ? `Everyone starts with 3 cards (one mulligan) and 2 coins; ${state.chests.length} chests on the board; the Card Exchange opens every 10 rounds.`
          : `Everyone starts with 3 cards (one mulligan) + 2 basic cards, ${E.HP_START} HP and 2 coins; 2 chests and 2 basic-card depots on the board.`)
        + (hidden ? ' Cards from the start, chests, finishing and rewards are hidden from others (🔒); all other gained cards are public (👁).' : ''), 'sys');
      players.filter((p) => p.type === 'llm').forEach((p) => log(`🤖 ${who(p.color)} is played by a Real AI: ${escH(llmLine(p))}`, 'sys'));
    } else {
    log(`${mode === 'classic' ? '经典飞行棋' : 'FAF 模式'}${hidden ? ' · 卡片隐藏' : ''}${twoLaps ? ' · 4号机跑两圈' : ''}${state.rules.traits ? ' · 特性卡' : ''}${state.rules.ban ? ' · 卡片随机 Ban' : ''}${state.rules.debug ? ' · 调试模式' : ''}${state.map ? ` · 地图「${escH(state.map.name)}」` : ''}。新对局：${players.map((p) => who(p.color)).join('、')}。换完牌后拼点决定回合顺序。`
      + (mode === 'classic'
        ? `每人 3 张卡（可以换）、2 金币；场上 ${state.chests.length} 个宝箱；每 10 轮开一次卡片交易所。`
        : `每人 3 张卡（可以换）+ 2 张基础卡，血量 ${E.HP_START}、2 金币；场上 ${state.chests.length} 个宝箱、2 个基础卡补给点。`)
      + (hidden ? '开局、宝箱、到达终点、补偿得到的卡别人看不见（🔒），其余得到的卡公开（👁）。' : ''), 'sys');
    players.filter((p) => p.type === 'llm').forEach((p) => log(`🤖 ${who(p.color)} 由真AI 控制：${escH(llmLine(p))}`, 'sys'));
    }
    if (state.rules.debug && role !== 'guest') log(L('🛠 调试模式：在对局记录上面的输入框里输命令。/back (回合数) 回到你掷骰子之前；/effect (颜色或飞机) [卡片] (轮数) 加效果；/clear (颜色) [第几个或卡片,……] 清除效果；/clearall 清除全场效果；/card (颜色) [卡片] (张数) and …… 给卡；/discard (颜色) [第几张,……|all] 弃牌；/tp [飞机] [格子] 传送。卡片写编号（7、B5），颜色写 r/b/y/g（不写就是你自己），飞机写 r1~g4，灵魂出窍的灵魂加 s（r1s）。',
      '🛠 Debug Mode: type commands in the box above the game log. /back (turns) goes back to before you roll; /effect (color or plane) [card] (rounds) adds an effect; /clear (color) [position or card,…] removes effects; /clearall removes them all; /card (color) [card] (count) and … gives cards; /discard (color) [position,…|all] discards; /tp [plane] [cell] teleports. Cards are ids (7, B5); colors are r/b/y/g (leave it out for yourself); planes are r1–g4, add s for a Soul Projection ghost (r1s).'), 'dbg');
    if (role) log(L(`🌐 ${netKind === 'net' ? '互联网' : '局域网'}对局：${players.filter((p) => seatKind(p.color) === 'human' || seatKind(p.color) === 'me').map((p) => who(p.color)).join('、')}。你是 ${who(myColor)}。`, `🌐 ${netKind === 'net' ? 'Online' : 'LAN'} game: ${players.filter((p) => seatKind(p.color) === 'human' || seatKind(p.color) === 'me').map((p) => who(p.color)).join(', ')}. You are ${who(myColor)}.`), 'sys');
  }

  // ======================== 弹窗 ========================
  function openModal(id) { $(id).hidden = false; }
  function closeModal(id) { $(id).hidden = true; }

  // ---------- 游戏界面以外的窗口（规则、卡片、主菜单、上报问题……）开着时，游戏里的弹窗先不出来，关掉后再显示 ----------
  // 游戏照常进行：出牌展示、获得卡片、提示条直接跳过；要你回答的提问和结算窗口先藏着，窗口关了再弹出来
  function covered() {
    return ['modal-rules', 'modal-cards', 'modal-card', 'modal-menu', 'modal-rooms', 'modal-setup', 'modal-llm', 'modal-maps', 'modal-report', 'modal-confirm']
      .some((id) => { const m = document.getElementById(id); return m && !m.hidden; });
  }
  let askHeld = false, winHeld = false;
  function showAskModal() {
    if (covered()) { askHeld = true; $('modal-ask').hidden = true; return; }
    askHeld = false;
    $('modal-ask').hidden = false;
  }
  function popWin() {
    if (covered()) { winHeld = true; return; }
    winHeld = false;
    openModal('modal-win');
  }
  function syncCover() {
    if (covered()) {
      if (!$('modal-ask').hidden) { $('modal-ask').hidden = true; askHeld = true; }
      if (!$('modal-win').hidden) { $('modal-win').hidden = true; winHeld = true; }
      if (!$('modal-rolloff').hidden) { $('modal-rolloff').hidden = true; rollHeld = true; }
      return;
    }
    if (rollHeld) { rollHeld = false; if (rollOpen) $('modal-rolloff').hidden = false; }
    if (askHeld) { askHeld = false; if (askDone || storeView) $('modal-ask').hidden = false; }
    if (winHeld) { winHeld = false; if (inGame && state && state.phase === 'over') openModal('modal-win'); }
  }
  {
    const obs = new MutationObserver(syncCover);
    ['modal-rules', 'modal-cards', 'modal-card', 'modal-menu', 'modal-rooms', 'modal-setup', 'modal-llm', 'modal-maps', 'modal-report', 'modal-confirm']
      .forEach((id) => { const m = document.getElementById(id); if (m) obs.observe(m, { attributes: true, attributeFilter: ['hidden'] }); });
  }

  /** 游戏中的确认（返回主菜单）：用单独的窗口，不会被游戏里的提问顶掉 */
  function confirmBox(title, text, yes, no) {
    return new Promise((resolve) => {
      $('confirm-title').textContent = title;
      $('confirm-text').textContent = text;
      $('confirm-yes').textContent = yes;
      $('confirm-no').textContent = no;
      $('confirm-no').hidden = !no;
      const done = (v) => { $('modal-confirm').hidden = true; $('confirm-yes').onclick = null; $('confirm-no').onclick = null; resolve(v); };
      $('confirm-yes').onclick = () => done(true);
      $('confirm-no').onclick = () => done(false);
      $('modal-confirm').hidden = false;
    });
  }

  // ---------- 上报问题：只在本机打开时能用，存到 game/reports/ ----------
  const LOCAL_PAGE = /^(localhost|127\.|\[::1\]$|::1$)/.test(location.hostname);
  let reportImgs = [];
  if (LOCAL_PAGE) { $('btn-report').hidden = false; $('menu-report').hidden = false; }
  function openReport() {
    const st = $('report-status');
    st.textContent = '';
    st.className = 'small';
    $('report-note').textContent = inGame && state ? L('会自动附上当前对局状态和最近的对局记录', 'The current game state and recent log are attached automatically') : '';
    openModal('modal-report');
    $('report-text').focus();
  }
  $('btn-report').onclick = openReport;
  $('menu-report').onclick = openReport;
  function renderReportThumbs() {
    const box = $('report-thumbs');
    box.innerHTML = '';
    reportImgs.forEach((u, k) => {
      const fig = document.createElement('figure');
      const img = document.createElement('img');
      img.src = u;
      const x = document.createElement('button');
      x.textContent = '×';
      x.title = L('去掉这张', 'Remove');
      x.onclick = () => { reportImgs.splice(k, 1); renderReportThumbs(); };
      fig.append(img, x);
      box.appendChild(fig);
    });
  }
  function addReportImage(file) {
    if (!file || !/^image\//.test(file.type) || reportImgs.length >= 10) return;
    const r = new FileReader();
    r.onload = () => { if (reportImgs.length < 10) { reportImgs.push(r.result); renderReportThumbs(); } };
    r.readAsDataURL(file);
  }
  $('report-files').addEventListener('change', (e) => { [...e.target.files].forEach(addReportImage); e.target.value = ''; });
  $('modal-report').addEventListener('paste', (e) => {
    const items = [...((e.clipboardData && e.clipboardData.items) || [])].filter((i) => i.kind === 'file');
    if (!items.length) return;
    e.preventDefault();
    items.forEach((i) => addReportImage(i.getAsFile()));
  });
  $('report-cancel').onclick = () => closeModal('modal-report');
  $('report-send').onclick = async () => {
    const text = $('report-text').value.trim();
    const st = $('report-status');
    if (!text && !reportImgs.length) { st.className = 'small err'; st.textContent = L('写一下问题描述，或者附上图片', 'Describe the problem or attach a picture'); return; }
    $('report-send').disabled = true;
    st.className = 'small';
    st.textContent = L('提交中…', 'Sending…');
    const playing = inGame && state;
    const where = playing
      ? `${playMode}${role ? ' / ' + role : ''} · ${state.rules.mode}${state.rules.hidden ? ' · 卡片隐藏' : ''} · 第 ${state.round} 轮 · ${NAME(E.currentColor(state))}回合 · phase ${state.phase}`
      : '主菜单';
    const body = { text, images: reportImgs, version: E.VERSION, where, state: playing ? state : null, log: playing ? $('log').innerText.slice(-20000) : '' };
    try {
      const r = await fetch('/api/report', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-fxq': '1' }, body: JSON.stringify(body) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || 'HTTP ' + r.status);
      st.className = 'small ok';
      st.textContent = L(`已提交（${j.id}），谢谢！`, `Sent (${j.id}). Thanks!`);
      $('report-text').value = '';
      reportImgs = [];
      renderReportThumbs();
      setTimeout(() => { if (st.classList.contains('ok')) closeModal('modal-report'); }, 1200);
    } catch (e) {
      st.className = 'small err';
      st.textContent = L('提交失败：', 'Failed: ') + e.message + L('（要用“启动游戏.bat”在这台电脑上打开游戏才能上报）', ' (open the game with 启动游戏.bat on this computer to report)');
    } finally {
      $('report-send').disabled = false;
    }
  };
  document.querySelectorAll('.modal').forEach((m) => {
    if (['modal-ask', 'modal-menu', 'modal-rooms', 'modal-setup', 'modal-report', 'modal-confirm', 'modal-rolloff', 'modal-preview'].includes(m.id)) return;   // 提问、主菜单、房间、设置、上报、确认、开局预览：必须点按钮
    m.addEventListener('click', (e) => { if (e.target === m || e.target.hasAttribute('data-close')) m.hidden = true; });
  });

  /** 座位选了“真AI”时显示模型下拉框（只列测试通过的模型） */
  function fillModelSelect(row, c) {
    const sel = row.querySelector('.llm-model');
    const models = LLM.getCfg().models;
    sel.hidden = setup.seats[c] !== 'llm';
    if (!models.some((m) => m.id === setup.llmModel[c])) setup.llmModel[c] = models.length ? models[0].id : '';
    sel.innerHTML = models.length
      ? models.map((m) => `<option value="${escH(m.id)}"${m.id === setup.llmModel[c] ? ' selected' : ''}>${escH(LLM.shortName(m.id))}</option>`).join('')
      : `<option value="">${L('先点“真AI 设置”测试一个模型', 'Test a model in "Real AI settings" first')}</option>`;
  }
  const refreshModelSelects = () => document.querySelectorAll('#setup-rows .setup-row').forEach((row, k) => fillModelSelect(row, E.ORDER[k]));

  // ---- 地图：准备阶段的预览、切换、导入 ----
  const Maps = window.FXQ.Maps;
  let setupField = null;     // 这一局棋盘上已经摆好的宝箱、商店等，开局时原样用
  /** 换了地图、模式，或上一局开始以后，重新摆一次；否则一直是同一份 */
  function ensureField() {
    const mode = setup.mode === 'faf' ? 'faf' : 'classic', id = setup.map ? setup.map.id : '';
    if (!setupField || setupField.map !== id || setupField.mode !== mode) setupField = E.rollField(setup.map, mode);
    return setupField;
  }
  const mapName = (m) => (m ? L(...Maps.label(m)) : L('经典地图', 'Classic map'));
  /** 模拟结果的标签：只看 4 人局 */
  function fairTag(m) {
    if (!m) return '';
    const f = m.fair && m.fair[4], v = f ? Maps.verdict(f.rates, f.games, 4) : 'few';
    return v === 'fair' ? `<span class="map-tag ok">${L('模拟结果：公平', 'Simulated: fair')}</span>` : v === 'unfair' ? `<span class="map-tag bad">${L('模拟结果：不平衡', 'Simulated: unbalanced')}</span>` : `<span class="map-tag">${L('没有充分模拟过', 'Not fully simulated')}</span>`;
  }
  const mapFacts = (m) => { const c = E.compileMap(m); return L(`外圈 ${c.ring} 格 · 跑道 ${c.lane} 格 · 到终点 ${c.entry + 1 + c.lane} 步`, `${c.ring}-cell ring · ${c.lane}-cell lanes · ${c.entry + 1 + c.lane} steps to finish`); };
  function renderSetupMap() {
    const guest = role === 'guest';
    const S = guest ? (guestSetup || {}) : setup;
    const map = S.map || null, f = guest ? S.field : ensureField();
    const btn = $('setup-map');
    btn.innerHTML = B.svg(map, { field: f || null, attrs: 'aria-hidden="true"' })
      + `<span class="map-cap"><b>${escH(mapName(map))}</b><small>${mapFacts(map)}</small>${fairTag(map)}${guest ? '' : `<em>${L('点击换地图', 'Tap to change')}</em>`}</span>`;
    btn.disabled = guest;
    btn.setAttribute('aria-label', L(`地图：${mapName(map)}`, `Map: ${mapName(map)}`));
    $('setup-map-key').textContent = f ? L(`🎁 宝箱 ${f.chests.length}　🛒 商店 ${f.shops.length}　🃏 抽卡格 ${E.compileMap(map).cards.length}　🏯 开放的据点 ${f.forts.length}${f.supplies.length ? `　📦 补给点 ${f.supplies.length}` : ''}`,
      `🎁 ${f.chests.length} chests · 🛒 ${f.shops.length} shops · 🃏 ${E.compileMap(map).cards.length} supply cells · 🏯 ${f.forts.length} open strongholds${f.supplies.length ? ` · 📦 ${f.supplies.length} depots` : ''}`) : '';
  }
  function pickMap(m) {
    setup.map = m;
    renderSetupMap();
    sendLobby();
  }
  function renderMapList() {
    const box = $('map-list'), cur = setup.map ? setup.map.id : '';
    box.innerHTML = '';
    [null, ...Maps.all()].forEach((m) => {
      const id = m ? m.id : '', own = m && !Maps.isBuiltin(m.id);   // 自带的地图不能删
      const d = document.createElement('div');
      d.className = 'map-item' + (id === cur ? ' on' : '');
      d.innerHTML = `<button type="button" class="map-pick" aria-pressed="${id === cur}">${B.svg(m, { attrs: 'aria-hidden="true"' })}<b>${escH(mapName(m))}</b><small>${mapFacts(m)}</small>${fairTag(m)}</button>${own ? `<button type="button" class="ghost map-del">${L('删除', 'Delete')}</button>` : ''}`;
      d.querySelector('.map-pick').onclick = () => { pickMap(m); closeModal('modal-maps'); };
      if (own) d.querySelector('.map-del').onclick = async () => {
        if (!await confirmBox(L(`删除地图“${m.name}”？`, `Delete the map "${m.name}"?`), L('只从这个浏览器里删掉，地图文件还在就能再导入。', 'It is only removed from this browser; you can import the file again.'), L('删除', 'Delete'), L('取消', 'Cancel'))) return;
        Maps.remove(m.id);
        if (setup.map && setup.map.id === m.id) pickMap(null);
        renderMapList();
      };
      box.appendChild(d);
    });
  }
  $('setup-map').onclick = () => { if (role === 'guest') return; $('map-error').textContent = ''; renderMapList(); openModal('modal-maps'); };
  $('map-import').onclick = () => $('map-file').click();
  $('map-file').onchange = async () => {
    const files = [...$('map-file').files], bad = [];
    $('map-file').value = '';
    let last = null;
    for (const f of files) {
      try { if (f.size > 200000) throw { zh: '文件太大，不是地图文件。', en: 'The file is too big to be a map.' }; last = Maps.add(Maps.parse(await f.text())); }
      catch (e) { bad.push(`${f.name}${L('：', ': ')}${e.zh ? L(e.zh, e.en) : L('这个浏览器存不下地图。', 'This browser can\'t store the map.')}`); }
    }
    $('map-error').textContent = bad.join(' ');
    if (last) { pickMap(last); toast(L(`已导入地图「${last.name}」`, `Imported "${mapName(last)}"`)); }
    renderMapList();
  };

  function openSetup() {
    const guest = role === 'guest';
    const lan = playMode === 'lan';
    const S = guest ? (guestSetup || { ...setup, assign: {}, models: {} }) : setup;
    if (playMode === 'single') {
      // 单机：只有红方是自己，其他颜色不能选“玩家”
      setup.seats.red = 'human';
      E.ORDER.forEach((c) => { if (c !== 'red' && setup.seats[c] === 'human') setup.seats[c] = 'ai'; });
    }
    if (lan && !guest) autoAssign();
    $('setup-title').textContent = lan ? (netKind === 'net' ? L(`互联网房间 ${room.id}`, `Online room ${room.id}`) : L(`局域网房间 ${room.id}`, `LAN room ${room.id}`)) : playMode === 'single' ? L('单机游戏', 'Single player') : L('热座模式', 'Hot seat');
    const rows = $('setup-rows');
    rows.innerHTML = '';
    E.ORDER.forEach((c) => {
      const row = document.createElement('div');
      row.className = 'setup-row';
      row.style.setProperty('--pc', B.HEX[c]);
      row.style.setProperty('--pt', TEXT[c]);
      if (lan) {
        // 局域网：玩家座位上是房间成员（房主可以换人），其他座位用颜色名
        row.innerHTML = `<span class="chip"></span><span class="label">${DEFAULT_NAME(c)}</span><span class="seg"></span><span class="seat-who"></span>`;
      } else {
        row.innerHTML = `<span class="chip"></span><input class="name-input" maxlength="8" placeholder="${DEFAULT_NAME(c)}" value="${cleanName(savedNames[c])}" aria-label="${L(`${DEFAULT_NAME(c)}的名称`, `${DEFAULT_NAME(c)}'s name`)}"><span class="seg"></span>`;
        row.querySelector('input').oninput = (ev) => { savedNames[c] = cleanName(ev.target.value); };
      }
      const seg = row.querySelector('.seg');
      const kinds = playMode === 'single'
        ? (c === 'red' ? [['human', L('你', 'You')]] : [['ai', L('电脑', 'Computer')], ['llm', L('真AI', 'Real AI')], ['off', L('不参加', 'Off')]])
        : [['human', L('玩家', 'Player')], ['ai', L('电脑', 'Computer')], ['llm', L('真AI', 'Real AI')], ['off', L('不参加', 'Off')]];
      kinds.forEach(([v, text]) => {
        const b = document.createElement('button');
        b.textContent = text;
        b.className = S.seats[c] === v ? 'on' : '';
        b.disabled = guest;
        b.onclick = () => {
          setup.seats[c] = v;
          level.hidden = v !== 'ai';
          seg.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b));
          fillModelSelect(row, c);
          if (lan) { autoAssign(); renderLobby(); sendLobby(); }
        };
        seg.appendChild(b);
      });
      const level = document.createElement('select');
      level.className = 'ai-level';
      level.hidden = S.seats[c] !== 'ai';
      level.disabled = guest;
      level.setAttribute('aria-label', DEFAULT_NAME(c) + L('电脑难度',' difficulty'));
      for (const [key,name] of Object.entries(difficultyNames())) {
        level.add(new Option(L('难度 · ','Level · ') + name,key));
      }
      level.value = S.levels?.[c] || 'normal';
      level.onchange = () => { setup.levels[c] = level.value; sendLobby(); };
      row.appendChild(level);
      const sel = document.createElement('select');
      sel.className = 'llm-model';
      sel.setAttribute('aria-label', L(`${DEFAULT_NAME(c)}用的模型`, `${DEFAULT_NAME(c)}'s model`));
      sel.onchange = () => { setup.llmModel[c] = sel.value; sendLobby(); };
      row.appendChild(sel);
      if (guest) {
        sel.hidden = S.seats[c] !== 'llm';
        sel.disabled = true;
        sel.innerHTML = `<option>${escH((S.models || {})[c] || '')}</option>`;
      } else fillModelSelect(row, c);
      rows.appendChild(row);
    });
    $('opt-speed').value = String(S.speed);
    document.querySelectorAll('#opt-mode button').forEach((b) => { b.classList.toggle('on', b.dataset.mode === S.mode); b.disabled = guest; });
    // 热座模式大家看同一个屏幕，不能用卡片隐藏
    const hot = playMode === 'hotseat';
    $('opt-hidden').checked = hot ? false : S.hidden;
    $('opt-hidden').disabled = guest || hot;
    $('opt-hidden-note').textContent = hot ? L('热座模式不能用：大家看的是同一个屏幕', 'Not available in hot seat: everyone looks at the same screen') : L('开局、宝箱、据点、到达终点、补偿得到的卡别人看不见', 'Cards from the start, chests, strongholds, finishing and rewards are hidden from others');
    $('opt-twolaps').checked = S.twoLaps;
    $('opt-twolaps').disabled = guest;
    traitOption(S, guest);
    $('opt-ban').checked = S.ban !== false;
    $('opt-ban').disabled = guest;
    $('opt-sketch').checked = !!S.sketch;
    $('opt-sketch').disabled = guest;
    $('opt-fulltext').checked = !!S.fullText;
    $('opt-fulltext').disabled = guest;
    // 调试模式：单机、联机的房主能开；热座不能
    if (hot) setup.debug = false;
    $('opt-debug').checked = !hot && !!S.debug;
    $('opt-debug').disabled = guest || hot;
    $('opt-debug-note').textContent = hot ? L('热座模式不能用', 'Not available in hot seat')
      : L('在对局记录上面的输入框里输斜杠命令：回溯、加效果、给卡、弃牌、传送', 'Type slash commands in the box above the game log: go back, add effects, give or discard cards, teleport') + (lan ? L('。只有房主能用命令', '. Only the host can use commands') : '');
    rulesSummary();
    renderSetupMap();
    $('opt-speed').disabled = guest;
    $('btn-llm').hidden = guest;
    $('setup-start').hidden = guest;
    $('setup-cancel').textContent = lan ? L('离开房间', 'Leave room') : L('返回', 'Back');
    $('setup-error').textContent = '';
    $('modal-setup').querySelector('.modal-card').classList.toggle('readonly', guest);
    renderLobby();
    openModal('modal-setup');
  }
  /** 房主：玩家座位按加入顺序自动填人（房主排第一），已经手动换过的保留 */
  function autoAssign() {
    const humans = E.ORDER.filter((c) => setup.seats[c] === 'human');
    const pids = room.members.map((m) => m.pid);
    const out = {};
    const used = new Set();
    humans.forEach((c) => { const pid = assign[c]; if (pid && pids.includes(pid) && !used.has(pid)) { out[c] = pid; used.add(pid); } });
    humans.forEach((c) => { if (out[c]) return; const pid = pids.find((x) => !used.has(x)); if (pid) { out[c] = pid; used.add(pid); } });
    assign = out;
  }
  const memberName = (pid) => { const m = room.members.find((x) => x.pid === pid); return m ? m.name : ''; };
  /** 房间号、成员、每个玩家座位上是谁 */
  function renderLobby() {
    const lan = playMode === 'lan';
    $('lobby').hidden = !lan;
    if (!lan) return;
    const A = role === 'guest' ? ((guestSetup || {}).assign || {}) : assign;
    const S = role === 'guest' ? (guestSetup || setup) : setup;
    $('lobby-code').value = room.id;
    const colorOfPid = (pid) => E.ORDER.find((c) => S.seats[c] === 'human' && A[c] === pid);
    $('lobby-members').innerHTML = room.members.map((m) => {
      const c = colorOfPid(m.pid);
      return `<li>${m.host ? '👑 ' : ''}<b>${escH(m.name)}</b>${m.pid === room.pid ? L('（你）', ' (you)') : ''}${m.online ? '' : ` <span class="muted">${L('掉线', 'offline')}</span>`}`
        + (c ? ` <span class="seat-dot" style="--pc:${B.HEX[c]};--pt:${TEXT[c]}">${DEFAULT_NAME(c)}</span>` : ` <span class="muted">${L('还没有座位', 'no seat yet')}</span>`)
        + (role === 'host' && !m.host ? ` <button class="ghost kick" data-pid="${escH(m.pid)}">${L('踢出', 'Remove')}</button>` : '') + '</li>';
    }).join('');
    $('lobby-members').querySelectorAll('.kick').forEach((b) => {
      b.onclick = async () => { b.disabled = true; try { await NET.kick(b.dataset.pid); } catch (e) { $('setup-error').textContent = netErr(e); b.disabled = false; } };
    });
    const url = netKind === 'net' ? (onWeb() ? location.origin : (netInfo && netInfo.online) || '') : netInfo && netInfo.lan && netInfo.lan[0] ? (/^(localhost|127\.|\[::1\])/.test(location.hostname) ? netInfo.lan[0] : location.origin) : location.origin;
    $('lobby-hint').innerHTML = role === 'host'
      ? netKind === 'net' ? L(`把房间号 <b>${escH(room.id)}</b> 发给朋友。朋友打开 <b>${escH(url)}</b>（或者用自己电脑上同版本的游戏），选“互联网联机”，输入房间号加入（最多 4 人）。“玩家”座位数要和房间人数一样。你关掉页面或断线超过 30 秒，房间就会解散。`, `Send room number <b>${escH(room.id)}</b> to your friends. They open <b>${escH(url)}</b> (or the same version of the game on their own computer), choose "Online game" and enter it (4 players at most). The number of "Player" seats must equal the number of people in the room. The room closes if you leave the page or stay offline for over 30 seconds.`)
        : L(`别的设备连同一个 Wi‑Fi，用浏览器打开 <b>${escH(url)}</b>，选“局域网联机”，点房间 <b>${escH(room.id)}</b> 加入（最多 4 人）。“玩家”座位数要和房间人数一样。`, `Other devices on the same Wi‑Fi open <b>${escH(url)}</b> in a browser, choose "LAN game" and tap room <b>${escH(room.id)}</b> (4 players at most). The number of "Player" seats must equal the number of people in the room.`)
      : L('等房主设置规则、开始游戏…', 'Waiting for the host to set the rules and start…');
    // 每个玩家座位上是谁：房主可以用下拉框换人
    document.querySelectorAll('#setup-rows .setup-row').forEach((row, k) => {
      const c = E.ORDER[k];
      const box = row.querySelector('.seat-who');
      if (!box) return;
      box.innerHTML = '';
      if (S.seats[c] !== 'human') return;
      if (role === 'host') {
        const sel = document.createElement('select');
        sel.className = 'seat-pick';
        sel.setAttribute('aria-label', L(`${DEFAULT_NAME(c)}由谁来下`, `Who plays ${DEFAULT_NAME(c)}`));
        sel.innerHTML = `<option value="">${L('（没人）', '(nobody)')}</option>` + room.members.map((m) => `<option value="${m.pid}"${assign[c] === m.pid ? ' selected' : ''}>${escH(m.name)}</option>`).join('');
        sel.onchange = () => {
          const pid = sel.value;
          const other = E.ORDER.find((x) => x !== c && assign[x] === pid && pid);
          if (other) { if (assign[c]) assign[other] = assign[c]; else delete assign[other]; }
          if (pid) assign[c] = pid; else delete assign[c];
          renderLobby();
          sendLobby();
        };
        box.appendChild(sel);
      } else box.innerHTML = `<b>${escH(memberName(A[c]) || L('（没人）', '(nobody)'))}</b>`;
    });
  }
  /** 特性卡只有经典模式能开：FAF 模式里不勾、不能点，切回经典时恢复原来的选择 */
  function traitOption(S, guest) {
    const faf = S.mode === 'faf';
    $('opt-traits').checked = !faf && S.traits !== false;
    $('opt-traits').disabled = guest || faf;
  }
  /** 规则选择按钮旁边：已勾选的规则 */
  function rulesSummary() {
    const on = [['opt-hidden', L('卡片隐藏', 'Hidden')], ['opt-twolaps', L('两圈', 'Two laps')], ['opt-traits', L('特性卡', 'Traits')], ['opt-ban', L('随机 Ban', 'Random bans')], ['opt-sketch', L('简笔画卡面', 'Sketch faces')], ['opt-fulltext', L('具体卡片功能', 'Full card text')], ['opt-debug', L('调试模式', 'Debug')]].filter(([id]) => $(id).checked).map((x) => x[1]);
    $('opt-rules-sum').textContent = on.length ? '· ' + on.join(L('、', ', ')) : L('· 都没开', '· none');
  }
  $('opt-rules-btn').onclick = () => {
    const open = $('opt-rules').hidden;
    $('opt-rules').hidden = !open;
    $('opt-rules-btn').setAttribute('aria-expanded', String(open));
  };
  /** 房主把当前设置发给客人（客人的设置窗口只读） */
  function sendLobby() {
    if (role !== 'host' || inGame) return;
    NET.send('all', {
      t: 'lobby', mode: setup.mode, hidden: setup.hidden, twoLaps: setup.twoLaps, traits: setup.traits, ban: setup.ban, sketch: setup.sketch, fullText: setup.fullText, debug: setup.debug, speed: setup.speed, seats: { ...setup.seats }, assign: { ...assign },
      map: setup.map, field: ensureField(),
      levels: { ...setup.levels },
      models: Object.fromEntries(E.ORDER.map((c) => [c, setup.seats[c] === 'llm' ? LLM.shortName(setup.llmModel[c]) : ''])),
    });
  }
  ['opt-hidden', 'opt-twolaps', 'opt-traits', 'opt-ban', 'opt-sketch', 'opt-fulltext', 'opt-debug', 'opt-speed'].forEach((id) => {
    $(id).addEventListener('change', () => {
      if (role === 'guest') return;
      if (id === 'opt-hidden' && playMode !== 'hotseat') setup.hidden = $(id).checked;
      if (id === 'opt-twolaps') setup.twoLaps = $(id).checked;
      if (id === 'opt-traits') setup.traits = $(id).checked;
      if (id === 'opt-ban') setup.ban = $(id).checked;
      if (id === 'opt-sketch') setup.sketch = $(id).checked;
      if (id === 'opt-fulltext') setup.fullText = $(id).checked;
      if (id === 'opt-debug') setup.debug = playMode !== 'hotseat' && $(id).checked;
      rulesSummary();
      if (id === 'opt-speed') setup.speed = Number($(id).value);
      sendLobby();
    });
  });
  $('lobby-copy').onclick = async () => {
    try { await navigator.clipboard.writeText(room.id); toast(L('房间号已复制', 'Room number copied')); return; } catch (e) { /* 局域网地址不是 https 时浏览器不给用剪贴板 */ }
    const i = $('lobby-code');
    i.focus(); i.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
    toast(ok ? L('房间号已复制', 'Room number copied') : L('请长按房间号手动复制', 'Press and hold the room number to copy it'));
  };
  $('setup-start').onclick = async () => {
    if (role === 'guest') return;
    const n = E.ORDER.filter((c) => setup.seats[c] !== 'off').length;
    if (n < 2) { $('setup-error').textContent = L('至少需要 2 名参与者。', 'At least 2 players are needed.'); return; }
    if (playMode === 'lan') {
      autoAssign();
      const humans = E.ORDER.filter((c) => setup.seats[c] === 'human');
      if (humans.length !== room.members.length) {
        $('setup-error').textContent = L(`“玩家”座位有 ${humans.length} 个，房间里有 ${room.members.length} 人，要一样多。`, `There are ${humans.length} "Player" seats and ${room.members.length} people in the room; they must be equal.`);
        return;
      }
      if (humans.some((c) => !assign[c]) || new Set(humans.map((c) => assign[c])).size !== humans.length) { $('setup-error').textContent = L('每个“玩家”座位要选一个不同的人。', 'Each "Player" seat needs a different person.'); return; }
    }
    const llmSeats = E.ORDER.filter((c) => setup.seats[c] === 'llm');
    if (llmSeats.some((c) => !LLM.isLocal(setup.llmModel[c])) && !LLM.getCfg().key) { $('setup-error').textContent = L('用真AI 前，先点“真AI 设置”填 OpenRouter API key。', 'Before using a Real AI, enter an OpenRouter API key in "Real AI settings".'); return; }
    if (llmSeats.some((c) => !LLM.getCfg().models.some((m) => m.id === setup.llmModel[c]))) { $('setup-error').textContent = L('真AI 的座位要选一个测试通过的模型。', 'Each Real AI seat needs a model that passed the test.'); return; }
    setup.speed = Number($('opt-speed').value);
    if (playMode !== 'hotseat') setup.hidden = $('opt-hidden').checked;
    setup.twoLaps = $('opt-twolaps').checked;
    if (setup.mode !== 'faf') setup.traits = $('opt-traits').checked;
    setup.ban = $('opt-ban').checked;
    setup.sketch = $('opt-sketch').checked;
    setup.fullText = $('opt-fulltext').checked;
    setup.debug = playMode !== 'hotseat' && $('opt-debug').checked;
    if (playMode === 'lan') {
      try { await NET.start(); } catch (e) { $('setup-error').textContent = netErr(e); return; }
    }
    try {
      localStorage.setItem('fxq.names', JSON.stringify(savedNames));
    } catch (e) { /* 存不了就算了 */ }
    closeModal('modal-setup');
    startGame();
  };
  $('setup-cancel').onclick = () => {
    closeModal('modal-setup');
    if (playMode === 'lan') quitToMenu(true, true); else openMenu();
  };

  // ---- 真AI 设置窗口 ----
  let llmAll = null;         // OpenRouter 上的全部模型
  let llmPick = null;        // 列表里选中的模型
  const money = (x) => (x >= 10 ? x.toFixed(0) : x >= 1 ? x.toFixed(2) : x.toFixed(3));
  const priceText = (m) => (!m || (m.prompt === undefined) ? '' : m.prompt === 0 && m.completion === 0 ? L('免费', 'free') : L(`输入 $${money(m.prompt)} / 输出 $${money(m.completion)} 每百万 token`, `input $${money(m.prompt)} / output $${money(m.completion)} per million tokens`));
  function saveKey() { LLM.saveCfg({ key: $('llm-key').value.trim(), remember: $('llm-remember').checked }); }
  function renderLLMModels() {
    const box = $('llm-models');
    const models = LLM.getCfg().models;
    box.innerHTML = models.length ? '' : `<p class="muted">${L('还没有。选一个模型，点“测试连接”，通过后会出现在这里。', 'None yet. Pick a model and click "Test connection"; models that pass appear here.')}</p>`;
    models.forEach((m) => {
      const d = document.createElement('div');
      d.className = 'llm-chip';
      d.innerHTML = `<b>${escH(LLM.shortName(m.id))}</b><small>${LLM.isCodex(m.id) ? L('本机 Codex · 用你的 Codex 额度', 'Local Codex · uses your Codex quota') : LLM.isClaude(m.id) ? L('本机 Claude Code · 用你的 Claude 额度', 'Local Claude Code · uses your Claude quota') : LLM.isAgent(m.id) ? L('对局接口 · 由外部玩家来答', 'Game interface · answered by an outside player') : escH(m.id) + (priceText(m) ? ' · ' + priceText(m) : '')}</small><button class="ghost" title="${L('移除', 'Remove')}">✕</button>`;
      d.querySelector('button').onclick = () => { LLM.saveCfg({ models: LLM.getCfg().models.filter((x) => x.id !== m.id) }); renderLLMModels(); };
      box.appendChild(d);
    });
  }
  function renderLLMList() {
    const box = $('llm-list');
    const q = $('llm-search').value.trim().toLowerCase();
    if (!llmAll) { box.innerHTML = `<p class="muted">${L('正在读取模型列表…也可以直接在搜索框里填完整的模型 ID（例如 openai/gpt-4o-mini）再点测试。', 'Loading the model list… You can also type a full model ID (e.g. openai/gpt-4o-mini) in the search box and test it.')}</p>`; return; }
    const list = llmAll.filter((m) => !q || m.id.toLowerCase().includes(q) || m.name.toLowerCase().includes(q)).slice(0, 100);
    box.innerHTML = list.length ? '' : `<p class="muted">${L('没有匹配的模型。', 'No matching models.')}</p>`;
    list.forEach((m) => {
      const d = document.createElement('button');
      d.className = 'llm-item' + (llmPick === m.id ? ' on' : '');
      d.innerHTML = `<b>${escH(m.name)}</b><small>${escH(m.id)} · ${priceText(m)}${m.ctx ? L(` · 上下文 ${Math.round(m.ctx / 1000)}K`, ` · context ${Math.round(m.ctx / 1000)}K`) : ''}</small>`;
      d.onclick = () => { llmPick = m.id; $('llm-picked').textContent = m.name; $('llm-status').textContent = ''; renderLLMList(); };
      box.appendChild(d);
    });
  }
  async function loadLLMModels() {
    llmAll = null;
    renderLLMList();
    try { llmAll = await LLM.listModels(); } catch (e) { $('llm-list').innerHTML = `<p class="error">${escH(e.message)}</p>`; return; }
    renderLLMList();
  }
  function openLLM() {
    const c = LLM.getCfg();
    $('llm-key').value = c.key;
    $('llm-key').type = 'password';
    $('llm-remember').checked = c.remember;
    $('llm-memory').checked = c.memory !== false;
    $('llm-status').textContent = '';
    $('llm-status').className = '';
    renderLLMModels();
    renderLLMList();
    openModal('modal-llm');
    if (!llmAll) loadLLMModels();
    if (!localInfo.codex && onWeb()) return;   // 网站上没有本机 Codex 这些
    if (!localInfo.codex) checkLocal('codex');
    if (!localInfo.claude) checkLocal('claude');
    checkAgent();
  }
  $('btn-llm').onclick = openLLM;
  $('llm-key').onchange = saveKey;
  $('llm-remember').onchange = saveKey;
  $('llm-memory').onchange = () => LLM.saveCfg({ memory: $('llm-memory').checked });
  $('llm-key-show').onclick = () => { $('llm-key').type = $('llm-key').type === 'password' ? 'text' : 'password'; };
  $('llm-search').oninput = renderLLMList;
  $('llm-reload').onclick = loadLLMModels;
  $('llm-test').onclick = async () => {
    saveKey();
    const typed = $('llm-search').value.trim();
    const id = llmPick || (typed.includes('/') ? typed : null);
    const st = $('llm-status');
    if (!id) { st.textContent = L('先在列表里选一个模型。', 'Pick a model from the list first.'); st.className = 'error'; return; }
    st.textContent = L('测试中…', 'Testing…'); st.className = 'muted';
    $('llm-test').disabled = true;
    const r = await LLM.testModel(LLM.getCfg().key, id);
    $('llm-test').disabled = false;
    st.textContent = (r.ok ? '✅ ' : '❌ ') + r.msg;
    st.className = r.ok ? 'ok' : 'error';
    if (r.ok) {
      const info = (llmAll || []).find((m) => m.id === id) || { id, name: id };
      LLM.saveCfg({ models: LLM.getCfg().models.filter((m) => m.id !== id).concat([{ id, name: info.name, prompt: info.prompt, completion: info.completion, ctx: info.ctx || 0 }]) });
      renderLLMModels();
    }
  };
  $('llm-done').onclick = () => { saveKey(); closeModal('modal-llm'); refreshModelSelects(); };

  // ---- 本机 Codex / Claude Code（界面一样：检测 → 选模型和思考强度 → 测试） ----
  const EFFORT_CN = new Proxy({}, { get: (_, k) => (EN() ? { low: 'low', medium: 'medium', high: 'high', xhigh: 'very high', max: 'max' } : { low: '低', medium: '中', high: '高', xhigh: '很高', max: '最高' })[k] });
  const LOCAL_TITLE = { codex: 'Codex', claude: 'Claude' };
  const localInfo = { codex: null, claude: null };
  async function checkLocal(kind) {
    const info = $(`${kind}-info`);
    info.textContent = L('检测中…', 'Checking…');
    info.className = 'muted';
    $(`${kind}-pick`).hidden = true;
    let st;
    try { st = await (kind === 'codex' ? LLM.codexStatus() : LLM.claudeStatus()); } catch (e) { info.textContent = '❌ ' + e.message; info.className = 'error'; return; }
    localInfo[kind] = st;
    info.textContent = (st.ok ? '✅ ' : '❌ ') + [st.version, st.msg].filter(Boolean).join(' · ');
    info.className = st.ok ? 'ok' : 'error';
    if (!st.ok || !st.models.length) return;
    const sel = $(`${kind}-model`);
    sel.innerHTML = st.models.map((m) => `<option value="${escH(m.id)}"${m.id === st.defaultModel ? ' selected' : ''}>${escH(m.name)}</option>`).join('');
    const fillEffort = () => {
      const m = st.models.find((x) => x.id === sel.value);
      const list = (m && m.efforts.length ? m.efforts : ['low', 'medium', 'high']);
      $(`${kind}-effort`).innerHTML = list.map((e) => `<option value="${e}"${e === 'low' ? ' selected' : ''}>${EFFORT_CN[e] || e}</option>`).join('');
    };
    sel.onchange = fillEffort;
    fillEffort();
    $(`${kind}-pick`).hidden = false;
  }
  async function testLocal(kind) {
    const model = $(`${kind}-model`).value, effort = $(`${kind}-effort`).value;
    const id = `${kind}:${model}@${effort}`;
    const st = $(`${kind}-status`);
    st.textContent = L('测试中…（第一次可能要十几秒）', 'Testing… (the first time can take 10–20 seconds)');
    st.className = 'muted';
    $(`${kind}-test`).disabled = true;
    const r = await LLM.testModel('', id);
    $(`${kind}-test`).disabled = false;
    st.textContent = (r.ok ? '✅ ' : '❌ ') + r.msg;
    st.className = r.ok ? 'ok' : 'error';
    if (r.ok) {
      const m = localInfo[kind].models.find((x) => x.id === model);
      const name = `${LOCAL_TITLE[kind]} · ${m ? m.name : model}（${EFFORT_CN[effort] || effort}）`;
      LLM.saveCfg({ models: LLM.getCfg().models.filter((x) => x.id !== id).concat([{ id, name }]) });
      renderLLMModels();
    }
  }
  // ---- 外部玩家（对局接口） ----
  const AGENT_ID = 'agent:player@any';
  async function checkAgent() {
    const info = $('agent-info');
    info.textContent = L('检测中…', 'Checking…');
    info.className = 'muted';
    let st;
    try { st = await LLM.agentStatus(); } catch (e) { info.textContent = '❌ ' + e.message; info.className = 'error'; return; }
    info.textContent = st.connected ? L('✅ 外部玩家已连上', '✅ An outside player is connected')
      : L('⏳ 还没有外部玩家连上（也可以先加进来，开局后再连）', '⏳ No outside player connected yet (you can still add it and connect after the game starts)');
    info.className = st.connected ? 'ok' : 'muted';
  }
  $('agent-check').onclick = checkAgent;
  $('agent-add').onclick = () => {
    LLM.saveCfg({ models: LLM.getCfg().models.filter((x) => x.id !== AGENT_ID).concat([{ id: AGENT_ID, name: L('外部玩家', 'Outside player') }]) });
    renderLLMModels();
    checkAgent();
  };
  for (const kind of ['codex', 'claude']) {
    $(`${kind}-check`).onclick = () => checkLocal(kind);
    $(`${kind}-test`).onclick = () => testLocal(kind);
  }
  document.querySelectorAll('#opt-mode button').forEach((b) => {
    b.onclick = () => {
      setup.mode = b.dataset.mode;
      document.querySelectorAll('#opt-mode button').forEach((x) => x.classList.toggle('on', x === b));
      traitOption(setup, false);
      rulesSummary();
      renderSetupMap();
      sendLobby();
    };
  });
  $('btn-new').onclick = async () => {
    if (inGame && state && state.phase !== 'over') {
      const text = role === 'host' ? L('你是房主：退出后房间解散，所有人的这局都会结束。', 'You are the host: leaving closes the room and ends the game for everyone.')
        : role === 'guest' ? L('退出房间后，你的座位由电脑代打。对局还在时，可以从联机页面回来。', 'After you leave, the computer plays your seat. While the game is still on, you can come back from the join page.')
          : L('这局还没下完。想以后接着下，先在对局记录的输入框里输 /save 存档。', 'This game isn\'t finished. To continue it later, type /save in the game log box first.');
      const v = await confirmBox(L('返回到主菜单？', 'Back to the main menu?'), text, L('退出', 'Leave'), L('取消', 'Cancel'));
      if (!v) return;
    }
    quitToMenu();
  };
  /** 规则窗口里的特性卡列表：从引擎和英文表生成 */
  function fillTraitRules() {
    const row = (icon, name, desc, note) => `<li><b>${icon} ${escH(name)}</b>：${escH(desc)}${note ? `<br><small class="muted">${escH(note)}</small>` : ''}</li>`;
    $('rules-traits-zh').innerHTML = E.TRAIT_IDS.map((id) => row(E.TRAITS[id].icon, E.TRAITS[id].name, E.TRAITS[id].desc, E.TRAITS[id].note)).join('');
    $('rules-traits-en').innerHTML = E.TRAIT_IDS.map((id) => { const t = I18N.TRAIT_EN[id]; return row(E.TRAITS[id].icon, t[0], t[1], t[2]).replace('</b>：', '</b>: '); }).join('');
  }
  fillTraitRules();
  $('btn-rules').onclick = () => openModal('modal-rules');
  $('btn-cards').onclick = () => { buildCardList(); openModal('modal-cards'); };
  // 规则说明的目录：在弹窗里滚动，不改地址栏
  document.querySelectorAll('.rules-toc a').forEach((a) => {
    a.onclick = (e) => { e.preventDefault(); const h = document.getElementById(a.getAttribute('href').slice(1)); if (h) h.scrollIntoView({ behavior: 'smooth', block: 'start' }); };
  });
  $('btn-roll').onclick = doRoll;
  $('dice').onclick = doRoll;
  $('cd-cancel').onclick = () => selectCard(null);
  $('target-cancel').onclick = () => endTargeting(null);
  $('win-again').onclick = () => { closeModal('modal-win'); if (role) quitToMenu(); else openSetup(); };

  // ======================== 主菜单、选择房间 ========================
  async function openMenu() {
    ['modal-setup', 'modal-rooms', 'modal-win'].forEach(closeModal);
    openModal('modal-menu');
    refreshMenu();
    netInfo = await NET.info();
    refreshMenu();
  }
  function refreshMenu() {
    const web = onWeb();
    const needBat = L('要在电脑上用“启动游戏.bat”打开游戏，才能联机', 'Open the game with "启动游戏.bat" on a computer to play with others');
    $('llm-local').hidden = web;
    $('menu-lan').disabled = !netInfo || web;
    $('menu-lan-sub').textContent = web ? L('只有电脑上的本地版能用', 'Only in the version installed on a computer') : netInfo ? L('同一个 Wi‑Fi 里的手机、平板、电脑一起玩', 'Phones, tablets and computers on the same Wi‑Fi play together') : needBat;
    $('menu-net').disabled = !netInfo;
    $('menu-net-sub').textContent = netInfo ? L('不在一起也能玩：建一个房间，把房间号发给朋友', 'Play from anywhere: open a room and send its number to your friends') : needBat;
    $('menu-version').textContent = 'v' + E.VERSION + (web ? ' online' : '');
  }
  document.querySelectorAll('#modal-menu .menu-btn[data-play]').forEach((b) => {
    b.onclick = () => {
      closeModal('modal-menu');
      playMode = b.dataset.play;
      role = null;
      if (playMode === 'net') { playMode = 'lan'; netKind = 'net'; } else netKind = 'lan';
      if (playMode === 'lan') openRooms(); else openSetup();
    };
  });
  $('menu-sim').onclick = () => { location.href = 'sim.html'; };
  $('menu-rules').onclick = () => openModal('modal-rules');
  $('menu-cards').onclick = () => { buildCardList(); openModal('modal-cards'); };

  let roomsTimer = 0;
  const nickOf = () => cleanName($('net-nick').value) || L('玩家', 'Player');
  $('net-nick').value = (() => { try { return localStorage.getItem('fxq.nick') || ''; } catch (e) { return ''; } })();
  $('net-nick').addEventListener('input', () => { try { localStorage.setItem('fxq.nick', cleanName($('net-nick').value)); } catch (e) { /* 存不了 */ } });
  function openRooms() {
    const web = netKind === 'net';
    NET.use(netKind, onWeb());
    $('rooms-error').textContent = '';
    $('rooms-title').textContent = web ? L('互联网联机', 'Online game') : L('局域网联机', 'LAN game');
    $('room-lan').hidden = web;
    $('room-code').hidden = !web;
    const url = !web && netInfo && netInfo.lan && netInfo.lan[0];
    $('net-lan').innerHTML = web ? L('新建房间后把房间号发给朋友，或者输入朋友给你的房间号。网页版和电脑上的本地版可以在同一个房间里，版本要一样。', 'Open a room and send its number to your friends, or enter the number a friend gave you. The website and the version on a computer can share a room; the versions must match.') : url ? L(`别的设备连同一个 Wi‑Fi，用浏览器打开 <b>${escH(/^(localhost|127\.|\[::1\])/.test(location.hostname) ? url : location.origin)}</b> 就能加入。`, `Other devices on the same Wi‑Fi can join by opening <b>${escH(/^(localhost|127\.|\[::1\])/.test(location.hostname) ? url : location.origin)}</b> in a browser.`) : '';
    openModal('modal-rooms');
    refreshSaved();
    clearInterval(roomsTimer);
    if (web) return;   // 互联网上不列房间，凭房间号加入
    refreshRooms();
    roomsTimer = setInterval(() => { if ($('modal-rooms').hidden) clearInterval(roomsTimer); else refreshRooms(); }, 2000);
  }
  /** 以前作为客人进过、现在还在的房间：点一下回去 */
  async function refreshSaved() {
    const box = $('room-back');
    const kind = netKind;
    box.hidden = true;
    const list = [];
    await Promise.all(NET.saved().filter((r) => r.kind === kind).map(async (r) => {
      try { list.push({ ...r, ...await NET.check(r.token) }); } catch (e) { if (NET.isGone(e)) NET.dropSaved(r.token); }
    }));
    if (kind !== netKind) return;
    const l = box.querySelector('.room-list');
    l.innerHTML = '';
    list.forEach((r) => {
      const b = document.createElement('button');
      b.className = 'room-item';
      b.innerHTML = `<b>${L('房间', 'Room')} ${escH(r.id)}</b><span>${escH(r.name)}</span><span class="ok">${L('回到房间', 'Go back')}</span>`;
      b.onclick = () => enterRoom('guest', r);
      l.appendChild(b);
    });
    box.hidden = !list.length;
  }
  async function refreshRooms() {
    const box = $('room-list');
    let list;
    try { list = await NET.rooms(); } catch (e) { box.innerHTML = `<p class="error">${escH(L('连不上服务器：', 'Can\'t reach the server: ') + netErr(e))}</p>`; return; }
    if (!list.length) { box.innerHTML = `<p class="muted">${L('还没有房间。点下面的“新建房间”。', 'No rooms yet. Tap "New room" below.')}</p>`; return; }
    box.innerHTML = '';
    list.forEach((r) => {
      const b = document.createElement('button');
      b.className = 'room-item';
      const full = r.n >= r.max;
      b.disabled = r.started || full;
      b.innerHTML = `<b>${L('房间', 'Room')} ${escH(r.id)}</b><span>👑 ${escH(r.host)}</span><span>${r.n}/${r.max}</span><span class="${r.started ? 'muted' : 'ok'}">${r.started ? L('已开始', 'Started') : full ? L('满了', 'Full') : L('等待中', 'Waiting')}</span>`;
      b.onclick = () => joinRoom(r.id);
      box.appendChild(b);
    });
  }
  $('room-code').onsubmit = (e) => {
    e.preventDefault();
    const id = $('room-code-in').value.replace(/\D/g, '');
    if (id.length === 6) joinRoom(id); else $('rooms-error').textContent = L('房间号是 6 位数字', 'The room number has 6 digits');
  };
  $('rooms-back').onclick = () => { closeModal('modal-rooms'); openMenu(); };
  $('rooms-create').onclick = async () => {
    try { enterRoom('host', await NET.create(nickOf())); } catch (e) { $('rooms-error').textContent = netErr(e); }
  };
  async function joinRoom(id) {
    // 以前就在这个房间里：回到原来的座位
    const old = NET.saved().find((r) => r.kind === netKind && r.id === id);
    if (old) { try { const r = await NET.check(old.token); enterRoom('guest', { ...r, token: old.token }); return; } catch (e) { if (NET.isGone(e)) NET.dropSaved(old.token); } }
    try { enterRoom('guest', await NET.join(id, nickOf())); } catch (e) { $('rooms-error').textContent = netErr(e); if (netKind === 'lan') refreshRooms(); }
  }
  /** 进入房间：连上服务器的消息通道，打开设置窗口（房主可改、客人只读） */
  function enterRoom(kind, r) {
    role = kind;
    playMode = 'lan';
    inGame = false;
    room = { id: r.id, pid: r.pid, members: [], started: false };
    assign = {};
    seatOf = {};
    awaySeat = {};
    guestSetup = null;
    netMeta = {};
    myColor = null;
    NET.remember({ token: r.token, role: kind, kind: netKind });
    if (kind === 'guest') NET.save({ token: r.token, id: r.id, kind: netKind });
    NET.connect(r.token, {
      room: onRoomInfo,
      // 每次连上（包括断线重连）都向房主要一份完整状态；还没开局时房主不理会
      hello: () => { if (role === 'guest') NET.send('host', { t: 'resync' }); },
      msg: (from, m) => (role === 'host' ? onHostMsg(from, m) : guestRecv(m)),
      left: onLeft,
      closed: (why) => { quitToMenu(false, false, why === 'kicked' ? L('你被房主移出了房间', 'The host removed you from the room') : L('房主退出了，房间已解散', 'The host left; the room is closed')); },
      error: (e) => console.warn(e),
    });
    closeModal('modal-rooms');
    clearInterval(roomsTimer);
    openSetup();
  }
  function onRoomInfo(info) {
    room = { ...room, id: info.id, started: info.started, members: info.members };
    info.members.forEach((m) => { if (!m.online) { if (!offSince[m.pid]) offSince[m.pid] = Date.now(); } else delete offSince[m.pid]; });
    if (!inGame) {
      if (role === 'host') autoAssign();
      if (!$('modal-setup').hidden) renderLobby();
      sendLobby();
    } else if (state) {
      if (role === 'host') info.members.forEach((m) => { if (awaySeat[m.pid] && m.online && !m.left) seatBack(m.pid); });
      toGuests({ t: 'meta', meta: hostMeta() });
      renderSide();
    }
  }
  /** 退出过的客人回来了：座位还给他 */
  function seatBack(pid) {
    const c = awaySeat[pid];
    delete awaySeat[pid];
    seatOf[c] = pid;
    playerOf(c).type = 'human';
    log(L(`🚪 ${who(c)} 回到了房间，接着自己下`, `🚪 ${who(c)} is back and plays again`), 'sys');
    tellGuests(`🚪 ${NAME(c)} 回到了房间，接着自己下`, `🚪 ${NAME(c)} is back and plays again`);
  }
  /** 客人退出房间：他的座位由电脑代打，回来时再还给他 */
  function onLeft(pid) {
    if (role !== 'host' || !inGame || !state) return;
    const c = Object.keys(seatOf).find((k) => seatOf[k] === pid);
    if (!c) return;
    delete seatOf[c];
    awaySeat[pid] = c;
    playerOf(c).type = 'ai';
    log(L(`🚪 ${who(c)} 退出了房间，由电脑代打`, `🚪 ${who(c)} left the room; the computer plays for them`), 'sys');
    tellGuests(`🚪 ${NAME(c)} 退出了房间，由电脑代打`, `🚪 ${NAME(c)} left the room; the computer plays for them`);
    seatToComputer(c);
  }
  /** 退出到主菜单：联机时先退出房间（房主退出就解散）；why 是要告诉玩家的话 */
  async function quitToMenu(leave = true, keepBoard = false, why = '') {
    gen++;
    busy = false;
    hostBusy = false;
    queuedAct = null;
    waitingRemote = null;
    if (pendingAsk) settleAsk(null);
    if (targeting) endTargeting(null);
    storeView = false;
    storeGains = null;
    closeAsk();
    closePreview();
    readyQ.clear();
    $('modal-ask').hidden = true;
    thinking = null;
    $('dice').classList.remove('rolling');
    if (role) { if (leave) await NET.leave(); else { NET.disconnect(); NET.forget(); } }
    role = null;
    myColor = null;
    seatOf = {};
    inGame = false;
    renderChat();
    room = { id: '', pid: '', members: [], started: false };
    netMeta = {};
    guestSetup = null;
    if (state && !keepBoard) renderSide();
    openMenu();
    if (why) await confirmBox(L('已离开房间', 'You left the room'), why, L('知道了', 'OK'), '');
  }

  // ======================== 局域网：房主 ========================
  const tellGuests = (zh, en) => toGuests({ t: 'log', zh, en });
  /** 局面不是一步步变的（调试命令、回溯、读档）：整个发给所有客人 */
  const syncAll = () => Object.values(seatOf).forEach((pid) => sendSync(pid, false, true));
  /** 发给客人的座位信息：谁在下、真AI 模型、掉没掉线 */
  function hostMeta() {
    const m = {};
    state.players.forEach(({ color: c }) => {
      const k = seatKind(c);
      m[c] = { kind: k === 'me' ? 'human' : k, model: k.startsWith('llm') ? seatModel(c) : '', off: seatOffline(c) };
    });
    return m;
  }
  /** 整个对局状态发给一个客人（开局、他重新连上时） */
  function sendSync(pid, fresh = false, reset = false) {
    if (!inGame || !state) return;
    const c = Object.keys(seatOf).find((k) => seatOf[k] === pid) || null;
    NET.send(pid, { t: 'sync', state, names: gameNames, meta: hostMeta(), you: c, speed, fresh, reset, dice: lastDice, busy, thinking });
    if (pendingAsk && pendingAsk.c === c) NET.send(pid, { t: 'ask', id: pendingAsk.id, q: pendingAsk.q });
  }
  function onHostMsg(from, m) {
    if (m.t === 'resync') { sendSync(from); return; }
    const c = Object.keys(seatOf).find((k) => seatOf[k] === from);
    if (!c || !inGame || !state) return;
    if (m.t === 'ans') { if (pendingAsk && pendingAsk.id === m.id && pendingAsk.c === c) settleAsk(m.v); return; }
    if (m.t === 'act' && m.a && m.a.type === 'ready') {
      if (state.phase === 'preview' && state.preview.includes(c)) { readyQ.add(c); if (!busy) next(); }
      return;
    }
    if (m.t === 'act' && m.a && typeof m.a === 'object') { queuedAct = { c, a: m.a }; tryQueued(); }
    if (m.t === 'chat' && typeof m.text === 'string' && m.text.trim()) {
      const text = m.text.trim().slice(0, 200);
      sayLine(c, text);
      toGuests({ t: 'chat', c, text });
    }
  }
  /** 轮到这个客人：等他发来操作（已经发来了就执行） */
  function waitRemote(c) {
    waitingRemote = c;
    renderSide();
    tryQueued();
  }
  function tryQueued() {
    if (!queuedAct || busy || targeting || !state) return;
    const { c, a } = queuedAct;
    queuedAct = null;
    const mine = state.phase === 'mulligan' ? state.mulligan[0] === c : state.phase !== 'over' && E.currentColor(state) === c;
    if (!mine || !remoteWaiting(c)) { toSeat(c, { t: 'err', msg: '' }); return; }
    if (a.type === 'roll' && (state.phase === 'start' || state.phase === 'roll')) { doRoll(); return; }
    if (a.type === 'mulligan' && state.phase === 'mulligan') { runAction({ type: 'mulligan', color: c, indices: Array.isArray(a.indices) ? a.indices.filter(Number.isInteger) : [] }, c); return; }
    if (a.type === 'move' || a.type === 'play') { runAction(a, c); return; }
    toSeat(c, { t: 'err', msg: '' });
  }
  // 每秒看一次：客人掉线太久就由电脑代打；有倒计时的提问太久没回音按“不用”
  setInterval(() => {
    if (role !== 'host' || !inGame || !state) return;
    if (pendingAsk) {
      const { c, q, t0 } = pendingAsk;
      const pid = seatOf[c];
      const gone = !pid || playerOf(c).type !== 'human';
      const longOff = pid && offSince[pid] && Date.now() - offSince[pid] >= REMOTE_WAIT;
      if (gone || longOff) settleAsk(aiAnswer(q));
      else if (q.kind in TIMED && Date.now() - t0 > 25000) settleAsk(TIMED[q.kind]);
    }
    if (!busy && waitingRemote && !remoteWaiting(waitingRemote)) { waitingRemote = null; next(); }
    if (!busy && state.phase === 'preview') previewStep();   // 客人掉线太久：替他确认
  }, 1000);

  // ======================== 局域网：客人 ========================
  // 房主发来的消息按顺序一条条处理（动画播完、问题答完再处理下一条）
  const inbox = [];
  let inboxBusy = false;
  let mulliganOpen = false;
  let winShown = false;
  let lastAskId = 0;         // 断线重连后房主会把没答的问题再发一次：同一个问题只答一次
  async function guestRecv(m) {
    if (m && m.t === 'chat') { if (role === 'guest' && state && typeof m.text === 'string') sayLine(E.ORDER.includes(m.c) ? m.c : null, m.text.slice(0, 200)); return; }   // 聊天不用排队，马上显示
    // 房主换了局面（回溯、读档）：之前没处理完的消息作废，正开着的提问关掉
    if (m && m.t === 'sync' && m.reset) {
      inbox.length = 0;
      if (targeting) endTargeting(null);
      closeAsk();
      dropBanner();
      closePreview();
      await new Promise((r) => setTimeout(r));
    }
    inbox.push(m);
    if (inboxBusy) return;
    inboxBusy = true;
    while (inbox.length) {
      const x = inbox.shift();
      try { await guestHandle(x); } catch (e) { console.error(e); }
    }
    inboxBusy = false;
  }
  async function guestHandle(m) {
    if (role !== 'guest') return;
    switch (m.t) {
      case 'lobby':
        // 房主的地图也按地图文件的规矩查一遍，不合规就当经典地图画
        try { m.map = m.map ? Maps.parse({ format: 'faf-map', v: 2, ...m.map }) : null; } catch (e) { m.map = null; m.field = null; }
        guestSetup = m;
        if (!inGame && !$('modal-setup').hidden) openSetup();
        break;
      case 'sync': {
        if (targeting) endTargeting(null);
        storeView = false;
        storeGains = null;
        closeAsk();
        $('modal-ask').hidden = true;
        const fresh = m.fresh || !inGame;
        if (fresh) lastAskId = 0;
        state = m.state;
        gameNames = m.names || {};
        netMeta = m.meta || {};
        myColor = m.you;
        speed = m.speed || speed;
        lastDice = m.dice === undefined ? null : m.dice;
        hostBusy = !!m.busy;
        thinking = m.thinking || null;
        busy = false;
        inGame = true;
        winShown = false;
        ['modal-setup', 'modal-rooms', 'modal-menu', 'modal-win'].forEach(closeModal);
        $('dice').classList.remove('rolling');
        clearGhost();
        createPieces();
        renderMarks();
        renderChat();
        if (m.fresh) { $('log').innerHTML = ''; logIntro(); }
        else if (!m.reset || fresh) {
          // 刷新页面后重新连上：之前的对局记录在这台设备上没有了
          if (fresh) $('log').innerHTML = '';
          log(fresh ? L('🔄 已重新连上房主，回到对局（之前的对局记录看不到了）', '🔄 Reconnected to the host and back in the game (earlier log lines are gone)') : L('🔄 已重新连上房主', '🔄 Reconnected to the host'), 'sys');
        }
        clientNext();
        break;
      }
      case 'busy': hostBusy = true; renderSide(); setHighlights(); break;
      case 'rolling': hostBusy = true; $('dice').classList.add('rolling'); renderSide(); break;
      case 'evs': {
        if (!inGame) break;
        $('dice').classList.remove('rolling');
        hostBusy = true;
        busy = true;
        selCard = null;
        clearGhost();
        state = m.state;
        if (m.meta) netMeta = m.meta;
        try { await play(m.evs); } catch (e) { console.error(e); }
        try { logEvents(m.evs); await layoutPieces(true); renderMarks(); } catch (e) { console.error(e); }
        busy = false;
        renderSide();
        break;
      }
      case 'idle': hostBusy = false; busy = false; $('dice').classList.remove('rolling'); clientNext(); break;
      case 'ask': {
        if (!inGame || m.id <= lastAskId) break;
        lastAskId = m.id;
        renderSide();
        let v = null;
        try { v = await answerAsk(m.q); } catch (e) { console.error(e); }
        NET.send('host', { t: 'ans', id: m.id, v: v === undefined ? null : v });
        break;
      }
      case 'err':
        busy = false;
        $('dice').classList.remove('rolling');
        if (m.msg) toast(I18N.msg(m.msg));
        clientNext();
        break;
      case 'think': thinking = m.c || null; if (state && inGame) renderSide(); break;
      case 'meta': netMeta = m.meta || netMeta; if (state && inGame) renderSide(); break;
      case 'log': if (inGame) log(escH(EN() ? m.en : m.zh), 'sys'); break;
      default:
    }
  }
  /** 客人这边刷新界面；轮到自己换牌时弹出换牌窗口 */
  function clientNext() {
    if (!state || !inGame) return;
    renderSide();
    setHighlights();
    renderMarks();
    if (state.phase === 'over') { if (!winShown) { winShown = true; showWin(); } return; }
    if (state.phase === 'preview') { showPreview(state.preview.includes(myColor) && !busy); return; }
    if (previewOpen) closePreview();
    if (state.phase === 'mulligan' && state.mulligan[0] === myColor && !mulliganOpen && !busy && !hostBusy) {
      mulliganOpen = true;
      humanMulligan(myColor).finally(() => { mulliganOpen = false; });
    }
  }

  // ---------- 卡片详情页：卡片一览、玩家栏里看得见的卡、自己的手牌都能点进来 ----------
  const CAT_TEXT = { dice: ['骰子', 'Dice'], move: ['移动', 'Movement'], attack: ['攻击', 'Attack'], guard: ['防御', 'Defense'], res: ['资源', 'Resource'], func: ['功能', 'Utility'], trap: ['陷阱', 'Trap'], basic: ['基础', 'Basic'] };
  const TARGET_TEXT = {
    player: ['一名玩家', 'a player'], cell: ['外圈一格', 'an outer-ring cell'], cell2: ['外圈相邻两格', 'two adjacent outer-ring cells'],
    ownPiece: ['一架自家飞机', 'one of your planes'], enemyPiece: ['一架对方飞机', 'an enemy plane'], piece: ['一架场上飞机', 'any plane on the board'],
    fight: ['自家和对方各一架飞机', 'one of your planes and an enemy plane'], lanePiece: ['一架终点跑道上的飞机', 'a plane in a home lane'],
    allFinish: ['所有终点格', 'every finish cell'], finishCell: ['一个终点格', 'a finish cell'], effect: ['一个生效中的效果', 'an effect in play'],
    handCard: ['一张自己的手牌', 'a card in your hand'], handCards: ['1~3 张自己的手牌', '1–3 cards in your hand'], user: ['卡片的使用者', 'the card\'s user'],
    board: ['场上的陷阱、宝箱或散落金币', 'a trap, chest or coin pile'],
  };
  let detailCard = null;
  function openCard(card) {
    if (!E.CARDS[card]) return;
    detailCard = card;
    const k = E.CARDS[card], t = (x) => (x ? L(x[0], x[1]) : '');
    hideTapTip();
    $('dt-art').replaceChildren(cardEl(card, { big: true }));
    $('dt-art').firstChild.title = '';
    $('dt-brief').textContent = BRIEF(card);
    $('dt-brief').hidden = fullText();   // 勾了“显示具体卡片功能”：哪里都不写简略说明
    $('dt-name').innerHTML = `<span>${k.icon}</span>${escH(CN(card))}<small>${escH(EN() ? k.name : (I18N.CARD_EN[card] || [''])[0])}</small>`;
    $('dt-facts').innerHTML = [
      [L('对谁用', 'Target'), card === 'swap' ? L('自家和对方各一架外圈飞机', 'one of your planes and an enemy plane on the outer ring') : t(TARGET_TEXT[k.target])],
      [L('持续', 'Lasts'), k.forever ? L('无限', 'forever') : k.dur ? L(`${k.dur} 轮`, `${k.dur} round${k.dur === 1 ? '' : 's'}`) : ''],
      [L('被动使用', 'Passive use'), k.react ? L('可以', 'yes') : ''],
      [L('分类', 'Type'), t(CAT_TEXT[k.cat])],
      [L('价值', 'Value'), L(`${k.value} 金币`, `${k.value} coin${k.value === 1 ? '' : 's'}`)],
    ].filter((f) => f[1]).map((f) => `<span><em>${f[0]}</em>${f[1]}</span>`).join('');
    $('dt-desc').textContent = DESC(card);
    $('dt-note').textContent = NOTE(card);
    $('dt-note-box').hidden = !NOTE(card);
    openModal('modal-card');
    $('modal-card').querySelector('.modal-card').scrollTop = 0;
  }

  // 打开“卡片”时才生成：卡图共 13 MB，一进页面就下载会把联机的消息挤在后面
  function buildCardList() {
    const box = $('card-list');
    box.innerHTML = '';
    const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/\n/g, '<br>');
    const grid = document.createElement('div');
    grid.className = 'card-grid';
    box.appendChild(grid);
    const addRow = (k, el) => {
      const row = document.createElement('div');
      row.className = 'card-row';
      row.appendChild(el);
      const p = document.createElement('p');
      const nm = k.id ? CN(k.id) : k.name, full = fullText(), nt = full ? NOTE(k.id) : '';
      const banned = state && (state.ban || []).includes(k.id), doubled = state && (state.double || []).includes(k.id);
      if (banned) row.classList.add('banned');
      const tag = banned ? `<span class="ban-tag">${L('本局 Ban', 'Banned')}</span>` : doubled ? `<span class="dbl-tag">${L('本局 ×2', '×2 this game')}</span>` : '';
      const cnt = banned ? 0 : doubled ? k.count * 2 : k.count;
      p.innerHTML = `<b>${esc(nm)}${tag}<small>${L(`卡池 ${cnt} 张`, `${cnt} in the pool`)}${full && durText(k) ? ' · ' + durText(k) : ''}${k.basic ? L(' · 基础卡', ' · basic card') : ''}</small></b><br>${briefHtml(k.id)}`
        + (nt ? `<span class="note">${esc(nt)}</span>` : '');
      row.appendChild(p);
      const more = document.createElement('button');
      more.className = 'ghost card-more';
      more.textContent = L('卡片详情', 'Details');
      row.appendChild(more);
      row.onclick = () => openCard(k.id);   // 点整行都能进详情页
      grid.appendChild(row);
    };
    E.CARD_IDS.forEach((id) => addRow({ ...E.CARDS[id], id }, cardEl(id, { lazy: true })));
  }

  function showWin() {
    const c = state.winner;
    $('win-plane').innerHTML = planeSvg(c === 'yellow' ? '#d6c200' : B.HEX[c], 72);
    $('win-title').textContent = L(`${NAME(c)}获得第一名！`, `${NAME(c)} takes first place!`);
    $('win-title').title = state.planes[c].every((p) => p === E.FINISH) ? L('最先让全部飞机到达终点', 'First to bring all planes home') : L('活到了最后', 'Last one standing');
    $('win-title').style.color = TEXT[c];
    $('win-sub').textContent = L(`共进行了 ${state.round} 轮、${state.moveNo} 次走棋。`, `${state.round} rounds and ${state.moveNo} moves in all.`);
    $('win-ranks').innerHTML = state.ranks.map((rc, k) =>
      `<li style="--pc:${B.HEX[rc]};--pt:${TEXT[rc]}"><span class="medal">${MEDAL[k] || k + 1}</span><i></i><b>${NAME(rc)}</b><small>${typeLabel(rc)}${seatKind(rc).startsWith('llm') ? ' · ' + escH(seatModel(rc)) : ''}${E.isDead(state, rc) ? L(' · 💀 失败', ' · 💀 out') : state.planes[rc].every((p) => p === E.FINISH) ? L(' · 全部到达终点', ' · all planes home') : L(' · 活到最后', ' · last one standing')}</small></li>`).join('');
    $('win-again').textContent = role ? L('返回到主菜单', 'Main menu') : L('再来一局', 'Play again');
    popWin();
  }

  // ---------- 触屏：点一下带说明（title）的东西，弹出说明；再点别处收起 ----------
  const tapTip = document.createElement('div');
  tapTip.className = 'tap-tip';
  tapTip.hidden = true;
  document.body.appendChild(tapTip);
  let tapTipTimer = 0;
  function hideTapTip() { tapTip.hidden = true; clearTimeout(tapTipTimer); }
  /** 找到点中的元素自己的说明：HTML 的 title 属性，或 SVG 里的 <title> 子元素 */
  function tipOf(t) {
    for (let n = t; n && n !== document.body; n = n.parentNode) {
      if (n.nodeType !== 1) continue;
      // 按钮、输入框、能出的卡、能走/能选的棋子：点了有自己的作用，不弹说明
      if (n.matches('button, input, select, textarea, label, a, .card.playable, .card-box, .chip-card[data-card], .pv-card[data-card], .card-row, .piece.movable, .piece.targetable, .pick-cell')) return null;
      if (n.getAttribute('title')) return n.getAttribute('title');
      if (n instanceof SVGElement) {
        const st = [...n.children].find((c) => c.tagName === 'title');
        if (st && st.textContent.trim()) return st.textContent;
      }
    }
    return null;
  }
  document.addEventListener('click', (e) => {
    if (!TOUCH()) return;
    const text = tipOf(e.target);
    if (!text) { hideTapTip(); return; }
    tapTip.textContent = text;
    tapTip.hidden = false;
    const w = tapTip.offsetWidth, h = tapTip.offsetHeight;
    const vw = window.innerWidth, vh = window.innerHeight;
    let x = Math.min(Math.max(8, e.clientX - w / 2), vw - w - 8);
    let y = e.clientY - h - 14;
    if (y < 8) y = Math.min(e.clientY + 18, vh - h - 8);
    tapTip.style.left = x + 'px';
    tapTip.style.top = y + 'px';
    clearTimeout(tapTipTimer);
    tapTipTimer = setTimeout(hideTapTip, 5000);
  }, true);   // 捕获阶段：在棋子、卡片自己的点击处理改掉状态之前判断
  window.addEventListener('scroll', hideTapTip, { passive: true, capture: true });

  document.addEventListener('keydown', (e) => {
    if (e.target && /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) return;   // 在输入框里打字（聊天、命令）不触发快捷键
    // 商店里的免费主义横幅：回车或空格使用，Esc 不用（商店不关）
    const fb = $('free-banner');
    if (!fb.hidden && !covered() && (e.key === 'Enter' || e.code === 'Space' || e.key === 'Escape') && !e.ctrlKey && !e.altKey && !e.metaKey) {
      e.preventDefault();
      if (!e.repeat) fb.querySelector(e.key === 'Escape' ? 'button.ghost' : 'button.primary').click();
      return;
    }
    // 提问弹窗的快捷键（按钮上标着）。用 Tab 选中了弹窗里的按钮时，回车、空格照常按那个按钮
    if (askDone && askKeys && !$('modal-ask').hidden) {
      const key = (e.shiftKey && e.key === 'Enter' ? 'Shift+' : '') + (e.code === 'Space' ? 'Space' : e.key);
      const onBtn = e.target.closest && e.target.closest('#modal-ask button') && (e.key === 'Enter' || e.code === 'Space');
      if (key in askKeys && !onBtn && !e.ctrlKey && !e.altKey && !e.metaKey) {
        e.preventDefault();
        if (!e.repeat) askDone(askKeys[key]);
        return;
      }
    }
    // 开局预览：回车或空格确认；卡片详情盖在上面时不管
    if ((e.key === 'Enter' || e.code === 'Space') && !$('modal-preview').hidden && !covered()) {
      e.preventDefault();
      if (!e.repeat && !$('pv-ok').hidden) $('pv-ok').click();
      return;
    }
    if (e.key === 'Escape') { if (!$('modal-card').hidden) closeModal('modal-card'); else if (targeting) endTargeting(null); else if (selCard !== null) selectCard(null); return; }
    // 拼点：空格开始转（热座里有几个真人就按几次，一次开一个），转完再按空格“继续”。别的窗口盖在上面时不管
    if (e.code === 'Space' && !$('modal-rolloff').hidden && ![...document.querySelectorAll('.modal:not([hidden])')].some((m) => m.id !== 'modal-rolloff')) {
      e.preventDefault();
      if (e.repeat) return;
      const go = document.querySelector('#modal-rolloff .wheel-go:not([hidden])');
      if (go) go.click();
      else if (!$('rolloff-ok').hidden) $('rolloff-ok').click();
      return;
    }
    if (!state || document.querySelector('.modal:not([hidden])')) return;
    if (e.code === 'Space') { e.preventDefault(); if (isHuman(E.currentColor(state))) doRoll(); }
    const k = Number(e.key);
    if (k >= 1 && k <= 4) onPieceClick(E.currentColor(state), k - 1);
  });

  // ======================== 语言 ========================
  /** 页面里写死的文字：元素带 data-en（英文 textContent）、data-en-html、data-en-title、data-en-ph（placeholder）；中文原文第一次切换时存下来 */
  function applyStatic() {
    const en = EN();
    document.documentElement.lang = en ? 'en' : 'zh-CN';
    document.body.classList.toggle('en', en);
    document.title = en ? 'Flying Chess · Card Edition' : '飞行棋 · 卡片版';
    document.querySelectorAll('[data-en]').forEach((n) => { if (n.dataset.zh === undefined) n.dataset.zh = n.textContent; n.textContent = en ? n.dataset.en : n.dataset.zh; });
    document.querySelectorAll('[data-en-html]').forEach((n) => { if (n.dataset.zhHtml === undefined) n.dataset.zhHtml = n.innerHTML; n.innerHTML = en ? n.dataset.enHtml : n.dataset.zhHtml; });
    document.querySelectorAll('[data-en-title]').forEach((n) => { if (n.dataset.zhTitle === undefined) n.dataset.zhTitle = n.title; n.title = en ? n.dataset.enTitle : n.dataset.zhTitle; });
    document.querySelectorAll('[data-en-ph]').forEach((n) => { if (n.dataset.zhPh === undefined) n.dataset.zhPh = n.placeholder; n.placeholder = en ? n.dataset.enPh : n.dataset.zhPh; });
    document.querySelectorAll('[data-en-aria]').forEach((n) => { if (n.dataset.zhAria === undefined) n.dataset.zhAria = n.getAttribute('aria-label'); n.setAttribute('aria-label', en ? n.dataset.enAria : n.dataset.zhAria); });
    document.querySelectorAll('.lang-btn').forEach((b) => { b.textContent = en ? '中文' : 'EN'; b.title = en ? '切换到中文' : 'Switch to English'; });
  }
  /** 切换语言：页面文字、棋盘标记、侧栏、卡片一览、设置窗口都重画；已写进对局记录的不改 */
  function relang() {
    applyStatic();
    if (!$('modal-cards').hidden) buildCardList();
    if (!$('modal-card').hidden) openCard(detailCard);
    refreshMenu();
    if (!$('modal-rooms').hidden) { openRooms(); }
    if (!state) return;
    renderMarks();
    layoutPieces(false);
    for (const k in ghosts) { ghosts[k].g.remove(); delete ghosts[k]; }
    syncGhosts();
    renderSide();
    if (!$('modal-setup').hidden) {
      const rows = [...document.querySelectorAll('#setup-rows .setup-row input')].map((i) => i.value);
      openSetup();
      document.querySelectorAll('#setup-rows .setup-row input').forEach((i, k) => { i.value = rows[k]; });
    }
    if (!$('modal-maps').hidden) renderMapList();
    if (!llmPick) $('llm-picked').textContent = L('（未选）', '(none)');
    if (!$('modal-llm').hidden) { renderLLMModels(); renderLLMList(); }
  }
  I18N.on(relang);
  document.querySelectorAll('.lang-btn').forEach((b) => { b.onclick = () => I18N.set(EN() ? 'zh' : 'en'); });

  // ======================== 启动 ========================
  applyStatic();
  drawBoard();
  drawDice(null);
  // 先放一个默认对局在背后，让棋盘不空
  state = E.createGame({ players: E.ORDER.map((c) => ({ color: c, type: 'human' })), firstColor: 'red', cards: false });
  createPieces();
  renderSide();
  // 刷新页面前在房间里：客人接着玩；房主的对局在页面里，刷新就没了，房间解散
  (async () => {
    const saved = NET.recall();
    if (saved && saved.token) {
      try {
        netInfo = await NET.info();
        netKind = saved.kind === 'net' ? 'net' : 'lan';
        NET.use(netKind, onWeb());
        const r = await NET.check(saved.token);
        if (!r.host) { enterRoom('guest', { id: r.id, pid: r.pid, token: saved.token }); return; }
        await NET.leaveToken(saved.token);
        toast(L('刷新页面后，你建的房间已经解散', 'Your room was closed when the page reloaded'));
      } catch (e) { /* 房间已经没了 */ }
      NET.forget();
    }
    openMenu();
  })();

  // 主菜单左下角显示版本号（网站上的加 online，见 refreshMenu）
  { const v = document.getElementById('menu-version'); if (v && !v.textContent) v.textContent = 'v' + E.VERSION; }

  // 调试用：控制台里可以 window.FXQ.debug.state 查看
  window.FXQ.debug = {
    get state() { return state; },
    set state(s) { state = s; layoutPieces(false); renderMarks(); renderSide(); setHighlights(); },
    next: () => next(),
    get busy() { return { busy, targeting: !!targeting, asking: !!askDone, storeView, thinking }; },
    set speed(v) { speed = v; },
    play: (evs) => play(evs),   // 调试动画：FXQ.debug.play([{type:'storeOpen',...}, ...])
    ask: (q) => answerAsk(q),   // 调试弹窗：FXQ.debug.ask({kind:'store', ...})
  };
})();
