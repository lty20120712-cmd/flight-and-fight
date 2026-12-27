// 本地服务器：node game/serve.js（加 --open 自动打开浏览器；也可以双击“启动游戏.bat”）
// 默认端口 8080；被占用（比如 Steam 会占 8080）就自动换下一个
// 另外提供本机 Codex 和 Claude Code 接口（真AI 用你自己 Codex / Claude 的额度）：只接受本机、本页面发来的请求。
// 互联网联机：浏览器发到本机的 /api/online/…，由这里转给网站（环境变量 FXQ_ONLINE 可以换网址）。Codex、Claude 这些仍然只在本机跑。
// 局域网联机：同一个 Wi-Fi 里的手机、iPad 打开窗口里显示的局域网地址就能玩；房间接口只接受局域网内的请求。
// 放到公网：node game/serve.js --public（见 README 的“放到网站上”）。只监听本机端口，前面要有 Nginx / Caddy 负责 HTTPS；
// 本机 Codex、Claude Code、外部玩家、上报问题这些接口在公网模式里全部关掉。
const http = require('http');
const https = require('https');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, execFileSync } = require('child_process');
const crypto = require('crypto');

const ROOT = __dirname;
const PORT = Number(process.env.PORT) || 8080;
const PUBLIC = process.argv.includes('--public') || process.env.FXQ_PUBLIC === '1';
const HOST = process.env.HOST || (PUBLIC ? '127.0.0.1' : undefined);   // 公网模式只让同一台机器上的反向代理连进来
const OPEN = !PUBLIC && process.argv.includes('--open');
const { createRooms } = require('./rooms.js');
const rooms = createRooms(PUBLIC ? { digits: 6, maxRooms: 200 } : {});
const { VERSION } = require('./js/engine.js');
let actualPort = PORT;
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp' };

// ======================== 卡面图片 ========================
// 原图放在 game/card-art/，文件名以卡片编号开头：4.png、B1.webp、12-抽卡.jpg 都行（编号不分大小写）。
// 同一个编号有好几张时用最新改过的那张。以 _ 开头的文件（模板、草稿）不用。
// 游戏用的是 tools/cardart.js 做的小图 img/cards/<编号>.jpg；还没做小图（或原图换过）的卡先用原图。
// 服务器启动时会在后台把新图做成小图。
const cardart = require('./tools/cardart.js');
function cardArtIndex() {
  const out = {};
  let src = {};
  if (!PUBLIC) try { src = cardart.pickSources(); } catch (e) { /* 没有 card-art 文件夹（比如部署的服务器上）：只用小图 */ }
  const man = cardart.readManifest();
  for (const [no, m] of Object.entries(man)) {
    const file = path.join(cardart.OUT_DIR, `${no}.jpg`);
    const s = src[no];
    if (s && (s.file !== m.src || s.size !== m.size)) continue;   // 原图换过了，小图是旧的
    let st;
    try { st = fs.statSync(file); } catch (e) { continue; }
    // 带上大小和修改时间：换了图，浏览器不会用旧的缓存
    out[no] = `img/cards/${no}.jpg?v=${st.size}-${Math.round(st.mtimeMs)}`;
  }
  for (const [no, v] of Object.entries(src)) if (!out[no]) out[no] = `card-art/${encodeURIComponent(v.file)}?v=${Math.round(v.t)}`;
  return out;
}
/** 后台把新加、换过的原图做成小图（只在 Windows 上能做） */
function buildCardArt() {
  if (PUBLIC || process.platform !== 'win32') return;
  const p = spawn(process.execPath, [path.join(ROOT, 'tools', 'cardart.js')], { windowsHide: true, stdio: 'ignore' });
  p.on('error', () => { /* 做不了就一直用原图 */ });
}

// ======================== 本机 Codex ========================
const CODEX_HOME = process.env.CODEX_HOME || path.join(os.homedir(), '.codex');
const EFFORTS = ['low', 'medium', 'high', 'xhigh'];
const CODEX_TIMEOUT = 180000;   // 一次最多等 3 分钟
const MAX_RUNNING = 2;          // 同时最多跑几个 codex
let running = 0;

