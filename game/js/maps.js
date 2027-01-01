/*
 * 自制地图：检查、导入导出、公平性。游戏和地图编辑器共用，纯逻辑，不碰界面。
 *
 * 地图文件（.fafmap，内容是 JSON）：
 *   format 'faf-map'，v 1（跑道不是 5 格时是 2，老版本游戏会提示要更新），name 名称
 *   ring    外圈格子 [[列, 行], …]，第 1 个就是 1 号格，顺时针；格数是 4 的倍数
 *   gap     少走的格数：每色跑道入口和自家第一格之间隔几格（经典地图是 3），四色相同
 *   first   {颜色: 第一格的编号}；红方固定是 1
 *   lanes   {颜色: [L1..Ln, 终点格]}；跑道 3~8 格，四色相同（经典地图是 5）
 *   takeoff {颜色: 起飞点}，hangar {颜色: 2×2 机库的左上角}
 *   fly     {颜色: [虚线起点编号, 终点编号]}
 *   cards   抽卡格编号，shops 固定商店格编号，count {chests, shops} 开局随机的宝箱、商店个数
 *   fair    （可选）编辑器里模拟对弈的结果
 * cross（虚线飞过的格子）和 id（内容的指纹）由这里算出来，不信文件里写的。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./engine.js'), require('./board.js'));
  else (root.FXQ = root.FXQ || {}).Maps = factory(root.FXQ.Engine, root.FXQ.Board);
})(typeof globalThis !== 'undefined' ? globalThis : this, function (E, B) {
  'use strict';
  const ORDER = E.ORDER, GRID = B.GRID;
  const LIMIT = { ringMin: 36, ringMax: 68, gapMax: 6, apart: 8, laneMin: 3, laneMax: 8, flyMin: 4, flyMax: 24, cards: 8, shops: 6, chests: 8, fixed: 4 };
  const NAME = { red: ['红方', 'Red'], blue: ['蓝方', 'Blue'], yellow: ['黄方', 'Yellow'], green: ['绿方', 'Green'] };
  const key = ([x, y]) => x + ',' + y;
  const same = (a, b) => a[0] === b[0] && a[1] === b[1];
  const DIR = [[1, 0], [0, 1], [-1, 0], [0, -1]];
  const inside = ([x, y]) => x >= 0 && y >= 0 && x < GRID && y < GRID;
  const near = ([x, y]) => DIR.map(([a, b]) => [x + a, y + b]).filter(inside);
  const wrap = (n, N) => ((((n - 1) % N) + N) % N) + 1;
  const err = (zh, en, cells) => ({ zh, en, cells: cells || [] });

  // ======================== 第 1 步：外圈 ========================
  /** 画出来的一堆格子能不能连成一圈。返回 { ok, errors, loop }，loop 是顺时针排好的格子 */
  function traceLoop(cells) {
    const set = new Map(cells.map((p) => [key(p), p]));
    const n = set.size, errors = [];
    if (!n) return { ok: false, errors: [err('还没有画路线。', 'Nothing drawn yet.')], loop: null, n };
    const links = (p) => near(p).filter((q) => set.has(key(q)));
    const ends = [], crowd = [];
    set.forEach((p) => { const d = links(p).length; if (d < 2) ends.push(p); else if (d > 2) crowd.push(p); });
    if (ends.length) errors.push(err(`路线没有封闭：有 ${ends.length} 个断头。`, `The track isn't closed: ${ends.length} loose end${ends.length > 1 ? 's' : ''}.`, ends));
    if (crowd.length) errors.push(err('有的格子连着 3 格以上：路线不能交叉、分叉，也不能紧贴着并排走。', 'Some cells touch 3 or more others: the track can\'t cross, fork or run right beside itself.', crowd));
    let loop = null;
    if (!errors.length) {
      const start = [...set.values()].sort((a, b) => a[1] - b[1] || a[0] - b[0])[0];
      loop = [start];
      let prev = null, cur = start;
      for (;;) {
        const next = links(cur).find((q) => !prev || !same(q, prev));
        if (same(next, start)) break;
        loop.push(next); prev = cur; cur = next;
      }
      if (loop.length < n) { errors.push(err('画了不止一圈，只能有一条封闭的路线。', 'There is more than one loop; only one closed track is allowed.', [...set.values()].filter((p) => !loop.some((q) => same(p, q))))); loop = null; }
      else {
        let area = 0;
        loop.forEach((p, i) => { const q = loop[(i + 1) % n]; area += p[0] * q[1] - q[0] * p[1]; });
        if (area < 0) loop.reverse();   // 屏幕上 y 朝下：面积为正是顺时针
      }
    }
    if (n < LIMIT.ringMin || n > LIMIT.ringMax) errors.push(err(`外圈要有 ${LIMIT.ringMin}~${LIMIT.ringMax} 格，现在 ${n} 格。`, `The ring needs ${LIMIT.ringMin}–${LIMIT.ringMax} cells; it has ${n}.`));
    if (n % 4) errors.push(err(`外圈格数要是 4 的倍数，四种颜色才能一样多：现在 ${n} 格，要${n % 4 === 1 ? '减 1 格' : n % 4 === 3 ? '加 1 格' : '加或减 2 格'}。`, `The ring length must be a multiple of 4 so every color gets as many cells: it has ${n}.`));
    return { ok: !errors.length, errors, loop: errors.length ? null : loop, n };
  }

  // ======================== 位置计算 ========================
  /** 相对第几格（1 = 本色第一格） */
  const relOf = (m, c, n) => wrap(n - m.first[c] + 1, m.ring.length);
  const cellOf = (m, c, rel) => wrap(m.first[c] + rel - 1, m.ring.length);
  /** 跑道几格（不算终点）。laneLen 只在编辑器的草稿里有 */
  const laneLen = (m) => { const c = ORDER.find((x) => m.lanes && m.lanes[x]); return m.laneLen || (c ? m.lanes[c].length - 1 : 5); };
  const entryRel = (m) => m.ring.length - m.gap;
  const entryOf = (m, c) => cellOf(m, c, entryRel(m));
  const colorOk = (c, n) => E.ringColor(n) === c;
  /** 这一格有谁走不到（自家入口和第一格之间） */
  const skippedBy = (m, n) => ORDER.filter((c) => m.first[c] && relOf(m, c, n) > entryRel(m));
  const entries = (m) => ORDER.filter((c) => m.first[c]).map((c) => entryOf(m, c));
  /** 落在上面会跳格的本色格 */
  function jumpCells(m, c) {
    const out = [], stop = new Set([...entries(m), ...(m.cards || [])]);
    for (let r = 1; r + E.JUMP <= entryRel(m); r += E.JUMP) { const n = cellOf(m, c, r); if (!stop.has(n)) out.push(n); }
    return out;
  }
  /** 虚线从哪些格子上飞过（按飞行方向排好）：线段在格子里至少有 1/5 格长才算 */
  function crossOf(m, c) {
    const fl = m.fly && m.fly[c];
    if (!fl) return [];
    const [ax, ay] = m.ring[fl[0] - 1], [bx, by] = m.ring[fl[1] - 1], dx = bx - ax, dy = by - ay, len = Math.hypot(dx, dy);
    if (!len) return [];
    /** 线段在格子里的那一段：[开始, 结束]，0~1 */
    const clip = ([x, y]) => {
      let t0 = 0, t1 = 1;
      for (const [o, d, lo] of [[ax, dx, x - 0.5], [ay, dy, y - 0.5]]) {
        if (!d) { if (o <= lo || o >= lo + 1) return null; continue; }
        const a = (lo - o) / d, b = (lo + 1 - o) / d;
        t0 = Math.max(t0, Math.min(a, b)); t1 = Math.min(t1, Math.max(a, b));
      }
      return (t1 - t0) * len >= 0.2 ? t0 : null;
    };
    const hits = [];
    m.ring.forEach((p, k) => { if (k + 1 === fl[0] || k + 1 === fl[1]) return; const t = clip(p); if (t !== null) hits.push([t, { n: k + 1 }]); });
    ORDER.forEach((lane) => ((m.lanes || {})[lane] || []).slice(0, -1).forEach((p, j) => { const t = clip(p); if (t !== null) hits.push([t, { lane, j }]); }));
    return hits.sort((a, b) => a[0] - b[0]).map((x) => x[1]);
  }
  const crossAll = (m) => Object.fromEntries(ORDER.map((c) => [c, crossOf(m, c)]));

  // ======================== 检查 ========================
  /** 起点。返回错误列表 */
  function checkStarts(m) {
    const out = [], N = m.ring.length;
    if (!Number.isInteger(m.gap) || m.gap < 0 || m.gap > LIMIT.gapMax) out.push(err(`少走的格数要是 0~${LIMIT.gapMax}。`, `Skipped cells must be 0–${LIMIT.gapMax}.`));
    const missing = ORDER.filter((c) => !Number.isInteger(m.first[c]) || m.first[c] < 1 || m.first[c] > N);
    if (missing.length) return out.concat(err(`还没定起点：${missing.map((c) => NAME[c][0]).join('、')}。`, `No start yet: ${missing.map((c) => NAME[c][1]).join(', ')}.`));
    if (m.first.red !== 1) out.push(err('红方第一格必须是 1 号格。', 'Red\'s first cell must be cell 1.'));
    ORDER.forEach((c) => { if (!colorOk(c, m.first[c])) out.push(err(`${NAME[c][0]}的第一格要在本色格上，跳格机会才会一样多。`, `${NAME[c][1]}'s first cell must be its own color, so jumps stay equal.`, [m.ring[m.first[c] - 1]])); });
    const by = ORDER.slice().sort((a, b) => m.first[a] - m.first[b]);
    by.forEach((c, k) => {
      const d = by[(k + 1) % 4], gap = ((m.first[d] - m.first[c] + N) % N) || 0;
      if (gap < LIMIT.apart) out.push(err(`${NAME[c][0]}和${NAME[d][0]}的起点只隔 ${gap} 格，至少要 ${LIMIT.apart} 格，不然一起飞就容易被撞。`, `${NAME[c][1]} and ${NAME[d][1]} start ${gap} cells apart; they need at least ${LIMIT.apart}.`, [m.ring[m.first[c] - 1], m.ring[m.first[d] - 1]]));
    });
    return out;
  }
  /** 跑道、起飞点、机库：在方格里、互不重叠、跑道从入口连出来 */
  function checkPlaces(m) {
    const out = [], used = new Map(m.ring.map((p) => [key(p), '外圈']));
    const take = (p, zh, en, what) => {
      if (!Array.isArray(p) || !p.every(Number.isInteger) || !inside(p)) { out.push(err(`${zh}在方格外面。`, `${en} is off the grid.`)); return; }
      if (used.has(key(p))) out.push(err(`${zh}和${used.get(key(p))}重叠了。`, `${en} overlaps something else.`, [p]));
      else used.set(key(p), what || zh);
    };
    ORDER.forEach((c) => {
      const [zh, en] = NAME[c], ln = (m.lanes || {})[c];
      if (!Array.isArray(ln) || !ln.length) { out.push(err(`${zh}还没定终点。`, `${en} has no finish yet.`)); return; }
      if (ln.length - 1 < LIMIT.laneMin || ln.length - 1 > LIMIT.laneMax) out.push(err(`${zh}的跑道要有 ${LIMIT.laneMin}~${LIMIT.laneMax} 格，现在 ${ln.length - 1} 格。`, `${en}'s lane needs ${LIMIT.laneMin}–${LIMIT.laneMax} cells; it has ${ln.length - 1}.`, ln));
      ln.forEach((p) => take(p, `${zh}的跑道`, `${en}'s lane`));
      const path = [m.ring[entryOf(m, c) - 1], ...ln];
      if (path.some((p, i) => i && Math.abs(p[0] - path[i - 1][0]) + Math.abs(p[1] - path[i - 1][1]) !== 1)) out.push(err(`${zh}的跑道没有从入口格连到终点。`, `${en}'s lane isn't connected to its entry.`, ln));
    });
    ORDER.forEach((c) => {
      const [zh, en] = NAME[c], t = (m.takeoff || {})[c], h = (m.hangar || {})[c];
      if (!t) out.push(err(`${zh}的起飞点没地方放。`, `No room for ${en}'s launch pad.`)); else {
        take(t, `${zh}的起飞点`, `${en}'s launch pad`);
        const f = m.ring[m.first[c] - 1];
        if (Math.max(Math.abs(t[0] - f[0]), Math.abs(t[1] - f[1])) > 1) out.push(err(`${zh}的起飞点要挨着第一格。`, `${en}'s launch pad must be next to its first cell.`, [t]));
      }
      if (!h) out.push(err(`${zh}的机库没地方放。`, `No room for ${en}'s hangar.`)); else [[0, 0], [1, 0], [0, 1], [1, 1]].forEach(([a, b]) => take([h[0] + a, h[1] + b], `${zh}的机库`, `${en}'s hangar`, `${zh}的机库 `));
    });
    const lens = ORDER.map((c) => ((m.lanes || {})[c] || []).length - 1);
    if (lens.every((n) => n > 0) && new Set(lens).size > 1) out.push(err(`四条跑道要一样长：现在是 ${ORDER.map((c, k) => NAME[c][0] + lens[k]).join('、')} 格。`, `All four lanes must be the same length; now ${ORDER.map((c, k) => NAME[c][1] + ' ' + lens[k]).join(', ')}.`));
    // 机库的 4 格互相不算重叠：take 里每格的坐标不同，不会误报
    return out;
  }
  /** 虚线能不能从这一格起飞（len 是省的格数）。不行就返回原因 */
  function flyProblem(m, c, n, len) {
    const r = relOf(m, c, n), stop = entries(m);
    if (!colorOk(c, n)) return ['要从本色格起飞', 'must start on its own color'];
    if (r + E.JUMP > entryRel(m) || r + len + E.JUMP > entryRel(m)) return ['会越过或太靠近自家入口', 'would pass or come too close to its own entry'];
    if (stop.includes(n) || stop.includes(cellOf(m, c, r + len))) return ['起点、终点不能是跑道入口格', 'can\'t start or end on a lane entry'];
    if ((m.cards || []).includes(n) || (m.cards || []).includes(cellOf(m, c, r + len)) || (m.shops || []).includes(n)) return ['起点、终点不能是抽卡格，起点不能是商店格', 'can\'t use supply cells, or start on a shop'];
    return null;
  }
  const flyLen = (m, c) => (m.fly && m.fly[c] ? relOf(m, c, m.fly[c][1]) - relOf(m, c, m.fly[c][0]) : 0);
  function checkFly(m) {
    const out = [], lens = {};
    ORDER.forEach((c) => {
      const [zh, en] = NAME[c], fl = (m.fly || {})[c];
      if (!fl) { out.push(err(`${zh}还没有虚线。`, `${en} has no flight line yet.`)); return; }
      lens[c] = flyLen(m, c);
      if (lens[c] % 4 || lens[c] < LIMIT.flyMin || lens[c] > LIMIT.flyMax) { out.push(err(`${zh}的虚线省的步数要是 ${LIMIT.flyMin}~${LIMIT.flyMax} 之间 4 的倍数。`, `${en}'s flight line must save a multiple of 4 steps (${LIMIT.flyMin}–${LIMIT.flyMax}).`)); return; }
      const why = flyProblem(m, c, fl[0], lens[c]);
      if (why) out.push(err(`${zh}的虚线${why[0]}。`, `${en}'s flight line ${why[1]}.`, fl.map((n) => m.ring[n - 1])));
    });
    if (new Set(Object.values(lens)).size > 1) out.push(err(`四条虚线省的步数要一样：现在是 ${ORDER.filter((c) => lens[c]).map((c) => NAME[c][0] + lens[c]).join('、')}。`, 'All four flight lines must save the same number of steps.'));
    return out;
  }
  /** 这一格能不能放抽卡格 / 固定商店。不行就返回原因 */
  function specialProblem(m, kind, n) {
    const skip = skippedBy(m, n);
    if (skip.length) return [`${skip.map((c) => NAME[c][0]).join('、')}走不到这一格，放在这里不公平`, `${skip.map((c) => NAME[c][1]).join(', ')} never pass${skip.length > 1 ? '' : 'es'} this cell, so it would be unfair`];
    const from = ORDER.filter((c) => m.fly && m.fly[c]).map((c) => m.fly[c][0]), to = ORDER.filter((c) => m.fly && m.fly[c]).map((c) => m.fly[c][1]);
    if (from.includes(n)) return ['这一格是虚线起点', 'this is the start of a flight line'];
    if (kind === 'cards') {
      if (to.includes(n)) return ['这一格是虚线终点，放抽卡格会让人飞过来以后不能跳格', 'this is the end of a flight line; a supply cell here would block the jump after flying'];
      if (m.shops.includes(n)) return ['这一格已经是固定商店', 'this is already a fixed shop'];
      return null;
    }
    if (entries(m).includes(n)) return ['跑道入口格不放商店', 'lane entries can\'t have shops'];
    if (ORDER.some((c) => m.first[c] === n)) return ['各色第一格不放商店', 'first cells can\'t have shops'];
    if (m.cards.includes(n)) return ['这一格已经是抽卡格', 'this is already a supply cell'];
    return null;
  }
  function checkSpecials(m) {
    const out = [];
    const bad = (list, max, zh, en, kind) => {
      if (!Array.isArray(list) || list.some((n) => !Number.isInteger(n) || n < 1 || n > m.ring.length) || new Set(list).size !== list.length) { out.push(err(`${zh}的编号不对。`, `Bad ${en} numbers.`)); return; }
      if (list.length > max) out.push(err(`${zh}最多 ${max} 个。`, `At most ${max} ${en}s.`));
      list.forEach((n) => { const rest = { ...m, [kind]: list.filter((x) => x !== n) }, why = specialProblem(rest, kind, n); if (why) out.push(err(`${n} 号格不能放${zh}：${why[0]}。`, `Cell ${n} can't be a ${en}: ${why[1]}.`, [m.ring[n - 1]])); });
    };
    bad(m.cards, LIMIT.cards, '抽卡格', 'supply cell', 'cards');
    bad(m.shops, LIMIT.fixed, '固定商店格', 'fixed shop', 'shops');
    for (const [k, zh, en] of [['chests', '初始宝箱', 'starting chests'], ['shops', '随机商店', 'random shops']]) {
      const v = (m.count || {})[k];
      if (!Number.isInteger(v) || v < 0 || v > LIMIT[k]) out.push(err(`${zh}个数要是 0~${LIMIT[k]}。`, `The number of ${en} must be 0–${LIMIT[k]}.`));
    }
    if (!out.length) {
      const j = ORDER.map((c) => jumpCells(m, c).length);
      if (new Set(j).size > 1) out.push(err(`跳格机会不一样多（${ORDER.map((c, k) => NAME[c][0] + j[k]).join('、')}）：落在抽卡格上不跳格，所以除了放在跑道入口格上的，四种颜色的格子要各放一样多。`, `Jumps aren't equal (${ORDER.map((c, k) => NAME[c][1] + ' ' + j[k]).join(', ')}): planes don't jump from supply cells, so apart from lane entries, use as many cells of each color.`));
    }
    return out;
  }
  /** 从头查到尾；前一步没过就不查后面的 */
  function check(m) {
    let list = checkStarts(m);
    if (list.length) return list;
    list = checkPlaces(m).concat(checkFly(m));
    return list.length ? list : checkSpecials(m);
  }

  // ======================== 公平性 ========================
  /** 每种颜色的对照表，和要提醒的事（不违规，但可能不平衡） */
  function fairness(m) {
    const N = m.ring.length, cross = crossAll(m), rows = {};
    const by = ORDER.slice().sort((a, b) => m.first[a] - m.first[b]);
    by.forEach((c, k) => {
      rows[c] = {
        steps: N - m.gap + laneLen(m) + 1, lane: ((m.lanes || {})[c] || []).length - 1, skip: m.gap, jumps: jumpCells(m, c).length, saved: flyLen(m, c),
        ahead: (m.first[by[(k + 1) % 4]] - m.first[c] + N) % N || N,                   // 离前面那家起点几格
        laneHit: ORDER.filter((o) => o !== c && cross[o].some((x) => x.lane === c)).length,   // 自家跑道被几条别人的虚线飞过
        sweep: cross[c].filter((x) => x.lane !== c).length,                            // 自家虚线能撞到几格
      };
    });
    const vals = (k) => ORDER.map((c) => rows[c][k]), spread = (k) => Math.max(...vals(k)) - Math.min(...vals(k));
    const notes = [];
    if (spread('ahead') > 4) notes.push(err(`起点疏密不一：最近的两家隔 ${Math.min(...vals('ahead'))} 格，最远的隔 ${Math.max(...vals('ahead'))} 格。`, `Starts are unevenly spaced: ${Math.min(...vals('ahead'))} to ${Math.max(...vals('ahead'))} cells apart.`));
    if (spread('laneHit')) notes.push(err('各家跑道被虚线飞过的条数不一样，在跑道里被撞的风险不同。', 'Lanes are crossed by different numbers of flight lines, so the risk there differs.'));
    if (spread('sweep') > 1) notes.push(err('各家虚线飞过的格子数差得多，撞人的机会不同。', 'Flight lines pass over quite different numbers of cells, so chances to hit differ.'));
    return { rows, notes };
  }
  /**
   * 模拟对弈的结论。rates：{颜色: 胜率}，n：局数，players：人数。
   * 每色胜率都在平均水平的 88%~112% 之间算公平（4 人局就是 22%~28%）
   */
  const FAIR = { games: 1000, lo: 0.88, hi: 1.12 };
  function verdict(rates, n, players) {
    if (n < FAIR.games) return 'few';
    return Object.values(rates).every((r) => r * players >= FAIR.lo && r * players <= FAIR.hi) ? 'fair' : 'unfair';
  }

  // ======================== 自动摆放 ========================
  /** 从入口格出发、刚好走完跑道和终点格、走空格的所有路线：终点格 -> 拐弯最少的一条 */
  function laneRoutes(m, c, busy) {
    const start = m.ring[entryOf(m, c) - 1], out = new Map(), size = laneLen(m) + 2;
    const walk = (path, dir, turns) => {
      const at = path[path.length - 1];
      if (path.length === size) { const k = key(at), old = out.get(k); if (!old || turns < old.turns) out.set(k, { path: path.slice(1), turns }); return; }
      DIR.forEach(([a, b], d) => {
        const q = [at[0] + a, at[1] + b];
        if (!inside(q) || busy.has(key(q)) || path.some((p) => same(p, q))) return;
        walk([...path, q], d, turns + (dir !== null && d !== dir ? 1 : 0));
      });
    };
    walk([start], null, 0);
    return out;
  }
  function busyCells(m, skip = () => false) {
    const s = new Set(m.ring.map(key));
    ORDER.forEach((c) => {
      if (m.lanes[c] && !skip('lane', c)) m.lanes[c].forEach((p) => s.add(key(p)));
      if (m.takeoff[c] && !skip('takeoff', c)) s.add(key(m.takeoff[c]));
      if (m.hangar[c] && !skip('hangar', c)) block(m.hangar[c]).forEach((p) => s.add(key(p)));
    });
    return s;
  }
  const block = ([x, y]) => [[x, y], [x + 1, y], [x, y + 1], [x + 1, y + 1]];
  const mid = (cells) => [cells.reduce((a, p) => a + p[0], 0) / cells.length, cells.reduce((a, p) => a + p[1], 0) / cells.length];
  const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  /** 起飞点：挨着第一格的空格 */
  function takeoffSpots(m, c, busy) {
    const [x, y] = m.ring[m.first[c] - 1], out = [];
    for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) { const p = [x + a, y + b]; if ((a || b) && inside(p) && !busy.has(key(p))) out.push(p); }
    return out;
  }
  function hangarSpots(busy) {
    const out = [];
    for (let y = 0; y < GRID - 1; y++) for (let x = 0; x < GRID - 1; x++) if (block([x, y]).every((p) => !busy.has(key(p)))) out.push([x, y]);
    return out;
  }
  /** 起飞点和机库重新摆；keep 为 true 时保留还能用的 */
  function placeBases(m, keep) {
    ORDER.forEach((c) => {
      const others = busyCells(m, (what, x) => what !== 'lane' && x === c);
      const t = m.takeoff[c], f = m.ring[m.first[c] - 1];
      if (!keep || !t || others.has(key(t)) || Math.max(Math.abs(t[0] - f[0]), Math.abs(t[1] - f[1])) > 1) m.takeoff[c] = null;
      const h = m.hangar[c];
      if (!keep || !h || block(h).some((p) => others.has(key(p)))) m.hangar[c] = null;
    });
    ORDER.forEach((c) => {
      if (m.takeoff[c]) return;
      const f = m.ring[m.first[c] - 1], prev = m.ring[wrap(m.first[c] - 1, m.ring.length) - 1], busy = busyCells(m);
      // 直着挨着第一格的优先；离自家跑道远一点，免得挤
      const score = (p) => (Math.abs(p[0] - f[0]) + Math.abs(p[1] - f[1]) > 1 ? 1.2 : 0) - 0.15 * dist(p, mid(m.lanes[c] || [f])) + (same(p, prev) ? 9 : 0);
      m.takeoff[c] = takeoffSpots(m, c, busy).sort((a, b) => score(a) - score(b))[0] || null;
    });
    ORDER.forEach((c) => {
      if (m.hangar[c]) return;
      const t = m.takeoff[c] || m.ring[m.first[c] - 1];
      m.hangar[c] = hangarSpots(busyCells(m)).sort((a, b) => dist(mid(block(a)), t) - dist(mid(block(b)), t))[0] || null;
    });
    return m;
  }
  /** 四条跑道：尽量直、尽量朝棋盘里面，互不相撞 */
  function placeLanes(m, only) {
    const center = mid(m.ring);
    const opts = {}, base = busyCells(m, (what) => what !== 'lane' || !only);
    ORDER.forEach((c) => {
      if (only && only !== c) return;
      const busy = new Set(base);
      if (only) m.lanes[c] && m.lanes[c].forEach((p) => busy.delete(key(p)));
      opts[c] = [...laneRoutes(m, c, busy).values()].map((r) => ({ ...r, cost: r.turns * 2 + dist(r.path[r.path.length - 1], center) * 0.6 })).sort((a, b) => a.cost - b.cost).slice(0, 40);
    });
    if (only) { m.lanes[only] = opts[only].length ? opts[only][0].path : null; return m; }
    let best = null, tries = 0;
    const go = (k, used, picks, cost) => {
      if (tries++ > 20000 || (best && cost >= best.cost)) return;
      if (k === 4) { best = { cost, picks: picks.slice() }; return; }
      for (const o of opts[ORDER[k]]) {
        if (o.path.some((p) => used.has(key(p)))) continue;
        o.path.forEach((p) => used.add(key(p)));
        picks.push(o.path); go(k + 1, used, picks, cost + o.cost); picks.pop();
        o.path.forEach((p) => used.delete(key(p)));
      }
    };
    go(0, new Set(), [], 0);
    ORDER.forEach((c, k) => { m.lanes[c] = best ? best.picks[k] : null; });
    return m;
  }
  /** 四条虚线：省的步数相同；让各家跑道被飞过的次数、能撞到的格子数尽量一样，再尽量短 */
  function placeFly(m, len) {
    m.fly = {};
    let best = null;
    for (const L of len ? [len] : [12, 16, 8, 20, 4]) {
      const opt = ORDER.map((c) => {
        const list = [];
        for (let r = 1; r + L < entryRel(m); r += 4) {
          const n = cellOf(m, c, r);
          if (flyProblem(m, c, n, L)) continue;
          const fl = [n, cellOf(m, c, r + L)], cross = crossOf({ ...m, fly: { [c]: fl } }, c), a = m.ring[fl[0] - 1], b = m.ring[fl[1] - 1];
          list.push({ fl, lanes: ORDER.map((o) => (o !== c && cross.some((x) => x.lane === o) ? 1 : 0)), own: cross.some((x) => x.lane === c) ? 1 : 0, sweep: cross.filter((x) => x.lane !== c).length, d: dist(a, b), r });
        }
        return list;
      });
      if (opt.some((l) => !l.length)) continue;
      const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length, spread = (xs) => Math.max(...xs) - Math.min(...xs);
      for (const a of opt[0]) for (const b of opt[1]) for (const c of opt[2]) for (const d of opt[3]) {
        const p = [a, b, c, d];
        const hit = [0, 1, 2, 3].map((k) => a.lanes[k] + b.lanes[k] + c.lanes[k] + d.lanes[k]);
        const cost = spread(hit) * 20 + spread(p.map((x) => x.sweep)) * 6 + spread(p.map((x) => x.r)) * 0.4 + p.filter((x) => x.own).length * 3 + p.reduce((a, x) => a + Math.max(0, x.sweep - 2), 0) * 3 + mean(p.map((x) => x.sweep)) + (Math.min(...hit) ? 0 : 4) + Math.abs(L - 12) * (L < 8 ? 1.2 : 0.5) + Math.abs(mean(p.map((x) => x.r)) / entryRel(m) - 0.35) * 6 + (Math.max(...p.map((x) => x.d)) > 10 ? 3 : 0);
        if (!best || cost < best.cost) best = { cost, p };
      }
    }
    if (best) ORDER.forEach((c, k) => { m.fly[c] = best.p[k].fl; });
    return m;
  }
  /** 新画好的外圈：起点尽量均匀，其余自动摆一遍，用户再改 */
  function autoLayout(loop, gap = 3, len = 5) {
    const N = loop.length, step = N / 4;
    const first = {};
    // 本色格要求：蓝 ≡ 2、黄 ≡ 3、绿 ≡ 0（除以 4 的余数），取离均匀位置最近的
    ORDER.forEach((c, k) => { let best = 1; for (let n = 1; n <= N; n++) if (colorOk(c, n) && Math.abs(n - 1 - k * step) < Math.abs(best - 1 - k * step) + (colorOk(c, best) ? 0 : N)) best = n; first[c] = best; });
    // 1 号格放在哪里：挑能摆得下、跑道最直的
    let best = null;
    for (let off = 0; off < N; off++) {
      const m = { ring: loop.slice(off).concat(loop.slice(0, off)), gap, laneLen: len, first: { ...first }, lanes: {}, takeoff: {}, hangar: {}, fly: {}, cards: [], shops: [], count: { chests: 2, shops: 3 } };
      const straight = ORDER.map((c) => {
        const p = m.ring[entryOf(m, c) - 1], used = new Set(loop.map(key)), center = mid(loop);
        return Math.min(9, ...DIR.map(([a, b]) => { for (let k = 1; k <= len + 1; k++) { const q = [p[0] + a * k, p[1] + b * k]; if (!inside(q) || used.has(key(q))) return 9; } return dist([p[0] + a * (len + 1), p[1] + b * (len + 1)], center) * 0.3; }));
      }).reduce((a, b) => a + b, 0);
     
      if (!best || straight < best.score) best = { score: straight, m };
    }
    const m = best.m;
    placeLanes(m); placeBases(m); placeFly(m);
    return m;
  }
  /** 摆 k 个抽卡格：先放四个跑道入口（不影响跳格），再每种颜色各一个；摆不匀就返回 null */
  function placeCards(m, k) {
    const base = { ...m, cards: [] }, ent = entries(m).filter((n) => !specialProblem(base, 'cards', n)).sort((a, b) => a - b);
    const N = m.ring.length, out = [];
    const free = [];
    for (let n = 1; n <= N; n++) if (!specialProblem(base, 'cards', n) && !ent.includes(n) && !ORDER.some((c) => m.first[c] === n)) free.push(n);
    const spreadOut = (list, have) => list.slice().sort((a, b) => gapTo(b, have) - gapTo(a, have) || a - b)[0];
    const gapTo = (n, have) => Math.min(N, ...have.map((x) => Math.min((n - x + N) % N, (x - n + N) % N)));
    const lvl = (cards) => new Set(ORDER.map((c) => jumpCells({ ...m, cards }, c).length)).size === 1;
    const rest = k % 4;
    if (k >= 4) {
      if (ent.length === 4) out.push(...ent);
      for (; out.length + 4 <= k;) for (const c of ORDER) { const p = spreadOut(free.filter((n) => colorOk(c, n) && !out.includes(n) && jumpCells(base, c).includes(n)), out); if (!p) return null; out.push(p); }
    }
    for (let i = 0; i < rest; i++) {
      const p = spreadOut(ent.concat(free).filter((n) => !out.includes(n) && lvl([...out, n])), out);
      if (!p) return null;
      out.push(p);
    }
    return out.length === k && lvl(out) ? out.sort((a, b) => a - b) : null;
  }

  // ======================== 文件 ========================
  const cleanName = (v) => String(v || '').replace(/[<>&"'`\\/:*?|\u0000-\u001f]/g, '').trim().slice(0, 20);
  /** 内容的指纹：内容一样，编号就一样（名称、模拟结果不算） */
  function hash(text) {
    let a = 0x811c9dc5, b = 0x9e3779b9;
    for (let i = 0; i < text.length; i++) { const c = text.charCodeAt(i); a = Math.imul(a ^ c, 0x01000193) >>> 0; b = (Math.imul(b ^ c, 0x85ebca6b) + (b >>> 13)) >>> 0; }
    return a.toString(36) + b.toString(36);
  }
  /** 整理成标准的地图数据（只留认识的内容），算出虚线飞过的格子和指纹。不检查对错 */
  function finish(m) {
    const xy = (p) => [p[0], p[1]], per = (f) => Object.fromEntries(ORDER.map((c) => [c, f(c)]));
    const out = {
      ring: m.ring.map(xy), gap: m.gap, first: per((c) => m.first[c]), lanes: per((c) => m.lanes[c].map(xy)), takeoff: per((c) => xy(m.takeoff[c])), hangar: per((c) => xy(m.hangar[c])),
      fly: per((c) => m.fly[c].slice(0, 2)), cards: m.cards.slice().sort((a, b) => a - b), shops: m.shops.slice().sort((a, b) => a - b), count: { chests: m.count.chests, shops: m.count.shops },
    };
    const id = 'm' + hash(JSON.stringify(out));
    return { id, name: cleanName(m.name) || '未命名', ...out, cross: crossAll(out), ...(m.fair ? { fair: cleanFair(m.fair) } : {}) };
  }
  function cleanFair(f) {
    if (!f || typeof f !== 'object') return undefined;
    const out = {};
    for (const n of [2, 3, 4]) {
      const x = f[n];
      if (!x || !Number.isInteger(x.games) || x.games < 1) continue;
      const rates = {};
      ORDER.slice(0, n).forEach((c) => { const r = Number(x.rates && x.rates[c]); rates[c] = r >= 0 && r <= 1 ? r : 0; });
      out[n] = { games: x.games, mode: x.mode === 'faf' ? 'faf' : 'classic', rates };
    }
    return out;
  }
  /** 读地图文件的内容（文字或对象）。不合规就抛错，错误带 zh / en */
  function parse(src) {
    const fail = (zh, en) => { const e = new Error(zh); e.zh = zh; e.en = en; throw e; };
    let raw = src;
    if (typeof src === 'string') { if (src.length > 200000) fail('文件太大，不是地图文件。', 'The file is too big to be a map.'); try { raw = JSON.parse(src.replace(/^\ufeff/, '')); } catch (e) { fail('读不懂这个文件，它不是地图文件。', 'This file isn\'t a map.'); } }
    if (!raw || raw.format !== 'faf-map') fail('这不是 FAF 地图文件。', 'This isn\'t a FAF map file.');
    if (raw.v !== 1 && raw.v !== 2) fail('这张地图是更新版本的编辑器做的，请先更新游戏。', 'This map was made with a newer editor; update the game first.');
    let list, m;
    try {
      const xy = (p) => Array.isArray(p) && p.length === 2 && p.every(Number.isInteger) && inside(p);
      if (!Array.isArray(raw.ring) || raw.ring.length > LIMIT.ringMax || !raw.ring.every(xy)) fail('地图的外圈数据坏了。', 'The map\'s ring data is broken.');
      const loop = traceLoop(raw.ring);
      if (!loop.ok) fail('地图的外圈不合规：' + loop.errors[0].zh, 'The ring is invalid: ' + loop.errors[0].en);
      // 文件里的顺序必须就是顺时针的那一圈
      const k = loop.loop.findIndex((p) => same(p, raw.ring[0]));
      if (raw.ring.some((p, i) => !same(p, loop.loop[(k + i) % loop.n]))) fail('地图的格子编号顺序不对。', 'The map\'s cells are numbered in the wrong order.');
      list = check(raw);
      if (!list.length) m = finish(raw);
    } catch (e) { if (e.zh) throw e; fail('地图文件的内容不完整。', 'The map file is incomplete.'); }
    if (list.length) fail('地图不合规：' + list[0].zh, 'The map is invalid: ' + list[0].en);
    return m;
  }
  /** 导出成文件内容 */
  function stringify(m) {
    const { id, cross, ...rest } = finish(m);
    return JSON.stringify({ format: 'faf-map', v: laneLen(rest) === 5 ? 1 : 2, editor: E.VERSION, ...rest });
  }
  const fileName = (m) => (cleanName(m.name) || 'map') + '.fafmap';

  // ======================== 自带的地图 ========================
  // 经典地图之外的默认地图，不用导入、不能删除。内容就是编辑器导出的地图文件，en 是英文名称。
  const BUILTIN = [
    { en: 'Small', file: {"format":"faf-map","v":1,"editor":"1.1.0","name":"小型","ring":[[4,4],[5,4],[6,4],[7,4],[8,4],[9,4],[10,4],[11,4],[12,4],[13,4],[13,5],[13,6],[13,7],[13,8],[13,9],[13,10],[13,11],[13,12],[13,13],[12,13],[11,13],[10,13],[9,13],[8,13],[7,13],[6,13],[5,13],[4,13],[4,12],[4,11],[4,10],[4,9],[4,8],[4,7],[4,6],[4,5]],"gap":6,"first":{"red":1,"blue":10,"yellow":19,"green":28},"lanes":{"red":[[5,11],[6,11],[7,11],[8,11],[8,10],[8,9]],"blue":[[6,5],[6,6],[6,7],[6,8],[7,8],[8,8]],"yellow":[[12,6],[11,6],[10,6],[9,6],[9,7],[9,8]],"green":[[11,12],[11,11],[11,10],[11,9],[10,9],[9,9]]},"takeoff":{"red":[3,4],"blue":[13,3],"yellow":[14,13],"green":[4,14]},"hangar":{"red":[2,5],"blue":[11,2],"yellow":[14,11],"green":[5,14]},"fly":{"red":[17,25],"blue":[26,34],"yellow":[35,7],"green":[8,16]},"cards":[3,12,21,30],"shops":[],"count":{"chests":2,"shops":2},"fair":{"4":{"games":3000,"mode":"classic","rates":{"red":0.254,"blue":0.248,"yellow":0.242,"green":0.256}}}} },
    { en: 'Huge', file: {"format":"faf-map","v":2,"editor":"1.1.0","name":"巨大","ring":[[12,0],[13,0],[14,0],[15,0],[16,0],[17,0],[17,1],[17,2],[17,3],[17,4],[17,5],[17,6],[17,7],[17,8],[17,9],[17,10],[17,11],[17,12],[17,13],[17,14],[17,15],[17,16],[17,17],[16,17],[15,17],[14,17],[13,17],[12,17],[11,17],[10,17],[9,17],[8,17],[7,17],[6,17],[5,17],[4,17],[3,17],[2,17],[1,17],[0,17],[0,16],[0,15],[0,14],[0,13],[0,12],[0,11],[0,10],[0,9],[0,8],[0,7],[0,6],[0,5],[0,4],[0,3],[0,2],[0,1],[0,0],[1,0],[2,0],[3,0],[4,0],[5,0],[6,0],[7,0],[8,0],[9,0],[10,0],[11,0]],"gap":3,"first":{"red":1,"blue":18,"yellow":35,"green":52},"lanes":{"red":[[8,1],[8,2],[8,3],[8,4],[8,5],[8,6],[8,7],[8,8]],"blue":[[16,8],[15,8],[14,8],[13,8],[12,8],[11,8],[10,8],[9,8]],"yellow":[[9,16],[9,15],[9,14],[9,13],[9,12],[9,11],[9,10],[9,9]],"green":[[1,9],[2,9],[3,9],[4,9],[5,9],[6,9],[7,9],[8,9]]},"takeoff":{"red":[12,1],"blue":[16,12],"yellow":[5,16],"green":[1,5]},"hangar":{"red":[10,1],"blue":[15,10],"yellow":[4,14],"green":[1,3]},"fly":{"red":[33,49],"blue":[50,66],"yellow":[67,15],"green":[16,32]},"cards":[1,7,18,21,35,40,52,58],"shops":[13,30,47,64],"count":{"chests":2,"shops":2},"fair":{"4":{"games":1000,"mode":"classic","rates":{"red":0.259,"blue":0.254,"yellow":0.239,"green":0.248}}}} },
  ];
  let ready = null;
  const builtin = () => (ready = ready || BUILTIN.map((x) => parse(x.file)));
  const isBuiltin = (id) => builtin().some((m) => m.id === id);
  /** 显示用的名称 [中文, 英文]；自带地图有英文名，别的地图叫什么就是什么 */
  function label(m) {
    const k = builtin().findIndex((x) => x.id === m.id && x.name === m.name);
    return [m.name, k < 0 ? m.name : BUILTIN[k].en];
  }

  // ======================== 游戏里存着的地图 ========================
  const STORE = 'fxq.maps', MAX_MAPS = 30;
  /** 已导入的地图（和自带地图内容一样的不算）。编辑器的模拟页会放好 window.fafMaps，直接用它 */
  function list() {
    const g = globalThis;
    let raw = [];
    if (g.fafMaps) raw = g.fafMaps; else try { raw = JSON.parse(g.localStorage.getItem(STORE) || '[]'); } catch (e) { raw = []; }
    const out = [];
    for (const x of Array.isArray(raw) ? raw : []) { try { const m = parse(x); if (g.fafMaps || !isBuiltin(m.id)) out.push(m); } catch (e) { /* 坏掉的不算 */ } }
    return out;
  }
  /** 能选的全部地图（经典地图另算）：先是自带的，再是导入的。编辑器里先列自己的 */
  function all() {
    const own = list(), rest = builtin().filter((m) => !own.some((x) => x.id === m.id));
    return globalThis.fafMaps ? [...own, ...rest] : [...rest, ...own];
  }
  function save(maps) { globalThis.localStorage.setItem(STORE, JSON.stringify(maps.map((m) => JSON.parse(stringify(m))))); }
  /** 加一张；内容一样的只更新名称和模拟结果，和自带地图一样的直接用自带的 */
  function add(m) {
    if (isBuiltin(m.id)) return builtin().find((x) => x.id === m.id);
    const all = list(), old = all.findIndex((x) => x.id === m.id);
    if (old >= 0) all[old] = m; else { if (all.length >= MAX_MAPS) { const e = new Error('full'); e.zh = `最多存 ${MAX_MAPS} 张地图，先删掉几张。`; e.en = `Up to ${MAX_MAPS} maps; delete some first.`; throw e; } all.push(m); }
    save(all);
    return m;
  }
  const remove = (id) => save(list().filter((m) => m.id !== id));

  return {
    LIMIT, NAME, FAIR, laneLen, DIR, key, same, inside, near, traceLoop, relOf, cellOf, entryRel, entryOf, entries, skippedBy, jumpCells, crossOf, crossAll, flyLen, flyProblem, specialProblem,
    checkStarts, checkPlaces, checkFly, checkSpecials, check, fairness, verdict, laneRoutes, busyCells, block, hangarSpots, takeoffSpots, placeBases, placeLanes, placeFly, placeCards, autoLayout,
    cleanName, finish, parse, stringify, fileName, builtin, isBuiltin, label, list, all, add, remove,
  };
});
