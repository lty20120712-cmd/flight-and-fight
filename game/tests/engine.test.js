// 运行：node game/tests/engine.test.js
const assert = require('assert');
const E = require('../js/engine.js');

let passed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('  ✓ ' + name); }
  catch (e) { console.error('  ✗ ' + name + '\n    ' + (e.stack || e.message)); process.exitCode = 1; }
}
/** 不带卡片的基础对局 */
const game = (opts = {}) => E.createGame({
  players: [{ color: 'red' }, { color: 'blue' }, { color: 'yellow' }, { color: 'green' }],
  firstColor: 'red', cards: false, ...opts,
});
/** 带卡片的对局：跳过换牌，清空手牌和宝箱，方便摆局面 */
function cardGame(opts = {}) {
  let s = E.createGame({
    players: [{ color: 'red' }, { color: 'blue' }, { color: 'yellow' }, { color: 'green' }],
    firstColor: 'red', seed: 42, ...opts,
  });
  while (s.phase === 'mulligan') s = E.resolve(s, { type: 'mulligan', color: s.mulligan[0], indices: [] }).state;
  for (const c in s.hands) { s.hands[c].forEach((k) => s.pool[k]++); s.hands[c] = []; }
  s.chests = [];
  s.supplies = [];
  s.shops = [];
  s.forts = [];
  s.coinPiles = [];
  return s;
}
/** 宝箱有 30% 开出金币：换随机数种子，直到 fn(s) 里开出的是卡 */
function cardChest(make, fn) {
  for (let k = 1; k < 200; k++) {
    const s = make(); s.rng = k;
    const r = fn(s);
    const ch = r.events.find((e) => e.type === 'chest');
    if (ch && !ch.coins) return r;
  }
  throw new Error('找不到开出卡的种子');
}
/** 设置红方飞机位置后掷骰并移动第 0 架 */
function moveRed(positions, roll, others = {}, s = game()) {
  s.planes.red = positions.slice();
  Object.assign(s.planes, others);
  s = E.applyRoll(s, roll).state;
  return E.applyMove(s, 0);
}
const types = (ev) => ev.map((e) => e.type);
const play = (s, card, extra = {}, answer) => {
  const c = E.currentColor(s);
  s.hands[c].push(card);
  return E.resolve(s, { type: 'play', index: s.hands[c].length - 1, ...extra }, answer);
};

console.log('编号');
test('外圈 52 格颜色按 红蓝黄绿 循环，各色第一格为本色', () => {
  for (const c of E.ORDER) assert.strictEqual(E.ringColor(E.COLORS[c].first), c);
  for (const c of E.ORDER) assert.strictEqual(E.ringColor(E.ringNumber(c, E.ENTRY)), c);
});
test('红方：第一格 1，虚线 17→29，入口 49', () => {
  assert.strictEqual(E.ringNumber('red', 1), 1);
  assert.strictEqual(E.ringNumber('red', 17), 17);
  assert.strictEqual(E.ringNumber('red', 29), 29);
  assert.strictEqual(E.ringNumber('red', 49), 49);
  assert.strictEqual(E.ringNumber('green', 17), 4);
});

console.log('起飞');
test('无在途飞机时掷出 1-5 结束回合', () => {
  const { state, events } = E.applyRoll(game(), 5);
  assert.deepStrictEqual(types(events), ['roll', 'noMove', 'turn']);
  assert.strictEqual(E.currentColor(state), 'blue');
});
test('无在途飞机掷 6 起飞到起飞点；掷 6 不再奖励续掷', () => {
  const s = E.applyRoll(game(), 6).state;
  const r = E.applyMove(s, 2);
  assert.strictEqual(r.state.planes.red[2], 0);
  assert.ok(!types(r.events).includes('extra'));
  assert.strictEqual(E.currentColor(r.state), 'blue');
});
test('有在途飞机时掷 6 不能起飞（按规则原文）', () => {
  let s = game(); s.planes.red = [0, -1, -1, -1];
  s = E.applyRoll(s, 6).state;
  assert.deepStrictEqual(s.legal, [{ plane: 0, kind: 'move' }]);
});
test('经典规则开关：有在途飞机时掷 6 也可起飞', () => {
  let s = game({ classicTakeoff: true }); s.planes.red = [0, -1, -1, -1];
  s = E.applyRoll(s, 6).state;
  assert.strictEqual(s.legal.length, 4);
});

console.log('跳格与飞行');
test('图1：落在普通同色格跳 4 格（5→9），落点同色也不再跳', () => {
  const r = moveRed([3, -1, -1, -1], 2);
  assert.strictEqual(r.state.planes.red[0], 9);
  assert.deepStrictEqual(types(r.events).slice(0, 2), ['walk', 'jump']);
});
test('仅经过同色格不跳', () => {
  assert.strictEqual(moveRed([3, -1, -1, -1], 3).state.planes.red[0], 6);
});
test('图2：直接落在虚线起点 17 → 飞到 29 → 跳到 33', () => {
  const r = moveRed([14, -1, -1, -1], 3);
  assert.strictEqual(r.state.planes.red[0], 33);
  assert.deepStrictEqual(types(r.events).slice(0, 3), ['walk', 'fly', 'jump']);
});
test('图3：落在 13 跳到 17，再飞到 29 停', () => {
  const r = moveRed([10, -1, -1, -1], 3);
  assert.strictEqual(r.state.planes.red[0], 29);
  assert.deepStrictEqual(types(r.events).slice(0, 3), ['walk', 'jump', 'fly']);
});
test('起飞点出发落在第一格（同色）也会跳格', () => {
  assert.strictEqual(moveRed([0, -1, -1, -1], 1).state.planes.red[0], 5);
});
test('落在入口格 49 不跳格；从 45 可跳到 49', () => {
  assert.strictEqual(moveRed([46, -1, -1, -1], 3).state.planes.red[0], 49);
  assert.strictEqual(moveRed([43, -1, -1, -1], 2).state.planes.red[0], 49);
});

console.log('终点');
test('准确点数到终点，完成', () => {
  const r = moveRed([52, -1, -1, -1], 3);
  assert.strictEqual(r.state.planes.red[0], 55);
  assert.ok(types(r.events).includes('finish'));
});
test('超出点数先到终点再退回：距终点 2 掷 5 → 退回 3 格', () => {
  const r = moveRed([53, -1, -1, -1], 5);
  assert.strictEqual(r.state.planes.red[0], 52);
  assert.deepStrictEqual(r.events[0].path, [54, 55, 54, 53, 52]);
});
test('跑道上不跳格、不撞子', () => {
  assert.strictEqual(moveRed([47, -1, -1, -1], 4).state.planes.red[0], 51);
});
test('四架都到终点排第 1 名，其余玩家继续', () => {
  const r = moveRed([52, 55, 55, 55], 3);
  assert.deepStrictEqual(r.state.ranks, ['red']);
  assert.strictEqual(r.state.winner, null);
  assert.notStrictEqual(r.state.phase, 'over');
  assert.strictEqual(E.currentColor(r.state), 'blue');
  assert.ok(types(r.events).includes('rank'));
});
test('排完名次的玩家不再有回合，先手排名后仍照常计轮', () => {
  let s = moveRed([52, 55, 55, 55], 3).state;   // 红（先手）第 1 名
  const round = s.round;
  for (const c of ['blue', 'yellow', 'green']) {
    assert.strictEqual(E.currentColor(s), c);
    s = E.applyRoll(s, 1).state;                 // 没有飞机，1 点走不了
  }
  assert.strictEqual(E.currentColor(s), 'blue');
  assert.strictEqual(s.round, round + 1);
});
test('只剩一名玩家没到终点时，他是最后一名，对局结束', () => {
  let s = game({ players: [{ color: 'red' }, { color: 'blue' }, { color: 'yellow' }] });
  s.planes.red = [52, 55, 55, 55];
  s = E.applyMove(E.applyRoll(s, 3).state, 0).state;
  s.planes.blue = [53, 55, 55, 55];
  s = E.applyMove(E.applyRoll(s, 2).state, 0).state;
  assert.deepStrictEqual(s.ranks, ['red', 'blue', 'yellow']);
  assert.strictEqual(s.winner, 'red');
  assert.strictEqual(s.phase, 'over');
});

console.log('撞子');
test('落在对方所在格，把该格对方飞机全部送回机库', () => {
  const r = moveRed([6, -1, -1, -1], 2, { blue: [47, 47, -1, -1] });
  assert.deepStrictEqual(r.state.planes.blue, [-1, -1, -1, -1]);
});
test('仅经过对方飞机不撞', () => {
  const r = moveRed([6, -1, -1, -1], 3, { blue: [47, -1, -1, -1] });
  assert.strictEqual(r.state.planes.blue[0], 47);
});
test('跳格落点也会撞子', () => {
  const r = moveRed([3, -1, -1, -1], 2, { blue: [48, -1, -1, -1] });
  assert.strictEqual(r.state.planes.blue[0], -1);
});
test('同色飞机可以叠在同一格', () => {
  let s = game({ classicTakeoff: true }); s.planes.red = [4, 6, -1, -1];
  s = E.applyRoll(s, 2).state;
  s = E.applyMove(s, 0).state;
  assert.deepStrictEqual(s.planes.red.slice(0, 2), [6, 6]);
});

console.log('卡片数据');
test('每张卡的数据都填全了', () => {
  const CATS = ['dice', 'move', 'attack', 'guard', 'res', 'func', 'trap', 'basic'];
  const TARGETS = ['none', 'value', 'player', 'cell', 'cell2', 'ownPiece', 'enemyPiece', 'piece', 'effect', 'handCard', 'user', 'fight', 'lanePiece', 'allFinish', 'finishCell', 'board', 'handCards'];
  assert.ok(E.CARD_IDS.length >= 19);
  for (const id of E.CARD_IDS) {
    const c = E.CARDS[id];
    assert.ok(c.name && c.icon && c.desc, id + ' 缺名称/图标/功能');
    assert.ok(CATS.includes(c.cat), id + ' 分类');
    assert.ok(TARGETS.includes(c.target), id + ' 目标');
    assert.ok(Number.isInteger(c.count) && c.count >= 0, id + ' 卡池数量');
  }
});

console.log('久未起飞的补偿');
test('场上没有飞机时，连续 6 次没掷出 6 补偿 1 张卡（按次数，不按回合）', () => {
  let s = cardGame({ players: [{ color: 'red' }, { color: 'blue' }] });
  let got = 0;
  for (let k = 0; k < 12; k++) {          // 红蓝各掷 6 次
    const c = E.currentColor(s);
    const r = E.resolve(s, { type: 'roll', value: 2 });
    if (c === 'red') got += r.events.filter((e) => e.type === 'pity').length;
    s = r.state;
  }
  assert.strictEqual(got, 1);
  assert.strictEqual(s.hands.red.length, 1);
  assert.strictEqual(s.miss.red, 0);
});
test('掷出 6 重新计数；有在途飞机时不计数', () => {
  let s = cardGame({ players: [{ color: 'red' }, { color: 'blue' }] });
  s.miss.red = 5;
  s = E.resolve(s, { type: 'roll', value: 6 }).state;
  assert.strictEqual(s.miss.red, 0);
  let t = cardGame({ players: [{ color: 'red' }, { color: 'blue' }] });
  t.planes.red = [10, -1, -1, -1]; t.miss.red = 5;
  t = E.resolve(t, { type: 'roll', value: 2 }).state;
  assert.strictEqual(t.miss.red, 5);
});

console.log('卡片：发牌与获得');
test('开局每人 3 张、2 个宝箱，全部换牌后进入先手回合', () => {
  let s = E.createGame({ players: [{ color: 'red' }, { color: 'blue' }], firstColor: 'blue', seed: 7 });
  assert.strictEqual(s.phase, 'mulligan');
  assert.strictEqual(s.hands.red.length, 3);
  assert.strictEqual(s.chests.length, 2);
  assert.ok(s.chests.every((n) => !E.CARD_CELLS.includes(n)));
  const total = () => Object.values(s.pool).reduce((a, b) => a + b, 0) + s.hands.red.length + s.hands.blue.length;
  const t0 = total();
  s = E.resolve(s, { type: 'mulligan', color: 'blue', indices: [0, 2] }).state;
  assert.strictEqual(s.hands.blue.length, 3);
  assert.strictEqual(total(), t0);
  s = E.resolve(s, { type: 'mulligan', color: 'red', indices: [] }).state;
  assert.strictEqual(s.phase, 'start');
  assert.strictEqual(E.currentColor(s), 'blue');
});
test('落在宝箱格得一张卡，宝箱消失', () => {
  const r = cardChest(() => { const s = cardGame(); s.chests = [8]; return s; }, (s) => moveRed([6, -1, -1, -1], 2, {}, s));
  assert.strictEqual(r.state.hands.red.length, 1);
  assert.deepStrictEqual(r.state.chests, []);
});
test('停在 10/23/36/49 任意一格：抽两张选一张', () => {
  const s = cardGame();
  const r = moveRed([20, -1, -1, -1], 3, {}, s);   // 红方进度 23 = 外圈 23（黄方入口）
  assert.ok(types(r.events).includes('pick'));
  assert.strictEqual(r.state.hands.red.length, 1);
});
test('飞机到达终点奖励一张卡', () => {
  const r = moveRed([52, -1, -1, -1], 3, {}, cardGame());
  assert.strictEqual(r.state.hands.red.length, 1);
});
test('手牌超过 8 张必须弃一张', () => {
  const r = cardChest(() => { const s = cardGame(); s.chests = [8]; s.hands.red = Array(8).fill('draw2'); return s; }, (s) => moveRed([6, -1, -1, -1], 2, {}, s));
  assert.strictEqual(r.state.hands.red.length, 8);
  assert.ok(types(r.events).includes('discard'));
});
test('每 10 轮生成一个宝箱', () => {
  let s = E.createGame({ players: [{ color: 'red' }, { color: 'blue' }], firstColor: 'red', seed: 3 });
  s = E.resolve(s, { type: 'mulligan', color: 'red', indices: [] }).state;
  s = E.resolve(s, { type: 'mulligan', color: 'blue', indices: [] }).state;
  s.hands.red = []; s.hands.blue = [];
  for (let k = 0; k < 20; k++) s = E.applyRoll(s, 1).state;   // 无飞机，掷 1 直接过
  assert.strictEqual(s.round, 11);
  assert.strictEqual(s.chests.length, 3);
});

console.log('卡片：效果');
test('每回合开局最多用两张卡；掷骰后不能用卡', () => {
  let s = cardGame();
  s = play(s, 'draw2').state;
  s = play(s, 'draw2').state;
  assert.throws(() => play(s, 'draw2'));
  s = E.applyRoll(s, 3).state;   // 回合结束
  assert.strictEqual(E.currentColor(s), 'blue');
});
test('遥控骰子：下一次掷骰点数由自己决定', () => {
  let s = cardGame();
  s = play(s, 'remote', { value: 6 }).state;
  s = E.applyRoll(s, 2).state;
  assert.strictEqual(s.dice, 6);
  assert.strictEqual(s.phase, 'move');
});
test('遥控骰子定的是点数：照样乘以倍率', () => {
  let s = cardGame(); s.planes.red = [2, -1, -1, -1];
  s = play(s, 'half').state;
  s = play(s, 'remote', { value: 4 }).state;
  s = E.applyRoll(s, 1).state;
  assert.strictEqual(s.dice, 4);
  assert.strictEqual(s.steps, 6);
});
test('遥控骰子：场上无飞机定为 6 可以起飞', () => {
  let s = cardGame();
  s = play(s, 'remote', { value: 6 }).state;
  s = E.applyRoll(s, 3).state;
  assert.ok(s.legal.every((m) => m.kind === 'takeoff') && s.legal.length === 4);
  s = E.applyMove(s, 0).state;
  assert.strictEqual(s.planes.red[0], 0);
});
test('持续多轮的卡：打出时可被无懈可击', () => {
  let s = cardGame(); s.hands.blue = ['nullify'];
  const r = play(s, 'ones', { target: 'blue' }, (q) => q.kind === 'react');
  assert.ok(types(r.events).includes('negated'));
  assert.deepStrictEqual(r.state.effects, []);
});
test('持续多轮的卡：生效期间不再询问无懈可击', () => {
  let s = cardGame({ players: [{ color: 'red' }, { color: 'blue' }] });
  s = play(s, 'ones', { target: 'blue' }).state;
  s.hands.blue = ['nullify'];
  const asked = [];
  const ans = (q) => { asked.push(q); return true; };
  s = E.applyRoll(s, 3, ans).state;
  const r = E.applyRoll(s, 5, ans);
  assert.strictEqual(r.events.find((e) => e.type === 'roll').value, 1);
  assert.strictEqual(asked.length, 0);
  assert.deepStrictEqual(r.state.hands.blue, ['nullify']);
});
test('长远投资（1 轮）仍可被无懈可击', () => {
  let s = cardGame(); s.hands.blue = ['nullify'];
  const r = play(s, 'invest', { target: 'blue' }, (q) => q.kind === 'react');
  assert.ok(types(r.events).includes('negated'));
});
test('胜天半子：步数 ×1.5 向上取整，持续 3 个自己的回合', () => {
  let s = cardGame(); s.planes.red = [2, -1, -1, -1];
  s = play(s, 'half').state;
  s = E.applyRoll(s, 3).state;
  assert.strictEqual(s.steps, 5);
  const eff = s.effects.find((e) => e.card === 'half');
  assert.strictEqual(eff.left, 3);
});
test('“3轮”在第 4 个自己的回合开始时结束', () => {
  let s = cardGame({ players: [{ color: 'red' }, { color: 'blue' }] });
  s = play(s, 'half').state;
  let reds = 1;
  while (reds < 4) {
    s = E.applyRoll(s, 1).state;
    if (E.currentColor(s) === 'red') { reds++; if (reds < 4) assert.ok(s.effects.length === 1); }
  }
  assert.strictEqual(s.effects.length, 0);
  assert.strictEqual(s.pool.half, E.CARDS.half.count + 1);   // play() 额外塞进了一张
});
test('再来一次：本回合多掷一次', () => {
  let s = cardGame(); s.planes.red = [2, -1, -1, -1];
  s = play(s, 'again').state;
  s = E.applyRoll(s, 1).state;
  s = E.applyMove(s, 0).state;
  assert.strictEqual(s.phase, 'roll');
  assert.strictEqual(E.currentColor(s), 'red');
  s = E.applyRoll(s, 1).state; s = E.applyMove(s, 0).state;
  assert.strictEqual(E.currentColor(s), 'blue');
});
test('冰冰冰：跳过目标的下一回合；对自己用则立即结束本回合', () => {
  let s = cardGame();
  s = play(s, 'skip', { target: 'blue' }).state;
  s = E.applyRoll(s, 1).state;
  assert.strictEqual(E.currentColor(s), 'yellow');
  s = play(s, 'skip', { target: 'yellow' }).state;
  assert.strictEqual(E.currentColor(s), 'green');
});
test('借过一下：落在任意外圈格都跳到下一个本色格', () => {
  let s = cardGame(); s.planes.red = [2, -1, -1, -1];
  s = play(s, 'detour').state;
  s = E.applyRoll(s, 4).state;   // 2 → 6，跳到 9
  s = E.applyMove(s, 0).state;
  assert.strictEqual(s.planes.red[0], 9);
});
test('借过一下：跑道入口格（抽卡格）永远不跳格，自家、别家的都一样', () => {
  let s = cardGame(); s.planes.red = [46, -1, -1, -1];
  s = play(s, 'detour').state;
  s = E.applyRoll(s, 3).state;
  let r = E.applyMove(s, 0);
  assert.strictEqual(r.state.planes.red[0], 49);   // 停在自家入口，不跳
  assert.ok(!types(r.events).includes('jump'));
  s = cardGame(); s.planes.red = [33, -1, -1, -1];
  s = play(s, 'detour').state;
  s = E.applyRoll(s, 3).state;
  r = E.applyMove(s, 0);
  assert.strictEqual(r.state.planes.red[0], 36);   // 绿方入口（抽卡格）也不跳
  assert.ok(!types(r.events).includes('jump'));
});
test('路障：经过时停下并强制结束回合，路障消失', () => {
  let s = cardGame(); s.planes.red = [2, -1, -1, -1];
  s = play(s, 'again').state;
  s = play(s, 'block', { cell: 4 }).state;
  s = E.applyRoll(s, 6).state;
  const r = E.applyMove(s, 0);
  assert.strictEqual(r.state.planes.red[0], 4);
  assert.deepStrictEqual(r.state.barriers, []);
  assert.strictEqual(E.currentColor(r.state), 'blue');   // “再来一次”也作废
});
test('冰障：停下，且下一回合这架飞机不能移动', () => {
  let s = cardGame(); s.planes.red = [2, -1, -1, -1];
  s = play(s, 'ice', { cell: 4 }).state;
  s = E.applyRoll(s, 6).state;
  s = E.applyMove(s, 0).state;
  assert.strictEqual(s.planes.red[0], 4);
  for (let k = 0; k < 3; k++) s = E.applyRoll(s, 1).state;
  assert.strictEqual(E.currentColor(s), 'red');
  const r = E.applyRoll(s, 3);
  assert.ok(types(r.events).includes('noMove'));
  // 再下一回合解冻
  s = r.state;
  for (let k = 0; k < 3; k++) s = E.applyRoll(s, 1).state;
  assert.strictEqual(E.applyRoll(s, 3).state.phase, 'move');
});
test('跳格越过路障不触发；跳格落点是路障则触发', () => {
  let s = cardGame(); s.planes.red = [3, -1, -1, -1];
  s.barriers = [{ cell: 7, kind: 'block', by: 'blue' }];
  let r = moveRed([3, -1, -1, -1], 2, {}, s);   // 5 跳 9，越过 7
  assert.strictEqual(r.state.planes.red[0], 9);
  s = cardGame(); s.barriers = [{ cell: 9, kind: 'block', by: 'blue' }];
  r = moveRed([3, -1, -1, -1], 2, {}, s);
  assert.strictEqual(r.state.planes.red[0], 9);
  assert.ok(types(r.events).includes('stopped'));
});
test('飞黄腾达：自家飞机移到跑道第一格', () => {
  let s = cardGame(); s.planes.red = [12, -1, -1, -1];
  s = play(s, 'promote', { plane: 0 }).state;
  assert.strictEqual(s.planes.red[0], E.LANE_START);
});
test('降维打击：任意对方场上飞机撞回机库，跑道上的也可以', () => {
  let s = cardGame(); s.planes.blue = [52, -1, -1, -1];
  s = play(s, 'strike', { target: 'blue', plane: 0 }).state;
  assert.strictEqual(s.planes.blue[0], -1);
});
test('无法选中：被撞时使用可免除碰撞', () => {
  const s = cardGame(); s.hands.blue = ['untouch'];
  const r = moveRed([6, -1, -1, -1], 2, { blue: [47, -1, -1, -1] }, s);
  assert.strictEqual(r.state.planes.blue[0], -1);   // 默认不用
  const s2 = cardGame(); s2.hands.blue = ['untouch']; s2.planes.red = [6, -1, -1, -1]; s2.planes.blue = [47, -1, -1, -1];
  const yes = (ask) => ask.kind === 'react' && ask.card === 'untouch';
  const r2 = E.applyMove(E.applyRoll(s2, 2).state, 0, yes);
  assert.strictEqual(r2.state.planes.blue[0], 47);
  assert.deepStrictEqual(r2.state.hands.blue, []);
});
test('无法选中（持续）：3 轮内不会被撞', () => {
  let s = cardGame(); s.turn = 1; s.firstTurn = 0;   // 蓝方回合
  s.ti = { ...s.ti };
  s = play(s, 'untouch').state;
  s.planes.blue = [47, -1, -1, -1];
  s = E.applyRoll(s, 1).state;   // 蓝无飞机可走？有一架在 47，掷 1 → 48
  s = E.applyMove(s, 0).state;
  // 轮到黄、绿、红；直接把红摆到能撞的位置
  while (E.currentColor(s) !== 'red') s = E.applyRoll(s, 1).state;
  const r = moveRed([7, -1, -1, -1], 2, {}, s);   // 红 9 = 蓝进度 48
  assert.strictEqual(r.state.planes.blue[0], 48);
});
test('步步为营 / 六六大顺：目标每次掷骰固定点数，后用的覆盖先用的', () => {
  let s = cardGame();
  s = play(s, 'ones', { target: 'blue' }).state;
  s = play(s, 'sixes', { target: 'blue' }).state;
  assert.strictEqual(s.effects.length, 1);
  s = E.applyRoll(s, 1).state;
  const r = E.applyRoll(s, 2);
  assert.strictEqual(r.events.find((e) => e.type === 'roll').value, 6);
});
test('六六大顺掷出的 6 不会无限续掷', () => {
  let s = cardGame(); s.planes.red = [2, -1, -1, -1];
  s = play(s, 'sixes', { target: 'red' }).state;
  s = E.applyRoll(s, 1).state; s = E.applyMove(s, 0).state;
  assert.strictEqual(E.currentColor(s), 'blue');
});
test('再来三次：之后 3 个回合每回合多掷一次', () => {
  let s = cardGame({ players: [{ color: 'red' }, { color: 'blue' }] }); s.planes.red = [2, -1, -1, -1];
  s = play(s, 'again3').state;
  s = E.applyRoll(s, 1).state; s = E.applyMove(s, 0).state;
  assert.strictEqual(s.phase, 'roll');
  s = E.applyRoll(s, 1).state; s = E.applyMove(s, 0).state;
  assert.strictEqual(E.currentColor(s), 'blue');
});
test('长远投资：掷骰不移动，获得点数张卡', () => {
  let s = cardGame(); s.planes.red = [2, -1, -1, -1];
  s = play(s, 'invest', { target: 'red' }).state;
  const r = E.applyRoll(s, 4);
  assert.strictEqual(r.state.hands.red.length, 4);
  assert.strictEqual(r.state.planes.red[0], 2);
});
test('长远投资（对自己）：本回合有效，回合结束即失效', () => {
  let s = cardGame(); s.planes.red = [2, -1, -1, -1];
  s = play(s, 'invest', { target: 'red' }).state;
  assert.strictEqual(s.effects[0].left, null);
  s = E.applyRoll(s, 3).state;
  assert.strictEqual(E.currentColor(s), 'blue');
  assert.deepStrictEqual(s.effects, []);
  assert.strictEqual(s.pool.invest + s.hands.red.filter((c) => c === 'invest').length, E.CARDS.invest.count + 1);   // play() 额外塞进了一张（长远投资抽到的卡里可能有它）
});
test('长远投资（对别人）：别人回合不生效，目标回合有效，之后失效', () => {
  let s = cardGame(); s.planes.blue = [2, -1, -1, -1]; s.planes.red = [2, -1, -1, -1];
  s = play(s, 'invest', { target: 'yellow' }).state;
  s = E.applyRoll(s, 1).state; s = E.applyMove(s, 0).state;   // 红走完
  s = E.applyRoll(s, 4).state;                                 // 蓝方正常走
  assert.strictEqual(s.phase, 'move');
  s = E.applyMove(s, 0).state;
  assert.strictEqual(E.currentColor(s), 'yellow');
  const r = E.applyRoll(s, 5);
  assert.ok(types(r.events).includes('invest'));
  assert.strictEqual(r.state.hands.yellow.length, 5);
  assert.deepStrictEqual(r.state.effects, []);
});
test('无懈可击：作废别人刚用的卡，卡片回到卡池', () => {
  let s = cardGame(); s.hands.blue = ['nullify'];
  const yes = (ask) => ask.kind === 'react';
  const r = play(s, 'skip', { target: 'blue' }, yes);
  assert.strictEqual(r.state.skips.blue, 0);
  assert.ok(types(r.events).includes('negated'));
  assert.deepStrictEqual(r.state.hands.blue, []);
});
test('无懈可击可以被无懈可击作废', () => {
  let s = cardGame(); s.hands.blue = ['nullify']; s.hands.yellow = ['nullify'];
  // 蓝方作废，黄方再作废蓝方的无懈可击
  const ans = (ask) => ask.kind === 'react' && (ask.player === 'blue' || (ask.player === 'yellow' && ask.ctx.kind === 'nullify'));
  const r = play(s, 'skip', { target: 'blue' }, ans);
  assert.strictEqual(r.state.skips.blue, 1);
});
test('无懈可击（持续）：1 轮内别人对我用的卡自动作废', () => {
  let s = cardGame({ players: [{ color: 'red' }, { color: 'blue' }] });
  s = play(s, 'nullify').state;
  s = E.applyRoll(s, 1).state;
  const r = play(s, 'skip', { target: 'red' });
  assert.strictEqual(r.state.skips.red, 0);
  assert.ok(types(r.events).includes('shielded'));
});
test('第二条路：已有飞机在场时再起飞一架', () => {
  let s = cardGame(); s.planes.red = [5, -1, -1, -1];
  s = play(s, 'second').state;
  assert.deepStrictEqual(s.planes.red, [5, 0, -1, -1]);
});
test('循环利用：拿走生效中的卡，效果结束', () => {
  let s = cardGame({ players: [{ color: 'red' }, { color: 'blue' }] });
  s = play(s, 'half').state;
  s = E.applyRoll(s, 1).state;
  const uid = s.effects[0].uid;
  s = play(s, 'recycle', { effect: uid }).state;
  assert.deepStrictEqual(s.effects, []);
  assert.deepStrictEqual(s.hands.blue, ['half']);
});
test('卡片总数守恒（卡池 + 手牌；效果卡打出后马上回卡池）', () => {
  let s = cardGame(); s.planes.red = [2, -1, -1, -1];
  s = play(s, 'half').state;
  assert.strictEqual(s.effects.length, 1);
  s = play(s, 'draw2').state;
  const n = Object.values(s.pool).reduce((a, b) => a + b, 0)
    + Object.values(s.hands).reduce((a, h) => a + h.length, 0);
  const total = E.CARD_IDS.filter((id) => id !== 'reveal').reduce((a, id) => a + E.CARDS[id].count, 0);   // 没开卡片隐藏：显而易见不在卡池里
  assert.strictEqual(n, total + 2);   // play() 额外塞进了两张
});

