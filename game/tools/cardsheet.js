/*
 * 读取 卡片表.xlsx（项目根目录）里的“经典卡”“基础卡”“FAF卡”“特性”工作表，和游戏代码里的卡片、特性卡对照。
 * 游戏本身不读这张表：表是设计新卡、改卡时交流用的，改动要在 js/engine.js 里实现。
 *
 *   node game/tools/cardsheet.js      列出表和代码不一样的地方（新卡、改了数值或文字的卡）
 *
 * 按表头名找列，所以列的顺序可以随意调整。
 */
'use strict';
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const DEFAULT_FILE = path.join(__dirname, '..', '..', '卡片表.xlsx');
const SHEET_CARDS = ['经典卡', '基础卡', 'FAF卡'];
const SHEET_CARDS_OLD = '卡片';
const SHEET_TRAITS = '特性';

const TARGET = {
  '无': 'none', '点数': 'value', '玩家': 'player', '外圈格': 'cell', '自家飞机': 'ownPiece', '对方飞机': 'enemyPiece', '生效中的卡': 'effect',
  '场上飞机': 'piece', '玩家的手牌': 'player', '自己手牌': 'handCard', '外圈格（2格）': 'cell2', '卡片的使用者': 'user',
  '对方飞机和自身飞机': 'fight', '自家棋子': 'ownPiece',
  '终点跑道上的棋子': 'lanePiece', '所有终点格': 'allFinish', '终点格': 'finishCell',
  '场上的陷阱、宝箱、散落金币': 'board', '自己手牌（1~3张）': 'handCards',
};
const CAT = { '骰子': 'dice', '移动': 'move', '攻击': 'attack', '防御': 'guard', '资源': 'res', '功能': 'func', '陷阱': 'trap', '基础': 'basic' };
const COLS = {
  no: '编号', name: '名称', id: '代码ID', icon: '图标', cat: '分类', count: '卡池数量',
  target: '目标', value: '价值', dur: '持续轮数', react: '可被动使用', brief: '简略说明', desc: '功能', note: '补充说明',
};

// ---------------- zip ----------------
function unzip(buf) {
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('不是有效的 xlsx 文件');
  const n = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  const files = {};
  for (let k = 0; k < n; k++) {
    const method = buf.readUInt16LE(p + 10);
    const csize = buf.readUInt32LE(p + 20);
    const nlen = buf.readUInt16LE(p + 28), xlen = buf.readUInt16LE(p + 30), clen = buf.readUInt16LE(p + 32);
    const off = buf.readUInt32LE(p + 42);
    const name = buf.slice(p + 46, p + 46 + nlen).toString('utf8');
    p += 46 + nlen + xlen + clen;
    const lnlen = buf.readUInt16LE(off + 26), lxlen = buf.readUInt16LE(off + 28);
    const data = buf.slice(off + 30 + lnlen + lxlen, off + 30 + lnlen + lxlen + csize);
    files[name] = () => (method === 0 ? data : zlib.inflateRawSync(data)).toString('utf8');
  }
  return files;
}

// ---------------- xml（只处理 xlsx 里用到的简单结构） ----------------
const decode = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
  .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(+d)).replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
  .replace(/&amp;/g, '&');
const texts = (xml) => [...xml.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>|<t(?:\s[^>]*)?\/>/g)].map((m) => decode(m[1] || '')).join('');
const attr = (tag, name) => { const m = tag.match(new RegExp(`\\s${name}="([^"]*)"`)); return m ? decode(m[1]) : null; };

function colIndex(ref) {
  const letters = ref.match(/^[A-Z]+/)[0];
  let n = 0;
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

function readSheetRows(file, SHEET) {
  const files = unzip(fs.readFileSync(file));
  const wb = files['xl/workbook.xml']();
  const sheetTag = [...wb.matchAll(/<sheet\b[^>]*>/g)].map((m) => m[0]).find((t) => attr(t, 'name') === SHEET);
  if (!sheetTag) throw new Error(`找不到名为“${SHEET}”的工作表`);
  const rid = attr(sheetTag, 'r:id');
  const rels = files['xl/_rels/workbook.xml.rels']();
  const relTag = [...rels.matchAll(/<Relationship\b[^>]*>/g)].map((m) => m[0]).find((t) => attr(t, 'Id') === rid);
  let target = attr(relTag, 'Target');
  target = target.startsWith('/') ? target.slice(1) : 'xl/' + target;
  const shared = files['xl/sharedStrings.xml'] ? [...files['xl/sharedStrings.xml']().matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => texts(m[1])) : [];
  const xml = files[target]();
  const rows = [];
  for (const rm of xml.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)) {
    const row = [];
    for (const cm of rm[1].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const tag = '<c' + cm[1] + '>';
      const inner = cm[2] || '';
      const ref = attr(tag, 'r');
      const t = attr(tag, 't');
      let v = null;
      const vm = inner.match(/<v>([\s\S]*?)<\/v>/);
      if (t === 's') v = vm ? shared[+vm[1]] : '';
      else if (t === 'inlineStr') v = texts(inner);
      else if (t === 'str' || t === 'e') v = vm ? decode(vm[1]) : '';
      else if (t === 'b') v = vm ? vm[1] === '1' : false;
      else if (vm) v = Number(vm[1]);
      row[ref ? colIndex(ref) : row.length] = v;
    }
    rows.push(row);
  }
  return rows;
}

