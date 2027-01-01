// node game/tests/editor.test.js  地图编辑器的本地服务器：存取地图、模拟页、只给本机用
const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), net = require('node:net'), http = require('node:http'), path = require('node:path');
const { spawn } = require('node:child_process');
const M = require('../js/maps');
const freePort = () => new Promise((r) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => r(port)); }); });
let n = 0;
const test = async (name, fn) => { await fn(); n++; console.log('✓ ' + name); };
(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'faf-ed-')), port = await freePort();
  const p = spawn(process.execPath, [path.join(__dirname, '../../editor/serve.js')], { env: { ...process.env, PORT: String(port), FAF_EDITOR_MAPS: dir }, stdio: ['ignore', 'pipe', 'inherit'], windowsHide: true });
  try {
    await new Promise((r) => p.stdout.once('data', r));
    const base = `http://localhost:${port}`, H = { 'x-fxq': '1' };
    const call = async (method, url, body, headers = H) => { const r = await fetch(base + url, { method, headers, body: body && JSON.stringify(body) }); return { status: r.status, body: await r.json().catch(() => null) }; };
    const ring = []; for (let i = 2; i < 15; i++) ring.push([i, 2], [15, i], [17 - i, 15], [2, 17 - i]);
    const m = M.autoLayout(M.traceLoop(ring).loop, 3); m.cards = M.placeCards(m, 4); m.name = '方城';
    const rec = { uid: 'abc123def', name: '方城', updated: 1, step: 4, cells: ring, m, file: JSON.parse(M.stringify(m)) }, id = M.finish(m).id;
    await test('存、读、删', async () => {
      assert.equal((await call('PUT', '/api/maps/abc123def', rec)).status, 200);
      const { body } = await call('GET', '/api/maps');
      assert.deepEqual(body.maps, [rec]);
      assert.equal((await call('PUT', '/api/maps/other1', rec)).status, 400);
      await call('PUT', '/api/maps/second1', { ...rec, uid: 'second1', file: null });
      assert.equal((await call('GET', '/api/maps')).body.maps.length, 2);
      await call('DELETE', '/api/maps/second1');
      assert.equal((await call('GET', '/api/maps')).body.maps.length, 1);
    });
    await test('模拟结果记到内容相同的地图上，地图本身不变', async () => {
      const fair = { 4: { games: 1000, mode: 'classic', rates: { red: 0.25, blue: 0.25, yellow: 0.25, green: 0.25 } } };
      assert.equal((await call('POST', '/api/fair', { id, fair })).body.n, 1);
      const f = M.parse((await call('GET', '/api/maps')).body.maps[0].file);
      assert.deepEqual([f.fair, f.id], [fair, id]);
      assert.equal((await call('POST', '/api/fair', { id: 'nope', fair })).body.n, 0);
    });
    await test('模拟页带着编辑器里的地图', async () => {
      const t = await (await fetch(`${base}/sim.html?uid=abc123def`)).text();
      assert.ok(t.includes('window.fafMaps=[{"format":"faf-map"') && t.includes('/?open=abc123def'));
    });
    await test('三张模板：经典、小型、巨大，都合规；经典的方格版和游戏里的原版规则一样', async () => {
      const T = require('../../editor/templates.js'), E = require('../js/engine');
      assert.deepEqual(T.map((r) => [r.names[0], r.cells.length, r.tpl]), [['经典地图', 52, true], ['小型', 36, true], ['巨大', 68, true]]);
      T.forEach((r) => assert.deepEqual(M.check(r.m), []));
      T.slice(1).forEach((r, k) => assert.equal(M.parse(r.file).id, M.builtin()[k].id));
      const own = E.compileMap(M.parse(T[0].file)), old = E.compileMap(null);
      assert.deepEqual({ ...own, id: '' }, old);
      const t = await (await fetch(base + '/templates.js')).text(); assert.ok(t.includes('EDITOR_TEMPLATES'));
      // 从模板进模拟页：和模板内容一样的地图不重复列
      const twin = { ...T[1], uid: 'twin123', tpl: undefined, file: { ...T[1].file, name: '双胞胎' } };
      await call('PUT', '/api/maps/twin123', twin);
      assert.ok(!(await (await fetch(base + '/sim.html?uid=tplbuiltin0')).text()).includes('双胞胎'));
      assert.ok((await (await fetch(base + '/sim.html?uid=twin123')).text()).includes('双胞胎'));
      await call('DELETE', '/api/maps/twin123');
    });
    await test('别的网站、别的网址进不来，也读不到其他文件', async () => {
      assert.equal((await call('DELETE', '/api/maps/abc123def', null, {})).status, 403);
      const evil = await new Promise((r) => http.get({ host: '127.0.0.1', port, path: '/api/maps', headers: { Host: 'evil.example' } }, (x) => { x.resume(); r(x.statusCode); }));
      assert.equal(evil, 403);
      for (const u of ['/serve.js', '/maps/abc123def.json', '/js/..%2f..%2fserve.js', '/../game/serve.js', '/img/x.png']) assert.equal((await fetch(base + u)).status, 404, u);
      for (const u of ['/', '/editor.js', '/js/engine.js', '/js/sim-worker.js', '/css/sim.css', '/icon.png']) assert.equal((await fetch(base + u)).status, 200, u);
    });
    console.log(`\n${n} 项通过`);
  } finally { p.kill(); fs.rmSync(dir, { recursive: true, force: true }); }
})().catch((e) => { console.error(e); process.exitCode = 1; });