/** 找 codex 可执行文件：环境变量 CODEX_PATH → PATH 里的 codex → Codex 桌面版自带的（取最新的） */
function findCodex() {
  if (process.env.CODEX_PATH && fs.existsSync(process.env.CODEX_PATH)) return process.env.CODEX_PATH;
  try {
    const cmd = process.platform === 'win32' ? 'where' : 'which';
    const hit = execFileSync(cmd, ['codex'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).split(/\r?\n/).filter(Boolean);
    const exe = hit.find((p) => /\.(exe|cmd)$/i.test(p)) || hit[0];
    if (exe) return exe;
  } catch (e) { /* 不在 PATH 里 */ }
  const bin = path.join(process.env.LOCALAPPDATA || '', 'OpenAI', 'Codex', 'bin');
  try {
    const found = fs.readdirSync(bin).map((d) => path.join(bin, d, 'codex.exe')).filter((p) => fs.existsSync(p))
      .sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs);
    if (found.length) return found[0];
  } catch (e) { /* 没装桌面版 */ }
  return null;
}
function run(exe, args, { input = '', timeout = 20000, cwd } = {}) {
  return new Promise((resolve) => {
    const p = spawn(exe, args, { windowsHide: true, shell: /\.cmd$/i.test(exe), cwd });
    let out = '', err = '', done = false;
    const timer = setTimeout(() => { if (!done) { done = true; p.kill(); resolve({ code: -1, out, err, timeout: true }); } }, timeout);
    p.stdout.on('data', (d) => { out += d; });
    p.stderr.on('data', (d) => { err += d; });
    p.on('error', (e) => { if (!done) { done = true; clearTimeout(timer); resolve({ code: -1, out, err: String(e.message || e) }); } });
    p.on('close', (code) => { if (!done) { done = true; clearTimeout(timer); resolve({ code, out, err }); } });
    if (input) p.stdin.end(input, 'utf8'); else p.stdin.end();
  });
}
/** Codex 能用的模型（桌面版缓存的列表，只取公开显示的） */
function codexModels() {
  try {
    const j = JSON.parse(fs.readFileSync(path.join(CODEX_HOME, 'models_cache.json'), 'utf8'));
    return (j.models || []).filter((m) => m.visibility !== 'hide' && m.slug).map((m) => ({
      id: m.slug, name: m.display_name || m.slug,
      efforts: (m.supported_reasoning_levels || []).map((x) => x.effort || x).filter((x) => EFFORTS.includes(x)),
    }));
  } catch (e) { return []; }
}
function defaultModel() {
  try { const m = fs.readFileSync(path.join(CODEX_HOME, 'config.toml'), 'utf8').match(/^model\s*=\s*"([^"]+)"/m); return m ? m[1] : null; } catch (e) { return null; }
}
async function codexStatus() {
  const exe = findCodex();
  if (!exe) return { ok: false, msg: '没找到 codex。装了 Codex 桌面版或 CLI 吗？也可以用环境变量 CODEX_PATH 指定 codex.exe 的位置。' };
  const v = await run(exe, ['--version']);
  const l = await run(exe, ['login', 'status']);
  const login = (l.out + l.err).trim().split(/\r?\n/).pop() || '';
  const ok = v.code === 0 && l.code === 0;
  return { ok, msg: ok ? login : `codex 运行出错：${(v.err || l.err || '').trim().slice(0, 200)}`, version: v.out.trim(), login, models: codexModels(), defaultModel: defaultModel() };
}
// 整局记忆：每名真AI 一个 Codex 会话，放在各自的空目录里；之后用 codex exec resume 接着这个会话说
const SESS_ROOT = path.join(os.tmpdir(), 'fxq-codex-sessions');
const sessionDirs = new Map();   // 会话 id -> 工作目录
if (!PUBLIC) try {   // 启动时清掉一天前的旧目录
  for (const d of fs.readdirSync(SESS_ROOT)) {
    const p = path.join(SESS_ROOT, d);
    if (Date.now() - fs.statSync(p).mtimeMs > 86400000) fs.rm(p, { recursive: true, force: true }, () => {});
  }
} catch (e) { /* 还没有 */ }

/**
 * 跑一次 codex exec：只回答，不执行命令（只读沙箱、空目录、不加载用户配置里的插件和 MCP）。
 * memory：开一个能接着说的会话（返回 session）；session：接着这个会话说；都没有就是一次性的。
 */
async function codexChat({ model, effort, prompt, memory, session }) {
  const exe = findCodex();
  if (!exe) throw new Error('没找到 codex');
  if (!/^[\w.\-:]+$/.test(model || '')) throw new Error('模型名不对');
  if (!EFFORTS.includes(effort)) throw new Error('思考强度不对');
  if (typeof prompt !== 'string' || !prompt || prompt.length > 200000) throw new Error('提示词不对');
  if (session && !/^[0-9a-f-]{36}$/i.test(session)) throw new Error('会话 id 不对');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fxq-codex-'));
  const outFile = path.join(tmp, 'answer.txt');
  const common = ['--skip-git-repo-check', '--ignore-user-config', '-m', model, '-c', `model_reasoning_effort="${effort}"`, '-o', outFile];
  let args, cwd;
  if (session) {
    cwd = sessionDirs.get(session);
    if (!cwd || !fs.existsSync(cwd)) { cwd = path.join(SESS_ROOT, session); fs.mkdirSync(cwd, { recursive: true }); sessionDirs.set(session, cwd); }
    args = ['exec', 'resume', ...common, '-c', 'sandbox_mode="read-only"', session, '-'];
  } else if (memory) {
    fs.mkdirSync(SESS_ROOT, { recursive: true });
    cwd = fs.mkdtempSync(path.join(SESS_ROOT, 'new-'));
    args = ['exec', ...common, '--sandbox', 'read-only', '--color', 'never', '-C', cwd, '-'];
  } else {
    cwd = tmp;
    args = ['exec', ...common, '--ephemeral', '--sandbox', 'read-only', '--color', 'never', '-C', tmp, '-'];
  }
  const t0 = Date.now();
  try {
    const r = await run(exe, args, { input: prompt, timeout: CODEX_TIMEOUT, cwd });
    if (r.timeout) throw new Error(`等了 ${CODEX_TIMEOUT / 1000} 秒没有回应`);
    let content = '';
    try { content = fs.readFileSync(outFile, 'utf8'); } catch (e) { /* 没写出来 */ }
    if (r.code !== 0 && !content) {
      const lines = (r.err || '').trim().split(/\r?\n/).filter((x) => /error|错误|limit|quota|login|unauthorized/i.test(x));
      throw new Error('codex 出错：' + (lines.slice(-2).join(' ') || `退出码 ${r.code}`).slice(0, 300));
    }
    const tk = (r.err || '').match(/tokens used\s*\n?\s*([\d,]+)/i);
    const sid = (r.err || '').match(/session id:\s*([0-9a-f-]{36})/i);
    if (memory && !session && sid) sessionDirs.set(sid[1], cwd);
    return { content, ms: Date.now() - t0, tokens: tk ? Number(tk[1].replace(/,/g, '')) : 0, session: session || (memory && sid ? sid[1] : null) };
  } finally {
    fs.rm(tmp, { recursive: true, force: true }, () => {});
  }
}

