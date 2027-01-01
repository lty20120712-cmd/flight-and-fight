/* 模拟对弈页的界面：设置、后台多线程运行、统计展示、导出。对局和统计在 sim.js。 */
(function () {
  'use strict';
  const { Engine: E, Strategy: S, Sim, I18N, Board: B, Maps } = window.FXQ;
  const L = I18N.L, $ = (id) => document.getElementById(id);
  const esc = (x) => String(x).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const CORES = navigator.hardwareConcurrency || 4;
  const MAX_GAMES = 20000, MAX_SEED = 4294967295;

  const LEVEL = { easy: ['简单', 'Easy'], normal: ['普通', 'Normal'], hard: ['困难', 'Hard'], master: ['大师', 'Master'] };
  const STYLE = { standard: ['常规', 'Standard'], press: ['压制', 'Pressing'], keep: ['囤牌', 'Hoarding'], bold: ['冒险', 'Bold'], safe: ['稳健', 'Careful'] };
  const COLOR = { red: ['红方', 'Red'], blue: ['蓝方', 'Blue'], yellow: ['黄方', 'Yellow'], green: ['绿方', 'Green'] };
  const RULE = {
    hidden: ['卡片隐藏', 'Hidden Cards'], twoLaps: ['4号机跑两圈', 'Plane 4 Runs Two Laps'],
    traits: ['启用特性卡', 'Trait Cards'], ban: ['卡片随机 Ban', 'Random Card Bans'],
  };
  /** 特性卡只有经典模式有 */
  const rulesOf = (mode) => Sim.RULES.filter((r) => r !== 'traits' || mode !== 'faf');
  const name = (map, k) => (map[k] ? L(...map[k]) : k);
  const cardName = (id) => L(E.CARDS[id].name, (I18N.CARD_EN[id] || [E.CARDS[id].name])[0]);
  const traitName = (id) => L(E.TRAITS[id].name, (I18N.TRAIT_EN[id] || [E.TRAITS[id].name])[0]);
  const pct = (x) => (x * 100).toFixed(1) + '%';
  const num = (x, d = 1) => (Number.isFinite(x) ? x.toFixed(d) : '–');
  function clock(sec) {
    sec = Math.max(0, Math.round(sec));
    if (sec < 60) return L(`${sec} 秒`, `${sec}s`);
    const m = Math.floor(sec / 60), h = Math.floor(m / 60);
    return h ? L(`${h} 小时 ${m % 60} 分`, `${h}h ${m % 60}m`) : L(`${m} 分 ${sec % 60} 秒`, `${m}m ${sec % 60}s`);
  }

  // 默认值和单机新游戏的规则默认一致
  const cfg = {
    players: 4, mode: 'classic', levels: ['normal', 'normal', 'normal', 'normal'],
    rules: { hidden: true, twoLaps: true, traits: true, ban: true },
    rotate: true, styles: true, games: 200, seed: '', threads: Math.max(1, Math.min(16, CORES - 2)),
  };
  // 可以选的地图；网址里的 ?map= 是进来时选好的那张
  let maps = Maps.all();
  cfg.map = new URLSearchParams(location.search).get('map') || '';
  const mapOf = (id) => maps.find((m) => m.id === id) || null;
  if (!mapOf(cfg.map)) cfg.map = '';
  if (cfg.map) cfg.games = 1000;   // 测地图平衡至少要这么多局
  const mapName = (m) => (m ? esc(L(...Maps.label(m))) : L('经典地图', 'Classic map'));
  let job = null;       // 正在跑的：{plan, next, games, errors, workers, t0}
  let result = null;    // 跑完的：{setup, games, errors, seconds, stopped, stats}
  let fatal = '';       // 后台线程起不来等
  let sort = { key: 'used', dir: -1 }, minUse = 30;

  // ======================== 设置 ========================
  const seg = (key, opts) => `<span class="seg">${opts.map(([v, t]) => `<button type="button" data-set="${key}" data-v="${v}" class="${String(cfg[key]) === String(v) ? 'on' : ''}" aria-pressed="${String(cfg[key]) === String(v)}">${t}</button>`).join('')}</span>`;
  const levelOptions = (cur) => Object.keys(S.levels).map((l) => `<option value="${l}"${l === cur ? ' selected' : ''}>${name(LEVEL, l)}</option>`).join('');
  const check = (id, on, title, sub) => `<label class="sim-check"><input type="checkbox" data-check="${id}"${on ? ' checked' : ''}><span>${title}${sub ? `<small>${sub}</small>` : ''}</span></label>`;

  function renderSetup() {
    const open = $('sim-setup').querySelector('details')?.open;
    const off = job ? ' disabled' : '';
    const same = new Set(cfg.levels.slice(0, cfg.players)).size === 1;
    $('sim-setup').innerHTML = `
      <fieldset${off}><legend>${L('地图', 'Map')}</legend><select data-map class="sim-map" aria-label="${L('地图', 'Map')}"><option value="">${L('经典地图', 'Classic map')}</option>${maps.map((m) => `<option value="${m.id}"${m.id === cfg.map ? ' selected' : ''}>${mapName(m)}</option>`).join('')}</select>${B.svg(mapOf(cfg.map), { attrs: 'class="sim-map-pic" aria-hidden="true"' })}</fieldset>
      <fieldset${off}><legend>${L('人数', 'Players')}</legend>${seg('players', [2, 3, 4].map((n) => [n, L(`${n} 人`, n)]))}</fieldset>
      <fieldset${off}><legend>${L('模式', 'Mode')}</legend>${seg('mode', [['classic', L('经典飞行棋', 'Classic')], ['faf', L('FAF 模式', 'FAF mode')]])}</fieldset>
      <fieldset${off}><legend>${L('难度', 'Difficulty')}</legend>
        ${E.ORDER.slice(0, cfg.players).map((c, i) => `<label class="sim-seat"><i style="background:var(--c-${c})"></i><span>${name(COLOR, c)}</span><select data-seat="${i}">${levelOptions(cfg.levels[i])}</select></label>`).join('')}
        <label class="sim-seat"><i style="visibility:hidden"></i><span>${L('全部', 'All')}</span><select data-all><option value="">${L('统一设为…', 'Set all to…')}</option>${levelOptions()}</select></label>
        ${same ? '' : check('rotate', cfg.rotate, L('轮换座位', 'Rotate seats'), L('每种难度轮流坐每个颜色，比较难度时更公平', 'Each difficulty takes every color in turn, for a fairer comparison'))}
        ${cfg.levels.slice(0, cfg.players).includes('master') ? check('styles', cfg.styles, L('大师随机性格', 'Random Master styles'), L('和正式对局一样；关掉就都用常规打法', 'Same as real games; turn off to always play the standard style')) : ''}
      </fieldset>
      <fieldset${off}><legend>${L('规则', 'Rules')}</legend>${rulesOf(cfg.mode).map((r) => check(r, cfg.rules[r], name(RULE, r))).join('')}</fieldset>
      <fieldset${off}><legend>${L('模拟局数', 'Games to simulate')}</legend>
        <div class="sim-nums"><input type="number" id="sim-games" min="1" max="${MAX_GAMES}" step="1" value="${esc(cfg.games)}" aria-label="${L('模拟局数', 'Games to simulate')}">
        ${[50, 200, 1000, 5000].map((n) => `<button type="button" class="ghost" data-games="${n}">${n}</button>`).join('')}</div>
      </fieldset>
      <details class="sim-more"${open ? ' open' : ''}><summary>${L('更多设置', 'More settings')}</summary>
        <fieldset${off}>
          <label>${L('种子', 'Seed')}<input type="number" id="sim-seed" min="0" max="${MAX_SEED}" value="${esc(cfg.seed)}" placeholder="${L('随机', 'Random')}"></label>
          <label>${L(`线程数（本机 ${CORES}）`, `Threads (${CORES} here)`)}<input type="number" id="sim-threads" min="1" max="${CORES}" value="${esc(cfg.threads)}"></label>
          <p class="note" style="margin-top:8px">${L('填同一个种子和同样的设置，会得到完全一样的对局。', 'The same seed and settings always give exactly the same games.')}</p>
        </fieldset>
      </details>
      <div class="sim-foot"><button id="sim-go" class="primary sim-go">${job ? L('停止', 'Stop') : L('开始模拟', 'Start')}</button>
      <p id="sim-error" class="error" role="alert"></p></div>`;
  }
  $('sim-setup').addEventListener('click', (ev) => {
    const b = ev.target.closest('button');
    if (!b) return;
    if (b.id === 'sim-go') return job ? finish(true) : start();
    if (b.dataset.set) { cfg[b.dataset.set] = b.dataset.set === 'players' ? Number(b.dataset.v) : b.dataset.v; renderSetup(); }
    if (b.dataset.games) { cfg.games = b.dataset.games; $('sim-games').value = cfg.games; }
  });
  $('sim-setup').addEventListener('change', (ev) => {
    const t = ev.target;
    if ('map' in t.dataset) { cfg.map = t.value; renderSetup(); }
    else if (t.dataset.seat) { cfg.levels[t.dataset.seat] = t.value; renderSetup(); }
    else if ('all' in t.dataset && t.value) { cfg.levels.fill(t.value); renderSetup(); }
    else if (t.dataset.check) { if (t.dataset.check in cfg.rules) cfg.rules[t.dataset.check] = t.checked; else cfg[t.dataset.check] = t.checked; }
  });
  $('sim-setup').addEventListener('input', (ev) => {
    const k = { 'sim-games': 'games', 'sim-seed': 'seed', 'sim-threads': 'threads' }[ev.target.id];
    if (k) cfg[k] = ev.target.value;
  });

  // ======================== 运行 ========================
  function start() {
    const whole = (v, lo, hi) => String(v).trim() !== '' && Number.isInteger(Number(v)) && v >= lo && v <= hi;
    const bad = !whole(cfg.games, 1, MAX_GAMES) ? L(`模拟局数要填 1~${MAX_GAMES} 的整数。`, `Games must be a whole number from 1 to ${MAX_GAMES}.`)
      : cfg.seed !== '' && !whole(cfg.seed, 0, MAX_SEED) ? L(`种子要填 0~${MAX_SEED} 的整数，或者留空。`, `The seed must be a whole number from 0 to ${MAX_SEED}, or empty.`)
        : !whole(cfg.threads, 1, CORES) ? L(`线程数要填 1~${CORES} 的整数。`, `Threads must be a whole number from 1 to ${CORES}.`) : '';
    $('sim-error').textContent = bad;
    if (bad) return;
    const setup = {
      version: E.VERSION, map: mapOf(cfg.map), players: cfg.players, mode: cfg.mode, rules: { ...cfg.rules, traits: cfg.rules.traits && cfg.mode !== 'faf' }, levels: cfg.levels.slice(0, cfg.players),
      rotate: cfg.rotate, styles: cfg.styles, games: Number(cfg.games),
      seed: cfg.seed === '' ? Math.floor(Math.random() * 1e9) : Number(cfg.seed),
    };
    result = null; fatal = '';
    const me = job = { setup, plan: Sim.schedule(setup), next: 0, games: [], errors: [], workers: [], t0: performance.now() };
    renderSetup(); renderOut();
    const feed = (w) => { if (me.next < me.plan.length) w.postMessage(me.plan[me.next++]); };
    for (let k = 0; k < Math.min(Number(cfg.threads), me.plan.length); k++) {
      const w = new Worker(window.fafSimWorker || 'js/sim-worker.js');
      me.workers.push(w);
      w.onerror = (e) => { if (job !== me) return; fatal = e.message || L('后台线程启动失败', 'A worker failed to start'); finish(true); };
      w.onmessage = ({ data }) => {
        if (job !== me) return;
        if (data.game) me.games.push(data.game);
        else { me.errors.push({ no: data.job.no, seed: data.job.seed, seats: data.job.seats, error: data.error }); console.error('模拟出错', data); }
        if (me.games.length + me.errors.length === me.plan.length) finish(false); else { feed(w); progress(); }
      };
      feed(w);
    }
  }
  function finish(stopped) {
    const me = job;
    job = null;
    me.workers.forEach((w) => w.terminate());
    me.games.sort((a, b) => a.no - b.no);
    if (me.games.length || me.errors.length) {
      result = { setup: me.setup, games: me.games, errors: me.errors, stopped, seconds: (performance.now() - me.t0) / 1000, stats: Sim.summarize(me.games) };
      if (me.games.length) keepFair();
    }
    renderSetup(); renderOut();
    if (window.innerWidth <= 900) $('sim-out').scrollIntoView({ behavior: 'smooth' });
  }
  /** 各色难度相同（或轮换过座位）时，结果能说明地图公不公平；记到地图上 */
  const fairUsable = (s) => new Set(s.levels).size === 1 || s.rotate;
  const colorRates = () => Object.fromEntries(result.stats.color.map((o) => [o.key, o.rate]));
  function keepFair() {
    const { setup, stats: st } = result;
    if (!setup.map || !fairUsable(setup)) return;
    const m = mapOf(setup.map.id), old = m && m.fair && m.fair[st.players];
    if (!m || (old && old.games > st.games)) return;   // 局数更多的结果更可靠，不用小的盖掉
    m.fair = { ...m.fair, [st.players]: { games: st.games, mode: setup.mode, rates: colorRates() } };
    try { if (window.fafSaveFair) window.fafSaveFair(m); else if (!Maps.isBuiltin(m.id)) Maps.add(m); } catch (e) { console.error(e); }
  }
  /** 地图公不公平的结论 */
  function fairPanel() {
    const { setup, stats: st } = result;
    if (!fairUsable(setup)) return panel(L('地图公平性', 'Map balance'), '', `<p class="muted" style="margin:0">${L('各颜色难度不同又没有轮换座位，看不出地图公不公平。', 'Colors played at different difficulties without rotating, so this says nothing about the map.')}</p>`);
    const v = Maps.verdict(colorRates(), st.games, st.players), lo = pct(st.base * Maps.FAIR.lo), hi = pct(st.base * Maps.FAIR.hi);
    const off = st.color.filter((o) => o.rate < st.base * Maps.FAIR.lo || o.rate > st.base * Maps.FAIR.hi).map((o) => `${name(COLOR, o.key)} ${pct(o.rate)}`);
    const head = v === 'few' ? L(`局数不够，还不能下结论（要 ${Maps.FAIR.games} 局以上）`, `Not enough games to judge (needs ${Maps.FAIR.games} or more)`) : v === 'fair' ? L('公平', 'Fair') : L(`不平衡：${off.join('、')}`, `Unbalanced: ${off.join(', ')}`);
    const note = L(`每种颜色的胜率都在 ${lo}~${hi} 之间算公平。${st.players} 人局的结论只适用于 ${st.players} 人，别的人数要另外测。`, `A map is fair when every color wins ${lo}–${hi} of games. This covers ${st.players}-player games only.`);
    return panel(L('地图公平性', 'Map balance'), '', `<p class="fair-line ${v}">${head}</p><p class="note" style="margin:0">${note}</p>`);
  }
  let drawn = 0;
  function progress() {
    if (!job || performance.now() - drawn < 150) return;
    drawn = performance.now();
    const done = job.games.length + job.errors.length, sec = (performance.now() - job.t0) / 1000;
    $('sim-fill').style.width = (done / job.plan.length) * 100 + '%';
    $('sim-done').textContent = L(`已完成 ${done} / ${job.plan.length} 局`, `${done} of ${job.plan.length} games done`)
      + (done ? L(`，大约还要 ${clock((sec / done) * (job.plan.length - done))}`, `, about ${clock((sec / done) * (job.plan.length - done))} left`) : '');
  }
  window.addEventListener('beforeunload', (ev) => { if (job) ev.preventDefault(); });

  // ======================== 结果 ========================
  const panel = (title, note, body) => `<section class="sim-panel"><h2>${title}</h2>${note ? `<p class="note">${note}</p>` : ''}${body}</section>`;
  const table = (heads, rows) => `<div class="sim-scroll"><table class="sim-table"><thead><tr>${heads.map((h) => `<th scope="col">${h}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${r.join('')}</tr>`).join('')}</tbody></table></div>`;
  const td = (x) => `<td>${x}</td>`;
  /** 胜率条。scale：横条满格代表的胜率（同一张表共用） */
  function rateCell(o, base, scale) {
    const w = (x) => Math.min(100, (x / scale) * 100), [a, b] = o.ci;
    const tip = L(`胜率 ${pct(o.rate)}（${o.wins} / ${o.n}）\n95% 区间 ${pct(a)} ~ ${pct(b)}\n平均水平 ${pct(base)}`, `Win rate ${pct(o.rate)} (${o.wins} / ${o.n})\n95% interval ${pct(a)} – ${pct(b)}\nAverage ${pct(base)}`);
    return `<td class="rate"><div class="rate-cell" data-tip="${esc(tip)}"><b>${pct(o.rate)}</b><span class="rate-bar"><span class="fill" style="width:${w(o.rate)}%"></span><span class="base" style="left:${w(base)}%"></span><span class="ci" style="left:${w(a)}%;width:${w(b) - w(a)}%"></span></span></div></td>`;
  }
  const sign = (o, base) => `<td><span class="sim-sign">${o.ci[0] > base ? L('▲ 偏高', '▲ Above') : o.ci[1] < base ? L('▼ 偏低', '▼ Below') : L('看不出差别', 'No clear gap')}</span></td>`;
  const scaleOf = (rows, base) => Math.max(base * 1.2, ...rows.map((o) => o.ci[1]));
  const barNote = () => L('蓝条是胜率，黑色细线是 95% 区间，灰色竖线是平均水平。区间整个在平均线一边才标“偏高 / 偏低”。', 'Blue bar: win rate. Thin black line: 95% interval. Gray line: average. "Above/Below" appears only when the whole interval is on one side of the average.');

  /** 难度、颜色、行动顺序、性格共用的表 */
  function groupTable(rows, head, label) {
    const st = result.stats, faf = result.setup.mode === 'faf', scale = scaleOf(rows, st.base);
    const per = (o, f) => td(num(o[f] / o.n));
    return table(
      [head, L('胜率', 'Win rate'), '', L('平均名次', 'Avg. place'), ...Array.from({ length: st.players - 1 }, (_, i) => L(`第 ${i + 2} 名`, `#${i + 2}`)),
        L('用卡', 'Cards used'), L('撞回对手', 'Knocked back'), L('被撞回', 'Was knocked back'), L('到终点', 'Finished'), L('得金币', 'Coins gained'), L('花掉金币', 'Coins lost'),
        ...(faf ? [L('掉血', 'HP lost'), L('淘汰率', 'Eliminated')] : [])],
      rows.map((o) => [td(label(o.key)), rateCell(o, st.base, scale), sign(o, st.base), td(num(o.place, 2)), ...o.places.slice(1).map((x) => td(pct(x / o.n))),
        per(o, 'used'), per(o, 'hits'), per(o, 'wasHit'), per(o, 'finished'), per(o, 'earned'), per(o, 'spent'),
        ...(faf ? [td(num(o.hpLost / o.n, 0)), td(pct(o.dead / o.n))] : [])]),
    );
  }

  function histogram() {
    const bins = Sim.histogram(result.games.map((g) => g.rounds)), W = 760, H = 190, x0 = 40, y0 = 160, top = 14;
    const max = Math.max(...bins.map((b) => b.n)), bw = (W - x0 - 8) / bins.length, every = Math.ceil(bins.length / 12);
    const y = (n) => y0 - (n / max) * (y0 - top);
    const ticks = [...new Set([0, Math.round(max / 2), max])];
    return `<svg class="sim-hist" viewBox="0 0 ${W} ${H}" role="img" aria-label="${L('每局轮数的分布', 'Distribution of rounds per game')}">
      ${ticks.map((t) => `<line x1="${x0}" x2="${W - 8}" y1="${y(t)}" y2="${y(t)}"/><text x="${x0 - 6}" y="${y(t) + 4}" text-anchor="end">${t}</text>`).join('')}
      ${bins.map((b, i) => {
        const x = x0 + i * bw + 1, w = Math.min(48, bw - 2), left = x + (bw - 2 - w) / 2, h = y0 - y(b.n), r = Math.min(4, h, w / 2);
        const range = b.from === b.to ? b.from : `${b.from}–${b.to}`;
        return `<g data-tip="${L(`${range} 轮：${b.n} 局（${pct(b.n / result.games.length)}）`, `${range} rounds: ${b.n} games (${pct(b.n / result.games.length)})`)}"><rect class="slot" x="${x0 + i * bw}" y="${top}" width="${bw}" height="${y0 - top}"/>
        ${b.n ? `<path class="bar" d="M${left},${y0}v${-(h - r)}q0,${-r} ${r},${-r}h${w - 2 * r}q${r},0 ${r},${r}v${h - r}z"/>` : ''}${i % every ? '' : `<text x="${x + bw / 2 - 1}" y="${y0 + 16}" text-anchor="middle">${b.from}</text>`}</g>`;
      }).join('')}
      <text x="${W - 8}" y="${H - 2}" text-anchor="end">${L('轮数', 'Rounds')}</text></svg>`;
  }

  const CARD_COLS = [
    ['name', () => L('卡片', 'Card')], ['got', () => L('每局拿到', 'Gained / game')], ['used', () => L('每局用掉', 'Used / game')],
    ['n', () => L('用过的人次', 'Players who used it')], ['rate', () => L('用过的人胜率', 'Win rate of users')],
  ];
  function cardTable() {
    const st = result.stats, rows = st.cards.filter((o) => o.n >= minUse);
    const val = (o) => (sort.key === 'name' ? cardName(o.key) : o[sort.key]);
    rows.sort((a, b) => { const x = val(a), y = val(b); return sort.dir * (typeof x === 'string' ? x.localeCompare(y, L('zh', 'en')) : x - y); });
    const scale = scaleOf(rows, st.base);
    const heads = CARD_COLS.map(([k, t]) => `<th scope="col"${sort.key === k ? ` aria-sort="${sort.dir > 0 ? 'ascending' : 'descending'}"` : ''}${k === 'rate' ? ' class="rate"' : ''}><button data-sort="${k}">${t()}${sort.key === k ? (sort.dir > 0 ? ' ↑' : ' ↓') : ''}</button></th>`).join('');
    if (!rows.length) return `<p class="muted">${L('没有卡片达到这个人次，把下限调低一点。', 'No card reaches this count. Try a lower minimum.')}</p>`;
    return `<div class="sim-scroll sim-tall"><table class="sim-table"><thead><tr>${heads}<th></th></tr></thead><tbody>${rows.map((o) => `<tr>${td(`${E.CARDS[o.key].icon} ${esc(cardName(o.key))}`)}${td(num(o.got / st.games, 2))}${td(num(o.used / st.games, 2))}${td(o.n)}${rateCell(o, st.base, scale)}${sign(o, st.base)}</tr>`).join('')}</tbody></table></div>`;
  }

  const ruleText = (s) => [s.map ? L(`地图「${s.map.name}」`, `Map "${Maps.label(s.map)[1]}"`) : L('经典地图', 'Classic map'), s.mode === 'faf' ? L('FAF 模式', 'FAF mode') : L('经典飞行棋', 'Classic'), L(`${s.players} 人`, `${s.players} players`), s.levels.map((l) => name(LEVEL, l)).join(L('、', ', ')),
    ...Sim.RULES.filter((r) => s.rules[r]).map((r) => name(RULE, r)), L(`种子 ${s.seed}`, `seed ${s.seed}`)].join(' · ');

  function renderOut() {
    const out = $('sim-out');
    if (job) {
      out.innerHTML = panel(L('正在模拟', 'Simulating'), esc(ruleText(job.setup)), `<div class="sim-progress"><div id="sim-fill" style="width:0"></div></div><p id="sim-done" class="muted" style="margin:0"></p>`);
      drawn = 0; progress();
      return;
    }
    const failed = fatal ? `<p class="error">${L('后台线程出错：', 'Worker error: ')}${esc(fatal)}</p>` : '';
    if (!result) {
      const file = location.protocol === 'file:';
      out.innerHTML = panel(L('还没有结果', 'No results yet'), '', failed + `<p class="muted" style="margin:6px 0 0;line-height:1.6">${file
        ? L('要用“启动游戏.bat”打开游戏，才能在这里模拟。', 'Start the game with "启动游戏.bat" to run simulations here.')
        : L('在设置里选好难度、模式、规则和人数，填要模拟的局数，然后开始。电脑会在后台下完所有对局，不播放动画。', 'Choose the difficulty, mode, rules and number of players, enter how many games to run, then start. The computers play every game in the background without animation.')}</p>`);
      $('sim-go').disabled = file;
      return;
    }
    const { stats: st, setup, errors } = result, faf = setup.mode === 'faf';
    const tile = (label, value, sub) => `<div><span>${label}</span><b>${value}</b>${sub ? `<small>${sub}</small>` : ''}</div>`;
    const total = (f) => st.color.reduce((a, o) => a + o[f], 0) / st.games;
    let html = panel(result.stopped ? L('结果（提前停止）', 'Results (stopped early)') : L('结果', 'Results'), esc(ruleText(setup)), failed
      + (errors.length ? `<p class="error">${L(`有 ${errors.length} 局出错，没有计入统计。第一个：种子 ${errors[0].seed}，${esc(errors[0].error)}`, `${errors.length} games failed and are not counted. First: seed ${errors[0].seed}, ${esc(errors[0].error)}`)}</p>` : '')
      + (st.games ? `<div class="sim-tiles">
        ${tile(L('完成局数', 'Games'), st.games, L(`用时 ${clock(result.seconds)}`, `in ${clock(result.seconds)}`))}
        ${tile(L('平均每局轮数', 'Avg. rounds'), num(st.rounds.avg), L(`最短 ${st.rounds.min}，最长 ${st.rounds.max}`, `min ${st.rounds.min}, max ${st.rounds.max}`))}
        ${tile(L('每局用卡', 'Cards used / game'), num(total('used')))}
        ${tile(L('每局撞回机库', 'Knock-backs / game'), num(total('wasHit')))}
        ${faf ? tile(L('有人被淘汰的局', 'Games with an elimination'), pct(st.deadGames / st.games), L(`只剩一人存活 ${pct(st.wipeouts / st.games)}`, `one survivor left ${pct(st.wipeouts / st.games)}`)) : ''}
      </div>` : '')
      + `<div class="sim-actions"><button class="ghost" data-save="csv">${L('导出逐局表格（CSV）', 'Export games (CSV)')}</button><button class="ghost" data-save="json">${L('导出全部数据（JSON）', 'Export everything (JSON)')}</button></div>`);
    if (st.games) {
      if (setup.map) html += fairPanel();
      const dot = (c) => `<i class="dot" style="background:var(--c-${c})"></i>${name(COLOR, c)}`;
      if (st.level.length > 1) html += panel(L('难度对比', 'By difficulty'), barNote() + (setup.rotate ? '' : L(' 这次没有轮换座位，结果里混有颜色的影响。', ' Seats were not rotated, so color effects are mixed in.')), groupTable(st.level, L('难度', 'Difficulty'), (k) => name(LEVEL, k)));
      html += panel(L('颜色', 'By color'), (st.level.length > 1 ? '' : barNote() + ' ') + L('用卡、撞机、金币等都是每人每局的平均值。', 'Cards, knock-backs, coins and so on are averages per player per game.') + (st.level.length > 1 && !setup.rotate ? L(' 各颜色难度不同，差别主要来自难度。', ' Colors played at different difficulties, which explains most of the gap.') : ''), groupTable(st.color, L('颜色', 'Color'), dot));
      html += panel(L('行动顺序', 'By turn order'), L('开局拼点决定谁先走。', 'The opening roll-off decides who goes first.'), groupTable(st.order, L('顺序', 'Order'), (k) => L(`第 ${k} 个行动`, `Moves #${k}`)));
      html += panel(L('对局长短', 'Game length'), L(`一半的对局在 ${st.rounds.p50} 轮以内结束，九成在 ${st.rounds.p90} 轮以内。纵轴是局数。`, `Half of the games end within ${st.rounds.p50} rounds, nine in ten within ${st.rounds.p90}. Vertical axis: games.`), histogram());
      if (st.trait.length) {
        const scale = scaleOf(st.trait, st.base);
        html += panel(L('特性', 'Traits'), L('选了这张特性的玩家赢了多少。', 'How often players who picked each trait won.'), `<div class="sim-tall">${table([L('特性', 'Trait'), L('胜率', 'Win rate'), '', L('平均名次', 'Avg. place'), L('被选次数', 'Times picked')],
          st.trait.map((o) => [td(`${E.TRAITS[o.key].icon} ${esc(traitName(o.key))}`), rateCell(o, st.base, scale), sign(o, st.base), td(num(o.place, 2)), td(o.n)]))}</div>`);
      }
      if (st.style.length > 1) html += panel(L('大师性格', 'Master styles'), '', groupTable(st.style, L('性格', 'Style'), (k) => name(STYLE, k)));
      if (st.cards.length) {
        html += panel(L('卡片', 'Cards'), L('胜率高不等于卡强：领先的人、打得久的人本来就更容易用到某些卡。卡片很多，偶尔有几张碰巧标出“偏高 / 偏低”也正常。点表头排序。', 'A high win rate does not prove a card is strong: leaders and players in long games get to use some cards more. With this many cards, a few will be marked "Above/Below" by chance. Click a heading to sort.'),
          `<div class="sim-filter"><label>${L('只看至少', 'Only cards used by at least')} <input type="number" id="sim-min" min="1" value="${minUse}" style="width:76px"> ${L('人次用过的卡', 'players')}</label></div><div id="sim-cards">${cardTable()}</div>`);
      }
    }
    out.innerHTML = html;
  }
  $('sim-out').addEventListener('click', (ev) => {
    const b = ev.target.closest('button');
    if (!b) return;
    if (b.dataset.save) save(b.dataset.save);
    if (b.dataset.sort) {
      const k = b.dataset.sort;
      sort = { key: k, dir: sort.key === k ? -sort.dir : k === 'name' ? 1 : -1 };
      $('sim-cards').innerHTML = cardTable();
      $('sim-cards').querySelector(`[data-sort="${k}"]`)?.focus();
    }
  });
  $('sim-out').addEventListener('input', (ev) => {
    if (ev.target.id !== 'sim-min') return;
    minUse = Math.max(1, Math.floor(Number(ev.target.value)) || 1);
    $('sim-cards').innerHTML = cardTable();
  });

  // ======================== 导出 ========================
  /** 每名玩家每局一行；第一行带 BOM，Excel 打开不乱码 */
  function csv() {
    const head = [['局', 'game'], ['种子', 'seed'], ['颜色', 'color'], ['难度', 'difficulty'], ['行动顺序', 'turn order'], ['特性', 'trait'], ['性格', 'style'], ['名次', 'place'], ['淘汰', 'eliminated'], ['总轮数', 'rounds'],
      ['用卡', 'cards used'], ['撞回对手', 'knocked back'], ['被撞回', 'was knocked back'], ['到终点', 'finished'], ['得金币', 'coins gained'], ['花掉金币', 'coins lost'], ['掉血', 'hp lost']].map((x) => L(...x));
    const rows = result.games.flatMap((g) => g.colors.map((c, i) => {
      const st = g.stat[c];
      return [g.no, g.seed, name(COLOR, c), name(LEVEL, g.seats[i]), g.order.indexOf(c) + 1, g.traits[c] ? traitName(g.traits[c]) : '', g.styles[c] ? name(STYLE, g.styles[c]) : '', g.ranks.indexOf(c) + 1, g.dead.includes(c) ? 1 : 0, g.rounds,
        Object.values(st.used).reduce((a, b) => a + b, 0), st.hits, st.wasHit, st.finished, st.earned, st.spent, st.hpLost];
    }));
    return '\ufeff' + [head, ...rows].map((r) => r.map((x) => (/[",\n]/.test(x) ? `"${String(x).replace(/"/g, '""')}"` : x)).join(',')).join('\r\n');
  }
  function save(kind) {
    const text = kind === 'csv' ? csv() : JSON.stringify({ setup: result.setup, stopped: result.stopped, seconds: result.seconds, stats: result.stats, errors: result.errors, games: result.games });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: kind === 'csv' ? 'text/csv' : 'application/json' }));
    a.download = `${L('模拟', 'sim')}-${result.setup.mode}-${result.setup.players}${L('人', 'p')}-${result.games.length}${L('局', 'games')}-${result.setup.seed}.${kind}`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  }

  // ======================== 悬停提示 ========================
  const tip = document.createElement('div');
  tip.className = 'sim-tip'; tip.hidden = true;
  document.body.appendChild(tip);
  document.addEventListener('pointermove', (ev) => {
    const el = ev.target.closest && ev.target.closest('[data-tip]');
    tip.hidden = !el;
    if (!el) return;
    tip.textContent = el.dataset.tip;
    tip.style.left = Math.min(ev.clientX + 14, window.innerWidth - tip.offsetWidth - 8) + 'px';
    tip.style.top = Math.min(ev.clientY + 14, window.innerHeight - tip.offsetHeight - 8) + 'px';
  });

  function render() {
    document.documentElement.lang = L('zh-CN', 'en');
    document.title = L('模拟对弈 · 飞行棋', 'Simulation · Flying Chess');
    $('sim-title').textContent = L('模拟对弈', 'Simulation');
    $('sim-version').textContent = 'v' + (window.fafVersion || E.VERSION);
    $('sim-lang').textContent = L('EN', '中文');
    // 地图编辑器里打开时，回到编辑器
    $('sim-back').textContent = window.fafBack ? L('返回编辑器', 'Back to the editor') : L('返回游戏', 'Back to the game');
    if (window.fafBack) $('sim-back').href = window.fafBack;
    renderSetup(); renderOut();
  }
  $('sim-lang').onclick = () => I18N.set(I18N.lang === 'en' ? 'zh' : 'en');
  I18N.on(render);
  render();
})();
