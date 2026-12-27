// node game/tests/sim.test.js
const assert = require('node:assert/strict');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const E = require('../js/engine'), M = require('../js/sim');
let n = 0;
const test = (name, fn) => { const t = performance.now(); fn(); n++; console.log(`✓ ${name}（${Math.round(performance.now() - t)} ms）`); };
const rules = { hidden: true, twoLaps: true, traits: true, ban: true };
const cfg = (o = {}) => ({ games: 4, seed: 14100, mode: 'classic', rules, levels: ['easy', 'normal'], rotate: true, styles: false, ...o });
const run = (o) => M.schedule(cfg(o)).map(M.play);

test('轮换座位：一圈同一个种子，每种难度坐遍每个位置', () => {
  const jobs = M.schedule(cfg({ games: 6, levels: ['easy', 'hard', 'master'] }));
  assert.deepEqual(jobs.map((j) => j.seed), [14100, 14100, 14100, 14101, 14101, 14101]);
  assert.deepEqual(jobs.slice(0, 3).map((j) => j.seats[0]), ['easy', 'hard', 'master']);
});
test('难度都一样或不轮换时，每局换种子', () => {
  assert.deepEqual(M.schedule(cfg({ levels: ['easy', 'easy'] })).map((j) => j.seed), [14100, 14101, 14102, 14103]);
  assert.deepEqual(M.schedule(cfg({ rotate: false })).map((j) => j.seats.join()), Array(4).fill('easy,normal'));
});
test('同样的设置跑两次，结果完全一样；不改动全局的 Math.random', () => {
  const before = Math.random;
  const once = () => run({ mode: 'faf', styles: true, levels: ['master', 'easy'], games: 1 });
  assert.deepEqual(once(), once());
  assert.equal(Math.random, before);
});
test('和 tools/arena.js 同种子下出同一局', () => {
  const out = execFileSync(process.execPath, [path.join(__dirname, '../tools/arena.js'), '1', 'easy,normal', '14100', 'classic,faf', '4'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  const arena = JSON.parse(out).results;
  const mine = [...run({ games: 2 }), ...run({ mode: 'faf', games: 2 })];
  assert.equal(arena.length, mine.length);
  for (const g of mine) assert.ok(arena.some((a) => a.seed === g.seed && a.seats.join() === g.seats.join() && a.ranks.join() === g.ranks.join() && a.rounds === g.rounds && a.steps === g.steps), `种子 ${g.seed}`);
});
test('四种规则开关都生效', () => {
  const off = { hidden: false, twoLaps: false, traits: false, ban: false };
  for (const r of [off, ...M.RULES.map((k) => ({ ...off, [k]: true }))]) {
    const [g] = run({ rules: r, games: 1 });
    assert.equal(Object.keys(g.traits).length, r.traits ? 2 : 0);
  }
});
test('统计对得上逐局记录', () => {
  const games = run({ mode: 'faf', levels: ['easy', 'easy', 'normal', 'normal'], games: 4, styles: true });
  const s = M.summarize(games);
  const total = (xs, f) => xs.reduce((a, x) => a + x[f], 0);
  assert.equal(s.trait.length, 0);   // FAF 没有特性
  for (const kind of ['level', 'color', 'order']) {
    assert.equal(total(s[kind], 'n'), 16, kind);
    assert.equal(total(s[kind], 'wins'), 4, kind);
    for (const o of s[kind]) assert.equal(o.places.reduce((a, b) => a + b), o.n);
  }
  assert.equal(total(s.cards, 'used'), total(s.color, 'used'));
  assert.equal(total(s.color, 'dead'), games.reduce((a, g) => a + g.dead.length, 0));
  assert.ok(total(s.color, 'wasHit') > 0 && total(s.color, 'hits') <= total(s.color, 'wasHit'));
  assert.ok(s.cards.every((o) => E.CARDS[o.key]));
  assert.ok(total(s.cards, 'got') >= total(s.cards, 'used'));   // 开局手牌也算拿到
  assert.equal(M.histogram(games.map((g) => g.rounds)).reduce((a, b) => a + b.n, 0), 4);
});
test('置信区间', () => {
  const [a, b] = M.interval(50, 100);
  assert.ok(Math.abs(a - 0.4038) < 0.001 && Math.abs(b - 0.5962) < 0.001);
});
console.log(`${n} 项通过`);
