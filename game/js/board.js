/*
 * 棋盘几何与编号
 * 坐标系与参考棋盘 Fei_xing_qi_board.svg 相同（950×950）。
 * 只定义黄方那 1/4，其余三色绕中心旋转得到。
 *
 * 编号规则：
 *   外圈        1–52（红方第一格为 1，顺时针递增）
 *   停机坪      RH1–RH4 / BH… / YH… / GH…
 *   起飞点      RT / BT / YT / GT
 *   终点跑道    RL1–RL5 …
 *   终点格      RF / BF / YF / GF
 *   （R 红  B 蓝  Y 黄  G 绿）
 *
 * 自制地图画在 GRID×GRID 的方格上，每格 50×50；编号规则一样。
 * Board 的 cells、byId 等总是对应引擎现在用的地图（E.mapId）；build(map) 可以单独算任意一张地图，不影响当前对局。
 */
(function (root, factory) {
  const api = factory(root.FXQ ? root.FXQ.Engine : require('./engine.js'));
  if (typeof module === 'object' && module.exports) module.exports = api;
  else (root.FXQ = root.FXQ || {}).Board = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (E) {
  'use strict';

  const SIZE = 950, MID = 475;
  // 原色：棋子、航线等需要醒目的地方用
  const HEX = { red: '#ff0000', blue: '#0000ff', yellow: '#ffff00', green: '#008800' };
  // 浅色：棋盘格子底色（同色相，调浅，方便以后在格子上加图文）
  const LIGHT = { red: '#ffbcbc', blue: '#bfc6ff', yellow: '#ffef9a', green: '#addcad' };
  // 浅底上的文字/描边色
  const INK = { red: '#c62828', blue: '#2a35c9', yellow: '#9a7d00', green: '#1f7a1f' };
  const ROT = { yellow: 0, blue: -90, red: 180, green: 90 };
  const R_SPOT = 19;     // 格子上的白色圆点半径
  const R_PIECE = 18;    // 棋子占用的范围
  const R_LANE = 15;  // 跑道圆点略小，给编号留位置
  const R_HANGAR = 27;

  function rotPt([x, y], deg) {
    const c = { 0: 1, 90: 0, '-90': 0, 180: -1 }[deg];
    const s = { 0: 0, 90: 1, '-90': -1, 180: 0 }[deg];
    const dx = x - MID, dy = y - MID;
    return [MID + dx * c - dy * s, MID + dx * s + dy * c];
  }
  const rotPoly = (poly, deg) => poly.map((p) => rotPt(p, deg));
  const RECT = (x, y, w, h) => [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];

  /** 内角圆角方块的一半（I=靠中心的圆角顶点，s=方向） */
  function cornerHalf([ix, iy], [sx, sy], which) {
    const C = [ix - 50 * sx, iy - 50 * sy];
    const O = [ix - 100 * sx, iy - 100 * sy];
    const M = [C[0] + 50 * sx / Math.SQRT2, C[1] + 50 * sy / Math.SQRT2];
    const corner = which === 1 ? [O[0], iy] : [ix, O[1]];
    const P = which === 1 ? [ix - 50 * sx, iy] : [ix, iy - 50 * sy];
    const a0 = Math.atan2(P[1] - C[1], P[0] - C[0]);
    let da = Math.atan2(M[1] - C[1], M[0] - C[0]) - a0;
    while (da > Math.PI) da -= 2 * Math.PI;
    while (da < -Math.PI) da += 2 * Math.PI;
    const pts = [O, corner, P];
    for (let i = 1; i <= 10; i++) {
      const a = a0 + (da * i) / 10;
      pts.push([C[0] + 50 * Math.cos(a), C[1] + 50 * Math.sin(a)]);
    }
    return pts;
  }

  // 黄方 1/4 外圈：外圈 27..39（黄方第一格起，顺时针）
  const QUARTER = [
    { poly: RECT(150, 250, 50, 100), c: [175, 300] },
    { poly: RECT(200, 250, 50, 100), c: [225, 300] },
    { poly: cornerHalf([350, 350], [1, 1], 1), c: [278.7, 319.29] },
    { poly: cornerHalf([350, 350], [1, 1], 2), c: [319.29, 278.7] },
    { poly: RECT(250, 200, 100, 50), c: [300, 225] },
    { poly: RECT(250, 150, 100, 50), c: [300, 175] },
    { poly: [[350, 150], [350, 50], [250, 150]], c: [323.48, 123.48] },
    { poly: RECT(350, 50, 50, 100), c: [375, 100] },
    { poly: RECT(400, 50, 50, 100), c: [425, 100] },
    { poly: RECT(450, 50, 50, 100), c: [475, 100], entry: true },
    { poly: RECT(500, 50, 50, 100), c: [525, 100] },
    { poly: RECT(550, 50, 50, 100), c: [575, 100] },
    { poly: [[600, 150], [600, 50], [700, 150]], c: [626.52, 123.48] },
  ];
  // 黄方专属区域
  const Y_ARROW = [[50, 450], [395.36, 450], [385.36, 423.24], [475, 475], [385.36, 526.76], [395.36, 500], [50, 500]];
  const Y_LANE = [0, 1, 2, 3, 4].map((i) => [178.7 + 50 * i, 475]);
  const Y_FINISH = [428.7, 475];
  const Y_FINISH_POLY = [[385.36, 423.24], [475, 475], [385.36, 526.76]];
  const Y_HANGAR = RECT(50, 50, 200, 200);
  const Y_SPOTS = [[100, 100], [200, 100], [100, 200], [200, 200]];
  const Y_TAKEOFF = [[50, 250], [150, 250], [50, 350]];
  const Y_TAKEOFF_C = [84, 283];

  const GRID = 18, UNIT = 50, PAD = 25;   // 自制地图的方格平面
  /** 方格 [列, 行] 的左上角、中心 */
  const corner = ([x, y]) => [PAD + x * UNIT, PAD + y * UNIT];
  const center = ([x, y]) => [PAD + (x + 0.5) * UNIT, PAD + (y + 0.5) * UNIT];
  const square = (p, k = 1) => RECT(...corner(p), UNIT * k, UNIT * k);

  function newGeo(id) {
    const g = { id, cells: [], byId: {}, zones: {}, arrows: [], hangars: [], takeoffs: [], flights: [], turns: [], labelsDone: false };
    g.add = (cell) => { g.cells.push(cell); g.byId[cell.id] = cell; return cell; };
    return g;
  }
  /** 自制地图。没画完的草稿也能画：缺的部分跳过 */
  function buildCustom(map) {
    const g = newGeo(map.id);
    const N = map.ring.length;
    map.ring.forEach((p, k) => g.add({ id: String(k + 1), kind: 'ring', n: k + 1, color: E.ringColor(k + 1), poly: square(p), c: center(p), r: 14, fs: 11 }));
    E.ORDER.forEach((color) => {
      const L = E.COLORS[color].letter;
      const z = { hangar: [], takeoff: L + 'T', lane: [], finish: L + 'F' };
      g.zones[color] = z;
      const hg = (map.hangar || {})[color], tk = (map.takeoff || {})[color], ln = (map.lanes || {})[color], fl = (map.fly || {})[color], first = (map.first || {})[color];
      if (hg) {
        g.hangars.push({ color, poly: square(hg, 2) });
        [[0, 0], [1, 0], [0, 1], [1, 1]].forEach(([dx, dy], i) => {
          const p = [hg[0] + dx, hg[1] + dy];
          g.add({ id: `${L}H${i + 1}`, kind: 'hangar', color, owner: color, c: center(p), r: 18, poly: square(p), fs: 8 });
          z.hangar.push(`${L}H${i + 1}`);
        });
      }
      if (tk) {
        g.takeoffs.push({ color, poly: square(tk) });
        g.add({ id: z.takeoff, kind: 'takeoff', color, owner: color, c: center(tk), r: 15, poly: square(tk), fs: 9 });
        if (first) g.turns.push({ color, from: center(tk), to: center(map.ring[first - 1]) });
      }
      if (ln) {
        ln.forEach((p, i) => {
          g.arrows.push({ color, poly: square(p) });
          if (i < ln.length - 1) { g.add({ id: `${L}L${i + 1}`, kind: 'lane', color, owner: color, c: center(p), r: R_LANE, poly: square(p), fs: 9.5 }); z.lane.push(`${L}L${i + 1}`); }
          else g.add({ id: z.finish, kind: 'finish', color, owner: color, c: center(p), r: 17, poly: square(p), fs: 9 });
        });
        if (first) g.turns.push({ color, from: center(map.ring[(first - 1 - map.gap - 1 + 2 * N) % N]), to: center(ln[0]) });
      }
      if (fl) g.flights.push({ color, from: center(map.ring[fl[0] - 1]), to: center(map.ring[fl[1] - 1]) });
    });
    // 场地效果框放在离所有格子最远的空白处
    const used = g.cells.map((c) => c.c);
    let best = [MID, MID], far = -1;
    for (let y = 1; y < GRID; y++) for (let x = 1; x < GRID; x++) {
      const q = corner([x, y]), d = Math.min(120, ...used.map((c) => Math.hypot(c[0] - q[0], c[1] - q[1]))) - Math.hypot(q[0] - MID, q[1] - MID) / 100;
      if (d > far) { far = d; best = q; }
    }
    g.field = best;
    return g;
  }

  function buildClassic() {
  const geo = newGeo('');
  const { add, byId } = geo;
  geo.field = [372, 362];
  const FIRST = { red: 1, blue: 14, yellow: 27, green: 40 };
  const RING = 52;
  // 外圈 1..52
  E.ORDER.forEach((color) => {
    const deg = ROT[color];
    const first = FIRST[color];
    QUARTER.forEach((q, k) => {
      const n = ((first - 1 + k) % RING) + 1;
      add({
        id: String(n), kind: 'ring', n, color: E.ringColor(n),
        poly: rotPoly(q.poly, deg), c: rotPt(q.c, deg), entry: !!q.entry,
        r: R_PIECE, // 外圈不画圆点，r 只用于让编号避开棋子

      });
    });
  });

  const { zones, arrows, hangars, takeoffs, flights } = geo;
  E.ORDER.forEach((color) => {
    const deg = ROT[color];
    const L = E.COLORS[color].letter;
    const z = { hangar: [], takeoff: L + 'T', lane: [], finish: L + 'F' };
    arrows.push({ color, poly: rotPoly(Y_ARROW, deg) });
    hangars.push({ color, poly: rotPoly(Y_HANGAR, deg) });
    takeoffs.push({ color, poly: rotPoly(Y_TAKEOFF, deg) });
    // 停机坪按屏幕上的阅读顺序（从上到下、从左到右）编 H1–H4
    Y_SPOTS
      .map((p) => ({ c: rotPt(p, deg), poly: RECT(p[0] - 50, p[1] - 50, 100, 100).map((q) => rotPt(q, deg)) }))
      .sort((a, b) => a.c[1] - b.c[1] || a.c[0] - b.c[0])
      .forEach(({ c, poly }, i) => {
        add({ id: `${L}H${i + 1}`, kind: 'hangar', color, owner: color, c, r: R_HANGAR, poly });
        z.hangar.push(`${L}H${i + 1}`);
      });
    add({ id: z.takeoff, kind: 'takeoff', color, owner: color, c: rotPt(Y_TAKEOFF_C, deg), r: 17,
      poly: rotPoly(Y_TAKEOFF, deg) });
    Y_LANE.forEach((p, i) => {
      add({ id: `${L}L${i + 1}`, kind: 'lane', color, owner: color, c: rotPt(p, deg), r: R_LANE,
        poly: RECT(p[0] - 25, 450, 50, 50).map((q) => rotPt(q, deg)) });
      z.lane.push(`${L}L${i + 1}`);
    });
    add({ id: z.finish, kind: 'finish', color, owner: color, c: rotPt(Y_FINISH, deg), r: R_SPOT,
      poly: rotPoly(Y_FINISH_POLY, deg) });
    zones[color] = z;
    flights.push({
      color,
      from: byId[String(((FIRST[color] - 1 + 16) % RING) + 1)].c,   // 本色第 17 格
      to: byId[String(((FIRST[color] - 1 + 28) % RING) + 1)].c,     // 本色第 29 格
    });
  });
  return geo;
  }

  const classic = buildClassic();
  const build = (map) => (map ? buildCustom(map) : classic);
  let active = classic, activeMap = null;
  /** 引擎换了地图：重新算几何。map 要传完整的地图数据 */
  function use(map) {
    if ((map ? map.id : '') !== active.id) { active = build(map); activeMap = map || null; }
    return active;
  }

  /** 进度 → 格子编号（外圈、过了入口的外圈 150..152、自家跑道、别家跑道 200+） */
  function cellIdFor(color, p, planeIdx) {
    const { zones } = active, z = zones[color];
    if (p === E.HANGAR || p === E.GONE) return z.hangar[planeIdx];   // 永久灵魂的本体不画（界面隐藏）
    if (p === E.TAKEOFF) return z.takeoff;
    if (p === E.FINISH) return z.finish;
    if (E.isOnRing(p)) return String(E.ringNumber(color, p));
    const ln = E.laneOf(color, p);
    if (ln) return ln.j >= E.LANE_LEN ? zones[ln.lane].finish : zones[ln.lane].lane[ln.j];   // j = 跑道格数：停在终点格上没算到达
    return z.finish;
  }
  const coordFor = (color, p, planeIdx) => active.byId[cellIdFor(color, p, planeIdx)].c;

  /** 正着走的下一格（只用来算机头朝向） */
  function aheadOf(color, p) {
    if (p === E.TAKEOFF) return 1;
    const r = E.relOf(p);
    if (r !== null) return r === E.ENTRY ? E.LANE_START : E.encRel((r % E.RING) + 1);
    const ln = E.laneOf(color, p);
    if (ln) return ln.j >= E.LANE_LEN - 1 ? E.FINISH : E.lanePos(color, ln.lane, ln.j + 1);
    return E.FINISH;
  }

  /** 飞机机头朝向（度，0 = 朝上）；back 为 true 时朝反方向 */
  function headingFor(color, p, planeIdx, back) {
    let a, b;
    if (p === E.HANGAR) { a = coordFor(color, p, planeIdx); b = [MID, MID]; }
    else if (p === E.FINISH) { a = coordFor(color, E.FINISH - 1); b = coordFor(color, E.FINISH); }
    else { a = coordFor(color, p, planeIdx); b = coordFor(color, aheadOf(color, p), planeIdx); }
    return (Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI + 90 + (back ? 180 : 0);
  }

  function signedArea(poly) {
    let a = 0;
    for (let i = 0; i < poly.length; i++) {
      const [x1, y1] = poly[i], [x2, y2] = poly[(i + 1) % poly.length];
      a += x1 * y2 - x2 * y1;
    }
    return a / 2;
  }
  /** 点到凸多边形各边的最小内侧距离（在外面为负） */
  function insideDist(poly, sgn, x, y) {
    let m = Infinity;
    for (let i = 0; i < poly.length; i++) {
      const [x1, y1] = poly[i], [x2, y2] = poly[(i + 1) % poly.length];
      const len = Math.hypot(x2 - x1, y2 - y1);
      if (len < 1e-6) continue;
      const d = (sgn * ((x2 - x1) * (y - y1) - (y2 - y1) * (x - x1))) / len;
      if (d < m) m = d;
    }
    return m;
  }
  function textWidth(t, fs) {
    let w = 0;
    for (const ch of t) w += /[0-9]/.test(ch) ? 0.6 : 0.68;
    return w * fs;
  }
  function placeLabel(cell, fs, allCircles) {
    const poly = cell.poly;
    const sgn = Math.sign(signedArea(poly));
    const w = textWidth(cell.id, fs) / 2 + 0.5, h = fs * 0.38;
    const xs = poly.map((p) => p[0]), ys = poly.map((p) => p[1]);
    const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
    const near = allCircles.filter((c) => c.x > minX - 40 && c.x < maxX + 40 && c.y > minY - 40 && c.y < maxY + 40);
    const tight = cell.kind === 'lane';
    const MARGIN = tight ? 1 : 3, GAP = tight ? 1 : 2.5;
    let best = null, bestScore = -Infinity, fallback = null, fbScore = -Infinity;
    const step = tight ? 0.25 : 1;
    for (let y = Math.ceil(minY); y <= maxY; y += step) {
      for (let x = Math.ceil(minX); x <= maxX; x += step) {
        const score = x - y;
        if (score <= bestScore) continue;
        const corners = [[x - w, y - h], [x + w, y - h], [x + w, y + h], [x - w, y + h]];
        let inside = Infinity;
        for (const [cx, cy] of corners) inside = Math.min(inside, insideDist(poly, sgn, cx, cy));
        if (inside < MARGIN) continue;
        let clear = Infinity;
        for (const c of near) {
          const dx = Math.max(Math.abs(c.x - x) - w, 0), dy = Math.max(Math.abs(c.y - y) - h, 0);
          clear = Math.min(clear, Math.hypot(dx, dy) - c.r);
        }
        if (clear >= GAP) { best = [x, y]; bestScore = score; }
        else if (clear + score * 0.01 > fbScore) { fbScore = clear + score * 0.01; fallback = [x, y]; }
      }
    }
    cell.labelOverlaps = !best;
    return best || fallback || cell.c;
  }
  function computeLabels(g = active) {
    if (g.labelsDone) return;
    const { cells } = g;
    const circles = cells.map((c) => ({ x: c.c[0], y: c.c[1], r: c.r }));
    for (const cell of cells) {
      cell.fs = cell.fs || (cell.kind === 'ring' ? 13 : cell.kind === 'lane' ? 9.5 : 11);
      const [x, y] = placeLabel(cell, cell.fs, circles);
      cell.label = { x, y };
    }
    g.labelsDone = true;
  }

  // 参考棋盘里的飞机图形（机头朝上，中心在原点）
  const PLANE_PATH = 'm0 -17.17a0.99998 12 0 0 0-0.975 9.3818l-1.3205 0.066-0.8013 4.2353-10.834 6.0542-0.7357 3.8619 11.958-2.3142 1.3403 7.0847-4.3064 3.1663-0.4377 2.7723 6.1118-1.2583 6.1118 1.2583-0.4377-2.7723-4.3064-3.1663 1.3403-7.0847 11.958 2.3142-0.7357-3.8619-10.834-6.0542-0.8013-4.2353-1.3208-0.066a0.99998 12 0 0 0-0.9747-9.3818z';

  // ======================== 缩略图 ========================
  const FLY_INK = { red: '#ff0000', blue: '#0000ff', yellow: '#e8c400', green: '#008800' };
  const pts = (poly) => poly.map((p) => p.map((v) => +v.toFixed(1)).join(',')).join(' ');
  const flightSvg = ({ color, from: [x1, y1], to: [x2, y2] }) => {
    const len = Math.hypot(x2 - x1, y2 - y1) || 1, ux = (x2 - x1) / len, uy = (y2 - y1) / len;
    const a = [x1 + ux * 14, y1 + uy * 14], b = [x2 - ux * 20, y2 - uy * 20];
    const tip = [[b[0] + ux * 16, b[1] + uy * 16], [b[0] - uy * 11, b[1] + ux * 11], [b[0] + uy * 11, b[1] - ux * 11]];
    return `<g><line x1="${a[0]}" y1="${a[1]}" x2="${b[0]}" y2="${b[1]}" stroke="#fff" stroke-width="13" stroke-opacity=".55"/><line x1="${a[0]}" y1="${a[1]}" x2="${b[0]}" y2="${b[1]}" stroke="${FLY_INK[color]}" stroke-width="7" stroke-dasharray="14 14"/><polygon points="${pts(tip)}" fill="${FLY_INK[color]}"/></g>`;
  };
  /** 小三角：从起飞点指向第一格、从入口格指向跑道 */
  const turnSvg = ({ color, from, to }) => {
    const len = Math.hypot(to[0] - from[0], to[1] - from[1]) || 1, ux = (to[0] - from[0]) / len, uy = (to[1] - from[1]) / len;
    const m = [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2];
    return `<polygon points="${pts([[m[0] + ux * 9, m[1] + uy * 9], [m[0] - ux * 5 - uy * 9, m[1] - uy * 5 + ux * 9], [m[0] - ux * 5 + uy * 9, m[1] - uy * 5 - ux * 9]])}" fill="${INK[color]}" stroke="#fff" stroke-width="2"/>`;
  };
  /**
   * 整张棋盘的静态 SVG（准备阶段的预览、选地图、编辑器都用它）。
   * field：rollField 的结果；没有就只画地图自带的抽卡格和固定商店。labels：写不写编号
   */
  function svg(map, { field = null, labels = false, inner = '', frame = true, attrs = '' } = {}) {
    const g = build(map);
    const cards = map ? map.cards || [] : [10, 23, 36, 49], shops = field ? field.shops : map ? map.shops || [] : [];
    const h = [];
    if (frame) h.push(`<rect x="2.5" y="2.5" width="945" height="945" rx="25" fill="#fff" stroke="#1d2433" stroke-width="5"/>`);
    h.push('<g stroke="#fff" stroke-width="3" stroke-linejoin="round">');
    g.hangars.concat(g.arrows).forEach((x) => h.push(`<polygon points="${pts(x.poly)}" fill="${LIGHT[x.color]}"/>`));
    g.cells.filter((c) => c.kind === 'ring').forEach((c) => h.push(`<polygon points="${pts(c.poly)}" fill="${LIGHT[c.color]}"/>`));
    h.push('</g>');
    g.takeoffs.forEach((t) => h.push(`<polygon points="${pts(t.poly)}" fill="${LIGHT[t.color]}" fill-opacity=".45" stroke="${INK[t.color]}" stroke-opacity=".6" stroke-width="3" stroke-dasharray="6 4"/>`));
    g.cells.forEach((c) => {
      const ink = INK[c.owner];
      if (c.kind === 'ring') return;
      if (c.kind === 'takeoff') { h.push(`<path d="${PLANE_PATH}" transform="translate(${c.c[0]} ${c.c[1]})" fill="${ink}" fill-opacity=".45"/>`); return; }
      h.push(`<circle cx="${c.c[0]}" cy="${c.c[1]}" r="${c.r}" fill="#fff" stroke="${ink}" stroke-opacity=".25" stroke-width="1.5"/>`);
      if (c.kind === 'hangar') h.push(`<circle cx="${c.c[0]}" cy="${c.c[1]}" r="${c.r * 0.55}" fill="${HEX[c.owner]}" fill-opacity=".55"/>`);
      if (c.kind === 'finish') h.push(`<circle cx="${c.c[0]}" cy="${c.c[1]}" r="${c.r - 4}" fill="none" stroke="${ink}" stroke-width="2.5" stroke-opacity=".6"/><circle cx="${c.c[0]}" cy="${c.c[1]}" r="4" fill="${ink}"/>`);
    });
    g.flights.forEach((f) => h.push(flightSvg(f)));
    g.turns.forEach((t) => h.push(turnSvg(t)));
    if (labels) {
      computeLabels(g);
      h.push('<g text-anchor="middle" dominant-baseline="central" font-weight="600" font-family="Consolas, monospace" pointer-events="none">');
      g.cells.forEach((c) => h.push(`<text x="${c.label.x}" y="${c.label.y}" font-size="${c.fs}" fill="${INK[c.kind === 'ring' ? c.color : c.owner]}" fill-opacity=".7">${c.id}</text>`));
      h.push('</g>');
    }
    const marks = {};
    const mark = (id, icon, fill, stroke) => (marks[id] = marks[id] || []).push({ icon, fill, stroke });
    cards.forEach((n) => mark(n, '🃏', '#fff', '#8a93a5'));
    shops.forEach((n) => mark(n, '🛒', '#ffe8f3', '#c2408a'));
    if (field) {
      field.supplies.forEach((n) => mark(n, '📦', '#e3f0ff', '#3b6fb6'));
      field.chests.forEach((n) => mark(n, '🎁', '#fff3c4', '#c48a00'));
      field.forts.forEach((c) => mark(E.COLORS[c].letter + 'L3', '🏯', '#ffd76a', '#c43c00'));
    }
    h.push('<g text-anchor="middle" dominant-baseline="central" pointer-events="none">');
    Object.entries(marks).forEach(([id, list]) => {
      const c = g.byId[id];
      if (!c) return;
      list.forEach((m, k) => {
        const off = list.length > 1 ? (k ? 9 : -9) : 0, r = list.length > 1 ? 12 : 18;
        h.push(`<circle cx="${c.c[0] + off}" cy="${c.c[1] + off}" r="${r}" fill="${m.fill}" stroke="${m.stroke}" stroke-width="2.5"/><text x="${c.c[0] + off}" y="${c.c[1] + off + 1}" font-size="${r * 1.2}">${m.icon}</text>`);
      });
    });
    h.push('</g>', inner);
    return `<svg viewBox="0 0 950 950" xmlns="http://www.w3.org/2000/svg" ${attrs}>${h.join('')}</svg>`;
  }

  return {
    SIZE, MID, HEX, LIGHT, INK, PLANE_PATH, GRID, UNIT, PAD, corner, center, square,
    build, use, svg, turnSvg, get id() { return active.id; }, get map() { return activeMap; }, get field() { return active.field; }, get turns() { return active.turns; },
    get cells() { return active.cells; }, get byId() { return active.byId; }, get zones() { return active.zones; },
    get arrows() { return active.arrows; }, get hangars() { return active.hangars; }, get takeoffs() { return active.takeoffs; }, get flights() { return active.flights; },
    cellIdFor, coordFor, headingFor, computeLabels,
  };
});