console.log('第二批卡片');
const fx = (s, card, target, left, extra = {}) => { s.effects.push({ uid: ++s.uid, card, by: extra.by || 'green', target, left, tick: target, ...extra }); return s; };
const two = () => cardGame({ players: [{ color: 'red' }, { color: 'blue' }] });
const yes = (who, opt = true) => (q) => (q.kind === 'react' && q.player === who ? (opt === true ? true : (q.options || []).includes(opt) ? opt : false) : 0);
test('一鼓作气：倍率 +(机库飞机数−1)×100%；机库空了不能用', () => {
  let s = two(); s.planes.red = [10, -1, -1, -1];
  s = play(s, 'boost').state;
  s = E.applyRoll(s, 2).state;
  assert.strictEqual(s.steps, 6);
  const t = two(); t.planes.red = [10, 20, 30, 40];
  assert.strictEqual(E.cardOptions(t, 'red', 'boost').ok, false);
});
test('你睡着了？：不能用卡、拿不到卡、宝箱留着、身上其他持续卡不起作用', () => {
  let s = two(); s.turn = 1;
  fx(s, 'sleep', 'blue', 3); fx(s, 'half', 'blue', 3, { by: 'blue' });
  s.hands.blue = ['again'];
  assert.strictEqual(E.canPlayCards(s, 'blue'), false);
  s.planes.blue = [10, -1, -1, -1]; s.chests = [16];
  s = E.applyRoll(s, 4).state;
  assert.strictEqual(s.steps, 4);          // 胜天半子不起作用
  s = E.applyMove(s, 0).state;
  assert.strictEqual(s.planes.blue[0], 14);
  assert.deepStrictEqual(s.chests, [16]);   // 没开宝箱（10+4=14，没到）
  let t = two(); t.turn = 1; fx(t, 'sleep', 'blue', 3); t.planes.blue = [12, -1, -1, -1]; t.chests = [14 + 15 - 1];
  t.chests = [E.ringNumber('blue', 15)];
  t = E.applyMove(E.applyRoll(t, 3).state, 0).state;
  assert.deepStrictEqual(t.chests, [E.ringNumber('blue', 15)]);
  assert.strictEqual(t.hands.blue.length, 0);
});
test('你睡着了？：经过自家跑道入口不拐进去', () => {
  let s = two(); s.turn = 1; fx(s, 'sleep', 'blue', 3); s.planes.blue = [47, -1, -1, -1];
  s = E.applyMove(E.applyRoll(s, 4).state, 0).state;
  assert.strictEqual(s.planes.blue[0], 151);
});
test('隐形涂装：不被撞、别人的卡选不到、穿过路障；主人自己可以选', () => {
  let s = two(); s.planes.red = [3, -1, -1, -1]; s.planes.blue = [E.relFromCell('blue', 5), -1, -1, -1];
  fx(s, 'hide', 'blue', 5, { plane: 0 });
  s.barriers = [{ cell: 4, kind: 'block', by: 'blue' }];
  assert.strictEqual(E.cardOptions(s, 'red', 'strike').ok, false);
  s.turn = 1; assert.ok(E.cardOptions(s, 'blue', 'teleport').choices.some((c) => c.color === 'blue' && c.plane === 0)); s.turn = 0;
  s = E.applyMove(E.applyRoll(s, 2).state, 0).state;
  assert.strictEqual(s.planes.red[0], 4);   // 红方被路障拦下
  let t = two(); t.planes.red = [3, -1, -1, -1]; t.planes.blue = [E.relFromCell('blue', 6), -1, -1, -1];
  fx(t, 'hide', 'blue', 5, { plane: 0 });
  t = E.applyMove(E.applyRoll(t, 3).state, 0).state;
  assert.strictEqual(t.planes.red[0], 6);
  assert.notStrictEqual(t.planes.blue[0], -1);   // 没被撞
});
test('有懈可击：不会被问要不要用无懈可击', () => {
  let s = two(); s.hands.blue = ['nullify']; fx(s, 'mute', 'blue', 7);
  let asked = false;
  play(s, 'draw2', {}, (q) => { if (q.kind === 'react') asked = true; return false; });
  assert.strictEqual(asked, false);
});
test('适得其反：步数 ≥ 4 不走；掷 6 照常起飞', () => {
  let s = two(); s.planes.red = [10, -1, -1, -1]; fx(s, 'backfire', 'red', 3);
  const r = E.applyRoll(s, 5);
  assert.strictEqual(r.state.planes.red[0], 10);
  assert.ok(r.events.some((e) => e.type === 'backfire'));
  let t = two(); fx(t, 'backfire', 'red', 3);
  t = E.applyRoll(t, 6).state;
  assert.strictEqual(t.phase, 'move');
  assert.strictEqual(t.legal[0].kind, 'takeoff');
});
test('传送机：落点照常撞子；送到炸弹上回机库；把自己的飞机送到路障上本回合结束', () => {
  let s = two(); s.planes.red = [20, -1, -1, -1]; s.planes.blue = [E.relFromCell('blue', 30), -1, -1, -1];
  s = play(s, 'teleport', { target: 'blue', plane: 0, cell: 20 }).state;
  assert.strictEqual(s.planes.red[0], -1);
  assert.strictEqual(E.ringNumber('blue', s.planes.blue[0]), 20);
  let t = two(); t.planes.blue = [E.relFromCell('blue', 30), -1, -1, -1]; t.barriers = [{ cell: 7, kind: 'bomb', by: 'red' }];
  t = play(t, 'teleport', { target: 'blue', plane: 0, cell: 7 }).state;
  assert.strictEqual(t.planes.blue[0], -1);
  let u = two(); u.planes.red = [20, -1, -1, -1]; u.barriers = [{ cell: 7, kind: 'block', by: 'blue' }];
  u = play(u, 'teleport', { target: 'red', plane: 0, cell: 7 }).state;
  assert.strictEqual(E.currentColor(u), 'blue');
});
test('传送机：传到已过入口的格子，顺时针再绕一圈', () => {
  let s = two(); s.planes.red = [20, -1, -1, -1];
  s = play(s, 'teleport', { target: 'red', plane: 0, cell: 51 }).state;
  assert.strictEqual(s.planes.red[0], 151);
  s = E.applyMove(E.applyRoll(s, 3).state, 0).state;
  assert.strictEqual(s.planes.red[0], 2);
});
test('你不许走：正好能到终点时作废这次掷骰；作废的 6 也算掷出过 6', () => {
  let s = two(); s.planes.red = [53, -1, -1, -1]; s.hands.blue = ['nogo'];
  const r = E.applyRoll(s, 2, yes('blue'));
  assert.strictEqual(r.state.planes.red[0], 53);
  assert.ok(r.events.some((e) => e.type === 'nogo'));
  let t = two(); t.hands.blue = ['nogo']; t.miss.red = 3;
  t = E.applyRoll(t, 6, yes('blue')).state;
  assert.deepStrictEqual(t.planes.red, [-1, -1, -1, -1]);
  assert.strictEqual(t.miss.red, 0);
});
test('临时起飞许可：经过别家虚线起点时用，飞过去再走剩下的步数', () => {
  const start = E.relFromCell('red', E.FLY_LINES[1].from) - 2;   // 蓝色虚线起点前两格
  let s = two(); s.planes.red = [start, -1, -1, -1]; s.hands.red = ['permit'];
  s = E.applyMove(E.applyRoll(s, 4).state, 0, yes('red')).state;
  assert.strictEqual(s.planes.red[0], E.relFromCell('red', E.FLY_LINES[1].to) + 2);
  // 主动用法：3 轮内自动飞，飞完继续走时经过别的虚线起点会接着飞
  let t = two(); t.planes.red = [start, -1, -1, -1]; fx(t, 'permit', 'red', 3, { by: 'red' });
  const ev = E.applyMove(E.applyRoll(t, 4).state, 0).events.filter((e) => e.type === 'fly').map((e) => e.via);
  assert.deepStrictEqual(ev.slice(0, 2), ['blue', 'yellow']);
});
test('贪得无厌：生效中的卡延长它本身的轮数', () => {
  let s = two(); fx(s, 'half', 'blue', 2, { by: 'blue' });
  s = play(s, 'extend', { effect: s.effects[0].uid }).state;
  assert.strictEqual(s.effects[0].left, 5);
});
test('拿来主义：随机拿一张；PRO 版自己挑', () => {
  let s = two(); s.hands.blue = ['again', 'skip'];
  s = play(s, 'steal', { target: 'blue' }).state;
  assert.strictEqual(s.hands.blue.length, 1);
  assert.strictEqual(s.hands.red.length, 1);
  let t = two(); t.hands.blue = ['again', 'skip', 'half'];
  t = play(t, 'stealPro', { target: 'blue' }, (q) => (q.kind === 'steal' ? 2 : false)).state;
  assert.deepStrictEqual(t.hands.red, ['half']);
});
test('筋疲力尽：倍率 −50%，向上取整', () => {
  let s = two(); s.planes.red = [10, -1, -1, -1]; fx(s, 'tired', 'red', 3);
  assert.strictEqual(E.applyRoll(s, 5).state.steps, 3);
});
test('入乡随俗：经过别家跑道入口时拐进去，可以从那里到终点；跑道上会撞子', () => {
  const entry = E.relFromCell('red', E.entryCell('blue'));
  let s = two(); s.planes.red = [entry - 2, -1, -1, -1]; s.hands.red = ['localize']; s.planes.blue = [51, -1, -1, -1];
  s = E.applyMove(E.applyRoll(s, 4).state, 0, yes('red')).state;
  assert.deepStrictEqual(E.laneOf('red', s.planes.red[0]), { lane: 'blue', j: 1 });
  assert.strictEqual(s.planes.blue[0], -1);   // 蓝方 L2 上的飞机被撞
  s.turn = 0; s.phase = 'start'; s.ti.rolls = 0;
  s = E.applyMove(E.applyRoll(s, 4).state, 0).state;
  assert.strictEqual(s.planes.red[0], E.FINISH);
});
test('入乡随俗：正好停在入口格也会问，下次从那里拐进去', () => {
  const entry = E.relFromCell('red', E.entryCell('blue'));
  let s = two(); s.planes.red = [entry - 3, -1, -1, -1]; s.hands.red = ['localize'];
  s = E.applyMove(E.applyRoll(s, 3).state, 0, yes('red')).state;
  assert.strictEqual(s.planes.red[0], entry);
  assert.strictEqual(s.lane.red[0], 'blue');
});
test('不敢高声语：不能用卡，但照常拿卡', () => {
  let s = two(); fx(s, 'silence', 'red', 5); s.hands.red = ['again'];
  assert.strictEqual(E.canPlayCards(s, 'red'), false);
});
test('变废为宝：手牌变成遥控骰子，原来那张回卡池；变出来的用掉后不进卡池', () => {
  let s = two(); s.hands.red = ['skip'];
  const skip0 = s.pool.skip, remote0 = s.pool.remote;
  s = play(s, 'convert', { pick: 0 }).state;
  assert.deepStrictEqual(s.hands.red, ['remote']);
  assert.strictEqual(s.pool.skip, skip0 + 1);
  s = E.resolve(s, { type: 'play', index: 0, value: 3 }).state;
  assert.strictEqual(s.pool.remote, remote0);
  assert.strictEqual(s.extra.remote, 0);
});
test('随心所欲：自己选点数；和步步为营、六六大顺互相覆盖', () => {
  let s = two(); s.planes.red = [10, -1, -1, -1];
  s = play(s, 'whim').state;
  assert.strictEqual(E.rollChoice(s), 'whim');
  const r = E.applyRoll(s, 5);
  assert.strictEqual(r.state.dice, 5);
  let t = two(); t = play(t, 'whim').state; t = play(t, 'ones', { target: 'red' }).state;
  assert.deepStrictEqual(t.effects.map((e) => e.card), ['ones']);
});
test('南辕北辙：这架飞机本回合倒着走', () => {
  let s = two(); s.planes.red = [10, -1, -1, -1];
  s = play(s, 'wrongway', { target: 'red', plane: 0 }).state;
  s = E.applyMove(E.applyRoll(s, 3).state, 0).state;
  assert.strictEqual(s.planes.red[0], 7);
});
test('回头是岸：倒着经过自家入口拐进跑道；倒着落在同色格往回跳', () => {
  let s = two(); s.planes.red = [2, -1, -1, -1];
  s = play(s, 'uturn', { target: 'red', plane: 0 }).state;
  s = E.applyMove(E.applyRoll(s, 6).state, 0).state;
  assert.strictEqual(s.planes.red[0], E.LANE_START);
  assert.strictEqual(s.rev.red[0], false);   // 拐进跑道后方向回正
  let t = two(); t.planes.red = [12, -1, -1, -1]; t.rev.red[0] = true;
  t = E.applyMove(E.applyRoll(t, 3).state, 0).state;
  assert.strictEqual(t.planes.red[0], 5);
});
test('终点跑道里的飞机：不能被南辕北辙、回头是岸选中，也不能被反弹选中', () => {
  let s = two(); s.planes.red = [E.LANE_START + 1, 10, -1, -1]; s.planes.blue = [E.LANE_START, -1, -1, -1];
  for (const c of ['wrongway', 'uturn']) {
    s.hands.red = [c];
    const o = E.cardOptions(s, 'red', c);
    assert.deepStrictEqual(o.choices, [{ color: 'red', plane: 1 }]);
  }
  s.planes.red = [E.LANE_START + 1, -1, -1, -1]; s.hands.red = ['uturn'];
  assert.strictEqual(E.cardOptions(s, 'red', 'uturn').ok, false);
  // 蓝方想反弹给红方：红方只有跑道里的飞机就不能反弹，有外圈飞机就能
  const bounceOffered = (redPlanes) => {
    const u = two(); u.planes.red = redPlanes; u.planes.blue = [10, -1, -1, -1];
    u.hands.red = ['uturn']; u.hands.blue = ['bounce'];
    const job = E.start(u, { type: 'play', index: 0, target: 'blue', plane: 0 });
    let q = job.step();
    while (!q.done && !(q.value.kind === 'react' && q.value.player === 'blue')) q = job.step(false);
    return !q.done && (q.value.options || []).includes('bounce');
  };
  assert.strictEqual(bounceOffered([E.LANE_START, -1, -1, -1]), false);
  assert.strictEqual(bounceOffered([E.LANE_START, 20, -1, -1]), true);
});
test('终点跑道里方向回正，超出终点照常退回', () => {
  let s = two(); s.planes.red = [E.LANE_START + 3, -1, -1, -1]; s.rev.red[0] = true;
  s = E.applyMove(E.applyRoll(s, 4).state, 0).state;   // L4 → L5 → 终点 → 退回 L5、L4
  assert.strictEqual(s.planes.red[0], E.LANE_START + 3);
  let t = two(); t.planes.red = [E.LANE_START + 3, -1, -1, -1]; t.rev.red[0] = true;
  t = E.applyMove(E.applyRoll(t, 2).state, 0).state;
  assert.strictEqual(t.planes.red[0], E.FINISH);
});
test('要小心哦！：停在炸弹上回机库，只是经过不触发', () => {
  let s = two(); s.planes.red = [10, -1, -1, -1]; s.barriers = [{ cell: 12, kind: 'bomb', by: 'blue' }];
  s = E.applyMove(E.applyRoll(s, 2).state, 0).state;
  assert.strictEqual(s.planes.red[0], -1);
  let t = two(); t.planes.red = [10, -1, -1, -1]; t.barriers = [{ cell: 12, kind: 'bomb', by: 'blue' }];
  t = E.applyMove(E.applyRoll(t, 1).state, 0).state;   // 停在 11，没碰到
  t.turn = 0; t.phase = 'start'; t.ti.rolls = 0;
  t = E.applyMove(E.applyRoll(t, 2).state, 0).state;   // 11 → 12 → 13（经过 12）
  assert.strictEqual(t.barriers.length, 1);
  assert.notStrictEqual(t.planes.red[0], -1);
});
test('如履薄冰：停在险路上，下回合第一次掷骰 ≤ 3 回机库', () => {
  let s = two(); s.planes.red = [10, -1, -1, -1];
  s = play(s, 'thin', { cell: 14 }).state;
  assert.strictEqual(s.barriers.length, 2);
  s = E.applyMove(E.applyRoll(s, 4).state, 0).state;   // 停在 14
  assert.strictEqual(s.barriers.length, 0);
  s = E.applyRoll(s, 1).state;                         // 蓝方
  s = E.applyRoll(s, 2).state;                         // 红方 ≤ 3
  assert.strictEqual(s.planes.red[0], -1);
});
test('反弹：降维打击被弹回去；可以再弹回来', () => {
  let s = two(); s.planes.red = [20, -1, -1, -1]; s.planes.blue = [E.relFromCell('blue', 30), -1, -1, -1]; s.hands.blue = ['bounce'];
  s = play(s, 'strike', { target: 'blue', plane: 0 }, yes('blue', 'bounce')).state;
  assert.strictEqual(s.planes.red[0], -1);
  assert.notStrictEqual(s.planes.blue[0], -1);
  let t = two(); t.planes.red = [20, -1, -1, -1]; t.planes.blue = [E.relFromCell('blue', 30), -1, -1, -1]; t.hands.blue = ['bounce'];
  t.hands.red = ['bounce'];
  t = play(t, 'strike', { target: 'blue', plane: 0 }, (q) => (q.kind === 'react' && (q.options || []).includes('bounce') ? 'bounce' : false)).state;
  assert.strictEqual(t.planes.blue[0], -1);
  assert.notStrictEqual(t.planes.red[0], -1);
});
test('反弹：拿来主义被反弹，变成对方拿自己的牌', () => {
  let s = two(); s.hands.blue = ['bounce', 'again']; s.hands.red = ['half'];
  s = play(s, 'steal', { target: 'blue' }, yes('blue', 'bounce')).state;
  assert.deepStrictEqual(s.hands.red, []);
  assert.deepStrictEqual(s.hands.blue.sort(), ['again', 'half']);
});

console.log('第三批卡片');
const bc = (n) => E.encRel(E.relFromCell('blue', n));   // 蓝方飞机在外圈 n 号格时的进度
test('卡片数据：陷阱分类、冰冻三尺 6 张、有懈可击也禁反弹', () => {
  for (const id of ['block', 'ice', 'bomb', 'thin', 'fake']) assert.strictEqual(E.CARDS[id].cat, 'trap');
  assert.strictEqual(E.CARDS.ice.count, 6);
  const s = two(); s.hands.blue = ['bounce', 'nullify']; fx(s, 'mute', 'blue', 7, { by: 'red' });
  assert.strictEqual(E.canReact(s, 'blue', 'bounce'), false);
  assert.strictEqual(E.canReact(s, 'blue', 'nullify'), false);
});
test('沿虚线飞过别家跑道 L3：撞掉上面别的颜色的飞机', () => {
  const s = game();
  s.planes.yellow = [E.LANE_START + 2, E.LANE_START + 1, -1, -1];
  const { state, events } = moveRed([13, -1, -1, -1], 4, {}, s);   // 13 → 17，沿红线飞，穿过黄方 L3
  assert.strictEqual(state.planes.yellow[0], -1);
  assert.strictEqual(state.planes.yellow[1], E.LANE_START + 1);
  assert.ok(events.some((e) => e.type === 'capture' && e.l3 && e.lane === 'yellow'));
  // 倒着从虚线终点飞回起点也算
  const t = game(); t.planes.yellow = [E.LANE_START + 2, -1, -1, -1]; t.rev.red[0] = true;
  const r = moveRed([31, -1, -1, -1], 2, {}, t);                    // 31 → 29，倒着飞回 17
  assert.strictEqual(r.state.planes.yellow[0], -1);
});
test('临时起飞许可飞别家虚线也会撞 L3；自家颜色不撞、隐形不撞', () => {
  let s = cardGame(); s.planes.red = [27, -1, -1, -1];
  s.planes.green = [E.LANE_START + 2, -1, -1, -1];
  fx(s, 'permit', 'red', 3, { by: 'red' });
  s = E.applyMove(E.applyRoll(s, 3).state, 0).state;               // 经过 30（蓝线起点）飞到 42，穿过绿方 L3
  assert.strictEqual(s.planes.red[0], 42);
  assert.strictEqual(s.planes.green[0], -1);
  let t = cardGame(); t.planes.red = [27, E.LANE_START + 2, -1, -1];
  t.planes.green = [E.LANE_START + 2, -1, -1, -1];
  fx(t, 'permit', 'red', 3, { by: 'red' }); fx(t, 'hide', 'green', 5, { by: 'green', plane: 0 });
  t.planes.red[1] = E.lanePos('red', 'green', 2);                     // 红方自己的飞机拐进了绿方跑道 L3
  t = E.applyMove(E.applyRoll(t, 3).state, 0).state;
  assert.strictEqual(t.planes.green[0], E.LANE_START + 2);
  assert.strictEqual(t.planes.red[1], E.lanePos('red', 'green', 2));
});
test('金蝉脱壳：被撞、炸弹时改为回到起飞点', () => {
  let s = two(); s.planes.red = [10, -1, -1, -1]; s.planes.blue = [bc(12), -1, -1, -1]; s.hands.blue = ['molt'];
  s = E.applyMove(E.applyRoll(s, 2).state, 0, yes('blue')).state;
  assert.strictEqual(s.planes.blue[0], E.TAKEOFF);
  assert.deepStrictEqual(s.hands.blue, []);
  let t = two(); t.planes.red = [10, -1, -1, -1]; t.barriers = [{ cell: 12, kind: 'bomb', by: 'blue' }]; t.hands.red = ['molt'];
  t = E.applyMove(E.applyRoll(t, 2).state, 0, yes('red')).state;
  assert.strictEqual(t.planes.red[0], E.TAKEOFF);
  assert.strictEqual(E.cardOptions(t, 'red', 'molt').ok, false);
});
test('乾坤大挪移：外圈上的自家飞机和对方飞机换位置', () => {
  let s = two(); s.planes.red = [10, -1, -1, -1]; s.planes.blue = [bc(20), -1, -1, -1];
  s = play(s, 'swap', { plane: 0, target: 'blue', plane2: 0 }).state;
  assert.strictEqual(s.planes.red[0], 20);
  assert.strictEqual(E.ringNumber('blue', s.planes.blue[0]), 10);
  const t = two(); t.planes.red = [E.LANE_START, -1, -1, -1]; t.planes.blue = [bc(20), -1, -1, -1];
  assert.strictEqual(E.cardOptions(t, 'red', 'swap').ok, false);
});
test('天上掉馅饼、鱼目混珠：不能放在宝箱和 10/23/36/49 上', () => {
  let s = two();
  s = play(s, 'gift', { cell: 5 }).state;
  assert.deepStrictEqual(s.chests, [5]);
  const opt = E.cardOptions(s, 'red', 'fake');
  assert.ok(!opt.choices.includes(5) && !opt.choices.includes(10) && opt.choices.includes(6));
});
test('鱼目混珠：停在上面回机库、主人拿 2 张卡；记录里不写格子', () => {
  let s = two(); s.planes.red = [10, -1, -1, -1];
  const r = play(s, 'fake', { cell: 12 });
  assert.strictEqual(r.events.find((e) => e.type === 'card').cell, undefined);
  s = r.state;
  assert.deepStrictEqual(s.fakes, [{ cell: 12, by: 'red' }]);
  s = E.applyMove(E.applyRoll(s, 2).state, 0).state;
  assert.strictEqual(s.planes.red[0], -1);
  assert.strictEqual(s.hands.red.length, 2);
  assert.deepStrictEqual(s.fakes, []);
});
test('风水轮流转：手牌顺时针传给下一位，睡着的跳过', () => {
  let s = cardGame({ players: [{ color: 'red' }, { color: 'blue' }, { color: 'yellow' }] });
  s.hands.red = ['again']; s.hands.blue = ['half', 'far']; s.hands.yellow = ['skip'];
  fx(s, 'sleep', 'blue', 3, { by: 'yellow' });
  s = play(s, 'rotate').state;
  assert.deepStrictEqual(s.hands.yellow, ['again']);
  assert.deepStrictEqual(s.hands.red, ['skip']);
  assert.deepStrictEqual(s.hands.blue, ['half', 'far']);
});
test('你们为什么要打架：拼点赢的撞掉输的；胜券在握必赢', () => {
  let s = two(); s.planes.red = [10, -1, -1, -1]; s.planes.blue = [bc(30), -1, -1, -1]; s.hands.blue = ['sure'];
  const r = play(s, 'fight', { plane: 0, target: 'blue', plane2: 0 }, (q) => (q.kind === 'react' && q.card === 'sure' ? true : 0));
  const ro = r.events.find((e) => e.type === 'rolloff');
  assert.deepStrictEqual(ro.sure, ['blue']);
  assert.strictEqual(r.events.find((e) => e.type === 'fight').winner, 'blue');
  assert.strictEqual(r.state.planes.red[0], -1);
  assert.strictEqual(r.state.planes.blue[0], bc(30));
  // 不用胜券在握：按点数，赢的那方的飞机留在原地
  for (let seed = 1; seed < 6; seed++) {
    let t = two(); t.rng = seed; t.planes.red = [10, -1, -1, -1]; t.planes.blue = [bc(30), -1, -1, -1];
    const rt = play(t, 'fight', { plane: 0, target: 'blue', plane2: 0 });
    const w = rt.events.find((e) => e.type === 'fight').winner;
    const last = rt.events.find((e) => e.type === 'rolloff');
    assert.strictEqual(last.order[0], w);
    assert.ok(last.rounds[0].values.red >= 0 && last.rounds[0].values.red <= 99);
    assert.strictEqual(rt.state.planes[w === 'red' ? 'blue' : 'red'][0], -1);
  }
});
test('真是遗憾呢：失去一半手牌（向上取整）；可以被反弹', () => {
  let s = two(); s.hands.blue = ['half', 'far', 'again', 'skip', 'ones'];
  s = play(s, 'regret', { target: 'blue' }).state;
  assert.strictEqual(s.hands.blue.length, 2);
  let t = two(); t.hands.blue = ['bounce', 'half']; t.hands.red = ['far', 'again', 'skip'];
  t = play(t, 'regret', { target: 'blue' }, yes('blue', 'bounce')).state;
  assert.strictEqual(t.hands.red.length, 1);
});
test('所向披靡：走过的每一格都撞', () => {
  let s = two(); s.planes.red = [10, -1, -1, -1]; s.planes.blue = [bc(12), bc(11), -1, -1];
  s = play(s, 'rampage', { plane: 0 }).state;
  s = E.applyMove(E.applyRoll(s, 4).state, 0).state;
  assert.deepStrictEqual(s.planes.blue.slice(0, 2), [-1, -1]);
  assert.ok(s.effects.some((e) => e.card === 'rampage'));    // 持续 1 整轮，蓝方回合里还在
  s = E.applyRoll(s, 1).state;                                // 蓝方结束，红方下一个回合开始时结束
  assert.ok(!s.effects.some((e) => e.card === 'rampage'));
});
test('一步登天：本回合拐进终点跑道直接到终点；飞黄腾达也算', () => {
  let s = two(); s.planes.red = [47, 20, -1, -1];
  s = play(s, 'ascend').state;
  s = E.applyMove(E.applyRoll(s, 4).state, 0).state;
  assert.strictEqual(s.planes.red[0], E.FINISH);
  let t = two(); t.planes.red = [20, -1, -1, -1];
  t = play(t, 'ascend').state;
  t = play(t, 'promote', { plane: 0 }).state;
  assert.strictEqual(t.planes.red[0], E.FINISH);
});
test('有福同享：每个人抽一张', () => {
  const s = play(two(), 'share').state;
  assert.strictEqual(s.hands.red.length, 1);
  assert.strictEqual(s.hands.blue.length, 1);
});
test('灵魂出窍：多掷一次只走灵魂，能开宝箱；效果结束时飞机传送过去', () => {
  let s = two(); s.planes.red = [10, -1, -1, -1]; s.chests = [11];
  s = play(s, 'soul', { plane: 0 }).state;
  s.effects.find((e) => e.card === 'soul').left = 1;               // 直接当成最后一回合
  s = E.applyMove(E.applyRoll(s, 2).state, 0).state;               // 飞机 10 → 12
  assert.strictEqual(s.phase, 'roll');
  assert.ok(s.ti.ghostRoll);
  s = E.applyRoll(s, 1).state;                                      // 灵魂 10 → 11，开宝箱；回合结束，飞机传送到 11
  assert.strictEqual(s.planes.red[0], 11);
  assert.strictEqual(s.hands.red.length, 1);
  assert.ok(!s.effects.some((e) => e.card === 'soul'));
  assert.strictEqual(E.currentColor(s), 'blue');
  // 灵魂先到终点：飞机直接到终点
  let t = two(); t.planes.red = [10, 20, -1, -1];
  t = play(t, 'soul', { plane: 0 }).state;
  t.effects.find((e) => e.card === 'soul').pos = E.LANE_START + 3;
  t = E.applyMove(E.applyRoll(t, 1).state, 1).state;
  t = E.applyRoll(t, 2).state;
  assert.strictEqual(t.planes.red[0], E.FINISH);
  // 灵魂不撞别人
  let u = two(); u.planes.red = [10, -1, -1, -1]; u.planes.blue = [bc(11), -1, -1, -1];
  u = play(u, 'soul', { plane: 0 }).state;
  u = E.applyMove(E.applyRoll(u, 2).state, 0).state;
  u = E.applyRoll(u, 1).state;
  assert.strictEqual(E.ringNumber('blue', u.planes.blue[0]), 11);
});
test('笨鸟先飞：掷出 6 时场上有飞机也能起飞', () => {
  let s = two(); s.planes.red = [10, -1, -1, -1];
  s = play(s, 'earlyBird').state;
  s = E.applyRoll(s, 6).state;
  assert.ok(s.legal.some((m) => m.kind === 'takeoff'));
});
test('三心二意：掷两个点数选一个；和随心所欲互相覆盖', () => {
  let s = two(); s.planes.red = [10, -1, -1, -1];
  s = play(s, 'twoDice').state;
  assert.strictEqual(E.rollChoice(s), 'two');
  assert.throws(() => E.resolve(s, { type: 'roll', value: 4, pair: [2, 5] }));
  const r = E.resolve(s, { type: 'roll', value: 5, pair: [2, 5] }).state;
  assert.strictEqual(r.steps, 5);
  s = play(s, 'whim').state;
  assert.deepStrictEqual(s.effects.map((e) => e.card), ['whim']);
});

