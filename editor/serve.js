// 地图编辑器的本地服务器：node editor/serve.js（加 --open 自动打开窗口；也可以双击“启动编辑器.bat”）
// 只监听本机。规则、棋盘、模拟对弈直接用 ../game 里的文件，所以编辑器和游戏永远是同一套规则。
// 地图存在 editor/maps/ 里，每张一个 JSON。用 --open 打开的，窗口全关掉一会儿后自己退出。
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const Maps = require('../game/js/maps.js');

const VERSION = require('./version.js');
const ROOT = __dirname, GAME = path.join(ROOT, '..', 'game');
const STORE = process.env.FAF_EDITOR_MAPS || path.join(ROOT, 'maps');
const PORT = Number(process.env.PORT) || 8130;
const OPEN = process.argv.includes('--open');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.ico': 'image/x-icon' };
let port = PORT;

const send = (res, code, body) => { const s = JSON.stringify(body); res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(s); };
const okUid = (u) => /^[a-z0-9]{6,24}$/.test(u);
const fileOf = (uid) => path.join(STORE, uid + '.json');
function readAll() {
  let names = [];
  try { names = fs.readdirSync(STORE).filter((f) => f.endsWith('.json')); } catch (e) { return []; }
  const out = [];
  for (const f of names) { try { const r = JSON.parse(fs.readFileSync(path.join(STORE, f), 'utf8')); if (r && okUid(r.uid) && r.uid + '.json' === f) out.push(r); } catch (e) { console.error('读不了 ' + f + '：' + e.message); } }
  return out.sort((a, b) => b.updated - a.updated);
}
/** 先写到旁边再换名：写到一半断电也不会弄坏原来的 */
function writeRec(rec) {
  fs.mkdirSync(STORE, { recursive: true });
  const tmp = fileOf(rec.uid) + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(rec));
  fs.renameSync(tmp, fileOf(rec.uid));
}
function body(req) {
  return new Promise((resolve, reject) => {
    const parts = []; let n = 0;
    req.on('data', (d) => { n += d.length; if (n > 1e6) { reject(new Error('太大')); req.destroy(); } else parts.push(d); });
    req.on('end', () => { try { resolve(JSON.parse(Buffer.concat(parts).toString('utf8'))); } catch (e) { reject(e); } });
    req.on('error', reject);
  });
}

// ---------- 窗口都关了就退出 ----------
const alive = new Set();
let bye = null;
function watch() {
  clearTimeout(bye);
  if (OPEN && !alive.size) bye = setTimeout(() => { if (!alive.size) process.exit(0); }, 60000);
}

async function api(req, res, url) {
  if (url === '/api/hello') return send(res, 200, { app: 'faf-editor', version: VERSION });
  if (url === '/api/alive') {
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store' });
    res.write('retry: 2000\n\n');
    alive.add(res); watch();
    const beat = setInterval(() => res.write(':\n\n'), 20000);
    res.on('close', () => { clearInterval(beat); alive.delete(res); watch(); });
    return;
  }
  if (req.method !== 'GET' && req.headers['x-fxq'] !== '1') return send(res, 403, { error: '请求不对' });
  if (url === '/api/maps' && req.method === 'GET') return send(res, 200, { maps: readAll() });
  if (url === '/api/fair' && req.method === 'POST') {
    // 模拟对弈的结果记到内容相同的地图上
    const b = await body(req);
    let n = 0;
    for (const r of readAll()) {
      if (!r.file) continue;
      let m; try { m = Maps.parse(r.file); } catch (e) { continue; }
      if (m.id !== b.id) continue;
      m.fair = b.fair;
      const done = Maps.parse(Maps.stringify(m));
      writeRec({ ...r, fair: done.fair, file: JSON.parse(Maps.stringify(done)) }); n++;
    }
    return send(res, 200, { ok: true, n });
  }
  const m = /^\/api\/maps\/([a-z0-9]+)$/.exec(url);
  if (m && okUid(m[1])) {
    if (req.method === 'PUT') { const r = await body(req); if (r.uid !== m[1]) return send(res, 400, { error: '编号不对' }); writeRec(r); return send(res, 200, { ok: true }); }
    if (req.method === 'DELETE') { try { fs.unlinkSync(fileOf(m[1])); } catch (e) { if (e.code !== 'ENOENT') throw e; } return send(res, 200, { ok: true }); }
  }
  return send(res, 404, { error: '没有这个接口' });
}

