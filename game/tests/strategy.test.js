// node game/tests/strategy.test.js
const assert = require('node:assert/strict');
const E = require('../js/engine');
const A = require('../js/ai');
const S = require('../js/strategy');
const T = require('../js/tactics');
const previous = require('./strategy-0.14.0');
let count = 0;
function game() {
  let s = E.createGame({players:E.ORDER.map(color=>({color,type:'ai'})),seed:42,firstColor:'red',hidden:true});
  while (s.phase==='mulligan') s=E.resolve(s,{type:'mulligan',color:s.mulligan[0],indices:[]}).state;
  for (const c of E.ORDER) {
    s.hands[c].forEach(k=>s.pool[k]++);
    s.hands[c]=[];
    s.secret[c]={};
    s.planes[c]=[4,10,20,30];
  }
  return s;
}
function test(name,fn) { fn(game()); count++; console.log('✓ '+name); }
const choose = (s,level='normal') => S.decide(s,'chooseCard',level,undefined,Infinity);
const respond = (q,s) => S.answer(s,q);
const play = (s,a) => E.resolve(s,a,respond).state;
for (const l of Object.keys(S.levels)) {
  test(l+' 飞黄腾达接遥控骰子，优先获胜',s=>{
    s.hands.red=['promote','remote'];
    s.planes.red=[40,55,55,55];
    const before=E.clone(s), a=choose(s,l);
    assert.deepEqual(s,before);
    assert.deepEqual(a,{type:'play',index:0,plane:0});
    s=play(s,a);
    const b=choose(s,l);
    assert.equal(b.value,5);
    s=play(play(s,b),{type:'roll',value:2});
    assert.equal(play(s,{type:'move',plane:0}).ranks[0],'red');
  });
}
test('旧版对照保留原简单策略，新版简单也能规划连招',s=>{
  s.hands.red=['promote','remote'];
  s.planes.red=[40,55,55,55];
  assert.deepEqual(previous.decide(s,'chooseCard','easy'),A.chooseCard(s));
  assert.equal(choose(s,'easy').index,0);
});
test('一步登天必须先于飞黄腾达',s=>{
  s.planes.red=[40,55,55,55]; s.hands.red=['promote','ascend'];
  const a=choose(s);
  assert.equal(a.index,1);
  s=play(s,a);
  assert.equal(play(s,choose(s)).ranks[0],'red');
});
test('选特性结合手牌和局面',s=>{
  const q={kind:'trait',player:'red',options:['fortune','odd','useless']};
  assert.equal(S.answer(s,q),'odd');
  s.hands.red=['bet','fight'];
  assert.equal(S.answer(s,q),'fortune');
  for (const id of E.TRAIT_IDS) assert.equal(S.answer(s,{...q,options:[id]}),id);
});
test('分一杯羹等待期间保留控骰牌',s=>{
  s.traits.red='pie'; s.pie.red=true; s.hands.red=['remote','sixes'];
  s.planes.red.fill(E.HANGAR);
  assert.equal(choose(s),null);
});
test('忍耐者留牌等待第81轮，再精确冲线',s=>{
  s.traits.red='patient'; s.round=78; s.hands.red=['remote']; s.planes.red.fill(E.HANGAR);
  assert.equal(choose(s),null);
  s.round=81; s.planes.red=[55,55,55,50];
  assert.equal(choose(s).value,5);
});
test('与众不同使用7点冲线',s=>{
  s.traits.red='odd'; s.planes.red=[48,55,55,55]; s.hands.red=['remote'];
  assert.equal(choose(s).value,7);
});
test('胸怀大志开局抢首架，避免先飞双圈机',s=>{
  s.traits.red='ambition'; s.rules.twoLaps=true; s.planes.red.fill(E.HANGAR);
  assert.notEqual(S.decide(E.applyRoll(s,6).state,'chooseMove','normal'),3);
});
test('卡片收藏家优先补手牌，理财大师优先跨过10金币',s=>{
  const q={kind:'pity',player:'red',coins:9,amount:2};
  s.hands.red=Array(6).fill('guardB'); s.traits.red='hoarder';
  assert.equal(S.answer(s,q),0);
  s.traits.red='finance';
  assert.equal(S.answer(s,q),1);
});
test('小机灵鬼遇到低价值货架刷新',s=>{
  s.traits.red='clever';
  assert.deepEqual(S.answer(s,{kind:'store',player:'red',refresh:true,coins:4,offers:['gift'],prices:[3]}),{refresh:true});
});
test('破釜沉舟更看重控骰，差强人意可用1起飞',s=>{
  s.planes.red.fill(E.HANGAR);
  assert.ok(S.worth(s,'red','remote','boats')>S.worth(s,'red','remote','useless'));
  s.traits.red='lowbar'; s.hands.red=['ones'];
  assert.equal(S.decide(s,'chooseRoll','normal',[1,2]),1);
});
test('暗牌和牌池互换、改变引擎随机状态，不影响同一观察者的样本与选择',s=>{
  s.hands.red=['strike','remote'];
  const other=E.clone(s);
  function set(x,k) { x.hands.blue=[k,'skip']; x.secret.blue={[k]:1}; x.pool[k]--; x.pool.skip--; }
  set(s,'nullify'); set(other,'molt'); other.rng=8;
  for (const n of [0,1,2,3]) {
    const sample=S.sample(s,'red',n);
    assert.deepEqual(sample,S.sample(other,'red',n));
    assert.equal(sample.hands.blue[1],'skip');
  }
  assert.deepEqual(choose(s,'hard'),choose(other,'hard'));
});
test('模拟只把其他玩家的假宝箱视作普通宝箱',s=>{
  s.fakes=[{cell:1,by:'blue'},{cell:2,by:'red'}];
  const v=S.sample(s,'red',0);
  assert.deepEqual(v.fakes,[s.fakes[1]]);
  assert.ok(v.chests.includes(1));
});
test('逐种试用卡片，候选均能通过真实引擎结算',s=>{
  for (const k of E.CARD_IDS) {
    s.hands.red=[k,'gift','half']; s.hands.blue=['skip'];
    for (const a of S.actions(s,'red')) assert.doesNotThrow(()=>play(s,a),k);
  }
});
test('普通起飞按机库顺序；笨鸟先飞才评估额外出库机号',s=>{
  s.traits.red='patient'; s.rules.twoLaps=true;
  s.planes.red.fill(E.HANGAR);
  const m=E.applyRoll(s,6).state;
  assert.deepEqual(T.legal(m).map(x=>x.plane),[0]);
  for (const l of Object.keys(S.levels)) assert.equal(S.decide(m,'chooseMove',l),0);
  s.hands.red=['earlyBird']; s.planes.red[0]=10;
  const next=E.applyRoll(play(s,{type:'play',index:0}),6).state;
  assert.ok(T.legal(next).some(x=>x.kind==='takeoff' && x.plane===3));
  assert.equal(S.decide(next,'chooseMove','normal'),3);
});
test('忍耐者有机会时优先完成4号机，已有冠军后放弃等待',s=>{
  s.traits.red='patient'; s.rules.twoLaps=true;
  s.planes.red=[52,-1,-1,52];
  assert.equal(S.decide(E.applyRoll(s,3).state,'chooseMove','normal'),3);
  s.planes.red[3]=55;
  assert.equal(T.plan(s,'red').phase,'deny');
  s.ranks.push('blue');
  assert.equal(T.plan(s,'red').phase,'race');
});
test('破釜沉舟根据有效防御和多名对手的公开攻击牌调整生存优先级',s=>{
  s.traits.red='boats'; s.hp.red=400; s.maxHp.red=650;
  for (const c of ['blue','green','yellow']) s.hands[c]=['punch'];
  s.planes.red.fill(-1);
  assert.equal(E.defense(s,'red').value,60);
  const risk=T.exposure(s,'red');
  s.planes.red=[55,55,55,0];
  assert.equal(E.defense(s,'red').value,0);
  assert.ok(T.exposure(s,'red')>risk);
  assert.equal(T.plan(s,'red').phase,'survive');
  assert.equal(S.worth(s,'red','armor'),0);
  assert.equal(S.worth(s,'red','molt'),0);
  assert.equal(S.answer(s,{kind:'shop',player:'red',hp:265,hpCost:60,coins:9,options:['promote'],costs:[1]}),-1);
  s.rules.hp=false;
  assert.equal(T.plan(s,'red').phase,'breakthrough');
});
test('分一杯羹在等待时可用长远投资配合遥控骰子',s=>{
  s.traits.red='pie'; s.pie.red=true; s.planes.red.fill(-1);
  s.hands.red=['invest','remote'];
  const a=choose(s);
  assert.equal(a.target,'red');
  s=play(s,a);
  assert.equal(choose(s).value,6);
  assert.equal(S.answer(s,{kind:'react',player:'red',card:'nogo',ctx:{target:'blue',why:'finish'}}),false);
});
test('理财大师在10金币买低价卡，9金币卖牌，避免给对方触发奖励',s=>{
  s.traits.red='finance'; s.hands.red=['gift'];
  const q={kind:'store',player:'red',coins:10,offers:['gift'],prices:[1]};
  assert.deepEqual(S.answer(s,q),{buy:0});
  assert.deepEqual(S.answer(s,{...q,coins:9}),{sell:0});
  s.traits.blue='finance'; s.coins.blue=9;
  for (const c of ['blue','yellow','green']) s.planes[c].fill(-1);
  assert.equal(S.answer(s,{kind:'trade',player:'red',options:[{owner:'blue',card:'strike',value:5}]}),null);
});
test('胸怀大志抢首架、止损、恢复竞速',s=>{
  s.traits.red='ambition';
  assert.equal(T.plan(s,'red').phase,'first-arrival');
  s.planes.blue[0]=54; s.planes.red.fill(-1);
  assert.equal(T.plan(s,'red').phase,'limit-loss');
  s.firstArrive='blue';
  assert.equal(T.plan(s,'red').phase,'race');
});
test('卡片收藏家守7张，其他电脑优先破坏7张门槛',s=>{
  s.traits.blue='hoarder'; s.hands.blue=Array(7).fill('gift');
  assert.equal(T.plan(s,'blue').phase,'protect-seven');
  assert.equal(S.answer(s,{kind:'tradeOffer',player:'blue',card:'gift'}),'firm');
  assert.ok(T.counter(s,'red','steal',{target:'blue'})>0);
  s.hands.blue.pop();
  assert.equal(T.plan(s,'blue').phase,'refill');
  assert.equal(T.counter(s,'red','steal',{target:'blue'}),0);
});
test('周期奖励、藏牌、开局随心所欲和拼点均影响针对决策',s=>{
  s.round=14;
  for (const [trait,id] of [['surprise','sleep'],['safekeep','steal'],['thatsit','stealPro']]) {
    s.traits.blue=trait; s.hands.blue=['whim'];
    assert.ok(T.counter(s,'red',id,{target:'blue'})>0);
  }
  s.traits.blue='fortune';
  assert.ok(T.counter(s,'red','bet',{target:'blue'})<0);
  s.traits.blue='useless';
  assert.equal(T.counter(s,'red','bet',{target:'blue'}),0);
  assert.ok(S.worth(s,'red','store','subsidy')>S.worth(s,'red','store','useless'));
  assert.ok(S.worth(s,'red','draw2','collector')>S.worth(s,'red','draw2','useless'));
});
test('引擎按具体机号记录驻格，被传送后清除',s=>{
  s.planes.red=[10,20,-1,-1];
  s.shops=[]; s.chests=[]; s.supplies=[];
  s=play(E.applyRoll(s,2).state,{type:'move',plane:1});
  assert.deepEqual(s.stays,[{color:'red',plane:0,at:10,count:1}]);
  s.hands.blue=['teleport'];
  s=play(s,{type:'play',index:0,target:'red',plane:0,cell:2});
  assert.deepEqual(s.stays,[]);
});
function station(s,at) {
  s.planes.red.fill(-1); s.planes.yellow.fill(-1);
  s.planes.green=[48,-1,-1,-1];
  s.planes.blue=[E.relFromCell('blue',at),45,-1,-1];
  s.stays=[{color:'blue',plane:0,at,count:2}];
}
for (const mode of ['classic','faf']) for (const at of [23,24]) {
  test(mode+' 全难度锁定长期驻守的'+(at===23?'补给格':'商店格')+'飞机',s=>{
    s.rules.mode=mode; s.rules.hp=mode==='faf'; s.shops=[24];
    station(s,at); s.hands.red=['strike'];
    const [pin]=T.pins(s,'red');
    assert.ok(T.canDisplace(s,'red',pin));
    for (const l of Object.keys(S.levels)) {
      const a=choose(s,l);
      assert.equal(a.target,'blue'); assert.equal(a.plane,0);
      assert.equal(play(s,a).planes.blue[0],E.HANGAR);
    }
  });
}
test('驻格改变补给选牌和反弹目标，仍优先自己当回合夺冠',s=>{
  station(s,23);
  assert.equal(S.answer(s,{player:'red',kind:'pick',options:['promote','strike']}),1);
  assert.equal(S.answer(s,{player:'red',kind:'bouncePlane',color:'blue',choices:[0,1]}),0);
  s.planes.red=[53,55,55,55]; s.hands.red=['remote','strike']; s.ti.cards=1;
  assert.equal(choose(s).value,2);
});
test('有其他可移动飞机时保留己方补给格驻机',s=>{
  s.planes.red=[10,4,-1,-1]; s.shops=[]; s.chests=[];
  for (const o of ['blue','green','yellow']) s.planes[o].fill(-1);
  const m=E.applyRoll(s,2).state;
  assert.equal(S.decide(m,'chooseMove','normal'),1);
});
test('性格只对大师生效：其他难度忽略性格，常规性格等同不设',s=>{
  s.planes.red=[10,4,30,-1]; s.planes.blue=[12,20,-1,-1]; s.hands.red=['strike','remote','draw2'];
  const plain=l=>S.decide(s,'chooseCard',l,undefined,Infinity);
  for (const l of ['easy','normal','hard']) {
    const want=plain(l);
    for (const st of Object.keys(S.STYLES)) assert.deepEqual(S.decide({...s,styles:{red:st}},'chooseCard',l,undefined,Infinity),want);
  }
  assert.deepEqual(S.decide({...s,styles:{red:'standard'}},'chooseCard','master',undefined,Infinity),plain('master'));
  for (const st of Object.keys(S.STYLES)) assert.ok(S.decide({...s,styles:{red:st}},'chooseCard','master',undefined,Infinity)!==undefined);
});
for (const l of Object.keys(S.levels)) test(l+' 呼风唤雨：付得起直接到终点，付不起留着',s=>{
  s.planes.red=[51,-1,-1,-1]; s.hands.red=['wind']; s.coins.red=2;
  assert.equal(choose(s,l),null);
  s.coins.red=4;
  const a=choose(s,l); assert.deepEqual(a,{type:'play',index:0});
  const n=E.resolve(s,a,()=>false).state;
  assert.equal(S.decide(n,'chooseSteps',l,undefined,Infinity),4);
});
console.log(count+' 项通过');