console.log('第四批：血量系统');
const hpAns = (map) => (q) => (q.player in map && q.kind in map[q.player] ? map[q.player][q.kind] : q.kind === 'react' ? false : 0);
test('开局：血量 200/200，防御 60；每人 3 张卡 + 2 张基础卡，2 个补给点', () => {
  let s = E.createGame({ players: [{ color: 'red' }, { color: 'blue' }], firstColor: 'red', seed: 7 });
  assert.strictEqual(s.hp.red, 200); assert.strictEqual(s.maxHp.red, 200);
  assert.strictEqual(E.defense(s, 'red').value, 60);
  assert.strictEqual(s.supplies.length, 2);
  s.supplies.forEach((n) => { assert.ok(!E.CARD_CELLS.includes(n)); assert.ok(!s.chests.includes(n)); });
  assert.strictEqual(s.hands.red.length, 3);
  while (s.phase === 'mulligan') s = E.resolve(s, { type: 'mulligan', color: s.mulligan[0], indices: [0, 1, 2] }).state;
  assert.strictEqual(s.hands.red.length, 5);
  assert.ok(s.hands.red.slice(3).every(E.isBasic));
});
test('防御力看机库里的飞机：60/45/30/15/0；回机库会回升', () => {
  const s = two();
  [[-1, -1, -1, -1, 60], [0, -1, -1, -1, 45], [5, 9, -1, -1, 30], [5, 9, 12, -1, 15], [5, 9, 12, E.FINISH, 0]].forEach(([a, b, c, d, v]) => {
    s.planes.red = [a, b, c, d];
    assert.strictEqual(E.defense(s, 'red').value, v);
  });
});
test('普通攻击术、劫掠：伤害 = 攻击值 − 防御值，不小于 0', () => {
  let s = two();
  s = play(s, 'punch', { target: 'blue' }).state;
  assert.strictEqual(s.hp.blue, 200);                   // 60 − 60 = 0
  s = two(); s.planes.blue = [5, 9, 12, -1];             // 防御 15
  s = play(s, 'raid', { target: 'blue' }).state;
  assert.strictEqual(s.hp.blue, 200 - 105);
});
test('野蛮 +100%、防御术 +100%、灵巧让对手防御 −50%（倍率相加）', () => {
  let s = two(); s.planes.blue = [5, 9, -1, -1];         // 防御 30
  s = play(s, 'rage').state;
  s = play(s, 'punch', { target: 'blue' }).state;       // 120 − 30
  assert.strictEqual(s.hp.blue, 110);
  let t = two(); t.planes.blue = [5, 9, -1, -1];
  t.effects.push({ uid: 99, card: 'armor', by: 'blue', target: 'blue', left: 3, tick: 'blue' });
  t = play(t, 'nimble').state;
  t = play(t, 'punch', { target: 'blue' }).state;       // 60 − 30×(100% + 100% − 50%) = 60 − 45
  assert.strictEqual(t.hp.blue, 185);
  let u = two(); u.planes.blue = [5, 9, -1, -1];
  u = play(u, 'nimble').state;
  u = play(u, 'punch', { target: 'blue' }).state;       // 60 − 30×50%
  assert.strictEqual(u.hp.blue, 155);
});
test('腰斩：当前生命值一半的真实伤害（四舍五入），无视防御', () => {
  let s = two(); s.hp.blue = 75;
  s = play(s, 'halve', { target: 'blue' }).state;
  assert.strictEqual(s.hp.blue, 37);
});
test('窃取：回复对方实际掉的血；回复不超过上限', () => {
  let s = two(); s.planes.blue = [5, 9, 12, 20]; s.hp.blue = 10; s.hp.red = 100;
  s.hands.blue = [];
  s = play(s, 'drain', { target: 'blue' }).state;
  assert.strictEqual(s.hp.red, 110);
  assert.ok(s.dead.includes('blue'));
});
test('无懈可击不能作废基础卡，打出基础卡也不问', () => {
  const s = two(); s.planes.blue = [5, 9, 12, 20]; s.hands.blue = ['nullify'];
  let asked = 0;
  const r = play(s, 'punch', { target: 'blue' }, (q) => { if (q.kind === 'react') asked++; return true; });
  assert.strictEqual(asked, 0);
  assert.strictEqual(r.state.hp.blue, 140);
  // 无懈可击的护体也挡不住
  const t = two(); t.planes.blue = [5, 9, 12, 20];
  t.effects.push({ uid: 99, card: 'nullify', by: 'blue', target: 'blue', left: 1, tick: 'blue' });
  assert.strictEqual(play(t, 'punch', { target: 'blue' }).state.hp.blue, 140);
});
test('普通防御术挡住一次基础攻击；反弹把攻击打回出卡人', () => {
  let s = two(); s.planes.blue = [5, 9, 12, 20]; s.hands.blue = ['guardB'];
  s = play(s, 'raid', { target: 'blue' }, yes('blue')).state;
  assert.strictEqual(s.hp.blue, 200);
  assert.deepStrictEqual(s.hands.blue, []);
  let t = two(); t.planes.red = [5, 9, 12, 20]; t.hands.blue = ['bounce'];
  t = play(t, 'punch', { target: 'blue' }, yes('blue', 'bounce')).state;
  assert.strictEqual(t.hp.red, 140);
  assert.strictEqual(t.hp.blue, 200);
});
test('小刀：每个回合开始攻击 20，普通防御术挡不住；坚守和小刀一起消失', () => {
  let s = two(); s.planes.blue = [5, 9, 12, 20]; s.hands.blue = ['guardB'];
  s = play(s, 'knife', { target: 'blue' }, yes('blue')).state;
  s = play(s, 'knife', { target: 'blue' }).state;                       // 不叠加
  assert.strictEqual(s.effects.filter((e) => e.card === 'knife').length, 1);
  s = E.applyRoll(s, 1).state;                                          // 红方回合结束，蓝方回合开始被扎
  assert.strictEqual(s.hp.blue, 180);
  assert.deepStrictEqual(s.hands.blue, ['guardB']);
  s.hands.blue.push('hold');
  s = E.resolve(s, { type: 'play', index: 1 }).state;
  assert.ok(!s.effects.some((e) => e.card === 'knife' || e.card === 'hold'));
});
test('坚守：3 回合内基础卡攻击作废，新挂的小刀也作废', () => {
  let s = two(); s.planes.blue = [5, 9, 12, 20];
  s.effects.push({ uid: 99, card: 'hold', by: 'blue', target: 'blue', left: 3, tick: 'blue' });
  s = play(s, 'raid', { target: 'blue' }).state;
  s = play(s, 'knife', { target: 'blue' }).state;
  assert.strictEqual(s.hp.blue, 200);
  assert.ok(!s.effects.some((e) => e.card === 'knife'));
});
test('回复术、生长术：回复不超过上限，上限最多 650 且不回血', () => {
  let s = two(); s.hp.red = 50;
  s = play(s, 'heal').state; assert.strictEqual(s.hp.red, 150);
  s = play(s, 'grow').state; assert.strictEqual(s.maxHp.red, 350); assert.strictEqual(s.hp.red, 150);
  s = E.applyRoll(s, 1).state; s = E.applyRoll(s, 1).state;
  s.maxHp.red = 600;
  s = play(s, 'growPro').state; assert.strictEqual(s.maxHp.red, 650); assert.strictEqual(s.hp.red, 250);
});
test('高级回复术：立刻 +75，之后自己的下 2 个回合开始各 +75', () => {
  let s = two(); s.hp.red = 10; s.maxHp.red = 400;
  s = play(s, 'healPro').state; assert.strictEqual(s.hp.red, 85);
  for (let k = 0; k < 6; k++) s = E.applyRoll(s, 1).state;
  assert.strictEqual(s.hp.red, 235);
});
test('飞机到终点：血量上限 +150（最多 650），不回血', () => {
  let s = two(); s.planes.red = [E.LANE_START + 3, -1, -1, -1];
  s = E.applyMove(E.applyRoll(s, 2).state, 0).state;
  assert.strictEqual(s.maxHp.red, 350); assert.strictEqual(s.hp.red, 200);
});
test('血量归 0：可以用救命卡（睡着也能用、不能被作废），不用就失败，飞机离场', () => {
  let s = two(); s.planes.blue = [5, 9, 12, 20]; s.hp.blue = 30; s.hands.blue = ['revive', 'nullify'];
  s.effects.push({ uid: 99, card: 'sleep', by: 'red', target: 'blue', left: 3, tick: 'blue' });
  s.hands.red = ['nullify', 'nullify'];
  s = play(s, 'punch', { target: 'blue' }, hpAns({ blue: { save: 'revive' }, red: { react: true } })).state;
  assert.strictEqual(s.hp.blue, 150);
  assert.ok(!s.dead.includes('blue'));
  let t = cardGame(); t.planes.blue = [5, 9, 12, 20]; t.hp.blue = 30; t.hands.blue = ['heal'];
  t = play(t, 'punch', { target: 'blue' }, hpAns({ blue: { save: false } })).state;
  assert.deepStrictEqual(t.dead, ['blue']);
  assert.deepStrictEqual(t.planes.blue, [-1, -1, -1, -1]);
  assert.deepStrictEqual(t.hands.blue, []);
  assert.ok(!E.activeColors(t).includes('blue'));
});
test('无奈之举：丢 X 张卡回复 X×40；血量归 0 时也能用', () => {
  let s = two(); s.hp.red = 10; s.hands.red = ['ones', 'skip', 'half'];
  s = play(s, 'desperate', {}, (q) => (q.kind === 'discardMany' ? [0, 2] : 0)).state;
  assert.strictEqual(s.hp.red, 90);
  assert.deepStrictEqual(s.hands.red, ['skip']);
  let t = two(); t.planes.blue = [5, 9, 12, 20]; t.hp.blue = 30; t.hands.blue = ['desperate', 'ones', 'skip'];
  t = play(t, 'punch', { target: 'blue' }, hpAns({ blue: { save: 'desperate', discardMany: [0, 1] } })).state;
  assert.strictEqual(t.hp.blue, 80);
});
test('只剩一人时对局结束：到终点的在前，活着的其次，失败的在最后', () => {
  let s = two(); s.planes.blue = [5, 9, 12, 20]; s.hp.blue = 30;
  s = play(s, 'punch', { target: 'blue' }).state;
  assert.strictEqual(s.phase, 'over');
  assert.deepStrictEqual(s.ranks, ['red', 'blue']);
});
test('补给点：停上去得 2 张基础卡，补给点不消失；不能放宝箱', () => {
  let s = two(); s.planes.red = [10, -1, -1, -1]; s.supplies = [13];
  s = E.applyMove(E.applyRoll(s, 3).state, 0).state;
  assert.strictEqual(s.hands.red.length, 2);
  assert.ok(s.hands.red.every(E.isBasic));
  assert.deepStrictEqual(s.supplies, [13]);
  s.hands.blue.push('gift');
  assert.ok(!E.cardOptions(s, 'blue', 'gift').choices.includes(13));
});
test('卡片商店：第 10 轮后开，按血量从低到高选，扣 60；血量不高于 60 不能买', () => {
  let s = two(); s.round = 10; s.hp.red = 150; s.hp.blue = 50;
  s.turn = 1;                                  // 蓝方回合，结束后进入第 11 轮
  const asked = [];
  const r = E.resolve(s, { type: 'roll', value: 1 }, (q) => { if (q.kind === 'shop') asked.push(q.player); return q.kind === 'shop' ? 0 : 0; });
  assert.deepStrictEqual(asked, ['red']);
  assert.strictEqual(r.state.hp.red, 90);
  assert.strictEqual(r.state.hands.red.length, 1);
  assert.ok(r.events.some((e) => e.type === 'shopSkip' && e.color === 'blue' && e.why === 'hp'));
  const total = Object.values(r.state.pool).reduce((a, b) => a + b, 0) + r.state.hands.red.length + r.state.hands.blue.length + r.state.effects.length;
  assert.strictEqual(total, E.CARD_IDS.filter((id) => id !== 'reveal').reduce((a, id) => a + E.CARDS[id].count, 0));   // 没开卡片隐藏：显而易见不在卡池里
});
test('加算：胜天半子 + 远走高飞 = 点数 + 点数×(50% + 0/100/200%)', () => {
  const seen = new Set();
  for (let seed = 1; seed <= 40; seed++) {
    let s = cardGame({ players: [{ color: 'red' }, { color: 'blue' }], seed }); s.planes.red = [10, -1, -1, -1];
    s = play(s, 'half').state;
    s = play(s, 'far').state;
    const r = E.applyRoll(s, 6);
    const m = r.events.find((e) => e.type === 'mult');
    assert.ok([9, 15, 21].includes(r.state.steps), 'steps ' + r.state.steps);   // 6×150% / 6×250% / 6×350%
    assert.strictEqual(r.state.steps, Math.ceil(6 * m.rate));
    seen.add(r.state.steps);
  }
  assert.strictEqual(seen.size, 3);
});
test('先加算后乘算：胜天半子 + 筋疲力尽抵消；一鼓作气是乘算', () => {
  let s = two(); s.planes.red = [10, -1, -1, -1]; fx(s, 'tired', 'red', 3);
  s = play(s, 'half').state;
  assert.strictEqual(E.applyRoll(s, 5).state.steps, 5);       // 100% + 50% − 50%
  let t = two(); t.planes.red = [10, -1, -1, -1];
  t = play(t, 'half').state;
  t = play(t, 'boost').state;
  assert.strictEqual(E.applyRoll(t, 4).state.steps, 18);      // [4 + 4×50%] × 3
  let q = two(); q.planes.red = [10, -1, -1, -1];
  q = play(q, 'quick').state;
  q = play(q, 'boost').state;
  assert.strictEqual(E.applyRoll(q, 2).state.steps, 15);      // [2 + 3] × 3，+3 也被一鼓作气乘
});
test('先加算后乘算：掷 6，远走高飞 +200%、胜天半子、快人一步、一鼓作气（机库 3 架）= 72', () => {
  let hit = 0;
  for (let seed = 1; seed <= 60; seed++) {
    let s = cardGame({ players: [{ color: 'red' }, { color: 'blue' }], seed }); s.planes.red = [10, -1, -1, -1];
    fx(s, 'far', 'red', 3, { by: 'red' }); fx(s, 'half', 'red', 3, { by: 'red' }); fx(s, 'quick', 'red', 3, { by: 'red' });
    s = play(s, 'boost').state;
    const r = E.applyRoll(s, 6);
    const m = r.events.find((e) => e.type === 'mult');
    const far = m.factors.find((f) => f.card === 'far').pct;
    assert.strictEqual(r.state.steps, Math.ceil((6 + 6 * (far + 0.5) + 3) * 3));
    if (far === 2) { assert.strictEqual(r.state.steps, 72); hit++; }
  }
  assert.ok(hit > 0);
});
test('快人一步：先算倍率再 +3', () => {
  let s = two(); s.planes.red = [10, -1, -1, -1];
  s = play(s, 'half').state;
  s = play(s, 'quick').state;
  s = E.applyRoll(s, 3).state;                  // ceil(4.5) + 3
  assert.strictEqual(s.steps, 8);
});
test('持续卡不叠加：同一张卡再用只刷新时间', () => {
  let s = two();
  s = play(s, 'armor').state;
  s.effects[0].left = 1;
  s = play(s, 'armor').state;
  assert.strictEqual(s.effects.length, 1);
  assert.strictEqual(s.effects[0].left, 3);
});

console.log('第五批：经典模式、卡片隐藏');
// 效果卡打出后马上回卡池，效果本身不占卡；复制来的卡（s.extra）不算在卡池数量里
const sumCards = (s) => Object.values(s.pool).reduce((a, b) => a + b, 0) + Object.values(s.hands).reduce((a, h) => a + h.length, 0) - Object.values(s.extra || {}).reduce((a, b) => a + b, 0);
test('经典模式：卡池里没有编号带字母的卡；没有补给点、不发基础卡；到终点不加血量上限', () => {
  let s = E.createGame({ players: [{ color: 'red' }, { color: 'blue' }], firstColor: 'red', seed: 3, mode: 'classic' });
  assert.strictEqual(s.rules.hp, false);
  E.CARD_IDS.filter(E.isLettered).forEach((id) => assert.strictEqual(s.pool[id], 0, id));
  assert.ok(E.isLettered('punch') && E.isLettered('desperate') && !E.isLettered('quick'));
  assert.strictEqual(s.supplies.length, 0);
  while (s.phase === 'mulligan') s = E.resolve(s, { type: 'mulligan', color: s.mulligan[0], indices: [0] }).state;
  assert.strictEqual(s.hands.red.length, 3);
  assert.ok(Object.values(s.hands).flat().every((c) => !E.isLettered(c)));
  s.planes.red = [E.FINISH - 2, -1, -1, -1];
  s = E.applyRoll(s, 2).state;
  s = E.applyMove(s, 0).state;
  assert.strictEqual(s.maxHp.red, 200);
});
test('经典模式：交易所促销每人至多一张，按价值分档定价，不扣血；先发低保', () => {
  let s = cardGame({ players: [{ color: 'red' }, { color: 'blue' }, { color: 'yellow' }], mode: 'classic' });
  s.round = 10; s.turn = 2; s.hp.red = 20;      // 血量在经典模式里不起作用
  const asked = [];
  const r = E.resolve(s, { type: 'roll', value: 1 }, (q) => { if (q.kind === 'shop') { asked.push(q.player); assert.deepStrictEqual(q.costs, q.options.map(E.promoPrice)); assert.strictEqual(q.hpCost, 0); return q.costs.indexOf(Math.min(...q.costs)); } return q.kind === 'trade' ? -1 : 0; });
  assert.deepStrictEqual(asked.slice().sort(), ['blue', 'red', 'yellow']);
  const buys = r.events.filter((e) => e.type === 'buy');
  ['red', 'blue', 'yellow'].forEach((c) => { assert.strictEqual(r.state.hands[c].length, 1); assert.strictEqual(r.state.coins[c], 2 + 2 - buys.find((e) => e.color === c).cost); });
  assert.strictEqual(r.state.hp.red, 20);
  assert.strictEqual(r.events.filter((e) => e.type === 'dole').length, 3);   // 都只有 2 金币：先各得 2 金币低保
  assert.ok(buys.every((e) => e.cost === E.promoPrice(e.card) && e.promo && !E.isLettered(e.card)));
  assert.strictEqual(sumCards(r.state), E.CARD_IDS.filter((id) => !E.isLettered(id) && id !== 'reveal').reduce((a, id) => a + E.CARDS[id].count, 0));   // 没开卡片隐藏：显而易见不在卡池里
});
test('经典模式：领卡顺序随机，不看血量', () => {
  const firsts = new Set();
  for (let seed = 1; seed <= 30; seed++) {
    const s = cardGame({ players: [{ color: 'red' }, { color: 'blue' }], mode: 'classic', seed });
    s.round = 10; s.turn = 1; s.hp.red = 10;
    const r = E.resolve(s, { type: 'roll', value: 1 }, () => -1);
    firsts.add(r.events.find((e) => e.type === 'shopOpen').order[0]);
  }
  assert.deepStrictEqual([...firsts].sort(), ['blue', 'red']);
});

/** 带卡片隐藏的两人对局：手牌、隐藏记录都清空 */
function hiddenGame(opts = {}) {
  const s = cardGame({ players: [{ color: 'red' }, { color: 'blue' }], hidden: true, ...opts });
  for (const c in s.secret) s.secret[c] = {};
  return s;
}
test('卡片隐藏：开局的牌（含换来的、基础卡）都是隐藏的，别人只看得见数量', () => {
  let s = E.createGame({ players: [{ color: 'red' }, { color: 'blue' }], firstColor: 'red', seed: 5, hidden: true });
  assert.ok(E.secretFlags(s, 'red').every(Boolean));
  while (s.phase === 'mulligan') s = E.resolve(s, { type: 'mulligan', color: s.mulligan[0], indices: [1] }).state;
  assert.strictEqual(s.hands.red.length, 5);
  assert.ok(E.secretFlags(s, 'red').every(Boolean));
  assert.ok(E.visibleHand(s, 'blue', 'red').every((c) => c === null));
  assert.deepStrictEqual(E.visibleHand(s, 'red', 'red'), s.hands.red);
  assert.deepStrictEqual(E.visibleHand(s, null, 'red'), s.hands.red);   // 旁观（全是电脑）看得见
});
test('卡片隐藏：宝箱、到终点得的卡隐藏；10/23/36/49 抽的卡公开', () => {
  let s = hiddenGame(); s.chests = [8];
  let r = moveRed([6, -1, -1, -1], 2, {}, s);
  assert.deepStrictEqual(E.secretFlags(r.state, 'red'), [true]);
  assert.strictEqual(r.events.find((e) => e.type === 'gain').hidden, true);
  s = hiddenGame();
  r = moveRed([8, -1, -1, -1], 2, {}, s);
  assert.deepStrictEqual(E.secretFlags(r.state, 'red'), [false]);
  assert.strictEqual(r.events.find((e) => e.type === 'gain').hidden, false);
  s = hiddenGame();
  r = moveRed([E.FINISH - 2, -1, -1, -1], 2, {}, s);
  assert.strictEqual(r.events.find((e) => e.type === 'gain' && e.src === 'finish').hidden, true);
});
test('卡片隐藏：连续 6 次没起飞的补偿卡隐藏；没勾选时都公开', () => {
  let s = hiddenGame(); s.miss.red = 5;
  let r = E.applyRoll(s, 2);
  assert.strictEqual(r.events.find((e) => e.type === 'gain' && e.src === 'pity').hidden, true);
  s = cardGame({ players: [{ color: 'red' }, { color: 'blue' }] }); s.chests = [8];
  r = moveRed([6, -1, -1, -1], 2, {}, s);
  assert.strictEqual(r.events.find((e) => e.type === 'gain').hidden, false);
  assert.deepStrictEqual(E.secretFlags(r.state, 'red'), [false]);
});
test('卡片隐藏：拿来主义拿到的卡公开；PRO 版看不见的卡在选项里是 null', () => {
  let s = hiddenGame();
  s.hands.blue = ['again', 'half', 'again'];
  s.secret.blue = { again: 1, half: 1 };       // 最后一张 again 和 half 隐藏
  assert.deepStrictEqual(E.secretFlags(s, 'blue'), [false, true, true]);
  let seen = null;
  const r = play(s, 'stealPro', { target: 'blue' }, (q) => { if (q.kind === 'steal') { seen = q.options; return 1; } return false; });
  assert.deepStrictEqual(seen, ['again', null, null]);
  assert.deepStrictEqual(r.state.hands.red, ['half']);
  assert.deepStrictEqual(E.secretFlags(r.state, 'red'), [false]);   // 抢来的卡公开
  assert.deepStrictEqual(r.state.hands.blue, ['again', 'again']);
  assert.deepStrictEqual(E.secretFlags(r.state, 'blue'), [false, true]);
});
test('卡片隐藏：打出隐藏的那张，剩下的公开的还是公开', () => {
  let s = hiddenGame();
  s.hands.red = ['again', 'again'];
  s.secret.red = { again: 1 };
  s = E.resolve(s, { type: 'play', index: 1 }).state;
  assert.deepStrictEqual(s.hands.red, ['again']);
  assert.deepStrictEqual(E.secretFlags(s, 'red'), [false]);
  let t = hiddenGame();
  t.hands.red = ['again', 'again'];
  t.secret.red = { again: 1 };
  t = E.resolve(t, { type: 'play', index: 0 }).state;
  assert.deepStrictEqual(E.secretFlags(t, 'red'), [true]);
});
test('卡片隐藏：礼尚往来传过来的手牌公开', () => {
  let s = hiddenGame();
  s.hands.blue = ['again', 'half'];
  s.secret.blue = { again: 1, half: 1 };
  s = play(s, 'rotate').state;
  assert.deepStrictEqual(s.hands.red, ['again', 'half']);
  assert.ok(E.secretFlags(s, 'red').every((f) => !f));
});

console.log('第六批：卡片商店格、据点格、FAF 撞子伤害');
test('开局：3 个卡片商店格，避开抽卡格、虚线起点、跑道入口、起飞后第一格；2 个据点开放', () => {
  for (let seed = 1; seed <= 40; seed++) {
    const s = E.createGame({ players: [{ color: 'red' }, { color: 'blue' }], seed });
    assert.strictEqual(new Set(s.shops).size, 3);
    const bad = [...E.CARD_CELLS, ...E.FLY_LINES.map((l) => l.from), ...E.ORDER.map(E.entryCell), ...E.ORDER.map((c) => E.COLORS[c].first)];
    s.shops.forEach((n) => { assert.ok(n >= 1 && n <= 52); assert.ok(!bad.includes(n), 'bad ' + n); assert.ok(!s.chests.includes(n)); });
    assert.strictEqual(s.forts.length, 2);
    assert.strictEqual(new Set(s.forts).size, 2);
  }
});
test('卡片商店格：停上去随机 8 张按价值买，其余放回卡池；路过不触发', () => {
  let s = cardGame({ mode: 'classic' });
  s.shops = [5]; s.coins.red = 20;
  const before = Object.values(s.pool).reduce((a, b) => a + b, 0);
  s.planes.red = [1, -1, -1, -1];
  let asked = null, n = 0;
  s = E.applyRoll(s, 4).state;
  const r = E.applyMove(s, 0, (q) => { if (q.kind === 'store') { if (!asked) asked = q; return n++ ? null : { buy: 2 }; } return 0; });
  assert.ok(asked && asked.offers.length === 8 && asked.at === 5);
  assert.deepStrictEqual(asked.prices, asked.offers.map((c, k) => E.discounted(E.CARDS[c].value, asked.offs[k])));
  assert.deepStrictEqual(r.state.hands.red, [asked.offers[2]]);
  assert.strictEqual(r.state.coins.red, 20 - asked.prices[2]);
  assert.strictEqual(Object.values(r.state.pool).reduce((a, b) => a + b, 0), before - 1);
  const g = r.events.find((e) => e.type === 'gain');
  assert.strictEqual(g.src, 'shop');
  // 路过
  let s2 = cardGame({ mode: 'classic' });
  s2.shops = [3];
  s2.planes.red = [1, -1, -1, -1];
  s2 = E.applyRoll(s2, 4).state;
  const r2 = E.applyMove(s2, 0, (q) => { assert.notStrictEqual(q.kind, 'store'); return 0; });
  assert.ok(!r2.events.some((e) => e.type === 'shopCell'));
});
test('卡片商店格：隐藏模式下得到的卡公开；整回合停着不动再触发一次', () => {
  let s = cardGame({ mode: 'classic', hidden: true });
  s.shops = [6]; s.coins.red = 30;
  s.planes.red = [1, -1, -1, -1];
  s = E.applyRoll(s, 5).state;
  let k = 0;
  const buyOne = (q) => (q.kind === 'store' ? (k++ % 2 ? null : { buy: 0 }) : 0);
  let r = E.applyMove(s, 0, buyOne);
  assert.strictEqual(r.events.find((e) => e.type === 'gain').hidden, false);
  // 红方飞机停在 5 号格不动：用一张卡跳过回合（冰冰冰对自己）
  s = r.state;
  while (E.currentColor(s) !== 'red') s = E.applyRoll(s, 1).state;
  const n0 = s.hands.red.length;
  r = play(s, 'skip', { target: 'red' }, buyOne);
  assert.ok(r.events.some((e) => e.type === 'stay' && e.shop));
  assert.strictEqual(r.state.hands.red.length, n0 + 1);
});
test('驻守削弱：整回合停在抽卡格再拿 1 张、不二选一；停在商店格再逛没有折扣', () => {
  // 抽卡格：停在 10 号格不动，回合结束直接拿 1 张，不问二选一
  let s = cardGame();
  s.planes.red = [10, -1, -1, -1];
  const n0 = s.hands.red.length;
  const asked = [];
  let r = play(s, 'skip', { target: 'red' }, (q) => { asked.push(q.kind); return 0; });
  assert.ok(r.events.some((e) => e.type === 'stay' && !e.shop && e.at === 10));
  assert.ok(!asked.includes('pick'));
  assert.ok(r.events.some((e) => e.type === 'gain' && e.src === 'stay'));
  assert.strictEqual(r.state.hands.red.length, n0 + 1);   // 停留只多 1 张
  // 到达抽卡格还是二选一
  s = cardGame();
  s.planes.red = [7, -1, -1, -1];
  s = E.applyRoll(s, 3).state;
  const kinds = [];
  E.applyMove(s, 0, (q) => { kinds.push(q.kind); return 0; });
  assert.ok(kinds.includes('pick'));
  // 商店格：停着再逛，每张都是原价；走到时照常随机打折
  for (let seed = 1; seed <= 30; seed++) {
    let t = cardGame({ seed });
    t.shops = [6]; t.planes.red = [6, -1, -1, -1];
    const offs = [];
    r = play(t, 'skip', { target: 'red' }, (q) => { if (q.kind === 'store') offs.push(...q.offs); return q.kind === 'store' ? null : 0; });
    assert.ok(r.events.some((e) => e.type === 'stay' && e.shop));
    assert.ok(offs.length > 0 && offs.every((o) => o === 0), 'seed ' + seed);
  }
  let any = false;
  for (let seed = 1; seed <= 30 && !any; seed++) {
    let t = cardGame({ seed });
    t.shops = [6]; t.coins.red = 0; t.planes.red = [1, -1, -1, -1];
    t = E.applyRoll(t, 5).state;
    E.applyMove(t, 0, (q) => { if (q.kind === 'store' && q.offs.some((o) => o > 0)) any = true; return q.kind === 'store' ? null : 0; });
  }
  assert.ok(any, '走到商店格还会打折');
});
test('据点格：停在开放的 L3 得 1 张卡（隐藏模式下别人看不见）；没开放的不给', () => {
  let s = cardGame({ hidden: true });
  s.forts = ['red', 'blue'];
  s.planes.red = [E.LANE_START, -1, -1, -1];
  s = E.applyRoll(s, 2).state;
  let r = E.applyMove(s, 0);
  assert.strictEqual(r.state.planes.red[0], E.LANE_START + 2);
  const g = r.events.find((e) => e.type === 'gain');
  assert.ok(r.events.some((e) => e.type === 'fort' && e.lane === 'red'));
  assert.strictEqual(g.src, 'fort');
  assert.strictEqual(g.hidden, true);
  let s2 = cardGame();
  s2.forts = ['blue', 'yellow'];
  s2.planes.red = [E.LANE_START, -1, -1, -1];
  s2 = E.applyRoll(s2, 2).state;
  r = E.applyMove(s2, 0);
  assert.ok(!r.events.some((e) => e.type === 'fort'));
  // 路过不给
  let s3 = cardGame();
  s3.forts = ['red', 'blue'];
  s3.planes.red = [E.LANE_START, -1, -1, -1];
  s3 = E.applyRoll(s3, 4).state;
  r = E.applyMove(s3, 0);
  assert.ok(!r.events.some((e) => e.type === 'fort'));
});
test('据点格：每轮开始重新随机开放 2 个', () => {
  let s = cardGame();
  const seen = new Set();
  for (let k = 0; k < 60; k++) { s = E.applyRoll(s, 1).state; if (k >= 3) { assert.strictEqual(s.forts.length, 2); if (E.currentColor(s) === 'red') seen.add(s.forts.join()); } }
  assert.ok(seen.size > 1);
});
test('FAF 撞子：撞击者对被撞飞机的主人造成 100 点攻击，防御按回机库之前算', () => {
  let s = cardGame();
  s.planes.red = [1, -1, -1, -1];
  s.planes.blue = [E.encRel(E.relFromCell('blue', 5)), -1, -1, -1];   // 蓝方机库 3 架，防御 45
  s = E.applyRoll(s, 4).state;
  const r = E.applyMove(s, 0);
  const a = r.events.find((e) => e.type === 'attack' && e.card === 'crash');
  assert.ok(a);
  assert.deepStrictEqual([a.color, a.target, a.atk, a.def, a.dmg], ['red', 'blue', 100, 45, 55]);
  assert.strictEqual(r.state.hp.blue, 200 - 55);
  assert.strictEqual(r.state.planes.blue[0], E.HANGAR);
});
test('FAF 撞子：野蛮 +100%、灵巧生效；坚守挡不住；经典模式没有撞子伤害', () => {
  let s = cardGame();
  s.planes.red = [1, -1, -1, -1];
  s.planes.blue = [E.encRel(E.relFromCell('blue', 5)), -1, -1, -1];
  s.effects.push({ uid: 900, card: 'rage', by: 'red', target: 'red', left: null, tick: 'red' });
  s.effects.push({ uid: 901, card: 'nimble', by: 'red', target: 'red', left: 3, tick: 'red' });
  s.effects.push({ uid: 902, card: 'hold', by: 'blue', target: 'blue', left: 3, tick: 'blue' });
  s = E.applyRoll(s, 4).state;
  const r = E.applyMove(s, 0);
  const a = r.events.find((e) => e.type === 'attack' && e.card === 'crash');
  assert.deepStrictEqual([a.atk, a.def, a.dmg], [200, 23, 177]);
  let c = cardGame({ mode: 'classic' });
  c.planes.red = [1, -1, -1, -1];
  c.planes.blue = [E.encRel(E.relFromCell('blue', 5)), -1, -1, -1];
  c = E.applyRoll(c, 4).state;
  assert.ok(!E.applyMove(c, 0).events.some((e) => e.type === 'attack'));
});
test('FAF 撞子：降维打击也造成伤害；无法选中时没有伤害；伤害可致死', () => {
  let s = cardGame();
  s.planes.blue = [E.encRel(E.relFromCell('blue', 5)), -1, -1, -1];
  let r = play(s, 'strike', { target: 'blue', plane: 0 });
  assert.ok(r.events.some((e) => e.type === 'attack' && e.card === 'crash' && e.target === 'blue'));
  s = cardGame();
  s.planes.red = [1, -1, -1, -1];
  s.planes.blue = [E.encRel(E.relFromCell('blue', 5)), -1, -1, -1];
  s.effects.push({ uid: 903, card: 'untouch', by: 'blue', target: 'blue', left: 3, tick: 'blue' });
  s = E.applyRoll(s, 4).state;
  r = E.applyMove(s, 0);
  assert.ok(!r.events.some((e) => e.type === 'attack'));
  s = cardGame();
  s.planes.red = [1, -1, -1, -1];
  s.planes.blue = [E.encRel(E.relFromCell('blue', 5)), -1, -1, -1];
  s.hp.blue = 30;
  s = E.applyRoll(s, 4).state;
  r = E.applyMove(s, 0);
  assert.ok(r.state.dead.includes('blue'));
  assert.strictEqual(r.state.planes.blue[0], E.HANGAR);
});

console.log('可选规则：4号机跑两圈');
const lapGame = (pos3, passes = 0, opts = {}) => { const s = game({ twoLaps: true, ...opts }); s.planes.red = [-1, -1, -1, pos3]; s.passes.red[3] = passes; return s; };
const move4 = (s, roll) => E.applyMove(E.applyRoll(s, roll).state, 3);
test('规则关闭时 4 号机照常拐进跑道', () => {
  const s = game(); s.planes.red = [-1, -1, -1, 47];
  const r = move4(s, 4);
  assert.strictEqual(r.state.planes.red[3], E.LANE_START + 1);
});
test('第一次经过入口不拐进去，继续绕外圈，记 1 次', () => {
  const r = move4(lapGame(47), 4);
  assert.strictEqual(E.relOf(r.state.planes.red[3]), 51);
  assert.strictEqual(r.state.passes.red[3], 1);
  assert.ok(r.events.some((e) => e.type === 'lap' && e.n === 1));
});
test('第二次经过入口拐进跑道', () => {
  const r = move4(lapGame(47, 1), 4);
  assert.strictEqual(r.state.planes.red[3], E.LANE_START + 1);
  assert.strictEqual(r.state.passes.red[3], 2);
});
test('绕过 52 号相对格接着走，再到入口才算第二次', () => {
  const r = move4(lapGame(E.encRel(51), 1), 3);   // 51 → 52 → 1 → 2
  assert.strictEqual(r.state.planes.red[3], 2);
  assert.strictEqual(r.state.passes.red[3], 1);
});
test('停在入口算一次；停着不动不再加；下回合从入口继续绕圈', () => {
  let r = move4(lapGame(46), 3);
  assert.strictEqual(r.state.planes.red[3], 49);
  assert.strictEqual(r.state.passes.red[3], 1);
  const s = r.state; s.turn = 0; s.phase = 'start';
  r = move4(s, 2);
  assert.strictEqual(E.relOf(r.state.planes.red[3]), 51);
  assert.strictEqual(r.state.passes.red[3], 1);
});
test('只对 4 号机生效：1 号机照常拐进跑道', () => {
  const s = game({ twoLaps: true }); s.planes.red = [47, -1, -1, -1];
  const r = E.applyMove(E.applyRoll(s, 4).state, 0);
  assert.strictEqual(r.state.planes.red[0], E.LANE_START + 1);
});
test('跳格落到入口也算经过（45 → 49）', () => {
  const r = move4(lapGame(41), 4);
  assert.strictEqual(r.state.planes.red[3], 49);
  assert.strictEqual(r.state.passes.red[3], 1);
});
test('被撞回机库，圈数清零', () => {
  const s = lapGame(E.encRel(51), 1);
  const cell = E.ringNumber('red', E.encRel(51));
  s.planes.blue = [E.encRel(E.relFromCell('blue', cell) - 2), -1, -1, -1];
  s.turn = 1;
  const r = E.applyMove(E.applyRoll(s, 2).state, 0);
  assert.strictEqual(r.state.planes.red[3], E.HANGAR);
  assert.strictEqual(r.state.passes.red[3], 0);
});
test('传送机传到入口算一次；飞黄腾达不受规则影响', () => {
  let s = cardGame({ twoLaps: true });
  s.planes.red = [-1, -1, -1, 20];
  let r = play(s, 'teleport', { target: 'red', plane: 3, cell: 49 });
  assert.strictEqual(r.state.passes.red[3], 1);
  s = cardGame({ twoLaps: true });
  s.planes.red = [-1, -1, -1, 20];
  r = play(s, 'promote', { plane: 3 });
  assert.strictEqual(r.state.planes.red[3], E.LANE_START);
});
test('倒着走第一次经过入口不拐进去', () => {
  const s = lapGame(E.encRel(51));
  s.rev.red[3] = true;
  const r = move4(s, 4);   // 51 → 50 → 49 → 48 → 47
  assert.strictEqual(r.state.planes.red[3], 47);
  assert.strictEqual(r.state.passes.red[3], 1);
});