// ======================== 本机 Claude Code ========================
// 跑 claude -p：安全模式（不加载 CLAUDE.md、插件、hooks、MCP）、不给任何工具、在一个空目录里，只让它回答。
// 用你在 Claude Code 里登录的账号和额度。
const CLAUDE_TIMEOUT = 180000;
const CLAUDE_MODELS = [   // Claude Code 的模型别名（总是指向最新的那一代）
  { id: 'haiku', name: 'Haiku' },
  { id: 'sonnet', name: 'Sonnet' },
  { id: 'opus', name: 'Opus' },
  { id: 'fable', name: 'Fable' },
];
const CLAUDE_EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'];
const CLAUDE_SYSTEM = '你在玩一个桌游（飞行棋）。不要用任何工具，按用户消息里的要求直接作答。';
// 所有对局会话都在同一个空目录里开，Claude Code 把它们存在 ~/.claude/projects/ 下同一个文件夹
const CLAUDE_DIR = path.join(os.tmpdir(), 'fxq-claude');
let claudeRunning = 0;
if (!PUBLIC) try {   // 启动时清掉一天前的旧会话记录
  const proj = path.join(os.homedir(), '.claude', 'projects', CLAUDE_DIR.replace(/[^a-zA-Z0-9]/g, '-'));
  for (const f of fs.readdirSync(proj)) {
    const p = path.join(proj, f);
    if (Date.now() - fs.statSync(p).mtimeMs > 86400000) fs.rm(p, { recursive: true, force: true }, () => {});
  }
} catch (e) { /* 还没有 */ }

