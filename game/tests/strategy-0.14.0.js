/* 本地策略电脑。和简单电脑、LLM 分开，浏览器 Worker 和 Node 对局复用同一份决策。 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('../js/engine'), require('../js/ai'));
  else root.FXQ.Strategy = factory(root.FXQ.Engine, root.FXQ.AI);
})(globalThis, function (E, A) {
  'use strict';
  const levels = {
    normal: { width: 4, samples: 0, depth: 0, ms: 50 },
    hard: { width: 7, samples: 3, depth: 1, ms: 150 },
    master: { width: 10, samples: 7, depth: 2, ms: 400 },
  };
  const best = (xs, value) => xs.map(x => [x, value(x)]).sort((a,b) => b[1]-a[1])[0]?.[0];
  const indices = xs => xs.map((_,i) => i);
  const dice = ['whim','remote','twoDice','sixes','wind','convert'];
  const duel = ['fight','bet'];
  const defense = ['guardB','armor','revive','heal','healPro','hold','nullify','molt','untouch'];
  const money = ['coin3','coin5','coinDrip','emergency','bounty','equal'];
  const draw = ['draw2','invest','store','steal','stealPro'];
  const active = (s,c) => !E.isOut(s,c);
  const patient = (s,c) => E.hasTrait(s,c,'patient') && !s.ranks.length && s.round <= E.PATIENT_ROUND;
  const firstRace = (s,c) => E.hasTrait(s,c,'ambition') && !s.firstArrive;
  const short = (s,c) => s.planes[c].filter(p => p !== E.FINISH).length === 1;
  const inFlight = (s,c) => s.planes[c].some(E.isInFlight);

  // 长期持牌价值，也用于选特性、补给二选一、弃牌和买卖。
  function worth(s,c,id,t = E.traitOf(s,c)) {
    let v = A.VALUE[id] || E.valueOf(id) || 3;
    if (dice.includes(id) && short(s,c)) v += 3;
    if (s.rules.hp && s.hp[c] <= 120 && defense.includes(id)) v += 4;
    if (t === 'boats') {
      if (['promote','second','earlyBird','spirit'].includes(id)) return 0;
      if (dice.includes(id) || ['half','far','again3','molt'].includes(id)) v += 5;
    }
    if (t === 'fortune' && duel.includes(id)) v += 3;
    if (t === 'odd' && ['invest','far','twoDice'].includes(id)) v += 2;
    if (t === 'lowbar' && id === 'ones' && !inFlight(s,c)) v += 3;
    if (t === 'ambition' && !s.firstArrive && ['promote','remote','teleport','ascend'].includes(id)) v += 4;
    if (t === 'finance' && money.includes(id) && s.coins[c] < E.FINANCE_AT) v += 3;
    if (['clever','subsidy'].includes(t) && id === 'store') v += 5;
    if (t === 'hoarder' && draw.includes(id)) v += 4;
    if (t === 'pie' && E.pieWait(s,c) && (money.includes(id) || draw.includes(id))) v += 3;
    if (t === 'patient' && !s.ranks.length && s.round <= E.PATIENT_ROUND &&
        (defense.includes(id) || ['skip','strike','sleep','remote','despair'].includes(id))) v += 3;
    return v;
  }

  function draft(s,q) {
    const c = q.player, h = s.hands[c], count = list => h.filter(k => list.includes(k)).length;
    const many = s.players.length > 2, hp = s.rules.hp;
    const race = count(['promote','teleport','ascend','whim','remote']);
    const t = {
      subsidy: 9 + count(['store'])*4, lowbar: 10 - count(dice), collector: 7 + Number(hp),
      odd: 8 + count(['invest','twoDice']), boats: (s.rules.twoLaps ? 2 : 11) + count(dice)*3 - count(['promote','second'])*3,
      surprise: 6 + Number(s.rules.twoLaps), thatsit: h.includes('whim') ? 4 : 7,
      fortune: 5 + 4*count(duel), safekeep: s.rules.hidden ? 4 : 0,
      pie: (many ? 6 : 3) + count(['invest','coinDrip']) - race,
      clever: 5 + 4*count(['store']), ambition: (many ? 3 : 5) + 3*race,
      hoarder: h.length >= 7 ? 7 + 2*count(draw) : 1,
      patient: (hp ? 8 : 10) + 2*Number(s.rules.twoLaps) + count(defense),
      finance: 7 + 2*count(money), useless: -1,
    };
    if (Object.values(s.traits).includes('boats')) { t.ambition -= 3; t.pie += 2; }
    if (Object.values(s.traits).includes('patient')) { t.ambition += 2; t.odd += 1; }
    return best(q.options, id => t[id] ?? 0);
  }

  function mulligan(s,c) {
    const offer = s.traitOffer || [];
    return indices(s.hands[c]).filter(i => {
      const k = s.hands[c][i];
      const v = worth(s,c,k);
      return v <= 4 && !offer.some(t => worth(s,c,k,t) > v);
    });
  }

  function answer(s,q) {
    const c = q.player, t = E.traitOf(s,c), h = s.hands[c];
    const v = k => worth(s,c,k);
    if (q.kind === 'trait') return draft(s,q);
    if (q.kind === 'react') {
      const ctx = q.ctx;
      if (q.card === 'untouch' && (t === 'boats' || short(s,c))) return true;
      if (q.card === 'nullify' && ctx.helps && ctx.helps !== c && s.planes[ctx.helps] &&
          (short(s,ctx.helps) || firstRace(s,ctx.helps)) &&
          ['remote','whim','ascend','promote','wind','teleport','again3'].includes(ctx.card)) return true;
      if (q.card === 'sure' && t === 'fortune' && ctx.why === 'shop') return false;
    }
    if (q.kind === 'shop') {
      if (q.hpCost && q.hp-q.hpCost < 100) return -1;
      const available = indices(q.options).filter(i => q.costs[i] <= Math.max(0,q.coins) ||
        (q.credit && q.coins >= 0 && v(q.options[i]) >= 8));
      const i = best(available,i=>v(q.options[i])-q.costs[i]);
      return i != null && (!q.hpCost || v(q.options[i])>=6) ? i : -1;
    }
    if (q.kind === 'discard') return best(indices(h), i => -v(h[i]));
    if (q.kind === 'pick') return best(indices(q.options), i => v(q.options[i]));
    if (q.kind === 'steal') return best(indices(q.options), i => q.options[i] ? v(q.options[i]) : 4);
    if (q.kind === 'pity') {
      if (t === 'hoarder' && h.length < 7) return 0;
      if (t === 'finance' && q.coins < 10 && q.coins + q.amount >= 10) return 1;
    }
    if (q.kind === 'store') {
      if (q.free && q.free.cost >= 2) return { free:true };
      const sell = best(indices(h), i => -v(h[i]));
      const max = E.handMax(s,c), need = t === 'hoarder' && h.length < 7;
      const room = t === 'surprise' && s.round % E.SURPRISE_EVERY === E.SURPRISE_EVERY-1;
      const profit = i => {
        const p = q.prices[i];
        if (p > Math.max(0,q.coins) && !(q.credit && q.coins >= 0 && v(q.offers[i]) >= 9)) return -Infinity;
        return v(q.offers[i]) - p + (need ? 4 : 0) +
          (t === 'finance' && q.coins >= 10 && q.coins-p < 10 ? 2 : 0);
      };
      const i = best(indices(q.offers),profit);
      if (q.refresh && (i == null || profit(i) < 3)) return {refresh:true};
      if (sell != null && v(h[sell]) <= 3 && (h.length >= max-1 ||
          (t === 'finance' && q.coins === 9 && h.length >= 4))) return {sell};
      if (h.length < max - Number(room) && i != null && profit(i) > 1.5) return {buy:i};
      return null;
    }
    return A.answer(s,q);
  }

  // 暗牌与剩余牌池合并后按张数无放回重抽。模拟种子只取公开信息。
  function sample(state,c,n) {
    const s = E.clone(state);
    s.rng = (Math.imul(s.turnNo+1,2654435761) + Math.imul(n+1,2246822519) + s.moveNo*17 + s.ti.cards) >>> 0;
    for (const f of s.fakes) if (f.by !== c) s.chests.push(f.cell);
    s.fakes = s.fakes.filter(x => x.by === c);
    const slots = [];
    for (const {color:o} of s.players) {
      if (o === c) continue;
      E.visibleHand(s,c,o).forEach((k,i) => {
        if (k !== null) return;
        const id = s.hands[o][i];
        s.pool[id]++;
        slots.push([o,i]);
      });
      s.secret[o] = {};
    }
    let total = Object.values(s.pool).reduce((a,b) => a+b,0);
    for (const [o,i] of slots) {
      s.rng = (Math.imul(s.rng,1664525)+1013904223) >>> 0;
      let r = s.rng / 4294967296 * total--;
      const k = E.CARD_IDS.find(id => (r -= s.pool[id]) < 0);
      s.hands[o][i] = k;
      s.pool[k]--;
      s.secret[o][k] = (s.secret[o][k] || 0)+1;
    }
    return s;
  }

  function threat(s,c) {
    if (short(s,c)) return 1.5;
    if (patient(s,c) && s.round >= 68) return 1.35;
    return 0.32 + s.planes[c].reduce((sum,_,i)=>sum+A.progOf(s,c,i),0)/520 +
      s.planes[c].filter(p => p === E.FINISH).length*0.12;
  }

  function danger(s,c,p) {
    if (!E.isOnRing(p)) return 0;
    let risk = 0;
    for (const {color:o} of s.players) {
      if (o === c || !active(s,o) || E.pieWait(s,o)) continue;
      const [lo,hi] = E.dieRange(s,o);
      for (const q of s.planes[o]) {
        if (!E.isOnRing(q)) continue;
        const d = (E.ringNumber(c,p)-E.ringNumber(o,q)+E.RING)%E.RING;
        if (E.hasTrait(s,o,'boats') ? d===1 : d>=lo && d<=hi) risk++;
      }
    }
    return risk;
  }

  // 绝对局面分，只比较同一观察者、同一组对手下的差值。
  function position(s,c) {
    const t = E.traitOf(s,c), hand = s.hands[c], coins = s.coins[c];
    const wait = patient(s,c) && s.round >= 65;
    let score = 0, furthest = 0;
    s.planes[c].forEach((p,i) => {
      const progress = A.progOf(s,c,i);
      score += progress * (wait ? 0.35 : 1);
      if (p !== E.HANGAR) score += t === 'lowbar' ? 2 : 10;
      if (E.lapRule(s,c,i) && E.isInFlight(p)) score += firstRace(s,c) ? -8 : 3;
      if (p === E.FINISH) { score += 26; return; }
      furthest = Math.max(furthest,progress);
      if (s.frozen[c][i]) score -= 5;
      if (!E.isOnRing(p)) return;
      const cell = E.ringNumber(c,p);
      const shop = s.shops.includes(cell);
      if (E.CARD_CELLS.includes(cell) || shop) {
        score += s.planes[c].filter(E.isInFlight).length > 1 ? 13 : 3;
        if (shop && ['subsidy','clever'].includes(t)) score += 8;
        if (t === 'hoarder' && hand.length < 7) score += 6;
      }
      score -= danger(s,c,p)*(3+0.12*progress)*(c==='green' ? 1.25 : c==='yellow' ? 0.8 : 1);
    });
    if (firstRace(s,c)) score += furthest*0.55;
    if (t === 'ambition' && s.firstArrive === c) score += 25;
    // 忍耐者触发后从 L1 精确走 5 步，临近触发时保留能控制点数的牌。
    if (wait && hand.some(k=>['remote','whim','wind','convert'].includes(k))) score += 24;
    if (t === 'patient' && s.round > E.PATIENT_ROUND && !s.ranks.length) score += 25;
    if (s.rules.hp) score += 0.12*s.hp[c] + 0.035*s.maxHp[c] - Math.max(0,120-s.hp[c])*(wait ? 0.6 : 0.25);
    score += Math.min(coins,12)*1.65 + Math.max(0,coins-12)*0.6 + Math.min(coins,0)*6;
    score += hand.reduce((sum,k) => sum + worth(s,c,k),0)*(c==='blue' ? 0.88 : 0.77);
    if (hand.length >= E.handMax(s,c)-1) score -= 3;
    if (t === 'hoarder') score += hand.length >= 7 ? 16 : hand.length*1.5;
    if (t === 'safekeep' && s.round % E.SAFE_EVERY === E.SAFE_EVERY-1) score += hand.length;
    if (t === 'surprise' && s.round % E.SURPRISE_EVERY === E.SURPRISE_EVERY-1 && hand.length === E.handMax(s,c)) score -= 4;
    if (t === 'finance' && coins >= 7 && coins < 10) score += (coins-6)*1.3;
    for (const e of s.effects) {
      if (e.target !== c) continue;
      const v = ({whim:22,sixes:13,twoDice:10,invest:13,again3:17,again:8,ascend:10,earlyBird:10,
        soul:14,spirit:12,quick:9,untouch:10,nullify:9,permit:7,knife:-14,
        sleep:-18,ones:-10,skip:-10,mute:-9,tired:-9,silence:-9,spite:-6,hide:9,armor:9,hold:9,
        rage:8,coinDrip:11,wrongway:-8,despair:-18,half:7,far:8})[e.card] ?? 4;
      score += v * (t === 'boats' && dice.includes(e.card) ? 1.6 : 1);
    }
    if (s.phase === 'roll' && E.currentColor(s) === c) score += inFlight(s,c) ? 9 : 3;
    return score - 10*s.skips[c];
  }

  function evaluate(root,c) {
    const opponents = E.activeColors(root).filter(o => o!==c).map(o =>
      ({o,base:position(root,o),weight:threat(root,o)*(c==='red' ? 1.12 : 1)}));
    const base = position(root,c);
    const urgent = opponents.some(({o})=>patient(root,o) && root.round>=68);
    return s => {
      if (s.dead.includes(c)) return -5000;
      if (s.ranks[root.ranks.length] === c) return 5000;
      let value = (position(s,c)-base)*(urgent ? 1.45 : 1);
      for (const {o,base:b,weight} of opponents) {
        if (s.dead.includes(o)) value += 180;
        else if (s.ranks.includes(o)) value -= 1200;
        else value -= (position(s,o)-b)*weight;
      }
      return value;
    };
  }

  // 先生成参数完整的行动。大量同类目标和换牌子集用启发式筛选。
  function actions(s,c) {
    if (!E.canPlayCards(s,c)) return [];
    const result = [], seen = new Set();
    s.hands[c].forEach((id,index) => {
      if (seen.has(id) || (id === 'remote' && s.ti.remote)) return;
      if (E.pieWait(s,c) && [...dice,'half','far','again','again3','boost','earlyBird'].includes(id)) return;
      seen.add(id);
      const o = E.cardOptions(s,c,id);
      if (!o.ok) return;
      const add = fields => result.push({type:'play',index,...fields});
      const xs = o.choices;
      switch (o.target) {
        case 'none': add({}); break;
        case 'value': xs.forEach(value => add({value})); break;
        case 'player': case 'lane': xs.forEach(target => add({target})); break;
        case 'ownPiece': xs.forEach(plane => add({plane})); break;
        case 'piece': case 'enemyPiece': xs.forEach(p => add({target:p.color,plane:p.plane})); break;
        case 'effect': xs.forEach(effect => add({effect})); break;
        case 'board': xs.forEach(({what,cell}) => add({what,cell})); break;
        case 'swap': case 'fight':
          xs.forEach(plane => o.enemies.forEach(p => add({plane,target:p.color,plane2:p.plane})));
          break;
        case 'handCard': xs.filter(i => i!==index).forEach(pick => add({pick})); break;
        case 'handCards': {
          const picks = indices(s.hands[c]).filter(i => i!==index)
            .sort((i,j) => worth(s,c,s.hands[c][i])-worth(s,c,s.hands[c][j]));
          for (let n=1; n<=Math.min(o.max,picks.length); n++) add({picks:picks.slice(0,n)});
          break;
        }
        case 'pieceCell':
          for (const {color:target,plane} of xs) {
            const cells = target===c ? [E.ENTRY,E.ENTRY-1,E.ENTRY-2] : [E.ENTRY+1];
            for (const r of cells) add({target,plane,cell:E.ringNumber(target,E.encRel(r))});
          }
          break;
        case 'cell': case 'cell2': {
          const a = A.planCard(s,c,index);
          if (a) add(a);
          break;
        }
      }
    });
    return result;
  }

  function simulate(s,a) {
    return E.resolve(s,a,(q,state) => answer(state,q)).state;
  }
  function moves(s,score) {
    return s.legal.map(m => {
      const after = simulate(s,{type:'move',plane:m.plane});
      return {action:m.plane,after,value:score(after)};
    });
  }
  function rolls(s,c,score,pair) {
    const choice = E.rollChoice(s);
    let values = pair || E.dieValues(s,c);
    if (choice === 'wind') {
      const max = E.windMax(s,c);
      values = max ? Array.from({length:max},(_,i)=>i+1) : [0];
    } else if (s.ti.remote) values = [values[0]];
    return values.map(action => {
      const next = simulate(s,choice==='wind' ? {type:'roll',steps:action} : {type:'roll',value:action,pair});
      const result = next.phase==='move' && E.currentColor(next)===c
        ? best(moves(next,score),m=>m.value) : {after:next,value:score(next)};
      return {...result,action};
    });
  }
  function average(xs) { return xs.reduce((a,b)=>a+b,0)/xs.length; }
  function expected(outcomes,choice) {
    if (choice==='whim' || choice==='wind') return Math.max(...outcomes.map(m=>m.value));
    if (choice==='two') return average(outcomes.flatMap(a=>outcomes.map(b=>Math.max(a.value,b.value))));
    return average(outcomes.map(m=>m.value));
  }

  // 先保留每种牌的最佳目标，再填充剩余名额，避免单张多目标牌占满搜索宽度。
  function trim(list,width) {
    list.sort((a,b)=>b.value-a.value);
    const seen = new Set(), front = [], rest = [];
    for (const p of list) {
      (seen.has(p.id) ? rest : front).push(p);
      seen.add(p.id);
    }
    return front.concat(rest).slice(0,width);
  }
  function plans(root,c,score,cfg,expired) {
    const all = [];
    function expand(s,path) {
      const list = [];
      for (const a of actions(s,c)) {
        if (expired()) break;
        const id = s.hands[c][a.index], next = simulate(s,a);
        const p = {id,path:path.concat(a),after:next,value:score(next)};
        if (id==='ascend' && next.hands[c].includes('promote')) p.value += 80;
        if (id==='rage' && next.hands[c].some(k=>E.ATTACKS[k])) p.value += 25;
        if (next.phase==='over' || !active(next,c) || E.currentColor(next)!==c || next.turnNo!==root.turnNo) {
          all.push(p);
        } else if (id==='remote') {
          p.value = expected(rolls(next,c,score),E.rollChoice(next));
          all.push(p);
        } else list.push(p);
      }
      return trim(list,cfg.width);
    }
    const first = expand(root,[]);
    const second = [];
    for (const p of first) {
      if (expired()) break;
      second.push(...expand(p.after,p.path));
    }
    for (const p of [{path:[],after:root}, ...first, ...trim(second,cfg.width)]) {
      if (expired() && all.some(x=>!x.path.length)) break;
      p.value = expected(rolls(p.after,c,score),E.rollChoice(p.after));
      all.push(p);
    }
    // 每次只执行第一步，真实抽牌、反制等结算后重新规划。
    const unique = new Map();
    for (const p of all.sort((a,b)=>b.value-a.value)) {
      p.action = p.path[0] || null;
      const key = JSON.stringify(p.action);
      if (!unique.has(key)) unique.set(key,p);
    }
    return [...unique.values()];
  }

  // 在各方案间共用同一批暗牌、骰点，减少少量抽样时的噪声。
  function rollout(root,c,method,p,depth,n,score,expired) {
    let s = root, seed = (n+1)*14731 + root.turnNo*131;
    function random(xs) {
      seed = (Math.imul(seed,1664525)+1013904223) >>> 0;
      return xs[Math.floor(xs.length*seed/4294967296)];
    }
    if (method==='chooseMove') s = simulate(s,{type:'move',plane:p.action});
    else for (const a of p.path) {
      if (s.turnNo!==root.turnNo || !E.canPlayCards(s,c)) break;
      if (actions(s,c).some(x=>JSON.stringify(x)===JSON.stringify(a))) s = simulate(s,a);
      else break;
    }
    const limit = root.turnNo + root.players.length*depth;
    for (let i=0; i<32 && s.phase!=='over' && active(s,c) && s.turnNo<limit && !expired(); i++) {
      const o = E.currentColor(s);
      if (s.phase==='move') {
        const m = best(moves(s,evaluate(s,o)),x=>x.value);
        s = m.after;
        continue;
      }
      if (s.phase==='start' && s.turnNo!==root.turnNo && E.canPlayCards(s,o)) {
        const a = A.chooseCard(s);
        if (a) { s = simulate(s,a); continue; }
      }
      const choice = E.rollChoice(s), values = E.dieValues(s,o);
      if (!choice) s = simulate(s,{type:'roll',value:random(values)});
      else {
        const pair = choice==='two' ? [random(values),random(values)] : undefined;
        s = best(rolls(s,o,evaluate(s,o),pair),m=>m.value).after;
      }
    }
    return score(s);
  }

  function decide(state,method,level,arg,limitMs = levels[level]?.ms) {
    const cfg = levels[level];
    if (!cfg) return A[method](state,arg);
    const c = E.currentColor(state);
    if (method==='chooseCard' && !E.canPlayCards(state,c)) return null;
    const deadline = performance.now()+limitMs;
    const expired = () => performance.now()>=deadline;
    const root = sample(state,c,0), score = evaluate(root,c);
    if (method==='chooseSteps' || method==='chooseRoll') return best(rolls(root,c,score,arg),p=>p.value).action;
    if (method==='chooseCard' && !actions(root,c).length) return null;
    const choices = method==='chooseMove' ? moves(root,score) : plans(root,c,score,cfg,expired);
    choices.sort((a,b)=>b.value-a.value);
    if (!cfg.samples || choices.length<2 || choices[0].value>=4999) return choices[0].action;
    const top = choices.slice(0,3);
    for (const p of top) p.results = [];
    for (let n=1; n<=cfg.samples && !expired(); n++) {
      const world = sample(state,c,n), evaluateWorld = evaluate(world,c);
      const scores = top.map(p=>rollout(world,c,method,p,cfg.depth,n,evaluateWorld,expired));
      if (expired()) break;
      top.forEach((p,i)=>p.results.push(scores[i]));
    }
    // 一次抽样里碰巧冲线或出局，不应淹没当前确定能获得的收益。
    const bounded = x => Math.max(-160,Math.min(160,x));
    return best(top,p=>p.results.length ? 0.6*p.value + 0.4*average(p.results.map(bounded)) : p.value).action;
  }
  return { levels, decide, answer, mulligan, sample, actions, worth };
});