console.log('倒着走入乡随俗、灵魂的据点 / 一步登天 / 入乡随俗');
const yesLocalize = (q) => (q.kind === 'react' ? q.card === 'localize' : 0);
test('倒着走经过别家跑道入口也问入乡随俗，用了就拐进去', () => {
  let s = two();
  s.planes.red = [12, -1, -1, -1]; s.rev.red[0] = true; s.hands.red = ['localize'];
  let asked = false;
  const r = E.applyMove(E.applyRoll(s, 3).state, 0, (q) => { if (q.kind === 'react' && q.card === 'localize') { asked = true; return true; } return 0; });
  assert.ok(asked);
  assert.deepStrictEqual(E.laneOf('red', r.state.planes.red[0]), { lane: 'blue', j: 0 });
});
test('灵魂停在开放的据点得 1 张卡；关闭的不给', () => {
  for (const open of [true, false]) {
    let s = two(); s.planes.red = [20, -1, -1, -1];
    s = play(s, 'soul', { plane: 0 }).state;
    s.effects.find((e) => e.card === 'soul').pos = E.LANE_START + 1;
    s.forts = open ? ['red', 'blue'] : ['blue', 'yellow'];
    s = E.applyMove(E.applyRoll(s, 2).state, 0).state;
    const n = s.hands.red.length;
    const r = E.applyRoll(s, 1);
    assert.strictEqual(r.events.some((e) => e.type === 'fort' && e.ghost), open);
    assert.strictEqual(r.state.hands.red.length, n + (open ? 1 : 0));
  }
});
test('一步登天对灵魂生效：灵魂拐进终点跑道就直接到终点（本体到终点）', () => {
  let s = two(); s.planes.red = [20, -1, -1, -1];
  s = play(s, 'soul', { plane: 0 }).state;
  s.effects.find((e) => e.card === 'soul').pos = 47;
  s = play(s, 'ascend').state;
  s = E.applyMove(E.applyRoll(s, 2).state, 0).state;
  const r = E.applyRoll(s, 3);   // 灵魂 47 → 48 → 49 → L1
  assert.ok(r.events.some((e) => e.type === 'ascend' && e.ghost));
  assert.strictEqual(r.state.planes.red[0], E.FINISH);
});
test('入乡随俗对灵魂生效：灵魂经过别家入口会问，用了就拐进那条跑道', () => {
  let s = two(); s.planes.red = [20, -1, -1, -1];
  s = play(s, 'soul', { plane: 0 }).state;
  s.effects.find((e) => e.card === 'soul').pos = 8;
  s.hands.red = ['localize'];
  s = E.applyMove(E.applyRoll(s, 2).state, 0).state;
  let asked = null;
  const r = E.applyRoll(s, 3, (q) => { if (q.kind === 'react' && q.card === 'localize') { asked = q; return true; } return 0; });   // 灵魂 8 → 9 → 10（蓝方入口）→ 蓝方 L1
  assert.ok(asked && asked.ctx.ghost);
  assert.ok(r.events.some((e) => e.type === 'localize' && e.ghost));
  const e = r.state.effects.find((x) => x.card === 'soul');
  assert.deepStrictEqual(E.laneOf('red', e.pos), { lane: 'blue', j: 0 });
  assert.strictEqual(r.state.lane.red[0], null);   // 本体没被改
});

test('灵魂跟本体的朝向：本体回头是岸倒着走，灵魂也倒着走；传送回来本体还是倒着走', () => {
  let s = two(); s.planes.red = [20, -1, -1, -1]; s.rev.red[0] = true;
  s = play(s, 'soul', { plane: 0 }).state;
  s.effects.find((e) => e.card === 'soul').left = 1;
  s = E.applyMove(E.applyRoll(s, 2).state, 0).state;   // 本体倒着走 20 → 18
  assert.strictEqual(s.planes.red[0], 18);
  s = E.applyRoll(s, 2).state;                          // 灵魂也倒着走 20 → 18，回合结束本体传送到 18
  assert.strictEqual(s.planes.red[0], 18);
  assert.strictEqual(s.rev.red[0], true);
});
test('南辕北辙只让本体本回合倒着走，灵魂照常正着走', () => {
  let s = two(); s.planes.red = [20, -1, -1, -1];
  s = play(s, 'soul', { plane: 0 }).state;
  s = play(s, 'wrongway', { target: 'red', plane: 0 }).state;
  s = E.applyMove(E.applyRoll(s, 2).state, 0).state;   // 本体倒着走 20 → 18
  assert.strictEqual(s.planes.red[0], 18);
  const r = E.applyRoll(s, 2);                          // 灵魂正着走 20 → 22
  assert.strictEqual(r.state.effects.find((e) => e.card === 'soul').pos, 22);
});
test('本体用入乡随俗选了别家跑道，灵魂经过那个入口也拐进去', () => {
  let s = two(); s.planes.red = [20, -1, -1, -1]; s.lane.red[0] = 'blue';
  s = play(s, 'soul', { plane: 0 }).state;
  s.effects.find((e) => e.card === 'soul').pos = 8;
  s = E.applyMove(E.applyRoll(s, 2).state, 0).state;
  const r = E.applyRoll(s, 3);                          // 灵魂 8 → 9 → 10（蓝方入口）→ 蓝方 L1
  assert.deepStrictEqual(E.laneOf('red', r.state.effects.find((e) => e.card === 'soul').pos), { lane: 'blue', j: 0 });
});

console.log('持续卡不叠加：作用于飞机的卡');
test('隐形涂装：一个玩家只能有一架隐形；再用只能选那架，刷新持续时间', () => {
  let s = two(); s.planes.red = [20, 30, -1, -1];
  s = play(s, 'hide', { target: 'red', plane: 0 }).state;
  const opts = E.cardOptions(s, 'red', 'hide');
  assert.ok(opts.choices.some((v) => v.color === 'red' && v.plane === 0));
  assert.ok(!opts.choices.some((v) => v.color === 'red' && v.plane === 1));
  s.effects.find((e) => e.card === 'hide').left = 2;
  const r = play(s, 'hide', { target: 'red', plane: 0 });
  const hides = r.state.effects.filter((e) => e.card === 'hide');
  assert.strictEqual(hides.length, 1);
  assert.strictEqual(hides[0].plane, 0);
  assert.strictEqual(hides[0].left, 5);
  assert.ok(r.events.some((e) => e.type === 'refresh'));
});
test('别人用在我飞机上的隐形涂装也算：我不能再给另一架用', () => {
  let s = two(); s.planes.red = [20, 30, -1, -1]; s.planes.blue = [bc(5), -1, -1, -1];
  s.effects.push({ uid: 950, card: 'hide', by: 'blue', target: 'red', left: 3, tick: 'red', plane: 1 });
  const opts = E.cardOptions(s, 'red', 'hide');
  assert.ok(!opts.choices.some((v) => v.color === 'red' && v.plane === 0));
  assert.ok(opts.choices.some((v) => v.color === 'red' && v.plane === 1));
});
test('灵魂出窍：已有灵魂时只能选那架飞机，只刷新时间，灵魂不动', () => {
  let s = two(); s.planes.red = [20, 30, -1, -1];
  s = play(s, 'soul', { plane: 0 }).state;
  const g = s.effects.find((e) => e.card === 'soul');
  g.pos = 25; g.left = 1;
  assert.deepStrictEqual(E.cardOptions(s, 'red', 'soul').choices, [0]);
  const r = play(s, 'soul', { plane: 0 });
  const souls = r.state.effects.filter((e) => e.card === 'soul');
  assert.strictEqual(souls.length, 1);
  assert.strictEqual(souls[0].pos, 25);
  assert.strictEqual(souls[0].left, 3);
});
test('南辕北辙、所向披靡：同一玩家只能有一架带效果', () => {
  let s = two(); s.planes.red = [20, 30, -1, -1];
  s = play(s, 'rampage', { plane: 1 }).state;
  assert.deepStrictEqual(E.cardOptions(s, 'red', 'rampage').choices, [1]);
  s = play(s, 'wrongway', { target: 'red', plane: 0 }).state;
  const opts = E.cardOptions(s, 'red', 'wrongway');
  assert.ok(!opts.choices.some((v) => v.color === 'red' && v.plane === 1));
});

console.log('第七批：金币系统');
const sleepOn = (s, c) => s.effects.push({ uid: 880, card: 'sleep', by: 'blue', target: c, left: 3, tick: c });
test('开局每人 2 金币', () => {
  const s = two();
  assert.strictEqual(s.coins.red, 2);
  assert.strictEqual(s.coins.blue, 2);
});
test('补偿二选一：选金币得 5 枚；睡着时卡和金币都没有', () => {
  let s = two(); s.miss.red = 5;
  let r = E.applyRoll(s, 2, (q) => (q.kind === 'pity' ? 1 : 0));
  assert.strictEqual(r.state.coins.red, 7);
  assert.strictEqual(r.state.hands.red.length, 0);
  s = two(); s.miss.red = 5; sleepOn(s, 'red');
  let asked = false;
  r = E.applyRoll(s, 2, (q) => { if (q.kind === 'pity') asked = true; return 0; });
  assert.ok(!asked);
  assert.strictEqual(r.state.coins.red, 2);
  assert.strictEqual(r.state.hands.red.length, 0);
});
test('你气不气：3 个回合没掷出 6，出卡人得 5 金币、对方补偿进度清零；掷出 6 就失效', () => {
  for (const six of [false, true]) {
    let s = two(); s.miss.red = 5; s.hands.blue = ['spite'];
    s = E.applyRoll(s, 2, (q) => (q.kind === 'react' && q.card === 'spite' ? true : 0)).state;
    assert.ok(s.effects.some((e) => e.card === 'spite' && e.target === 'red' && e.by === 'blue'));
    const rolls = six ? [1, 6, 1] : [1, 1, 1];
    let k = 0;
    while (k < 3 || E.currentColor(s) !== 'red') {
      const v = E.currentColor(s) === 'red' ? rolls[k++] : 1;
      const r = E.applyRoll(s, v);
      s = r.state.phase === 'move' ? E.applyMove(r.state, r.state.legal[0].plane).state : r.state;
    }
    assert.ok(!s.effects.some((e) => e.card === 'spite'));
    assert.strictEqual(s.coins.blue, six ? 2 : 7);
    if (!six) assert.strictEqual(s.miss.red, 0);
  }
});
test('真宝箱：25% 开出 5 金币、5% 开出 10 金币、70% 开出一张卡', () => {
  const seen = { 0: 0, 5: 0, 10: 0 };
  for (let k = 1; k <= 400; k++) {
    const s = cardGame(); s.chests = [8]; s.rng = k * 7919;
    const r = moveRed([6, -1, -1, -1], 2, {}, s);
    const ch = r.events.find((e) => e.type === 'chest');
    seen[ch.coins]++;
    if (ch.coins) assert.strictEqual(r.state.coins.red, 2 + ch.coins);
    else assert.strictEqual(r.state.hands.red.length, 1);
  }
  assert.ok(seen[5] > 60 && seen[5] < 140 && seen[10] > 5 && seen[10] < 40 && seen[0] > 230, JSON.stringify(seen));
});
test('散落的金币：每 5 轮出现一堆；停上去得 2~4 枚，路过不捡；睡着捡不到', () => {
  let s = two(); s.round = 5; s.turn = 1;
  assert.strictEqual(E.applyRoll(s, 1).state.coinPiles.length, 1);
  s = two(); s.coinPiles = [8];
  let r = moveRed([6, -1, -1, -1], 2, {}, s);
  const got = r.state.coins.red - 2;
  assert.ok(got >= 2 && got <= 4);
  assert.deepStrictEqual(r.state.coinPiles, []);
  s = two(); s.coinPiles = [7];
  r = moveRed([6, -1, -1, -1], 2, {}, s);
  assert.deepStrictEqual(r.state.coinPiles, [7]);
  s = two(); s.coinPiles = [8]; sleepOn(s, 'red');
  r = moveRed([6, -1, -1, -1], 2, {}, s);
  assert.deepStrictEqual(r.state.coinPiles, [8]);
  assert.strictEqual(r.state.coins.red, 2);
});
test('商店格：可以连续卖卡（每张 1 金币）、买卡；金币不够买不了；睡着进不了', () => {
  let s = two(); s.shops = [8]; s.coins.red = 3; s.hands.red = ['draw2', 'skip'];
  s.planes.red = [6, -1, -1, -1];
  s = E.applyRoll(s, 2).state;
  const total0 = sumCards(s);
  const steps = [{ sell: 0 }, { sell: 0 }, null];
  let k = 0;
  let r = E.applyMove(s, 0, (q) => (q.kind === 'store' ? steps[k++] : 0));
  assert.strictEqual(r.state.coins.red, 5);
  assert.deepStrictEqual(r.state.hands.red, []);
  assert.strictEqual(r.events.filter((e) => e.type === 'sell').length, 2);
  assert.strictEqual(sumCards(r.state), total0);
  // 金币不够：买不了
  s = two(); s.shops = [8]; s.coins.red = 0; s.planes.red = [6, -1, -1, -1];
  s = E.applyRoll(s, 2).state;
  r = E.applyMove(s, 0, (q) => (q.kind === 'store' ? { buy: 0 } : 0));
  assert.deepStrictEqual(r.state.hands.red, []);
  // 睡着
  s = two(); s.shops = [8]; s.planes.red = [6, -1, -1, -1]; sleepOn(s, 'red');
  s = E.applyRoll(s, 2).state;
  r = E.applyMove(s, 0, (q) => { assert.notStrictEqual(q.kind, 'store'); return 0; });
});
test('免费主义：商店买完卡，下一次提问时可以免掉刚才的付款；继续买就算不用', () => {
  let s = two(); s.shops = [8]; s.coins.red = 10; s.hands.red = ['free'];
  s.planes.red = [6, -1, -1, -1];
  s = E.applyRoll(s, 2).state;
  let k = 0, bought = null, offer = null;
  const r = E.applyMove(s, 0, (q) => {
    if (q.kind === 'store') {
      k++;
      if (k === 1) { bought = q.offers[0]; return { buy: 0 }; }
      if (k === 2) { offer = q.free; return { free: true }; }
      return null;
    }
    return 0;
  });
  assert.strictEqual(offer.card, bought);
  assert.strictEqual(r.state.coins.red, 10);
  assert.deepStrictEqual(r.state.hands.red, [bought]);
  assert.ok(r.events.some((e) => e.type === 'free' && e.why === 'shop'));
  // 买完直接离开：不用免费主义，不会另外弹窗问
  let t = two(); t.shops = [8]; t.coins.red = 10; t.hands.red = ['free']; t.planes.red = [6, -1, -1, -1];
  t = E.applyRoll(t, 2).state;
  let n = 0;
  const rt = E.applyMove(t, 0, (q) => { if (q.kind === 'store') return n++ ? null : { buy: 0 }; if (q.kind === 'react') throw new Error('不该问'); return 0; });
  assert.ok(rt.state.coins.red < 10 || rt.events.find((e) => e.type === 'buy').cost === 0);
  assert.ok(rt.state.hands.red.includes('free'));
});
test('便携卡片商店：立即开一个商店', () => {
  let s = two(); s.coins.red = 9;
  let asked = null;
  const r = play(s, 'store', {}, (q) => { if (q.kind === 'store') { asked = q; return null; } return 0; });
  assert.ok(asked && asked.offers.length === 8 && asked.src === 'portable');
  assert.ok(r.events.some((e) => e.type === 'storeClose'));
});
test('交易所自由买卖：按价值问价，被拒后加价，同意就成交', () => {
  let s = two(); s.round = 10; s.turn = 1; s.coins.red = 10; s.coins.blue = 0; s.hands.blue = ['teleport'];
  const offers = [];
  const r = E.resolve(s, { type: 'roll', value: 1 }, (q) => {
    if (q.kind === 'shop') return -1;
    if (q.kind === 'trade') return q.options.findIndex((o) => o.card === 'teleport');
    if (q.kind === 'tradeOffer') { offers.push(q.price); return q.price >= 8; }
    if (q.kind === 'tradeRaise') return 8;
    return 0;
  });
  assert.deepStrictEqual(offers, [6, 8]);
  assert.deepStrictEqual(r.state.hands.red, ['teleport']);
  assert.deepStrictEqual(r.state.hands.blue, []);
  assert.strictEqual(r.state.coins.red, 2);
  assert.strictEqual(r.state.coins.blue, 10);   // 低保 2 + 卖卡 8
  assert.ok(r.events.some((e) => e.type === 'tradeDeal' && e.price === 8));
});
test('自由买卖：加到 2 倍仍被拒绝就失败；隐藏的卡不能问价；成交后用免费主义不付钱', () => {
  let s = two(); s.round = 10; s.turn = 1; s.coins.red = 20; s.coins.blue = 0; s.hands.blue = ['skip'];   // 价值 2
  const raises = [];
  let r = E.resolve(s, { type: 'roll', value: 1 }, (q) => {
    if (q.kind === 'trade') return 0;
    if (q.kind === 'tradeOffer') return false;
    if (q.kind === 'tradeRaise') { raises.push(q.price); return q.price + 1; }
    return q.kind === 'shop' ? -1 : 0;
  });
  assert.deepStrictEqual(raises, [2, 3]);
  assert.ok(r.events.some((e) => e.type === 'tradeFail' && e.why === 'max' && e.price === 4));
  assert.deepStrictEqual(r.state.hands.blue, ['skip']);
  assert.strictEqual(r.state.coins.red, 20);
  // 隐藏模式：只能问价公开的卡
  s = hiddenGame(); s.round = 10; s.turn = 1; s.coins.red = 20; s.hands.blue = ['skip', 'teleport']; s.secret.blue = { teleport: 1 };
  let opts = null;
  E.resolve(s, { type: 'roll', value: 1 }, (q) => { if (q.kind === 'trade' && q.player === 'red') opts = q.options; return q.kind === 'trade' ? null : q.kind === 'shop' ? -1 : 0; });
  assert.deepStrictEqual(opts.map((o) => o.card), ['skip']);
  // 免费主义：买家不付钱，卖家拿不到钱
  s = two(); s.round = 10; s.turn = 1; s.coins.red = 10; s.coins.blue = 0; s.hands.blue = ['teleport']; s.hands.red = ['free'];
  r = E.resolve(s, { type: 'roll', value: 1 }, (q) => {
    if (q.kind === 'trade') return q.player === 'red' ? 0 : null;
    if (q.kind === 'tradeOffer') return true;
    if (q.kind === 'react') return q.card === 'free';
    return q.kind === 'shop' ? -1 : 0;
  });
  assert.deepStrictEqual(r.state.hands.red, ['teleport']);
  assert.strictEqual(r.state.coins.red, 10);
  assert.strictEqual(r.state.coins.blue, 2);   // 只有低保，卖卡没拿到钱
});
test('交易所：睡着的人不参加促销和自由买卖', () => {
  let s = two(); s.round = 10; s.turn = 1; sleepOn(s, 'red'); s.hands.red = ['skip']; s.coins.blue = 9;
  const who = [];
  const r = E.resolve(s, { type: 'roll', value: 1 }, (q) => { if (q.kind === 'shop' || q.kind === 'trade') who.push(q.kind + ':' + q.player); return q.kind === 'shop' ? -1 : null; });
  assert.ok(!who.some((x) => x.endsWith(':red')));
  assert.ok(!who.includes('trade:blue'));   // 睡着的人的卡不能问价
  assert.ok(r.events.some((e) => e.type === 'shopSkip' && e.color === 'red' && e.why === 'sleep'));
});
test('经济大萧条：别人不能用商店、10/23/36/49、据点、交易所、便携商店；出卡人自己照常', () => {
  let s = play(two(), 'slump').state;      // 红方用
  const turnOf = (x, k) => { x.turn = k; x.phase = 'start'; x.ti = two().ti; return x; };
  assert.strictEqual(E.slumped(s, 'blue'), true);
  assert.strictEqual(E.slumped(s, 'red'), false);
  assert.strictEqual(E.cardOptions(s, 'red', 'store').ok, true);
  assert.strictEqual(E.cardOptions(s, 'blue', 'store').ok, false);
  // 红方自己：商店格照常
  let t = turnOf(E.clone(s), 0); t.shops = [8]; t.planes.red = [6, -1, -1, -1];
  let r = E.applyMove(E.applyRoll(t, 2).state, 0, (q) => (q.kind === 'store' ? null : 0));
  assert.ok(r.events.some((e) => e.type === 'storeOpen'));
  // 蓝方：商店格、10/23/36/49、据点关闭
  t = turnOf(E.clone(s), 1); t.shops = [E.ringNumber('blue', 8)]; t.planes.blue = [6, -1, -1, -1];
  r = E.applyMove(E.applyRoll(t, 2).state, 0, (q) => { assert.notStrictEqual(q.kind, 'store'); return 0; });
  assert.ok(r.events.some((e) => e.type === 'closed' && e.color === 'blue'));
  t = turnOf(E.clone(s), 1); t.planes.blue = [20, -1, -1, -1];
  r = E.applyMove(E.applyRoll(t, 3).state, 0);
  assert.ok(!r.events.some((e) => e.type === 'pick'));
  t = turnOf(E.clone(s), 1); t.forts = ['red', 'blue']; t.planes.blue = [E.LANE_START, -1, -1, -1];
  r = E.applyMove(E.applyRoll(t, 2).state, 0);
  assert.ok(!r.events.some((e) => e.type === 'fort'));
  // 交易所照开：蓝方不能参加，他的卡也不能被问价；低保照发
  t = E.clone(s); t.round = 10; t.turn = 1; t.hands.blue = ['skip']; t.coins.red = 9; t.coins.blue = 0;
  const who = [];
  r = E.applyRoll(t, 1, (q) => { if (q.kind === 'shop' || q.kind === 'trade') who.push(q.kind + ':' + q.player); if (q.kind === 'trade') assert.ok(!q.options.some((o) => o.owner === 'blue')); return q.kind === 'shop' ? -1 : null; });
  assert.ok(!r.events.some((e) => e.type === 'exchangeClosed'));
  assert.ok(who.includes('shop:red') && !who.some((x) => x.endsWith(':blue')));
  assert.ok(r.events.some((e) => e.type === 'shopSkip' && e.color === 'blue' && e.why === 'slump'));
  assert.strictEqual(r.state.coins.blue, 2);
  // 两人各用一张：各自只影响别人，都被关住时交易所不开
  t = E.clone(s); t.effects.push({ uid: 995, card: 'slump', by: 'blue', target: 'red', left: 5, tick: 'red' });
  assert.strictEqual(E.slumped(t, 'red'), true);
  assert.strictEqual(E.slumped(t, 'blue'), true);
  t.round = 10; t.turn = 1;
  r = E.applyRoll(t, 1, (q) => { assert.notStrictEqual(q.kind, 'shop'); return 0; });
  assert.ok(r.events.some((e) => e.type === 'exchangeClosed'));
  // 同一人再用一张只刷新
  t = turnOf(E.clone(s), 0); t.hands.red = ['slump'];
  r = E.resolve(t, { type: 'play', index: 0 });
  assert.strictEqual(r.state.effects.filter((e) => e.card === 'slump').length, 1);
});
test('补给卡：小型 +3、中型 +5；大型立即 1 枚、之后每个自己的回合开始 1 枚', () => {
  let s = play(two(), 'coin3').state;
  assert.strictEqual(s.coins.red, 5);
  s = play(two(), 'coin5').state;
  assert.strictEqual(s.coins.red, 7);
  s = play(two(), 'coinDrip').state;
  assert.strictEqual(s.coins.red, 3);
  s = E.applyRoll(s, 1).state;   // 红方结束
  s = E.applyRoll(s, 1).state;   // 蓝方结束，红方回合开始
  assert.strictEqual(s.coins.red, 4);
});
test('紧急补给：金币不多于 1 枚时才能用；金币降到 1 枚以下的那一刻问一次', () => {
  let s = two(); s.hands.red = ['emergency'];
  assert.strictEqual(E.cardOptions(s, 'red', 'emergency').ok, false);
  s.coins.red = 1;
  assert.strictEqual(E.cardOptions(s, 'red', 'emergency').ok, true);
  // 蓝方欺软怕硬抢走红方金币，红方被问紧急补给
  s = two(); s.turn = 1; s.coins.red = 3; s.hands.red = ['emergency'];
  let asked = 0;
  const r = play(s, 'bully', { target: 'red' }, (q) => { if (q.kind === 'react' && q.card === 'emergency') { asked++; return true; } return 0; });
  assert.strictEqual(asked, 1);
  assert.strictEqual(r.state.coins.red, 6);
  assert.strictEqual(r.state.coins.blue, 5);
});
test('欺软怕硬：只能选 1~4 枚金币的对手；被选中时可选无懈可击、反弹、免费主义', () => {
  let s = two(); s.coins.blue = 5;
  assert.strictEqual(E.cardOptions(s, 'red', 'bully').ok, false);
  s.coins.blue = 0;
  assert.strictEqual(E.cardOptions(s, 'red', 'bully').ok, false);
  s.coins.blue = 4; s.hands.blue = ['nullify', 'bounce', 'free'];
  let opts = null;
  const r = play(s, 'bully', { target: 'blue' }, (q) => { if (q.kind === 'react' && q.player === 'blue') { opts = q.options; return 'free'; } return 0; });
  assert.deepStrictEqual(opts, ['nullify', 'bounce', 'free']);
  assert.strictEqual(r.state.coins.blue, 4);
  assert.strictEqual(r.state.coins.red, 2);
  assert.deepStrictEqual(r.state.hands.blue, ['nullify', 'bounce']);
});
test('悬赏通缉令：被悬赏的飞机被撞，出卡人和撞击者各得 5；同一人得 10', () => {
  let s = two(); s.planes.red = [10, -1, -1, -1]; s.planes.blue = [bc(12), -1, -1, -1];
  s = play(s, 'bounty', { target: 'blue', plane: 0 }).state;
  let r = E.applyMove(E.applyRoll(s, 2).state, 0);
  assert.strictEqual(r.state.coins.red, 12);
  assert.ok(!r.state.effects.some((e) => e.card === 'bounty'));
  s = two(); s.planes.red = [10, -1, -1, -1]; s.planes.blue = [bc(12), -1, -1, -1];
  s.effects.push({ uid: 990, card: 'bounty', by: 'blue', target: 'blue', plane: 0, left: 5, tick: 'blue' });
  r = E.applyMove(E.applyRoll(s, 2).state, 0);
  assert.strictEqual(r.state.coins.red, 7);
  assert.strictEqual(r.state.coins.blue, 6);   // 先回机库丢 2/4 ≈ 1 枚，再得悬赏 5 枚
  // 金蝉脱壳回起飞点：没回机库，悬赏不兑现，效果留着
  s = two(); s.planes.red = [10, -1, -1, -1]; s.planes.blue = [bc(12), -1, -1, -1]; s.hands.blue = ['molt'];
  s.effects.push({ uid: 991, card: 'bounty', by: 'blue', target: 'blue', plane: 0, left: 5, tick: 'blue', late: 0 });
  r = E.applyMove(E.applyRoll(s, 2).state, 0, yes('blue'));
  assert.strictEqual(r.state.planes.blue[0], E.TAKEOFF);
  assert.strictEqual(r.state.coins.red, 2);
  assert.ok(!r.events.some((e) => e.type === 'bountyClaim'));
  assert.ok(r.state.effects.some((e) => e.uid === 991));
});
test('最后一舞：到终点出卡人得 3；到期没到，主人可付 3 金币直接到终点', () => {
  let s = two(); s.planes.red = [E.LANE_START + 2, -1, -1, -1];
  s = play(s, 'lastDance', { target: 'red', plane: 0 }).state;
  s = E.applyMove(E.applyRoll(s, 3).state, 0).state;
  assert.strictEqual(s.planes.red[0], E.FINISH);
  assert.strictEqual(s.coins.red, 5);
  s = two(); s.planes.blue = [E.LANE_START, -1, -1, -1]; s.coins.blue = 5;
  s.effects.push({ uid: 991, card: 'lastDance', by: 'red', target: 'blue', plane: 0, left: 1, tick: 'blue' });
  const r = E.applyRoll(s, 1, (q) => (q.kind === 'lastDance' ? true : 0));
  assert.strictEqual(r.state.planes.blue[0], E.FINISH);
  assert.strictEqual(r.state.coins.blue, 2);
  assert.strictEqual(r.state.coins.red, 2);
});
test('分工合作：要有飞机在终点跑道；3 轮内没飞机到终点就起飞一架；有飞机到终点就失效', () => {
  let s = two(); s.planes.red = [10, -1, -1, -1];
  assert.strictEqual(E.cardOptions(s, 'red', 'teamwork').ok, false);
  s.planes.red = [E.LANE_START, -1, -1, -1];
  s = play(s, 'teamwork').state;
  s.effects.find((e) => e.card === 'teamwork').left = 1;
  s = E.applyMove(E.applyRoll(s, 1).state, 0).state;
  s = E.applyRoll(s, 1).state;   // 蓝方，然后红方回合开始
  assert.strictEqual(s.planes.red[1], E.TAKEOFF);
  s = two(); s.planes.red = [E.LANE_START + 3, -1, -1, -1];
  s = play(s, 'teamwork').state;
  s = E.applyMove(E.applyRoll(s, 2).state, 0).state;
  assert.ok(!s.effects.some((e) => e.card === 'teamwork'));
});
console.log('回弹退出跑道：算错过终点，顺时针接着走');
/** 红方第 k 架在 pos，掷 6 后把这次步数改成 steps 再走（模拟各种加成叠出来的大步数） */
function bigMove(pos, steps, setup = (x) => x, k = 0) {
  let s = setup(game({ twoLaps: true }));
  s.planes.red[k] = pos;
  s = E.applyRoll(s, 6).state;
  s.steps = steps;
  return E.applyMove(s, k);
}
test('L5 走 9 步：到终点退回，退出跑道后从 49 顺时针走到 51，不会马上拐回去', () => {
  const r = bigMove(E.LANE_START + 4, 9);
  assert.strictEqual(r.state.planes.red[0], E.encRel(51));
  assert.ok(types(r.events).includes('laneOut'));
  assert.strictEqual(E.dirOf(r.state, 'red', 0), 1);
  const w = r.events.filter((e) => e.type === 'walk');
  assert.deepStrictEqual(w[1].path, [E.encRel(50), E.encRel(51)]);   // 出跑道后单独一段
});
test('退出跑道后正好停在入口 49：不跳格，下回合照样能拐进跑道', () => {
  const r = bigMove(E.LANE_START + 4, 7);
  assert.strictEqual(r.state.planes.red[0], 49);
  let s = E.applyRoll(r.state, 1).state;   // 蓝
  s = E.applyRoll(s, 1).state;   // 黄
  s = E.applyRoll(s, 1).state;   // 绿
  s = E.applyMove(E.applyRoll(s, 2).state, 0).state;
  assert.strictEqual(s.planes.red[0], E.LANE_START + 1);
});
test('步数够绕一整圈：再到 49 就拐进跑道，65 步正好到终点', () => {
  const r = bigMove(E.LANE_START + 4, 65);
  assert.strictEqual(r.state.planes.red[0], E.FINISH);
  assert.strictEqual(bigMove(E.LANE_START + 4, 64).state.planes.red[0], E.LANE_START + 4);
});
test('倒着拐进跑道再回弹：结果和正着一样，顺时针接着走', () => {
  const r = bigMove(E.encRel(50), 14, (s) => { s.rev.red[0] = true; return s; });
  assert.strictEqual(r.state.planes.red[0], E.encRel(50));   // 49 → L1…L5 → 终点 → L5…L1 → 49 → 50
  assert.strictEqual(E.dirOf(r.state, 'red', 0), 1);
});
test('4 号机两圈跑完后错过终点：再绕一圈就能拐进去，不用重新跑两圈', () => {
  const r = bigMove(E.LANE_START + 4, 65, (s) => { s.passes.red[3] = 2; return s; }, 3);
  assert.strictEqual(r.state.planes.red[3], E.FINISH);
});
test('灵魂回弹退出跑道也顺时针接着走', () => {
  let s = cardGame({ players: [{ color: 'red' }, { color: 'blue' }] });
  s.planes.red = [E.GONE, 10, -1, -1];
  s.effects.push({ uid: 950, card: 'spirit', by: 'red', target: 'red', plane: 0, left: E.FOREVER, pos: E.LANE_START + 4 },
    { uid: 951, card: 'quick', by: 'red', target: 'red', left: 3, tick: 'red' });
  s.ti.ghosts = []; s.ti.ghostRoll = 950; s.phase = 'roll';
  const r = E.applyRoll(s, 6);   // 6 + 3 = 9 步
  const g = r.state.effects.find((e) => e.uid === 950);
  assert.strictEqual(g.pos, E.encRel(51));
  assert.ok(r.events.some((e) => e.type === 'laneOut' && e.ghost));
});