/** 模拟对弈页就是游戏里的那一页，把编辑器里的地图带进去，结果存回来 */
function simPage(query) {
  const maps = [];
  // 从模板进来时，内容和自带地图一样的那几张不列，免得下拉框里显示成别的名字
  const tpl = /^tpl/.test(query.get('uid') || ''), twin = (f) => { try { return Maps.isBuiltin(Maps.parse(f).id); } catch (e) { return false; } };
  for (const r of readAll()) if (r.file && !(tpl && twin(r.file))) maps.push(r.file);
  const back = okUid(query.get('uid') || '') ? '/?open=' + query.get('uid') : '/';
  const json = (x) => JSON.stringify(x).replace(/</g, '\\u003c');
  const boot = `<script>window.fafMaps=${json(maps)};window.fafVersion=${json(VERSION)};window.fafBack=${json(back)};
window.fafSaveFair=(m)=>fetch('/api/fair',{method:'POST',headers:{'x-fxq':'1'},body:JSON.stringify({id:m.id,fair:m.fair})}).catch(console.error);
new EventSource('/api/alive');</script>`;
  return fs.readFileSync(path.join(GAME, 'sim.html'), 'utf8').replace('<script src="js/i18n.js">', () => boot + '\n  <script src="js/i18n.js">').replaceAll('img/local/hisui-32.png', 'icon.png');
}

const server = http.createServer((req, res) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  if (!/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(req.headers.host || '')) { res.writeHead(403); return res.end(); }
  let url;
  try { url = decodeURIComponent(req.url.split('?')[0]); } catch (e) { res.writeHead(400); return res.end(); }
  if (url.startsWith('/api/')) { api(req, res, url).catch((e) => { if (!res.headersSent) send(res, 500, { error: e.message }); }); return; }
  if (url === '/sim.html') { res.writeHead(200, { 'Content-Type': TYPES['.html'], 'Cache-Control': 'no-store' }); return res.end(simPage(new URLSearchParams(req.url.split('?')[1] || ''))); }
  const own = { '/': 'index.html', '/editor.js': 'editor.js', '/editor.css': 'editor.css', '/version.js': 'version.js', '/templates.js': 'templates.js', '/icon.png': 'icon.png' }[url];
  const file = own ? path.join(ROOT, own) : /^\/(js|css)\/[\w.-]+\.(js|css)$/.test(url) ? path.join(GAME, url) : null;
  if (!file) { res.writeHead(404); return res.end('Not found'); }
  fs.readFile(file, (e, data) => {
    if (e) { res.writeHead(404); return res.end('Not found'); }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)], 'Cache-Control': 'no-store' });
    res.end(data);
  });
});

/** 用 Edge 的应用窗口打开（没有地址栏）；没有 Edge 就用默认浏览器 */
function openWindow() {
  const url = `http://localhost:${port}/`;
  const edge = [process.env['ProgramFiles(x86)'], process.env.ProgramFiles].filter(Boolean).map((d) => path.join(d, 'Microsoft', 'Edge', 'Application', 'msedge.exe')).find((f) => fs.existsSync(f));
  const [cmd, args] = edge ? [edge, [`--app=${url}`, '--window-size=1360,940']] : process.platform === 'win32' ? ['cmd', ['/c', 'start', '', url]] : [process.platform === 'darwin' ? 'open' : 'xdg-open', [url]];
  const p = spawn(cmd, args, { detached: true, stdio: 'ignore' });
  p.on('error', () => console.log('打不开窗口，请自己用浏览器打开 ' + url));
  p.unref();
}
/** 这个端口上是不是已经开着一个编辑器 */
const hello = (p) => new Promise((resolve) => {
  const r = http.get({ host: '127.0.0.1', port: p, path: '/api/hello', headers: { Host: 'localhost' }, timeout: 800 }, (x) => { let s = ''; x.on('data', (d) => { s += d; }); x.on('end', () => { try { resolve(JSON.parse(s).app === 'faf-editor'); } catch (e) { resolve(false); } }); });
  r.on('error', () => resolve(false)); r.on('timeout', () => { r.destroy(); resolve(false); });
});
async function listen(p, left) {
  if (OPEN && await hello(p)) { port = p; openWindow(); setTimeout(() => process.exit(0), 500); return; }
  server.once('error', (e) => { if (e.code === 'EADDRINUSE' && left > 0) listen(p + 1, left - 1); else { console.error('启动失败：' + e.message); process.exit(1); } });
  server.listen(p, '127.0.0.1', () => { port = p; console.log(`FAF 地图编辑器 v${VERSION}：http://localhost:${p}`); if (OPEN) { openWindow(); watch(); } });
}
listen(PORT, 20);