/** 找 claude 可执行文件：环境变量 CLAUDE_PATH → PATH 里的 claude → 默认安装位置 */
function findClaude() {
  if (process.env.CLAUDE_PATH && fs.existsSync(process.env.CLAUDE_PATH)) return process.env.CLAUDE_PATH;
  try {
    const cmd = process.platform === 'win32' ? 'where' : 'which';
    const hit = execFileSync(cmd, ['claude'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).split(/\r?\n/).filter(Boolean);
    const exe = hit.find((p) => /\.(exe|cmd)$/i.test(p)) || hit[0];
    if (exe) return exe;
  } catch (e) { /* 不在 PATH 里 */ }
  const home = os.homedir();
  for (const p of [path.join(home, '.local', 'bin', 'claude.exe'), path.join(home, '.local', 'bin', 'claude'), path.join(home, '.claude', 'local', 'claude')]) {
    if (fs.existsSync(p)) return p;
  }
  return null;
}
async function claudeStatus() {
  const exe = findClaude();
  if (!exe) return { ok: false, msg: '没找到 claude。装了 Claude Code 吗？也可以用环境变量 CLAUDE_PATH 指定 claude.exe 的位置。' };
  const v = await run(exe, ['--version']);
  const a = await run(exe, ['auth', 'status']);
  let login = '', ok = v.code === 0;
  try {
    const j = JSON.parse(a.out);
    ok = ok && !!j.loggedIn;
    login = j.loggedIn ? `已登录（${j.authMethod === 'claude.ai' ? 'Claude 账号' : j.authMethod || ''}）` : '还没登录：在终端里运行 claude 登录一下';
  } catch (e) { ok = false; login = `claude 运行出错：${(a.err || a.out || '').trim().slice(0, 200)}`; }
  return { ok, msg: login, version: v.out.trim(), models: CLAUDE_MODELS.map((m) => ({ ...m, efforts: CLAUDE_EFFORTS })), defaultModel: 'sonnet' };
}
/** 跑一次 claude -p。memory：开一个能接着说的会话（返回 session）；session：接着这个会话说；都没有就是一次性的。 */
async function claudeChat({ model, effort, prompt, memory, session }) {
  const exe = findClaude();
  if (!exe) throw new Error('没找到 claude');
  if (!/^[\w.\-\[\]]+$/.test(model || '')) throw new Error('模型名不对');
  if (!CLAUDE_EFFORTS.includes(effort)) throw new Error('思考强度不对');
  if (typeof prompt !== 'string' || !prompt || prompt.length > 200000) throw new Error('提示词不对');
  if (session && !/^[0-9a-f-]{36}$/i.test(session)) throw new Error('会话 id 不对');
  fs.mkdirSync(CLAUDE_DIR, { recursive: true });
  const args = ['-p', '--safe-mode', '--tools', '', '--strict-mcp-config', '--disable-slash-commands',
    '--model', model, '--effort', effort, '--output-format', 'json', '--system-prompt', CLAUDE_SYSTEM];
  if (session) args.push('--resume', session);
  else if (!memory) args.push('--no-session-persistence');
  const t0 = Date.now();
  const r = await run(exe, args, { input: prompt, timeout: CLAUDE_TIMEOUT, cwd: CLAUDE_DIR });
  if (r.timeout) throw new Error(`等了 ${CLAUDE_TIMEOUT / 1000} 秒没有回应`);
  let j = null;
  try { j = JSON.parse(r.out.trim().split(/\r?\n/).pop()); } catch (e) { /* 不是 JSON */ }
  if (!j) throw new Error('claude 出错：' + ((r.err || r.out || '').trim().split(/\r?\n/).slice(-2).join(' ') || `退出码 ${r.code}`).slice(0, 300));
  if (j.is_error) {
    const why = String(j.result || '') + ' ' + (r.err || '');
    if (/unrecognized_model/.test(why)) throw new Error(`claude 不认识模型 ${model}`);
    if (session && /no conversation found|not found/i.test(why)) throw new Error('找不到会话');
    throw new Error('claude 出错：' + why.trim().slice(0, 300));
  }
  const u = j.usage || {};
  const tokens = (u.input_tokens || 0) + (u.cache_creation_input_tokens || 0) + (u.cache_read_input_tokens || 0) + (u.output_tokens || 0);
  return { content: String(j.result || ''), ms: Date.now() - t0, tokens, session: session || (memory ? j.session_id || null : null) };
}

// ======================== 外部玩家（对局接口） ========================
// 真AI 座位选“外部玩家”时，游戏把题（和发给大模型的一模一样）挂在这里，一直等到有人交答案。
// 外部玩家（比如在终端里跑 tools/agent.js 的 Claude Code 会话）用 next 取题、answer 交答案。
const agent = { pending: [], waiters: [], lastPoll: 0, seq: 0 };
function agentWake() {
  const q = agent.pending[0];
  if (!q) return;
  for (const w of agent.waiters.splice(0)) w(q);
}
const agentQuestion = (q) => ({ id: q.id, seat: q.seat, prompt: q.prompt, first: q.first, waited: Math.round((Date.now() - q.created) / 1000), more: agent.pending.length - 1 });
/** 游戏发来一道题：挂起，等外部玩家答。页面那边断开（刷新、关掉）就撤掉 */
function agentAsk(req, res, b) {
  if (typeof b.prompt !== 'string' || !b.prompt || b.prompt.length > 200000) return sendJson(res, 400, { error: '提示词不对' });
  const session = b.session || (b.memory ? crypto.randomUUID() : null);
  const q = { id: String(++agent.seq), seat: typeof b.seat === 'string' ? b.seat.slice(0, 20) : '', prompt: b.prompt, first: !b.session, created: Date.now() };
  q.done = (content) => { agent.pending = agent.pending.filter((x) => x !== q); sendJson(res, 200, { content, tokens: 0, session }); };
  q.drop = (msg) => { agent.pending = agent.pending.filter((x) => x !== q); if (!res.writableEnded) sendJson(res, 409, { error: msg }); };
  agent.pending.push(q);
  res.on('close', () => { if (!res.writableEnded) agent.pending = agent.pending.filter((x) => x !== q); });
  agentWake();
}
/** 外部玩家取题：有题马上给，没有就等最多 wait 秒 */
function agentNext(res, wait) {
  agent.lastPoll = Date.now();
  if (agent.pending.length) return sendJson(res, 200, agentQuestion(agent.pending[0]));
  const ms = Math.min(Math.max(Number(wait) || 0, 0), 300) * 1000;
  if (!ms) return sendJson(res, 200, { none: true });
  let done = false;
  const w = (q) => { if (done) return; done = true; clearTimeout(t); agent.lastPoll = Date.now(); sendJson(res, 200, agentQuestion(q)); };
  const t = setTimeout(() => { if (done) return; done = true; agent.waiters = agent.waiters.filter((x) => x !== w); agent.lastPoll = Date.now(); sendJson(res, 200, { none: true }); }, ms);
  res.on('close', () => { if (!done) { done = true; clearTimeout(t); agent.waiters = agent.waiters.filter((x) => x !== w); } });
  agent.waiters.push(w);
}
function agentAnswer(b) {
  const q = agent.pending.find((x) => x.id === String(b.id || '')) || (!b.id && agent.pending[0]);
  if (!q) throw new Error(b.id ? `第 ${b.id} 题已经不在了（答过了、超时了或开了新局）` : '现在没有题');
  if (typeof b.content !== 'string' || !b.content.trim()) throw new Error('答案是空的');
  q.done(b.content.slice(0, 20000));
  return { ok: true, id: q.id };
}
function agentStatus() {
  const ago = agent.lastPoll ? Math.round((Date.now() - agent.lastPoll) / 1000) : null;
  const on = agent.waiters.length > 0 || (ago !== null && ago < 90);
  return {
    ok: true, connected: on, pending: agent.pending.length,
    msg: on ? '外部玩家已连上' : '还没有外部玩家连上：在终端运行 node game/tools/agent.js next 等题',
    models: [{ id: 'player', name: '外部玩家', efforts: ['any'] }], defaultModel: 'player',
  };
}

/** 请求是反向代理转来的吗？代理在同一台机器上时，来源地址都是 127.0.0.1，不能当成“本机”或“局域网” */
const proxied = (req) => ['x-forwarded-for', 'x-real-ip', 'x-forwarded-host', 'x-forwarded-proto', 'forwarded', 'via'].some((h) => req.headers[h] !== undefined);
/** 只接受本机发来的、本页面（带自定义请求头，别的网站跨域发不了）的请求 */
function trusted(req) {
  if (PUBLIC || proxied(req)) return false;
  if (!/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i.test(req.headers.host || '')) return false;
  const ip = req.socket.remoteAddress || '';
  if (!/^(::1|127\.|::ffff:127\.)/.test(ip)) return false;
  if (req.headers['x-fxq'] !== '1') return false;
  const origin = req.headers.origin;
  if (origin && !/^http:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(origin)) return false;
  return true;
}
function sendJson(res, code, obj) {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(obj));
}
function readBody(req, max = 400000) {
  return new Promise((resolve, reject) => {
    let b = '';
    req.setEncoding('utf8');   // 汉字可能被切在两段数据中间
    req.on('close', () => reject(new Error('连接断了')));
    req.on('data', (d) => { b += d; if (b.length > max) { reject(new Error('太大了')); req.destroy(); } });
    req.on('end', () => { try { resolve(JSON.parse(b || '{}')); } catch (e) { reject(new Error('不是 JSON')); } });
  });
}
// ======================== 局域网联机 ========================
/** 本机在局域网里的地址（给手机、iPad 打开用） */
function lanUrls() {
  const out = [];
  for (const list of Object.values(os.networkInterfaces())) {
    for (const a of list || []) {
      if (a.family !== 'IPv4' && a.family !== 4) continue;
      if (a.internal || a.address.startsWith('169.254.')) continue;
      out.push(`http://${a.address}:${actualPort}`);
    }
  }
  // 家里常见的 192.168.x.x 排前面
  return out.sort((a, b) => (b.includes('//192.168.') - a.includes('//192.168.')));
}
/** 只接受本机和局域网（私有地址）发来的请求 */
function fromLan(req) {
  if (proxied(req)) return false;
  const ip = String(req.socket.remoteAddress || '').replace(/^::ffff:/, '');
  return /^(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|::1$|f[cd][0-9a-f]{2}:|fe80:)/i.test(ip);
}
// 公网模式：每个来源地址限制请求次数（反向代理要把真实地址写进 X-Real-IP）
const TRUST_PROXY = process.env.TRUST_PROXY === '1';   // 代理不在 127.0.0.1（比如在另一个容器里），而且只有代理连得进来
const hits = new Map();   // “种类 地址” -> { n, until }
function limited(req, kind, max) {
  const peer = String(req.socket.remoteAddress || '').replace(/^::ffff:/, '');
  const ip = ((TRUST_PROXY || /^(127\.|::1$)/.test(peer)) && req.headers['x-real-ip']) || peer;
  const key = kind + ' ' + ip;
  const now = Date.now();
  let h = hits.get(key);
  if (!h || h.until <= now) { h = { n: 0, until: now + 60000 }; hits.set(key, h); }
  return ++h.n > max;
}
if (PUBLIC) setInterval(() => { const now = Date.now(); for (const [k, h] of hits) if (h.until <= now) hits.delete(k); }, 60000).unref();
const LIMITS = { '/api/rooms/create': 10, '/api/rooms/join': 20 };   // 每分钟；别的房间接口合起来 3000 次