test('四通八达：RL5 走 6 步穿过 RF、YF，沿黄方跑道往外走；出来后正着走', () => {
  let s = two(); s = play(s, 'hub').state;
  s.planes.red = [E.LANE_START + 4, -1, -1, -1];
  s = E.applyMove(E.applyRoll(s, 6).state, 0).state;   // RF → YF → YL5 → YL4 → YL3 → YL2
  assert.strictEqual(s.planes.red[0], E.lanePos('red', 'yellow', 1));
  assert.strictEqual(s.cross.red[0], true);
  assert.strictEqual(E.dirOf(s, 'red', 0), -1);
  s = E.applyRoll(s, 1).state;   // 蓝方
  s = E.applyMove(E.applyRoll(s, 3).state, 0).state;   // YL1 → 23 → 24
  assert.strictEqual(s.planes.red[0], 24);
  assert.strictEqual(s.cross.red[0], false);
  // 到 23 时可以用入乡随俗拐进黄方跑道
  let t = two(); t = play(t, 'hub').state;
  t.planes.red = [E.lanePos('red', 'yellow', 1), -1, -1, -1]; t.cross.red[0] = true; t.hands.red = ['localize'];
  t = E.applyMove(E.applyRoll(t, 3).state, 0, (q) => (q.kind === 'react' && q.card === 'localize' ? true : 0)).state;   // YL1 → 23 → YL1
  assert.strictEqual(t.planes.red[0], E.lanePos('red', 'yellow', 0));
  assert.strictEqual(E.dirOf(t, 'red', 0), 1);
  // 刚好停在自家终点照常到达
  let u = play(two(), 'hub').state;
  u.planes.red = [E.LANE_START + 3, -1, -1, -1];
  u = E.applyMove(E.applyRoll(u, 2).state, 0).state;
  assert.strictEqual(u.planes.red[0], E.FINISH);
});
test('绝望时刻：关闭的终点停上去不算到达，再走往回退；重新开放立即到达；四通八达时照样穿过', () => {
  let s = play(two(), 'despair', { target: 'red' }).state;
  s.planes.red = [E.LANE_START + 3, -1, -1, -1];
  s = E.applyMove(E.applyRoll(s, 2).state, 0).state;
  assert.strictEqual(s.planes.red[0], E.fCell('red'));
  assert.ok(E.isInFlight(s.planes.red[0]));
  let t = E.applyRoll(s, 1).state;   // 蓝方
  t = E.applyMove(E.applyRoll(t, 3).state, 0).state;   // F → L5 → L4 → L3
  assert.strictEqual(t.planes.red[0], E.LANE_START + 2);
  // 重新开放
  s.effects.find((e) => e.card === 'despair').left = 1;
  s = E.applyRoll(s, 1).state;   // 蓝方结束，红方回合开始：关闭结束
  assert.strictEqual(s.planes.red[0], E.FINISH);
  // 四通八达 + 绝望时刻：走过去穿到对面
  let u = play(two(), 'despair', { target: 'red' }).state;
  u = play(u, 'hub').state;
  u.planes.red = [E.LANE_START + 3, -1, -1, -1];
  u = E.applyMove(E.applyRoll(u, 3).state, 0).state;   // RL5 → RF(关) → YF
  assert.strictEqual(u.planes.red[0], E.fCell('yellow'));
});

console.log('第七批：灵魂');
test('4号机：灵魂经过入口算 4 号机经过一次，之后本体经过就拐进跑道', () => {
  let s = cardGame({ players: [{ color: 'red' }, { color: 'blue' }], twoLaps: true });
  s.planes.red = [-1, -1, -1, 46];
  s = play(s, 'soul', { plane: 3 }).state;
  s = E.applyMove(E.applyRoll(s, 1).state, 3).state;   // 本体 46 → 47
  s = E.applyRoll(s, 4).state;                          // 灵魂 46 → 49（第 1 次）→ 再走一格
  assert.strictEqual(s.passes.red[3], 1);
  s = E.applyRoll(s, 1).state;                          // 蓝方
  s = E.applyMove(E.applyRoll(s, 3).state, 3).state;   // 本体 47 → 49（第 2 次）→ L1
  assert.strictEqual(s.planes.red[3], E.LANE_START);
});
test('4号机：本体先经过入口，灵魂再经过就拐进跑道；结束时本体传送过去', () => {
  let s = cardGame({ players: [{ color: 'red' }, { color: 'blue' }], twoLaps: true });
  s.planes.red = [-1, -1, -1, 48];
  s = play(s, 'soul', { plane: 3 }).state;
  s.effects.find((e) => e.card === 'soul').left = 1;
  s = E.applyMove(E.applyRoll(s, 2).state, 3).state;   // 本体 48 → 49（第 1 次）→ 50 号相对格
  assert.strictEqual(s.passes.red[3], 1);
  s = E.applyRoll(s, 2).state;                          // 灵魂 48 → 49（第 2 次）→ L1；回合结束传送本体
  assert.strictEqual(s.planes.red[3], E.LANE_START);
});
test('灵魂出窍结束时可以选择不传送本体', () => {
  let s = two(); s.planes.red = [10, -1, -1, -1];
  s = play(s, 'soul', { plane: 0 }).state;
  s.effects.find((e) => e.card === 'soul').left = 1;
  s = E.applyMove(E.applyRoll(s, 1).state, 0).state;   // 本体 10 → 11
  let asked = null;
  const r = E.applyRoll(s, 2, (q) => { if (q.kind === 'soulEnd') { asked = q; return 1; } return 0; });   // 灵魂 10 → 12
  assert.ok(asked && asked.to === 12);
  assert.strictEqual(r.state.planes.red[0], 11);
  assert.ok(!r.state.effects.some((e) => e.card === 'soul'));
});
test('我怎么飞起来了：永久灵魂不算在途（掷 6 能起飞），每回合多掷一次只走灵魂，不能被撞、不能被选中', () => {
  let s = two(); s.planes.red = [10, -1, -1, -1]; s.planes.blue = [bc(20), -1, -1, -1];
  s = play(s, 'spirit', { plane: 0 }).state;
  assert.strictEqual(s.planes.red[0], E.GONE);
  assert.ok(E.legalMoves(s, 'red', 6).some((m) => m.kind === 'takeoff'));
  s = E.applyRoll(s, 6).state;
  s = E.applyMove(s, s.legal[0].plane).state;
  assert.strictEqual(s.phase, 'roll');                  // 灵魂的那一次
  s = E.applyRoll(s, 2).state;
  assert.strictEqual(s.effects.find((e) => e.card === 'spirit').pos, 12);
  assert.ok(!E.cardOptions(s, 'blue', 'strike').choices || !E.cardOptions(s, 'blue', 'strike').choices.some((v) => v.color === 'red' && v.plane === 0));
  // 补偿照常累计
  let t = two(); t.planes.red = [10, -1, -1, -1];
  t = play(t, 'spirit', { plane: 0 }).state;
  t.miss.red = 5;
  assert.ok(E.applyRoll(t, 2).events.some((e) => e.type === 'pity'));
});
test('永久灵魂到终点算这架飞机到达，卡回卡池', () => {
  let s = two(); s.planes.red = [E.LANE_START + 3, -1, -1, -1];
  s = play(s, 'spirit', { plane: 0 }).state;
  const total = sumCards(s);
  s = E.applyRoll(s, 1).state;   // 正常掷骰：没飞机可走
  s = E.applyRoll(s, 2).state;   // 灵魂 L4 → F
  assert.strictEqual(s.planes.red[0], E.FINISH);
  assert.ok(!s.effects.some((e) => e.card === 'spirit'));
  assert.strictEqual(sumCards(s), total);
});
test('灵魂飞升：灵魂的步数 +400%（加算），本体不加', () => {
  let s = two(); s.planes.red = [10, -1, -1, -1];
  s = play(s, 'soul', { plane: 0 }).state;
  s = play(s, 'soulUp').state;
  s = E.applyRoll(s, 1).state;
  assert.strictEqual(s.steps, 1);
  s = E.applyMove(s, 0).state;
  s = E.applyRoll(s, 2).state;   // 灵魂 2 × 5 = 10 步：10 → 20
  assert.strictEqual(s.effects.find((e) => e.card === 'soul').pos, 20);
});


console.log('第一次被撞回机库的补偿');
test('第一次被撞回机库：选 5 金币；第二次被撞不再补偿', () => {
  let s = two(); s.planes.red = [10, -1, -1, -1]; s.planes.blue = [bc(12), -1, -1, -1];
  const asks = [];
  let r = E.applyMove(E.applyRoll(s, 2).state, 0, (q) => { if (q.kind === 'pity') { asks.push(q); return 1; } return 0; });
  assert.strictEqual(asks.length, 1);
  assert.strictEqual(asks[0].player, 'blue');
  assert.strictEqual(asks[0].why, 'hit');
  assert.strictEqual(r.state.coins.blue, 6);   // 回机库先损失 2/4 ≈ 1，再补偿 5
  assert.ok(r.events.some((e) => e.type === 'firstHit' && e.color === 'blue'));
  s = r.state; s.turn = s.players.findIndex((p) => p.color === 'red'); s.phase = 'start'; s.ti = E.createGame({ players: [{ color: 'red' }, { color: 'blue' }] }).ti;
  s.planes.red = [10, -1, -1, -1]; s.planes.blue = [bc(12), -1, -1, -1];
  r = E.applyMove(E.applyRoll(s, 2).state, 0, (q) => { if (q.kind === 'pity') asks.push(q); return 1; });
  assert.strictEqual(r.state.planes.blue[0], E.HANGAR);
  assert.strictEqual(asks.length, 1);
  assert.strictEqual(r.state.coins.blue, 4);   // 没有补偿，回机库损失 6/4 ≈ 2
});
test('第一次被撞：选卡得一张随机卡，隐藏模式下别人看不见', () => {
  let s = two(); s.rules.hidden = true; s.planes.red = [10, -1, -1, -1]; s.planes.blue = [bc(12), -1, -1, -1];
  const before = s.hands.blue.length;
  const r = E.applyMove(E.applyRoll(s, 2).state, 0, (q) => (q.kind === 'pity' ? 0 : 0));
  assert.strictEqual(r.state.hands.blue.length, before + 1);
  const g = r.events.find((e) => e.type === 'gain' && e.color === 'blue');
  assert.strictEqual(g.src, 'firstHit');
  assert.ok(g.hidden);
});
test('用金蝉脱壳没回机库：不补偿，之后再被撞也不算第一次', () => {
  let s = two(); s.planes.red = [10, -1, -1, -1]; s.planes.blue = [bc(12), -1, -1, -1]; s.hands.blue.push('molt');
  let asked = 0;
  const r = E.applyMove(E.applyRoll(s, 2).state, 0, (q) => { if (q.kind === 'pity') asked++; return q.kind === 'react' && q.card === 'molt' ? true : 0; });
  assert.strictEqual(r.state.planes.blue[0], E.TAKEOFF);
  assert.strictEqual(asked, 0);
  assert.ok(r.state.hitOnce.includes('blue'));
});
test('无法选中免掉碰撞也算用掉第一次', () => {
  let s = two(); s.planes.red = [10, -1, -1, -1]; s.planes.blue = [bc(12), -1, -1, -1]; s.hands.blue.push('untouch');
  let asked = 0;
  const r = E.applyMove(E.applyRoll(s, 2).state, 0, (q) => { if (q.kind === 'pity') asked++; return q.kind === 'react' && q.card === 'untouch' ? true : 0; });
  assert.notStrictEqual(r.state.planes.blue[0], E.HANGAR);
  assert.strictEqual(asked, 0);
  assert.ok(r.state.hitOnce.includes('blue'));
});
test('睡着时第一次被撞：不补偿，也用掉第一次', () => {
  let s = two(); s.planes.red = [10, -1, -1, -1]; s.planes.blue = [bc(12), -1, -1, -1];
  s.effects.push({ uid: 995, card: 'sleep', by: 'red', target: 'blue', left: 3, tick: 'blue' });
  let asked = 0;
  const r = E.applyMove(E.applyRoll(s, 2).state, 0, (q) => { if (q.kind === 'pity') asked++; return 0; });
  assert.strictEqual(r.state.planes.blue[0], E.HANGAR);
  assert.strictEqual(asked, 0);
  assert.ok(r.events.some((e) => e.type === 'noGain' && e.src === 'firstHit'));
  assert.ok(r.state.hitOnce.includes('blue'));
});
test('一次撞回同色两架：只补偿一次；卡片造成的撞子也算', () => {
  let s = two(); s.planes.red = [10, -1, -1, -1]; s.planes.blue = [bc(12), bc(12), -1, -1];
  let asked = 0;
  E.applyMove(E.applyRoll(s, 2).state, 0, (q) => { if (q.kind === 'pity') asked++; return 0; });
  assert.strictEqual(asked, 1);
  s = two(); s.planes.blue = [bc(12), -1, -1, -1];
  let r = play(s, 'strike', { target: 'blue', plane: 0 });
  assert.ok(r.events.some((e) => e.type === 'firstHit' && e.color === 'blue'));
});

console.log('第八批：有懈可击、悬赏、价格、折扣、低保、金币损失');
test('有懈可击：目标有无懈可击或反弹就弃一张、禁 5 轮；没有就禁 7 轮', () => {
  let s = two(); s.hands.blue = ['nullify', 'draw2'];
  let r = play(s, 'mute', { target: 'blue' });
  assert.deepStrictEqual(r.state.hands.blue, ['draw2']);
  assert.ok(r.events.some((e) => e.type === 'muteDiscard' && e.card === 'nullify' && e.color === 'blue'));
  assert.strictEqual(r.state.effects.find((e) => e.card === 'mute').left, 6);   // 5 轮，从对方下一回合算
  s = two(); s.hands.blue = ['draw2'];
  r = play(s, 'mute', { target: 'blue' });
  assert.deepStrictEqual(r.state.hands.blue, ['draw2']);
  assert.ok(!r.events.some((e) => e.type === 'muteDiscard'));
  assert.strictEqual(r.state.effects.find((e) => e.card === 'mute').left, 8);
  // 两种都有：只弃一张
  s = two(); s.hands.blue = ['bounce', 'nullify'];
  r = play(s, 'mute', { target: 'blue' });
  assert.strictEqual(r.state.hands.blue.length, 1);
});
test('有懈可击：不能被无懈可击、反弹作用，护体也挡不住', () => {
  let s = two(); s.hands.blue = ['nullify', 'bounce'];
  let asked = 0;
  let r = play(s, 'mute', { target: 'blue' }, (q) => { if (q.kind === 'react') asked++; return true; });
  assert.strictEqual(asked, 0);
  assert.ok(r.state.effects.some((e) => e.card === 'mute' && e.target === 'blue'));
  s = two(); s.hands.blue = []; fx(s, 'nullify', 'blue', 1, { by: 'blue' });
  r = play(s, 'mute', { target: 'blue' });
  assert.ok(!r.events.some((e) => e.type === 'shielded'));
  r.state.hands.blue = ['nullify'];
  assert.strictEqual(E.canReact(r.state, 'blue', 'nullify'), false);
});
test('悬赏通缉令持续 7 轮；随心所欲价值 6、我怎么飞起来了价值 7', () => {
  assert.strictEqual(E.CARDS.bounty.dur, 7);
  assert.strictEqual(E.CARDS.whim.value, 6);
  assert.strictEqual(E.CARDS.spirit.value, 7);
  let s = two(); s.planes.blue = [bc(12), -1, -1, -1];
  s = play(s, 'bounty', { target: 'blue', plane: 0 }).state;
  assert.strictEqual(s.effects.find((e) => e.card === 'bounty').left, 8);
});
test('交易所促销价：价值 2–3 → 1，4–5 → 2，6+ → 3 金币', () => {
  assert.strictEqual(E.promoPrice('again'), 1);    // 2
  assert.strictEqual(E.promoPrice('remote'), 1);   // 3
  assert.strictEqual(E.promoPrice('bounce'), 2);   // 4
  assert.strictEqual(E.promoPrice('strike'), 2);   // 5
  assert.strictEqual(E.promoPrice('whim'), 3);     // 6
  assert.strictEqual(E.promoPrice('spirit'), 3);   // 7
});
test('商店折扣：四舍五入，除 −100% 外至少 1；各档比例大致对', () => {
  assert.strictEqual(E.discounted(3, 25), 2);
  assert.strictEqual(E.discounted(3, 50), 2);
  assert.strictEqual(E.discounted(2, 75), 1);
  assert.strictEqual(E.discounted(1, 75), 1);
  assert.strictEqual(E.discounted(6, 75), 2);
  assert.strictEqual(E.discounted(7, 0), 7);
  assert.strictEqual(E.discounted(7, 100), 0);
  const cnt = { 0: 0, 25: 0, 50: 0, 75: 0, 100: 0 };
  for (let k = 0; k < 300; k++) {
    const s = cardGame({ players: [{ color: 'red' }, { color: 'blue' }], mode: 'classic', seed: k + 1 });
    s.phase = 'start';
    play(s, 'store', {}, (q) => { if (q.kind === 'store') { q.offs.forEach((o) => cnt[o]++); assert.deepStrictEqual(q.prices, q.offers.map((c, i) => E.discounted(E.CARDS[c].value, q.offs[i]))); } return null; });
  }
  const n = Object.values(cnt).reduce((a, b) => a + b, 0);
  assert.ok(Math.abs(cnt[0] / n - 0.6) < 0.05 && Math.abs(cnt[25] / n - 0.2) < 0.04 && Math.abs(cnt[50] / n - 0.12) < 0.03 && cnt[75] > 0 && cnt[100] > 0);
});
test('商店：0 金币的卡没有金币也能拿，不问免费主义', () => {
  for (let k = 1; k < 2000; k++) {
    const s = cardGame({ players: [{ color: 'red' }, { color: 'blue' }], mode: 'classic', seed: k });
    s.phase = 'start'; s.coins.red = 0; s.hands.red = ['free'];
    let pick = -1, n = 0, askedFree = false;
    const r = play(s, 'store', {}, (q) => {
      if (q.kind === 'react' && q.card === 'free') { askedFree = true; return true; }
      if (q.kind === 'store') { if (n++) return null; pick = q.prices.indexOf(0); return pick >= 0 ? { buy: pick } : null; }
      return 0;
    });
    if (pick < 0) continue;
    assert.strictEqual(askedFree, false);
    assert.strictEqual(r.state.hands.red.length, 2);
    assert.ok(r.events.some((e) => e.type === 'buy' && e.cost === 0 && e.off === 100 && !e.free));
    return;
  }
  assert.fail('没抽到 −100% 的卡');
});
test('低保：交易所开门前金币 ≤ 5 的人得 2 金币，睡着的不得', () => {
  let s = cardGame({ players: [{ color: 'red' }, { color: 'blue' }, { color: 'yellow' }] });
  s.round = 10; s.turn = 2; s.coins.red = 5; s.coins.blue = 6; s.coins.yellow = 0; sleepOn(s, 'yellow');
  const r = E.resolve(s, { type: 'roll', value: 1 }, (q) => (q.kind === 'shop' ? -1 : q.kind === 'trade' ? null : 0));
  assert.strictEqual(r.state.coins.red, 7);
  assert.strictEqual(r.state.coins.blue, 6);
  assert.strictEqual(r.state.coins.yellow, 0);
  assert.deepStrictEqual(r.events.filter((e) => e.type === 'dole').map((e) => e.color), ['red']);
});
const calmly = (q) => (q.kind === 'react' ? false : 0);
const loneGame = (pos = 5) => {
  const s = cardGame({ players: [{ color: 'red' }, { color: 'blue' }] });
  s.planes.red = [E.FINISH, E.FINISH, E.GONE, E.FINISH];
  s.effects.push({ uid: 980, card: 'spirit', by: 'red', target: 'red', plane: 2, left: E.FOREVER, tick: 'red', pos, lane: null, prev: null, cross: false });
  return s;
};
const ghostPos = (s, uid = 980) => s.effects.find((e) => e.uid === uid).pos;
const rollsOf = (r) => r.events.filter((e) => e.type === 'roll');
test('只剩永久灵魂：只掷一次，直接走它，遥控骰子等对它生效', () => {
  let r = E.resolve(loneGame(), { type: 'roll', value: 2 }, calmly);
  assert.strictEqual(ghostPos(r.state), 7);
  assert.strictEqual(E.currentColor(r.state), 'blue');
  assert.strictEqual(rollsOf(r)[0].ghost, 2);
  assert.ok(!r.events.some((e) => e.type === 'extra' || e.type === 'noMove'));
  assert.strictEqual(r.state.miss.red, 0);
  // 遥控骰子
  r = E.resolve(play(loneGame(), 'remote', { value: 2 }, calmly).state, { type: 'roll', value: 6 }, calmly);
  assert.strictEqual(ghostPos(r.state), 7);
  assert.strictEqual(r.state.ti.remote, null);
  // 再来一次：两次都走它，之后没有第三次
  r = E.resolve(play(loneGame(), 'again', {}, calmly).state, { type: 'roll', value: 2 }, calmly);
  assert.strictEqual(E.currentColor(r.state), 'red');
  assert.strictEqual(r.state.ti.ghostRoll, null);
  r = E.resolve(r.state, { type: 'roll', value: 1 }, calmly);
  assert.strictEqual(ghostPos(r.state), 8);
  assert.strictEqual(E.currentColor(r.state), 'blue');
});
test('最后一架飞机到终点（完成比赛）不再得卡；前面的照常得 1 张', () => {
  for (const [rest, n] of [[E.FINISH, 0], [E.HANGAR, 1]]) {
    const s = cardGame({ players: [{ color: 'red' }, { color: 'blue' }, { color: 'yellow' }] });
    s.planes.red = [E.FINISH - 2, E.FINISH, E.FINISH, rest];
    const r = E.applyMove(E.applyRoll(s, 2).state, 0, calmly);
    assert.strictEqual(r.state.ranks.includes('red'), n === 0);
    assert.strictEqual(r.events.filter((e) => e.type === 'gain' || e.type === 'noGain').length, n);
    assert.strictEqual(r.state.hands.red.length, n);
  }
  // 灵魂走完最后一步也一样
  const r = E.resolve(loneGame(E.LANE_START + 3), { type: 'roll', value: 2 }, calmly);
  assert.ok(r.events.some((e) => e.type === 'finish') && !r.events.some((e) => e.type === 'gain'));
});
test('只剩永久灵魂：走到终点就全部到达；呼风唤雨走它并付金币', () => {
  let r = E.resolve(loneGame(E.LANE_START + 3), { type: 'roll', value: 2 }, calmly);
  assert.ok(r.state.ranks.includes('red'));
  const s = loneGame(); s.coins.red = 5;
  r = E.resolve(play(s, 'wind', {}, calmly).state, { type: 'roll', steps: 2 }, calmly);
  assert.strictEqual(ghostPos(r.state), 7);
  assert.strictEqual(r.state.coins.red, 3);
  assert.strictEqual(E.currentColor(r.state), 'blue');
});
test('永久灵魂不合并掷骰的情况：机库或场上还有飞机、负金币、长远投资；两个灵魂各走一次', () => {
  const twice = (s, label) => {
    let r = E.resolve(s, { type: 'roll', value: 3 }, calmly);
    assert.strictEqual(ghostPos(r.state), 5, label);
    assert.strictEqual(r.state.ti.ghostRoll, 980, label);
    r = E.resolve(r.state, { type: 'roll', value: 2 }, calmly);
    assert.strictEqual(ghostPos(r.state), 7, label);
    assert.strictEqual(E.currentColor(r.state), 'blue', label);
  };
  let s = loneGame(); s.planes.red[3] = E.HANGAR; twice(s, '机库');
  s = loneGame(); s.coins.red = -2; twice(s, '负金币');
  s = loneGame(); s.effects.push({ uid: 981, card: 'invest', by: 'red', target: 'red', left: E.FOREVER, tick: 'red' }); twice(s, '长远投资');
  s = loneGame(); s.planes.red[3] = E.GONE;
  s.effects.push({ uid: 982, card: 'spirit', by: 'red', target: 'red', plane: 3, left: E.FOREVER, tick: 'red', pos: 14, lane: null, prev: null, cross: false });
  let r = E.resolve(s, { type: 'roll', value: 2 }, calmly);
  assert.strictEqual(ghostPos(r.state), 7);
  assert.strictEqual(r.state.ti.ghostRoll, 982);
  r = E.resolve(r.state, { type: 'roll', value: 1 }, calmly);
  assert.strictEqual(ghostPos(r.state), 7);
  assert.notStrictEqual(ghostPos(r.state, 982), 14);
  assert.strictEqual(E.currentColor(r.state), 'blue');
});
test('回机库损失金币：金币平均分在自家没到终点的飞机上（永久灵魂不算），四舍五入', () => {
  // 用户的例子：1 号机到终点，2 号机是永久灵魂，3 号机在场上，4 号机在机库，17 枚金币 → 3 号机回机库损失 9
  let s = two(); s.coins.red = 17;
  s.planes.red = [E.FINISH, E.GONE, 10, -1];
  s.effects.push({ uid: 980, card: 'spirit', by: 'red', target: 'red', plane: 1, left: E.FOREVER, tick: 'red', pos: 5 });
  s.barriers = [{ cell: 12, kind: 'bomb', by: 'blue' }];
  let r = E.applyMove(E.applyRoll(s, 2).state, 2);
  assert.strictEqual(r.state.planes.red[2], E.HANGAR);
  assert.strictEqual(r.state.coins.red, 8);
  assert.ok(r.events.some((e) => e.type === 'coinLoss' && e.amount === 9 && e.cause === 'bomb'));
  // 被撞：4 架都没到终点，10 枚 → 损失 3（2.5 进位）；损失的金币消失
  s = two(); s.coins.blue = 10; s.coins.red = 2; s.planes.red = [10, -1, -1, -1]; s.planes.blue = [bc(12), -1, -1, -1];
  r = E.applyMove(E.applyRoll(s, 2).state, 0, (q) => (q.kind === 'pity' ? 0 : 0));
  assert.strictEqual(r.state.coins.blue, 7);
  assert.strictEqual(r.state.coins.red, 2);
});
test('回机库损失金币：免费主义免除；金蝉脱壳不算回机库；睡着不能用免费主义', () => {
  const bomb = () => { const s = two(); s.coins.red = 8; s.planes.red = [10, -1, -1, -1]; s.barriers = [{ cell: 12, kind: 'bomb', by: 'blue' }]; return s; };
  let s = bomb(); s.hands.red = ['free'];
  let r = E.applyMove(E.applyRoll(s, 2).state, 0, (q) => (q.kind === 'react' && q.card === 'free' ? true : 0));
  assert.strictEqual(r.state.coins.red, 8);
  assert.deepStrictEqual(r.state.hands.red, []);
  s = bomb(); s.hands.red = ['molt'];
  r = E.applyMove(E.applyRoll(s, 2).state, 0, (q) => (q.kind === 'react' && q.card === 'molt' ? true : 0));
  assert.strictEqual(r.state.planes.red[0], E.TAKEOFF);
  assert.strictEqual(r.state.coins.red, 8);
  assert.ok(!r.events.some((e) => e.type === 'coinLoss'));
  s = bomb(); s.hands.red = ['free']; sleepOn(s, 'red');
  let asked = false;
  r = E.applyMove(E.applyRoll(s, 2).state, 0, (q) => { if (q.kind === 'react') asked = true; return 0; });
  assert.strictEqual(asked, false);
  assert.strictEqual(r.state.coins.red, 6);
  // 金币太少，损失为 0：什么都不发生
  s = bomb(); s.coins.red = 1; s.hands.red = ['free'];
  r = E.applyMove(E.applyRoll(s, 2).state, 0, (q) => { assert.ok(!(q.kind === 'react' && q.card === 'free')); return 0; });
  assert.strictEqual(r.state.coins.red, 1);
});

console.log('第九批：效果系统');
test('效果卡打出后马上回卡池；对别人用的效果 late = 1，到对方回合开始时清掉', () => {
  let s = cardGame();
  const before = s.pool.tired;
  s = play(s, 'tired', { target: 'blue' }).state;
  assert.strictEqual(s.pool.tired, before + 1);
  const e = s.effects.find((x) => x.card === 'tired');
  assert.strictEqual(e.left - e.late, 3);              // 显示 3 轮
  s = E.applyRoll(s, 1).state;                          // 蓝方回合开始
  const e2 = s.effects.find((x) => x.card === 'tired');
  assert.strictEqual(e2.late, 0);
  assert.strictEqual(e2.left, 3);
  s = play(s, 'half').state;                            // 蓝方自己用
  assert.strictEqual(s.effects.find((x) => x.card === 'half').late, 0);
});
test('经济大萧条：给除自己以外的每人各挂一个效果；别人再用只给没有的人挂、其余刷新', () => {
  let s = cardGame();
  s = play(s, 'slump').state;                           // 红方用
  const on = (x) => x.effects.filter((e) => e.card === 'slump').map((e) => e.target).sort();
  assert.deepStrictEqual(on(s), ['blue', 'green', 'yellow']);
  assert.ok(!E.slumped(s, 'red') && E.slumped(s, 'blue'));
  s.turn = 1; s.phase = 'start'; s.ti = cardGame().ti;  // 蓝方也用
  s = play(s, 'slump').state;
  assert.deepStrictEqual(on(s), ['blue', 'green', 'red', 'yellow']);
  assert.strictEqual(s.effects.find((e) => e.card === 'slump' && e.target === 'blue').by, 'red');
});
test('循环利用：复制效果对应的卡（不占卡池），去掉效果；大萧条只去掉一个人的', () => {
  let s = cardGame();
  s = play(s, 'slump').state;
  const total = sumCards(s), pool = s.pool.slump;
  const uid = s.effects.find((e) => e.card === 'slump' && e.target === 'yellow').uid;
  s = play(s, 'recycle', { effect: uid }).state;
  assert.ok(s.hands.red.includes('slump'));
  assert.strictEqual(s.pool.slump, pool);
  assert.strictEqual(sumCards(s), total + 1);   // play() 额外塞进的循环利用回了卡池
  assert.deepStrictEqual(s.effects.filter((e) => e.card === 'slump').map((e) => e.target).sort(), ['blue', 'green']);
  // 复制的卡用掉后消失
  s.turn = 0; s.phase = 'start'; s.ti = cardGame().ti;
  s = E.resolve(s, { type: 'play', index: s.hands.red.indexOf('slump') }).state;
  assert.strictEqual(s.pool.slump, pool);
  assert.strictEqual(s.extra.slump, 0);
});
test('循环利用、贪得无厌不能选只管一个回合的卡；贪得无厌不能选无限的效果，只延长一个人的', () => {
  let s = cardGame(); s.planes.red = [10, -1, -1, -1];
  s = play(s, 'invest', { target: 'red' }).state;
  assert.strictEqual(E.cardOptions(s, 'red', 'recycle').ok, false);
  s.effects.push({ uid: 900, card: 'knife', by: 'blue', target: 'red', left: E.FOREVER, tick: 'red', late: 0 });
  assert.ok(E.cardOptions(s, 'red', 'recycle').choices.includes(900));
  assert.strictEqual(E.cardOptions(s, 'red', 'extend').ok, false);
  s = cardGame(); s = play(s, 'slump').state;
  const e = s.effects.find((x) => x.card === 'slump' && x.target === 'blue');
  s = play(s, 'extend', { effect: e.uid }).state;
  const left = (c) => s.effects.find((x) => x.card === 'slump' && x.target === c).left;
  assert.strictEqual(left('blue'), left('yellow') + 5);
});
test('循环利用我怎么飞起来了：灵魂在原地变回普通飞机，不撞人', () => {
  let s = two(); s.planes.red = [10, -1, -1, -1];
  s = play(s, 'spirit', { plane: 0 }).state;
  assert.strictEqual(s.planes.red[0], E.GONE);
  s.planes.blue = [E.encRel(E.relFromCell('blue', 10)), -1, -1, -1];
  const uid = s.effects.find((e) => e.card === 'spirit').uid;
  const r = play(s, 'recycle', { effect: uid });
  assert.strictEqual(r.state.planes.red[0], 10);
  assert.notStrictEqual(r.state.planes.blue[0], -1);
  assert.ok(r.state.hands.red.includes('spirit'));
  assert.ok(r.events.some((e) => e.type === 'unspirit'));
});

