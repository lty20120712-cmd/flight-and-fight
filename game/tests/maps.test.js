// node game/tests/maps.test.js  自制地图：检查、公平规则、导入导出、引擎里的特殊规则
const assert = require('node:assert/strict');
const E = require('../js/engine'), M = require('../js/maps'), Sim = require('../js/sim');
let n = 0;
const test = (name, fn) => { fn(); n++; console.log('✓ ' + name); };
const poly = (pts) => { const c = []; pts.forEach(([x, y], i) => { const [u, v] = pts[(i + 1) % pts.length]; while (x !== u || y !== v) { c.push([x, y]); x += Math.sign(u - x); y += Math.sign(v - y); } }); return c; };
const SQUARE = poly([[2, 2], [15, 2], [15, 15], [2, 15]]);
const ODD = poly([[2, 3], [9, 3], [9, 1], [15, 1], [15, 9], [13, 9], [13, 16], [5, 16], [5, 12], [2, 12]]);
function make(cells, gap = 3, cards = 4) { const m = M.autoLayout(M.traceLoop(cells).loop, gap); m.cards = M.placeCards(m, cards); m.name = '测试'; assert.deepEqual(M.check(m), []); return m; }
const copy = (x) => JSON.parse(JSON.stringify(x));
const fails = (m, re) => assert.match(M.check(m).map((e) => e.zh).join(' '), re);
const file = (m) => JSON.parse(M.stringify(m));
const four = E.ORDER.map((color) => ({ color, type: 'ai' }));

