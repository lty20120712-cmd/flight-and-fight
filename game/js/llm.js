/*
 * 真AI：通过 OpenRouter 调用大模型，作为真实玩家对战。
 * 每次需要做决定时，把规则、卡片、当前局面（只含这名玩家看得见的信息）和编号选项发给模型，
 * 模型简短分析后回一个 JSON：{"choice": 编号, "note": "给自己的备忘"}。
 * 模型可以来自 OpenRouter（要 API key），也可以是本机的 Codex 或 Claude Code（模型 id 写成
 * codex:模型@思考强度 / claude:模型@思考强度，由 serve.js 在本机跑 codex exec / claude -p，用你自己的额度）。
 * 调用失败、超时或回答无效时，这一步由内置电脑代打；连续失败 3 次，本局剩下的都交给内置电脑。
 */
(function (root, factory) {
  const E = root.FXQ ? root.FXQ.Engine : require('./engine.js');
  const AI = root.FXQ ? root.FXQ.AI : require('./ai.js');
  const api = factory(E, AI, root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else (root.FXQ = root.FXQ || {}).LLM = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (E, AI, root) {
  'use strict';

  const API = 'https://openrouter.ai/api/v1';
  const TIMEOUT = 90000;      // 一次调用最多等 90 秒
  const MAX_FAILS = 3;        // 连续失败这么多次，本局改由内置电脑代打
  const STORE_KEY = 'fxq.llm';

  // ======================== 设置（只存在本机浏览器里） ========================
  /** {key, remember, memory, models: [{id, name, prompt, completion, ctx}]}：models 是测试通过的模型；memory 整局记忆（默认开） */
  let cfg = { key: '', remember: true, memory: true, models: [] };
  function loadCfg() {
    try {
      const o = JSON.parse(root.localStorage.getItem(STORE_KEY) || '{}') || {};
      cfg = { key: o.key || '', remember: o.remember !== false, memory: o.memory !== false, models: Array.isArray(o.models) ? o.models : [] };
    } catch (e) { /* 没有 localStorage（node 测试）或读不到 */ }
    return cfg;
  }
  function saveCfg(next) {
    Object.assign(cfg, next || {});
    try {
      root.localStorage.setItem(STORE_KEY, JSON.stringify({ key: cfg.remember ? cfg.key : '', remember: cfg.remember, memory: cfg.memory, models: cfg.models }));
    } catch (e) { /* 存不了就算了 */ }
    return cfg;
  }
  const getCfg = () => cfg;
  /** 本机 Codex 的模型：codex:gpt-x@low；本机 Claude Code 的模型：claude:sonnet@low */
  const isCodex = (id) => typeof id === 'string' && id.startsWith('codex:');
  const isClaude = (id) => typeof id === 'string' && id.startsWith('claude:');
  /** 外部玩家（对局接口）：agent:player@any。题挂在 serve.js 上，由外部的人或程序答 */
  const isAgent = (id) => typeof id === 'string' && id.startsWith('agent:');
  const isLocal = (id) => isCodex(id) || isClaude(id) || isAgent(id);
  const AGENT_TIMEOUT = 60 * 60000;   // 外部玩家一步最多等 1 小时
  const localTimeout = (id, t = 190000) => (isAgent(id) ? AGENT_TIMEOUT : Math.max(t, 190000));
  function parseLocal(id) {
    const m = /^(codex|claude|agent):([^@]+)@(\w+)$/.exec(id || '');
    return m ? { kind: m[1], model: m[2], effort: m[3] } : null;
  }
  const parseCodex = (id) => { const c = parseLocal(id); return c && c.kind === 'codex' ? c : null; };
  const LOCAL_NAME = { codex: 'Codex', claude: 'Claude Code', agent: '外部玩家接口' };
  const shortName = (id) => {
    const m = cfg.models.find((x) => x.id === id);
    const n = (m && m.name) || id || '';
    return n.replace(/^[^:]+:\s*/, '');   // “OpenAI: GPT-x” → “GPT-x”
  };

  // ======================== OpenRouter ========================
  const fetchFn = (...a) => (H.fetch || root.fetch)(...a);
  /** 模型列表（不需要 key） */
  async function listModels() {
    const r = await fetchFn(API + '/models');
    if (!r.ok) throw new Error(`读取模型列表失败（HTTP ${r.status}）`);
    const j = await r.json();
    return (j.data || []).map((m) => ({
      id: m.id,
      name: m.name || m.id,
      ctx: m.context_length || 0,
      prompt: Number((m.pricing && m.pricing.prompt) || 0) * 1e6,          // 美元 / 百万 token
      completion: Number((m.pricing && m.pricing.completion) || 0) * 1e6,
    })).sort((a, b) => a.name.localeCompare(b.name));
  }
  function errText(status, j) {
    const msg = j && j.error && (j.error.message || j.error.code);
    if (status === 401) return 'API key 无效或已被停用';
    if (status === 402) return 'OpenRouter 账户余额不足';
    if (status === 404) return '找不到这个模型（或它不支持对话）' + (msg ? `：${msg}` : '');
    if (status === 429) return '请求太频繁，被限流了' + (msg ? `：${msg}` : '');
    return `HTTP ${status}` + (msg ? `：${msg}` : '');
  }
  // ---- 本机 Codex / Claude Code（通过 serve.js） ----
  /** 连不上本地服务器时说清楚怎么办 */
  function noServer(kind = 'codex') {
    const file = root.location && root.location.protocol === 'file:';
    return new Error((file ? '你是直接打开的 index.html，' : '本地服务器没在运行，') + `本机 ${LOCAL_NAME[kind]} 用不了。请双击 game 文件夹里的“启动游戏.bat”（或运行 node game/serve.js），在它打开的网页里玩`);
  }
  async function localStatus(kind) {
    let r;
    try { r = await fetchFn(`/api/${kind}/status`, { headers: { 'X-FXQ': '1' } }); } catch (e) { throw noServer(kind); }
    let j = null;
    try { j = await r.json(); } catch (e) { /* 不是 JSON */ }
    if (!r.ok || !j) throw new Error(r.status === 404 ? `要用 node game/serve.js 打开游戏，才能用本机 ${LOCAL_NAME[kind]}` : (j && j.error) || `HTTP ${r.status}`);
    return j;
  }
  const codexStatus = () => localStatus('codex');
  const claudeStatus = () => localStatus('claude');
  const agentStatus = () => localStatus('agent');
  /** input：一段文字，或对话消息数组（一次性调用时）；session 接着会话说，memory 开新会话 */
  async function codexChat(model, input, { session = null, memory = false, timeout = 190000, seat = '' } = {}) {
    const c = parseLocal(model);
    if (!c) throw new Error('本机模型名不对');
    const prompt = (typeof input === 'string' ? input : input.map((m) => m.content).join('\n\n'))
      + (c.kind === 'agent' ? '' : '\n\n（你现在只需要直接回答：不要运行任何命令，不要读写文件。）');
    const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => ctrl.abort(), timeout) : null;
    try {
      const r = await fetchFn(`/api/${c.kind}/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-FXQ': '1' },
        body: JSON.stringify({ model: c.model, effort: c.effort, prompt, session, memory, seat }),
        signal: ctrl ? ctrl.signal : undefined,
      });
      let j = null;
      try { j = await r.json(); } catch (e) { /* 不是 JSON */ }
      if (r.status === 404) throw new Error(`要用 node game/serve.js 打开游戏，才能用本机 ${LOCAL_NAME[c.kind]}`);
      if (!r.ok || !j) throw new Error((j && j.error) || `HTTP ${r.status}`);
      return { content: j.content || '', reasoning: '', usage: { prompt_tokens: j.tokens || 0, completion_tokens: 0 }, session: j.session || null };
    } catch (e) {
      if (e && e.name === 'AbortError') throw new Error(`等了 ${Math.round(timeout / 1000)} 秒没有回应`);
      if (e instanceof TypeError) throw noServer(c.kind);
      throw e;
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  /** 调一次对话；返回 {content, usage} */
  async function chat(key, model, messages, { maxTokens = 3000, timeout = TIMEOUT } = {}) {
    if (isLocal(model)) return codexChat(model, messages, { timeout: localTimeout(model, timeout) });
    const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => ctrl.abort(), timeout) : null;
    try {
      const r = await fetchFn(API + '/chat/completions', {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json', 'X-Title': 'FAF Flying Chess' },
        body: JSON.stringify({ model, messages, max_tokens: maxTokens, temperature: 0.6, usage: { include: true } }),
        signal: ctrl ? ctrl.signal : undefined,
      });
      let j = null;
      try { j = await r.json(); } catch (e) { /* 不是 JSON */ }
      if (!r.ok) throw new Error(errText(r.status, j));
      if (j && j.error) throw new Error(errText(j.error.code || 0, j));
      const msg = j && j.choices && j.choices[0] && j.choices[0].message;
      return { content: (msg && msg.content) || '', reasoning: (msg && msg.reasoning) || '', usage: (j && j.usage) || null };
    } catch (e) {
      if (e && e.name === 'AbortError') throw new Error(`等了 ${Math.round(timeout / 1000)} 秒没有回应`);
      if (e instanceof TypeError) throw new Error('连不上 OpenRouter（网络或跨域问题）');
      throw e;
    } finally {
      if (timer) clearTimeout(timer);
    }
  }
  /** 测试 key 和模型：发一句很短的话，能正常回应就算通过 */
  async function testModel(key, model) {
    if (!model) return { ok: false, msg: '还没选模型' };
    if (!key && !isLocal(model)) return { ok: false, msg: '还没填 API key' };
    if (isAgent(model)) {   // 外部玩家不能拿来测连接（要等人答），只看有没有人连着
      try { const st = await agentStatus(); return { ok: true, msg: st.msg, connected: st.connected }; } catch (e) { return { ok: false, msg: e.message }; }
    }
    const t0 = Date.now();
    try {
      await chat(key, model, [{ role: 'user', content: '这是连接测试，请只回复：OK' }], { maxTokens: 200, timeout: 60000 });
      return { ok: true, msg: `连接成功（${((Date.now() - t0) / 1000).toFixed(1)} 秒）`, ms: Date.now() - t0 };
    } catch (e) {
      return { ok: false, msg: e.message };
    }
  }

  // ======================== 界面传进来的帮助函数 ========================
  const H = {
    NAME: (c) => (E.COLORS[c] ? E.COLORS[c].name + '方' : c),
    ctxText: () => '',
    recent: () => [],                 // 最近的对局记录（纯文字）
    rules: () => '',                  // 规则要点（纯文字）
    onThought: () => {},              // (color, model, text)
    onFallback: () => {},             // (color, reason, gaveUp)
    onUsage: () => {},                // (color, info)
    onSay: () => {},                  // (color, text)：外部玩家想公开说的话
    fetch: null,
  };
  function init(h) { Object.assign(H, h || {}); }

  /** 本局的真AI玩家：color -> {model, fails, off, note, cost, calls} */
  let seats = {};
  /**
   * 本局开始：每名真AI 一个座位。整局记忆用到的：
   *   history 发过的话（OpenRouter，压缩版）；summary 太长时自己写的前情摘要；session Codex / Claude Code 会话 id；seq 上次看到的记录位置
   */
  function startGame(list) {
    seats = {};
    (list || []).forEach(({ color, model, ctx }) => {
      seats[color] = { model, ctx: ctx || 0, fails: 0, off: false, note: '', cost: 0, calls: 0, tokens: 0, history: [], summary: '', session: null, seq: 0, summaries: 0 };
    });
    // 有外部玩家：撤掉上一局还挂着的题
    if (Object.values(seats).some((x) => isAgent(x.model))) {
      Promise.resolve().then(() => fetchFn('/api/agent/reset', { method: 'POST', headers: { 'X-FXQ': '1' } })).catch(() => {});
    }
  }
  /** 存档里的真AI 座位：不含 API key；对话历史不存，读档后从对局记录和前情摘要接着来 */
  const exportSeats = () => Object.entries(seats).map(([color, x]) => ({ color, model: x.model, ctx: x.ctx, off: x.off, cost: x.cost, calls: x.calls, tokens: x.tokens, summary: x.summary }));
  function restoreSeats(list) {
    startGame(list);
    (list || []).forEach((x) => Object.assign(seats[x.color], { off: !!x.off, cost: x.cost || 0, calls: x.calls || 0, tokens: x.tokens || 0, summary: x.summary || '' }));
  }
  /** 这个座位不再由真AI 下（被房主踢出） */
  const dropSeat = (c) => { delete seats[c]; };
  /** 整局记忆开着吗（默认开） */
  const memoryOn = () => cfg.memory !== false;
  /** 记录里 since 之后的事（界面给的 recent 可以返回数组或 {lines, seq}） */
  function recentOf(state, me, since) {
    const r = H.recent(state, me, since);
    if (Array.isArray(r)) return { lines: r, seq: 0 };
    return r || { lines: [], seq: 0 };
  }
  const isLLM = (c) => !!(seats[c] && !seats[c].off);
  const seatInfo = (c) => seats[c] || null;

  // ======================== 规则、局面写成文字 ========================
  const CN = (c) => E.CARDS[c].name;
  const N = (c) => H.NAME(c);

  function cardList(state) {
    const classic = state.rules.mode === 'classic';
    return E.CARD_IDS.filter((id) => !(classic && E.isLettered(id))).map((id) => {
      const k = E.CARDS[id];
      const tags = [];
      if (k.react) tags.push('可在别人回合被动使用');
      if (k.forever) tags.push('一直持续');
      else if (k.dur >= 2) tags.push(`持续 ${k.dur} 轮`);
      if (k.basic) tags.push('基础卡');
      const banned = (state.ban || []).includes(id), doubled = (state.double || []).includes(id);
      if (banned) tags.push('本局被 Ban，卡池里没有');
      if (doubled) tags.push('本局数量翻倍');
      return `- ${k.name}（${k.no}，共 ${banned ? 0 : doubled ? k.count * 2 : k.count} 张${tags.length ? '，' + tags.join('，') : ''}）：${k.desc}${k.note ? `。补充：${k.note}` : ''}`;
    }).join('\n');
  }
  function traitList() {
    return E.TRAIT_IDS.map((id) => { const t = E.TRAITS[id]; return `- ${t.name}：${t.desc}${t.note ? `。补充：${t.note}` : ''}`; }).join('\n');
  }
  function boardText() {
    const col = [];
    for (let n = 1; n <= E.RING; n++) col.push(`${n}${E.COLORS[E.ringColor(n)].name}`);
    const lines = E.ORDER.map((c) => {
      const fl = E.FLY_LINES.find((l) => l.color === c);
      return `${N(c)}：起飞后第一格是 ${E.COLORS[c].first} 号格；跑道入口 ${E.ringNumber(c, E.ENTRY)} 号格；虚线从 ${fl.from} 号格飞到 ${fl.to} 号格；跑道 ${E.COLORS[c].letter}L1–${E.COLORS[c].letter}L${E.LANE_LEN}，然后是终点`;
    });
    return `外圈 1–${E.RING} 号格顺时针编号，格子颜色：${col.join(' ')}。\n${lines.join('\n')}。\n从起飞点到终点共 ${E.FINISH} 步。抽卡格：${E.CARD_CELLS.length ? E.CARD_CELLS.join('、') + ' 号格' : '这张地图没有'}。${E.mapId ? `这是玩家自制的地图。沿虚线飞时，会撞掉线下面这些格子上别人的飞机：${E.ORDER.map((c) => `${N(c)}的虚线经过 ${E.CROSS[c].map((x) => (x.n ? x.n + ' 号格' : E.COLORS[x.lane].letter + 'L' + (x.j + 1))).join('、') || '（没有格子）'}`).join('；')}。规则里写的格子编号如果和这里不一样，以这里为准。` : ''}`;
  }
  const TIPS = [
    '获胜思路（供参考，结合局面判断）：',
    '- 名次看谁先让 4 架飞机全部到终点' + '；FAF 模式下活到最后也能赢。',
    '- 走棋：优先撞回对手的飞机、到达终点、落在同色格跳格或沿虚线飞；避免停在对手飞机身后 1–6 格以内（容易被撞）。',
    '- 用卡：针对领先的对手（飞机走得最远、快要到终点的人）；留着“无懈可击”“反弹”应对别人针对你的关键卡。',
    '- 每回合最多用 2 张卡，手牌上限 8 张，快满时宁可先用掉价值低的卡。',
    '- 蹲补给格：飞机整回合停在 10/23/36/49 号格不动，回合结束会再抽一次卡（2 选 1）。场上有两架飞机时（“第二条路”“笨鸟先飞”），可以让一架一直蹲在补给格每回合拿卡，另一架往终点走；有飞机已经停在补给格时，“第二条路”特别值得用。蹲着的飞机要小心被撞。',
    '- FAF 模式：防御值 = 机库飞机数 × 15，飞机出机库越多越容易掉血；血量低时保留救命卡；卡片交易所促销买卡还要扣 60 血，血少时别买。',
    '- 金币：商店按卡片价值买卡、1 金币卖卡；交易所促销 1 金币一张；自由买卖时别人问价，出价远高于价值再卖。留一点金币应对「最后一舞」等。',
    '- 别人看不见的卡是灰色问号；你看不见的信息不要假设。',
  ].join('\n');

  function systemPrompt(state, me) {
    const mode = state.rules.mode === 'classic' ? '经典飞行棋（没有血量系统）' : 'FAF 模式（带血量系统）';
    return [
      `你在玩一款卡片版飞行棋，你是${N(me)}。本局：${mode}${state.rules.hidden ? '，开启卡片隐藏' : ''}${state.rules.twoLaps ? '，4号机跑两圈' : ''}${state.rules.traits ? '，开启特性卡' : ''}${state.rules.ban ? '，开启卡片随机 Ban（20 种卡本局卡池里没有，20 种数量翻倍，见卡片列表）' : ''}。`,
      '每次轮到你做决定时，我会给你当前局面和带编号的选项。请认真思考如何赢，然后用中文简短说明理由（不超过 80 字），',
      '最后一行只输出一个 JSON，例如 {"choice": 2, "note": "下回合优先撞蓝方3号机"}。',
      'choice 必须是给出的编号之一（要求多选时是编号数组）；note 是给下一次决策的自己看的备忘（可选，不超过 40 字）。',
      ...(seats[me] && isAgent(seats[me].model) ? ['你是通过对局接口接入的外部玩家。JSON 里还可以加 "say"：想对其他玩家公开说的一句话（可选，不超过 60 字），会显示在对局记录里，所有人都看得见，别把看不见的牌说漏了。'] : []),
      '', '# 规则', E.mapText(H.rules(state)) || '(见卡片说明)',
      '', '# 棋盘', boardText(),
      '', '# 全部卡片', E.mapText(cardList(state)),
      ...(state.rules.traits ? ['', '# 特性卡（开局每人选一张，整局有效）', traitList()] : []),
      '', '# ' + E.mapText(TIPS),
    ].join('\n');
  }

  function remaining(c, p) {
    if (p === E.FINISH) return 0;
    const r = E.relOf(p);
    if (r !== null) return E.FINISH - (r <= E.ENTRY ? r : r - E.RING);
    const ln = E.laneOf(c, p);
    if (ln && ln.lane === c) return E.LANE_LEN - ln.j;
    return null;
  }
  /** 灵魂的位置：外圈第几格 / 谁的跑道第几格，带离终点的步数 */
  function ghostWhere(c, pos) {
    const ln = E.laneOf(c, pos);
    const where = E.isOnRing(pos) ? `外圈 ${E.ringNumber(c, pos)} 号格` : ln ? `${N(ln.lane)}的跑道第 ${ln.j + 1} 格` : '终点跑道上';
    const left = remaining(c, pos);
    return where + (left !== null ? `（离终点 ${left} 步）` : '');
  }
  function placeText(state, c, i) {
    const p = state.planes[c][i];
    if (p === E.HANGAR) return '在机库';
    if (p === E.GONE) {
      const sp = state.effects.find((e) => e.card === 'spirit' && e.target === c && e.plane === i);
      return sp ? `已变成永久灵魂，在${ghostWhere(c, sp.pos)}（不算在途${E.loneGhost(state, c) === sp ? '；自家只剩它，掷骰直接走它，骰子类的卡对它生效' : ''}）` : '已变成永久灵魂';
    }
    if (E.atFCell(p)) return `停在${N(E.laneOf(c, p).lane)}的终点格上（还没到达）`;
    if (p === E.FINISH) return '已到终点';
    if (p === E.TAKEOFF) return `在起飞点（离终点 ${E.FINISH} 步）`;
    let s;
    const ln = E.laneOf(c, p);
    if (E.isOnRing(p)) s = `在外圈 ${E.ringNumber(c, p)} 号格`;
    else if (ln) s = `在${N(ln.lane)}的跑道第 ${ln.j + 1} 格`;
    else s = '在场上';
    const tags = [];
    if (E.lapRule(state, c, i) && !ln) {
      const n = state.passes[c][i];
      tags.push(n < E.LAPS ? `跑两圈规则：已经过自家跑道入口 ${n} 次，第 ${E.LAPS} 次经过入口才拐进跑道` : '跑两圈规则：两圈已跑完，下次到自家跑道入口就拐进去');
    } else {
      const left = remaining(c, p);
      if (left !== null) s += `（离终点 ${left} 步）`;
    }
    if (state.rev[c][i]) tags.push('倒着走');
    if (state.frozen[c][i]) tags.push('被冻住');
    if (E.isHidden(state, c, i)) tags.push('隐形');
    const soul = state.effects.find((e) => e.card === 'soul' && e.target === c && e.plane === i && e.pos !== undefined && e.pos !== null);
    if (soul) tags.push(`灵魂出窍：灵魂在${ghostWhere(c, soul.pos)}`);
    if ((state.danger || []).some((d) => d.color === c && d.plane === i)) tags.push('停在险路上');
    return s + (tags.length ? '，' + tags.join('，') : '');
  }
  const pieceText = (state, c, i) => `${N(c)} ${i + 1} 号机（${placeText(state, c, i)}）`;
  function fxText(e) {
    const left = e.left >= E.FOREVER ? '一直有效' : e.left === null ? '本回合' : `剩 ${e.left - (e.late || 0)} 轮`;
    return `${CN(e.card)}${e.plane !== undefined && e.plane !== null ? `（${e.plane + 1} 号机）` : ''}${e.by !== e.target ? `，${N(e.by)}用的` : ''}，${left}`;
  }

  function describe(state, me) {
    const out = [];
    const hp = state.rules.hp;
    out.push(`第 ${state.round} 轮，现在是${N(E.currentColor(state))}的回合（阶段：${{ mulligan: '开局换牌', start: '回合开始，可以用卡', roll: '掷骰', move: '走棋', over: '结束' }[state.phase] || state.phase}）。`);
    for (const { color: c } of state.players) {
      const head = `## ${N(c)}${c === me ? '（你）' : ''}`;
      const lines = [head];
      if (state.ranks.includes(c)) lines.push(`已经排名第 ${state.ranks.indexOf(c) + 1}`);
      if (E.isDead(state, c)) lines.push('血量归 0，已失败');
      if (hp) lines.push(`血量 ${state.hp[c]}/${state.maxHp[c]}，防御值 ${E.defense(state, c).value}`);
      const tr = state.traits && state.traits[c];
      if (tr) lines.push(`特性：${E.TRAITS[tr].name}（${E.TRAITS[tr].desc}）${tr === 'pie' && E.pieWait(state, c) ? '，还在等对手的飞机到终点' : ''}`);
      if (state.coins) lines.push(state.coins[c] < 0 ? `金币 ${state.coins[c]} 枚（负数：正常掷骰不走棋，每掷一次偿还 1 金币，直到不小于 0）` : `金币 ${state.coins[c]} 枚`);
      lines.push('飞机：' + state.planes[c].map((_, i) => `${i + 1} 号机${placeText(state, c, i)}`).join('；'));
      if (state.rules.cards) {
        const vis = E.visibleHand(state, me, c);
        if (c === me) {
          const flags = state.rules.hidden ? E.secretFlags(state, c) : vis.map(() => false);
          lines.push(`手牌 ${vis.length} 张：` + (vis.length ? vis.map((k, i) => CN(k) + (state.rules.hidden ? (flags[i] ? '[别人看不见]' : '[公开]') : '')).join('、') : '无'));
        } else {
          const open = vis.filter(Boolean);
          lines.push(`手牌 ${vis.length} 张` + (open.length ? `，看得见的：${open.map(CN).join('、')}` : '') + (vis.length > open.length ? `，看不见 ${vis.length - open.length} 张` : ''));
        }
      }
      const fx = state.effects.filter((e) => e.target === c);
      if (fx.length) lines.push('身上的效果：' + fx.map(fxText).join('；'));
      if (state.skips[c]) lines.push(`要跳过 ${state.skips[c]} 个回合`);
      out.push(lines.join('\n'));
    }
    const field = [];
    const chests = state.chests.slice().concat((state.fakes || []).filter((f) => f.by !== me).map((f) => f.cell)).sort((a, b) => a - b);
    if (chests.length) field.push(`宝箱：${chests.join('、')} 号格`);
    const mine = (state.fakes || []).filter((f) => f.by === me);
    if (mine.length) field.push(`你放的假宝箱（别人看来是宝箱）：${mine.map((f) => f.cell).join('、')} 号格`);
    if ((state.supplies || []).length) field.push(`基础卡补给点：${state.supplies.join('、')} 号格`);
    if ((state.shops || []).length) field.push(`卡片商店格（停上去随机刷 8 张卡，按卡片价值用金币买；也能 1 金币卖一张手牌）：${state.shops.join('、')} 号格`);
    if ((state.coinPiles || []).length) field.push(`散落的金币（停上去得 2~4 金币）：${state.coinPiles.join('、')} 号格`);
    if (E.slumped(state)) field.push(`经济大萧条中（被关住的：${[...new Set(state.effects.filter((e) => e.card === 'slump').map((e) => N(e.target)))].join('、')}）：${E.slumped(state, me) ? '你现在不能用' : '你不受影响，照常能用'}商店、交易所、10/23/36/49、补给点、据点`);
    if (E.hubOn(state)) field.push('四通八达中：所有终点格互通，没有终点回退');
    const shut = E.ORDER.filter((l) => E.closedF(state, l));
    if (shut.length) field.push(`被绝望时刻关闭的终点：${shut.map(N).join('、')}`);
    if ((state.forts || []).length) field.push(`本轮开放的据点（停在该色跑道 L3 得 1 张卡）：${state.forts.map(N).join('、')}跑道`);
    const traps = { block: '路障', ice: '冰障', bomb: '炸弹', thin: '险路' };
    if (state.barriers.length) field.push('陷阱：' + state.barriers.map((b) => `${b.cell} 号格${traps[b.kind] || b.kind}（${N(b.by)}放的）`).join('；'));
    if (field.length) out.push('## 场上\n' + field.join('\n'));
    if (!memoryOn()) {   // 整局记忆时，发生过的事和自己的想法都在对话里，不用再附
      const rec = recentOf(state, me, 0).lines.slice(-16);
      if (rec.length) out.push('## 最近发生的事\n' + rec.join('\n'));
      const seat = seats[me];
      if (seat && seat.note) out.push(`## 你上次的备忘\n${seat.note}`);
    }
    return out.join('\n\n');
  }

  // ======================== 问模型 ========================
  /** 从回答里找最后一个 JSON */
  function parseAnswer(text) {
    const all = text.match(/\{[^{}]*\}/g) || [];
    for (let k = all.length - 1; k >= 0; k--) {
      try {
        const j = JSON.parse(all[k]);
        if (j && 'choice' in j) return { choice: j.choice, note: typeof j.note === 'string' ? j.note : '', say: typeof j.say === 'string' ? j.say : '', why: text.slice(0, text.lastIndexOf(all[k])).trim() };
      } catch (e) { /* 继续找 */ }
    }
    const m = text.match(/choice\D{0,6}(\d+)/i);
    if (m) return { choice: Number(m[1]), note: '', why: text.slice(0, m.index).trim() };
    return null;
  }
  const clean = (s) => String(s || '').replace(/```[a-z]*|```/g, '').replace(/\s+/g, ' ').trim();

  /**
   * 让模型从 options（[{text, value}]）里选。multi：可多选（返回 value 数组），min 为至少选几个。
   * 失败时抛出异常，由调用方改用内置电脑。
   */
  async function decide(state, me, question, options, { multi = false, min = 0 } = {}) {
    const seat = seats[me];
    if (!seat || seat.off) throw new Error('不是真AI玩家');
    if (!cfg.key && !isLocal(seat.model)) throw new Error('没有 API key');
    const list = options.map((o, k) => `${k}. ${o.text}`).join('\n');
    const askText = `# 现在要你决定\n${question}\n${list}\n\n`
      + (multi ? `可以多选（至少 ${min} 个），choice 写编号数组，例如 {"choice": [0, 2]}。` : 'choice 写一个编号。');
    const r = memoryOn() ? await askWithMemory(state, me, seat, askText) : await chat(cfg.key, seat.model, [
      { role: 'system', content: systemPrompt(state, me) },
      { role: 'user', content: `${describe(state, me)}\n\n${askText}` },
    ]);
    seat.calls++;
    if (r.usage) {
      seat.tokens += (r.usage.prompt_tokens || 0) + (r.usage.completion_tokens || 0);
      if (typeof r.usage.cost === 'number') seat.cost += r.usage.cost;
      H.onUsage(me, { cost: seat.cost, tokens: seat.tokens, calls: seat.calls });
    }
    const a = parseAnswer(r.content || '') || parseAnswer(r.reasoning || '');
    if (!a) throw new Error('回答里没有找到选择');
    let pick;
    if (multi) {
      const raw = (Array.isArray(a.choice) ? a.choice : [a.choice]).map(Number);
      const arr = raw.filter((k) => Number.isInteger(k) && k >= 0 && k < options.length);
      if (arr.length < raw.length) throw new Error(`选了不存在的编号 ${JSON.stringify(a.choice)}`);
      if (arr.length < min) throw new Error('选的数量不够');
      pick = [...new Set(arr)].map((k) => options[k].value);
    } else {
      const k = Number(a.choice);
      if (!(Number.isInteger(k) && k >= 0 && k < options.length)) throw new Error(`选了不存在的编号 ${a.choice}`);
      pick = options[k].value;
    }
    seat.fails = 0;
    if (a.note) seat.note = clean(a.note).slice(0, 60);
    if (a.say && isAgent(seat.model)) H.onSay(me, clean(a.say).slice(0, 120));
    const why = clean(a.why || r.content).slice(0, 140);
    H.onThought(me, seat.model, why || '（没有说明）');
    return pick;
  }
  // ======================== 整局记忆 ========================
  const MEMORY_INTRO = [
    '',
    '# 这是一整局的连续对话',
    '规则、棋盘和全部卡片只在这里给一次，请记住它们。之后每次轮到你做决定，我只告诉你：自你上次决定以来发生了什么、当前局面、这次的选项。',
    '你之前每一步的想法都在这段对话里。请把整局当成一个整体：记住对手用过什么卡、手里大概还剩什么、谁在领先，形成并调整你的长期计划。',
  ].join('\n');

  /** 这一步要发的话：上次以来发生的事 + 当前局面 + 选项 */
  function turnText(state, me, seat, askText) {
    const r = recentOf(state, me, seat.seq);
    const news = r.lines.slice(-60);
    return {
      seq: r.seq || seat.seq,   // 这一步成功后才记下，失败了下次还会把这些事告诉它
      full: `# 自你上次做决定以来\n${news.length ? news.join('\n') : '（没有新的记录）'}\n\n# 当前局面\n${describe(state, me)}\n\n${askText}`,
      // 留在对话历史里的压缩版：不带整个局面（局面每次都会重新给），省 token
      short: `# 自你上次做决定以来\n${news.length ? news.join('\n') : '（没有新的记录）'}\n\n${askText}`,
    };
  }

  async function askWithMemory(state, me, seat, askText) {
    const t = turnText(state, me, seat, askText);
    if (isLocal(seat.model)) {
      // Codex / Claude Code：第一次开会话并给规则，之后接着这个会话说（它们自己会压缩过长的上下文）
      if (seat.session) {
        try { const r = await codexChat(seat.model, t.full, { session: seat.session, seat: N(me), timeout: localTimeout(seat.model) }); seat.seq = t.seq; return r; } catch (e) {
          if (!/会话|session|not found|找不到/i.test(e.message)) throw e;
          seat.session = null;   // 会话丢了：重新开一个，下面会把规则再给一次
        }
      }
      const first = `${systemPrompt(state, me)}\n${MEMORY_INTRO}${seat.summary ? `\n\n# 前情摘要（你自己写的）\n${seat.summary}` : ''}\n\n${t.full}`;
      const r = await codexChat(seat.model, first, { memory: true, seat: N(me), timeout: localTimeout(seat.model) });
      if (r.session) seat.session = r.session;
      seat.seq = t.seq;
      return r;
    }
    // OpenRouter：自己保存对话，每次把整段发过去（模型服务商会缓存不变的前缀）
    const msgs = memoryMessages(state, me, seat);
    msgs.push({ role: 'user', content: t.full });
    const r = await chat(cfg.key, seat.model, msgs);
    seat.history.push({ role: 'user', content: t.short }, { role: 'assistant', content: r.content || '' });
    seat.seq = t.seq;
    await trimHistory(state, me, seat);
    return r;
  }
  /** 系统提示（规则只给一次）+ 前情摘要 + 历史对话。Anthropic 的模型要标出缓存位置 */
  function memoryMessages(state, me, seat) {
    const sys = `${systemPrompt(state, me)}\n${MEMORY_INTRO}`;
    const cache = /^anthropic\//.test(seat.model);
    const msgs = [{ role: 'system', content: cache ? [{ type: 'text', text: sys, cache_control: { type: 'ephemeral' } }] : sys }];
    if (seat.summary) msgs.push({ role: 'user', content: `# 前情摘要（之前的对局，你自己写的）\n${seat.summary}` }, { role: 'assistant', content: '好的，我记得。' });
    seat.history.forEach((m, k) => {
      const last = cache && k === seat.history.length - 1;
      msgs.push(last ? { role: m.role, content: [{ type: 'text', text: m.content, cache_control: { type: 'ephemeral' } }] } : { ...m });
    });
    return msgs;
  }
  const histChars = (seat) => seat.history.reduce((a, m) => a + m.content.length, 0) + seat.summary.length;
  /**
   * 对话太长（超过模型上下文的一半左右）：让模型把较早的一半写成前情摘要，删掉那一半。
   * 写摘要失败就直接删掉较早的部分。
   */
  async function trimHistory(state, me, seat) {
    const budget = Math.min(Math.max(seat.ctx || 128000, 16000) * 0.5, 200000);   // 按“1 个字约 1 个 token”粗算
    if (histChars(seat) + 12000 < budget) return;
    const cut = Math.max(2, Math.floor(seat.history.length / 2 / 2) * 2);   // 成对删
    const old = seat.history.slice(0, cut);
    try {
      const msgs = memoryMessages(state, me, { ...seat, history: old });
      msgs.push({ role: 'user', content: '对话太长了，较早的部分要删掉。请把到目前为止你需要记住的东西写成一份前情摘要（不超过 500 字）：各方进度和威胁、对手用过和可能还握着的关键卡、你的长期计划。只输出摘要本身。' });
      const r = await chat(cfg.key, seat.model, msgs, { maxTokens: 1500 });
      const text = clean(r.content).slice(0, 1500);
      if (text) seat.summary = text;
      seat.summaries++;
    } catch (e) { /* 写不出摘要就算了，照样删 */ }
    seat.history = seat.history.slice(cut);
  }

  /** 出错就换内置电脑；连续出错太多次，本局剩下的都交给内置电脑 */
  async function guarded(me, run, fallback) {
    const seat = seats[me];
    if (!seat || seat.off) return fallback();
    try {
      return await run();
    } catch (e) {
      seat.fails++;
      const gaveUp = seat.fails >= MAX_FAILS;
      if (gaveUp) seat.off = true;
      H.onFallback(me, e.message || String(e), gaveUp);
      return fallback();
    }
  }

  // ======================== 各种决定 ========================
  const TRAP_WHAT = { block: '路障', ice: '冰障', bomb: '炸弹', thin: '险路', gift: '宝箱', fake: '假宝箱' };
  function cellNote(state, n, me) {
    const notes = [];
    if (state.chests.includes(n)) notes.push('宝箱');
    if ((state.fakes || []).some((f) => f.cell === n && f.by === me)) notes.push('你的假宝箱');
    else if ((state.fakes || []).some((f) => f.cell === n)) notes.push('宝箱');
    if ((state.supplies || []).includes(n)) notes.push('补给点');
    if ((state.shops || []).includes(n)) notes.push('商店格');
    if (E.CARD_CELLS.includes(n)) notes.push('抽卡格');
    state.barriers.filter((b) => b.cell === n).forEach((b) => notes.push(TRAP_WHAT[b.kind] || b.kind));
    for (const { color: c } of state.players) state.planes[c].forEach((p, i) => { if (E.isOnRing(p) && E.ringNumber(c, p) === n) notes.push(`${N(c)}${i + 1}号机`); });
    return `${n} 号格${notes.length ? `（${notes.join('、')}）` : ''}`;
  }

  /** 一张卡的所有用法（目标组合）；格子类的先不展开，选了卡再问格子 */
  function playOptions(state, me) {
    const hand = state.hands[me];
    const opts = [];
    const seen = new Set();
    hand.forEach((card, idx) => {
      if (seen.has(card)) return;   // 同名卡只列一次
      seen.add(card);
      const o = E.cardOptions(state, me, card);
      if (!o.ok) return;
      const base = { type: 'play', index: idx };
      const name = `使用「${CN(card)}」`;
      switch (o.target) {
        case 'none': opts.push({ text: name, value: base }); break;
        case 'value': (o.choices || [1, 2, 3, 4, 5, 6]).forEach((v) => opts.push({ text: `${name}，点数定为 ${v}`, value: { ...base, value: v } })); break;
        case 'player': o.choices.forEach((c) => opts.push({ text: `${name}，目标：${c === me ? '自己' : N(c)}`, value: { ...base, target: c } })); break;
        case 'effect': state.effects.filter((e) => o.choices.includes(e.uid)).forEach((e) => opts.push({ text: `${name}，选${e.target === 'all' ? '全场' : e.card === 'despair' ? N(e.target) + '终点' : N(e.target) + '身上'}的「${fxText(e)}」`, value: { ...base, effect: e.uid } })); break;
        case 'piece': case 'enemyPiece':
          o.choices.forEach((p) => opts.push({ text: `${name}，目标：${pieceText(state, p.color, p.plane)}`, value: { ...base, target: p.color, plane: p.plane } }));
          break;
        case 'ownPiece': o.choices.forEach((i) => opts.push({ text: `${name}，自家 ${pieceText(state, me, i)}`, value: { ...base, plane: i } })); break;
        case 'handCard':
          o.choices.filter((k) => k !== idx).forEach((k) => opts.push({ text: `${name}，把手牌「${CN(hand[k])}」变成遥控骰子`, value: { ...base, pick: k } }));
          break;
        case 'swap': case 'fight':
          o.choices.forEach((i) => o.enemies.forEach((p) => opts.push({
            text: `${name}：自家 ${i + 1} 号机（${placeText(state, me, i)}）${o.target === 'fight' ? '和' : '与'} ${pieceText(state, p.color, p.plane)}${o.target === 'fight' ? '打架' : '交换位置'}`,
            value: { ...base, plane: i, target: p.color, plane2: p.plane },
          })));
          break;
        case 'lane': o.choices.forEach((c) => opts.push({ text: `${name}，关闭${N(c)}的终点`, value: { ...base, target: c } })); break;
        case 'board': o.choices.forEach((x) => opts.push({ text: `${name}，去掉 ${(x.cells || [x.cell]).join('、')} 号格的${x.what === 'trap' ? ({ block: '路障', ice: '冰障', bomb: '炸弹', thin: '险路' }[x.kind] || '陷阱') : x.what === 'chest' ? '宝箱' : '散落金币'}`, value: { ...base, cell: x.cell, what: x.what } })); break;
        case 'handCards': opts.push({ text: `${name}（选了再挑要换掉的 1~${o.max} 张手牌）`, value: { ...base, later: 'handCards', card } }); break;
        case 'cell': case 'cell2': case 'pieceCell':
          opts.push({ text: `${name}（选了再挑位置）`, value: { ...base, later: o.target, card } });
          break;
        default:
      }
    });
    return opts;
  }

  async function chooseCard(state) {
    const me = E.currentColor(state);
    return guarded(me, async () => {
      if (!E.canPlayCards(state, me)) return null;
      const opts = playOptions(state, me);
      if (!opts.length) return null;
      const all = [{ text: '不用卡了，直接掷骰子', value: null }, ...opts];
      let a = await decide(state, me, `回合开始，掷骰前还能用 ${2 - state.ti.cards} 张卡。要用哪张？`, all);
      if (!a || !a.later) return a;
      const o = E.cardOptions(state, me, a.card);
      const base = { type: 'play', index: a.index };
      if (a.later === 'handCards') {
        const picks = await decide(state, me, `「${CN(a.card)}」：选要换掉的手牌（1~${o.max} 张），先抽同样张数的新卡，再把它们放回卡池。`, state.hands[me].map((c, k) => (k === a.index ? null : { text: `换掉「${CN(c)}」`, value: k })).filter(Boolean), { multi: true, min: 1 });
        return { ...base, picks: (Array.isArray(picks) ? picks : [picks]).slice(0, o.max) };
      }
      if (a.later === 'pieceCell') {
        const p = await decide(state, me, `「${CN(a.card)}」：先选要传送的飞机。`, o.choices.map((x) => ({ text: pieceText(state, x.color, x.plane), value: x })));
        const n = await decide(state, me, `「${CN(a.card)}」：再选外圈落点。`, o.cells.map((c) => ({ text: cellNote(state, c, me), value: c })));
        return { ...base, target: p.color, plane: p.plane, cell: n };
      }
      const what = a.later === 'cell2' ? '（险路放在这一格和顺时针下一格）' : `放${TRAP_WHAT[a.card] || ''}`;
      const n = await decide(state, me, `「${CN(a.card)}」：选外圈上的一格${what}。`, o.choices.map((c) => ({ text: cellNote(state, c, me), value: c })));
      return { ...base, cell: n };
    }, () => AI.chooseCard(state));
  }

  /** 预演一步走棋，写成一句话 */
  function moveText(state, me, plane) {
    const view = clone4(state, me);
    let r;
    try { r = E.applyMove(view, plane); } catch (e) { return `${plane + 1} 号机`; }
    const parts = [];
    for (const ev of r.events) {
      if (ev.type === 'takeoff' && ev.color === me) parts.push('起飞');
      if (ev.type === 'jump' && ev.color === me) parts.push('跳格');
      if (ev.type === 'fly' && ev.color === me) parts.push('沿虚线飞');
      if (ev.type === 'capture' && ev.color === me) parts.push('撞回 ' + ev.victims.map((v) => `${N(v.color)}${v.plane + 1}号机`).join('、'));
      if (ev.type === 'finish' && ev.color === me) parts.push('到达终点');
      if (ev.type === 'chest' && ev.color === me) parts.push('开宝箱');
      if (ev.type === 'cardCell' && ev.color === me) parts.push('停在抽卡格');
      if (ev.type === 'supply' && ev.color === me) parts.push('停在补给点');
      if (ev.type === 'barrierHit' && ev.color === me) parts.push('碰到陷阱');
      if (ev.type === 'bombed' && ev.color === me) parts.push('被炸回去');
    }
    const after = placeText(r.state, me, plane);
    return `${plane + 1} 号机（${placeText(state, me, plane)}）→ ${after}${parts.length ? '：' + [...new Set(parts)].join('，') : ''}`;
  }
  /** 只保留自己知道的假宝箱 */
  function clone4(state, me) {
    if (!(state.fakes || []).some((x) => x.by !== me)) return state;
    const v = E.clone(state);
    v.fakes = v.fakes.filter((x) => x.by === me);
    return v;
  }

  async function chooseMove(state) {
    const me = E.currentColor(state);
    return guarded(me, async () => {
      const planes = [...new Set(state.legal.map((m) => m.plane))];
      return decide(state, me, `骰子是 ${state.dice}，这次走 ${state.steps} 步。走哪架飞机？`, planes.map((p) => {
        const again = !state.ti.sixAgain ? '' : state.legal.find((m) => m.plane === p).kind === 'takeoff' ? '（守旧者：选起飞就不续掷）' : '（守旧者：走完再掷一次）';
        return { text: moveText(state, me, p) + again, value: p };
      }));
    }, () => AI.chooseMove(state));
  }

  async function chooseRoll(state, pair) {
    const me = E.currentColor(state);
    return guarded(me, async () => {
      if (pair) return decide(state, me, `「三心二意」掷出了 ${pair[0]} 和 ${pair[1]}，选一个作为这次的点数。`, pair.map((v) => ({ text: `${v} 点`, value: v })));
      return decide(state, me, '「随心所欲」：这次掷骰的点数由你定。', E.dieValues(state, me).map((v) => ({ text: `${v} 点`, value: v })));
    }, () => AI.chooseRoll(state, pair));
  }

  /** 呼风唤雨：自己定步数 */
  async function chooseSteps(state) {
    const me = E.currentColor(state);
    return guarded(me, async () => {
      const max = E.windMax(state, me);
      const opts = [];
      for (let n = 1; n <= max; n++) {
        let txt = `走 ${n} 步，付 ${n} 金币`;
        try {
          const s2 = E.resolve(clone4(state, me), { type: 'roll', steps: n }).state;
          if (s2.phase === 'move') txt += '：' + [...new Set(s2.legal.map((m) => m.plane))].map((p) => moveText(s2, me, p)).join('；');
        } catch (e) { /* 忽略 */ }
        opts.push({ text: txt, value: n });
      }
      return decide(state, me, `「呼风唤雨」：这次不掷骰，自己定走几步（每步 1 金币，不吃加成，不受适得其反影响）。你有 ${state.coins[me]} 金币。`, opts);
    }, () => AI.chooseSteps(state));
  }

  async function mulligan(state, me) {
    return guarded(me, async () => {
      const hand = state.hands[me];
      if (!hand.length) return [];
      const opts = hand.map((c, i) => ({ text: `换掉「${CN(c)}」`, value: i }));
      return decide(state, me, '开局换牌（只有这一次）：选要放回卡池重新抽的牌，可以一张都不换（choice 写 []）。', opts, { multi: true, min: 0 });
    }, () => AI.mulligan(state, me));
  }

  async function answer(state, ask) {
    const me = ask.player;
    return guarded(me, () => answerLLM(state, ask), () => AI.answer(state, ask));
  }
  async function answerLLM(state, q) {
    const me = q.player;
    switch (q.kind) {
      case 'react': {
        if (q.card === 'together') {
          const c = q.ctx;
          const what = { coins: `少了 ${c.amount} 金币`, hp: `扣了 ${c.amount} 血`, hangar: '有飞机回了机库', takeoff: '有飞机被送回起飞点' }[c.what];
          return decide(state, me, `你刚刚${what}${c.what === 'hangar' || c.what === 'takeoff' ? (c.collision ? '（碰撞）' : '（不是碰撞）') : ''}。要用「有难同当」让一名玩家受到同样的损失吗？`,
            [{ text: '不用', value: false }, ...c.choices.map((p) => ({ text: `拉${N(p)}下水`, value: p }))]);
        }
        const opts = q.options || [q.card];
        const choice = await decide(state, me, `${H.ctxText(q.ctx)}。你要用卡回应吗？`,
          [{ text: '不用', value: false }, ...opts.map((c) => ({ text: `使用「${CN(c)}」：${E.CARDS[c].desc}`, value: c }))]);
        if (!choice) return false;
        return q.options ? choice : true;
      }
      case 'trait':
        return decide(state, me, `开局选特性卡（整局有效，选过的别人不能再选）。顺序：${q.order.map(N).join(' → ')}。`, q.options.map((id) => ({ text: `${E.TRAITS[id].name}：${E.TRAITS[id].desc}${E.TRAITS[id].note ? `（${E.TRAITS[id].note}）` : ''}`, value: id })));
      case 'togetherPlane':
        return decide(state, me, `「有难同当」：选${N(q.color)}的哪架飞机？`, q.choices.map((i) => ({ text: pieceText(state, q.color, i), value: i })));
      case 'steal':
        return decide(state, me, `「拿来主义·PRO版」：从${N(q.from)}的手牌里拿一张。`, q.options.map((c, k) => ({ text: c ? `「${CN(c)}」` : '一张看不见的牌（盲拿）', value: k })));
      case 'bouncePlane':
        return decide(state, me, `${H.ctxText(q.ctx)}。反弹给${N(q.color)}的哪架飞机？`, q.choices.map((i) => ({ text: pieceText(state, q.color, i), value: i })));
      case 'save':
        return decide(state, me, '你的血量归 0 了！用救命卡吗？不用就失败。',
          [{ text: '不用（失败）', value: false }, ...q.options.map((c) => ({ text: `使用「${CN(c)}」：${E.CARDS[c].desc}`, value: c }))]);
      case 'discardMany':
        return decide(state, me, `「无奈之举」：选要丢掉的牌（至少 ${q.min} 张），每张回复 ${q.per} 血。`, q.options.map((c, k) => ({ text: `丢掉「${CN(c)}」`, value: k })), { multi: true, min: q.min || 1 });
      case 'shop':
      {
        const costs = q.costs || q.options.map(() => q.cost);
        return decide(state, me, `卡片交易所促销：价值 2–3 的卡 1 金币，4–5 的 2 金币，6 及以上 3 金币${q.hpCost ? `，另扣 ${q.hpCost} 血（你现在 ${q.hp} 血）` : ''}，最多买 1 张。你有 ${q.coins} 金币。顺序：${q.order.map(N).join(' → ')}。`,
          [{ text: '不买', value: -1 }, ...q.options.map((c, k) => (costs[k] <= Math.max(0, q.coins) || q.credit ? { text: `「${CN(c)}」现价 ${costs[k]} 金币（原价 ${q.prices[k]}）${costs[k] > Math.max(0, q.coins) ? '，钱不够，要用「超前消费」欠着买' : ''}：${E.CARDS[c].desc}`, value: k } : null)).filter(Boolean)]);
      }
      case 'store': {
        const hand = state.hands[me];
        const opts = [{ text: '离开商店', value: null }];
        const offTag = (k) => (q.offs && q.offs[k] ? `（打折 −${q.offs[k]}%，原价 ${q.values[k]}）` : '');
        if (q.free) opts.push({ text: `用「免费主义」退回刚买「${CN(q.free.card)}」花的 ${q.free.cost} 金币（不用的话，做别的事就算放弃）`, value: { free: true } });
        if (q.refresh) opts.push({ text: '「小机灵鬼」：刷新货架，现在的卡全部换成卡池里的新卡（免费，只能在买卖之前用一次）', value: { refresh: true } });
        q.offers.forEach((c, k) => { if (q.prices[k] <= Math.max(0, q.coins) || q.credit) opts.push({ text: `买「${CN(c)}」，${q.prices[k]} 金币${offTag(k)}${q.prices[k] > Math.max(0, q.coins) ? '（钱不够，要用「超前消费」欠着买）' : ''}：${E.CARDS[c].desc}`, value: { buy: k } }); });
        hand.forEach((c, k) => opts.push({ text: `卖掉手牌「${CN(c)}」，得 ${q.sell} 金币`, value: { sell: k } }));
        return decide(state, me, `你在${q.src === 'portable' ? '便携' : ''}卡片商店，有 ${q.coins} 金币。货架：${q.offers.map((c, k) => `「${CN(c)}」${q.prices[k]}${offTag(k)}`).join('、')}。一次做一件事，做完会再问你，直到离开。`, opts);
      }
      case 'pity':
        return decide(state, me, q.why === 'hit' ? '你本局第一次有飞机被撞回机库，选一样补偿。' : '连续 6 次没掷出 6，选一样补偿。', [{ text: '随机一张卡', value: 0 }, { text: `${q.amount} 金币`, value: 1 }]);
      case 'trade':
        return decide(state, me, `卡片交易所·自由买卖：你可以向对手问价一张卡（只有一次机会），先按卡片价值出价，被拒可以加价到 2 倍。你有 ${q.coins} 金币。`,
          [{ text: '跳过', value: null }, ...q.options.map((o, k) => ({ text: `问${N(o.owner)}买「${CN(o.card)}」，价值 ${o.value}：${E.CARDS[o.card].desc}`, value: k }))]);
      case 'tradeCounter':
        return decide(state, me, `${N(q.owner)}要 ${q.price} 金币才卖「${CN(q.card)}」（价值 ${q.value}），不买就买不成。你有 ${state.coins[me]} 金币。`, [{ text: '不买', value: false }, { text: `买，付 ${q.price} 金币`, value: true }]);
      case 'tradeOffer':
        return decide(state, me, `${N(q.buyer)}出 ${q.price} 金币想买你的「${CN(q.card)}」（价值 ${q.value}，对方最多能加到 ${q.max}）。`,
          [{ text: '拒绝（对方还可以加价）', value: false }, { text: '坚定拒绝（直接不卖）', value: 'firm' }, { text: `同意，卖 ${q.price} 金币`, value: true },
            ...Array.from({ length: Math.max(0, (q.askMax || 2 * q.value) - q.price) }, (_, k) => q.price + 1 + k).map((p) => ({ text: `报要价 ${p} 金币（对方只能选买或不买）`, value: { ask: p } }))]);
      case 'tradeRaise': {
        const opts = [{ text: '放弃', value: null }];
        for (let p = q.price + 1; p <= q.max; p++) opts.push({ text: `加价到 ${p} 金币`, value: p });
        return decide(state, me, `${N(q.owner)}拒绝以 ${q.price} 金币卖「${CN(q.card)}」（价值 ${q.value}）。你有 ${state.coins[me]} 金币。`, opts);
      }
      case 'soulEnd':
        return decide(state, me, `${q.plane + 1} 号机的灵魂出窍结束了。要把本体传送到灵魂的位置吗？`, [{ text: '传送到灵魂处', value: 0 }, { text: '留在原地', value: 1 }]);
      case 'lastDance':
        return decide(state, me, `「最后一舞」：${q.plane + 1} 号机 3 轮内没到终点。付 ${q.price} 金币让它直接到终点吗？你有 ${q.coins} 金币。`, [{ text: '不付', value: false }, { text: `付 ${q.price} 金币`, value: true }]);
      case 'pick':
        return decide(state, me, '抽到两张卡，选一张留下，另一张放回卡池。', q.options.map((c, k) => ({ text: `「${CN(c)}」：${E.CARDS[c].desc}`, value: k })));
      case 'discard':
        return decide(state, me, `手牌超过 ${E.handMax(state, me)} 张，选一张弃掉。`, state.hands[me].map((c, k) => ({ text: `弃掉「${CN(c)}」`, value: k })));
      default:
        return AI.answer(state, q);
    }
  }

  return {
    API, isCodex, isClaude, isLocal, parseCodex, parseLocal, codexStatus, claudeStatus, agentStatus, isAgent, memoryOn, loadCfg, saveCfg, getCfg, shortName, listModels, testModel, chat, init, startGame, isLLM, seatInfo,
    exportSeats, restoreSeats, dropSeat,
    chooseCard, chooseMove, chooseRoll, chooseSteps, mulligan, answer,
    // 测试用
    describe, systemPrompt, playOptions, parseAnswer, decide,
  };
});