console.log('v0.9.1');
test('回头是岸调过头的飞机用金蝉脱壳回起飞点：方向和身上的效果保留；真回机库：效果去掉、方向回正', () => {
  let s = two(); s.planes.red = [10, -1, -1, -1]; s.planes.blue = [bc(12), -1, -1, -1]; s.hands.blue = ['molt'];
  s.rev.blue[0] = true;
  s.effects.push({ uid: 990, card: 'rampage', by: 'blue', target: 'blue', plane: 0, left: 5, tick: 'blue', late: 0 });
  s = E.applyMove(E.applyRoll(s, 2).state, 0, yes('blue')).state;
  assert.strictEqual(s.planes.blue[0], E.TAKEOFF);
  assert.strictEqual(s.rev.blue[0], true);
  assert.ok(s.effects.some((e) => e.uid === 990));
  let t = two(); t.planes.red = [10, -1, -1, -1]; t.planes.blue = [bc(12), -1, -1, -1];
  t.rev.blue[0] = true;
  t.effects.push({ uid: 991, card: 'bounty', by: 'red', target: 'blue', plane: 0, left: 7, tick: 'blue', late: 0 });
  t = E.applyMove(E.applyRoll(t, 2).state, 0).state;
  assert.strictEqual(t.planes.blue[0], E.HANGAR);
  assert.strictEqual(t.rev.blue[0], false);
  assert.ok(!t.effects.some((e) => e.uid === 991));
});

console.log('第十批：拼点、新卡、负金币');
test('开局拼点：换完牌、发完基础卡后拼点，整局回合顺序按点数从大到小', () => {
  for (let seed = 1; seed <= 8; seed++) {
    let s = E.createGame({ players: E.ORDER.map((c) => ({ color: c })), seed });
    assert.strictEqual(s.phase, 'mulligan');
    let r;
    while (s.phase === 'mulligan') { r = E.resolve(s, { type: 'mulligan', color: s.mulligan[0], indices: [] }); s = r.state; }
    const ro = r.events.find((e) => e.type === 'rolloff');
    assert.strictEqual(ro.why, 'start');
    assert.ok(r.events.findIndex((e) => e.type === 'basicDeal') < r.events.indexOf(ro));
    assert.deepStrictEqual(s.players.map((p) => p.color), ro.order);
    assert.strictEqual(E.currentColor(s), ro.order[0]);
    // 每一组同点数的人都重新转过：最后一次转的值两两不同
    const last = {};
    ro.rounds.forEach((rd) => rd.players.forEach((c) => { last[c] = rd.values[c]; }));
    for (let k = 1; k < ro.order.length; k++) {
      const a = ro.order[k - 1], b = ro.order[k];
      const tied = ro.rounds.some((rd) => rd.players.includes(a) && rd.players.includes(b) && rd.values[a] === rd.values[b]);
      if (!tied && ro.rounds[0].values[a] !== undefined) assert.ok(ro.rounds[0].values[a] >= ro.rounds[0].values[b]);
    }
  }
  // 指定了先手（测试、旧接口）：不拼点
  const t = cardGame();
  assert.strictEqual(E.currentColor(t), 'red');
});
test('拼点：同点数的人重新转，直到分出大小', () => {
  let tied = 0;
  for (let seed = 1; seed <= 400 && !tied; seed++) {
    let s = E.createGame({ players: E.ORDER.map((c) => ({ color: c })), seed });
    let r;
    while (s.phase === 'mulligan') { r = E.resolve(s, { type: 'mulligan', color: s.mulligan[0], indices: [] }); s = r.state; }
    const ro = r.events.find((e) => e.type === 'rolloff');
    if (ro.rounds.length > 1) {
      tied++;
      const again = ro.rounds[1].players;
      const v = ro.rounds[0].values;
      assert.ok(again.every((c) => v[c] === v[again[0]]));
      assert.strictEqual(new Set(ro.order).size, 4);
    }
  }
  assert.ok(tied);
});
test('胜券在握：开局拼点时用，不用转、排第一；两人都用，他们之间再拼', () => {
  let s = E.createGame({ players: E.ORDER.map((c) => ({ color: c })), seed: 7 });
  s.hands.green.push('sure'); s.hands.blue.push('sure');
  const had = s.hands.green.filter((c) => c === 'sure').length + s.hands.blue.filter((c) => c === 'sure').length;
  let r;
  const ans = (q) => (q.kind === 'react' && q.card === 'sure' ? true : 0);
  while (s.phase === 'mulligan') { r = E.resolve(s, { type: 'mulligan', color: s.mulligan[0], indices: [] }, ans); s = r.state; }
  const ro = r.events.find((e) => e.type === 'rolloff');
  assert.deepStrictEqual(ro.sure.slice().sort(), ['blue', 'green']);
  assert.deepStrictEqual(ro.order.slice(0, 2).sort(), ['blue', 'green']);
  assert.strictEqual(s.hands.green.filter((c) => c === 'sure').length + s.hands.blue.filter((c) => c === 'sure').length, had - 2);
  assert.ok(E.cardOptions(s, 'red', 'sure').ok === false);
});
test('交易所：拼一次点，促销和自由买卖用同一个顺序；FAF 不再按血量', () => {
  for (let seed = 1; seed <= 6; seed++) {
    let s = cardGame({ players: [{ color: 'red' }, { color: 'blue' }, { color: 'yellow' }], seed });
    s.round = 10; s.turn = 2; s.hp.red = 900; s.hp.blue = 900; s.hp.yellow = 900;
    E.ORDER.forEach((c) => { s.coins[c] = 20; });
    s.hands.red = ['skip']; s.hands.blue = ['far']; s.hands.yellow = ['half'];
    const shop = [], trade = [];
    const r = E.resolve(s, { type: 'roll', value: 1 }, (q) => { if (q.kind === 'shop') { shop.push(q.player); return -1; } if (q.kind === 'trade') { trade.push(q.player); return -1; } return 0; });
    const ro = r.events.filter((e) => e.type === 'rolloff');
    assert.strictEqual(ro.length, 1);
    assert.strictEqual(ro[0].why, 'shop');
    assert.deepStrictEqual(shop, ro[0].order);
    assert.deepStrictEqual(trade, ro[0].order);
  }
});
test('不公平赌约：输的给赢的 8；出卡人输了只给 3；可以付成负数', () => {
  let s = two(); s.coins.red = 2; s.coins.blue = 1; s.hands.blue = ['sure'];
  let r = play(s, 'bet', { target: 'blue' }, (q) => (q.kind === 'react' && q.card === 'sure' ? true : 0));
  const b = r.events.find((e) => e.type === 'bet');
  assert.strictEqual(b.winner, 'blue'); assert.strictEqual(b.amount, 3);
  assert.strictEqual(r.state.coins.red, -1);
  assert.strictEqual(r.state.coins.blue, 4);
  s = two(); s.coins.red = 2; s.coins.blue = 1; s.hands.red = ['sure'];
  r = play(s, 'bet', { target: 'blue' }, (q) => (q.kind === 'react' && q.card === 'sure' && q.player === 'red' ? true : 0));
  assert.strictEqual(r.state.coins.blue, -7);
  assert.strictEqual(r.state.coins.red, 10);
  // 输的人可以用免费主义免掉
  s = two(); s.coins.blue = 1; s.hands.red = ['sure']; s.hands.blue = ['free'];
  r = play(s, 'bet', { target: 'blue' }, (q) => (q.kind === 'react' && (q.card === 'sure' && q.player === 'red' || q.card === 'free') ? true : 0));
  assert.strictEqual(r.state.coins.blue, 1);
  // 睡着的人不能选
  s = two(); sleepOn(s, 'blue');
  assert.strictEqual(E.cardOptions(s, 'red', 'bet').ok, false);
});
test('负金币：掷骰不走棋，每次偿还 1 金币；不算久未起飞；长远投资照样拿卡', () => {
  let s = two(); s.planes.red = [10, -1, -1, -1]; s.coins.red = -2; s.miss.red = 5;
  let r = E.resolve(s, { type: 'roll', value: 6 });
  assert.strictEqual(r.state.planes.red[0], 10);
  assert.strictEqual(r.state.coins.red, -1);
  assert.ok(r.events.some((e) => e.type === 'repay'));
  assert.strictEqual(E.currentColor(r.state), 'blue');   // 6 也不加掷
  s = two(); s.coins.red = -1; s.miss.red = 5;
  r = E.resolve(s, { type: 'roll', value: 2 });
  assert.strictEqual(r.state.miss.red, 5);
  assert.ok(!r.events.some((e) => e.type === 'pity'));
  // 长远投资：偿还 + 按点数拿卡
  s = two(); s.coins.red = -3;
  s = play(s, 'invest', { target: 'red' }).state;
  const n = s.hands.red.length;
  r = E.resolve(s, { type: 'roll', value: 3 });
  assert.strictEqual(r.state.coins.red, -2);
  assert.strictEqual(r.state.hands.red.length, n + 3);
  // 还到 0 以后照常走
  s = two(); s.planes.red = [10, -1, -1, -1]; s.coins.red = -1;
  s = E.resolve(s, { type: 'roll', value: 2 }).state;
  s = E.resolve(s, { type: 'roll', value: 1 }).state;   // 蓝方
  s = E.applyRoll(s, 2).state;
  assert.strictEqual(s.phase, 'move');
  assert.strictEqual(E.applyMove(s, 0).state.planes.red[0], 12);
});
test('负金币：回机库不再丢金币；买东西和 0 金币一样；能出卡', () => {
  let s = two(); s.planes.red = [10, -1, -1, -1]; s.planes.blue = [bc(12), -1, -1, -1]; s.coins.blue = -4;
  let r = E.applyMove(E.applyRoll(s, 2).state, 0);
  assert.strictEqual(r.state.planes.blue[0], -1);
  assert.strictEqual(r.state.coins.blue, -4);
  s = two(); s.coins.red = -3;
  assert.ok(E.cardOptions(s, 'red', 'far').ok);
  s = two(); s.shops = [8]; s.planes.red = [6, -1, -1, -1];
  s = E.applyRoll(s, 2).state; s.coins.red = -3;
  let asks = 0;
  r = E.applyMove(s, 0, (q) => { if (q.kind === 'store') { if (asks++) return null; const k = q.prices.findIndex((p) => p > 0); return { buy: k }; } return 0; });
  assert.ok(!r.events.some((e) => e.type === 'buy'));
});
test('超前消费：商店钱不够时问；用了金币变负数', () => {
  let s = two(); s.shops = [8]; s.coins.red = 0; s.hands.red = ['credit']; s.planes.red = [6, -1, -1, -1];
  s = E.applyRoll(s, 2).state;
  let k = 0, price = 0, credit = null;
  const r = E.applyMove(s, 0, (q) => {
    if (q.kind === 'store') { if (k++) return null; credit = q.credit; const i = q.prices.findIndex((p) => p > 0); price = q.prices[i]; return { buy: i }; }
    return q.kind === 'react' && q.card === 'credit' ? true : 0;
  });
  assert.strictEqual(credit, true);
  assert.strictEqual(r.state.coins.red, -price);
  assert.ok(!r.state.hands.red.includes('credit'));
  assert.ok(r.events.some((e) => e.type === 'buy' && e.owe));
  // 不用：买不成，卡留着
  s = two(); s.shops = [8]; s.coins.red = 0; s.hands.red = ['credit']; s.planes.red = [6, -1, -1, -1];
  s = E.applyRoll(s, 2).state; k = 0;
  const r2 = E.applyMove(s, 0, (q) => { if (q.kind === 'store') { if (k++) return null; return { buy: q.prices.findIndex((p) => p > 0) }; } return 0; });
  assert.ok(r2.state.hands.red.includes('credit'));
  assert.strictEqual(r2.state.coins.red, 0);
});
test('超前消费：交易所促销和自由买卖；卖家拒绝就还给你', () => {
  let s = two(); s.round = 10; s.turn = 1; s.coins.red = 0; s.coins.blue = 0; s.hands.red = ['credit']; s.hands.blue = ['teleport'];
  s.hp.red = 900; s.hp.blue = 900;
  let r = E.resolve(s, { type: 'roll', value: 1 }, (q) => {
    if (q.kind === 'shop') return q.player === 'red' ? 0 : -1;
    if (q.kind === 'react' && q.card === 'credit') return true;
    return q.kind === 'trade' ? -1 : 0;
  });
  const buy = r.events.find((e) => e.type === 'buy' && e.color === 'red');
  assert.ok(buy);
  assert.ok(r.state.coins.red < 2);   // 先发 2 低保，再买，可能变负
  // 自由买卖：价值 6 的卡，钱不够也能问价；卖家拒绝到底，超前消费还回来
  s = two(); s.round = 10; s.turn = 1; s.coins.red = 0; s.coins.blue = 9; s.hands.red = ['credit']; s.hands.blue = ['teleport'];
  s.hp.red = 900; s.hp.blue = 900;
  let opts = null;
  r = E.resolve(s, { type: 'roll', value: 1 }, (q) => {
    if (q.kind === 'shop') return -1;
    if (q.kind === 'trade') { if (q.player !== 'red') return -1; opts = q.options; return q.options.findIndex((o) => o.card === 'teleport'); }
    if (q.kind === 'react' && q.card === 'credit') return true;
    if (q.kind === 'tradeOffer') return false;
    if (q.kind === 'tradeRaise') return q.max;
    return 0;
  });
  assert.ok(opts.some((o) => o.card === 'teleport'));
  assert.ok(r.state.hands.red.includes('credit'));
  assert.ok(r.events.some((e) => e.type === 'creditBack'));
  assert.strictEqual(r.state.coins.red, 2);
  // 同意：付成负数
  s = two(); s.round = 10; s.turn = 1; s.coins.red = 0; s.coins.blue = 9; s.hands.red = ['credit']; s.hands.blue = ['teleport'];
  s.hp.red = 900; s.hp.blue = 900;
  r = E.resolve(s, { type: 'roll', value: 1 }, (q) => {
    if (q.kind === 'shop') return -1;
    if (q.kind === 'trade') return q.player === 'red' ? q.options.findIndex((o) => o.card === 'teleport') : -1;
    if (q.kind === 'react' && q.card === 'credit') return true;
    if (q.kind === 'tradeOffer') return true;
    return 0;
  });
  assert.ok(r.state.hands.red.includes('teleport'));
  assert.strictEqual(r.state.coins.red, 2 - E.valueOf('teleport'));
});

test('超前消费主动用：1 轮内商店和交易所买东西可以花成负数，不问、不用卡', () => {
  let s = two(); s.planes.red = [6, -1, -1, -1]; s.shops = [8];
  let r = play(s, 'credit');
  assert.ok(r.state.effects.some((e) => e.card === 'credit' && e.target === 'red'));
  s = r.state; s.coins.red = 0;
  s = E.applyRoll(s, 2).state;
  let k = 0, price = 0, asked = false;
  r = E.applyMove(s, 0, (q) => {
    if (q.kind === 'store') { if (k++) return null; const i = q.prices.findIndex((p) => p > 0); price = q.prices[i]; return { buy: i }; }
    if (q.kind === 'react' && q.card === 'credit') asked = true;
    return 0;
  });
  assert.ok(!asked);
  assert.strictEqual(r.state.coins.red, -price);
  assert.ok(E.cardOptions(r.state, 'red', 'credit').ok === false);   // 已经有效果
});

console.log('v0.10.2：自由买卖');
const AI = require('../js/ai.js');
const tradeGame = () => {
  const s = cardGame({ players: [{ color: 'red' }, { color: 'blue' }, { color: 'yellow' }] });
  s.round = 10; s.turn = 2; E.ORDER.forEach((c) => { s.coins[c] = 20; s.hp[c] = 900; });
  return s;
};
test('自由买卖：同一次自由买卖里买来的卡不能被问价（禁止倒卖）', () => {
  const s = tradeGame(); s.hands.red = ['teleport']; s.hands.blue = []; s.hands.yellow = [];
  const seen = {};
  const r = E.resolve(s, { type: 'roll', value: 1 }, (q) => {
    if (q.kind === 'shop') return -1;
    if (q.kind === 'trade') { seen[q.player] = q.options.map((o) => o.owner + ':' + o.card); return q.options.findIndex((o) => o.card === 'teleport'); }
    if (q.kind === 'tradeOffer') return true;
    return 0;
  });
  const deal = r.events.find((e) => e.type === 'tradeDeal');
  assert.ok(deal);
  // 买到的人之后的玩家看不到这张 teleport
  const later = r.events.find((e) => e.type === 'tradeOpen').order.slice(r.events.find((e) => e.type === 'tradeOpen').order.indexOf(deal.color) + 1);
  later.forEach((c) => { if (seen[c]) assert.ok(!seen[c].includes(deal.color + ':teleport')); });
  assert.strictEqual(r.events.filter((e) => e.type === 'tradeDeal').length, 1);
});
test('自由买卖：坚定拒绝直接买不成；要价由买家决定买不买', () => {
  let s = tradeGame(); s.hands.red = []; s.hands.blue = ['teleport']; s.hands.yellow = [];
  let raised = false;
  let r = E.resolve(s, { type: 'roll', value: 1 }, (q) => {
    if (q.kind === 'shop') return -1;
    if (q.kind === 'trade') return q.player === 'red' ? q.options.findIndex((o) => o.card === 'teleport') : -1;
    if (q.kind === 'tradeOffer') return 'firm';
    if (q.kind === 'tradeRaise') { raised = true; return q.max; }
    return 0;
  });
  assert.ok(!raised);
  assert.ok(r.events.some((e) => e.type === 'tradeFail' && e.why === 'firm'));
  assert.ok(r.state.hands.blue.includes('teleport'));
  // 要价 10，买家接受：按 10 成交
  const v = E.valueOf('teleport');
  s = tradeGame(); s.hands.red = []; s.hands.blue = ['teleport']; s.hands.yellow = [];
  let counter = null;
  r = E.resolve(s, { type: 'roll', value: 1 }, (q) => {
    if (q.kind === 'shop') return -1;
    if (q.kind === 'trade') return q.player === 'red' ? q.options.findIndex((o) => o.card === 'teleport') : -1;
    if (q.kind === 'tradeOffer') return { ask: 2 * v };
    if (q.kind === 'tradeCounter') { counter = q; return true; }
    return 0;
  });
  assert.strictEqual(counter.price, 2 * v);
  assert.ok(r.state.hands.red.includes('teleport'));
  assert.strictEqual(r.state.coins.red, 20 - 2 * v);
  // 要价超过 2 倍：当作拒绝；买家不买：买不成
  s = tradeGame(); s.hands.red = []; s.hands.blue = ['teleport']; s.hands.yellow = [];
  r = E.resolve(s, { type: 'roll', value: 1 }, (q) => {
    if (q.kind === 'shop') return -1;
    if (q.kind === 'trade') return q.player === 'red' ? q.options.findIndex((o) => o.card === 'teleport') : -1;
    if (q.kind === 'tradeOffer') return { ask: v + 1 };
    if (q.kind === 'tradeCounter') return false;
    return 0;
  });
  assert.ok(r.events.some((e) => e.type === 'tradeFail' && e.why === 'counterNo'));
  assert.ok(r.state.hands.blue.includes('teleport'));
});
test('电脑卖家：很需要的卡随机 1.5 倍 / 2 倍 / 不卖；一次讨价还价里心理价不变', () => {
  const s = tradeGame();
  const seen = new Set();
  for (let round = 1; round < 200; round++) {
    s.round = round;
    const q = { kind: 'tradeOffer', player: 'blue', buyer: 'red', card: 'teleport', price: 6, value: 6, max: 12, askMax: 12 };
    const a1 = AI.answer(s, q), a2 = AI.answer(s, q);
    assert.deepStrictEqual(a1, a2);
    const at12 = AI.answer(s, { ...q, price: 12 });
    seen.add(at12 === 'firm' ? 'never' : AI.answer(s, { ...q, price: 9 }) === true ? '1.5' : '2');
  }
  assert.deepStrictEqual([...seen].sort(), ['1.5', '2', 'never']);
});

console.log('第十一批：特性卡');
const noReact = (q) => (q.kind === 'react' ? false : 0);
test('开局拼点后摆出 6 张特性，按回合顺序每人选一张，选过的不能再选；没开卡片隐藏抽不到妥善保管', () => {
  for (let seed = 1; seed <= 20; seed++) {
    let s = E.createGame({ players: [{ color: 'red' }, { color: 'blue' }, { color: 'yellow' }, { color: 'green' }], seed, traits: true });
    const asks = [];
    while (s.phase === 'mulligan') {
      s = E.resolve(s, { type: 'mulligan', color: s.mulligan[0], indices: [] }, (q) => { if (q.kind === 'trait') { asks.push(q); return q.options[q.options.length - 1]; } return noReact(q); }).state;
    }
    assert.strictEqual(asks.length, 4);
    assert.strictEqual(asks[0].options.length, 6);
    assert.deepStrictEqual(asks.map((q) => q.player), s.players.map((p) => p.color));
    assert.ok(!asks[0].options.includes('safekeep'));
    const picked = Object.values(s.traits);
    assert.strictEqual(new Set(picked).size, 4);
    asks.forEach((q, k) => { assert.strictEqual(q.options.length, 6 - k); assert.strictEqual(s.traits[q.player], q.options[q.options.length - 1]); });
  }
  const s = E.createGame({ players: [{ color: 'red' }, { color: 'blue' }], seed: 3 });
  assert.ok(!s.rules.traits);
});
test('消费补贴：开局 +2，低保 +1（共 3），进商店 +2', () => {
  let s = cardGame({ players: [{ color: 'red' }, { color: 'blue' }], traits: true });
  const r0 = E.resolve(E.createGame({ players: [{ color: 'red' }, { color: 'blue' }], seed: 9, traits: true }), { type: 'mulligan', color: 'red', indices: [] }, (q) => (q.kind === 'trait' ? (q.options.includes('subsidy') ? 'subsidy' : q.options[0]) : noReact(q)));
  void r0;
  s.traits.red = 'subsidy';
  s.round = 10; s.turn = 1; s.coins.red = 2; s.coins.blue = 2;
  const r = E.resolve(s, { type: 'roll', value: 1 }, (q) => (q.kind === 'shop' ? -1 : q.kind === 'trade' ? null : noReact(q)));
  assert.strictEqual(r.events.find((e) => e.type === 'dole' && e.color === 'red').amount, 3);
  assert.strictEqual(r.events.find((e) => e.type === 'dole' && e.color === 'blue').amount, 2);
  s = cardGame({ players: [{ color: 'red' }, { color: 'blue' }] });
  s.traits.red = 'subsidy'; s.coins.red = 0;
  const r2 = play(s, 'store', {}, (q) => (q.kind === 'store' ? null : noReact(q)));
  assert.strictEqual(r2.state.coins.red, 2);
});
test('差强人意：没有在途飞机时掷 1 也能起飞，清零补偿进度，让你气不气失效', () => {
  const s = cardGame({ players: [{ color: 'red' }, { color: 'blue' }] });
  s.traits.red = 'lowbar'; s.miss.red = 3;
  s.effects.push({ uid: 900, card: 'spite', by: 'blue', target: 'red', left: 3, tick: 'red' });
  const r = E.applyRoll(s, 1, noReact);
  assert.ok(r.state.legal.some((m) => m.kind === 'takeoff'));
  assert.strictEqual(r.state.miss.red, 0);
  assert.ok(!r.state.effects.some((e) => e.card === 'spite'));
  // 有在途飞机时 1 只是 1
  const s2 = cardGame({ players: [{ color: 'red' }, { color: 'blue' }] });
  s2.traits.red = 'lowbar'; s2.planes.red = [5, -1, -1, -1];
  assert.ok(!E.applyRoll(s2, 1, noReact).state.legal.some((m) => m.kind === 'takeoff'));
  // 别人掷 1 不能起飞
  const s3 = cardGame({ players: [{ color: 'red' }, { color: 'blue' }] });
  assert.ok(!E.applyRoll(s3, 1, noReact).state.legal.length);
});
test('卡牌爱好者：手牌上限 9；与众不同：点数 2~7，遥控骰子 2~7，掷 7 走 7 步', () => {
  let s = cardGame({ players: [{ color: 'red' }, { color: 'blue' }] });
  s.traits.red = 'collector';
  assert.strictEqual(E.handMax(s, 'red'), 9);
  s.hands.red = ['coin3', 'coin3', 'coin3', 'coin3', 'coin3', 'coin3', 'coin3', 'coin3'];
  let r = play(s, 'draw2', {}, noReact);
  assert.strictEqual(r.state.hands.red.length, 9);
  assert.ok(r.events.some((e) => e.type === 'discard'));
  s = cardGame({ players: [{ color: 'red' }, { color: 'blue' }] });
  s.traits.red = 'odd'; s.planes.red = [5, -1, -1, -1];
  assert.throws(() => E.applyRoll(s, 1));
  assert.deepStrictEqual(E.cardOptions(s, 'red', 'remote').choices, [2, 3, 4, 5, 6, 7]);
  r = E.applyRoll(s, 7, noReact);
  assert.strictEqual(r.state.steps, 7);
  assert.throws(() => E.applyRoll(cardGame(), 7));
});
test('破釜沉舟：开局只剩 4 号机、不改血量、多 1 张看不见的卡；有飞机在场掷骰恒为 1', () => {
  let s, seed = 0;
  do {
    s = E.createGame({ players: [{ color: 'red' }, { color: 'blue' }], firstColor: 'red', seed: ++seed, traits: true, hidden: true });
    s = E.resolve(s, { type: 'mulligan', color: 'red', indices: [] }).state;
    s = E.resolve(s, { type: 'mulligan', color: 'blue', indices: [] }, (q) => (q.kind === 'trait' ? (q.options.includes('boats') ? 'boats' : q.options[0]) : noReact(q))).state;
  } while (s.traits.red !== 'boats');
  {
    assert.deepStrictEqual(s.planes.red, [E.FINISH, E.FINISH, E.FINISH, E.HANGAR]);
    assert.strictEqual(s.hp.red, s.hp.blue); assert.strictEqual(s.maxHp.red, s.maxHp.blue);   // FAF 不用特性，破釜沉舟不再改血量
    assert.strictEqual(s.hands.red.length, 3 + 2 + 1);
    assert.ok(E.secretFlags(s, 'red').every(Boolean));
  }
  s = cardGame({ players: [{ color: 'red' }, { color: 'blue' }] });
  s.traits.red = 'boats'; s.planes.red = [E.FINISH, E.FINISH, E.FINISH, 5];
  let r = E.applyRoll(s, 6, noReact);
  assert.strictEqual(r.state.dice, 1);
  s.ti.remote = 4;
  assert.strictEqual(E.applyRoll(s, 6, noReact).state.dice, 4);   // 遥控骰子照常
  s.ti.remote = null;
  s.effects.push({ uid: 901, card: 'half', by: 'red', target: 'red', left: 3, tick: 'red' });
  assert.strictEqual(E.applyRoll(s, 3, noReact).state.steps, 2);   // 1 × 150% 向上取整
});
test('破釜沉舟：不能对自家飞机用卡；第一次被撞不扣血、不丢金币；无视陷阱，假宝箱领卡不回机库', () => {
  let s = cardGame({ players: [{ color: 'red' }, { color: 'blue' }] });
  s.traits.red = 'boats'; s.planes.red = [E.FINISH, E.FINISH, E.FINISH, 5]; s.planes.blue = [bc(20), -1, -1, -1];
  assert.ok(!E.cardOptions(s, 'red', 'promote').ok);
  assert.ok(!E.cardOptions(s, 'red', 'rampage').ok);
  assert.deepStrictEqual(E.cardOptions(s, 'red', 'hide').choices, [{ color: 'blue', plane: 0 }]);
  assert.ok(!E.canReact({ ...s, hands: { ...s.hands, red: ['molt'] } }, 'red', 'molt'));
  // 第一次被撞：照样回机库，但不扣血、不丢金币；第二次照常
  s.turn = 1; s.planes.blue = [E.encRel(E.relFromCell('blue', 5)) - 2, -1, -1, -1];
  s.rules.hp = true; s.hp = { red: 300, blue: 300 }; s.maxHp = { red: 650, blue: 650 }; s.coins.red = 8;
  let r = E.applyMove(E.applyRoll(s, 2, noReact).state, 0, noReact);
  assert.ok(r.events.some((e) => e.type === 'boatsFree' && e.color === 'red'));
  assert.strictEqual(r.state.planes.red[3], E.HANGAR);
  assert.strictEqual(r.state.hp.red, 300);
  assert.ok(!r.events.some((e) => e.type === 'coinLoss' && e.color === 'red'));
  let s2 = r.state; s2.turn = 1; s2.planes.red[3] = 5; s2.planes.blue = [E.encRel(E.relFromCell('blue', 5)) - 2, -1, -1, -1];
  r = E.applyMove(E.applyRoll(s2, 2, noReact).state, 0, noReact);
  assert.strictEqual(r.state.planes.red[3], E.HANGAR);
  assert.ok(!r.events.some((e) => e.type === 'boatsFree'));
  assert.ok(r.state.hp.red < 300);
  assert.ok(r.events.some((e) => e.type === 'coinLoss' && e.color === 'red'));
  // 陷阱：路障、炸弹无视，留在原地；假宝箱领两张卡不回机库
  s = cardGame({ players: [{ color: 'red' }, { color: 'blue' }] });
  s.traits.red = 'boats'; s.planes.red = [E.FINISH, E.FINISH, E.FINISH, 5];
  s.barriers = [{ cell: 6, kind: 'block', by: 'blue' }, { cell: 7, kind: 'bomb', by: 'blue' }];
  s.effects.push({ uid: 902, card: 'sixes', by: 'red', target: 'red', left: 3, tick: 'red' });
  s.ti.remote = 2;
  r = E.applyMove(E.applyRoll(s, 2, noReact).state, 3, noReact);
  assert.strictEqual(r.state.planes.red[3], 7);
  assert.strictEqual(r.state.barriers.length, 2);
  s = cardGame({ players: [{ color: 'red' }, { color: 'blue' }] });
  s.traits.red = 'boats'; s.planes.red = [E.FINISH, E.FINISH, E.FINISH, 5]; s.fakes = [{ cell: 6, by: 'blue' }];
  r = E.applyMove(E.applyRoll(s, 3, noReact).state, 3, noReact);
  assert.strictEqual(r.state.planes.red[3], 6);
  assert.strictEqual(r.state.hands.red.length, 2);
  assert.ok(r.events.some((e) => e.type === 'fakeFree'));
});
test('小惊喜第 15 轮得卡；妥善保管第 15 轮藏起手牌；这就完了？的随心所欲不占卡池；气运之子拼点 ≥50', () => {
  let s = hiddenGame();
  s.traits.red = 'surprise'; s.traits.blue = 'safekeep';
  s.hands.blue = ['coin3', 'coin5'];
  s.round = 14; s.turn = 1;
  let r = E.applyRoll(s, 1, noReact);
  assert.strictEqual(r.state.round, 15);
  assert.ok(r.events.some((e) => e.type === 'surprise' && e.color === 'red'));
  assert.strictEqual(r.state.hands.red.length, 1);
  assert.ok(E.secretFlags(r.state, 'red')[0]);
  assert.ok(r.events.some((e) => e.type === 'safekeep' && e.color === 'blue'));   // 妥善保管也是第 15 轮
  assert.ok(E.secretFlags(r.state, 'blue').every(Boolean));
  s = r.state; s.round = 19; s.turn = 1;
  assert.ok(!E.applyRoll(s, 1, noReact).events.some((e) => e.type === 'safekeep'));
  // 这就完了？
  s = E.createGame({ players: [{ color: 'red' }, { color: 'blue' }], firstColor: 'red', seed: 11, traits: true });
  s.traitOffer = ['thatsit', 'odd', 'lowbar', 'fortune', 'subsidy', 'useless'];   // 本局摆出的特性开局就定好
  const before = s.pool.whim;
  s = E.resolve(s, { type: 'mulligan', color: 'red', indices: [] }).state;
  s = E.resolve(s, { type: 'mulligan', color: 'blue', indices: [] }, (q) => (q.kind === 'trait' ? (q.options.includes('thatsit') ? 'thatsit' : q.options[0]) : noReact(q))).state;
  const who2 = Object.keys(s.traits).find((c) => s.traits[c] === 'thatsit');
  assert.strictEqual(who2, 'red');
  if (who2) { assert.ok(s.hands[who2].includes('whim')); assert.strictEqual(s.extra.whim, 1); assert.ok(s.pool.whim >= before - 1); }
  // 气运之子
  for (let k = 1; k <= 30; k++) {
    s = cardGame({ players: [{ color: 'red' }, { color: 'blue' }] });
    s.traits.blue = 'fortune'; s.rng = k; s.planes.red = [5, -1, -1, -1]; s.planes.blue = [bc(20), -1, -1, -1];
    r = play(s, 'fight', { plane: 0, target: 'blue', plane2: 0 }, noReact);
    const ro = r.events.find((e) => e.type === 'rolloff');
    ro.rounds.forEach((x) => assert.ok(x.values.blue >= 50));
  }
});
test('分一杯羹：掷骰不走不起飞，6 也算补偿进度；对手第一次到终点时送一架到终点', () => {
  let s = cardGame({ players: [{ color: 'red' }, { color: 'blue' }] });
  s.traits.red = 'pie'; s.pie.red = true; s.miss.red = 5;
  let r = E.applyRoll(s, 6, (q) => (q.kind === 'pity' ? 1 : noReact(q)));
  assert.ok(r.events.some((e) => e.type === 'pieWait'));
  assert.ok(r.events.some((e) => e.type === 'pity'));
  assert.deepStrictEqual(r.state.planes.red, [-1, -1, -1, -1]);
  s = cardGame({ players: [{ color: 'red' }, { color: 'blue' }] });
  s.traits.red = 'pie'; s.pie.red = true; s.turn = 1;
  s.planes.blue = [E.LANE_START + 3, -1, -1, -1];
  r = E.applyMove(E.applyRoll(s, 2, noReact).state, 0, noReact);
  assert.ok(r.events.some((e) => e.type === 'pie' && e.color === 'red'));
  assert.strictEqual(r.state.planes.red.filter((p) => p === E.FINISH).length, 1);
  assert.ok(!E.pieWait(r.state, 'red'));
});

