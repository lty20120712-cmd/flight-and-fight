// node game/tools/arena.js [种子数] [easy,hard,...] [首种子] [classic,faf] [线程数]
const {Worker,isMainThread,parentPort} = require('node:worker_threads');
const E = require('../js/engine'), A = require('../js/ai'), S = require('../js/strategy');
const previous = require('../tests/strategy-0.14.0');
const T = require('../js/tactics');
const grade = l => l.replace(/^old-/,'');
const strategy = l => l.startsWith('old-') ? previous : S;
const policy = l => l==='old-easy' ? A : strategy(l);

function play({seed,mode,seats}) {
  const colors = E.ORDER.slice(0,seats.length);
  const level = c => seats[colors.indexOf(c)];
  // 独立的实体骰子流，不受搜索次数影响。简单电脑平分时的随机打破也固定种子。
  function stream(n) {
    return () => {
      n = (Math.imul(n,1664525)+1013904223)>>>0;
      return n/4294967296;
    };
  }
  const die = stream(seed ^ 0x47f5913a);
  Math.random = stream(seed ^ 0x75ee1);
  const times = {}, farming = {};
  const stats = l => farming[l] ||= {turns:0, exposed:0, displaced:0, equipped:0, converted:0, stays:0};
  let turn=-1, marked=[], equipped=false;
  let s = E.createGame({mode,players:colors.map(color=>({color,type:'ai'})),seed,
    hidden:true,twoLaps:true,traits:mode!=='faf',ban:true});
  function respond(q,state) {
    return policy(level(q.player)).answer(state,q);
  }
  let steps = 0;
  while (s.phase!=='over') {
    if (++steps>10000) throw Error('超出行动上限 '+seed);
    const c = s.phase==='mulligan' ? s.mulligan[0] : E.currentColor(s), l = level(c);
    function choose(method,arg) {
      const t = performance.now();
      const result = strategy(l).decide(s,method,grade(l),arg,Infinity);
      (times[l] ||= []).push(performance.now()-t);
      return result;
    }
    let a;
    if (s.phase!=='mulligan' && turn!==s.turnNo) {
      turn=s.turnNo;
      marked=T.pins(s,c).filter(x=>x.value>=65).map(x=>({...x,pos:s.planes[x.color][x.plane]}));
      stats(l).turns++;
      if (marked.length) stats(l).exposed++;
      equipped=marked.some(x=>T.canDisplace(s,c,x));
      if (equipped) stats(l).equipped++;
    }
    if (s.phase==='mulligan') a = {type:'mulligan',color:c,indices:policy(l).mulligan(s,c)};
    else if (s.phase==='move') {
      // 简单电脑沿用界面相同落点自动选第一架的行为。
      let auto = s.legal.length===1;
      if (!auto && l==='old-easy') {
        const view = E.clone(s);
        view.fakes = view.fakes.filter(x=>x.by===c);
        auto = new Set(s.legal.map(m=>{
          const after = E.applyMove(view,m.plane).state;
          return JSON.stringify(colors.map(o=>after.planes[o].slice().sort((a,b)=>a-b)));
        })).size===1;
      }
      a = {type:'move',plane:auto ? s.legal[0].plane : choose('chooseMove')};
    }
    else {
      if (E.canPlayCards(s,c)) a = choose('chooseCard');
      if (!a) {
        const [lo,hi] = E.dieRange(s,c), roll = () => lo+Math.floor(die()*(hi-lo+1));
        const choice = E.rollChoice(s);
        if (choice==='wind') a = {type:'roll',steps:E.windMax(s,c)>0 ? choose('chooseSteps') : 0};
        else if (choice==='two') {
          const pair = [roll(),roll()];
          a = {type:'roll',pair,value:choose('chooseRoll',pair)};
        } else a = {type:'roll',value:choice ? choose('chooseRoll') : roll()};
      }
    }
    const r = E.resolve(s,a,respond);
    for (const ev of r.events) if (ev.type==='stay') stats(level(ev.color)).stays++;
    if (marked.some(x=>r.state.planes[x.color][x.plane]!==x.pos)) {
      stats(l).displaced++;
      if (equipped) stats(l).converted++;
      marked=[];
    }
    s = r.state;
  }
  if (new Set(s.ranks).size!==seats.length) throw Error('排名不完整');
  return {seed,mode,seats,order:s.players.map(p=>p.color),traits:s.traits,ranks:s.ranks,
    result:s.ranks.map(level),rounds:s.round,eliminated:s.dead,steps,farming,times};
}

if (!isMainThread) {
  parentPort.on('message',job=>{
    try { parentPort.postMessage(play(job)); }
    catch (err) { console.error(job); throw err; }
  });
} else {
  const [n='2',ls='easy,hard',start='14100',modes='classic,faf',threads='4'] = process.argv.slice(2);
  const levels = ls.split(','), jobs = [], results = [], times = {};
  if (levels.length<2 || levels.length>4 || levels.some(x=>!Object.hasOwn(S.levels,grade(x)))) throw Error('难度参数无效');
  for (let i=0;i<+n;i++) for (const mode of modes.split(',')) for (let j=0;j<levels.length;j++) {
    jobs.push({mode,seed:+start+i,seats:levels.slice(j).concat(levels.slice(0,j))});
  }
  const total = jobs.length;
  for (let k=0;k<Math.min(+threads,total);k++) {
    const w = new Worker(__filename);
    w.on('message',r=>{
      for (const [l,xs] of Object.entries(r.times)) (times[l] ||= []).push(...xs);
      delete r.times;
      results.push(r);
      console.error(results.length+'/'+total,r.mode,r.seed,r.result.join('>'),r.rounds);
      if (jobs.length) w.postMessage(jobs.shift()); else w.terminate();
      if (results.length===total) {
        const timings = {};
        for (const [l,xs] of Object.entries(times)) {
          xs.sort((a,b)=>a-b);
          timings[l] = {decisions:xs.length,p50:xs[Math.floor(xs.length*.5)],p95:xs[Math.floor(xs.length*.95)],max:xs.at(-1)};
        }
        results.sort((a,b)=>a.seed-b.seed || a.mode.localeCompare(b.mode) || a.seats.join().localeCompare(b.seats.join()));
        console.log(JSON.stringify({version:E.VERSION,timings,results},null,2));
      }
    });
    w.postMessage(jobs.shift());
  }
}