/** 卡片分在“经典卡”“基础卡”“FAF卡”三个工作表；旧表只有一个“卡片”工作表 */
function cardSheets(file, warnings) {
  const wb = unzip(fs.readFileSync(file))['xl/workbook.xml']();
  const names = [...wb.matchAll(/<sheet\b[^>]*>/g)].map((m) => attr(m[0], 'name'));
  const have = SHEET_CARDS.filter((n) => names.includes(n));
  if (!have.length && names.includes(SHEET_CARDS_OLD)) return [SHEET_CARDS_OLD];
  SHEET_CARDS.filter((n) => !have.includes(n)).forEach((n) => warnings.push(`找不到“${n}”工作表`));
  return have;
}

/**
 * 读卡片表。返回 { cards: [...], warnings: [...], file, mtime }
 * 每张卡：{ id, no, name, icon, cat, count, target, dur, react, brief, desc, note, row }
 */
function load(file = DEFAULT_FILE) {
  const warnings = [];
  const cards = [];
  const seen = new Set();
  for (const sheet of cardSheets(file, warnings)) {
    const rows = readSheetRows(file, sheet);
    const header = (rows[0] || []).map((h) => String(h == null ? '' : h).trim());
    const col = {};
    for (const [k, title] of Object.entries(COLS)) {
      col[k] = header.indexOf(title);
      if (col[k] < 0 && k === 'desc') col[k] = header.indexOf('功能（原文）');   // 旧表头
      if (col[k] < 0 && k !== 'note' && k !== 'icon' && k !== 'value') warnings.push(`“${sheet}”表头里找不到“${title}”列`);
    }
    const get = (r, k) => (col[k] >= 0 ? r[col[k]] : null);
    const str = (v) => (v == null ? '' : String(v).replace(/\r\n/g, '\n').trim());
    rows.slice(1).forEach((r, k) => {
      const line = k + 2, where = `“${sheet}”第 ${line} 行`;
      const name = str(get(r, 'name'));
      if (!name) return;   // 空行
      const id = str(get(r, 'id'));
      if (id && seen.has(id)) warnings.push(`${where}：代码ID“${id}”重复，这一行被忽略`);
      if (id && seen.has(id)) return;
      if (id) seen.add(id);
      const countRaw = get(r, 'count');
      let count = Number(countRaw);
      if (!Number.isFinite(count) || count < 0) { warnings.push(`${where}（${name}）：卡池数量“${str(countRaw)}”不是数字，按 0 处理`); count = 0; }
      const durRaw = get(r, 'dur');
      const forever = str(durRaw) === '无限';   // 小刀：持续时间无限
      let dur = durRaw == null || durRaw === '' || forever ? 0 : Number(durRaw);
      if (!Number.isFinite(dur) || dur < 0) { warnings.push(`${where}（${name}）：持续轮数“${str(durRaw)}”不是数字，按 0 处理`); dur = 0; }
      const tRaw = str(get(r, 'target'));
      const target = TARGET[tRaw] || TARGET[tRaw.replace(/（[^）]*）$/, '')] || null;   // 后面括号里的是补充说明，比如“场上飞机（停在抽卡格……）”
      if (tRaw && !target) warnings.push(`${where}（${name}）：目标“${tRaw}”不认识`);
      const cRaw = str(get(r, 'cat'));
      const cat = CAT[cRaw] || 'res';
      if (cRaw && !CAT[cRaw]) warnings.push(`${where}（${name}）：分类“${cRaw}”不认识，按“资源”显示`);
      cards.push({
        id: id || null,
        no: str(get(r, 'no')) || String(line - 1),
        name,
        icon: str(get(r, 'icon')) || '🂠',
        cat,
        count: Math.floor(count),
        target,
        value: get(r, 'value') == null || get(r, 'value') === '' ? null : Number(get(r, 'value')),
        dur: forever ? '无限' : Math.floor(dur),
        react: str(get(r, 'react')) === '是',
        brief: str(get(r, 'brief')),
        desc: str(get(r, 'desc')),
        note: str(get(r, 'note')),
        row: where,
      });
    });
  }
  return { cards, warnings, file: path.basename(file), mtime: fs.statSync(file).mtime.toISOString() };
}