async function handleRooms(req, res, url, query) {
  if (PUBLIC) {
    if (limited(req, 'all', 3000) || (LIMITS[url] && limited(req, url, LIMITS[url]))) return sendJson(res, 429, { error: '操作太频繁，过一分钟再试' });
  } else if (!fromLan(req)) return sendJson(res, 403, { error: '只接受局域网内的请求' });
  // 会改东西的请求要带自定义请求头：别的网站跨域发不了
  if (req.method === 'POST' && req.headers['x-fxq'] !== '1') return sendJson(res, 403, { error: '请求不对' });
  try {
    if (url === '/api/net/info') return sendJson(res, 200, PUBLIC ? { public: true, lan: [], version: VERSION } : { lan: lanUrls(), port: actualPort, version: VERSION, online: ONLINE.origin });
    if (url === '/api/rooms' && req.method === 'GET') return sendJson(res, 200, { rooms: PUBLIC ? [] : rooms.list() });   // 公网上不列房间，凭房间号加入
    if (url === '/api/rooms/events' && req.method === 'GET') {
      const token = query.get('token');
      rooms.check(token);   // 不在房间里就报错，不建连接
      res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-store', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
      res.write('retry: 2000\n\n');
      rooms.connect(token, res);
      return;
    }
    if (req.method !== 'POST') return sendJson(res, 404, { error: '没有这个接口' });
    const b = await readBody(req);
    if (url === '/api/rooms/create') return sendJson(res, 200, rooms.create(b.name, b));
    if (url === '/api/rooms/join') return sendJson(res, 200, rooms.join(b.id, b.name, b));
    if (url === '/api/rooms/check') return sendJson(res, 200, rooms.check(b.token));
    if (url === '/api/rooms/send') return sendJson(res, 200, rooms.send(b.token, b.to, b.msgs, b.n));
    if (url === '/api/rooms/start') return sendJson(res, 200, rooms.start(b.token));
    if (url === '/api/rooms/kick') return sendJson(res, 200, rooms.kick(b.token, b.pid));
    if (url === '/api/rooms/leave') return sendJson(res, 200, rooms.leave(b.token));
    return sendJson(res, 404, { error: '没有这个接口' });
  } catch (e) {
    return sendJson(res, 400, { error: e.message || String(e) });
  }
}

