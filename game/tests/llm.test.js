// 运行：node game/tests/llm.test.js（不联网：用假的 OpenRouter 回答）
const assert = require('assert');
const E = require('../js/engine.js');
const L = require('../js/llm.js');

let passed = 0;
async function test(name, fn) {
  try { await fn(); passed++; console.log('  ✓ ' + name); }
  catch (e) { console.error('  ✗ ' + name + '\n    ' + (e.stack || e.message)); process.exitCode = 1; }
}
/** 假的 OpenRouter：reply(选项数, 是否多选) 决定回答 */
function fake(reply, seen = []) {
  return async (url, opt) => {
    const body = JSON.parse(opt.body);
    const u = body.messages[body.messages.length - 1].content;
    seen.push({ body, user: u });
    const sec = u.slice(u.lastIndexOf('# 现在要你决定'));
    const n = (sec.match(/^\d+\. /gm) || []).length;
    return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: reply(n, /可以多选/.test(sec)) } }], usage: { prompt_tokens: 10, completion_tokens: 2, cost: 0.001 } }) };
  };
}
function setupGame(opts = {}) {
  let s = E.createGame({ players: [{ color: 'red' }, { color: 'blue' }], firstColor: 'red', seed: 4, hidden: true, ...opts });
  while (s.phase === 'mulligan') s = E.resolve(s, { type: 'mulligan', color: s.mulligan[0], indices: [] }).state;
  return s;
}

