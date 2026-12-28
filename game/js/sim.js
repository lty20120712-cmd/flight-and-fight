/*
 * 模拟对弈：让内置电脑自己下完整局，并把很多局汇总成统计。纯逻辑，不碰界面。
 * 浏览器里由 sim-worker.js 在后台线程调用，node 里由 tests/sim.test.js 调用。
 * - schedule(cfg)：按设置排出每一局（种子、座位）
 * - play(job)：下完一局，返回这一局的记录
 * - summarize(games)：把记录汇总成胜率、名次、卡片、特性等统计
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./engine'), require('./strategy'));
  else root.FXQ.Sim = factory(root.FXQ.Engine, root.FXQ.Strategy);
})(globalThis, function (E, S) {
  'use strict';
  const MAX_STEPS = 10000;   // 超过这么多步还没结束就当作出错
  const RULES = ['hidden', 'twoLaps', 'traits', 'ban'];

  /** 固定种子的随机数流（和 tools/arena.js 一样，同一个种子两边下出同一局） */
  function stream(n) {
    return () => {
      n = (Math.imul(n, 1664525) + 1013904223) >>> 0;
      return n / 4294967296;
    };
  }

  /**
   * cfg：{games, seed, mode, rules: {hidden, twoLaps, traits, ban}, levels: [每个座位的难度], rotate, styles}
   * map：自制地图（不传就是经典地图）。
   * rotate：难度在座位间轮换，抵消颜色和位置的影响。轮换一圈用同一个种子。
   */
  function schedule(cfg) {
    const n = cfg.levels.length, turn = cfg.rotate && new Set(cfg.levels).size > 1;
    return Array.from({ length: cfg.games }, (_, i) => {
      const k = turn ? i % n : 0;
      return {
        no: i + 1, seed: (cfg.seed + (turn ? Math.floor(i / n) : i)) >>> 0,
        mode: cfg.mode, rules: cfg.rules, styles: !!cfg.styles, ...(cfg.map ? { map: cfg.map } : {}),
        seats: cfg.levels.slice(k).concat(cfg.levels.slice(0, k)),
      };
    });
  }

  function play(job) {
    const { seed, mode, rules, seats } = job;
    const colors = E.ORDER.slice(0, seats.length);
    const level = (c) => seats[colors.indexOf(c)];
    const die = stream(seed ^ 0x47f5913a);   // 骰子单独一条流，不受搜索次数影响
    const stat = {};
    colors.forEach((c) => { stat[c] = { turns: 0, used: {}, got: {}, hits: 0, wasHit: 0, finished: 0, earned: 0, spent: 0, hpLost: 0 }; });
    const add = (o, id) => { o[id] = (o[id] || 0) + 1; };
    function note(events) {
      for (const ev of events) {
        const me = stat[ev.color];
        if (ev.type === 'card' && me) add(me.used, ev.card);
        else if (ev.type === 'gain' && me) add(me.got, ev.card);
        else if (ev.type === 'finish' && me) me.finished++;
        else if (ev.type === 'coins' && me) { if (ev.delta > 0) me.earned += ev.delta; else me.spent -= ev.delta; }
        else if (ev.type === 'hp' && me && ev.delta < 0) me.hpLost -= ev.delta;
        else if (ev.type === 'capture' || ev.type === 'strike') {
          for (const v of ev.victims || []) {
            if (v.to !== E.HANGAR) continue;   // 金蝉脱壳回了起飞点，不算撞回机库
            if (me && v.color !== ev.color) me.hits++;
            stat[v.color].wasHit++;
          }
        }
      }
    }

    const random = Math.random;
    Math.random = stream(seed ^ 0x75ee1);   // 电脑平分时的随机打破也固定下来
    try {
      // 特性卡只有经典模式有
      let s = E.createGame({ mode, players: colors.map((color) => ({ color, type: 'ai' })), seed, ...rules, traits: !!rules.traits && mode !== 'faf', map: job.map });
      if (job.styles) {
        // 和正式对局一样：大师每局随机一种性格
        const pick = stream(seed ^ 0x3c6ef35f), names = Object.keys(S.STYLES);
        pick();
        s.styles = {};
        colors.forEach((c) => { const id = names[Math.floor(pick() * names.length)]; if (level(c) === 'master') s.styles[c] = id; });
      }
      const styles = s.styles;
      const respond = (q, state) => S.answer(state, q);
      let steps = 0, turn = -1;
      while (s.phase !== 'over') {
        if (++steps > MAX_STEPS) throw new Error('超出行动上限');
        const c = s.phase === 'mulligan' ? s.mulligan[0] : E.currentColor(s);
        const choose = (method, arg) => S.decide(s, method, level(c), arg, Infinity);
        let a = null;
        if (s.phase === 'mulligan') a = { type: 'mulligan', color: c, indices: S.mulligan(s, c) };
        else {
          if (turn !== s.turnNo) { turn = s.turnNo; stat[c].turns++; }
          if (s.phase === 'move') a = { type: 'move', plane: s.legal.length === 1 ? s.legal[0].plane : choose('chooseMove') };
          else {
            if (E.canPlayCards(s, c)) a = choose('chooseCard');
            if (!a) {
              const [lo, hi] = E.dieRange(s, c), roll = () => lo + Math.floor(die() * (hi - lo + 1));
              const kind = E.rollChoice(s);
              if (kind === 'wind') a = { type: 'roll', steps: E.windMax(s, c) > 0 ? choose('chooseSteps') : 0 };
              else if (kind === 'two') { const pair = [roll(), roll()]; a = { type: 'roll', pair, value: choose('chooseRoll', pair) }; }
              else a = { type: 'roll', value: kind ? choose('chooseRoll') : roll() };
            }
          }
        }
        const r = E.resolve(s, a, respond);
        note(r.events);
        // 换完牌：开局手牌没有“得卡”事件，直接按这时的手牌算拿到的卡
        if (s.phase === 'mulligan' && r.state.phase !== 'mulligan') {
          for (const x of colors) { stat[x].got = {}; r.state.hands[x].forEach((id) => add(stat[x].got, id)); }
        }
        s = r.state;
      }
      return {
        no: job.no, seed, seats, colors, order: s.players.map((p) => p.color), traits: { ...s.traits }, styles: { ...(styles || {}) },
        ranks: s.ranks.slice(), dead: s.dead.slice(), rounds: s.round, steps, stat,
      };
    } finally { Math.random = random; }
  }

  // ======================== 统计 ========================
  /** 胜率的 95% 置信区间（Wilson） */
  function interval(wins, n) {
    if (!n) return [0, 1];
    const z = 1.96, p = wins / n, d = 1 + z * z / n;
    const mid = (p + z * z / (2 * n)) / d, half = z * Math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / d;
    return [Math.max(0, mid - half), Math.min(1, mid + half)];
  }
  const sum = (xs) => xs.reduce((a, b) => a + b, 0);

  function summarize(games) {
    const N = games.length ? games[0].seats.length : 0;
    const groups = { level: {}, color: {}, order: {}, trait: {}, style: {} };
    const cards = {};
    const make = (key) => ({ key, n: 0, wins: 0, places: new Array(N).fill(0), dead: 0, turns: 0, used: 0, hits: 0, wasHit: 0, finished: 0, earned: 0, spent: 0, hpLost: 0 });
    for (const g of games) {
      for (const c of g.colors) {
        const st = g.stat[c], place = g.ranks.indexOf(c), win = place === 0, dead = g.dead.includes(c);
        const keys = { level: g.seats[g.colors.indexOf(c)], color: c, order: g.order.indexOf(c) + 1, trait: g.traits[c], style: g.styles[c] };
        const used = sum(Object.values(st.used));
        for (const [kind, key] of Object.entries(keys)) {
          if (key === undefined || key === null) continue;
          const o = groups[kind][key] || (groups[kind][key] = make(key));
          o.n++; o.places[place]++;
          if (win) o.wins++;
          if (dead) o.dead++;
          o.used += used;
          for (const f of ['turns', 'hits', 'wasHit', 'finished', 'earned', 'spent', 'hpLost']) o[f] += st[f];
        }
        // 卡片：用过它的玩家（一局算一次）最后赢了多少，和平均水平比
        for (const id of new Set([...Object.keys(st.used), ...Object.keys(st.got)])) {
          const o = cards[id] || (cards[id] = { key: id, used: 0, got: 0, n: 0, wins: 0 });
          o.used += st.used[id] || 0;
          o.got += st.got[id] || 0;
          if (st.used[id]) { o.n++; if (win) o.wins++; }
        }
      }
    }
    const done = (o) => ({ ...o, rate: o.n ? o.wins / o.n : 0, ci: interval(o.wins, o.n), ...(o.places ? { place: sum(o.places.map((x, i) => x * (i + 1))) / o.n } : {}) });
    const list = (m) => Object.values(m).map(done);
    const rounds = games.map((g) => g.rounds).sort((a, b) => a - b);
    const at = (p) => (rounds.length ? rounds[Math.min(rounds.length - 1, Math.floor(rounds.length * p))] : 0);
    const levels = Object.keys(S.levels);
    return {
      games: games.length, players: N, base: N ? 1 / N : 0,
      rounds: { avg: games.length ? sum(rounds) / games.length : 0, min: rounds[0] || 0, p50: at(0.5), p90: at(0.9), max: rounds[rounds.length - 1] || 0 },
      deadGames: games.filter((g) => g.dead.length).length,
      wipeouts: N ? games.filter((g) => g.dead.length === N - 1).length : 0,
      level: list(groups.level).sort((a, b) => levels.indexOf(a.key) - levels.indexOf(b.key)),
      color: list(groups.color).sort((a, b) => E.ORDER.indexOf(a.key) - E.ORDER.indexOf(b.key)),
      order: list(groups.order).sort((a, b) => a.key - b.key),
      trait: list(groups.trait).sort((a, b) => b.rate - a.rate),
      style: list(groups.style).sort((a, b) => b.rate - a.rate),
      cards: list(cards).sort((a, b) => b.used - a.used),
    };
  }

  /** 对局长短的分布：[{from, to, n}]，大约 count 段，段长取整齐的数 */
  function histogram(values, count = 14) {
    if (!values.length) return [];
    let lo = Infinity, hi = -Infinity;
    for (const v of values) { if (v < lo) lo = v; if (v > hi) hi = v; }
    const raw = (hi - lo + 1) / count;
    const size = [1, 2, 5, 10, 20, 25, 50, 100, 200, 500, 1000].find((x) => x >= raw) || Math.ceil(raw);
    const start = Math.floor(lo / size) * size, bins = [];
    for (let f = start; f <= hi; f += size) bins.push({ from: f, to: f + size - 1, n: 0 });
    for (const v of values) bins[Math.floor((v - start) / size)].n++;
    return bins;
  }

  return { RULES, schedule, play, summarize, interval, histogram };
});