// ======================== 互联网联机：转给网站 ========================
const ONLINE = new URL(process.env.FXQ_ONLINE || 'https://faf.checkcheck.my');
const onlineLib = ONLINE.protocol === 'http:' ? http : https;
const onlineAgent = new onlineLib.Agent({ keepAlive: true });
/** 只转房间接口，只转请求体和必要的请求头；消息流（events）断开时两边一起断 */
function handleOnline(req, res, url) {
  const m = /^\/api\/online\/(net\/info|rooms|rooms\/(?:events|create|join|check|send|start|leave|kick))$/.exec(url);
  if (PUBLIC || !m) return sendJson(res, 404, { error: '没有这个接口' });
  if (!fromLan(req)) return sendJson(res, 403, { error: '只接受局域网内的请求' });
  if (req.method === 'POST' ? req.headers['x-fxq'] !== '1' : req.method !== 'GET') return sendJson(res, 403, { error: '请求不对' });
  const stream = m[1] === 'rooms/events';
  const q = req.url.indexOf('?');
  const headers = { 'User-Agent': 'FAF', Accept: stream ? 'text/event-stream' : 'application/json' };
  if (req.method === 'POST') {
    Object.assign(headers, { 'Content-Type': 'application/json', 'x-fxq': '1' });
    if (req.headers['content-length']) headers['Content-Length'] = req.headers['content-length'];
  }
  const fail = () => { if (!res.headersSent) sendJson(res, 502, { error: '连不上互联网联机服务器' }); else res.destroy(); };
  const up = onlineLib.request(new URL('/api/' + m[1] + (q < 0 ? '' : req.url.slice(q)), ONLINE), { method: req.method, headers, agent: stream ? undefined : onlineAgent }, (r) => {
    const type = String(r.headers['content-type'] || '');
    if (!/^(application\/json|text\/event-stream)/.test(type)) { r.resume(); return fail(); }
    res.writeHead(r.statusCode, { 'Content-Type': type, 'Cache-Control': 'no-store', 'X-Accel-Buffering': 'no' });
    r.on('error', fail);
    r.on('aborted', fail);
    r.pipe(res);
  });
  // 消息流每 15 秒有一次心跳：45 秒没动静就是断了
  up.setTimeout(stream ? 45000 : 15000, () => up.destroy(new Error('timeout')));
  up.on('error', fail);
  res.on('close', () => up.destroy());
  if (req.method === 'POST') req.pipe(up); else up.end();
}

