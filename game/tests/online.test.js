// 互联网联机的转发：本地版的 serve.js 把 /api/online/… 转给网站（这里用另一个公网模式的 serve.js 充当网站）
const assert = require('assert');
const http = require('http');
const { spawn } = require('child_process');
const path = require('path');
const SERVE = path.join(__dirname, '..', 'serve.js');
const start = (port, args, env = {}) => new Promise((resolve) => {
  const p = spawn(process.execPath, [SERVE, ...args], { env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', ...env }, stdio: ['ignore', 'pipe', 'inherit'] });
  p.stdout.once('data', () => resolve(p));
});
const req = (port, url, { method = 'GET', body, headers = {} } = {}) => new Promise((resolve, reject) => {
  const r = http.request({ port, host: '127.0.0.1', path: url, method, headers: { ...(body ? { 'content-type': 'application/json', 'x-fxq': '1' } : {}), ...headers } }, (res) => {
    let s = '';
    res.setEncoding('utf8');
    res.on('data', (d) => { s += d; });
    res.on('end', () => { let j = null; try { j = JSON.parse(s); } catch (e) { /* 不是 JSON */ } resolve({ status: res.statusCode, j, s, headers: res.headers }); });
  });
  r.on('error', reject);
  r.end(body ? JSON.stringify(body) : undefined);
});
/** 收消息的长连接：边收边存 */
const stream = (port, url) => {
  const o = { msgs: [], closed: false };
  o.req = http.get({ port, host: '127.0.0.1', path: url }, (res) => {
    let buf = '';
    res.setEncoding('utf8');
    res.on('data', (d) => {
      buf += d;
      for (let k = buf.indexOf('\n\n'); k >= 0; k = buf.indexOf('\n\n')) { const line = buf.slice(0, k); buf = buf.slice(k + 2); if (line.startsWith('data:')) o.msgs.push(JSON.parse(line.slice(5))); }
    });
    res.on('close', () => { o.closed = true; });
  });
  o.req.on('error', () => { o.closed = true; });
  return o;
};
const until = async (f) => { for (let k = 0; k < 100; k++) { if (f()) return; await new Promise((r) => setTimeout(r, 20)); } throw new Error('等太久了'); };

(async () => {
  let web = await start(18961, ['--public']);
  const local = await start(18962, [], { FXQ_ONLINE: 'http://127.0.0.1:18961' });
  const O = '/api/online/rooms/';
  let passed = 0;
  const test = async (name, fn) => { await fn(); passed++; console.log('  ✓ ' + name); };
  try {
    await test('网站房主、本地客人在同一个房间收发消息；踢人；中文不乱码', async () => {
      const h = (await req(18961, '/api/rooms/create', { method: 'POST', body: { name: '网站房主', v: 'x', dev: 'a' } })).j;
      const hs = stream(18961, '/api/rooms/events?token=' + h.token);
      const bad = await req(18962, O + 'join', { method: 'POST', body: { id: h.id, name: '旧版', v: 'y' } });
      assert.strictEqual(bad.status, 400);
      assert.match(bad.j.error, /版本不同/);
      const g = (await req(18962, O + 'join', { method: 'POST', body: { id: h.id, name: '本地客人', v: 'x', dev: 'b' } })).j;
      const gs = stream(18962, O + 'events?token=' + g.token);
      await until(() => gs.msgs.some((m) => m.t === 'hello'));
      const text = '你好'.repeat(5000);
      assert.strictEqual((await req(18962, O + 'send', { method: 'POST', body: { token: g.token, to: 'host', msgs: [{ text }], n: 1 } })).status, 200);
      await until(() => hs.msgs.some((m) => m.t === 'msg'));
      assert.strictEqual(hs.msgs.find((m) => m.t === 'msg').m.text, text);
      await req(18961, '/api/rooms/send', { method: 'POST', body: { token: h.token, to: 'all', msgs: [{ text }], n: 1 } });
      await until(() => gs.msgs.some((m) => m.t === 'msg'));
      assert.strictEqual((await req(18962, O + 'kick', { method: 'POST', body: { token: g.token, pid: h.pid } })).status, 400);
      await req(18961, '/api/rooms/kick', { method: 'POST', body: { token: h.token, pid: g.pid } });
      await until(() => gs.msgs.some((m) => m.t === 'kicked'));
      hs.req.destroy(); gs.req.destroy();
    });
    await test('本地客人关掉连接，网站马上知道他掉线', async () => {
      const h = (await req(18961, '/api/rooms/create', { method: 'POST', body: { name: 'A' } })).j;
      const hs = stream(18961, '/api/rooms/events?token=' + h.token);
      const g = (await req(18962, O + 'join', { method: 'POST', body: { id: h.id, name: 'B' } })).j;
      const gs = stream(18962, O + 'events?token=' + g.token);
      const on = (v) => () => { const r = hs.msgs.filter((m) => m.t === 'room').pop(); return r && r.members.length === 2 && r.members[1].online === v; };
      await until(on(true));
      gs.req.destroy();
      await until(on(false));
      hs.req.destroy();
    });
    await test('只转房间接口；要带 x-fxq；网站自己不转', async () => {
      for (const u of ['/api/online/codex/status', '/api/online/rooms/../report', '/api/online/', '/api/online/rooms/xx']) assert.strictEqual((await req(18962, u)).status, 404, u);
      assert.strictEqual((await req(18962, O + 'create', { method: 'POST', headers: { 'content-type': 'text/plain' } })).status, 403);
      assert.strictEqual((await req(18961, '/api/online/net/info')).status, 404);
      const info = (await req(18962, '/api/online/net/info')).j;
      assert.strictEqual(info.public, true);
      assert.strictEqual((await req(18962, '/api/net/info')).j.online, 'http://127.0.0.1:18961');
    });
    await test('网站连不上：本地版给出说得清楚的错误，不会崩', async () => {
      web.kill();
      await new Promise((r) => web.once('exit', r));
      const r = await req(18962, O + 'create', { method: 'POST', body: { name: 'A' } });
      assert.strictEqual(r.status, 502);
      assert.match(r.j.error, /连不上/);
      assert.strictEqual((await req(18962, '/')).status, 200);
    });
    console.log(`\n${passed} 项通过`);
  } finally { web.kill(); local.kill(); }
})().catch((e) => { console.error(e); process.exitCode = 1; });
