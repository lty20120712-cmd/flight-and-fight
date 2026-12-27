// 局域网房间测试：node game/tests/rooms.test.js（不开端口，用假的连接）
const assert = require('assert');
const { EventEmitter } = require('events');
const { createRooms } = require('../rooms.js');

let pass = 0;
const tests = [];
const test = (name, fn) => tests.push([name, fn]);

/** 假的 SSE 连接：记下收到的消息，可以模拟断线 */
function fakeRes() {
  const r = new EventEmitter();
  r.got = [];
  r.ended = false;
  r.write = (s) => { const m = /^data: (.*)\n\n$/s.exec(s); if (m) r.got.push(JSON.parse(m[1])); };
  r.end = () => { r.ended = true; r.emit('close'); };
  r.msgs = () => r.got.filter((x) => x.t === 'msg').map((x) => x.m);
  r.last = (t) => r.got.filter((x) => x.t === t).pop();
  return r;
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

test('建房、加入、房间列表、成员在线状态', () => {
  const R = createRooms({ grace: 50 });
  const h = R.create('小明');
  assert.match(h.id, /^\d{4}$/);
  const hr = fakeRes(); R.connect(h.token, hr);
  const g = R.join(h.id, '小红<b>');
  const gr = fakeRes(); R.connect(g.token, gr);
  const room = hr.last('room');
  assert.deepStrictEqual(room.members.map((m) => [m.name, m.host, m.online]), [['小明', true, true], ['小红b', false, true]]);
  assert.deepStrictEqual(R.list(), [{ id: h.id, host: '小明', n: 2, max: 4, started: false }]);
  R.join(h.id, '小明'); R.join(h.id, '小明');      // 重名：自动加数字
  assert.deepStrictEqual(hr.last('room').members.map((m) => m.name).slice(2), ['小明2', '小明3']);
});

test('最多 4 人；开始后不能再加入；只有房主能开始', () => {
  const R = createRooms({ grace: 50 });
  const h = R.create('A');
  R.join(h.id, 'B'); R.join(h.id, 'C');
  const d = R.join(h.id, 'D');
  assert.throws(() => R.join(h.id, 'E'), /满了/);
  assert.throws(() => R.start(d.token), /只有房主/);
  const h2 = R.create('X');
  R.start(h2.token);
  assert.throws(() => R.join(h2.id, 'Y'), /已经开始/);
  assert.throws(() => R.join('0000', 'Y'), /没有这个房间/);
});

test('转发：客人只能发给房主，房主可以发给某人或全部客人', () => {
  const R = createRooms({ grace: 50 });
  const h = R.create('A'); const hr = fakeRes(); R.connect(h.token, hr);
  const b = R.join(h.id, 'B'); const br = fakeRes(); R.connect(b.token, br);
  const c = R.join(h.id, 'C'); const cr = fakeRes(); R.connect(c.token, cr);
  R.send(b.token, c.pid, [{ x: 1 }]);           // 客人想发给别的客人：其实只到房主
  assert.deepStrictEqual(hr.msgs(), [{ x: 1 }]);
  assert.deepStrictEqual(cr.msgs(), []);
  R.send(h.token, 'all', [{ y: 1 }, { y: 2 }]);
  assert.deepStrictEqual(br.msgs(), [{ y: 1 }, { y: 2 }]);
  assert.deepStrictEqual(cr.msgs(), [{ y: 1 }, { y: 2 }]);
  R.send(h.token, c.pid, { z: 1 });
  assert.deepStrictEqual(cr.msgs().pop(), { z: 1 });
  assert.strictEqual(br.msgs().length, 2);
});

test('客人退出：其他人收到 left；房主退出：房间解散，大家收到 closed', () => {
  const R = createRooms({ grace: 50 });
  const h = R.create('A'); const hr = fakeRes(); R.connect(h.token, hr);
  const b = R.join(h.id, 'B'); const br = fakeRes(); R.connect(b.token, br);
  const c = R.join(h.id, 'C'); const cr = fakeRes(); R.connect(c.token, cr);
  R.leave(c.token);
  assert.strictEqual(hr.last('left').pid, c.pid);
  assert.strictEqual(hr.last('room').members.length, 2);
  assert.throws(() => R.check(c.token), /不在房间/);
  R.leave(h.token);
  assert.strictEqual(br.last('closed').why, 'host');
  assert.strictEqual(R.list().length, 0);
  assert.throws(() => R.check(b.token), /不在房间/);
});

test('开局后客人退出：座位留着，能用原来的 token 回来；被踢的不能回来，也不能再加入', () => {
  const R = createRooms({ grace: 50 });
  const h = R.create('A', { v: '1', dev: 'd1' }); const hr = fakeRes(); R.connect(h.token, hr);
  const b = R.join(h.id, 'B', { v: '1', dev: 'd2' }); R.connect(b.token, fakeRes());
  const c = R.join(h.id, 'C', { v: '1', dev: 'd3' }); const cr = fakeRes(); R.connect(c.token, cr);
  assert.throws(() => R.join(h.id, 'D', { v: '2', dev: 'd4' }), /版本不同/);
  assert.throws(() => R.kick(b.token, c.pid), /只有房主/);
  assert.throws(() => R.kick(h.token, h.pid), /不在房间/);
  R.kick(h.token, c.pid);
  assert.ok(cr.last('kicked'));
  assert.strictEqual(hr.last('left').pid, c.pid);
  assert.throws(() => R.check(c.token), /不在房间/);
  assert.throws(() => R.join(h.id, 'C2', { v: '1', dev: 'd3' }), /移出/);
  R.start(h.token);
  R.leave(b.token);
  assert.strictEqual(hr.last('left').pid, b.pid);
  let m = hr.last('room').members[1];
  assert.deepStrictEqual([m.left, m.online], [true, false]);
  assert.strictEqual(R.check(b.token).left, true);
  R.connect(b.token, fakeRes());
  m = hr.last('room').members[1];
  assert.deepStrictEqual([m.pid, m.left, m.online], [b.pid, false, true]);
  R.leave(b.token);
  R.kick(h.token, b.pid);
  assert.throws(() => R.check(b.token), /不在房间/);
});

test('重发的消息不会转两次', () => {
  const R = createRooms();
  const h = R.create('A'); const hr = fakeRes(); R.connect(h.token, hr);
  const b = R.join(h.id, 'B'); R.connect(b.token, fakeRes());
  R.send(b.token, 'host', [{ x: 1 }], 5);
  R.send(b.token, 'host', [{ x: 1 }], 5);
  R.send(b.token, 'host', [{ x: 2 }], 6);
  assert.deepStrictEqual(hr.msgs(), [{ x: 1 }, { x: 2 }]);
});

test('断线后用同一个 token 重连还是原来的人；房主断线超过宽限时间房间解散', async () => {
  const R = createRooms({ grace: 40 });
  const h = R.create('A'); const hr = fakeRes(); R.connect(h.token, hr);
  const b = R.join(h.id, 'B'); const br = fakeRes(); R.connect(b.token, br);
  R.start(h.token);
  br.end();                                       // 客人掉线
  assert.strictEqual(hr.last('room').members[1].online, false);
  await wait(70);
  assert.strictEqual(R.check(b.token).pid, b.pid);   // 开局后掉线：座位留着
  const br2 = fakeRes(); R.connect(b.token, br2);
  assert.strictEqual(hr.last('room').members[1].online, true);
  hr.end();                                       // 房主掉线，宽限内回来
  await wait(10);
  const hr2 = fakeRes(); R.connect(h.token, hr2);
  await wait(60);
  assert.strictEqual(R.list().length, 1);
  hr2.end();                                      // 房主掉线不回来
  await wait(70);
  assert.strictEqual(R.list().length, 0);
  assert.strictEqual(br2.last('closed').why, 'host');
});

test('开局前客人断线超过宽限时间：移出房间', async () => {
  const R = createRooms({ grace: 30 });
  const h = R.create('A'); const hr = fakeRes(); R.connect(h.token, hr);
  const b = R.join(h.id, 'B'); const br = fakeRes(); R.connect(b.token, br);
  br.end();
  await wait(60);
  assert.strictEqual(hr.last('room').members.length, 1);
  assert.throws(() => R.check(b.token), /不在房间/);
});

(async () => {
  for (const [name, fn] of tests) {
    try { await fn(); pass++; console.log('  ✓ ' + name); } catch (e) { console.log('  ✗ ' + name); console.error(e); process.exitCode = 1; }
  }
  console.log(`\n${pass} 项通过${pass < tests.length ? `，${tests.length - pass} 项失败` : ''}`);
  setTimeout(() => process.exit(), 10);
})();