async function handleApi(req, res, url) {
  if (PUBLIC) return sendJson(res, 404, { error: '没有这个接口' });
  if (!trusted(req)) return sendJson(res, 403, { error: '只接受本机游戏页面的请求' });
  try {
    if (url === '/api/codex/status' && req.method === 'GET') return sendJson(res, 200, await codexStatus());
    if (url === '/api/codex/chat' && req.method === 'POST') {
      if (running >= MAX_RUNNING) return sendJson(res, 429, { error: 'Codex 正忙，稍后再试' });
      running++;
      try { return sendJson(res, 200, await codexChat(await readBody(req))); } finally { running--; }
    }
    if (url === '/api/claude/status' && req.method === 'GET') return sendJson(res, 200, await claudeStatus());
    if (url === '/api/claude/chat' && req.method === 'POST') {
      if (claudeRunning >= MAX_RUNNING) return sendJson(res, 429, { error: 'Claude Code 正忙，稍后再试' });
      claudeRunning++;
      try { return sendJson(res, 200, await claudeChat(await readBody(req))); } finally { claudeRunning--; }
    }
    if (url === '/api/agent/status' && req.method === 'GET') return sendJson(res, 200, agentStatus());
    if (url === '/api/agent/chat' && req.method === 'POST') return agentAsk(req, res, await readBody(req));
    if (url === '/api/agent/next' && req.method === 'GET') return agentNext(res, new URLSearchParams(req.url.split('?')[1] || '').get('wait'));
    if (url === '/api/agent/answer' && req.method === 'POST') return sendJson(res, 200, agentAnswer(await readBody(req)));
    if (url === '/api/agent/reset' && req.method === 'POST') { for (const q of agent.pending.slice()) q.drop('新对局开始了'); return sendJson(res, 200, { ok: true }); }
    if (url === '/api/report' && req.method === 'POST') return sendJson(res, 200, saveReport(await readBody(req, REPORT_MAX)));
    return sendJson(res, 404, { error: '没有这个接口' });
  } catch (e) {
    return sendJson(res, 500, { error: e.message || String(e) });
  }
}

// ======================== 上报问题 ========================
// 只接受本机页面（trusted）。每份存成 game/reports/<时间>/：report.md（描述 + 版本 + 对局概况）、
// state.json（当时的对局状态）、log.txt（最近的对局记录）、图片。修好后把对应的文件夹删掉。
const REPORT_DIR = path.join(ROOT, 'reports');
const REPORT_MAX = 30 * 1024 * 1024;
function saveReport(b) {
  const text = String(b.text || '').slice(0, 20000).trim();
  const images = Array.isArray(b.images) ? b.images.slice(0, 10) : [];
  if (!text && !images.length) throw new Error('请写一下问题描述或附上图片');
  const d = new Date();
  const p2 = (n) => String(n).padStart(2, '0');
  let id = `${d.getFullYear()}${p2(d.getMonth() + 1)}${p2(d.getDate())}-${p2(d.getHours())}${p2(d.getMinutes())}${p2(d.getSeconds())}`;
  let dir = path.join(REPORT_DIR, id);
  for (let k = 2; fs.existsSync(dir); k++) dir = path.join(REPORT_DIR, `${id}-${k}`);
  fs.mkdirSync(dir, { recursive: true });
  const files = [];
  images.forEach((url, k) => {
    const m = /^data:image\/(png|jpeg|jpg|webp|gif);base64,([A-Za-z0-9+/=]+)$/.exec(String(url));
    if (!m) return;
    const name = `图片${k + 1}.${m[1] === 'jpeg' ? 'jpg' : m[1]}`;
    fs.writeFileSync(path.join(dir, name), Buffer.from(m[2], 'base64'));
    files.push(name);
  });
  if (b.state) fs.writeFileSync(path.join(dir, 'state.json'), JSON.stringify(b.state, null, 1));
  if (b.log) fs.writeFileSync(path.join(dir, 'log.txt'), String(b.log).slice(0, 200000));
  const md = [`# 问题上报 ${path.basename(dir)}`, '', `- 版本：v${String(b.version || '?')}`, `- 时间：${d.toLocaleString('zh-CN')}`,
    b.where ? `- 位置：${String(b.where).slice(0, 300)}` : null, files.length ? `- 图片：${files.join('、')}` : null,
    b.state ? '- 对局状态：state.json' : null, b.log ? '- 最近记录：log.txt' : null, '', '## 描述', '', text || '（没写描述）', ''].filter((x) => x !== null).join('\n');
  fs.writeFileSync(path.join(dir, 'report.md'), md);
  return { ok: true, id: path.basename(dir) };
}

