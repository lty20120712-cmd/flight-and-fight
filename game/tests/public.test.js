// 服务器测试：node game/tests/public.test.js（真的启动 serve.js：一个公网模式、一个本机模式）
const assert = require('assert');
const http = require('http');
const net = require('net');
const path = require('path');
const { spawn } = require('child_process');

const SERVE = path.join(__dirname, '..', 'serve.js');
const freePort = () => new Promise((r) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => r(port)); }); });
async function start(args) {
  const port = await freePort();
  const p = spawn(process.execPath, [SERVE, ...args], { env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', FXQ_PUBLIC: '' }, stdio: ['ignore', 'pipe', 'inherit'], windowsHide: true });
  await new Promise((r, j) => { p.stdout.once('data', r); p.once('exit', () => j(new Error('服务器没启动'))); });
  return { port, p };
}
/** 原样发网址（fetch 会先改写不合法的网址） */
const ask = (s, url, { method = 'GET', headers = {}, body } = {}) => new Promise((resolve, reject) => {
  const r = http.request({ host: '127.0.0.1', port: s.port, path: url, method, headers }, (res) => {
    res.setEncoding('utf8');
    let b = '';
    res.on('data', (d) => { b += d; });
    res.on('end', () => { let j = null; try { j = JSON.parse(b); } catch (e) { /* 不是 JSON */ } resolve({ code: res.statusCode, headers: res.headers, body: b, j }); });
  });
  r.on('error', reject);
  r.end(body);
});
const post = (s, url, body, ip = '1.1.1.1') => ask(s, url, { method: 'POST', headers: { 'x-fxq': '1', 'x-real-ip': ip }, body: JSON.stringify(body) });
/** 开一个 SSE 连接，收集消息 */
const listen = (s, token) => new Promise((resolve, reject) => {
  const r = http.get({ host: '127.0.0.1', port: s.port, path: '/api/rooms/events?token=' + token, headers: { 'x-real-ip': '1.1.1.1' } }, (res) => {
    res.setEncoding('utf8');
    const got = [];
    let b = '';
    res.on('data', (d) => { b += d; const parts = b.split('\n\n'); b = parts.pop(); parts.forEach((x) => { if (x.startsWith('data: ')) got.push(JSON.parse(x.slice(6))); }); });
    res.on('error', () => {});
    resolve({ got, stop: () => r.destroy() });
  });
  r.on('error', reject);
});
async function until(fn) { for (let k = 0; k < 100; k++) { if (fn()) return; await new Promise((r) => setTimeout(r, 20)); } throw new Error('等不到'); }

const tests = [];
const test = (name, fn) => tests.push([name, fn]);

test('不合法的网址不会让服务器崩溃', async (pub, loc) => {
  for (const s of [pub, loc]) {
    for (const u of ['/%', '/%E0%A4%A', '/%00', '/js/%00.js', '/api/%']) assert.strictEqual((await ask(s, u)).code, 400, u);
    assert.strictEqual((await ask(s, '/')).code, 200);
  }
});
test('只给页面要用的文件', async (pub, loc) => {
  for (const s of [pub, loc]) {
    for (const u of ['/index.html', '/sim.html', '/js/engine.js', '/css/style.css', '/img/cards/1.jpg']) assert.strictEqual((await ask(s, u)).code, 200, u);
    for (const u of ['/serve.js', '/rooms.js', '/README.md', '/reports/', '/tests/rooms.test.js', '/tools/agent.js', '/js/../serve.js', '/js/..%2fserve.js', '/js/..%5cserve.js', '/..%2f..%2f.git/config', '/js', '/img/cards']) assert.strictEqual((await ask(s, u)).code, 404, u);
  }
  assert.strictEqual((await ask(pub, '/card-art/_%E5%B0%BA%E5%AF%B8%E6%A8%A1%E6%9D%BF.png')).code, 404);
  assert.strictEqual((await ask(pub, '/', { method: 'POST' })).code, 405);
});
test('公网模式：卡面都是小图，能缓存', async (pub) => {
  const { j } = await ask(pub, '/card-art/index.json');
  const urls = Object.values(j);
  assert(urls.length >= 98 && urls.every((u) => u.startsWith('img/cards/')));
  assert.match((await ask(pub, '/' + urls[0])).headers['cache-control'], /immutable/);
  const a = await ask(pub, '/js/engine.js');
  assert.strictEqual((await ask(pub, '/js/engine.js', { headers: { 'if-none-match': a.headers.etag } })).code, 304);
});
test('图标：本地版用翠，网站用青羽', async (pub, loc) => {
  for (const [s, yes, no] of [[pub, 'img/online/aohane', 'img/local/'], [loc, 'img/local/hisui', 'img/online/']]) for (const u of ['/', '/sim.html']) {
    const html = (await ask(s, u)).body;
    assert(html.includes(yes) && !html.includes(no), u);
    for (const [, f] of html.matchAll(/href="(img\/[^"]+)"/g)) assert.strictEqual((await ask(s, '/' + f)).code, 200, f);
  }
});
test('图标：iOS 会找的固定地址、旧 Lite 的图标地址都有', async (pub, loc) => {
  for (const [s, dir] of [[pub, 'online/aohane'], [loc, 'local/hisui']]) {
    const names = { 'apple-touch-icon': 180, 'apple-touch-icon-precomposed': 180, 'apple-touch-icon-120x120-precomposed': 180, 'faf-kaen-180': 180, 'faf-180': 180, 180: 180, 'faf-kaen-192': 192, 'faf-kaen-maskable': 512 };
    for (const [n, size] of Object.entries(names)) {
      const r = await ask(s, `/${n}.png`), want = await ask(s, `/img/${dir}-${size}.png`);
      assert(r.code === 200 && r.headers['content-type'] === 'image/png' && r.body === want.body, n);
    }
    assert.strictEqual((await ask(s, '/favicon.ico')).headers['content-type'], 'image/png');
    for (const u of ['/181.png', '/faf-1.png', '/apple-touch-icon.png/x']) assert.strictEqual((await ask(s, u)).code, 404, u);
  }
});
const LOCAL_API = ['/api/codex/status', '/api/claude/status', '/api/agent/status'];
test('公网模式：本机接口全关', async (pub) => {
  for (const u of LOCAL_API) assert.strictEqual((await ask(pub, u, { headers: { 'x-fxq': '1' } })).code, 404, u);
  for (const u of ['/api/codex/chat', '/api/claude/chat', '/api/agent/chat', '/api/report']) assert.strictEqual((await post(pub, u, { text: 'x' })).code, 404, u);
});
test('本机模式：代理转来的、域名不对的请求不算本机', async (pub, loc) => {
  const u = '/api/agent/status';
  assert.strictEqual((await ask(loc, u, { headers: { 'x-fxq': '1' } })).code, 200);
  for (const h of [{ 'x-forwarded-for': '8.8.8.8' }, { 'x-real-ip': '8.8.8.8' }, { host: 'example.com' }]) assert.strictEqual((await ask(loc, u, { headers: { 'x-fxq': '1', ...h } })).code, 403);
  assert.strictEqual((await ask(loc, '/api/rooms', { headers: { 'x-forwarded-for': '8.8.8.8' } })).code, 403);
  assert.strictEqual((await ask(loc, '/api/rooms')).code, 200);
});
test('公网联机：6 位房间号，不列房间，两边能收发', async (pub) => {
  assert.strictEqual((await ask(pub, '/api/net/info')).j.public, true);
  const h = (await post(pub, '/api/rooms/create', { name: '小明' })).j;
  assert.match(h.id, /^\d{6}$/);
  assert.deepStrictEqual((await ask(pub, '/api/rooms')).j.rooms, []);
  const g = (await post(pub, '/api/rooms/join', { id: h.id, name: '小红' }, '2.2.2.2')).j;
  const hs = await listen(pub, h.token), gs = await listen(pub, g.token);
  const long = '飞'.repeat(60000);   // 会分成好几段数据，汉字不能坏
  await post(pub, '/api/rooms/send', { token: h.token, to: 'all', msgs: [{ long }] });
  await post(pub, '/api/rooms/send', { token: g.token, to: 'host', msgs: [{ x: 1 }] });
  await until(() => gs.got.some((m) => m.t === 'msg') && hs.got.some((m) => m.t === 'msg'));
  assert(gs.got.find((m) => m.t === 'msg').m.long === long);
  assert.deepStrictEqual(hs.got.find((m) => m.t === 'msg').m, { x: 1 });
  hs.stop(); gs.stop();
});
test('公网模式：按来源地址限制次数', async (pub) => {
  const codes = [];
  for (let k = 0; k < 21; k++) codes.push((await post(pub, '/api/rooms/join', { id: '1' }, '3.3.3.3')).code);
  assert.deepStrictEqual([codes[19], codes[20]], [400, 429]);
  assert.strictEqual((await post(pub, '/api/rooms/join', { id: '1' }, '4.4.4.4')).code, 400);
});

(async () => {
  let pass = 0;
  const servers = await Promise.all([start(['--public']), start([])]);
  for (const [name, fn] of tests) {
    try { await fn(...servers); pass++; console.log('  ✓ ' + name); } catch (e) { console.log('  ✗ ' + name); console.error(e); process.exitCode = 1; }
  }
  servers.forEach((s) => s.p.kill());
  console.log(`\n${pass} 项通过${pass < tests.length ? `，${tests.length - pass} 项失败` : ''}`);
  setTimeout(() => process.exit(), 50);
})().catch((e) => { console.error(e); process.exit(1); });