(async () => {
  console.log('真AI');
  L.saveCfg({ key: 'test-key', models: [] });

  await test('读回答：找最后一个 JSON，也认得没有 JSON 的“choice: 2”', () => {
    assert.deepStrictEqual(L.parseAnswer('想了想 {"choice": 1}\n最终 {"choice": 3, "note": "x"}').choice, 3);
    assert.strictEqual(L.parseAnswer('{"choice": [0, 2]}').choice.length, 2);
    assert.strictEqual(L.parseAnswer('choice: 2').choice, 2);
    assert.strictEqual(L.parseAnswer('不知道'), null);
  });

  await test('局面描述只含自己看得见的牌', () => {
    const s = setupGame();
    L.init({ NAME: (c) => ({ red: '红方', blue: '蓝方' }[c]) });
    L.startGame([{ color: 'red', model: 'm' }]);
    const text = L.describe(s, 'red');
    s.hands.red.forEach((c) => assert.ok(text.includes(E.CARDS[c].name)));
    assert.ok(/## 蓝方\n[\s\S]*看不见 5 张/.test(text));
    const own = text.slice(text.indexOf('## 红方'), text.indexOf('## 蓝方'));
    assert.ok(own.includes('[别人看不见]'));
  });

  await test('出卡选项都是引擎接受的行动', () => {
    const s = setupGame({ hidden: false });
    s.hands.red = ['again', 'skip', 'strike', 'block', 'convert', 'punch'];
    s.planes.blue = [5, -1, -1, -1];
    const opts = L.playOptions(s, 'red');
    assert.ok(opts.length >= 5);
    for (const o of opts) {
      if (o.value.later) continue;   // 放陷阱：选了卡再选格子
      assert.doesNotThrow(() => E.start(s, o.value).step(), JSON.stringify(o.value));
    }
  });

  await test('模型的回答变成行动；记下备忘、花费', async () => {
    const s = setupGame({ hidden: false });
    s.hands.red = ['again'];
    const seen = [];
    L.init({ fetch: fake((n) => `再掷一次划算 {"choice": 1, "note": "先跑"}`, seen) });
    L.startGame([{ color: 'red', model: 'some/model' }]);
    const a = await L.chooseCard(s);
    assert.deepStrictEqual(a, { type: 'play', index: 0 });
    assert.strictEqual(seen[0].body.model, 'some/model');
    assert.ok(seen[0].body.messages[0].content.includes('再来一次'));
    assert.strictEqual(L.seatInfo('red').note, '先跑');
    assert.strictEqual(L.seatInfo('red').calls, 1);
  });

  await test('回答无效时由内置电脑代打；连续 3 次后本局都交给电脑', async () => {
    const s = setupGame();
    const fb = [];
    L.init({ fetch: fake(() => '我选第 99 个 {"choice": 99}'), onFallback: (c, why, gaveUp) => fb.push(gaveUp) });
    L.startGame([{ color: 'red', model: 'm' }]);
    for (let k = 0; k < 4; k++) await L.mulligan(s, 'red');
    assert.deepStrictEqual(fb, [false, false, true]);
    assert.strictEqual(L.isLLM('red'), false);
  });

  await test('HTTP 错误写成看得懂的话', async () => {
    L.init({ fetch: async () => ({ ok: false, status: 401, json: async () => ({ error: { message: 'No auth' } }) }) });
    const r = await L.testModel('bad', 'm');
    assert.strictEqual(r.ok, false);
    assert.ok(r.msg.includes('key'));
  });

  // ---------- 整局记忆 ----------
  /** 假的对局记录：each 条有编号，recent(st, me, since) 只给编号大于 since 的 */
  function fakeLog() {
    const lines = [];
    return { add: (t) => lines.push(t), recent: (st, me, since) => ({ lines: lines.slice(since), seq: lines.length }) };
  }

  await test('整局记忆（OpenRouter）：规则只在开头给一次，之后只发新发生的事，历史对话一直带着', async () => {
    L.saveCfg({ memory: true });
    const s = setupGame({ hidden: false });
    s.hands.red = ['again'];
    const seen = [], lg = fakeLog();
    L.init({ fetch: fake(() => '{"choice": 0, "note": "计划A"}', seen), recent: lg.recent, rules: () => '规则全文XYZ' });
    L.startGame([{ color: 'red', model: 'some/model' }]);
    lg.add('蓝方掷出 3');
    await L.chooseCard(s);
    lg.add('蓝方用了「再来一次」');
    await L.chooseCard(s);
    const m2 = seen[1].body.messages;
    assert.strictEqual(m2.filter((m) => /规则全文XYZ/.test(m.content)).length, 1, '规则只有系统提示里一份');
    assert.strictEqual(m2[0].role, 'system');
    assert.strictEqual(m2.length, 4, 'system + 上一轮问答 + 这一次');
    assert.ok(m2[2].content.includes('计划A'), '记得自己上次的回答');
    assert.ok(m2[3].content.includes('蓝方用了「再来一次」'));
    assert.ok(!m2[3].content.includes('蓝方掷出 3'), '旧的事不再重复');
    assert.ok(!m2[1].content.includes('# 当前局面'), '历史里不留整个局面');
  });

  await test('整局记忆（OpenRouter）：出错时不跳过这段时间发生的事', async () => {
    const s = setupGame({ hidden: false });
    s.hands.red = ['again'];
    const seen = [], lg = fakeLog();
    let fail = true;
    const ok = fake(() => '{"choice": 0}', seen);
    L.init({ fetch: async (u, o) => (fail ? { ok: false, status: 500, json: async () => ({}) } : ok(u, o)), recent: lg.recent, onFallback: () => {} });
    L.startGame([{ color: 'red', model: 'some/model' }]);
    lg.add('红方起飞');
    await L.chooseCard(s);
    fail = false;
    await L.chooseCard(s);
    assert.ok(seen[0].user.includes('红方起飞'));
  });

  await test('整局记忆：对话太长时让模型写前情摘要，删掉较早的对话', async () => {
    const s = setupGame({ hidden: false });
    s.hands.red = ['again'];
    const seen = [], lg = fakeLog();
    L.init({ fetch: fake((n) => (n ? '{"choice": 0}' : '前情：蓝方领先'), seen), recent: lg.recent });
    L.startGame([{ color: 'red', model: 'some/model', ctx: 16000 }]);
    for (let k = 0; k < 6; k++) { lg.add('很长的记录'.repeat(300)); await L.chooseCard(s); }
    const seat = L.seatInfo('red');
    assert.ok(seat.summaries >= 1);
    assert.strictEqual(seat.summary, '前情：蓝方领先');
    const last = seen[seen.length - 1].body.messages;
    assert.ok(last.some((m) => typeof m.content === 'string' && m.content.includes('前情：蓝方领先')));
  });

  await test('整局记忆（Codex）：第一次开会话并给规则，之后接着同一个会话、不再发规则', async () => {
    const s = setupGame({ hidden: false });
    s.hands.red = ['again'];
    const bodies = [], lg = fakeLog();
    L.init({
      recent: lg.recent, rules: () => '规则全文XYZ',
      fetch: async (url, opt) => { const b = JSON.parse(opt.body); bodies.push(b); return { ok: true, status: 200, json: async () => ({ content: '{"choice": 0}', tokens: 5, session: b.session || '11111111-2222-3333-4444-555555555555' }) }; },
    });
    L.startGame([{ color: 'red', model: 'codex:gpt-x@low' }]);
    lg.add('A'); await L.chooseCard(s);
    lg.add('B'); await L.chooseCard(s);
    assert.strictEqual(bodies[0].memory, true);
    assert.strictEqual(bodies[0].session, null);
    assert.ok(bodies[0].prompt.includes('规则全文XYZ'));
    assert.strictEqual(bodies[1].session, '11111111-2222-3333-4444-555555555555');
    assert.ok(!bodies[1].prompt.includes('规则全文XYZ'));
    assert.ok(bodies[1].prompt.includes('B') && !/\nA\n/.test(bodies[1].prompt));
  });

  await test('本机 Claude Code：发到 /api/claude/chat，不要 API key，整局记忆接着同一个会话', async () => {
    const oldKey = L.getCfg().key;
    L.saveCfg({ key: '' });
    const s = setupGame({ hidden: false });
    s.hands.red = ['again'];
    const calls = [], lg = fakeLog();
    L.init({
      recent: lg.recent, rules: () => '规则全文XYZ',
      fetch: async (url, opt) => { const b = JSON.parse(opt.body); calls.push({ url, b }); return { ok: true, status: 200, json: async () => ({ content: '{"choice": 0}', tokens: 5, session: b.session || '11111111-2222-3333-4444-666666666666' }) }; },
    });
    L.startGame([{ color: 'red', model: 'claude:sonnet@low' }]);
    lg.add('A'); await L.chooseCard(s);
    lg.add('B'); await L.chooseCard(s);
    assert.ok(L.isLocal('claude:sonnet@low') && L.isClaude('claude:sonnet@low') && !L.isCodex('claude:sonnet@low'));
    assert.deepStrictEqual(calls.map((c) => c.url), ['/api/claude/chat', '/api/claude/chat']);
    assert.strictEqual(calls[0].b.model, 'sonnet');
    assert.strictEqual(calls[0].b.effort, 'low');
    assert.strictEqual(calls[0].b.memory, true);
    assert.strictEqual(calls[1].b.session, '11111111-2222-3333-4444-666666666666');
    assert.ok(!calls[1].b.prompt.includes('规则全文XYZ'));
    L.saveCfg({ key: oldKey });
  });

  await test('外部玩家：发到 /api/agent/chat，带座位名，不加“不要运行命令”，say 会公开说出来', async () => {
    const s = setupGame({ hidden: false });
    s.hands.red = ['again'];
    const calls = [], said = [], lg = fakeLog();
    L.init({
      recent: lg.recent, rules: () => '规则全文XYZ', onSay: (c, t) => said.push([c, t]),
      fetch: async (url, opt) => { const b = opt.body ? JSON.parse(opt.body) : {}; calls.push({ url, b }); return { ok: true, status: 200, json: async () => ({ content: '想了想 {"choice": 0, "say": "我先留着牌"}', tokens: 0, session: b.session || 'aaaaaaaa-2222-3333-4444-666666666666' }) }; },
    });
    L.startGame([{ color: 'red', model: 'agent:player@any' }]);
    lg.add('A'); await L.chooseCard(s);
    const chats = calls.filter((c) => c.url === '/api/agent/chat');
    assert.ok(calls.some((c) => c.url === '/api/agent/reset'));
    assert.strictEqual(chats.length, 1);
    assert.ok(chats[0].b.seat);
    assert.ok(chats[0].b.prompt.includes('"say"'));
    assert.ok(!chats[0].b.prompt.includes('不要运行任何命令'));
    assert.deepStrictEqual(said, [['red', '我先留着牌']]);
    L.init({ onSay: () => {} });
  });

  await test('局面里写明灵魂在第几格：永久灵魂在跑道里、灵魂出窍的灵魂', () => {
    const s = setupGame({ hidden: false });
    s.planes.red[0] = E.GONE;
    s.effects.push({ uid: 9001, card: 'spirit', by: 'red', target: 'red', plane: 0, left: E.FOREVER, pos: E.LANE_START + 2 });
    s.planes.red[1] = 20;
    s.effects.push({ uid: 9002, card: 'soul', by: 'red', target: 'red', plane: 1, left: 3, pos: 25 });
    const text = L.describe(s, 'red');
    assert.ok(/永久灵魂，在红方的跑道第 3 格（离终点 3 步）/.test(text), text);
    assert.ok(/灵魂出窍：灵魂在外圈 25 号格/.test(text), text);
  });

  await test('关掉整局记忆：每次都是独立的一问', async () => {
    L.saveCfg({ memory: false });
    const s = setupGame({ hidden: false });
    s.hands.red = ['again'];
    const seen = [];
    L.init({ fetch: fake(() => '{"choice": 0}', seen), recent: () => [] });
    L.startGame([{ color: 'red', model: 'some/model' }]);
    await L.chooseCard(s); await L.chooseCard(s);
    assert.strictEqual(seen[1].body.messages.length, 2);
    L.saveCfg({ memory: true });
  });

  console.log(`\n${passed} 项通过`);
})();