// 只发游戏页面要用的文件；源码、测试、上报的问题这些不给下载
const PAGE_FILES = PUBLIC ? /^(index\.html|sim\.html|sw\.js|(js|css|img)\/.+)$/ : /^(index\.html|sim\.html|sw\.js|(js|css|img|card-art|design)\/.+)$/;
// 页面里写的是本地版的图标（翠）；网站上换成网页版的（青羽）
const webIcons = (html) => html.replaceAll('img/local/hisui', 'img/online/aohane').replace('img/local/manifest.json', 'img/online/manifest.json').replace('content="FAF 本地"', 'content="FAF 联机"');
// iOS “添加到主屏幕”会自己找这些固定的地址；faf-*、180.png 这些是以前放在同一个网址上的 Lite 版的图标，手机可能还记着
function iconFile(url) {
  const m = url.match(/^\/(?:apple-touch-icon(?:-\d+x\d+)?(?:-precomposed)?|(?:faf-(?:kaen-)?)?(180|192|512)|faf-(?:kaen-)?(maskable))\.png$/);
  if (!m && url !== '/favicon.ico') return null;
  return `/img/${PUBLIC ? 'online/aohane' : 'local/hisui'}-${!m ? 32 : m[2] ? 512 : m[1] || 180}.png`;
}
function sendFile(req, res, url) {
  url = iconFile(url) || url;
  if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405, { Allow: 'GET, HEAD' }); return res.end(); }
  const file = path.normalize(path.join(ROOT, url === '/' ? 'index.html' : url));
  const rel = path.relative(ROOT, file).split(path.sep).join('/');
  const type = TYPES[path.extname(file).toLowerCase()];
  if (!PAGE_FILES.test(rel) || /(^|\/)\./.test(rel) || !type) { res.writeHead(404); return res.end('Not found'); }
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) { res.writeHead(404); return res.end('Not found'); }
    // 卡面小图的网址带着版本（?v=），可以一直缓存；别的文件每次问一下有没有变
    const etag = `"${st.size}-${Math.round(st.mtimeMs)}"`;
    const cache = !PUBLIC ? 'no-store' : /^img\/cards\/.+\.jpg$/.test(rel) && /[?&]v=/.test(req.url) ? 'public, max-age=31536000, immutable' : 'no-cache';
    const head = { 'Content-Type': type, 'Cache-Control': cache, ETag: etag };
    if (PUBLIC && req.headers['if-none-match'] && req.headers['if-none-match'].replace(/^W\//, '') === etag) { res.writeHead(304, head); return res.end(); }
    fs.readFile(file, (e, data) => {
      if (e) { res.writeHead(404); return res.end('Not found'); }
      if (PUBLIC && rel.endsWith('.html')) data = Buffer.from(webIcons(data.toString('utf8')));
      res.writeHead(200, { ...head, 'Content-Length': data.length });
      res.end(req.method === 'HEAD' ? undefined : data);
    });
  });
}

const server = http.createServer((req, res) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'same-origin');
  let url;
  try { url = decodeURIComponent(req.url.split('?')[0]); } catch (e) { url = '\0'; }   // 比如 /%：不是合法网址
  if (url.includes('\0')) { res.writeHead(400); return res.end('Bad request'); }
  if (url.startsWith('/api/rooms') || url === '/api/net/info') return handleRooms(req, res, url, new URLSearchParams(req.url.split('?')[1] || ''));
  if (url.startsWith('/api/online/')) return handleOnline(req, res, url);
  if (url.startsWith('/api/')) return handleApi(req, res, url);
  if (url === '/card-art/index.json') return sendJson(res, 200, cardArtIndex());
  return sendFile(req, res, url);
});
/** 这个端口上 127.0.0.1 或 ::1 已经有程序在听吗？（Steam 只占 127.0.0.1:8080，Node 照样能在 IPv6 上启动，浏览器却可能连到 Steam） */
function taken(port) {
  const probe = (host) => new Promise((resolve) => {
    const s = require('net').connect({ host, port });
    const done = (v) => { s.destroy(); resolve(v); };
    s.once('connect', () => done(true));
    s.once('error', () => done(false));
    s.setTimeout(500, () => done(false));
  });
  return Promise.all([probe('127.0.0.1'), probe('::1')]).then((r) => r.some(Boolean));
}
async function listen(port, triesLeft) {
  if (triesLeft > 0 && await taken(port)) { console.log(`端口 ${port} 被别的程序占用了，换 ${port + 1}`); return listen(port + 1, triesLeft - 1); }
  server.once('error', (e) => {
    if (e.code === 'EADDRINUSE' && triesLeft > 0) { console.log(`端口 ${port} 被别的程序占用了，换 ${port + 1}`); listen(port + 1, triesLeft - 1); }
    else { console.error('启动失败：' + e.message); process.exit(1); }
  });
  server.listen({ port, host: HOST }, () => {
    actualPort = port;
    if (PUBLIC) { console.log(`飞行棋已启动（公网模式）：反向代理请转到 http://${HOST}:${port}`); return; }
    const url = `http://localhost:${port}`;
    const lan = lanUrls();
    console.log(`飞行棋已启动： ${url}`);
    if (lan.length) console.log(`同一个 Wi-Fi 里的手机、iPad 用浏览器打开： ${lan.join('  或  ')}
（第一次运行时 Windows 可能弹出防火墙提示，选“允许”专用网络，别的设备才连得上）`);
    console.log('（玩的时候别关这个窗口；关掉它，游戏、联机和本机 Codex / Claude Code 都用不了了）');
    if (OPEN) {
      const cmd = process.platform === 'win32' ? ['cmd', ['/c', 'start', '', url]] : [process.platform === 'darwin' ? 'open' : 'xdg-open', [url]];
      try { spawn(cmd[0], cmd[1], { detached: true, stdio: 'ignore', windowsHide: true }).unref(); } catch (e) { /* 打不开就自己复制网址 */ }
    }
  });
}
listen(PORT, PUBLIC ? 0 : 20);   // 公网模式不换端口：换了反向代理就找不到了
buildCardArt();