/** 表和代码对照，返回一行行说明 */
function diff(file = DEFAULT_FILE) {
  const E = require('../js/engine.js');
  const { cards, warnings } = load(file);
  const out = warnings.map((w) => '表格问题：' + w);
  const FIELDS = { name: '名称', icon: '图标', cat: '分类', count: '卡池数量', target: '目标', value: '价值', dur: '持续轮数', react: '可被动使用', brief: '简略说明', desc: '功能', note: '补充说明' };
  const seen = new Set(), idless = [];
  const icons = [];   // [图标, 说明]：查重用
  for (const t of cards) {
    if (t.icon && t.icon !== '🂠') icons.push([t.icon, `卡“${t.name}”`]);
    // 代码ID 空着时按名称找
    const id = t.id || E.CARD_IDS.find((k) => E.CARDS[k].name === t.name);
    const c = id && E.CARDS[id];
    if (!c) { out.push(`新卡（${t.row}）：${t.name}${t.id ? '，代码ID ' + t.id : '，还没有代码ID'}`); continue; }
    if (!t.id) idless.push(`${t.name}=${id}`);
    seen.add(id);
    const changes = Object.keys(FIELDS).filter((k) => {
      if (k === 'icon' && t.icon === '🂠') return false;   // 表里没填图标
      if (k === 'value' && t.value === null) return false;
      const want = k === 'react' ? !!c.react : k === 'dur' ? (c.forever ? '无限' : c.dur || 0) : (c[k] == null ? '' : c[k]);
      return String(t[k]) !== String(want);
    }).map((k) => `  ${FIELDS[k]}：代码 ${JSON.stringify(k === 'dur' ? (c.dur || 0) : k === 'react' ? !!c.react : c[k])} → 表 ${JSON.stringify(t[k])}`);
    if (changes.length) out.push(`有改动：${t.name}（${t.id}）\n` + changes.join('\n'));
  }
  E.CARD_IDS.filter((id) => !seen.has(id)).forEach((id) => out.push(`表里没有：${E.CARDS[id].name}（${id}）`));
  if (idless.length) out.push(`代码ID 还没填（按名称对上了，可以照填）：${idless.join('，')}`);
  out.push(...traitDiff(file, E, icons));
  out.push(...dupIcons(icons));
  return out;
}
/** “特性”工作表和代码里的特性卡（E.TRAITS）对照：编号、名称、图标、功能、补充说明 */
function traitDiff(file, E, icons = []) {
  let rows;
  try { rows = readSheetRows(file, SHEET_TRAITS); } catch (e) { return [`表格问题：${e.message}`]; }
  const header = (rows[0] || []).map((h) => String(h == null ? '' : h).trim());
  const F = { no: '编号', name: '名称', id: '代码ID', icon: '图标', desc: '功能', note: '补充说明' };
  const col = Object.fromEntries(Object.entries(F).map(([k, h]) => [k, header.indexOf(h)]));
  const out = Object.entries(col).filter(([, i]) => i < 0).map(([k]) => `表格问题：“特性”表头里找不到“${F[k]}”列`);
  if (out.length) return out;
  const str = (v) => (v == null ? '' : String(v).replace(/\r\n/g, '\n').trim());
  const seen = new Set();
  rows.slice(1).forEach((r, k) => {
    const name = str(r[col.name]);
    if (!name) return;
    if (str(r[col.icon])) icons.push([str(r[col.icon]), `特性“${name}”`]);
    const id = str(r[col.id]) || E.TRAIT_IDS.find((x) => E.TRAITS[x].name === name);
    const c = id && E.TRAITS[id];
    if (!c) { out.push(`新特性（“特性”第 ${k + 2} 行）：${name}`); return; }
    seen.add(id);
    const ch = Object.keys(F).filter((f) => f !== 'id' && str(r[col[f]]) !== String(c[f] == null ? '' : c[f]))
      .map((f) => `  ${F[f]}：代码 ${JSON.stringify(c[f])} → 表 ${JSON.stringify(str(r[col[f]]))}`);
    if (ch.length) out.push(`特性有改动：${name}（${id}）\n` + ch.join('\n'));
  });
  E.TRAIT_IDS.filter((id) => !seen.has(id)).forEach((id) => out.push(`“特性”表里没有：${E.TRAITS[id].name}（${id}）`));
  return out;
}

/** 图标查重：卡片、特性卡的图标都不能一样（不看表情后面的变体符号 FE0F） */
function dupIcons(icons) {
  const by = new Map();
  for (const [icon, who] of icons) { const k = icon.replace(/\uFE0F/g, ''); if (!by.has(k)) by.set(k, [icon, []]); by.get(k)[1].push(who); }
  return [...by.values()].filter(([, l]) => l.length > 1).map(([icon, l]) => `图标重复：${icon} 同时用在 ${l.join('、')}，每张卡、每个特性的图标都要不一样`);
}

if (require.main === module) {
  const out = diff(process.argv[2]);
  console.log(out.length ? out.join('\n') : '表和代码一致。');
}

module.exports = { load, diff, dupIcons, DEFAULT_FILE };
