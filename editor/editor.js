/*
 * 地图编辑器界面。规则判断全部在 game/js/maps.js，这里只管画和点。
 * 一张地图的记录：{ uid, name, updated, step, cells 画的格子, m 布局草稿, file 合规时的地图文件内容 }
 * 记录存在本地服务器（editor/maps/），改动后自动保存。
 * 模板（templates.js，tpl: true）不存、不能删；一改动就由 fork() 变成一张新地图。
 */
(function () {
  'use strict';
  const { Engine: E, Board: B, Maps: M, I18N } = window.FXQ;
  const L = I18N.L, ORDER = E.ORDER, GRID = B.GRID, $ = (id) => document.getElementById(id);
  const esc = (x) => String(x).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const copy = (x) => JSON.parse(JSON.stringify(x));
  const NAME = (c) => L(...M.NAME[c]);
  const T = (e) => L(e.zh, e.en);

  // ======================== 状态 ========================
  let recs = [];              // 全部地图
  const TPL = window.EDITOR_TEMPLATES;
  const title = (r) => (r.tpl ? L(...r.names) : r.name);
  let rec = null;             // 正在编辑的；null 是列表页
  let step = 1;
  let undo = [], redo = [];
  let tool = 'pen', sym = 'none';                    // 第 1 步
  let part = 'first', col = 'red', kind = 'cards';   // 第 2、3 步
  let stroke = null, sample = null;                  // 正在拖的一笔；第 3 步“随机摆一次”

  // ======================== 存取 ========================
  const call = async (method, url, body) => {
    const r = await fetch(url, { method, headers: { 'x-fxq': '1' }, body: body ? JSON.stringify(body) : undefined });
    if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || r.status);
    return r.json();
  };
  const newUid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  let timer = null, saving = Promise.resolve();
  /** 合规就带上地图文件内容（列表、模拟、导出都用它） */
  function pack(r) {
    let file = null;
    if (r.m && !M.check(r.m).length) {
      const old = r.file ? M.parse(r.file) : null, now = M.finish({ ...r.m, name: r.name });
      if (old && old.fair && old.id === now.id) now.fair = old.fair;   // 内容改了，以前的模拟结果就作废
      file = JSON.parse(M.stringify(now));
    }
    r.file = file;
    return r;
  }
  function touch() { if (rec.tpl) return; rec.updated = Date.now(); pack(rec); clearTimeout(timer); timer = setTimeout(flush, 400); }
  function flush() {
    clearTimeout(timer);
    if (!timer || !rec) return saving;
    timer = null;
    const r = copy(rec);
    saving = saving.then(() => call('PUT', '/api/maps/' + r.uid, r)).catch((e) => toast(L('没存上：', 'Not saved: ') + e.message, 6000));
    return saving;
  }
  window.addEventListener('pagehide', () => { if (timer && rec) fetch('/api/maps/' + rec.uid, { method: 'PUT', keepalive: true, headers: { 'x-fxq': '1' }, body: JSON.stringify(rec) }); });

  // ======================== 小工具 ========================
  let toastT = null;
  function toast(text, ms = 2600) { $('toast').textContent = text; $('toast').classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => $('toast').classList.remove('on'), ms); }
  function ask(title, text, yes) {
    return new Promise((done) => {
      const d = $('dlg');
      d.innerHTML = `<h2>${esc(title)}</h2><p>${esc(text)}</p><div class="modal-actions"><button class="ghost" value="">${L('取消', 'Cancel')}</button><button class="primary" value="1">${esc(yes)}</button></div>`;
      d.querySelectorAll('button').forEach((b) => { b.onclick = () => d.close(b.value); });
      d.onclose = () => done(d.returnValue === '1');
      d.returnValue = '';
      d.showModal();
    });
  }
  function download(name, text) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
    a.download = name; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }
  const verdictOf = (file, n) => { const f = file && file.fair && file.fair[n]; return f ? M.verdict(f.rates, f.games, n) : null; };
  function tag(r) {
    if (!r.file) return `<span class="map-tag bad">${L('还没做完', 'Unfinished')}</span>`;
    const v = verdictOf(r.file, 4);
    return v === 'fair' ? `<span class="map-tag ok">${L('模拟结果：公平', 'Simulated: fair')}</span>` : v === 'unfair' ? `<span class="map-tag bad">${L('模拟结果：不平衡', 'Simulated: unbalanced')}</span>` : `<span class="map-tag">${L('没有充分模拟过', 'Not fully simulated')}</span>`;
  }
  const simHref = (r) => `/sim.html?${r.classic ? '' : `map=${M.parse(r.file).id}&`}uid=${r.uid}`;   // 经典地图直接用游戏里的原版模拟
  const exportMap = (r) => { const m = M.parse(r.file); download(M.fileName(m), M.stringify(m)); toast(L(`已导出 ${M.fileName(m)}，在游戏的“选择地图”里导入`, `Exported ${M.fileName(m)}; import it under "Choose a map" in the game`), 4000); };
  async function simulate(r) { await flush(); await saving; location.href = simHref(r); }

  // ======================== 列表页 ========================
  const cellsSvg = (cells) => `<svg viewBox="0 0 950 950" aria-hidden="true"><rect x="2.5" y="2.5" width="945" height="945" rx="25" fill="#fff" stroke="#1d2433" stroke-width="5"/>${cells.map((p) => rect(p, '#aab3c2')).join('')}</svg>`;
  const rect = ([x, y], fill, more = '') => { const [a, b] = B.corner([x, y]); return `<rect x="${a + 1.5}" y="${b + 1.5}" width="${B.UNIT - 3}" height="${B.UNIT - 3}" rx="4" fill="${fill}" ${more}/>`; };
  function head(html) { $('head').innerHTML = html; }
  const langBtn = () => `<button class="ghost" data-act="lang">${L('EN', '中文')}</button>`;
  function library() {
    document.title = L('FAF 地图编辑器', 'FAF Map Editor');
    head(`<img src="icon.png" width="28" height="28" alt=""><h1>${L('FAF 地图编辑器', 'FAF Map Editor')}</h1><small>v${esc(window.EDITOR_VERSION)}</small><span class="sp"></span>${langBtn()}`);
    recs.sort((a, b) => b.updated - a.updated);
    const pic = (r) => (r.file ? B.svg(M.parse(r.file), { attrs: 'aria-hidden="true"' }) : r.m && r.step > 1 ? B.svg(r.m, { attrs: 'aria-hidden="true"' }) : cellsSvg(r.cells));
    const size = (r) => L(`外圈 ${r.cells.length} 格`, `${r.cells.length}-cell ring`);
    $('app').innerHTML = `<div class="lib"><h2 class="lib-sub">${L('模板', 'Templates')}</h2><p class="lib-note muted">${L('游戏里现在能选的三张地图，不能删除。打开后随便改，一改动就会自动存成一张新地图，模板保持原样。', 'The three maps currently in the game; they can\'t be deleted. Open one and edit freely: your first change is saved as a new map and the template stays as it is.')}</p>
      <div class="lib-grid">${TPL.map((r) => `<div class="lib-item"><button class="lib-open" data-act="open" data-uid="${r.uid}">${pic(r)}<b>${esc(title(r))}</b><small>${size(r)}</small>${tag(r)}</button>
        <div class="lib-acts"><button class="ghost" data-act="sim" data-uid="${r.uid}">${L('模拟对弈', 'Simulate')}</button><button class="ghost" data-act="copy" data-uid="${r.uid}">${L('复制成新地图', 'Copy to a new map')}</button></div></div>`).join('')}</div>
      <div class="lib-top"><h2>${L('我的地图', 'My maps')}</h2><button class="ghost" data-act="import">${L('导入地图文件', 'Import map files')}</button><button class="primary" data-act="new">${L('新建地图', 'New map')}</button></div>${
      recs.length ? `<div class="lib-grid">${recs.map((r) => `<div class="lib-item"><button class="lib-open" data-act="open" data-uid="${r.uid}">${pic(r)}<b>${esc(r.name)}</b><small>${size(r)} · ${new Date(r.updated).toLocaleDateString(I18N.lang === 'en' ? 'en' : 'zh-CN')}</small>${tag(r)}</button>
        <div class="lib-acts">${r.file ? `<button class="ghost" data-act="sim" data-uid="${r.uid}">${L('模拟对弈', 'Simulate')}</button><button class="ghost" data-act="export" data-uid="${r.uid}">${L('导出', 'Export')}</button>` : ''}<button class="ghost" data-act="copy" data-uid="${r.uid}">${L('复制', 'Copy')}</button><button class="ghost" data-act="del" data-uid="${r.uid}">${L('删除', 'Delete')}</button></div></div>`).join('')}</div>`
        : `<div class="lib-empty"><p>${L('还没有自己的地图。打开上面的模板改一改，或者新建一张，从画路线开始。', 'No maps of your own yet. Open a template above and change it, or start a new one by drawing the track.')}</p><button class="primary" data-act="new">${L('新建地图', 'New map')}</button></div>`}</div>`;
  }
  function openRec(r) {
    rec = r.tpl ? { ...copy(r), name: title(r) } : r; undo = []; redo = []; sample = null;
    step = r.m ? Math.min(r.step || 1, reach()) : 1;
    render();
  }
  /** 和别的地图、模板重名就在后面加数字 */
  function freeName(name) {
    const used = new Set(recs.map((r) => r.name).concat(TPL.flatMap((r) => r.names)));
    for (let n = 2, base = name.replace(/ ?\d*$/, '') || name; used.has(name); n++) name = base + ' ' + n;
    return name;
  }
  /** 在模板上动了手：当前这份变成一张新地图，模板不变 */
  function fork() {
    if (!rec.tpl) return;
    const from = rec.name;
    ['tpl', 'classic', 'names'].forEach((k) => { delete rec[k]; });
    rec.uid = newUid(); rec.name = freeName(from);
    recs.push(rec);
    toast(L(`已存成新地图“${rec.name}”，模板“${from}”保持原样`, `Saved as a new map, "${rec.name}"; the template "${from}" is unchanged`), 5000);
  }
  function create(cells, name, m) {
    name = freeName(name);
    const r = pack({ uid: newUid(), name, updated: Date.now(), step: 1, cells, m: m || null, file: null });
    recs.push(r);
    return r;
  }

  // ======================== 历史 ========================
  const snap = () => JSON.stringify({ cells: rec.cells, m: rec.m });
  function change(f) {
    const before = snap();
    f();
    if (snap() === before) { render(); return; }
    undo.push(before); if (undo.length > 100) undo.shift();
    redo = []; sample = null;
    fork(); touch(); render();
  }
  function travel(from, to) {
    if (!from.length) return;
    to.push(snap());
    Object.assign(rec, JSON.parse(from.pop()));
    sample = null; step = Math.min(step, reach());
    touch(); render();
  }

  // ======================== 第 1 步：画路线 ========================
  /** 对称的另外几格 */
  const mirror = ([x, y]) => {
    const e = GRID - 1;
    return sym === 'turn' ? [[x, y], [e - y, x], [e - x, e - y], [y, e - x]] : sym === 'flip' ? [[x, y], [e - x, y]] : [[x, y]];
  };
  const uniq = (list) => [...new Map(list.map((p) => [M.key(p), p])).values()];
  const line = (a, b) => { const out = [a.slice()], p = a.slice(); while (p[0] !== b[0]) { p[0] += Math.sign(b[0] - p[0]); out.push(p.slice()); } while (p[1] !== b[1]) { p[1] += Math.sign(b[1] - p[1]); out.push(p.slice()); } return out; };
  function strokeCells() {
    const s = stroke, own = s.done.concat(line(s.at, s.to)).flatMap(mirror);
    if (s.erase) { const gone = new Set(own.map(M.key)); return s.base.filter((p) => !gone.has(M.key(p))); }
    return uniq(s.base.concat(own));
  }
  const clamp = (v) => Math.max(0, Math.min(GRID - 1, v));
  /** 指针位置，单位是格子，格子中心是整数 */
  function where(svg, ev) {
    const p = new DOMPoint(ev.clientX, ev.clientY).matrixTransform(svg.getScreenCTM().inverse());
    return [(p.x - B.PAD) / B.UNIT - 0.5, (p.y - B.PAD) / B.UNIT - 0.5];
  }
  function moveStroke(f) {
    const s = stroke, cell = [clamp(Math.round(f[0])), clamp(Math.round(f[1]))];
    if (s.erase) { s.done.push(...line(s.to, cell)); s.at = s.to = cell; return; }
    // 锁在一条直线上走：偏出大半格才算转弯，手抖不会画出锯齿
    if (s.axis === null) { if (M.same(cell, s.at)) return; s.axis = Math.abs(f[0] - s.at[0]) >= Math.abs(f[1] - s.at[1]) ? 0 : 1; }
    const o = 1 - s.axis, end = s.at.slice();
    end[s.axis] = cell[s.axis];
    if (Math.abs(f[o] - s.at[o]) > 0.75) { s.done.push(...line(s.at, end)); s.at = end; s.axis = o; const e2 = end.slice(); e2[o] = cell[o]; s.to = e2; } else s.to = end;
  }
  const rectLoop = (x0, y0, x1, y1) => { const o = []; for (let x = x0; x < x1; x++) o.push([x, y0]); for (let y = y0; y < y1; y++) o.push([x1, y]); for (let x = x1; x > x0; x--) o.push([x, y1]); for (let y = y1; y > y0; y--) o.push([x0, y]); return o; };
  const poly = (pts) => pts.flatMap((p, i) => { const q = pts[(i + 1) % pts.length]; return line(p, q).slice(0, -1); });
  const TEMPLATES = [
    [() => L('方形', 'Square'), rectLoop(2, 2, 15, 15)],
    [() => L('十字', 'Cross'), poly([[6, 1], [11, 1], [11, 6], [16, 6], [16, 11], [11, 11], [11, 16], [6, 16], [6, 11], [1, 11], [1, 6], [6, 6]])],
    [() => L('小方形', 'Small'), rectLoop(4, 4, 13, 13)],
    [() => L('不对称', 'Uneven'), poly([[2, 3], [9, 3], [9, 1], [15, 1], [15, 9], [13, 9], [13, 16], [5, 16], [5, 12], [2, 12]])],
  ];
  const gridLines = (() => { let h = ''; for (let i = 0; i <= GRID; i++) { const v = B.PAD + i * B.UNIT; h += `<path d="M${v} ${B.PAD}V${B.PAD + GRID * B.UNIT}M${B.PAD} ${v}H${B.PAD + GRID * B.UNIT}" stroke="#dfe4ec" stroke-width="1.5"/>`; } return h; })();
  function drawSvg(cells, t) {
    const bad = new Set(t.errors.flatMap((e) => e.cells).map(M.key));
    return `<rect x="2.5" y="2.5" width="945" height="945" rx="25" fill="#fff" stroke="#1d2433" stroke-width="5"/>${gridLines}`
      + cells.map((p) => (bad.has(M.key(p)) ? rect(p, '#f3a58d', 'stroke="#c43c00" stroke-width="4"') : rect(p, t.ok ? '#7cc49a' : '#aab3c2'))).join('');
  }
  function bindDraw(svg) {
    svg.onpointerdown = (ev) => {
      if (ev.button !== 0 && ev.button !== 2) return;
      ev.preventDefault();
      const f = where(svg, ev), c = [clamp(Math.round(f[0])), clamp(Math.round(f[1]))];
      stroke = { base: rec.cells.slice(), done: [], at: c, to: c, axis: null, erase: tool === 'erase' || ev.button === 2, id: ev.pointerId };
      svg.setPointerCapture(ev.pointerId);
      live(svg);
    };
    svg.onpointermove = (ev) => { if (stroke && ev.pointerId === stroke.id) { moveStroke(where(svg, ev)); live(svg); } };
    svg.onpointerup = (ev) => { if (!stroke || ev.pointerId !== stroke.id) return; const cells = strokeCells(); stroke = null; change(() => { rec.cells = cells; }); };
    svg.onpointercancel = () => { stroke = null; render(); };
    svg.oncontextmenu = (ev) => ev.preventDefault();
  }
  function live(svg) {
    const cells = strokeCells(), t = M.traceLoop(cells);
    svg.innerHTML = drawSvg(cells, t);
    $('draw-info').innerHTML = drawInfo(t);
  }
  const drawInfo = (t) => `<div class="row between"><span><span class="big">${t.n}</span> ${L('格', 'cells')}</span><small>${L(`${M.LIMIT.ringMin}~${M.LIMIT.ringMax} 格，4 的倍数`, `${M.LIMIT.ringMin}–${M.LIMIT.ringMax}, a multiple of 4`)}</small></div>${statusBox(t.errors, L('路线封闭，格数合规，可以进入下一步。', 'The track is closed and the length is valid. Go on to the next step.'))}`;
  const statusBox = (errors, ok) => (errors.length ? `<div class="status"><ul>${errors.map((e) => `<li>${esc(T(e))}</li>`).join('')}</ul></div>` : `<div class="status ok">${ok}</div>`);
  /** 画的格子和布局是不是同一圈 */
  const sameRing = () => rec.m && rec.m.ring.length === rec.cells.length && (() => { const s = new Set(rec.cells.map(M.key)); return rec.m.ring.every((p) => s.has(M.key(p))); })();
  /** 最远能到第几步 */
  function reach() {
    if (!M.traceLoop(rec.cells).ok) return 1;
    if (!sameRing() || M.checkStarts(rec.m).concat(M.checkPlaces(rec.m), M.checkFly(rec.m)).length) return 2;
    return M.checkSpecials(rec.m).length ? 3 : 4;
  }

  // ======================== 第 2 步：起点、终点、虚线 ========================
  const bare = (m) => ({ ...m, cards: [], shops: [] });
  /** 布局改了以后，抽卡格和固定商店跟着调整：还合规就不动，不合规才重新摆 */
  function settle(m) {
    const shops = m.shops.filter((n) => !M.specialProblem({ ...m, shops: m.shops.filter((x) => x !== n), cards: [] }, 'shops', n));
    const next = { ...m, shops };
    if (M.checkStarts(m).concat(M.checkFly(bare(m))).length) return;
    if (M.checkSpecials(next).length || M.checkFly(next).length) {
      const cards = M.placeCards({ ...m, shops: [] }, m.cards.length) || M.placeCards({ ...m, shops: [] }, 4) || [];
      m.cards = cards;
      m.shops = shops.filter((n) => !cards.includes(n));
    } else m.shops = shops;
  }
  function relay(m, len) { m.cards = m.cards || []; const keep = m.cards; m.cards = []; const sh = m.shops; m.shops = []; M.placeFly(m, len); m.cards = keep; m.shops = sh; settle(m); }
  const curLen = (m) => { const c = ORDER.find((x) => m.fly && m.fly[x]); return c ? M.flyLen(m, c) : 12; };
  /** 自动摆一版；放不下那么长的跑道就短一点 */
  function layoutFor(gap, len) {
    const loop = M.traceLoop(rec.cells).loop;
    let m = M.autoLayout(loop, gap, len);
    for (let k = len - 1; k >= M.LIMIT.laneMin && ORDER.some((c) => !m.lanes[c]); k--) m = M.autoLayout(loop, gap, k);
    return m;
  }
  function enterLayout() {
    change(() => {
      if (sameRing()) return;
      const old = rec.m, m = layoutFor(old ? old.gap : 3, old ? M.laneLen(old) : 5);
      m.count = old ? old.count : m.count;
      m.cards = M.placeCards(m, old ? old.cards.length : 4) || M.placeCards(m, 4) || [];
      rec.m = m;
    });
  }
  /** 当前工具下，哪些格子可以点：[{p 坐标, go 点了做什么, big 2×2}] */
  function targets() {
    const m = rec.m, N = m.ring.length, out = [];
    if (step === 2 && part === 'first') {
      m.ring.forEach((p, k) => {
        const n = k + 1;
        if (n === m.first[col]) return;
        if (col === 'red') { out.push({ p, go: () => { m.ring = m.ring.slice(k).concat(m.ring.slice(0, k)); M.placeLanes(m); M.placeBases(m); relay(m); } }); return; }
        const t = { ...m, first: { ...m.first, [col]: n } };
        if (M.checkStarts(t).length) return;
        out.push({ p, go: () => { m.first[col] = n; M.placeLanes(m); M.placeBases(m); relay(m); } });
      });
    } else if (step === 2 && part === 'lane') {
      const busy = M.busyCells(m, (what, c) => what !== 'lane' || c === col);   // 起飞点、机库会让开
      M.laneRoutes(m, col, busy).forEach((r) => { const p = r.path[r.path.length - 1], now = m.lanes[col]; if (now && M.same(now[now.length - 1], p)) return; out.push({ p, go: () => { m.lanes[col] = r.path; M.placeBases(m, true); settle(m); } }); });
    } else if (step === 2 && part === 'fly') {
      const len = curLen(m), b = bare(m);
      for (let n = 1; n <= N; n++) if (!(m.fly[col] && m.fly[col][0] === n) && !M.flyProblem(b, col, n, len)) out.push({ p: m.ring[n - 1], go: () => { m.fly[col] = [n, M.cellOf(m, col, M.relOf(m, col, n) + len)]; settle(m); } });
    } else if (step === 2 && part === 'takeoff') {
      M.takeoffSpots(m, col, M.busyCells(m, (what, c) => what === 'takeoff' && c === col)).forEach((p) => { if (!m.takeoff[col] || !M.same(p, m.takeoff[col])) out.push({ p, go: () => { m.takeoff[col] = p; } }); });
    } else if (step === 2 && part === 'hangar') {
      M.hangarSpots(M.busyCells(m, (what, c) => what === 'hangar' && c === col)).forEach((p) => { if (!m.hangar[col] || !M.same(p, m.hangar[col])) out.push({ p, dot: true, go: () => { m.hangar[col] = p; } }); });
    } else if (step === 3) {
      const list = m[kind], max = kind === 'cards' ? M.LIMIT.cards : M.LIMIT.fixed;
      m.ring.forEach((p, k) => {
        const n = k + 1;
        if (list.includes(n)) out.push({ p, on: true, go: () => { m[kind] = list.filter((x) => x !== n); } });
        else if (list.length < max && !M.specialProblem(m, kind, n)) out.push({ p, go: () => { m[kind] = [...list, n].sort((a, b) => a - b); } });
      });
    }
    return out;
  }
  let spots = [];
  function overlay(m) {
    const h = [];
    // 每条虚线飞过、会撞掉飞机的格子
    if (step < 4) M.crossAll(m) && ORDER.forEach((c) => M.crossOf(m, c).forEach((x) => {
      if (x.lane === c) return;
      const p = x.lane ? m.lanes[x.lane][x.j] : m.ring[x.n - 1], [a, b] = B.corner(p);
      h.push(`<rect x="${a + 4}" y="${b + 4}" width="42" height="42" rx="6" fill="none" stroke="${B.INK[c]}" stroke-width="4" stroke-dasharray="7 4"/>`);
    }));
    if (step === 2 && part === 'lane') { const [x, y] = B.center(m.ring[M.entryOf(m, col) - 1]); h.push(`<circle cx="${x}" cy="${y}" r="22" fill="none" stroke="${B.INK[col]}" stroke-width="5" style="cursor:grab" pointer-events="all"/>`); }
    if (step === 3) m.shops.forEach((n) => { const [a, b] = B.corner(m.ring[n - 1]); h.push(`<rect x="${a + 2}" y="${b + 2}" width="46" height="46" rx="5" fill="none" stroke="#c2408a" stroke-width="4"/>`); });
    const bad = new Set(errorsNow().flatMap((e) => e.cells).filter((p) => Array.isArray(p)).map(M.key));
    bad.forEach((k) => { const [a, b] = B.corner(k.split(',').map(Number)); h.push(`<rect x="${a + 2}" y="${b + 2}" width="46" height="46" rx="5" fill="#c43c00" fill-opacity=".25" stroke="#c43c00" stroke-width="4"/>`); });
    spots = step === 4 ? [] : targets();
    const ink = step === 3 ? '#1d2433' : B.INK[col];
    spots.forEach((s, i) => {
      const [a, b] = B.corner(s.p), [cx, cy] = s.dot ? [a + 50, b + 50] : [a + 25, b + 25];
      h.push(`<g class="hit" data-spot="${i}"><rect x="${s.dot ? a + 25 : a}" y="${s.dot ? b + 25 : b}" width="50" height="50" fill="transparent"/>${s.on ? `<rect x="${a + 2}" y="${b + 2}" width="46" height="46" rx="5" fill="none" stroke="${ink}" stroke-width="4"/>` : `<circle cx="${cx}" cy="${cy}" r="6" fill="${ink}" stroke="#fff" stroke-width="2.5"/>`}</g>`);
    });
    return h.join('');
  }
  function errorsNow() {
    const m = rec.m;
    if (step === 2) { const s = M.checkStarts(m); return s.length ? s : M.checkPlaces(m).concat(M.checkFly(m)); }
    return M.check(m);
  }

  // ======================== 侧栏 ========================
  const seg = (act, now, list) => `<div class="seg wrap">${list.map(([v, t]) => `<button data-act="${act}" data-v="${v}" class="${v === now ? 'on' : ''}" aria-pressed="${v === now}">${t}</button>`).join('')}</div>`;
  const stepper = (act, v, lo, hi, label) => `<div class="stepper" role="group" aria-label="${label}"><button data-act="${act}" data-v="-1" ${v <= lo ? 'disabled' : ''} aria-label="${L('减少', 'Less')}">−</button><b>${v}</b><button data-act="${act}" data-v="1" ${v >= hi ? 'disabled' : ''} aria-label="${L('增加', 'More')}">+</button></div>`;
  const colors = () => `<div class="colors">${ORDER.map((c) => `<button data-act="col" data-v="${c}" style="--pc:var(--c-${c});--pt:var(--t-${c})" class="${c === col ? 'on' : ''}" aria-pressed="${c === col}"><i></i>${NAME(c)}</button>`).join('')}</div>`;
  function fairTable(m) {
    const f = M.fairness(m);
    const rows = [['steps', L('到终点的步数', 'Steps to finish')], ['lane', L('跑道格数', 'Lane length')], ['skip', L('少走的格数', 'Skipped cells')], ['jumps', L('能跳格的格子', 'Jump cells')], ['saved', L('虚线省的步数', 'Steps saved by line')], ['ahead', L('离前一家起点', 'Cells to next start')], ['laneHit', L('跑道被虚线穿过', 'Lines over its lane')], ['sweep', L('虚线飞过几格', 'Cells its line crosses')]];
    return `<div><h3>${L('公平对照', 'Fairness check')}</h3><table class="fair-t"><thead><tr><th></th>${ORDER.map((c) => `<th style="--pt:var(--t-${c})">${NAME(c)}</th>`).join('')}</tr></thead><tbody>${rows.map(([k, t]) => { const v = ORDER.map((c) => f.rows[c][k]); return `<tr class="${new Set(v).size > 1 ? 'diff' : ''}"><th>${t}</th>${v.map((x) => `<td>${x}</td>`).join('')}</tr>`; }).join('')}</tbody></table></div>${f.notes.length ? `<ul class="notes">${f.notes.map((n) => `<li>${esc(T(n))}</li>`).join('')}</ul>` : ''}`;
  }
  const foot = (next) => `<div class="foot">${step > 1 ? `<button class="ghost" data-act="step" data-v="${step - 1}">${L('上一步', 'Back')}</button>` : '<span></span>'}${step < 4 ? `<button class="primary" data-act="step" data-v="${step + 1}" ${next ? '' : 'disabled'}>${L('下一步', 'Next')}</button>` : ''}</div>`;
  function side() {
    const m = rec.m;
    if (step === 1) {
      const t = M.traceLoop(rec.cells);
      return `<h2>${L('画路线', 'Draw the track')}</h2><p class="muted">${L('按住鼠标拖动，画出一圈首尾相连的格子。按右键拖动是擦除。', 'Hold and drag to draw one closed loop of cells. Drag with the right button to erase.')}</p>
        <div class="row">${seg('tool', tool, [['pen', L('画', 'Draw')], ['erase', L('擦', 'Erase')]])}<button class="ghost" data-act="clear" ${rec.cells.length ? '' : 'disabled'}>${L('清空', 'Clear')}</button></div>
        <div><h3>${L('对称', 'Symmetry')}</h3>${seg('sym', sym, [['none', L('不对称', 'None')], ['flip', L('左右', 'Mirror')], ['turn', L('四个方向', 'Four-way')]])}</div>
        <div id="draw-info" style="display:contents">${drawInfo(t)}</div>
        <div><h3>${L('从现成的形状开始', 'Start from a shape')}</h3><div class="tmpl">${TEMPLATES.map(([n, c], i) => `<button data-act="tmpl" data-v="${i}">${cellsSvg(c)}${n()}</button>`).join('')}</div></div>${foot(t.ok)}`;
    }
    const errs = errorsNow();
    if (step === 2) {
      const hint = {
        first: col === 'red' ? L('点一格，把它定为 1 号格（红方第一格）。编号会重排，另外三家跟着一起转。', 'Click a cell to make it cell 1, Red\'s first cell. Numbers shift and the other three starts move with it.') : L(`点${NAME(col)}的本色格，定为${NAME(col)}的第一格。圆点是可以选的，两家起点至少隔 ${M.LIMIT.apart} 格。`, `Click one of ${NAME(col)}'s own cells as its first cell. Dots mark the options; starts must be at least ${M.LIMIT.apart} cells apart.`),
        lane: L('点一个圆点作为终点，跑道会从入口格自动连过去。想自己定走法，就从带圈的入口格按住拖动，画满跑道和终点格。', 'Click a dot as the finish and the lane links itself. To choose the path yourself, drag from the circled entry cell through the whole lane to the finish.'),
        fly: L('点一个圆点作为虚线的起点，终点按省的步数自动算出来。虚线框标出飞过时会撞掉飞机的格子。', 'Click a dot as the start of the line; its end follows from the steps saved. Dashed boxes mark cells where flying over knocks planes back.'),
        takeoff: L('点一个圆点放起飞点，要挨着第一格。', 'Click a dot for the launch pad, next to the first cell.'),
        hangar: L('点一个圆点放机库，圆点是 2×2 机库的中心。', 'Click a dot for the hangar; the dot is the center of the 2×2 block.'),
      }[part];
      const hits = part === 'fly' && m.fly[col] ? M.crossOf(m, col).filter((x) => x.lane !== col).map((x) => (x.lane ? L(`${NAME(x.lane)}跑道 L${x.j + 1}`, `${NAME(x.lane)}'s L${x.j + 1}`) : L(`${x.n} 号格`, `cell ${x.n}`))) : null;
      return `<h2>${L('起点、终点、虚线', 'Starts, finishes, flight lines')}</h2>
        <div class="row between"><span>${L('少走的格数', 'Skipped cells')} <small>${L('入口到第一格之间，四家相同', 'between entry and first cell, same for all')}</small></span>${stepper('gap', m.gap, 0, M.LIMIT.gapMax, L('少走的格数', 'Skipped cells'))}</div>
        ${seg('part', part, [['first', L('起点', 'Start')], ['lane', L('终点', 'Finish')], ['fly', L('虚线', 'Line')], ['takeoff', L('起飞点', 'Pad')], ['hangar', L('机库', 'Hangar')]])}${colors()}<p class="muted">${hint}</p>
        ${part === 'fly' ? `<div class="row between"><span>${L('虚线省的步数', 'Steps saved')} <small>${L('四家相同', 'same for all')}</small></span>${stepper('len', curLen(m), M.LIMIT.flyMin, M.LIMIT.flyMax, L('虚线省的步数', 'Steps saved'))}</div>${hits ? `<p>${hits.length ? L(`${NAME(col)}的虚线会撞到：${hits.join('、')}`, `${NAME(col)}'s line hits: ${hits.join(', ')}`) : L(`${NAME(col)}的虚线不经过任何格子。`, `${NAME(col)}'s line crosses no cells.`)}</p>` : ''}` : ''}
        ${part === 'lane' ? `<div class="row between"><span>${L('跑道格数', 'Lane length')} <small>${L('不算终点格，四家相同', 'without the finish, same for all')}</small></span>${stepper('lanelen', M.laneLen(m), M.LIMIT.laneMin, M.LIMIT.laneMax, L('跑道格数', 'Lane length'))}</div>` : ''}
        <button class="ghost" data-act="auto">${L('全部重新自动摆放', 'Rearrange everything automatically')}</button>
        ${statusBox(errs, L('布局合规。', 'The layout is valid.'))}${fairTable(m)}${foot(!errs.length)}`;
    }
    if (step === 3) return `<h2>${L('特殊格', 'Special cells')}</h2>
        ${seg('kind', kind, [['cards', L('🃏 抽卡格', '🃏 Supply cells')], ['shops', L('🛒 固定商店', '🛒 Fixed shops')]])}
        <p class="muted">${kind === 'cards' ? L('点带圆点的格子放抽卡格，再点一次拿掉。停在抽卡格上不跳格，所以四种颜色的跳格机会要保持一样多。', 'Click a dotted cell to add a supply cell, click again to remove it. Planes don\'t jump from supply cells, so jumps must stay equal for all colors.') : L(`点带圆点的格子放固定商店，最多 ${M.LIMIT.fixed} 个。它整局都在，不算进随机商店的个数。`, `Click a dotted cell to add a fixed shop, up to ${M.LIMIT.fixed}. It stays all game and doesn't count toward the random shops.`)}</p>
        <div class="row between"><span>${L('抽卡格', 'Supply cells')}</span>${stepper('ncards', m.cards.length, 0, M.LIMIT.cards, L('抽卡格', 'Supply cells'))}</div>
        <div class="row between"><span>${L('随机商店', 'Random shops')}</span>${stepper('nshops', m.count.shops, 0, M.LIMIT.shops, L('随机商店', 'Random shops'))}</div>
        <div class="row between"><span>${L('初始宝箱', 'Starting chests')}</span>${stepper('nchests', m.count.chests, 0, M.LIMIT.chests, L('初始宝箱', 'Starting chests'))}</div>
        <div class="row between"><span>${L('固定商店', 'Fixed shops')}</span><b>${m.shops.length}</b></div>
        <div class="row"><button class="ghost" data-act="sample" ${errs.length ? 'disabled' : ''}>${L('随机摆一次看看', 'Try a random setup')}</button>${sample ? `<button class="ghost" data-act="unsample">${L('收起', 'Hide')}</button>` : ''}</div>
        ${statusBox(errs, L('特殊格合规。', 'Special cells are valid.'))}${fairTable(m)}${foot(!errs.length)}`;
    const f = (rec.file && rec.file.fair) || {};
    return `<h2>${L('命名和导出', 'Name and export')}</h2>${rec.tpl ? `<p class="muted">${L('这是模板，游戏里已经有了，不用导出。改名字也会存成一张新地图。', 'This is a template; it\'s already in the game, so there\'s nothing to export. Renaming it also makes a new map.')}</p>` : ''}
      <label>${L('地图名称', 'Map name')}<br><input id="name2" class="ed-name" style="border-color:var(--line);margin-top:4px;width:100%" maxlength="20" value="${esc(rec.name)}"></label>
      ${errs.length ? statusBox(errs, '') : `<div class="row">${rec.tpl ? '' : `<button class="primary" data-act="export" data-uid="${rec.uid}">${L('导出地图文件', 'Export map file')}</button>`}<button class="ghost" data-act="sim" data-uid="${rec.uid}">${L('模拟对弈', 'Simulate')}</button></div>
      <div><h3>${L('平衡性', 'Balance')}</h3>${[4, 3, 2].filter((n) => f[n]).map((n) => { const v = verdictOf(rec.file, n); return `<div class="status ${v === 'fair' ? 'ok' : ''}" style="margin-bottom:8px"><b>${L(`${n} 人局`, `${n} players`)} · ${v === 'fair' ? L('公平', 'Fair') : v === 'unfair' ? L('不平衡', 'Unbalanced') : L('局数不够', 'Too few games')}</b><br>${ORDER.slice(0, n).map((c) => `${NAME(c)} ${(f[n].rates[c] * 100).toFixed(1)}%`).join(' · ')}<br>${L(`模拟 ${f[n].games} 局`, `${f[n].games} games`)}</div>`; }).join('') || `<p class="muted">${L(`还没有模拟过。各颜色用同样的难度模拟 ${M.FAIR.games} 局以上，才能判断地图公不公平。`, `Not simulated yet. Run ${M.FAIR.games} or more games with all colors at the same level to judge the balance.`)}</p>`}</div>`}
      ${fairTable(m)}${foot()}`;
  }

  // ======================== 画面 ========================
  function render() {
    if (!rec) { library(); return; }
    document.title = rec.name + ' · ' + L('FAF 地图编辑器', 'FAF Map Editor');
    rec.step = step;
    const far = reach(), names = [L('路线', 'Track'), L('布局', 'Layout'), L('特殊格', 'Specials'), L('完成', 'Finish')];
    head(`<button class="ghost" data-act="home">${L('← 我的地图', '← My maps')}</button><b>${esc(rec.name)}</b>${rec.tpl ? `<small>${L('模板 · 改动会自动存成新地图', 'Template · changes are saved as a new map')}</small>` : ''}<span class="sp"></span><nav class="steps">${names.map((n, i) => `<button data-act="step" data-v="${i + 1}" class="${step === i + 1 ? 'on' : ''}" ${step === i + 1 ? 'aria-current="step"' : ''} ${i + 1 > far && i + 1 !== step ? 'disabled' : ''}>${i + 1} ${n}</button>`).join('')}</nav><span class="sp"></span><button class="ghost" data-act="undo" ${undo.length ? '' : 'disabled'}>${L('撤销', 'Undo')}</button><button class="ghost" data-act="redo" ${redo.length ? '' : 'disabled'}>${L('重做', 'Redo')}</button>${langBtn()}`);
    const old = document.querySelector('.side-ed'), top = old && old.dataset.step === String(step) ? old.scrollTop : 0;
    const pic = step === 1 ? `<svg id="pad" class="draw" viewBox="0 0 950 950">${drawSvg(rec.cells, M.traceLoop(rec.cells))}</svg>`
      : B.svg({ ...rec.m, id: 'draft' }, { labels: true, field: sample && step > 2 ? sample : null, inner: overlay(rec.m), attrs: 'id="pad"' });
    $('app').innerHTML = `<div class="work"><div class="canvas">${pic}</div><section class="side-ed" data-step="${step}">${side()}</section></div>`;
    document.querySelector('.side-ed').scrollTop = top;
    if (step === 1) bindDraw($('pad'));
    if (step === 2 && part === 'lane') bindLane($('pad'));
    if ($('name2')) { $('name2').oninput = (ev) => { if (ev.target.value === rec.name) return; fork(); rec.name = M.cleanName(ev.target.value) || L('未命名', 'Untitled'); touch(); }; $('name2').onchange = render; }
  }
  function goStep(n) {
    if (n === 2 && step === 1) { if (!M.traceLoop(rec.cells).ok) return; step = 2; enterLayout(); touch(); return; }
    if (n > Math.max(reach(), 1)) return;
    if (n > 1 && !sameRing()) { step = 2; enterLayout(); touch(); return; }
    step = n; sample = null; touch(); render();
  }
  /** 抽卡格个数：有的个数摆不匀，跳到下一个能摆匀的 */
  function setCards(d) {
    const m = rec.m;
    for (let k = m.cards.length + d; k >= 0 && k <= M.LIMIT.cards; k += d) {
      const cards = k ? M.placeCards({ ...m, cards: [] }, k) : [];
      if (cards) { m.cards = cards; return; }
    }
    toast(L('这张地图摆不下更多抽卡格了：再多就没法让跳格机会一样多。', 'No more supply cells fit without making jumps unequal.'), 4000);
  }
  /** 四家的跑道一起变长、变短 */
  function setLane(d) {
    const m = rec.m, len = M.laneLen(m) + d;
    const t = copy(m); t.laneLen = len; t.hangar = {}; t.takeoff = {};   // 起飞点、机库给跑道让位
    M.placeLanes(t); M.placeBases(t);
    if (len < M.LIMIT.laneMin || len > M.LIMIT.laneMax || M.checkPlaces(t).length) { toast(L(`这张地图放不下 ${len} 格的跑道。`, `Lanes of ${len} cells don't fit this map.`), 4000); return; }
    Object.assign(m, t); settle(m);
  }
  // ---- 从入口格拖着画跑道 ----
  let lane = null;
  const laneFree = (p) => { const busy = M.busyCells(rec.m, (what, c) => what !== 'lane' || c === col); return M.inside(p) && !busy.has(M.key(p)); };
  function bindLane(svg) {
    const size = M.laneLen(rec.m) + 1, entry = rec.m.ring[M.entryOf(rec.m, col) - 1];
    const cellAt = (ev) => where(svg, ev).map((v) => clamp(Math.round(v)));
    const live = () => {
      let g = svg.querySelector('#lane-live');
      if (!g) { g = document.createElementNS('http://www.w3.org/2000/svg', 'g'); g.id = 'lane-live'; g.setAttribute('pointer-events', 'none'); svg.appendChild(g); }
      g.innerHTML = lane.map((p, i) => { const [x, y] = B.corner(p); return rect(p, i === size - 1 ? B.INK[col] : B.HEX[col], 'stroke="#1d2433" stroke-width="3"') + `<text x="${x + 25}" y="${y + 26}" text-anchor="middle" dominant-baseline="central" font-size="18" font-weight="700" fill="#fff" stroke="#1d2433" stroke-width="4" paint-order="stroke">${i === size - 1 ? 'F' : i + 1}</text>`; }).join('');
    };
    svg.style.touchAction = 'none';
    svg.addEventListener('pointerdown', (ev) => { if (ev.button === 0 && M.same(cellAt(ev), entry)) { ev.preventDefault(); lane = []; svg.setPointerCapture(ev.pointerId); live(); } });
    svg.addEventListener('pointermove', (ev) => {
      if (!lane) return;
      const to = cellAt(ev);
      for (const p of line(lane[lane.length - 1] || entry, to).slice(1)) {
        const k = lane.findIndex((q) => M.same(q, p));
        if (k >= 0) lane.length = k + 1;                       // 往回拖就缩短
        else if (M.same(p, entry)) lane.length = 0;
        else if (lane.length < size && laneFree(p)) lane.push(p);
        else break;
      }
      live();
    });
    svg.addEventListener('pointerup', () => {
      if (!lane) return;
      const got = lane; lane = null;
      if (got.length === size) change(() => { rec.m.lanes[col] = got; M.placeBases(rec.m, true); settle(rec.m); });
      else { render(); if (got.length) toast(L(`跑道加终点格一共要画 ${size} 格，刚才只画了 ${got.length} 格。`, `Draw ${size} cells, finish included; you drew ${got.length}.`), 4000); }
    });
    svg.addEventListener('pointercancel', () => { lane = null; render(); });
  }
  function setLen(d) {
    const m = rec.m;
    for (let len = curLen(m) + d * 4; len >= M.LIMIT.flyMin && len <= M.LIMIT.flyMax; len += d * 4) {
      const t = copy(bare(m)); M.placeFly(t, len);
      if (!M.checkFly(t).length) { m.fly = t.fly; settle(m); return; }
    }
    toast(L('这张地图摆不出那么长（短）的四条虚线。', 'Four lines of that length don\'t fit this map.'), 4000);
  }

  const byUid = (u) => TPL.concat(recs).find((r) => r.uid === u);
  const ACT = {
    lang: () => { I18N.set(I18N.lang === 'en' ? 'zh' : 'en'); document.documentElement.lang = I18N.lang === 'en' ? 'en' : 'zh-CN'; render(); },
    new: () => openRec(create([], L('新地图', 'New map'))),
    import: () => $('file').click(),
    open: (d) => openRec(byUid(d.uid)),
    home: async () => { await flush(); rec = null; render(); },
    export: (d) => exportMap(byUid(d.uid)),
    sim: (d) => simulate(byUid(d.uid)),
    copy: async (d) => { const r = byUid(d.uid), c = copy(r); const n = create(c.cells, title(r), c.m); n.step = r.step; if (r.file) n.file = { ...c.file, name: n.name }; await call('PUT', '/api/maps/' + n.uid, n); render(); },
    del: async (d) => { const r = byUid(d.uid); if (!await ask(L(`删除“${r.name}”？`, `Delete "${r.name}"?`), L('删掉就找不回来了。已经导出的地图文件、已经导入游戏的地图不受影响。', 'This can\'t be undone. Exported files and maps already imported into the game are not affected.'), L('删除', 'Delete'))) return; await call('DELETE', '/api/maps/' + r.uid); recs = recs.filter((x) => x !== r); render(); },
    undo: () => travel(undo, redo), redo: () => travel(redo, undo),
    step: (d) => goStep(+d.v),
    tool: (d) => { tool = d.v; render(); }, sym: (d) => { sym = d.v; render(); },
    clear: () => change(() => { rec.cells = []; }),
    tmpl: (d) => change(() => { rec.cells = copy(TEMPLATES[d.v][1]); }),
    part: (d) => { part = d.v; render(); }, col: (d) => { col = d.v; render(); }, kind: (d) => { kind = d.v; render(); },
    gap: (d) => change(() => { const m = rec.m; m.gap += +d.v; M.placeLanes(m); M.placeBases(m, true); relay(m); }),
    lanelen: (d) => change(() => setLane(+d.v)),
    len: (d) => change(() => setLen(+d.v)),
    auto: () => change(() => { const o = rec.m, m = layoutFor(o.gap, M.laneLen(o)); m.count = o.count; m.cards = M.placeCards(m, o.cards.length) || M.placeCards(m, 4) || []; m.shops = []; rec.m = m; }),
    ncards: (d) => change(() => setCards(+d.v)),
    nshops: (d) => change(() => { rec.m.count.shops += +d.v; }),
    nchests: (d) => change(() => { rec.m.count.chests += +d.v; }),
    sample: () => { sample = E.rollField(M.finish({ ...rec.m, name: rec.name }), 'classic'); render(); },
    unsample: () => { sample = null; render(); },
  };
  document.addEventListener('click', (ev) => {
    const spot = ev.target.closest('[data-spot]');
    if (spot) { change(spots[+spot.dataset.spot].go); return; }
    const b = ev.target.closest('[data-act]');
    if (b && !b.disabled) Promise.resolve(ACT[b.dataset.act](b.dataset)).catch((e) => toast(L('出错了：', 'Error: ') + e.message, 6000));
  });
  document.addEventListener('keydown', (ev) => {
    if (!rec || stroke || lane || !(ev.ctrlKey || ev.metaKey) || /INPUT|TEXTAREA/.test(ev.target.tagName)) return;
    const k = ev.key.toLowerCase();
    if (k === 'z' || k === 'y') { ev.preventDefault(); if (k === 'y' || ev.shiftKey) travel(redo, undo); else travel(undo, redo); }
  });
  $('file').onchange = async () => {
    const files = [...$('file').files]; $('file').value = '';
    const bad = [];
    let ok = 0;
    for (const f of files) {
      try {
        if (f.size > 200000) throw { zh: '文件太大，不是地图文件。', en: 'The file is too big to be a map.' };
        const { id, cross, name, fair, ...m } = M.parse(await f.text());
        const r = create(m.ring.slice(), name, m);
        r.step = 4; if (fair) r.file.fair = fair;
        await call('PUT', '/api/maps/' + r.uid, r); ok++;
      } catch (e) { bad.push(f.name + L('：', ': ') + (e.zh ? T(e) : e.message)); }
    }
    render();
    toast([ok ? L(`导入了 ${ok} 张地图`, `Imported ${ok} map${ok > 1 ? 's' : ''}`) : '', ...bad].filter(Boolean).join(L('；', '; ')), bad.length ? 8000 : 2600);
  };

  (async () => {
    new EventSource('/api/alive');   // 告诉服务器窗口还开着
    document.documentElement.lang = I18N.lang === 'en' ? 'en' : 'zh-CN';
    try { recs = (await call('GET', '/api/maps')).maps; } catch (e) { toast(L('读不到地图：', 'Can\'t load maps: ') + e.message, 8000); }
    const u = new URLSearchParams(location.search).get('open');
    if (u) history.replaceState(null, '', '/');
    if (u && byUid(u)) openRec(byUid(u)); else render();
  })();
})();