test('外圈：没封闭、分叉、两圈、格数不对都不行', () => {
  assert.match(M.traceLoop(SQUARE.slice(1)).errors[0].zh, /没有封闭/);
  assert.match(M.traceLoop([...SQUARE, [3, 3]]).errors.map((e) => e.zh).join(), /3 格以上/);
  assert.match(M.traceLoop([...poly([[0, 0], [6, 0], [6, 6], [0, 6]]), ...poly([[9, 9], [15, 9], [15, 15], [9, 15]])]).errors.map((e) => e.zh).join(), /不止一圈/);
  assert.match(M.traceLoop(poly([[2, 2], [12, 2], [12, 13], [2, 13]])).errors[0].zh, /4 的倍数/);
  assert.match(M.traceLoop(poly([[2, 2], [8, 2], [8, 8], [2, 8]])).errors[0].zh, /36~68/);
  // 画的方向、顺序不影响结果：都是顺时针
  assert.deepEqual(M.traceLoop(SQUARE.slice().reverse()).loop, M.traceLoop(SQUARE).loop);
});
test('每家少走的格数、步数、跳格机会、虚线省的步数都一样（对称和不对称）', () => {
  for (const cells of [SQUARE, ODD]) for (const gap of [0, 2, 3, 6]) {
    const f = M.fairness(make(cells, gap)).rows;
    for (const k of ['steps', 'skip', 'jumps', 'saved']) assert.equal(new Set(E.ORDER.map((c) => f[c][k])).size, 1, k);
    assert.equal(f.red.skip, gap);
  }
});
test('不公平的改法会被拦下', () => {
  const m = make(ODD);
  let t = copy(m); t.first.blue += 1; fails(t, /本色格/);
  t = copy(m); t.first.blue = 6; fails(t, /至少要 8 格/);
  t = copy(m); t.fly.red = [t.fly.red[0], t.fly.red[1] + 4]; fails(t, /省的步数要一样/);
  t = copy(m); t.gap = 7; fails(t, /少走的格数/);
  t = copy(m); t.lanes.red = t.lanes.red.slice(0, 5); fails(t, /一样长/); t.lanes.red = []; fails(t, /还没定终点/);
  t = copy(m); for (const c of E.ORDER) t.lanes[c] = t.lanes[c].slice(0, 3); fails(t, /3~8 格/);
  t = copy(m); t.hangar.red = t.ring[5]; fails(t, /重叠/);
  t = copy(m); const only = M.jumpCells(m, 'red').find((x) => !M.specialProblem(m, 'cards', x)); t.cards.push(only); fails(t, /跳格机会不一样多/);
  t = copy(m); t.shops = [t.ring.length]; fails(t, /走不到/);
  t = copy(m); t.count.chests = 9; fails(t, /初始宝箱/);
});
test('导出再导入是同一张；改过的文件不认它自带的 cross、id', () => {
  const m = M.finish(make(ODD)), back = M.parse(M.stringify(m));
  assert.deepEqual(back, m);
  const f = file(m); f.cross = { red: [{ n: 9 }] }; f.id = 'x'; f.evil = 1;
  assert.deepEqual(M.parse(f), m);
  assert.notEqual(M.finish({ ...m, count: { chests: 3, shops: 3 } }).id, m.id);
  for (const [bad, re] of [['x', /不是地图/], ['{}', /不是 FAF/], [{ ...f, v: 3 }, /更新/], [{ ...f, ring: f.ring.slice(1) }, /不合规/], [{ ...f, ring: f.ring.slice().reverse() }, /顺序/], [{ format: 'faf-map', v: 1, ring: f.ring }, /不完整|不合规/]]) assert.throws(() => M.parse(bad), re);
  assert.equal(M.parse({ ...f, name: '<img src=x>'.repeat(9) }).name.includes('<'), false);
});
test('公平结论：局数不够不下结论，胜率要在 88%~112%', () => {
  const r = (a, b, c, d) => ({ red: a, blue: b, yellow: c, green: d });
  assert.equal(M.verdict(r(0.25, 0.25, 0.25, 0.25), 999, 4), 'few');
  assert.equal(M.verdict(r(0.27, 0.23, 0.25, 0.25), 1000, 4), 'fair');
  assert.equal(M.verdict(r(0.29, 0.21, 0.25, 0.25), 5000, 4), 'unfair');
});
test('预览摆好的宝箱、商店，开局原样用；固定商店另算、一直在', () => {
  const raw = make(SQUARE); raw.count = { chests: 4, shops: 2 };
  raw.shops = [raw.ring.map((_, k) => k + 1).find((x) => !M.specialProblem(raw, 'shops', x))];
  const map = M.parse(file(raw)), [fixed] = map.shops;
  for (let i = 0; i < 20; i++) {
    const field = E.rollField(map, 'faf');
    assert.equal(field.chests.length, 4); assert.equal(field.shops.length, 3); assert.ok(field.shops.includes(fixed)); assert.equal(new Set(field.shops).size, 3);
    const s = E.createGame({ players: four, map, field, mode: 'faf', preview: true });
    assert.deepEqual([s.chests, s.shops, s.supplies, s.forts], [field.chests, field.shops, field.supplies, field.forts]);
  }
  // 别的地图、别的模式的那份不能用
  const classic = E.rollField(null, 'classic');
  assert.ok(E.createGame({ players: four, map, field: classic, mode: 'faf', preview: true }).shops.includes(fixed));
  E.useMap(null);
});
test('虚线飞过外圈的格子，撞掉上面别的颜色的飞机，自己的不撞', () => {
  let hit = 0;
  for (const cells of [SQUARE, ODD]) {
    const map = M.parse(file(make(cells)));
    for (const c of E.ORDER) for (const x of map.cross[c]) {
      if (x.lane === c) continue;
      const victim = x.lane || E.ORDER.find((o) => o !== c && !M.skippedBy(map, x.n).includes(o));
      let s = E.createGame({ players: four, map, mode: 'classic', cards: false, firstColor: c, seed: 5 });
      s = E.clone(s);
      const from = M.relOf(map, c, map.fly[c][0]);
      assert.ok(from > 0);
      s.planes[c][0] = from - 1; if (from === 1) continue;
      s.planes[victim][1] = x.lane ? E.LANE_START + x.j : M.relOf(map, victim, x.n);
      let r = E.resolve(s, { type: 'roll', value: 1 });
      if (r.state.phase === 'move') r = E.resolve(r.state, { type: 'move', plane: 0 });
      const cap = r.events.find((e) => e.type === 'capture' && (e.l3 || e.line));
      assert.ok(cap, `${c} 飞过 ${JSON.stringify(x)}`);
      assert.equal(r.state.planes[victim][1], -1);
      hit++;
    }
  }
  assert.ok(hit >= 4);
  E.useMap(null);
});
test('自制地图能让电脑从头下到尾，之后经典地图不受影响', () => {
  const map = M.parse(file(make(ODD, 2))), rules = { hidden: true, twoLaps: true, traits: true, ban: true };
  const cfg = { games: 2, seed: 3, mode: 'classic', rules, levels: ['easy', 'easy', 'easy', 'easy'], rotate: true, styles: false };
  const before = Sim.schedule(cfg).map(Sim.play);
  const mine = Sim.schedule({ ...cfg, map }).map(Sim.play).concat(Sim.schedule({ ...cfg, map, mode: 'faf' }).map(Sim.play));
  assert.ok(mine.every((g) => !g.error));
  assert.deepEqual(Sim.schedule(cfg).map(Sim.play), before);
  assert.deepEqual([E.useMap(null), E.RING, E.ENTRY].slice(1), [52, 49]);
});
test('跑道 3~8 格：步数、终点、退回、穿到对面都按这张图的长度；文件标成新版本', () => {
  for (const len of [3, 4, 6, 8]) {
    const m = M.autoLayout(M.traceLoop(ODD).loop, 3, len); m.cards = M.placeCards(m, 4); m.name = '长'; assert.deepEqual(M.check(m), []);
    assert.equal(file(m).v, 2);
    const map = M.parse(file(m)); assert.equal(map.lanes.red.length, len + 1); assert.equal('laneLen' in map, false);
    const g = () => { const s = E.clone(E.createGame({ players: four, map, mode: 'classic', cards: false, firstColor: 'red', seed: 5 })); return s; };
    const go = (s, v) => { let r = E.resolve(s, { type: 'roll', value: v }); if (r.state.phase === 'move') r = E.resolve(r.state, { type: 'move', plane: 0 }); return r.state; };
    let s = g(); assert.deepEqual([E.LANE_LEN, E.FINISH], [len, 53 + len + 1]);
    s.planes.red[0] = E.ENTRY; assert.equal(go(s, 1).planes.red[0], E.LANE_START);
    s = g(); s.planes.red[0] = E.LANE_START; assert.equal(go(s, Math.min(len, 6)).planes.red[0], len <= 6 ? E.FINISH : E.LANE_START + 6);
    s = g(); s.planes.red[0] = E.FINISH - 1; assert.equal(go(s, 3).planes.red[0], E.FINISH - 2);
    // 四通八达：穿到对面的终点格，再沿那条跑道往外走
    s = g(); s.planes.red[0] = E.FINISH - 1; s.effects.push({ uid: 9, card: 'hub', by: 'red', target: 'all', left: 3, tick: 'red' });
    const p = E.laneOf('red', go(s, 3).planes.red[0]); assert.deepEqual(p, { lane: 'yellow', j: len - 1 });
    const cfg = { games: 1, seed: 3, rules: { hidden: true, twoLaps: true, traits: true, ban: true }, levels: ['easy', 'normal', 'easy', 'normal'], rotate: false, styles: false, map };
    for (const mode of ['classic', 'faf']) assert.ok(Sim.schedule({ ...cfg, mode }).map(Sim.play).every((x) => !x.error));
  }
  assert.equal(file(make(ODD)).v, 1);
  E.useMap(null); assert.deepEqual([E.LANE_LEN, E.FINISH], [5, 55]);
});
test('卡片文字里的入口、编号跟着地图变', () => {
  const map = M.parse(file(make(ODD, 2)));
  E.useMap(map); assert.ok(E.mapText('外圈 1~52').includes('56'));
  E.useMap(null); assert.equal(E.mapText('外圈 1~52'), '外圈 1~52');
});
test('自带地图：合规、能下完、有英文名；导入一样的不重复，改名的也不算新图', () => {
  const box = {}; globalThis.localStorage = { getItem: (k) => box[k] ?? null, setItem: (k, v) => { box[k] = v; } };
  const b = M.builtin();
  assert.deepEqual(b.map((m) => [m.name, M.label(m)[1], m.ring.length, m.lanes.red.length - 1]), [['小型', 'Small', 36, 5], ['巨大', 'Huge', 68, 7]]);
  for (const m of b) {
    assert.deepEqual(M.check(m), []); assert.deepEqual(M.parse(M.stringify(m)), m);
    for (const mode of ['classic', 'faf']) assert.ok(Sim.schedule({ games: 2, seed: 8, mode, rules: { hidden: true, twoLaps: true, traits: true, ban: true }, levels: ['easy', 'easy', 'easy', 'easy'], map: m }).map(Sim.play).every((g) => !g.error));
  }
  E.useMap(null);
  assert.deepEqual(M.all(), b);
  assert.equal(M.add(M.parse({ ...file(b[0]), name: '别名' })).name, '小型'); assert.deepEqual(M.all(), b);
  const mine = M.add(M.parse(file(make(ODD)))); assert.deepEqual(M.all().map((m) => m.id), [...b.map((m) => m.id), mine.id]); assert.deepEqual(M.label(mine), ['测试', '测试']);
  // 以前导入过的同一张图：列表里只留自带的
  box['fxq.maps'] = JSON.stringify([file(b[1]), file(mine)]); assert.equal(M.all().length, 3);
  // 编辑器的模拟页：自己的图排前面，不重复
  globalThis.fafMaps = [{ ...file(b[1]), name: '我的' }]; assert.deepEqual(M.all().map((m) => m.name), ['我的', '小型']); delete globalThis.fafMaps;
  delete globalThis.localStorage;
});
console.log(`\n${n} 项通过`);
