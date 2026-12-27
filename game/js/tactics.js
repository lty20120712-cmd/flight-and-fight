/* 特性战术。只从当前局面重建目标，反制、出局和新一轮开始后重新判断。 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./engine'),require('./ai'));
  else root.FXQ.Tactics = factory(root.FXQ.Engine,root.FXQ.AI);
})(globalThis, function (E,A) {
  'use strict';
  const has = (s,c,k) => E.hasTrait(s,c,k);
  const last = (s,c) => s.planes[c].filter(p=>p!==E.FINISH).length===1;
  const count = (s,c) => s.planes[c].filter(E.isInFlight).length;
  const ahead = (s,c) => Math.max(0,...s.planes[c].map((p,i)=>p===E.FINISH ? 0 :
    A.progOf(s,c,i) - (E.lapRule(s,c,i) ? E.RING : 0)));
  const near = (s,c) => last(s,c) && ahead(s,c)>=48;
  const patient = (s,c) => has(s,c,'patient') && !s.ranks.length && s.round<=E.PATIENT_ROUND;
  const hasOne = (s,c,cards) => cards.some(k=>s.hands[c].includes(k));
  const precision = ['remote','whim','convert','wind'];
  const tactics = ['strike','teleport','fight','swap','link'];
  const safety = ['hold','guardB','heal','healPro','revive','desperate','drain','growPro'];
  const cannotUse = ['promote','rampage','soul','spirit','swap','fight','molt','localize','second','earlyBird','teamwork','boost'];
  const earn = ['draw2','steal','stealPro','invest','store','gift'];
  const expiring = (s,n) => s.round%n===n-1;

  // 真正整回合驻守过的飞机优先于刚落地的飞机。按颜色和机号跟踪，不把威胁转移给队友。
  function camp(s,c,i) {
    const p=s.planes[c][i];
    if (!E.isOnRing(p) || E.isOut(s,c)) return 0;
    const at=E.ringNumber(c,p);
    if (!E.CARD_CELLS.includes(at) && !s.shops.includes(at)) return 0;
    const n=s.stays?.find(x=>x.color===c && x.plane===i && x.at===at)?.count || 0;
    if (!n && count(s,c)<2) return 0;
    return n ? 65+Math.min(n,4)*15 : 39;
  }
  const farms = (s,c) => s.planes[c].reduce((v,_,i)=>v+camp(s,c,i),0);
  const pins = (s,c) => E.activeColors(s).filter(o=>o!==c).flatMap(o=>
    s.planes[o].map((_,i)=>({color:o,plane:i,value:camp(s,o,i)})).filter(x=>x.value));
  // 获得牌时优先补齐驱逐手段。打出时按实际驱逐效果评分，避免因留牌分高而舍不得用。
  function removalValue(s,c,id) {
    if (has(s,c,'boats') && cannotUse.includes(id)) return 0;
    if (id==='strike' || id==='teleport') return 11;
    if (id==='swap' && s.planes[c].some(E.isOnRing)) return 10;
    if (id==='link' && count(s,c)) return 9;
    if (id==='fight' && count(s,c)) return 6;
    if (['slump','sleep','mute','together'].includes(id)) return 5;
    return 0;
  }
  function canDisplace(s,c,x) {
    if (!E.canPlayCards(s,c)) return false;
    return s.hands[c].some(id=>{
      if (!tactics.includes(id)) return false;
      const opt=E.cardOptions(s,c,id);
      if (!opt.ok || (id==='link' && (!count(s,c) || s.frozen[x.color][x.plane]))) return false;
      return (opt.enemies || opt.choices).some(p=>p.color===x.color && p.plane===x.plane);
    });
  }

  // 机库防御按攻击者分别算。暗牌只算数量，不读取牌名。
  function exposure(s,c) {
    if (!s.rules.hp || E.hasFx(s,'hold',c) || E.isOut(s,c)) return 0;
    let risk=0;
    for (const o of E.activeColors(s)) {
      if (o===c || !E.canUseCards(s,o)) continue;
      const def=E.defense(s,c,o).value;
      let incoming=0;
      for (const k of E.visibleHand(s,c,o)) {
        if (k===null) incoming+=Math.max(0,60-def)*0.09;
        else if (k==='halve') incoming+=s.hp[c]/2;
        else if (E.ATTACKS[k]) incoming+=Math.max(0,E.attackValue(s,o,E.ATTACKS[k])-def);
      }
      risk+=Math.min(incoming,240)+Math.max(0,60-def)*0.35;
    }
    if (s.hands[c].includes('guardB')) risk=Math.max(0,risk-45);
    return risk;
  }

  // 每个大特性返回当前阶段及该阶段的局面目标。比较时用同一阶段计算前后差值。
  const standard = () => ({phase:'race', utility:()=>0});
  const major = {
    boats(s,c) {
      const risk=exposure(s,c);
      const guard=s.rules.hp && (risk>=90 || s.hp[c]<=risk+90);
      const lane=E.toFinish(c,s.planes[c][3])!==null;
      return {phase:guard?'survive':lane?'exact':count(s,c)?'breakthrough':'launch',
        utility:x=>{
          const p=x.planes[c][3], flight=E.isInFlight(p);
          let v=flight ? 14 : 0;
          if (x.passes[c][3]>0) v+=20;
          if (E.toFinish(c,p)!==null) v+=14;
          if (guard) v+=0.16*x.hp[c]-0.22*exposure(x,c);
          if (flight && hasOne(x,c,['untouch','nullify'])) v+=9;
          return v;
        }};
    },
    pie(s,c) {
      if (!E.pieWait(s,c)) return {phase:'catch-up',utility:x=>count(x,c)*7};
      return {phase:'build',utility:x=>!E.pieWait(x,c) ? 28 :
        Math.min(7,x.hands[c].length)*3+Math.min(10,x.coins[c])*1.2+
        (hasOne(x,c,precision) ? 9 : 0)};
    },
    ambition(s,c) {
      if (s.firstArrive) return standard();
      const rival=Math.max(0,...E.activeColors(s).filter(o=>o!==c).map(o=>ahead(s,o)));
      const salvage=rival>=56 && ahead(s,c)<32 && !hasOne(s,c,['promote','teleport','strike','skip']);
      return {phase:salvage?'limit-loss':'first-arrival',utility:x=>{
        if (x.firstArrive===c) return 110;
        if (salvage) return Math.min(x.coins[c],5)*3+(x.hands[c].includes('free')?10:0);
        return ahead(x,c)*0.85+(count(x,c)>0?10:0);
      }};
    },
    hoarder(s,c) {
      const n=s.hands[c].length;
      return {phase:n<7?'refill':n===7?'protect-seven':'spend-surplus',utility:x=>{
        const cards=x.hands[c].length;
        return Math.min(cards,7)*3+(cards>=7?12:0)+Math.min(1,farms(x,c))*21;
      }};
    },
    patient(s,c) {
      if (!patient(s,c)) return standard();
      const four=E.LAP_PLANE;
      const late=s.round>=56 && !near(s,c);
      const ready=s.planes[c][four]===E.FINISH;
      return {phase:ready?'deny':late?'prepare-81':'finish-four',utility:x=>{
        const done=x.planes[c][four]===E.FINISH;
        let v=done?72:0;
        if (!done && E.isInFlight(x.planes[c][four])) v+=A.progOf(x,c,four)*0.35;
        if (late && !done && x.hands[c].includes('wind')) v+=Math.min(5,x.coins[c])*2;
        if (late && x.rules.hp) v+=x.hp[c]*0.07;
        return v;
      }};
    },
    finance(s,c) {
      const n=s.coins[c];
      return {phase:n<7?'save':n<10?'cross-ten':'reinvest',utility:x=>{
        const cash=x.coins[c];
        const drip=E.hasFx(x,'coinDrip',c);
        return (cash===9 && drip?8:0)+(Math.min(1,farms(x,c))*12)+
          (cash>=10 && x.hands[c].includes('store')?4:0);
      }};
    }
  };
  const plan=(s,c)=>(major[E.traitOf(s,c)] || standard)(s,c);

  function cardValue(s,c,id,t) {
    if (t==='boats') {
      if (cannotUse.includes(id)) return -Infinity;
      if (id==='armor' && !E.defense(s,c).base) return -Infinity;
      if (['quick','sixes','whim','wind','again3','untouch'].includes(id)) return 5;
    }
    if (['second','earlyBird'].includes(id) && s.planes[c].includes(E.HANGAR))
      return ['hoarder','subsidy','finance','clever'].includes(t) ? 6 : 3;
    if (t==='lowbar' && !count(s,c) && precision.includes(id)) return 2;
    if (t==='collector' && (earn.includes(id) || precision.includes(id))) return 2;
    if (t==='odd' && ['ones','half','quick'].includes(id)) return 2;
    if (t==='thatsit' && s.hands[c].includes('whim') && ['again3','boost','again','invest'].includes(id)) return 4;
    if (t==='pie' && E.pieWait(s,c) && id==='invest') return 6;
    if (t==='hoarder' && earn.includes(id)) return 4;
    if (t==='patient' && patient(s,c) && s.planes[c][3]!==E.FINISH &&
        ['promote','ascend','earlyBird','wind','convert'].includes(id)) return 4;
    if (t==='finance' && ['store','wind','coinDrip'].includes(id)) return 4;
    if (t==='ambition' && !s.firstArrive && ['boost','localize','free'].includes(id)) return 3;
    if (t==='safekeep' && expiring(s,E.SAFE_EVERY) && ['nullify','bounce','untouch'].includes(id)) return 2;
    return 0;
  }

  // 给实际打出的牌估算未来几轮才体现的收益。只对当前目标计分。
  function counter(s,c,id,a) {
    const o=a.target, mine=E.traitOf(s,c);
    if (id==='slump') return E.activeColors(s).filter(x=>x!==c).reduce((v,x)=>
      v+(farms(s,x)?20:0)+(['subsidy','clever','finance'].includes(E.traitOf(s,x))?7:0),0);
    if (id==='second' && count(s,c)===1 && s.planes[c].some(p=>E.isOnRing(p) &&
        [...E.CARD_CELLS,...s.shops].includes(E.ringNumber(c,p)))) return 15;
    if (id==='whim' && mine==='thatsit' && hasOne(s,c,['again3','again','boost'])) return 6;
    if (id==='invest' && o===c && E.pieWait(s,c)) return 13;
    if (id==='remote' && E.hasFx(s,'invest',c) && !E.asleep(s,c)) {
      const space=E.handMax(s,c)-s.hands[c].length+1;
      return Math.max(0,Math.min(space,a.value)-3)*5;
    }
    if (id==='sixes' && E.pieWait(s,c) && o!==c && !last(s,o) && s.planes[o].includes(E.ENTRY) &&
        s.hands[c].length>=4 && !has(s,o,'ambition')) return 30;
    if (id==='invest' && o===c && mine==='odd') return 3;
    if (id==='ones' && o===c && mine==='lowbar' && !count(s,c)) return 7;
    if (id==='armor' && !E.defense(s,c).base) return -25;
    if (id==='hold' && s.rules.hp && exposure(s,c)>=75) return 12;
    if (id==='store' && ['subsidy','clever','finance'].includes(mine)) return 4;
    if (!o || o===c || !s.planes[o]) return 0;
    const t=E.traitOf(s,o), n=s.hands[o].length;
    const steal=['steal','stealPro','regret'].includes(id);
    const control=['skip','sleep','despair','silence','tired','ones'].includes(id);
    const hit=tactics.includes(id);
    const i=a.plane2 ?? a.plane;
    const stalled=E.pieWait(s,o);
    let bonus=0;
    if (id==='link' && count(s,c) && camp(s,o,i) && !s.frozen[o][i]) bonus+=22;
    if (id==='mute' && farms(s,o) && hasOne(s,c,tactics)) bonus+=13;
    if (farms(s,o) && id==='sleep') bonus+=18;
    if (E.pieWait(s,c) && !last(s,o) && ahead(s,o)>=45 && (control || hit) && !farms(s,o)) bonus-=70;
    if ((patient(s,c) || has(s,c,'ambition') && !s.firstArrive) && ahead(s,o)>=48 && control) bonus+=13;
    if (near(s,o) && (control || hit)) bonus+=24;
    if (id==='fight' || id==='bet') {
      if (t==='fortune' && !s.hands[c].includes('sure')) bonus-=40;
      if (mine==='fortune') bonus+=id==='bet'?10:6;
      if (id==='fight') bonus-=A.progOf(s,c,a.plane)*0.28;
    }
    if (id==='despair' && ahead(s,o)<42 && !(patient(s,o)&&s.round>=76)) bonus-=30;
    switch (t) {
      case 'subsidy': case 'clever':
        if (id==='sleep' && farms(s,o)) bonus+=8;
        break;
      case 'lowbar':
        if (hit && !camp(s,o,i) && A.progOf(s,o,i)<20) bonus-=13;
        if (id==='ones' && !count(s,o)) bonus-=25;
        break;
      case 'collector': if (steal && n>=5) bonus+=9; break;
      case 'odd': if (id==='ones' && ahead(s,o)<58) bonus+=6; break;
      case 'boats':
        if (hit && s.passes[o][3]>0) bonus+=32;
        if (id==='ones' && !E.diceFx(s,o)) bonus-=25;
        if (s.rules.hp && id==='knife' && E.defense(s,o,c).value===0) bonus+=11;
        break;
      case 'surprise': if (id==='sleep' && expiring(s,E.SURPRISE_EVERY)) bonus+=12; break;
      case 'thatsit': if (id==='stealPro' && E.visibleHand(s,c,o).includes('whim')) bonus+=14; break;
      case 'safekeep':
        if (steal && expiring(s,E.SAFE_EVERY)) bonus+=9;
        if (id==='reveal' && !expiring(s,E.SAFE_EVERY) && E.secretFlags(s,o).filter(Boolean).length>=3) bonus+=8;
        break;
      case 'pie':
        if (stalled && (id==='invest'||id==='ones'||id==='skip')) bonus-=25;
        if (stalled && (id==='sleep'||steal)) bonus+=9;
        break;
      case 'ambition': if (!s.firstArrive && (hit||control) && ahead(s,o)>34) bonus+=18; break;
      case 'hoarder': if (steal && n===7) bonus+=27; break;
      case 'patient':
        if (patient(s,o)) {
          if (i===E.LAP_PLANE && hit) bonus+=25;
          if (s.round>=76 && ['despair','sleep','silence'].includes(id)) bonus+=18;
        }
        break;
      case 'finance': if (steal && s.coins[o]===9) bonus+=4; break;
    }
    return bonus;
  }

  // 同一飞机被调离才算驱逐。对方另一个跑图的飞机被打回去不会获得此项奖励。
  function objective(s,c) {
    const goal=plan(s,c), base=goal.utility(s), targets=pins(s,c);
    const danger=exposure(s,c), own=pinsForOwner(s,c);
    const pieRivals=E.activeColors(s).filter(o=>o!==c && E.pieWait(s,o));
    return x=>{
      let v=goal.utility(x)-base;
      for (const i of own) if (x.planes[c][i]!==s.planes[c][i] && count(x,c)>=2) v-=20;
      if (x.rules.hp) v+=(danger-exposure(x,c))*0.08;
      for (const {color:o,plane:i,value} of targets) {
        if (x.planes[o][i]!==s.planes[o][i] || E.isOut(x,o)) v+=value;
      }
      for (const o of pieRivals) if (!E.pieWait(x,o)) v-=9;
      return v;
    };
  }

  function pinsForOwner(s,c) {
    return s.planes[c].map((_,i)=>i).filter(i=>camp(s,c,i)>0);
  }

  // 正常起飞只用默认出库机，笨鸟先飞允许在多个机号间规划；第二条路等由引擎指定机号。
  function legal(s) {
    if (E.hasFx(s,'earlyBird',E.currentColor(s))) return s.legal;
    const first=s.legal.find(m=>m.kind==='takeoff');
    return first ? s.legal.filter(m=>m.kind!=='takeoff'||m===first) : s.legal;
  }
  return {camp,farms,pins,plan,cardValue,objective,counter,exposure,legal,safety,near,removalValue,canDisplace};
});