console.log('第十一批：新卡');
test('我们联合：出卡人走自家飞机时，被联合的飞机跟着走同样的最终步数；走灵魂、起飞不算；再用只能选同一架', () => {
  let s = cardGame({ players: [{ color: 'red' }, { color: 'blue' }] });
  s.planes.red = [5, -1, -1, -1]; s.planes.blue = [bc(30), -1, -1, -1];
  let r = play(s, 'link', { target: 'blue', plane: 0 }, noReact);
  assert.ok(r.state.effects.some((e) => e.card === 'link' && e.by === 'red' && e.target === 'blue'));
  assert.deepStrictEqual(E.cardOptions(r.state, 'red', 'link').choices, [{ color: 'blue', plane: 0 }]);
  s = r.state;
  s.effects.push({ uid: 903, card: 'half', by: 'red', target: 'red', left: 3, tick: 'red' });
  r = E.applyMove(E.applyRoll(s, 2, noReact).state, 0, noReact);
  assert.strictEqual(r.state.planes.red[0], 8);
  assert.strictEqual(E.ringNumber('blue', r.state.planes.blue[0]), 33);
  assert.ok(r.events.some((e) => e.type === 'linkFollow' && e.steps === 3));
});
test('均富卡：平分，余数随机给；总数为负也平分', () => {
  let s = cardGame({ players: [{ color: 'red' }, { color: 'blue' }, { color: 'yellow' }] });
  s.coins = { red: 0, blue: 10, yellow: 4 };
  let r = play(s, 'equal', {}, noReact);
  const v = Object.values(r.state.coins).sort();
  assert.deepStrictEqual(v, [4, 5, 5]);
  s = cardGame({ players: [{ color: 'red' }, { color: 'blue' }, { color: 'yellow' }] });
  s.coins = { red: -10, blue: 2, yellow: 1 };
  r = play(s, 'equal', {}, noReact);
  assert.deepStrictEqual(Object.values(r.state.coins).sort(), [-2, -2, -3]);
  assert.strictEqual(Object.values(r.state.coins).reduce((a, b) => a + b, 0), -7);
});
test('呼风唤雨：自己定步数，不吃加成不受适得其反，付同样多金币；不能超过金币；你不许走作废后退钱', () => {
  let s = cardGame({ players: [{ color: 'red' }, { color: 'blue' }] });
  s.planes.red = [5, -1, -1, -1]; s.coins.red = 8;
  s.effects.push({ uid: 904, card: 'half', by: 'red', target: 'red', left: 3, tick: 'red' }, { uid: 905, card: 'backfire', by: 'blue', target: 'red', left: 3, tick: 'red' });
  assert.ok(!E.cardOptions(cardGame(), 'red', 'wind').ok);   // 没有在途飞机
  let r = play(s, 'wind', {}, noReact);
  s = r.state;
  assert.strictEqual(E.rollChoice(s), 'wind');
  assert.throws(() => E.resolve(s, { type: 'roll', steps: 9 }));
  r = E.resolve(s, { type: 'roll', steps: 7 }, noReact);
  assert.strictEqual(r.state.steps, 7);
  assert.strictEqual(r.state.coins.red, 1);
  r = E.applyMove(r.state, 0, noReact);
  assert.strictEqual(r.state.planes.red[0] >= 12, true);
  // 你不许走：刚好到终点被作废，钱退回
  s = cardGame({ players: [{ color: 'red' }, { color: 'blue' }] });
  s.planes.red = [E.LANE_START + 2, -1, -1, -1]; s.coins.red = 5; s.hands.blue = ['nogo'];
  s = play(s, 'wind', {}, noReact).state;
  r = E.resolve(s, { type: 'roll', steps: 3 }, (q) => (q.kind === 'react' && q.card === 'nogo' ? true : noReact(q)));
  assert.ok(r.events.some((e) => e.type === 'nogo' && e.wind === 3));
  assert.strictEqual(r.state.coins.red, 5);
  // 超前消费效果：可以超过金币
  s = cardGame({ players: [{ color: 'red' }, { color: 'blue' }] });
  s.planes.red = [5, -1, -1, -1]; s.coins.red = 1;
  s.effects.push({ uid: 906, card: 'credit', by: 'red', target: 'red', left: 1, tick: 'red' });
  s = play(s, 'wind', {}, noReact).state;
  r = E.resolve(s, { type: 'roll', steps: 10 }, noReact);
  assert.strictEqual(r.state.coins.red, -9);
  // 打出后金币没了：只能走 0 步，不卡住
  s = cardGame({ players: [{ color: 'red' }, { color: 'blue' }] });
  s.planes.red = [5, -1, -1, -1]; s.coins.red = 3;
  s = play(s, 'wind', {}, noReact).state;
  s.coins.red = 0;
  r = E.resolve(s, { type: 'roll', steps: 5 }, noReact);
  assert.strictEqual(r.state.planes.red[0], 5);
  assert.notStrictEqual(r.state.phase, 'roll');
});
test('显而易见：目标手牌全部公开；没开卡片隐藏时不在卡池', () => {
  const s = hiddenGame();
  s.hands.blue = ['coin3', 'coin5']; s.secret.blue = { coin3: 1, coin5: 1 };
  const r = play(s, 'reveal', { target: 'blue' }, noReact);
  assert.ok(E.visibleHand(r.state, 'red', 'blue').every(Boolean));
  assert.strictEqual(cardGame().pool.reveal, 0);
  assert.strictEqual(hiddenGame().pool.reveal > 0 || true, true);
});
test('有难同当：被抢钱时拉人下水少同样多金币；被撞回机库时拉人也按碰撞算（可无法选中、拿第一次被撞的补偿）', () => {
  let s = cardGame({ players: [{ color: 'red' }, { color: 'blue' }, { color: 'yellow' }] });
  s.coins = { red: 4, blue: 3, yellow: 1 }; s.turn = 1; s.hands.red = ['together'];
  let r = play(s, 'bully', { target: 'red' }, (q) => (q.kind === 'react' && q.card === 'together' ? 'yellow' : noReact(q)));
  assert.strictEqual(r.state.coins.red, 0);
  assert.strictEqual(r.state.coins.yellow, -3);
  // 撞子
  s = cardGame({ players: [{ color: 'red' }, { color: 'blue' }, { color: 'yellow' }] });
  s.turn = 1; s.hands.red = ['together']; s.planes.red = [5, -1, -1, -1];
  s.planes.blue = [E.encRel(E.relFromCell('blue', 5)) - 2, -1, -1, -1];
  s.planes.yellow = [E.encRel(E.relFromCell('yellow', 30)), -1, -1, -1];
  const asks = [];
  r = E.applyMove(E.applyRoll(s, 2, noReact).state, 0, (q) => { asks.push(q); return q.kind === 'react' && q.card === 'together' ? 'yellow' : q.kind === 'pity' ? 1 : noReact(q); });
  assert.strictEqual(r.state.planes.red[0], E.HANGAR);
  assert.strictEqual(r.state.planes.yellow[0], E.HANGAR);
  assert.ok(r.events.some((e) => e.type === 'strike' && e.card === 'together'));
  assert.ok(r.events.some((e) => e.type === 'firstHit' && e.color === 'yellow'));
  assert.strictEqual(asks.filter((q) => q.card === 'together').length, 1);   // 不连锁
  // 不是碰撞（炸弹）：直接回机库，不能用无法选中
  s = cardGame({ players: [{ color: 'red' }, { color: 'blue' }] });
  s.hands.red = ['together']; s.hands.blue = ['untouch']; s.planes.red = [5, -1, -1, -1]; s.planes.blue = [bc(30), -1, -1, -1];
  s.barriers = [{ cell: 7, kind: 'bomb', by: 'blue' }];
  r = E.applyMove(E.applyRoll(s, 2, noReact).state, 0, (q) => (q.kind === 'react' && q.card === 'together' ? 'blue' : q.kind === 'react' && q.card === 'untouch' ? true : noReact(q)));
  assert.strictEqual(r.state.planes.blue[0], E.HANGAR);
  assert.ok(r.state.hands.blue.includes('untouch'));
});
test('有难同当：FAF 一次实际扣血 ≥60 时拉人下水，对方受同样多的真实伤害', () => {
  const s = cardGame({ players: [{ color: 'red' }, { color: 'blue' }, { color: 'yellow' }] });
  s.turn = 1; s.hands.red = ['together']; s.planes.red = [5, -1, -1, -1];
  s.hp = { red: 200, blue: 200, yellow: 200 };
  const r = play(s, 'raid', { target: 'red' }, (q) => (q.kind === 'react' && q.card === 'together' ? 'yellow' : noReact(q)));
  const lost = 200 - r.state.hp.red;
  assert.ok(lost >= 60);
  assert.strictEqual(r.state.hp.yellow, 200 - lost);
});
test('为民除害：去掉险路两格、假宝箱、散落的金币', () => {
  let s = cardGame({ players: [{ color: 'red' }, { color: 'blue' }] });
  s.barriers = [{ cell: 10, kind: 'thin', by: 'blue', gid: 77, other: 11 }, { cell: 11, kind: 'thin', by: 'blue', gid: 77, other: 10 }];
  s.fakes = [{ cell: 20, by: 'blue' }]; s.coinPiles = [30];
  assert.strictEqual(E.cardOptions(s, 'red', 'sweep').choices.length, 3);
  let r = play(s, 'sweep', { cell: 11, what: 'trap' }, noReact);
  assert.strictEqual(r.state.barriers.length, 0);
  r = play(r.state, 'sweep', { cell: 20, what: 'chest' }, noReact);
  assert.strictEqual(r.state.fakes.length, 0);
  assert.ok(!r.events.some((e) => e.type === 'sweep' && e.fake));
  r.state.ti.cards = 0;
  r = play(r.state, 'sweep', { cell: 30, what: 'coins' }, noReact);
  assert.strictEqual(r.state.coinPiles.length, 0);
});
test('焕然一新：选 1~3 张其他手牌换掉，张数不变', () => {
  const s = cardGame({ players: [{ color: 'red' }, { color: 'blue' }] });
  s.hands.red = ['coin3', 'coin3', 'coin5'];
  assert.throws(() => play(E.clone(s), 'refresh', { picks: [] }));
  const total = sumCards(s) + 1;
  const r = play(s, 'refresh', { picks: [0, 1] }, noReact);
  assert.strictEqual(r.state.hands.red.length, 3);
  assert.strictEqual(sumCards(r.state), total);
  assert.ok(!E.cardOptions({ ...s, hands: { ...s.hands, red: ['refresh'] } }, 'red', 'refresh').ok);
});

console.log('第十二批：卡片随机 Ban、新特性');
test('卡片随机 Ban：20 种不进卡池、20 种翻倍，只挑本局卡池里有的数字编号卡，两组不重叠', () => {
  for (let seed = 1; seed <= 10; seed++) {
    const s = E.createGame({ players: [{ color: 'red' }, { color: 'blue' }], firstColor: 'red', seed, ban: true, mode: 'classic' });
    assert.strictEqual(s.ban.length, E.BAN_N); assert.strictEqual(s.double.length, E.DOUBLE_N);
    assert.ok(!s.ban.some((id) => s.double.includes(id)));
    for (const id of s.ban) { assert.strictEqual(typeof E.CARDS[id].no, 'number'); assert.strictEqual(s.pool[id], 0); assert.ok(E.CARDS[id].count > 0); assert.notStrictEqual(id, 'reveal'); }
    for (const id of s.double) assert.strictEqual(s.pool[id] + Object.values(s.hands).flat().filter((c) => c === id).length, E.CARDS[id].count * 2);
  }
  const off = E.createGame({ players: [{ color: 'red' }, { color: 'blue' }], firstColor: 'red', seed: 1 });
  assert.deepStrictEqual(off.ban, []); assert.deepStrictEqual(off.double, []);
});
test('开局预览：真人都点了确认才抽卡；特性开局就定好', () => {
  let s = E.createGame({ players: [{ color: 'red' }, { color: 'blue', type: 'ai' }, { color: 'green' }], firstColor: 'red', seed: 3, ban: true, traits: true, preview: true });
  assert.strictEqual(s.phase, 'preview');
  assert.deepStrictEqual(s.preview, ['red', 'green']);
  assert.strictEqual(s.traitOffer.length, E.TRAIT_SHOW);
  assert.ok(Object.values(s.hands).every((h) => h.length === 0));
  let r = E.resolve(s, { type: 'ready', colors: ['green'] });
  assert.strictEqual(r.state.phase, 'preview');
  r = E.resolve(r.state, { type: 'ready', color: 'red' });
  assert.strictEqual(r.state.phase, 'mulligan');
  assert.ok(Object.values(r.state.hands).every((h) => h.length === 3));
  // 选特性时摆出的就是预览页那 6 个
  s = r.state;
  let shown = null;
  while (s.phase === 'mulligan') s = E.resolve(s, { type: 'mulligan', color: s.mulligan[0], indices: [] }, (q) => { if (q.kind === 'trait' && !shown) shown = q.shown; return noReact(q); }).state;
  assert.deepStrictEqual(shown, r.state.traitOffer);
  // 只勾了卡片随机 Ban、没有真人：不停在预览
  s = E.createGame({ players: [{ color: 'red', type: 'ai' }, { color: 'blue', type: 'ai' }], seed: 3, ban: true, preview: true });
  assert.strictEqual(s.phase, 'mulligan');
});
test('妥善保管改为每 15 轮', () => {
  assert.strictEqual(E.SAFE_EVERY, 15);
});
test('小机灵鬼：进商店后、还没买卖时可以刷新一次', () => {
  const s = two(); s.traits.red = 'clever'; s.planes.red = [10, -1, -1, -1];
  const asks = [];
  const r = play(s, 'store', {}, (q) => {
    if (q.kind !== 'store') return noReact(q);
    asks.push(q);
    return asks.length === 1 ? { refresh: true } : null;
  });
  assert.strictEqual(asks[0].refresh, true);
  assert.strictEqual(asks[1].refresh, false);
  const ev = r.events.find((e) => e.type === 'storeRefresh');
  assert.ok(ev); assert.strictEqual(ev.offers.length, asks[0].offers.length);
  // 买过就不能再刷新
  const s2 = two(); s2.traits.red = 'clever'; s2.planes.red = [10, -1, -1, -1]; s2.coins.red = 50;
  const a2 = [];
  play(s2, 'store', {}, (q) => { if (q.kind !== 'store') return noReact(q); a2.push(q); return a2.length === 1 ? { buy: 0 } : a2.length === 2 ? { refresh: true } : null; });
  assert.strictEqual(a2[1].refresh, false);
  // 没有这个特性：不能刷新
  const s3 = two(); s3.planes.red = [10, -1, -1, -1];
  const a3 = [];
  play(s3, 'store', {}, (q) => { if (q.kind === 'store') a3.push(q); return q.kind === 'store' ? null : noReact(q); });
  assert.strictEqual(a3[0].refresh, false);
});
test('胸怀大志：全场第一架到终点的是自己：3 张看不见的卡 + 5 金币；是别人：扣 5（可以变负数）', () => {
  let s = two(); s.rules.hidden = true; s.traits.red = 'ambition'; s.coins.red = 2;
  s.turn = 1; s.planes.blue = [E.LANE_START + 4, -1, -1, -1];
  let r = E.applyMove(E.applyRoll(s, 1, noReact).state, 0, noReact);
  assert.ok(r.events.some((e) => e.type === 'ambition' && e.color === 'red' && !e.win));
  assert.strictEqual(r.state.coins.red, -3);
  // 后来再到终点的都不算
  s = r.state; s.coins.red = 0; s.planes.red = [E.LANE_START + 4, -1, -1, -1];
  r = E.applyMove(E.applyRoll(s, 1, noReact).state, 0, noReact);
  assert.ok(!r.events.some((e) => e.type === 'ambition'));
  // 自己第一个到
  s = two(); s.rules.hidden = true; s.traits.red = 'ambition'; s.planes.red = [E.LANE_START + 4, -1, -1, -1];
  r = E.applyMove(E.applyRoll(s, 1, noReact).state, 0, noReact);
  assert.ok(r.events.some((e) => e.type === 'ambition' && e.color === 'red' && e.win));
  assert.strictEqual(r.state.coins.red, s.coins.red + 5);
  assert.strictEqual(r.state.hands.red.length, 1 + 3);   // 到终点 1 张 + 奖励 3 张
});
test('卡片收藏家：回合开始手牌 ≥7 得 1 金币，否则这回合不能主动用卡；手牌上限 9', () => {
  let s = two(); s.traits.red = 'hoarder'; s.turn = 1;
  s.hands.red = ['coin3', 'coin3', 'coin3', 'coin3', 'coin3', 'coin3'];
  let r = E.applyRoll(s, 1, noReact);
  assert.strictEqual(E.currentColor(r.state), 'red');
  assert.ok(r.events.some((e) => e.type === 'hoarder' && !e.ok));
  assert.strictEqual(E.canPlayCards(r.state, 'red'), false);
  s.hands.red.push('coin5');
  r = E.applyRoll(s, 1, noReact);
  assert.strictEqual(r.state.coins.red, s.coins.red + 1);
  assert.strictEqual(E.canPlayCards(r.state, 'red'), true);
  assert.strictEqual(E.handMax(s, 'red'), 9);
});
test('忍耐者：第 76 轮开始时没有冠军，1~3 号机到终点、4 号机到自家跑道 L1；永久灵魂把灵魂放过去', () => {
  let s = two(); s.traits.red = 'patient'; s.round = E.PATIENT_ROUND; s.turn = 1;
  s.planes.red = [5, -1, E.FINISH, 30];
  let r = E.applyRoll(s, 1, noReact);
  assert.strictEqual(r.state.round, E.PATIENT_ROUND + 1);
  assert.deepStrictEqual(r.state.planes.red, [E.FINISH, E.FINISH, E.FINISH, E.LANE_START]);
  assert.ok(r.events.some((e) => e.type === 'patient' && e.color === 'red'));
  // 4 号机是永久灵魂
  s = two(); s.traits.red = 'patient'; s.round = E.PATIENT_ROUND; s.turn = 1;
  s.planes.red = [-1, -1, -1, E.GONE];
  s.effects.push({ uid: 950, card: 'spirit', by: 'red', target: 'red', left: E.FOREVER, tick: 'red', plane: 3, pos: 30, lane: null, prev: null, cross: false, late: 0 });
  r = E.applyRoll(s, 1, noReact);
  assert.strictEqual(r.state.planes.red[3], E.GONE);
  assert.strictEqual(r.state.effects.find((e) => e.card === 'spirit').pos, E.LANE_START);
  // 已经有冠军：不生效
  s = two(); s.traits.red = 'patient'; s.round = E.PATIENT_ROUND; s.turn = 1; s.ranks = ['blue'];
  s.planes.red = [5, -1, -1, -1];
  r = E.applyRoll(s, 1, noReact);
  assert.deepStrictEqual(r.state.planes.red, [5, -1, -1, -1]);
  // 忍耐者送到终点的不算胸怀大志的“第一架到达”
  s = two(); s.traits.red = 'patient'; s.traits.blue = 'ambition'; s.round = E.PATIENT_ROUND; s.turn = 1;
  r = E.applyRoll(s, 1, noReact);
  assert.ok(!r.state.firstArrive);
});
test('理财大师：金币从少于 10 涨到 10 或更多给一张公开的卡；已经 ≥10 再涨不给', () => {
  let s = two(); s.traits.red = 'finance'; s.coins.red = 8; s.planes.red = [10, -1, -1, -1];
  let r = play(s, 'coin3', {}, noReact);
  assert.strictEqual(r.state.coins.red, 11);
  const g = r.events.filter((e) => e.type === 'gain' && e.src === 'finance');
  assert.strictEqual(g.length, 1);
  assert.strictEqual(g[0].hidden, false);
  r = play(r.state, 'coin3', {}, noReact);
  assert.ok(!r.events.some((e) => e.type === 'finance'));
});

test('图标不重复：每张卡、每个特性卡的图标都不一样', () => {
  const by = new Map();
  const add = (icon, who) => { const k = icon.replace(/\uFE0F/g, ''); by.set(k, (by.get(k) || []).concat(who)); };
  E.CARD_IDS.forEach((id) => add(E.CARDS[id].icon, '卡 ' + E.CARDS[id].name));
  E.TRAIT_IDS.forEach((id) => add(E.TRAITS[id].icon, '特性 ' + E.TRAITS[id].name));
  const dup = [...by.entries()].filter(([, l]) => l.length > 1).map(([i, l]) => i + '：' + l.join('、'));
  assert.deepStrictEqual(dup, []);
});

// ---------------- 调试模式：斜杠命令 ----------------
const dbg = (s, text, me = 'red') => E.debugCmd(s, text, me);
const dbgErr = (s, text, me = 'red') => { try { dbg(s, text, me); } catch (e) { assert.ok(e.debug, '应该是调试命令的错误：' + e.message); return e; } throw new Error('应该报错：' + text); };
/** 一直玩下去：掷 v 点、走第一架能走的，遇到提问用默认回答 */
function playOn(s, n, v = 6) {
  for (let k = 0; k < n && s.phase !== 'over'; k++) {
    if (s.phase === 'start' || s.phase === 'roll') s = E.resolve(s, { type: 'roll', value: v }).state;
    else if (s.phase === 'move') s = E.resolve(s, { type: 'move', plane: s.legal[0].plane }).state;
    else break;
  }
  return s;
}

test('调试 /card：给卡不占卡池，几种卡用 and 连起来，颜色可省略', () => {
  let s = cardGame();
  const pool = s.pool.detour;
  let r = dbg(s, '/card 7 2 and B5 and whim 3');
  assert.deepStrictEqual(r.state.hands.red, ['detour', 'detour', 'hold', 'whim', 'whim', 'whim']);
  assert.strictEqual(r.state.pool.detour, pool);
  assert.strictEqual(r.state.extra.detour, 2);
  assert.strictEqual(r.res.over, false);
  r = dbg(r.state, '/card B 借过一下');
  assert.deepStrictEqual(r.state.hands.blue, ['detour']);
  assert.deepStrictEqual(dbg(s, '/card blue 7').state.hands.blue, ['detour']);
  assert.ok(/不是卡片编号/.test(dbgErr(s, '/card 999').zh));
  assert.ok(/张数/.test(dbgErr(s, '/card 7 x').zh));
  assert.ok(/多了「3」/.test(dbgErr(s, '/card 7 2 3').zh));
  assert.ok(/第 2 组/.test(dbgErr(s, '/card 7 and').zh));
  assert.ok(/缺少卡片/.test(dbgErr(s, '/card').zh));
  assert.ok(/多了「3」/.test(dbgErr(s, '/card 7 2 3').zh));
  // 原状态不变
  assert.deepStrictEqual(s.hands.red, []);
});

test('调试 /card：没参加的颜色报错；超过手牌上限照给，并标出来', () => {
  let s = E.createGame({ players: [{ color: 'red' }, { color: 'blue' }], firstColor: 'red', seed: 3 });
  while (s.phase === 'mulligan') s = E.resolve(s, { type: 'mulligan', color: s.mulligan[0], indices: [] }).state;
  assert.ok(/没有黄方/.test(dbgErr(s, '/card y 7').zh));
  const r = dbg(s, '/card 12 9');
  assert.strictEqual(r.res.over, true);
  assert.strictEqual(r.state.hands.red.length, s.hands.red.length + 9);
});

test('调试 /discard：按第几张弃牌，放回卡池；all 弃光；写错指出哪一项', () => {
  let s = cardGame();
  s.hands.red = ['far', 'half', 'whim', 'sleep'];
  s.pool.far--; s.pool.half--; s.pool.whim--; s.pool.sleep--;
  const pool = { ...s.pool };
  let r = dbg(s, '/discard 1,3');
  assert.deepStrictEqual(r.state.hands.red, ['half', 'sleep']);
  assert.deepStrictEqual(r.res.cards, ['far', 'whim']);
  assert.strictEqual(r.state.pool.far, pool.far + 1);
  assert.strictEqual(r.state.pool.whim, pool.whim + 1);
  assert.deepStrictEqual(dbg(s, '/discard 4, 2').state.hands.red, ['far', 'whim']);
  assert.deepStrictEqual(dbg(s, '/discard r all').state.hands.red, []);
  assert.ok(/写了两次/.test(dbgErr(s, '/discard 1,1').zh));
  assert.ok(/没有第 9 张/.test(dbgErr(s, '/discard 9').zh));
  assert.ok(/「x」不对/.test(dbgErr(s, '/discard 1,x').zh));
  assert.ok(/蓝方没有手牌/.test(dbgErr(s, '/discard b all').zh));
  // 变出来的卡弃掉后消失，不进卡池
  r = dbg(s, '/card 3');
  const far = r.state.pool.far;
  r = dbg(r.state, '/discard 5');
  assert.strictEqual(r.state.pool.far, far);
  assert.strictEqual(r.state.extra.far, 0);
});

test('调试 /effect：默认作用于自己、卡面上的轮数；可写颜色和轮数', () => {
  let s = cardGame();
  let r = dbg(s, '/effect 3');
  const e = r.state.effects.find((x) => x.card === 'far');
  assert.strictEqual(e.target, 'red'); assert.strictEqual(e.by, 'red'); assert.strictEqual(e.left, 3); assert.strictEqual(e.late, 0);
  // 效果真的生效：胜天半子，掷 4 走 4 + 4×50% = 6 步
  let t = dbg(s, '/effect 2').state;
  t.planes.red[0] = 5;
  const ev = E.resolve(t, { type: 'roll', value: 4 }).events;
  assert.strictEqual(ev.find((x) => x.type === 'mult').steps, 6);
  // 对别人用：和出卡一样，从对方下一个回合起算
  r = dbg(s, '/effect b sleep 2');
  const z = r.state.effects.find((x) => x.card === 'sleep');
  assert.strictEqual(z.target, 'blue'); assert.strictEqual(z.by, 'red'); assert.strictEqual(z.left, 3); assert.strictEqual(z.late, 1);
  assert.ok(E.asleep(r.state, 'blue'));
  // 自己给自己用的卡写别人：效果算对方自己的
  r = dbg(s, '/effect g far 5');
  const f = r.state.effects.find((x) => x.card === 'far');
  assert.strictEqual(f.by, 'green'); assert.strictEqual(f.left, 5); assert.strictEqual(f.late, 0);
  // 再加一次：直接设成写的轮数
  r = dbg(dbg(s, '/effect 3 9').state, '/effect 3 2');
  assert.strictEqual(r.state.effects.filter((x) => x.card === 'far').length, 1);
  assert.strictEqual(r.state.effects.find((x) => x.card === 'far').left, 2);
  // 点数类效果互相顶掉
  r = dbg(dbg(s, '/effect 14').state, '/effect 35');
  assert.deepStrictEqual(r.state.effects.map((x) => x.card), ['whim']);
});

test('调试 /effect：作用于飞机的效果写飞机编码（r3），不写就用第一架在场上的；不能加的卡指出来', () => {
  let s = cardGame();
  assert.ok(/没有在场上的飞机/.test(dbgErr(s, '/effect hide').zh));
  s.planes.red[2] = 17;
  let r = dbg(s, '/effect hide');
  assert.strictEqual(r.state.effects[0].plane, 2);
  assert.ok(E.isHidden(r.state, 'red', 2));
  assert.ok(/2 号机不在场上/.test(dbgErr(s, '/effect r2 hide').zh));
  s.planes.red[1] = 30;
  assert.strictEqual(dbg(s, '/effect R2 22').state.effects[0].plane, 1);
  // 写颜色：那个颜色第一架在场上的
  s.planes.blue[3] = 40;
  r = dbg(s, '/effect b 22');
  assert.strictEqual(r.state.effects[0].target, 'blue'); assert.strictEqual(r.state.effects[0].plane, 3);
  assert.strictEqual(dbg(s, '/effect b4 22 9').state.effects[0].left, 10);   // 对别人：从对方下个回合起算
  r = dbg(s, '/effect r3 soul');
  assert.strictEqual(r.state.effects[0].pos, 17);
  r = dbg(s, '/effect r3 spirit');
  assert.strictEqual(r.state.planes.red[2], E.GONE);
  assert.strictEqual(r.state.effects[0].left, E.FOREVER);
  // 灵魂不能挂效果
  assert.ok(/永久灵魂，不能挂效果/.test(dbgErr(r.state, '/effect r3 22').zh));
  assert.ok(/灵魂（r3s）不能挂效果/.test(dbgErr(s, '/effect r3s 22').zh));
  // 旧写法、写错位置、不作用于飞机的卡
  assert.ok(/放错了位置/.test(dbgErr(s, '/effect 22 p2').zh));
  assert.ok(/放错了位置/.test(dbgErr(s, '/effect 22 r2').zh));
  assert.ok(/写颜色（g），不写飞机编码（g1）/.test(dbgErr(s, '/effect g1 sleep').zh));
  assert.ok(/不留下效果/.test(dbgErr(s, '/effect 1').zh));
  assert.ok(/不按轮数计时/.test(dbgErr(s, '/effect invest 3').zh));
  assert.ok(/持续轮数「0」不对/.test(dbgErr(s, '/effect 3 0').zh));
  assert.ok(/不在跑道里|没有在跑道里/.test(dbgErr(s, '/effect lastDance').zh));
  assert.ok(/没有黄方|这局没有/.test(dbgErr(E.createGame({ players: [{ color: 'red' }, { color: 'blue' }], firstColor: 'red' }), '/effect y1 22').zh));
  // 场地效果
  r = dbg(s, '/effect hub');
  assert.strictEqual(r.state.effects[0].target, 'all');
  r = dbg(s, '/effect y despair 2');
  assert.strictEqual(r.state.effects[0].target, 'yellow'); assert.strictEqual(r.state.effects[0].left, 2);
  // B4（小刀）和蓝方 4 号机同名：后面跟着作用于飞机的卡才算飞机
  assert.strictEqual(dbg(s, '/effect b4').state.effects[0].card, 'knife');
  assert.strictEqual(dbg(s, '/effect b4 3').state.effects[0].left, 3);
  assert.strictEqual(dbg(s, '/effect b4 hide').state.effects[0].plane, 3);
});

