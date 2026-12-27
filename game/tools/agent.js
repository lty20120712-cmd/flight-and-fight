#!/usr/bin/env node
// 外部玩家（对局接口）的命令行：在游戏外面坐一个座位。
// 游戏里把某个座位设成真AI，模型选“外部玩家”，然后在终端里：
//   node game/tools/agent.js next            等题（最多等 9 分钟），打印题目
//   node game/tools/agent.js answer 2        选 2 号
//   node game/tools/agent.js answer '{"choice": 2, "note": "备忘", "say": "大家好"}'
//   node game/tools/agent.js status          看服务器和有没有题
// 选项：--port 8080（默认自动找 8080~8099 上的 serve.js）、--wait 秒数、--id 题号
// 题目全文每次都存一份到系统临时目录的 fxq-agent-question.txt；太长时只打印后半段（开局那一题带全部规则）。
'use strict';
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');

const args = process.argv.slice(2);
const opt = (name, def) => { const k = args.indexOf('--' + name); if (k < 0) return def; const v = args[k + 1]; args.splice(k, 2); return v; };
const PORT_ARG = opt('port', process.env.FXQ_PORT || '');
const WAIT = Number(opt('wait', 540));
const ID = opt('id', '');
const [cmd, ...rest] = args;
const QFILE = path.join(os.tmpdir(), 'fxq-agent-question.txt');
const PRINT_MAX = 12000;

function req(port, method, url, body, timeout = 15000) {
  return new Promise((resolve, reject) => {
    const data = body ? Buffer.from(JSON.stringify(body), 'utf8') : null;
    const r = http.request({ host: '127.0.0.1', port, method, path: url, timeout,
      headers: { 'X-FXQ': '1', ...(data ? { 'Content-Type': 'application/json', 'Content-Length': data.length } : {}) } }, (res) => {
      let s = '';
      res.setEncoding('utf8');
      res.on('data', (d) => { s += d; });
      res.on('end', () => { try { resolve({ status: res.statusCode, json: JSON.parse(s) }); } catch (e) { reject(new Error(`端口 ${port} 回的不是 JSON`)); } });
    });
    r.on('timeout', () => r.destroy(new Error('超时')));
    r.on('error', reject);
    if (data) r.write(data);
    r.end();
  });
}
async function findPort() {
  const list = PORT_ARG ? [Number(PORT_ARG)] : Array.from({ length: 20 }, (_, k) => 8080 + k);
  for (const p of list) {
    try { const r = await req(p, 'GET', '/api/agent/status', null, 1500); if (r.json && r.json.ok) return p; } catch (e) { /* 试下一个 */ }
  }
  throw new Error('没找到运行中的 serve.js（试了 ' + (PORT_ARG || '8080~8099') + '）。先运行 node game/serve.js，或用 --port 指定端口');
}

function show(q) {
  fs.writeFileSync(QFILE, q.prompt, 'utf8');
  console.log(`===== 第 ${q.id} 题${q.seat ? ` · 你是${q.seat}` : ''}${q.first ? ' · 新会话（带全部规则）' : ''} · 已等 ${q.waited} 秒${q.more ? ` · 后面还有 ${q.more} 题` : ''} =====`);
  console.log(`（全文 ${q.prompt.length} 字，存在 ${QFILE}）`);
  if (q.prompt.length > PRINT_MAX) {
    const k = q.prompt.lastIndexOf('# 自你上次做决定以来');
    const tail = k >= 0 && q.prompt.length - k <= PRINT_MAX ? q.prompt.slice(k) : q.prompt.slice(-PRINT_MAX);
    console.log('（太长，只打印后半段；规则和卡片说明请看上面的文件）\n');
    console.log(tail);
  } else console.log('\n' + q.prompt);
  console.log(`\n===== 回答：node game/tools/agent.js answer '{"choice": 编号, "note": "备忘", "say": "公开说的话"}' --id ${q.id} =====`);
}

async function main() {
  const port = await findPort();
  if (cmd === 'status') {
    const r = await req(port, 'GET', '/api/agent/status');
    console.log(`serve.js 在端口 ${port}：${r.json.pending ? `有 ${r.json.pending} 道题在等` : '现在没有题'}`);
    return;
  }
  if (cmd === 'next') {
    const end = Date.now() + WAIT * 1000;
    for (;;) {
      const left = Math.max(0, Math.round((end - Date.now()) / 1000));
      const r = await req(port, 'GET', `/api/agent/next?wait=${Math.min(left, 240)}`, null, (Math.min(left, 240) + 15) * 1000);
      if (r.json && r.json.prompt) return show(r.json);
      if (Date.now() >= end) { console.log(`等了 ${WAIT} 秒还没有题（还没轮到你，或者还没开局）。再运行一次 next 接着等。`); process.exitCode = 2; return; }
    }
  }
  if (cmd === 'answer') {
    let text = rest.join(' ').trim();
    if (!text) throw new Error('要写答案：answer 2 或 answer \'{"choice": 2}\'');
    if (/^\[?[\d,\s]+\]?$/.test(text)) text = JSON.stringify({ choice: JSON.parse(text.includes(',') && !text.startsWith('[') ? `[${text}]` : text) });
    const r = await req(port, 'POST', '/api/agent/answer', { id: ID || undefined, content: text });
    if (r.status !== 200) throw new Error(r.json.error || `HTTP ${r.status}`);
    console.log(`已交第 ${r.json.id} 题的答案：${text}`);
    return;
  }
  console.log(fs.readFileSync(__filename, 'utf8').split('\n').slice(1, 10).map((l) => l.replace(/^\/\/ ?/, '')).join('\n'));
}
main().catch((e) => { console.error('出错：' + e.message); process.exitCode = 1; });
