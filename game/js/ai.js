/* 简单电脑玩家：走棋时模拟每个合法行动打分；用卡按一组经验规则 */
(function (root, factory) {
  const api = factory(root.FXQ ? root.FXQ.Engine : require('./engine.js'));
  if (typeof module === 'object' && module.exports) module.exports = api;
  else (root.FXQ = root.FXQ || {}).AI = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (E) {
  'use strict';

  /** 对方飞机在 1..6 格后方、能追上我的风险 */
  function danger(state, color, p) {
    if (!E.isOnRing(p)) return 0;
    const n = E.ringNumber(color, p);
    let risk = 0;
    for (const { color: oc } of state.players) {
      if (oc === color) continue;
      state.planes[oc].forEach((q) => {
        if (q < 0 || q > E.ENTRY) return;
        const on = q === 0 ? E.COLORS[oc].first - 1 : E.ringNumber(oc, q);
        const d = (n - on + E.RING) % E.RING;
        if (d >= 1 && d <= 6 && q + d <= E.ENTRY) risk += 1;
      });
    }
    return risk;
  }

  /** 一架飞机离终点有多近（越大越好）；过了入口要再绕一圈的算得很低，别家跑道里的接近终点 */
  function prog(color, p) {
    if (p < 0) return 0;
    if (p === E.FINISH) return p + 8;
    const r = E.relOf(p);
    if (r !== null) return (r <= E.ENTRY ? r : r - E.RING) + 8;
    const ln = E.laneOf(color, p);
    if (ln) return E.LANE_START + ln.j + 8;
    return p + 8;
  }
  /** 4号机跑两圈：按圈数算进度，第一圈过了入口接着往前算，不会因为绕回 1 号格就以为倒退了 */
  function progOf(state, color, i) {
    let p = state.planes[color][i];
    if (p === E.GONE) {   // 永久灵魂：看灵魂的位置
      const e = state.effects.find((x) => x.card === 'spirit' && x.target === color && x.plane === i);
      if (!e) return 0;
      p = e.pos;
    }
    const ln0 = E.laneOf(color, p);
    if (ln0 && (state.cross && state.cross[color][i])) {   // 四通八达：沿别家跑道往外走，出来在那条跑道的入口
      return E.relFromCell(color, E.entryCell(ln0.lane)) - (ln0.j + 1) + 8;
    }
    if (!E.lapRule(state, color, i) || p < 0) return prog(color, p);
    const L = E.RING;
    if (p === E.FINISH || E.laneOf(color, p)) return prog(color, p) + L;
    const r = E.relOf(p);
    if (r === null) return prog(color, p);
    const n = (state.passes && state.passes[color][i]) || 0;
    if (n === 0) return (r <= E.ENTRY ? r : r - L) + 8;
    if (n === 1 && r >= E.ENTRY) return r + 8;   // 第一次到入口、刚过入口
    return r + L + 8;                            // 第二圈
  }
  const progress = (state, color) => state.planes[color].reduce((a, p, i) => a + progOf(state, color, i), 0);

  // ---------- 蹲补给格 ----------
  // 飞机整回合停在 10/23/36/49 不动，回合结束会再拿 1 张（v0.15.3 起不再 2 选 1；商店格再逛不打折），价值比以前低。
  // 场上有两架以上飞机时（第二条路、笨鸟先飞），留一架蹲在补给格每回合拿卡、另一架往前走，很划算。
  const PARK_STAY = 7;    // 这回合让蹲着的飞机继续蹲，走另一架
  const PARK_SETUP = 6;    // 让一架飞机落到补给格，同时还有别的飞机能走（以后可以蹲着）
  // 卡片商店格停着不动也会再触发，和补给格一样蹲
  const onCardCell = (state, color, p) => E.isOnRing(p) && (E.CARD_CELLS.includes(E.ringNumber(color, p)) || (state.shops || []).includes(E.ringNumber(color, p)));
  /** 拿卡还有多大意义：睡着拿不到；手牌快满就不太值 */
  function cardWorth(state, color) {
    if (!state.rules.cards || E.asleep(state, color)) return 0;
    const n = state.hands[color].length;
    const max = E.handMax(state, color);
    return n >= max ? 0.2 : n >= max - 1 ? 0.6 : 1;
  }
  function parkBonus(before, after, color) {
    const w = cardWorth(before, color);
    if (!w) return 0;
    const b = before.planes[color], a = after.planes[color];
    const moved = b.map((p, i) => p !== a[i]);
    if (!moved.some(Boolean)) return 0;
    let s = 0;
    b.forEach((p, i) => {
      if (moved[i] || !onCardCell(before, color, p)) return;
      s += PARK_STAY;                                   // 走的是别的飞机：这架蹲着，回合结束再抽一次
    });
    a.forEach((p, i) => {
      if (!moved[i] || !onCardCell(after, color, p)) return;
      const others = a.some((q, j) => j !== i && E.isInFlight(q) && !onCardCell(after, color, q));
      if (others) s += PARK_SETUP;                      // 落到补给格，还有别的飞机可以往前走
    });
    return s * w;
  }

  function score(before, after, color, events) {
    if (after.ranks.includes(color) && !before.ranks.includes(color)) return 1e6;
    let s = progress(after, color) - progress(before, color);
    for (const ev of events) {
      if (ev.type === 'capture' && ev.color === color) for (const v of ev.victims) s += 25 + v.from;
      if (ev.type === 'finish' && ev.color === color) s += 40;
      if (ev.type === 'takeoff') s += 6;
      if (ev.type === 'gain' && ev.color === color) s += 4;
      if (ev.type === 'stopped' && ev.color === color) s -= 8;
      if (ev.type === 'bombed' && ev.color === color) s -= 30;
      if (ev.type === 'faked' && ev.color === color) s -= 20;
      if (ev.type === 'molt' && ev.color === color) s -= 4;
      if (ev.type === 'thin' && ev.color === color) s -= 10;
      if (ev.type === 'coins' && ev.color === color && ev.delta > 0) s += ev.delta * 0.8;
      if (ev.type === 'attack' && ev.card === 'crash') s += (ev.color === color ? 0.15 : ev.target === color ? -0.15 : 0) * ev.dmg;   // FAF 撞子伤害
    }
    s += parkBonus(before, after, color);
    after.planes[color].forEach((p, i) => {
      s -= danger(after, color, p) * (6 + prog(color, p) * 0.3);
      s += danger(before, color, before.planes[color][i]) * 0.3 * (before.planes[color][i] === p ? 0 : 6);
    });
    return s;
  }

  /** 电脑只知道自己放的假宝箱：模拟前把别人的假宝箱去掉 */
  function myView(state, color) {
    if (!(state.fakes || []).some((x) => x.by !== color)) return state;
    const v = E.clone(state);
    v.fakes = v.fakes.filter((x) => x.by === color);
    return v;
  }

  function chooseMove(state) {
    const color = E.currentColor(state);
    let best = null, bestScore = -Infinity;
    const view = myView(state, color);
    for (const m of state.legal) {
      const { state: after, events } = E.applyMove(view, m.plane);
      const sc = score(state, after, color, events) + Math.random() * 0.5;
      if (sc > bestScore) { bestScore = sc; best = m.plane; }
    }
    return best;
  }

  // ---------------- 卡片 ----------------
  const VALUE = {
    promote: 10, strike: 9, remote: 7, again3: 7, nullify: 7, sixes: 6, half: 6, far: 6, again: 6,
    untouch: 6, ice: 5, skip: 5, ones: 5, draw2: 5, detour: 4, block: 4, second: 4, recycle: 4, invest: 3,
    whim: 8, teleport: 8, bounce: 7, nogo: 7, stealPro: 6, sleep: 6, hide: 5, boost: 5, steal: 5, localize: 5,
    permit: 4, wrongway: 4, uturn: 4, bomb: 5, thin: 4, backfire: 4, tired: 4, silence: 4, mute: 4, extend: 3, convert: 3,
    twoDice: 6, swap: 6, molt: 6, gift: 4, rotate: 3, fight: 6, regret: 5, rampage: 5, fake: 4, ascend: 5, share: 4, soul: 6, earlyBird: 4,
    quick: 5, punch: 5, guardB: 5, heal: 6, knife: 5, hold: 5, raid: 7, halve: 7, drain: 6, revive: 8, grow: 4, growPro: 5,
    rage: 4, healPro: 6, armor: 4, nimble: 4, desperate: 5,
    spirit: 7, soulUp: 4, store: 4, slump: 4, free: 4, coin3: 3, coin5: 4, coinDrip: 5, emergency: 5, bounty: 4, bully: 4, lastDance: 3,
    teamwork: 5, hub: 3, despair: 4, spite: 4,
    link: 4, equal: 4, wind: 5, reveal: 3, together: 5, sweep: 4, refresh: 3, disarm: 6, evict: 4, calm: 5,
  };
  const val = (c) => VALUE[c] || 3;

  /** 选一个最好的点数（遥控骰子、随心所欲、三心二意）；没有好的返回 null */
  function bestValue(state, color, floor = 30, values = E.dieValues(state, color)) {
    let bestV = null, bestS = floor;
    const lone = E.loneRoll(state, color);
    for (const v of values) {
      let s2 = E.clone(myView(state, color));
      s2.ti.remote = null;
      s2.effects = s2.effects.filter((e) => !(E.DICE_FX.includes(e.card) && e.target === color));
      try {
        if (lone) {   // 只剩永久灵魂：掷完就走了，没有选飞机这一步
          const r = E.resolve(s2, { type: 'roll', value: v }, () => 0);
          const sc = score(s2, r.state, color, r.events);
          if (sc > bestS) { bestS = sc; bestV = v; }
          continue;
        }
        s2 = E.applyRoll(s2, v).state;
        if (s2.phase !== 'move') continue;
        for (const m of s2.legal) {
          const r = E.applyMove(s2, m.plane);
          const sc = score(s2, r.state, color, r.events) + (m.kind === 'takeoff' ? 20 : 0);
          if (sc > bestS) { bestS = sc; bestV = v; }
        }
      } catch (e) { /* 忽略 */ }
    }
    return bestV;
  }
  /** 随心所欲：掷骰时选点数；三心二意：从 options 两个点数里选 */
  function chooseRoll(state, options) {
    const color = E.currentColor(state);
    if (options) return bestValue(state, color, -Infinity, options) || Math.max(...options);
    return bestValue(state, color, -Infinity) || 6;
  }

  /** 按出牌顺序，c 在 color 后面第几位（1 = 紧跟在后面）；给平局定一个对每个座位都一样的顺序 */
  function seatGap(state, color) {
    const n = state.players.length, me = state.players.findIndex((p) => p.color === color);
    return (c) => (state.players.findIndex((p) => p.color === c) - me + n) % n || n;
  }
  /** 选玩家：先按出牌顺序从自己后面排好，再按 key 从大到小排（sort 是稳定的，平局保持座位顺序） */
  const byKey = (state, color, list, key) => { const g = seatGap(state, color); return list.slice().sort((a, b) => g(a) - g(b)).sort((a, b) => key(b) - key(a)); };

  /**
   * 进度最高的对手。进度一样时，选按出牌顺序紧跟在自己后面的那位：
   * 以前总选排在最前面的颜色，开局大家都是 0，所有攻击卡都打向红方（先手胜率明显偏低）
   */
  function leader(state, color) {
    let best = null, bp = -1;
    const n = state.players.length;
    const me = Math.max(0, state.players.findIndex((p) => p.color === color));
    for (let k = 1; k <= n; k++) {
      const c = state.players[(me + k) % n].color;
      if (c === color || E.isOut(state, c)) continue;
      const p = progress(state, c);
      if (p > bp) { bp = p; best = c; }
    }
    return best;
  }

  // ---------------- 血量 ----------------
  /** 用 card 打 target 预计掉多少血（坚守中为 0；rage：自己本回合会先打野蛮） */
  function expectDamage(state, color, target, card, rage) {
    if (state.effects.some((e) => e.card === 'hold' && e.target === target)) return 0;
    if (card === 'halve') return Math.round(state.hp[target] / 2);
    const atk = E.attackValue(state, color, E.ATTACKS[card]) * (rage ? 2 : 1);
    return Math.max(0, atk - E.defense(state, target, color).value);
  }
  const ATTACK_CARDS = ['halve', 'raid', 'drain', 'punch'];
  /** 手里的攻击卡能打出的最大伤害（找目标） */
  function bestAttack(state, color, card, rage) {
    let best = null, bs = 0;
    // 按出牌顺序从自己后面开始看，伤害一样时打紧跟在后面的（以前总打红方）
    const g = seatGap(state, color);
    for (const t of E.activeColors(state).sort((a, b) => g(a) - g(b))) {
      if (t === color) continue;
      const d = expectDamage(state, color, t, card, rage);
      const sc = d + (d >= state.hp[t] ? 200 : 0);   // 能打死的优先
      if (d > 0 && sc > bs) { bs = sc; best = t; }
    }
    return best ? { target: best, score: bs } : null;
  }
  const missing = (state, c) => state.maxHp[c] - state.hp[c];

  /** 对 card 这张卡，返回要打出的行动；不值得打就返回 null */
  function planCard(state, color, idx) {
    const card = state.hands[color][idx];
    const opt = E.cardOptions(state, color, card);
    if (!opt.ok) return null;
    const ps = state.planes[color];
    const fr = state.frozen[color];
    const movable = ps.map((p, i) => i).filter((i) => E.isInFlight(ps[i]) && !fr[i]);
    const lone = E.loneGhost(state, color);   // 只剩永久灵魂：掷骰类的卡直接作用在它身上
    const loneRing = lone && E.isOnRing(lone.pos);
    const onRing = movable.filter((i) => ps[i] >= 0 && ps[i] <= 40);
    const rel = (cc, p) => E.relOf(p);
    const hasHangar = ps.includes(E.HANGAR);
    const lead = leader(state, color);
    const myProg = progress(state, color);
    const leadProg = lead ? progress(state, lead) : 0;
    const act = (extra) => ({ type: 'play', index: idx, ...extra });
    const mine = (c) => state.effects.some((e) => e.card === c && e.target === color);

    switch (card) {
      case 'promote': {
        const cand = opt.choices.filter((i) => ps[i] <= 38).sort((a, b) => ps[a] - ps[b]);
        return cand.length ? act({ plane: cand[0] }) : null;
      }
      case 'evict': {
        // 驱逐令：赶走对手蹲在抽卡格、商店格、补给点上的飞机（跑得最远的那架）
        const foes = opt.choices.filter((v) => v.color !== color).sort((a, b) => state.planes[b.color][b.plane] - state.planes[a.color][a.plane]);
        return foes.length ? act({ target: foes[0].color, plane: foes[0].plane }) : null;
      }
      case 'strike': {
        const best = opt.choices.slice().sort((a, b) => state.planes[b.color][b.plane] - state.planes[a.color][a.plane])[0];
        return best && state.planes[best.color][best.plane] >= 15 ? act({ target: best.color, plane: best.plane }) : null;
      }
      case 'second': return movable.length && hasHangar ? act({}) : null;
      case 'remote': {
        if (state.ti.remote) return null;
        if (!movable.length && hasHangar && !ps.some(E.isInFlight)) return act({ value: 6 });
        if (!movable.length && !lone) return null;
        const bestV = bestValue(state, color);
        return bestV ? act({ value: bestV }) : null;
      }
      case 'sixes':
        if (mine('sixes')) return null;
        if (onRing.length || loneRing || (!ps.some(E.isInFlight) && hasHangar)) return act({ target: color });
        return null;
      case 'again3': case 'again': return (movable.length || lone) && !mine(card) ? act({}) : null;
      case 'half': case 'far': return (onRing.length || loneRing) && !mine(card) ? act({}) : null;
      case 'detour': return onRing.length && !mine('detour') ? act({}) : null;   // 跑道入口格不跳格，快到终点时用也不会跳过跑道
      case 'skip': return lead && leadProg > myProg - 10 ? act({ target: lead }) : null;
      case 'ones':
        return lead && state.planes[lead].some(E.isInFlight) && !state.effects.some((e) => e.card === 'ones' && e.target === lead)
          ? act({ target: lead }) : null;
      case 'block': case 'ice': {
        if (!lead) return null;
        const lp = state.planes[lead];
        const q = lp.filter((p) => p >= 1 && p <= 44).sort((a, b) => b - a)[0];
        if (q === undefined) return null;
        for (const d of [3, 2, 4, 1, 5]) {
          const n = E.ringNumber(lead, q + d);
          if (opt.choices.includes(n)) return act({ cell: n });
        }
        return null;
      }
      case 'draw2': return state.hands[color].length <= 6 ? act({}) : null;
      case 'invest':
        if (!ps.some(E.isInFlight) && state.hands[color].length <= 5) return act({ target: color });
        return null;
      case 'recycle': {
        // 去掉别人给自己的坏效果（顺便拿到这张卡），或者去掉领先者身上的好效果
        const bad = state.effects.find((e) => opt.choices.includes(e.uid) && e.target === color && e.by !== color && ['ones', 'tired', 'backfire', 'slump', 'mute', 'bounty', 'knife'].includes(e.card));
        const good = state.effects.find((e) => opt.choices.includes(e.uid) && e.target === lead && ['half', 'far', 'again3', 'sixes', 'untouch', 'quick', 'whim'].includes(e.card));
        const e = bad || good;
        return e ? act({ effect: e.uid }) : null;
      }
      case 'boost': return movable.length && ps.filter((p) => p === E.HANGAR).length >= 2 ? act({}) : null;
      case 'sleep': case 'backfire': case 'tired':
        return lead && state.planes[lead].some(E.isInFlight) && !state.effects.some((e) => e.card === card && e.target === lead) && opt.choices.includes(lead)
          ? act({ target: lead }) : null;
      case 'mute': {
        // 卡片隐藏时只看得见别人公开的牌
        // 对方手里看得见无懈可击或反弹：他要弃掉一张；否则对领先者用（禁 7 轮）
        const t = opt.choices.find((c2) => E.visibleHand(state, color, c2).some((c3) => c3 === 'nullify' || c3 === 'bounce'));
        if (t) return act({ target: t });
        return lead && opt.choices.includes(lead) && state.hands[lead].length >= 4 && !state.effects.some((e) => e.card === 'mute' && e.target === lead) ? act({ target: lead }) : null;
      }
      case 'silence': {
        const t = byKey(state, color, opt.choices, (c2) => state.hands[c2].length)[0];
        return t && state.hands[t].length >= 3 ? act({ target: t }) : null;
      }
      case 'steal': case 'stealPro': {
        const t = byKey(state, color, opt.choices, (c2) => state.hands[c2].length)[0];
        return t && state.hands[color].length < E.handMax(state, color) - 1 ? act({ target: t }) : null;
      }
      case 'hide': {
        const mineC = opt.choices.filter((v) => v.color === color && E.isOnRing(ps[v.plane]) && danger(state, color, ps[v.plane]) > 0)
          .sort((a, b) => prog(color, ps[b.plane]) - prog(color, ps[a.plane]));
        return mineC.length && !state.effects.some((e) => e.card === 'hide' && e.target === color) ? act({ target: color, plane: mineC[0].plane }) : null;
      }
      case 'teleport': {
        // 把领先对手快进跑道的飞机送到它入口后面一格（要再绕一圈）；否则把自己落后的飞机送到入口前
        if (lead) {
          const v = opt.choices.filter((x) => x.color === lead && (rel(lead, state.planes[lead][x.plane]) || 0) >= E.ENTRY - 19 && (rel(lead, state.planes[lead][x.plane]) || 0) <= E.ENTRY)[0];
          if (v) return act({ target: lead, plane: v.plane, cell: E.ringNumber(lead, E.ENTRY) % E.RING + 1 });
        }
        const own = opt.choices.filter((x) => x.color === color && (rel(color, ps[x.plane]) || 99) <= 25)[0];
        if (own) {
          for (const r of [48, 47, 46]) { const n = E.ringNumber(color, r); if (!E.trapAt(state, n)) return act({ target: color, plane: own.plane, cell: n }); }
        }
        return null;
      }
      case 'whim': return (movable.length || hasHangar) && !mine('whim') ? act({}) : null;
      case 'twoDice': return (movable.length || hasHangar) && !mine('twoDice') && !mine('whim') ? act({}) : null;
      case 'earlyBird':
        return ps.some(E.isInFlight) && ps.filter((p) => p === E.HANGAR).length >= 2 && !mine('earlyBird') ? act({}) : null;
      case 'swap': {
        // 用自己落后的飞机换对手靠前的飞机
        let best = null, bs = 15;
        for (const i of opt.choices) {
          for (const v of opt.enemies) {
            const n2 = E.ringNumber(v.color, state.planes[v.color][v.plane]);
            const mineNew = E.relFromCell(color, n2);
            if (mineNew > E.ENTRY) continue;
            const theirNew = E.relFromCell(v.color, E.ringNumber(color, ps[i]));
            const sc = (mineNew - (E.relOf(ps[i]) || 0)) + ((E.relOf(state.planes[v.color][v.plane]) || 0) - (theirNew > E.ENTRY ? theirNew - E.RING : theirNew));
            if (sc > bs) { bs = sc; best = { plane: i, target: v.color, plane2: v.plane }; }
          }
        }
        return best ? act(best) : null;
      }
      case 'gift': {
        const p = onRing.map((i) => ps[i]).sort((a, b) => b - a)[0];
        if (p === undefined) return null;
        for (const d of [6, 5, 4, 3]) { const n = E.ringNumber(color, p + d); if (p + d <= E.ENTRY && opt.choices.includes(n)) return act({ cell: n }); }
        return null;
      }
      case 'fake': {
        if (!lead) return null;
        const q = state.planes[lead].filter((p) => p >= 1 && p <= 44).sort((a, b) => b - a)[0];
        if (q === undefined) return null;
        for (const d of [4, 3, 5, 2]) { const n = E.ringNumber(lead, q + d); if (opt.choices.includes(n)) return act({ cell: n }); }
        return null;
      }
      case 'rotate': {
        const ring = E.ORDER.filter((c) => state.players.some((p) => p.color === c) && !E.isOut(state, c) && !E.asleep(state, c));
        const k = ring.indexOf(color);
        if (k < 0 || ring.length < 2) return null;
        const prevC = ring[(k - 1 + ring.length) % ring.length];
        return state.hands[prevC].length >= state.hands[color].length + 1 ? act({}) : null;   // 自己用掉这张后手里还有 length-1 张
      }
      case 'fight': {
        const foe = opt.enemies.slice().sort((a, b) => prog(b.color, state.planes[b.color][b.plane]) - prog(a.color, state.planes[a.color][a.plane]))[0];
        const own = opt.choices.slice().sort((a, b) => prog(color, ps[a]) - prog(color, ps[b]))[0];
        if (!foe || own === undefined) return null;
        const gap = prog(foe.color, state.planes[foe.color][foe.plane]) - prog(color, ps[own]);
        // 拼点：手里有胜券在握就稳赢
        return gap > 12 || state.hands[color].includes('sure') ? act({ plane: own, target: foe.color, plane2: foe.plane }) : null;
      }
      case 'regret': {
        const t = byKey(state, color, opt.choices, (c2) => state.hands[c2].length)[0];
        return t && state.hands[t].length >= 3 ? act({ target: t }) : null;
      }
      case 'rampage': {
        // 前方 1..6 格里有对手飞机
        for (const i of opt.choices) {
          if (!E.isOnRing(ps[i]) || fr[i]) continue;
          const n = E.ringNumber(color, ps[i]);
          const near = state.players.some(({ color: oc }) => oc !== color && state.planes[oc].some((q) => E.isOnRing(q) && ((E.ringNumber(oc, q) - n + E.RING) % E.RING) >= 1 && ((E.ringNumber(oc, q) - n + E.RING) % E.RING) <= 6));
          if (near) return act({ plane: i });
        }
        return null;
      }
      case 'ascend':
        return movable.some((i) => { const r = E.relOf(ps[i]); return r !== null && r >= E.ENTRY - 6 && r <= E.ENTRY && !state.rev[color][i]; }) ? act({}) : null;
      case 'share': return state.hands[color].length <= 6 ? act({}) : null;
      case 'soul': {
        const own = opt.choices.filter((i) => { const r = E.relOf(ps[i]); return ps[i] === 0 || (r !== null && r <= 30); })[0];
        return own !== undefined ? act({ plane: own }) : null;
      }
      case 'wrongway': {
        if (!lead) return null;
        const v = opt.choices.filter((x) => x.color === lead && (rel(lead, state.planes[lead][x.plane]) || 0) >= 12 && (rel(lead, state.planes[lead][x.plane]) || 0) <= 46)[0];
        return v ? act({ target: lead, plane: v.plane }) : null;
      }
      case 'uturn': {
        const own = opt.choices.filter((x) => x.color === color && !state.rev[color][x.plane] && (rel(color, ps[x.plane]) || 99) <= 6)[0];
        if (own) return act({ target: color, plane: own.plane });
        if (!lead) return null;
        const v = opt.choices.filter((x) => x.color === lead && !state.rev[lead][x.plane] && (rel(lead, state.planes[lead][x.plane]) || 0) >= 20 && (rel(lead, state.planes[lead][x.plane]) || 0) <= 46)[0];
        return v ? act({ target: lead, plane: v.plane }) : null;
      }
      case 'bomb': case 'thin': {
        if (!lead) return null;
        const lp = state.planes[lead];
        const q = lp.filter((p) => p >= 1 && p <= 44).sort((a, b) => b - a)[0];
        if (q === undefined) return null;
        for (const d of [3, 4, 2, 5]) {
          const n = E.ringNumber(lead, q + d);
          if (opt.choices.includes(n)) return act({ cell: n });
        }
        return null;
      }
      case 'extend': {
        const good = state.effects.find((e) => e.left !== null && e.target === color && e.by === color && ['half', 'far', 'again3', 'untouch', 'whim', 'hide'].includes(e.card));
        const bad = state.effects.find((e) => e.left !== null && e.target === lead && ['ones', 'sleep', 'backfire', 'tired', 'silence'].includes(e.card));
        const e = good || bad;
        return e && opt.choices.includes(e.uid) ? act({ effect: e.uid }) : null;
      }
      case 'convert': {
        const k = opt.choices.filter((i) => i !== idx && state.hands[color][i] !== 'convert').sort((a, b) => val(state.hands[color][a]) - val(state.hands[color][b]))[0];
        return k !== undefined && val(state.hands[color][k]) <= 4 ? act({ pick: k }) : null;
      }
      case 'punch': case 'raid': case 'halve': case 'drain': {
        const b = bestAttack(state, color, card);
        if (!b || (card === 'halve' && state.hp[b.target] < 60)) return null;
        return act({ target: b.target });
      }
      case 'rage': case 'nimble': {
        // 本回合还能再打一张攻击卡，而且打了以后伤害更高
        if (state.ti.cards > 0 || mine(card)) return null;
        const atk = state.hands[color].find((c) => c !== 'halve' && ATTACK_CARDS.includes(c));
        if (!atk) return null;
        const b = bestAttack(state, color, atk, card === 'rage');
        return b ? act({}) : null;
      }
      case 'knife': {
        const t = byKey(state, color, E.activeColors(state).filter((c) => c !== color && !state.effects.some((e) => e.card === 'knife' && e.target === c)),
          (c2) => -E.defense(state, c2).value)[0];
        return t && E.defense(state, t).value <= 30 ? act({ target: t }) : null;
      }
      case 'hold':
        if (mine('hold')) return null;
        return state.effects.some((e) => e.card === 'knife' && e.target === color) || state.hp[color] <= 80 ? act({}) : null;
      case 'heal': return missing(state, color) >= 100 ? act({}) : null;
      case 'healPro': return missing(state, color) >= 150 && !mine('healPro') ? act({}) : null;
      case 'grow': return state.maxHp[color] < E.HP_CAP ? act({}) : null;
      case 'growPro': return state.maxHp[color] < E.HP_CAP || missing(state, color) >= 100 ? act({}) : null;
      case 'armor': return !mine('armor') && E.defense(state, color).value >= 15 && state.hp[color] < state.maxHp[color] * 0.6 ? act({}) : null;
      case 'quick': return movable.length && !mine('quick') ? act({}) : null;
      case 'desperate': {
        const cheap = state.hands[color].filter((c, i) => i !== idx && val(c) <= 4).length;
        return missing(state, color) >= 120 && cheap >= 2 ? act({}) : null;
      }
      case 'spirit': {
        if (!hasHangar) return null;
        const own = opt.choices.filter((i) => { const r = E.relOf(ps[i]); return ps[i] === 0 || (r !== null && r <= 40); })
          .sort((a, b) => danger(state, color, ps[b]) - danger(state, color, ps[a]))[0];
        return own !== undefined ? act({ plane: own }) : null;
      }
      case 'soulUp':
        return !mine('soulUp') && state.effects.some((e) => (e.card === 'soul' || e.card === 'spirit') && e.target === color) ? act({}) : null;
      case 'store': return state.coins[color] >= 3 && state.hands[color].length <= 6 ? act({}) : null;
      case 'coin3': case 'coin5': case 'emergency': return act({});
      case 'coinDrip': return mine('coinDrip') ? null : act({});
      case 'slump': {
        // 只关别人：别人钱多、或者领先时用；别人都已经被关住就不用
        if (state.players.every(({ color: c }) => c === color || E.isOut(state, c) || state.effects.some((e) => e.card === 'slump' && e.target === c))) return null;
        const rich = state.players.some(({ color: c }) => c !== color && !E.isOut(state, c) && state.coins[c] >= 5);
        return rich || (lead && leadProg > myProg + 10) ? act({}) : null;
      }
      case 'credit': {
        // 超前消费：这一轮结束交易所开张、自己钱少时先打出效果
        return state.round % E.SHOP_EVERY === 0 && state.coins[color] <= 2 ? act({}) : null;
      }
      case 'bet': {
        // 不公平赌约：赢了得 8，输了只付 3，期望为正；挑金币多的对手（输了也付得起）。有胜券在握更好
        const t = byKey(state, color, opt.choices, (c2) => state.coins[c2])[0];
        return t && (state.coins[color] >= 3 || state.hands[color].includes('sure')) ? act({ target: t }) : null;
      }
      case 'bully': {
        const t = byKey(state, color, opt.choices, (c2) => state.coins[c2])[0];
        return t && state.coins[t] >= 2 ? act({ target: t }) : null;
      }
      case 'bounty': {
        // 悬赏自己追得上的对方飞机
        const v = opt.choices.filter((x) => x.color !== color && E.isOnRing(state.planes[x.color][x.plane]))
          .map((x) => ({ x, d: danger(state, x.color, state.planes[x.color][x.plane]) })).filter((o) => o.d > 0).sort((a, b) => b.d - a.d)[0];
        return v ? act({ target: v.x.color, plane: v.x.plane }) : null;
      }
      case 'lastDance': {
        const v = opt.choices.find((x) => x.color === color);
        return v ? act({ target: color, plane: v.plane }) : null;
      }
      case 'teamwork': return ps.includes(E.HANGAR) && !mine('teamwork') ? act({}) : null;
      case 'hub': {
        // 领先对手有飞机在终点跑道、自己没有：让他走过头穿出去
        const theirs = lead && state.planes[lead].some((p) => { const ln = E.laneOf(lead, p); return ln && ln.j >= E.LANE_LEN - 3; });
        return theirs && !ps.some((p) => E.laneOf(color, p)) && !state.effects.some((e) => e.card === 'hub') ? act({}) : null;
      }
      case 'despair': {
        if (!lead) return null;
        const near = state.planes[lead].some((p) => { const ln = E.laneOf(lead, p); return ln && ln.lane === lead && ln.j >= E.LANE_LEN - 3; });
        return near && opt.choices.includes(lead) ? act({ target: lead }) : null;
      }
      case 'link': {
        // 我们联合：自家有两架在场时，联合落后的那架，让它一起往前走
        const own = opt.choices.filter((x) => x.color === color);
        if (own.length < 2) return null;
        const back = own.slice().sort((a, b) => progOf(state, color, a.plane) - progOf(state, color, b.plane))[0];
        return act({ target: color, plane: back.plane });
      }
      case 'equal': {
        // 均富卡：自己比平均少 3 枚以上才用
        const list = E.activeColors(state);
        const avg = list.reduce((a, c2) => a + state.coins[c2], 0) / list.length;
        return avg - state.coins[color] >= 3 ? act({}) : null;
      }
      case 'wind': {
        // 呼风唤雨：有飞机能刚好走到终点（自己掷很难掷准）
        const max = E.windMax(state, color);
        const ok = ps.concat(lone ? [lone.pos] : []).some((p) => { const n = E.toFinish(color, p); return n !== null && n >= 2 && n <= max; });
        return ok ? act({}) : null;
      }
      case 'reveal': {
        // 显而易见：看看藏牌最多的对手
        if (!state.rules.hidden) return null;
        const n2 = (c2) => E.secretFlags(state, c2).filter(Boolean).length;
        const t2 = byKey(state, color, opt.choices, n2)[0];
        return t2 && n2(t2) >= 2 ? act({ target: t2 }) : null;
      }
      case 'sweep': {
        // 为民除害：去掉自家飞机前方 13 格内的陷阱
        const mine2 = ps.filter((p) => E.isOnRing(p)).map((p) => E.ringNumber(color, p));
        const trap = opt.choices.find((x) => x.what === 'trap' && (x.cells || [x.cell]).some((n) => mine2.some((m) => { const d = (n - m + E.RING) % E.RING; return d >= 1 && d <= 13; })));
        return trap ? act({ cell: trap.cell, what: 'trap' }) : null;
      }
      case 'refresh': {
        const low = state.hands[color].map((c2, k) => k).filter((k) => k !== idx && val(state.hands[color][k]) <= 3);
        return low.length >= 2 ? act({ picks: low.slice(0, 3) }) : null;
      }
      case 'calm': return calmGain(state, color) >= 6 ? act({}) : null;
      default: return null;   // untouch / nullify / bounce / nogo / localize / permit / guardB / revive / together 留着被动用
    }
  }

  // 效果对身上挂着它的人是好（正）是坏（负），大致折合成步数
  const FX_WORTH = { whim: 10, twoDice: 5, sixes: 5, again3: 9, half: 4, far: 5, quick: 5, untouch: 5, nullify: 5, hide: 4, armor: 3, hold: 4, coinDrip: 5,
    soul: 6, spirit: 6, soulUp: 3, earlyBird: 4, detour: 3, permit: 2, teamwork: 3, rampage: 3, lastDance: 2, credit: 1, healPro: 3,
    sleep: -12, ones: -7, tired: -6, backfire: -6, silence: -6, mute: -3, slump: -6, knife: -8, bounty: -3, spite: -3, wrongway: -4, despair: -8 };
  /** 无事发生：把全场效果清光，对 color 来说赚多少（少了自己的坏效果、对手的好效果是赚） */
  function calmGain(state, color) {
    const n = Math.max(1, E.activeColors(state).length - 1);
    return state.effects.reduce((sum, e) => {
      const w = FX_WORTH[e.card] || 0;
      if (e.target === color) return sum - w;
      return E.activeColors(state).includes(e.target) ? sum + w / (n === 1 ? 1 : 2) : sum;
    }, 0);
  }

  /** 回合开始时要打的下一张卡（没有就 null） */
  function chooseCard(state) {
    const color = E.currentColor(state);
    if (!E.canPlayCards(state, color)) return null;
    const hand = state.hands[color];
    const parked = state.planes[color].some((p) => onCardCell(state, color, p));
    const v = (c) => (parked && (c === 'second' || c === 'earlyBird') ? 9 : val(c));   // 有飞机在补给格：放第二架去跑，这架留下蹲
    const order = hand.map((c, i) => i).sort((a, b) => v(hand[b]) - v(hand[a]));
    for (const i of order) {
      const a = planCard(state, color, i);
      if (a) return a;
    }
    return null;
  }

  /** 被动提问：要不要用“无懈可击”/“无法选中” */
  function react(state, ask) {
    const me = ask.player;
    const ctx = ask.ctx;
    if (ask.card === 'nogo') return ctx.target !== me;
    if (ask.card === 'permit') {
      const line = E.FLY_LINES.find((l) => l.color === ctx.line);
      const to = E.relFromCell(me, line.to);
      const now = E.relOf(state.planes[me][ctx.plane]);
      return now !== null && to > now && to <= E.ENTRY;
    }
    if (ask.card === 'localize') {
      const now = E.relOf(ctx.pos !== undefined ? ctx.pos : state.planes[me][ctx.plane]);   // 灵魂问的时候看灵魂的位置
      return now !== null && now <= 43;
    }
    if (ask.card === 'molt') return true;
    if (ask.card === 'disarm') {
      // 除你武器：冲着我来的卡、值钱的卡就抢
      if (ctx.harms === me) return true;
      return val(ctx.card) >= 5 && ctx.card !== 'disarm';
    }
    if (ask.card === 'together') {
      // 有难同当：拉进度最高的对手下水（回机库的话只看有飞机在场的）
      const lead = byKey(state, me, ctx.choices, (c2) => progress(state, c2))[0];
      return lead || false;
    }
    if (ask.card === 'emergency' || ask.card === 'spite') return true;
    if (ask.card === 'free') return ctx.why === 'trade' || ctx.why === 'bet' || ctx.amount >= 3;
    // 胜券在握：开局、打架、对赌一定用；交易所手牌少时用
    if (ask.card === 'sure') return ctx.why !== 'shop' || state.hands[me].length <= 3;
    // 超前消费：只在自己挑中了买不起的卡时才会问，金币不是负数就用
    if (ask.card === 'credit') return state.coins[me] >= 0;
    if (ask.card === 'guardB') return expectDamage(state, ctx.by, me, ctx.card) > 0;
    if (ask.card === 'untouch') {
      const best = Math.max(...ctx.planes.map((i) => state.planes[me][i]));
      return best >= 6 || ctx.viaCard;
    }
    if (ctx.card === 'calm') return calmGain(state, me) <= -8;   // 别人要清掉全场效果：自己吃亏多才作废
    // 无懈可击 / 反弹（选项里有反弹、而且是冲着我来的坏事，就反弹回去）
    if ((ask.options || []).includes('bounce') && ctx.harms === me) return 'bounce';
    if (ctx.harms === me && ctx.by !== me) return true;
    if (ctx.kind === 'nullify' && ctx.target === me) return true;            // 有人作废我的卡，作废回去
    if (ctx.kind === 'barrier' && ctx.target === me) return true;
    const lead = leader(state, me);
    const many = state.hands[me].filter((c) => c === 'nullify').length >= 2;
    if (many && ctx.helps === lead && ['promote', 'again3', 'sixes', 'remote'].includes(ctx.card)) return true;
    return false;
  }

  function pick(state, ask) {
    const [a, b] = ask.options;
    return val(b) > val(a) ? 1 : 0;
  }
  /** 拿来主义 PRO：拿价值最高的 */
  function steal(state, ask) {
    let k = -1;
    ask.options.forEach((c, i) => { if (c && (k < 0 || val(c) > val(ask.options[k]))) k = i; });
    if (k >= 0 && val(ask.options[k]) >= 5) return k;
    // 看得见的都不太好：盲拿一张看不见的
    const blind = ask.options.map((c, i) => (c ? -1 : i)).filter((i) => i >= 0);
    return blind.length ? blind[Math.floor(Math.random() * blind.length)] : Math.max(0, k);
  }
  /** 反弹降维打击等：挑对方最靠前的飞机 */
  function bouncePlane(state, ask) {
    return ask.choices.slice().sort((a, b) => prog(ask.color, state.planes[ask.color][b]) - prog(ask.color, state.planes[ask.color][a]))[0];
  }
  function discard(state, ask) {
    const hand = state.hands[ask.player];
    let k = 0;
    hand.forEach((c, i) => { if (val(c) < val(hand[k])) k = i; });
    return k;
  }
  /** 开局换掉价值低的牌 */
  function mulligan(state, color) {
    return state.hands[color].map((c, i) => i).filter((i) => val(state.hands[color][i]) <= 3);
  }
  /** 血量归 0：复活术回得多先用复活术，其次回复术，最后无奈之举 */
  function save(state, ask) {
    const me = ask.player;
    const order = state.maxHp[me] * 0.75 > 60 ? ['revive', 'heal', 'healPro', 'desperate'] : ['heal', 'healPro', 'revive', 'desperate'];
    return order.find((c) => ask.options.includes(c)) || false;
  }
  /** 无奈之举：丢价值低的卡，丢到够回满或只剩好卡 */
  function discardMany(state, ask) {
    const me = ask.player;
    const need = Math.max(1, Math.ceil(missing(state, me) / ask.per));
    const idx = ask.options.map((c, i) => i).sort((a, b) => val(ask.options[a]) - val(ask.options[b]));
    const low = idx.filter((i) => val(ask.options[i]) <= 5);
    const pickN = state.hp[me] <= 0 ? Math.max(1, Math.min(need, idx.length)) : Math.max(1, Math.min(need, low.length));
    return idx.slice(0, pickN);
  }
  /** 交易所促销：按价值分档定价（ask.costs）；FAF 还要扣血，血量够多才买。买“价值 − 价钱”最划算的 */
  function shop(state, ask) {
    if (ask.hpCost > 0 && ask.hp - ask.hpCost < 100) return -1;
    const costs = ask.costs || ask.options.map(() => ask.cost);
    let k = -1;
    ask.options.forEach((c, i) => {
      if (ask.coins !== undefined && costs[i] > Math.max(0, ask.coins) && !(ask.credit && ask.coins >= 0 && val(c) >= 5)) return;
      if (k < 0 || val(c) - costs[i] > val(ask.options[k]) - costs[k]) k = i;
    });
    if (k < 0) return -1;
    return !ask.hpCost || val(ask.options[k]) >= 5 ? k : -1;
  }
  /** 商店：手牌快满时卖掉最没用的卡；买“对自己的价值 − 价格”最划算的卡 */
  function store(state, ask) {
    const me = ask.player, hand = state.hands[me];
    if (ask.free && ask.free.cost >= 2) return { free: true };   // 刚买的卡用免费主义退钱
    // 小机灵鬼：货架上没有划算的卡就刷新一次
    if (ask.refresh && !ask.offers.some((c, i) => val(c) - ask.prices[i] > 1.5 && ask.prices[i] <= Math.max(0, ask.coins))) return { refresh: true };
    if (hand.length >= E.handMax(state, me) - 1) {
      let k = -1;
      hand.forEach((c, i) => { if (val(c) <= 3 && (k < 0 || val(c) < val(hand[k]))) k = i; });
      if (k >= 0) return { sell: k };
    }
    if (hand.length >= E.handMax(state, me)) return null;
    let best = -1, bs = 1.5;
    ask.offers.forEach((c, i) => {
      const price = ask.prices[i];
      const sc = val(c) - price;
      if (price > Math.max(0, ask.coins) && !(ask.credit && ask.coins >= 0 && sc >= 3)) return;
      if (sc > bs) { bs = sc; best = i; }
    });
    return best >= 0 ? { buy: best } : null;
  }
  /** 补偿：手牌多或金币少就拿金币 */
  const pity = (state, ask) => (state.hands[ask.player].length >= 6 || state.coins[ask.player] < 3 ? 1 : 0);
  /** 自由买卖：问价对自己最划算的卡 */
  function trade(state, ask) {
    // 同样划算时按出牌顺序先问紧跟在自己后面的人（以前总问排在最前面的红方，红方的防御卡总被买走）
    const seat = seatGap(state, ask.player);
    let best = null, bs = 1;
    ask.options.forEach((o, i) => {
      const sc = val(o.card) - o.value;
      if (sc > bs || (best !== null && sc === bs && seat(o.owner) < seat(ask.options[best].owner))) { bs = sc; best = i; }
    });
    return best;
  }
  /** 卖家：价钱够高或这张卡用处不大就卖 */
  /**
   * 卖家：每次被问价先随机定一个心理价（同一次讨价还价里不变）：
   *   自己很需要的卡（对自己价值 ≥ 5，或高于卡片价值）：1.5 倍、2 倍、不卖 三选一；
   *   不太需要的：1 倍、1.2 倍、1.5 倍 三选一。
   * 出价够了就卖；“不卖”就坚定拒绝；不够时一半机会直接报出心理价，一半只是拒绝（让买家加价）。
   */
  function tradeMind(state, ask) {
    const key = [state.round, state.turnNo, ask.player, ask.buyer, ask.card].join('|');
    let h = 2166136261;
    for (let i = 0; i < key.length; i++) { h ^= key.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
    const need = val(ask.card) >= 5 || val(ask.card) > ask.value;
    const list = need ? [1.5, 2, Infinity] : [1, 1.2, 1.5];
    return { t: list[h % 3], counter: ((h >>> 8) & 1) === 1 };
  }
  function tradeOffer(state, ask) {
    const { t, counter } = tradeMind(state, ask);
    if (t === Infinity) return 'firm';
    const want = Math.min(ask.askMax || 2 * ask.value, Math.ceil(ask.value * t - 1e-9));
    if (ask.price >= want) return true;
    return counter && want > ask.price ? { ask: want } : false;
  }
  /** 买家：卖家报的价不超过价值 1.5 倍、自己付得起（或手里有超前消费且这张卡很有用）就买 */
  function tradeCounter(state, ask) {
    if (ask.price > Math.ceil(ask.value * 1.5)) return false;
    const me = ask.player;
    return ask.price <= Math.max(0, state.coins[me]) || (state.hands[me].includes('credit') && state.coins[me] >= 0 && val(ask.card) >= 5);
  }
  /** 买家加价：最多到价值的 1.5 倍 */
  function tradeRaise(state, ask) {
    const to = Math.min(ask.max, Math.ceil(ask.value * 1.5));
    return to > ask.price ? to : null;
  }
  /** 灵魂出窍结束：灵魂比本体靠前就传送 */
  function soulEnd(state, ask) {
    const c = ask.player;
    return prog(c, ask.to) > prog(c, ask.from) ? 0 : 1;
  }
  /** 选特性：按喜好顺序 */
  const TRAIT_PREF = ['collector', 'subsidy', 'finance', 'fortune', 'surprise', 'lowbar', 'clever', 'thatsit', 'ambition', 'patient', 'safekeep', 'odd', 'hoarder', 'pie', 'boats', 'useless'];
  const trait = (state, ask) => TRAIT_PREF.find((id) => ask.options.includes(id)) || ask.options[0];
  /** 有难同当拉人回机库：选他最靠前的飞机 */
  const togetherPlane = (state, ask) => ask.choices.slice().sort((a, b) => progOf(state, ask.color, b) - progOf(state, ask.color, a))[0];
  /** 呼风唤雨：试一遍 1~最多步数，按走完的局面减去花的金币挑最好的 */
  function chooseSteps(state) {
    const color = E.currentColor(state);
    const max = E.windMax(state, color);
    let best = 1, bs = -Infinity;
    for (let n = 1; n <= max; n++) {
      try {
        const view = myView(state, color);
        const r0 = E.resolve(view, { type: 'roll', steps: n });
        if (E.loneGhost(view, color)) {   // 只剩永久灵魂：定完步数就走了
          const sc = score(view, r0.state, color, r0.events) - n * 1.5;
          if (sc > bs) { bs = sc; best = n; }
          continue;
        }
        const s2 = r0.state;
        if (s2.phase !== 'move') continue;
        for (const m of s2.legal) {
          const r = E.applyMove(s2, m.plane);
          const sc = score(s2, r.state, color, r.events) - n * 1.5;
          if (sc > bs) { bs = sc; best = n; }
        }
      } catch (e) { /* 忽略 */ }
    }
    return best;
  }
  function answer(state, ask) {
    if (ask.kind === 'trait') return trait(state, ask);
    if (ask.kind === 'togetherPlane') return togetherPlane(state, ask);
    if (ask.kind === 'save') return save(state, ask);
    if (ask.kind === 'discardMany') return discardMany(state, ask);
    if (ask.kind === 'shop') return shop(state, ask);
    if (ask.kind === 'store') return store(state, ask);
    if (ask.kind === 'pity') return pity(state, ask);
    if (ask.kind === 'trade') return trade(state, ask);
    if (ask.kind === 'tradeOffer') return tradeOffer(state, ask);
    if (ask.kind === 'tradeCounter') return tradeCounter(state, ask);
    if (ask.kind === 'tradeRaise') return tradeRaise(state, ask);
    if (ask.kind === 'soulEnd') return soulEnd(state, ask);
    if (ask.kind === 'lastDance') return true;
    if (ask.kind === 'react') { const v = E.answerSplit(ask, (q) => react(state, q)); return v === undefined ? react(state, ask) : v; }
    if (ask.kind === 'pick') return pick(state, ask);
    if (ask.kind === 'discard') return discard(state, ask);
    if (ask.kind === 'steal') return steal(state, ask);
    if (ask.kind === 'bouncePlane') return bouncePlane(state, ask);
    return 0;
  }

  return { chooseMove, chooseCard, chooseRoll, chooseSteps, react, pick, discard, mulligan, answer, save, discardMany, shop, store, trade, tradeOffer, tradeCounter, tradeRaise, soulEnd, VALUE, progOf, planCard };
});
