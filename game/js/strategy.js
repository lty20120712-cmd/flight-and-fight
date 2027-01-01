/* 本地策略电脑。和简单电脑、LLM 分开，浏览器 Worker 和 Node 对局复用同一份决策。 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./engine'), require('./ai'), require('./tactics'));
  else root.FXQ.Strategy = factory(root.FXQ.Engine, root.FXQ.AI, root.FXQ.Tactics);
})(globalThis, function (E, A, T) {
  'use strict';
  const levels = {
    easy: { width: 2, samples: 0, depth: 0, ms: 35 },
    normal: { width: 4, samples: 0, depth: 0, ms: 50 },
    hard: { width: 7, samples: 3, depth: 1, ms: 150 },
    master: { width: 10, samples: 7, depth: 2, ms: 400 },
  };
  // 大师开局随机抽一种性格；其余难度和对手模型一律用常规打法。
  const STYLES = {
    standard: { danger: 1, hand: 0.77, press: 1 },
    press: { danger: 1, hand: 0.77, press: 1.12 },  // 压制：更重视压低对手
    keep: { danger: 1, hand: 0.88, press: 1 },      // 囤牌：更愿意留牌
    bold: { danger: 0.8, hand: 0.77, press: 1 },    // 冒险：更敢冒撞机风险
    safe: { danger: 1.25, hand: 0.77, press: 1 },   // 稳健：更重视安全
  };
  const styleOf = (s,c,level) => level === 'master' && STYLES[s.styles?.[c]] || STYLES.standard;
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
    v += T.cardValue(s,c,id,t);
    // 守旧者不能主动用卡：只能被动用的卡照常值钱，其余只剩卖 1 金币、当除你武器的诱饵
    if (t === 'oldschool' && !E.CARDS[id]?.react) v = Math.min(v,2);
    return Math.max(0,v);
  }

  function draft(s,q) {
    const c = q.player, h = s.hands[c], count = list => h.filter(k => list.includes(k)).length;
    const passive = E.CARD_IDS.filter(k => E.CARDS[k].react);
    const many = s.players.length > 2, hp = s.rules.hp;
    const race = count(['promote','teleport','ascend','whim','remote']);
    const t = {
      subsidy: 9 + count(['store'])*4, lowbar: 10 - count(dice), collector: 7 + Number(hp),
      odd: 8 + count(['invest','twoDice']), boats: (s.rules.twoLaps ? 2 : 11) + count(dice)*3 - count(['promote','second'])*3,
      surprise: 6 + Number(s.rules.twoLaps), thatsit: h.includes('whim') ? 4 : 7,
      fortune: 5 + 4*count(duel), safekeep: s.rules.hidden ? 4 : 0,
      pie: (many ? 6 : 3) + count(['invest','coinDrip']) - race,
      clever: 5 + 4*count(['store']), ambition: (many ? 3 : 5) + 3*race,
      hoarder: h.length >= 7 ? 7 + 2*count(draw) : h.length+count(draw)*2,
      patient: (hp ? 8 : 10) + 2*Number(s.rules.twoLaps) + count(defense),
      finance: 7 + 2*count(money), useless: -1,
      oldschool: 9 + count(passive) - (h.length-count(passive)),   // 守旧者：掷 6 连掷、6 随时起飞、不丢金币，但手里的主动牌全废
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
    let marked;
    const v = k => {
      const extra=T.removalValue(s,c,k);
      if (extra && marked===undefined) marked=T.pins(s,c).length>0;
      return worth(s,c,k)+(marked ? extra : 0);
    };
    if (q.kind === 'trait') return draft(s,q);
    if (q.kind==='bouncePlane' || q.kind==='togetherPlane') {
      return best(q.choices,i=>T.camp(s,q.color,i)+A.progOf(s,q.color,i));
    }
    if (q.kind==='tradeOffer' && ((t==='hoarder' && h.length<=7) || v(q.card)>=9)) return 'firm';
    if (q.kind==='trade') {
      const gain = ({owner,card,value}) => v(card)-value-
        (E.hasTrait(s,owner,'finance') && s.coins[owner]<10 && s.coins[owner]+value>=10 ? 6:0);
      const i=best(indices(q.options),i=>gain(q.options[i]));
      return i!=null && gain(q.options[i])>1 ? i : null;
    }
    if (q.kind === 'react') {
      const both = E.answerSplit(q, (x) => answer(s, x));   // 除你武器和无懈可击、反弹一起问
      if (both !== undefined) return both;
      const ctx = q.ctx;
      if (q.card==='together' && ctx.choices?.length) return best(ctx.choices,o=>T.farms(s,o)+(T.near(s,o)?100:0));
      if (q.card==='nogo') {
        if (ctx.why==='finish' && E.pieWait(s,c) && !short(s,ctx.target)) return false;
        if (ctx.why==='takeoff' && E.hasTrait(s,ctx.target,'lowbar') && !short(s,ctx.target)) return false;
      }
      if (q.card==='free' && t==='finance' && s.coins[c]>=10 && s.coins[c]-ctx.amount===9 &&
          E.hasFx(s,'coinDrip',c)) return false;
      if (q.card==='free' && t==='ambition' && ctx.why==='ambition') return true;
      if (q.card==='untouch' && ctx.planes.some(i=>T.camp(s,c,i))) return true;
      if (q.card==='nullify' && ctx.by!==c && s.planes[ctx.by]) {
        if (ctx.harms===c && T.camp(s,c,ctx.plane)) return true;
        if (ctx.card==='whim' && E.hasTrait(s,ctx.by,'thatsit')) return true;
        if (['second','earlyBird'].includes(ctx.card) && s.planes[ctx.by].some(p=>E.isOnRing(p) &&
          [...E.CARD_CELLS,...s.shops].includes(E.ringNumber(ctx.by,p)))) return true;
        if (ctx.card==='store' && ['subsidy','clever','finance'].includes(E.traitOf(s,ctx.by))) return true;
        if (ctx.helps===ctx.by && E.hasTrait(s,ctx.by,'boats') && ['sixes','whim','quick','wind'].includes(ctx.card)) return true;
        if (t==='hoarder' && h.length===7 && ctx.harms!==c && !short(s,ctx.by)) return false;
      }
      if (q.card === 'untouch' && (t === 'boats' || short(s,c))) return true;
      if (q.card === 'nullify' && ctx.helps && ctx.helps !== c && s.planes[ctx.helps] &&
          (short(s,ctx.helps) || firstRace(s,ctx.helps)) &&
          ['remote','whim','ascend','promote','wind','teleport','again3'].includes(ctx.card)) return true;
      if (q.card === 'sure' && t === 'fortune' && ctx.why === 'shop') return false;
    }
    if (q.kind === 'shop') {
      if (q.hpCost && q.hp-q.hpCost < Math.max(100,T.exposure(s,c)+65)) return -1;
      const available = indices(q.options).filter(i => q.costs[i] <= Math.max(0,q.coins) ||
        (q.credit && q.coins >= 0 && v(q.options[i]) >= 8));
      const i = best(available,i=>v(q.options[i])-q.costs[i]);
      return i != null && (!q.hpCost || v(q.options[i])>=6) ? i : -1;
    }
    if (q.kind === 'discard') return best(indices(h), i => -v(h[i]));
    if (q.kind === 'pick') return best(indices(q.options), i => v(q.options[i]));
    if (q.kind === 'steal') return best(indices(q.options), i => q.options[i] ?
      v(q.options[i])+(q.options[i]==='whim' && E.hasTrait(s,q.from,'thatsit')?7:0) : 4);
    if (q.kind === 'pity') {
      if (t === 'hoarder' && h.length < 7) return 0;
      if (t === 'finance' && q.coins < 10 && q.coins + q.amount >= 10) return 1;
    }
    if (q.kind === 'store') {
      const sell = best(indices(h), i => -v(h[i]));
      // 理财奖励在行动结束时一起发。先用低价值卡把9补到10，再找1金币商品循环。
      if (t==='finance' && q.coins===9 && sell!=null && v(h[sell])<=4 && !E.asleep(s,c)) return {sell};
      if (q.free && (q.free.cost>=2 || (t==='finance' && q.coins===9))) return {free:true};
      const max = E.handMax(s,c), need = t === 'hoarder' && h.length < 7;
      const room = t === 'surprise' && s.round % E.SURPRISE_EVERY === E.SURPRISE_EVERY-1;
      const profit = i => {
        const p = q.prices[i];
        if (p > Math.max(0,q.coins) && !(q.credit && q.coins >= 0 && v(q.offers[i]) >= 9)) return -Infinity;
        const reset=t==='finance' && q.coins>=10 && q.coins-p===9;
        const dole=t==='subsidy' && s.round%E.SHOP_EVERY===E.SHOP_EVERY-1 && q.coins>E.DOLE_MAX && q.coins-p<=E.DOLE_MAX;
        const pressure=s.rules.hp && T.safety.includes(q.offers[i]) && T.exposure(s,c)+100>=s.hp[c];
        return v(q.offers[i]) - p + (need ? 5 : 0) + (reset ? 5 : 0) + (dole?3:0) + (pressure?5:0);
      };
      const i = best(indices(q.offers),profit);
      if (q.refresh && (i == null || (profit(i) < 3 && v(q.offers[i])<8))) return {refresh:true};
      if (sell != null && v(h[sell]) <= 3 && h.length >= max-1) return {sell};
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
    if (T.near(s,c)) return 1.8;
    if (short(s,c) && !E.hasTrait(s,c,'boats')) return 1.25;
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
  function position(s,c,st = STYLES.standard) {
    const t = E.traitOf(s,c), hand = s.hands[c], coins = s.coins[c];
    const wait = patient(s,c) && s.round >= 65 && !T.near(s,c);
    let score = 0, furthest = 0;
    s.planes[c].forEach((p,i) => {
      const progress = A.progOf(s,c,i);
      score += progress * (wait ? 0.35 : 1);
      if (p !== E.HANGAR) score += t === 'lowbar' ? 2 : 10;
      if (E.lapRule(s,c,i) && E.isInFlight(p) && firstRace(s,c)) score -= 8;
      if (t==='odd' && E.toFinish(c,p)===1 && !hand.includes('ones')) score-=6;
      if (p === E.FINISH) { score += 26; return; }
      furthest = Math.max(furthest,progress);
      if (s.frozen[c][i]) score -= 5;
      if (!E.isOnRing(p)) return;
      // 驱逐令：还在原地就会被当作撞回机库，蹲格不再有收益
      const evicted = (s.evicts || []).some(x => x.color === c && x.plane === i && x.at === p);
      if (evicted) score -= 6 + 0.3*progress;
      const cell = E.ringNumber(c,p);
      const shop = s.shops.includes(cell);
      if (!evicted && (E.CARD_CELLS.includes(cell) || shop)) {
        score += s.planes[c].filter(E.isInFlight).length > 1 ? 22 : 3;   // 驻守再触发：抽卡格不二选一、商店不打折（v0.15.3）
        if (shop && ['subsidy','clever'].includes(t)) score += 8;
        if (t === 'hoarder' && hand.length < 7) score += 6;
      }
      score -= danger(s,c,p)*(3+0.12*progress)*st.danger;
    });
    if (firstRace(s,c)) score += furthest*0.55;
    if (t === 'ambition' && s.firstArrive === c) score += 25;
    // 忍耐者触发后从 L1 精确走 5 步，临近触发时保留能控制点数的牌。
    if (wait && s.planes[c][3]!==E.FINISH && hand.some(k=>['remote','whim','wind','convert'].includes(k))) score += 24;
    if (t === 'patient' && s.round > E.PATIENT_ROUND && !s.ranks.length) score += 25;
    if (s.rules.hp) score += 0.12*s.hp[c] + 0.035*s.maxHp[c] - Math.max(0,120-s.hp[c])*(wait ? 0.6 : 0.25);
    score += Math.min(coins,12)*1.65 + Math.max(0,coins-12)*0.6 + Math.min(coins,0)*6;
    score += hand.reduce((sum,k) => sum + worth(s,c,k),0)*st.hand;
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
        rage:8,coinDrip:11,wrongway:-8,despair:-18,backfire:-8,bounty:-5,half:7,far:8})[e.card] ?? 4;
      if (e.card==='slump') score-=8;
      else if (e.card==='armor' && !E.defense(s,c).base) continue;
      else score += v * (t === 'boats' && dice.includes(e.card) ? 1.6 : 1);
    }
    if (s.phase === 'roll' && E.currentColor(s) === c) score += inFlight(s,c) ? 9 : 3;
    return score - 10*s.skips[c];
  }

  function evaluate(root,c,st = STYLES.standard) {
    const objective=T.objective(root,c);
    const opponents = E.activeColors(root).filter(o => o!==c).map(o =>
      ({o,base:position(root,o),weight:threat(root,o)*st.press}));
    const base = position(root,c,st);
    const urgent = opponents.some(({o})=>patient(root,o) && root.round>=68);
    return s => {
      if (s.dead.includes(c)) return -5000;
      if (s.ranks[root.ranks.length] === c) return 5000;
      let value = (position(s,c,st)-base)*(urgent ? 1.45 : 1)+objective(s);
      for (const {o,base:b,weight} of opponents) {
        if (s.dead.includes(o)) value += 180;
        else if (s.ranks.includes(o)) value -= 1200;
        else {
          value -= (position(s,o)-b)*weight;
          if (E.hasTrait(root,o,'finance') && root.coins[o]<10 && s.coins[o]>=10) value-=6;
        }
      }
      return value;
    };
  }

  // 先生成参数完整的行动。大量同类目标和换牌子集用启发式筛选。
  /**
   * 呼风唤雨和终点跑道里的飞机：付得起就直接走到终点（'go'），
   * 付不起就留着攒金币，不为一两步用掉（'keep'）。跑道里没有飞机时照常估分。
   */
  function windPlan(s,c) {
    const lone = E.loneGhost(s,c);
    const left = s.planes[c].concat(lone ? [lone.pos] : []).map(p=>E.toFinish(c,p)).filter(n=>n!==null);
    if (!left.length || E.closedF(s,c)) return '';
    return Math.min(...left)<=E.windMax(s,c) ? 'go' : 'keep';
  }
  function actions(s,c) {
    if (!E.canPlayCards(s,c)) return [];
    const result = [], seen = new Set();
    s.hands[c].forEach((id,index) => {
      if (seen.has(id) || (id === 'remote' && s.ti.remote)) return;
      const waiting=E.pieWait(s,c);
      const investing=waiting && (E.hasFx(s,'invest',c) || (s.ti.cards===0 && s.hands[c].includes('invest')));
      if (waiting && [...dice,'half','far','again','again3','boost','earlyBird'].includes(id) &&
          !(investing && ['remote','sixes','whim'].includes(id)) && id!=='sixes') return;
      seen.add(id);
      const o = E.cardOptions(s,c,id);
      if (!o.ok || (id==='wind' && windPlan(s,c)==='keep')) return;
      const add = fields => result.push({type:'play',index,...fields});
      const xs = o.choices;
      switch (o.target) {
        case 'none': add({}); break;
        case 'value': xs.forEach(value => add({value})); break;
        case 'player': case 'lane':
          xs.forEach(target => {
            if (waiting && id==='sixes' && !investing &&
                (target===c || short(s,target) || !s.planes[target].includes(E.ENTRY))) return;
            add({target});
          });
          break;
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
            const options = new Set(cells.map(r=>E.ringNumber(target,E.encRel(r))));
            if (target===c) {
              for (const x of T.pins(s,c)) options.add(E.ringNumber(x.color,s.planes[x.color][x.plane]));
              if (s.planes[c].filter(E.isInFlight).length>=2) {
                for (const at of [...E.CARD_CELLS,...s.shops]) options.add(at);
              }
            }
            for (const cell of options) if (o.cells.includes(cell)) add({target,plane,cell});
          }
          break;
        case 'cell': case 'cell2': {
          if (id==='gift') {
            const a=A.planCard(s,c,index);
            if (a) add(a);
          } else {
            const candidates=E.activeColors(s).filter(o=>o!==c && !E.hasTrait(s,o,'boats'));
            const foe=best(candidates,o=>threat(s,o));
            if (!foe) break;
            const p=Math.max(...s.planes[foe].filter(p=>p>=0 && p<E.ENTRY));
            if (p<0) break;
            for (const d of [3,2,4,1,5,6,7]) {
              if (p+d>E.ENTRY || !E.dieValues(s,foe).includes(d)) continue;
              const cell=E.ringNumber(foe,p+d);
              if (xs.includes(cell)) { add({cell}); break; }
            }
          }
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
    return T.legal(s).map(m => {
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
    function expand(s,path,prior=0) {
      const list = [];
      for (const a of actions(s,c)) {
        if (expired()) break;
        const id = s.hands[c][a.index];
        const {state:next,events}=E.resolve(s,a,(q,state)=>answer(state,q));
        const blocked=events.some(e=>e.type==='negated' && e.ctx?.card===id);
        const bonus=prior+(blocked ? 0 : T.counter(s,c,id,a))+(id==='wind' && windPlan(s,c)==='go' ? 30 : 0);
        const p = {id,path:path.concat(a),after:next,bonus,value:score(next)+bonus};
        // 破防、控骰和联合可能在掷骰之后才移走目标，给这些前置动作保留搜索机会。
        if (['link','mute','wind','whim','rampage'].includes(id) && T.pins(s,c).length) p.value+=25;
        if (id==='ascend' && next.hands[c].includes('promote')) p.value += 80;
        if (id==='rage' && next.hands[c].some(k=>E.ATTACKS[k])) p.value += 25;
        if (next.phase==='over' || !active(next,c) || E.currentColor(next)!==c || next.turnNo!==root.turnNo) {
          all.push(p);
        } else if (id==='remote') {
          p.value = expected(rolls(next,c,score),E.rollChoice(next))+bonus;
          all.push(p);
        } else list.push(p);
      }
      return trim(list,cfg.width);
    }
    const first = expand(root,[]);
    const second = [];
    for (const p of first) {
      if (expired()) break;
      second.push(...expand(p.after,p.path,p.bonus));
    }
    for (const p of [{path:[],after:root}, ...first, ...trim(second,cfg.width)]) {
      if (expired() && all.some(x=>!x.path.length)) break;
      p.value = expected(rolls(p.after,c,score),E.rollChoice(p.after))+(p.bonus||0);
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
    E.useMap(state.map);   // 后台线程里先切到这局的地图
    const cfg = levels[level];
    if (!cfg) return A[method](state,arg);
    const c = E.currentColor(state);
    if (method==='chooseCard' && !E.canPlayCards(state,c)) return null;
    const deadline = performance.now()+limitMs;
    const expired = () => performance.now()>=deadline;
    const st = styleOf(state,c,level);
    const root = sample(state,c,0), score = evaluate(root,c,st);
    if (method==='chooseSteps' || method==='chooseRoll') return best(rolls(root,c,score,arg),p=>p.value).action;
    if (method==='chooseCard' && !actions(root,c).length) return null;
    const choices = method==='chooseMove' ? moves(root,score) : plans(root,c,score,cfg,expired);
    choices.sort((a,b)=>b.value-a.value);
    if (!cfg.samples || choices.length<2 || choices[0].value>=4999) return choices[0].action;
    const top = choices.slice(0,3);
    for (const p of top) p.results = [];
    for (let n=1; n<=cfg.samples && !expired(); n++) {
      const world = sample(state,c,n), evaluateWorld = evaluate(world,c,st);
      const scores = top.map(p=>rollout(world,c,method,p,cfg.depth,n,evaluateWorld,expired));
      if (expired()) break;
      top.forEach((p,i)=>p.results.push(scores[i]));
    }
    // 一次抽样里碰巧冲线或出局，不应淹没当前确定能获得的收益。
    const bounded = x => Math.max(-160,Math.min(160,x));
    return best(top,p=>p.results.length ? 0.6*p.value + 0.4*average(p.results.map(bounded)) : p.value).action;
  }
  return { levels, STYLES, decide, answer, mulligan, sample, actions, worth };
});