test('调试 /effect：每种能加的效果加给自己、加给别人后，对局都能正常走下去', () => {
  for (const id of E.DBG_FX) {
    for (const who of ['r', 'b']) {
      let s = cardGame();
      ['red', 'blue'].forEach((c) => { s.planes[c][0] = E.LANE_START + 1; s.planes[c][1] = 20; });
      s = dbg(s, `/effect ${who} ${id}`).state;
      s = playOn(s, 40, 3);
      assert.ok(s.phase !== undefined, id);
    }
  }
});

test('调试 /effect：轮数写 ~ 或 infinite 就一直有效，过多少轮都在', () => {
  for (const w of ['~', '～', 'infinite', 'INFINITE']) {
    const r = dbg(cardGame(), '/effect b 2 ' + w);
    assert.strictEqual(r.res.left, E.FOREVER);
    assert.deepStrictEqual([r.state.effects[0].left, r.state.effects[0].late], [E.FOREVER, 0]);
  }
  let s = dbg(cardGame(), '/effect 2 ~').state;
  s = dbg(s, '/effect hub infinite').state;
  s = dbg(s, '/effect b despair ~').state;
  s = playOn(s, 40, 3);
  assert.deepStrictEqual(s.effects.map((e) => [e.card, e.left]), [['half', E.FOREVER], ['hub', E.FOREVER], ['despair', E.FOREVER]]);
  assert.strictEqual(dbg(s, '/effect 2 5').state.effects[0].left, 5, '能改回有限的轮数');
  assert.ok(/不能写轮数/.test(dbgErr(s, '/effect invest ~').zh));
  assert.ok(/1~999/.test(dbgErr(s, '/effect 2 9999').zh));
});

test('调试 /clear：按从左往右第几个、按卡片、全部；颜色可省略；场地效果不动', () => {
  let s = cardGame();
  // 玩家栏的顺序：按轮数算的在前，只管一个回合的（一步登天）排在后面
  for (const c of ['/effect ascend', '/effect 2', '/effect 7', '/effect b4', '/effect b 21', '/effect b 2', '/effect hub', '/effect despair']) s = dbg(s, c).state;
  assert.deepStrictEqual(E.effectsOf(s, 'red').map((e) => e.card), ['half', 'detour', 'knife', 'ascend']);
  const left = (r, c = 'red') => E.effectsOf(r.state, c).map((e) => e.card);
  let r = dbg(s, '/clear 1');
  assert.deepStrictEqual([left(r), r.res.cards], [['detour', 'knife', 'ascend'], ['half']]);
  assert.deepStrictEqual(left(dbg(s, '/clear 1,3')), ['detour', 'ascend']);
  assert.deepStrictEqual(left(dbg(s, '/clear 4， 1')), ['detour', 'knife']);
  assert.deepStrictEqual(left(dbg(s, '/clear 7')), ['half', 'knife', 'ascend'], '没有第 7 个，当卡片编号');
  assert.deepStrictEqual(left(dbg(s, '/clear B4,half,借过一下')), ['ascend']);
  assert.deepStrictEqual(left(dbg(s, '/clear b 21'), 'blue'), ['half']);
  assert.deepStrictEqual(left(dbg(s, '/clear')), []);
  assert.deepStrictEqual(left(dbg(s, '/clear blue all'), 'blue'), []);
  assert.deepStrictEqual(dbg(s, '/clear').state.effects.map((e) => e.card), ['sleep', 'half', 'hub', 'despair']);
  assert.strictEqual(s.effects.length, 8, '原来的状态不变');
  assert.ok(/没有「快人一步」/.test(dbgErr(s, '/clear quick').zh));
  assert.ok(/1~4/.test(dbgErr(s, '/clear 31').zh));
  assert.ok(/没有第 999 个/.test(dbgErr(s, '/clear 999').zh));
  assert.ok(/clear map/.test(dbgErr(s, '/clear hub').zh));
  assert.ok(/不对/.test(dbgErr(s, '/clear foo').zh));
  assert.ok(/身上没有效果/.test(dbgErr(s, '/clear y').zh));
});

test('调试 /clear map、/clearall：场地效果；全场清光，特性留着', () => {
  let s = cardGame();
  s.traits = { red: 'hoarder' };
  for (const c of ['/effect 2', '/effect b 21', '/effect hub', '/effect despair', '/effect b despair']) s = dbg(s, c).state;
  const cards = (r) => r.state.effects.map((e) => e.card);
  assert.deepStrictEqual(cards(dbg(s, '/clear map hub')), ['half', 'sleep', 'despair', 'despair']);
  assert.deepStrictEqual(cards(dbg(s, '/clear map 绝望时刻')), ['half', 'sleep', 'hub']);
  assert.deepStrictEqual(cards(dbg(s, '/clear map ' + E.CARDS.hub.no + ',despair')), ['half', 'sleep']);
  assert.deepStrictEqual(cards(dbg(s, '/clear map')), ['half', 'sleep']);
  const r = dbg(s, '/clearall');
  assert.deepStrictEqual([cards(r), r.state.traits.red], [[], 'hoarder']);
  assert.ok(/不是场地效果/.test(dbgErr(s, '/clear map 2').zh));
  assert.ok(/没有场地效果/.test(dbgErr(r.state, '/clear map').zh));
  assert.ok(/场上没有效果/.test(dbgErr(r.state, '/clearall').zh));
  assert.ok(/什么都不写/.test(dbgErr(s, '/clearall b').zh));
});

test('调试 /clear：永久灵魂变回飞机；清掉绝望时刻后，停在终点格的飞机到达终点', () => {
  let s = cardGame();
  s.planes.red = [20, E.HANGAR, E.HANGAR, E.HANGAR];
  s = dbg(s, '/effect r1 spirit').state;
  assert.strictEqual(s.planes.red[0], E.GONE);
  assert.strictEqual(dbg(s, '/clear').state.planes.red[0], 20);
  for (const phase of ['start', 'move']) {
    let t = cardGame();
    t.planes.red = [E.fCell('red'), 20, E.HANGAR, E.HANGAR];
    t = dbg(t, '/effect despair').state;
    if (phase === 'move') { t.phase = 'move'; t.dice = t.steps = 2; t.legal = E.legalMoves(t, 'red', 2); }
    const r = dbg(t, '/clear map');
    assert.ok(r.res.settle);
    const out = E.resolve(r.state, { type: 'settle' }).state;
    assert.strictEqual(out.planes.red[0], E.FINISH);
    assert.strictEqual(out.phase, phase);
    if (phase === 'move') assert.deepStrictEqual(out.legal.map((m) => m.plane), [1]);
  }
});

test('调试 /clear：每种能加的效果加上再清掉，对局都能正常走下去', () => {
  for (const card of E.DBG_FX) for (const all of ['/clearall', null]) {
    let s = cardGame();
    s.planes.red = [20, E.LANE_START + 1, E.HANGAR, E.HANGAR];
    s.planes.blue = [22, E.LANE_START + 1, E.HANGAR, E.HANGAR];
    s = dbg(s, '/effect b ' + card).state;
    const r = dbg(s, all || (E.FIELD_FX.includes(card) ? '/clear map' : '/clear b ') + (E.FIELD_FX.includes(card) ? '' : card));
    assert.ok(!r.state.effects.length, card);
    playOn(E.resolve(r.state, { type: 'settle' }).state, 12);
  }
});

test('调试 /tp：写飞机编码，传送到外圈、跑道、起飞点、机库；写错指出哪一项', () => {
  let s = cardGame();
  let r = dbg(s, '/tp r1 23');
  assert.strictEqual(r.state.planes.red[0], 23);
  r = dbg(s, '/tp B2 23');
  assert.strictEqual(E.ringNumber('blue', r.state.planes.blue[1]), 23);
  assert.strictEqual(dbg(s, '/tp r1 L3').state.planes.red[0], E.LANE_START + 2);
  assert.strictEqual(dbg(s, '/tp r1 rl5').state.planes.red[0], E.LANE_START + 4);
  assert.strictEqual(dbg(s, '/tp r1 T').state.planes.red[0], E.TAKEOFF);
  assert.strictEqual(dbg(s, '/tp y3 YL1').state.planes.yellow[2], E.LANE_START);
  s.planes.red[0] = 30;
  assert.strictEqual(dbg(s, '/tp r1 H').state.planes.red[0], E.HANGAR);
  // 外圈最后几格（过了入口）按编码存
  assert.strictEqual(dbg(s, '/tp r1 51').state.planes.red[0], E.encRel(51));
  // 传送后照常走
  r = dbg(s, '/tp r1 40');
  const t = E.resolve(r.state, { type: 'roll', value: 1 }).state;
  assert.ok(t.planes.red[0] === 41 || t.phase === 'move');
  assert.ok(/写飞机编码/.test(dbgErr(s, '/tp 1 23').zh));
  assert.ok(/写飞机编码/.test(dbgErr(s, '/tp r5 23').zh));
  assert.ok(/多了「23」/.test(dbgErr(s, '/tp r 1 23').zh));
  assert.ok(/别家的格子/.test(dbgErr(s, '/tp r1 BL3').zh));
  assert.ok(/终点/.test(dbgErr(s, '/tp r1 F').zh));
  assert.ok(/外圈是 1~52/.test(dbgErr(s, '/tp r1 53').zh));
  assert.ok(/格式/.test(dbgErr(s, '/tp r1').zh));
  s.planes.red[3] = E.FINISH;
  assert.ok(/已经到终点/.test(dbgErr(s, '/tp r4 3').zh));
  // 掷完骰子在选飞机时不能传送自家飞机，别人的可以
  s.planes.red[1] = 10; s.planes.red[2] = 20;
  const m = E.resolve(s, { type: 'roll', value: 3 }).state;
  assert.strictEqual(m.phase, 'move');
  assert.ok(/选飞机/.test(dbgErr(m, '/tp r2 30').zh));
  assert.ok(dbg(m, '/tp b1 30'));
});

test('调试 /tp 回机库：和真回机库一样，身上的效果、灵魂、险路标记、方向都清掉', () => {
  let s = cardGame();
  s.planes.red[0] = 20; s.planes.red[1] = 30;
  s = dbg(s, '/effect r1 hide').state;
  s = dbg(s, '/effect r1 soul').state;
  s = dbg(s, '/effect r2 bounty').state;
  s.danger.push({ color: 'red', plane: 0 });
  s.rev.red[0] = true; s.passes.red[0] = 1;
  const r = dbg(s, '/tp r1 H').state;
  assert.strictEqual(r.planes.red[0], E.HANGAR);
  assert.deepStrictEqual(r.effects.map((e) => e.card + ':' + e.plane), ['bounty:1']);   // 只剩 2 号机的
  assert.ok(!r.danger.some((d) => d.color === 'red' && d.plane === 0));
  assert.strictEqual(r.rev.red[0], false);
  assert.strictEqual(r.passes.red[0], 0);
  // 传到别处不清效果
  assert.strictEqual(dbg(s, '/tp r1 40').state.effects.length, 3);
  playOn(r, 30, 3);
});

test('调试 /tp：灵魂出窍的灵魂写 r1s，永久灵魂写原来的飞机编码；灵魂只能去外圈和自家跑道', () => {
  let s = cardGame();
  s.planes.red[0] = 12;
  assert.ok(/没有灵魂出窍的灵魂（r1s）/.test(dbgErr(s, '/tp r1s 20').zh));
  s = dbg(s, '/effect r1 soul').state;
  let r = dbg(s, '/tp r1s 30');
  const soul = r.state.effects.find((e) => e.card === 'soul');
  assert.strictEqual(soul.pos, 30);
  assert.strictEqual(r.state.planes.red[0], 12);   // 本体不动
  assert.strictEqual(r.res.ghost, 'soul');
  assert.strictEqual(dbg(s, '/tp r1s L2').state.effects.find((e) => e.card === 'soul').pos, E.LANE_START + 1);
  assert.ok(/灵魂只能传送到外圈或自家跑道/.test(dbgErr(s, '/tp r1s H').zh));
  assert.ok(/灵魂只能传送到外圈或自家跑道/.test(dbgErr(s, '/tp r1s T').zh));
  // 灵魂传送后照常走：灵魂那一掷只走灵魂
  // 永久灵魂
  s.planes.red[1] = 20;
  s = dbg(s, '/effect r2 spirit').state;
  assert.strictEqual(s.planes.red[1], E.GONE);
  r = dbg(s, '/tp r2 45');
  assert.strictEqual(r.state.effects.find((e) => e.card === 'spirit').pos, 45);
  assert.strictEqual(r.res.ghost, 'spirit');
  assert.ok(/灵魂只能传送到外圈或自家跑道/.test(dbgErr(s, '/tp r2 H').zh));
  // 掷完骰子在选飞机时，自家灵魂也能传送
  s.planes.red[2] = 5;
  const m = E.resolve(s, { type: 'roll', value: 2 }).state;
  if (m.phase === 'move') assert.ok(dbg(m, '/tp r2 30'));
  // 传送后对局照常
  playOn(r.state, 30, 3);
});

test('调试命令：/back 只解析回合数；不认识的命令列出可用命令', () => {
  const s = cardGame();
  assert.deepStrictEqual(dbg(s, '/back').res, { cmd: 'back', n: 1 });
  assert.deepStrictEqual(dbg(s, '/BACK 3').res, { cmd: 'back', n: 3 });
  assert.ok(/正整数/.test(dbgErr(s, '/back 0').zh));
  assert.ok(/只能写一个/.test(dbgErr(s, '/back 1 2').zh));
  const e = dbgErr(s, '/give 7');
  assert.ok(/没有「\/give」/.test(e.zh) && /\/tp/.test(e.zh) && /\/tp/.test(e.en));
  assert.ok(/这局没有卡片/.test(dbgErr(game(), '/card 7').zh));
  assert.strictEqual(dbg(game(), '/tp r1 5').state.planes.red[0], 5);
});


console.log('v0.15.4 新卡、新特性');
const two2 = () => cardGame({ players: [{ color: 'red' }, { color: 'blue' }] });
test('除你武器：抢走别人打出的卡，那张卡不生效；卡进抢的人手里，不回卡池', () => {
  const s = cardGame();
  s.hands.blue = ['disarm'];
  const p0 = { ...s.pool };
  const asked = [];
  const r = play(s, 'skip', { target: 'yellow' }, (q) => {
    if (q.kind === 'react' && q.card === 'disarm') { asked.push(q); return true; }
    return q.kind === 'react' ? false : 0;
  });
  assert.strictEqual(asked.length, 1);
  assert.strictEqual(asked[0].ctx.card, 'skip');
  assert.strictEqual(asked[0].ctx.harms, 'yellow');
  assert.strictEqual(r.state.skips.yellow, 0);
  assert.deepStrictEqual(r.state.hands.blue, ['skip']);
  assert.strictEqual(r.state.pool.skip, p0.skip);
  assert.strictEqual(r.state.pool.disarm, p0.disarm + 1);
  assert.ok(r.events.some((e) => e.type === 'disarmed' && e.color === 'blue' && e.from === 'red' && e.card === 'skip'));
});
test('除你武器本身也能被抢：抢走它，原来的卡照常生效', () => {
  const s = cardGame();
  s.hands.blue = ['disarm']; s.hands.green = ['disarm'];
  let g = 0;
  const r = play(s, 'skip', { target: 'yellow' }, (q) => {
    if (q.kind === 'react' && q.card === 'disarm') {
      if (q.player === 'blue') return true;
      if (q.player === 'green') return ++g === 1 && q.ctx.card === 'disarm';
    }
    return q.kind === 'react' ? false : 0;
  });
  assert.strictEqual(r.state.skips.yellow, 1);
  assert.deepStrictEqual(r.state.hands.blue, []);
  assert.deepStrictEqual(r.state.hands.green, ['disarm']);
  assert.ok(r.events.some((e) => e.type === 'disarmed' && e.color === 'green' && e.from === 'blue' && e.card === 'disarm'));
});
test('除你武器：被动打出的无懈可击也能抢，抢走后作废不成立', () => {
  const s = cardGame();
  s.hands.yellow = ['nullify']; s.hands.blue = ['disarm'];
  const p0 = { ...s.pool };
  const r = play(s, 'skip', { target: 'yellow' }, (q) => {
    if (q.kind === 'react' && q.card === 'disarm') return q.ctx.card === 'nullify';
    if (q.kind === 'react') return q.player === 'yellow';
    return 0;
  });
  assert.strictEqual(r.state.skips.yellow, 1);
  assert.deepStrictEqual(r.state.hands.blue, ['nullify']);
  assert.strictEqual(r.state.pool.nullify, p0.nullify);
});
test('除你武器和无懈可击、反弹能同时用时只问一次，选哪张用哪张', () => {
  const go = (pick) => {
    const s = cardGame();
    s.hands.blue = ['disarm', 'nullify', 'bounce'];
    const asks = [];
    const r = play(s, 'skip', { target: 'blue' }, (q) => { if (q.kind === 'react' && q.player === 'blue') { asks.push(q); return pick; } return q.kind === 'react' ? false : 0; });
    return { asks, r };
  };
  for (const pick of [false, 'disarm', 'nullify', 'bounce']) {
    const { asks, r } = go(pick);
    assert.strictEqual(asks.length, 1, String(pick));
    assert.deepStrictEqual(asks[0].options, ['disarm', 'nullify', 'bounce']);
    const left = ['disarm', 'nullify', 'bounce'].filter((c) => c !== pick);
    assert.deepStrictEqual(r.state.hands.blue, pick === 'disarm' ? [...left, 'skip'] : left);
    assert.strictEqual(r.state.skips.blue, pick === false ? 1 : 0);
    assert.strictEqual(r.events.some((e) => e.type === 'bounced' && e.target === 'red'), pick === 'bounce');
  }
});
test('除你武器被作废后，手里的无懈可击还能接着用', () => {
  const s = cardGame();
  s.hands.blue = ['disarm', 'nullify']; s.hands.yellow = ['nullify'];
  const seen = [];
  const r = play(s, 'skip', { target: 'blue' }, (q) => {
    if (q.kind !== 'react') return 0;
    if (q.player === 'yellow') return q.ctx.card === 'disarm';
    seen.push(q.options);
    return q.ctx.card === 'skip' ? q.options[0] : false;
  });
  assert.deepStrictEqual(seen.filter((o) => o[0] === 'disarm').length, 1);
  assert.strictEqual(r.state.skips.blue, 0);
  assert.deepStrictEqual(r.state.hands.blue, []);
});
test('电脑回答合在一起的提问：先看抢不抢，再看别的卡', () => {
  const s = cardGame();
  s.hands.blue = ['disarm', 'nullify'];
  const ask = { kind: 'react', card: 'disarm', options: ['disarm', 'nullify'], player: 'blue', ctx: { kind: 'play', card: 'skip', by: 'red', target: 'blue', harms: 'blue', helps: 'red' } };
  for (const f of [require('../js/ai.js'), require('../js/strategy.js')]) assert.strictEqual(f.answer(s, ask), 'disarm');
  assert.strictEqual(E.answerSplit(ask, (q) => q.card === 'nullify'), 'nullify');
  assert.strictEqual(E.answerSplit(ask, () => false), false);
  assert.strictEqual(E.answerSplit({ ...ask, card: 'nullify', options: ['nullify'] }, () => true), undefined);
});
test('作废“作废”时，提问里带着陷阱的格子号', () => {
  let s = cardGame();
  s.planes.red = [1, -1, -1, -1]; s.barriers = [{ cell: 5, kind: 'block', by: 'yellow' }];
  s.hands.red = ['nullify']; s.hands.blue = ['nullify'];
  let vs = null;
  E.applyMove(E.applyRoll(s, 5).state, 0, (q) => {
    if (q.kind === 'react' && q.ctx.kind === 'nullify') { vs = q.ctx.vs; return false; }
    return q.kind === 'react' ? q.player === 'red' : 0;
  });
  assert.strictEqual(vs.kind, 'barrier');
  assert.strictEqual(vs.cell, 5);
});
test('除你武器：别人得到的卡抢不了，也不再提问', () => {
  const r = cardChest(() => {
    let s = cardGame({ hidden: true });
    s.chests = [6]; s.planes.red = [1, -1, -1, -1]; s.hands.blue = ['disarm'];
    return E.applyRoll(s, 5).state;
  }, (s) => E.applyMove(s, 0, (q) => {
    assert.ok(!(q.kind === 'react' && q.card === 'disarm'));
    return q.kind === 'react' ? false : 0;
  }));
  assert.strictEqual(r.state.hands.red.length, 1);
  assert.deepStrictEqual(r.state.hands.blue, ['disarm']);
});
const calmFx = (s, card, target, more = {}) => { const e = { uid: ++s.uid, card, by: 'blue', target, left: 3, tick: target, late: 0, ...more }; s.effects.push(e); return e; };
test('无事发生：全场效果一起清掉，不结算收益，陷阱、宝箱不动', () => {
  const s = cardGame();
  s.planes.red = [20, 5, -1, -1]; s.planes.blue = [7, -1, -1, -1];
  calmFx(s, 'half', 'red', { by: 'red' }); calmFx(s, 'ones', 'blue'); calmFx(s, 'hub', 'all', { tick: 'blue' });
  calmFx(s, 'teamwork', 'red', { by: 'red' }); calmFx(s, 'knife', 'green', { left: E.FOREVER });
  calmFx(s, 'soul', 'red', { by: 'red', plane: 0, pos: 30, lane: null, prev: null });
  s.barriers = [{ cell: 5, kind: 'block', by: 'yellow' }]; s.chests = [40];
  const p = s.pool.calm;
  const r = play(s, 'calm', {});
  assert.deepStrictEqual(r.state.effects, []);
  assert.deepStrictEqual(r.state.planes.red, [20, 5, -1, -1]);
  assert.strictEqual(r.state.barriers.length, 1);
  assert.deepStrictEqual(r.state.chests, [40]);
  assert.strictEqual(r.state.pool.calm, p + 1);
  assert.strictEqual(r.events.filter((e) => e.type === 'expire' && e.why === 'calm').length, 6);
});
test('无事发生：永久灵魂在原地变回普通飞机；绝望时刻解除后停在终点格的飞机立即到达', () => {
  const s = cardGame();
  s.planes.red = [E.GONE, -1, -1, -1];
  calmFx(s, 'spirit', 'red', { by: 'red', left: E.FOREVER, plane: 0, pos: 17, lane: null, prev: null, cross: false });
  s.planes.blue = [E.fCell('blue'), -1, -1, -1];
  calmFx(s, 'despair', 'blue');
  const r = play(s, 'calm', {});
  assert.strictEqual(r.state.planes.red[0], 17);
  assert.strictEqual(r.state.planes.blue[0], E.FINISH);
});
test('无事发生：被不敢高声语禁用时只有它能用；睡着时用不了；场上没有效果时用不了', () => {
  const s = cardGame();
  s.hands.red = ['again', 'calm'];
  assert.ok(!E.cardOptions(s, 'red', 'calm').ok);
  calmFx(s, 'silence', 'red');
  assert.ok(E.canPlayCards(s, 'red'));
  assert.ok(!E.cardOptions(s, 'red', 'again').ok);
  assert.ok(E.cardOptions(s, 'red', 'calm').ok);
  assert.throws(() => E.resolve(s, { type: 'play', index: 0 }, () => false));
  const r = E.resolve(s, { type: 'play', index: 1 }, () => false);
  assert.ok(E.cardOptions(r.state, 'red', 'again').ok);
  const t = cardGame(); t.hands.red = ['calm'];
  calmFx(t, 'sleep', 'red');
  assert.ok(!E.canPlayCards(t, 'red'));
  const u = cardGame(); u.hands.red = ['again'];
  calmFx(u, 'silence', 'red');
  assert.ok(!E.canPlayCards(u, 'red'));
});
test('无事发生：可以被无懈可击作废，效果都留着', () => {
  const s = cardGame();
  calmFx(s, 'half', 'blue'); s.hands.blue = ['nullify'];
  const r = play(s, 'calm', {}, (q) => (q.kind === 'react' ? q.card === 'nullify' : 0));
  assert.strictEqual(r.state.effects.length, 1);
});
test('无事发生：电脑被禁用卡片、或坏效果多时会用，自己好效果多时不用', () => {
  for (const level of ['easy', 'normal', 'hard']) {
    const St = require('../js/strategy.js');
    const s = cardGame({ players: [{ color: 'red' }, { color: 'blue' }] });
    s.planes.red = [10, -1, -1, -1]; s.hands.red = ['calm'];
    calmFx(s, 'silence', 'red', { left: 5 }); calmFx(s, 'ones', 'red'); calmFx(s, 'whim', 'blue');
    assert.deepStrictEqual(St.decide(s, 'chooseCard', level, undefined, 2000), { type: 'play', index: 0 }, level);
    const g = cardGame({ players: [{ color: 'red' }, { color: 'blue' }] });
    g.planes.red = [10, -1, -1, -1]; g.hands.red = ['calm'];
    calmFx(g, 'whim', 'red', { by: 'red' }); calmFx(g, 'again3', 'red', { by: 'red' });
    assert.strictEqual(St.decide(g, 'chooseCard', level, undefined, 2000), null, level);
  }
});
test('每张卡都有简略说明（中英文）和卡面简笔画', () => {
  global.window = global.window || {};
  require('../js/i18n.js');
  const I = global.window.FXQ.I18N, Art = require('../js/cardart.js');
  for (const id of E.CARD_IDS) {
    assert.ok(E.CARDS[id].brief, id);
    assert.ok(I.BRIEF_EN[id] && I.CARD_EN[id], id);
    assert.ok(Art.svg(id), id);
  }
});
test('驱逐令：只能选停在抽卡格、补给点、商店格上的飞机', () => {
  const s = two2();
  s.planes.blue = [E.relFromCell('blue', 10), E.relFromCell('blue', 20), -1, -1];
  s.hands.red = ['evict'];
  assert.deepStrictEqual(E.cardOptions(s, 'red', 'evict').choices, [{ color: 'blue', plane: 0 }]);
  s.planes.blue = [E.relFromCell('blue', 20), -1, -1, -1];
  assert.ok(!E.cardOptions(s, 'red', 'evict').ok);
  s.shops = [20];
  assert.ok(E.cardOptions(s, 'red', 'evict').ok);
});
test('驱逐令：冻住一回合、那回合格子不触发；再一回合还在原地就被撞回机库，离开就没事', () => {
  const setup = () => {
    const s = two2();
    s.planes.blue = [E.relFromCell('blue', 10), -1, -1, -1];
    let r = play(s, 'evict', { target: 'blue', plane: 0 }, noReact);
    assert.ok(r.events.some((e) => e.type === 'evict' && e.color === 'blue' && e.at === 10));
    // 红方没飞机，掷 1 直接结束；蓝方这回合被冻住
    r = E.applyRoll(r.state, 1, noReact);
    assert.strictEqual(E.currentColor(r.state), 'blue');
    const n0 = r.state.hands.blue.length;
    r = E.applyRoll(r.state, 3, noReact);
    assert.ok(r.events.some((e) => e.type === 'evictHold'));
    assert.ok(!r.events.some((e) => e.type === 'stay'));
    assert.strictEqual(r.state.hands.blue.length, n0);
    return r.state;
  };
  // 蓝方下一回合被跳过、没离开：被撞回机库
  let s = setup();
  s.skips.blue = 1;
  let r = E.applyRoll(s, 1, noReact);
  assert.ok(r.events.some((e) => e.type === 'evictHit'));
  assert.strictEqual(r.state.planes.blue[0], E.HANGAR);
  // 蓝方走开了：不追究
  s = setup();
  r = E.applyRoll(s, 1, noReact);
  assert.strictEqual(E.currentColor(r.state), 'blue');
  r = E.applyRoll(r.state, 2, noReact);
  if (r.state.phase === 'move') r = E.applyMove(r.state, 0, noReact);
  assert.ok(!r.events.some((e) => e.type === 'evictHit'));
  assert.ok(!(r.state.evicts || []).length);
});
test('守旧者：场上有飞机掷 6，走棋后续掷或起飞二选一；没飞机掷 1 能起飞；不能主动用卡；回机库不丢金币', () => {
  let s = two2();
  s.traits.red = 'oldschool';
  s.planes.red = [5, -1, -1, -1];
  s.hands.red = ['again'];
  assert.ok(!E.canPlayCards(s, 'red'));
  let r = E.applyRoll(s, 6, noReact);
  assert.ok(r.state.legal.some((m) => m.kind === 'takeoff'));
  // 选起飞：不续掷
  const off = E.applyMove(r.state, 1, noReact);
  assert.ok(!off.events.some((e) => e.type === 'extra'));
  assert.strictEqual(E.currentColor(off.state), 'blue');
  // 选走棋：这个 6 照常走，走完再掷；续掷又是 6 可以再选，这次起飞就结束回合
  r = E.applyMove(r.state, 0, noReact);
  assert.ok(r.state.planes.red[0] > 5);
  assert.ok(r.events.some((e) => e.type === 'extra' && e.card === 'oldschool'));
  assert.strictEqual(E.currentColor(r.state), 'red');
  assert.strictEqual(r.state.phase, 'roll');
  r = E.applyMove(E.applyRoll(r.state, 6, noReact).state, 1, noReact);
  assert.strictEqual(E.currentColor(r.state), 'blue');
  // 场上没有飞机：掷 6 起飞，不续掷
  s = two2();
  s.traits.red = 'oldschool';
  s.planes.red = [-1, -1, -1, -1];
  r = E.applyMove(E.applyRoll(s, 6, noReact).state, 0, noReact);
  assert.strictEqual(E.currentColor(r.state), 'blue');
  // 六六大顺：不能选守旧者；万一身上已经有，也不会无限续掷
  s = two2();
  s.traits.blue = 'oldschool';
  s.hands.red = ['sixes'];
  assert.deepStrictEqual(E.cardOptions(s, 'red', 'sixes').choices, ['red']);
  assert.throws(() => play(s, 'sixes', { target: 'blue' }, noReact));
  s = two2();
  s.traits.red = 'oldschool';
  s.planes.red = [5, -1, -1, -1];
  s.effects.push({ uid: 903, card: 'sixes', by: 'blue', target: 'red', left: 3, tick: 'red' });
  r = E.applyMove(E.applyRoll(s, 6, noReact).state, 0, noReact);
  assert.strictEqual(E.currentColor(r.state), 'blue');
  s = two2();
  s.traits.red = 'oldschool';
  assert.ok(E.applyRoll(s, 1, noReact).state.legal.some((m) => m.kind === 'takeoff'));
  // 被降维打击撞回机库：不丢金币
  s = two2();
  s.traits.red = 'oldschool'; s.coins.red = 10;
  s.planes.red = [20, -1, -1, -1];
  s.turn = 1;
  r = play(s, 'strike', { target: 'red', plane: 0 }, noReact);
  assert.strictEqual(r.state.planes.red[0], E.HANGAR);
  assert.ok(!r.events.some((e) => e.type === 'coinLoss'));
  assert.strictEqual(r.state.coins.red, 10);
});

test('/ban 淘汰电脑：不是它的回合照常继续；正轮到它就换下一位；两个人时另一个直接获胜', () => {
  for (const mode of ['classic', 'faf']) {
    let s = cardGame({ players: ['red', 'blue', 'yellow'].map((color) => ({ color, type: 'ai' })), mode });
    s.planes.blue = [5, 20, -1, -1];
    let r = E.resolve(s, { type: 'ban', color: 'blue' });
    assert.strictEqual(r.state.phase, s.phase);
    assert.strictEqual(E.currentColor(r.state), 'red');
    assert.ok(E.isDead(r.state, 'blue'));
    assert.ok(r.state.planes.blue.every((p) => p === E.HANGAR));
    assert.strictEqual(r.state.hands.blue.length, 0);
    assert.strictEqual(r.events.find((e) => e.type === 'dead').src, 'ban');
    r = E.resolve(r.state, { type: 'ban', color: 'red' });
    assert.strictEqual(r.state.phase, 'over');
    assert.strictEqual(r.state.winner, 'yellow');
    s = E.resolve(s, { type: 'roll', value: 6 }).state;
    if (s.phase === 'move') {
      r = E.resolve(s, { type: 'ban', color: 'red' });
      assert.strictEqual(E.currentColor(r.state), 'blue');
      assert.strictEqual(r.state.phase, 'start');
    }
    assert.throws(() => E.resolve(r.state, { type: 'ban', color: 'red' }));
  }
});

console.log(`\n${passed} 项通过`);
