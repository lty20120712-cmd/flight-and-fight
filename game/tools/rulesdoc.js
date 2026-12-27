/*
 * 规则说明.docx（项目根目录）和游戏里的“规则说明”（index.html 的中文部分）互相同步。
 * 游戏本身不读这个文档：改完文档要运行 import，把内容写进 index.html。
 *
 *   node game/tools/rulesdoc.js           对照文档和游戏，列出不一样的段落
 *   node game/tools/rulesdoc.js import    用文档的内容替换游戏里的中文规则说明
 *   node game/tools/rulesdoc.js export    用游戏里的内容重新生成文档（会覆盖文档，先备份成 .bak.docx）
 *
 * 文档的格式约定（Word 里直接用这些样式就行）：
 *   标题 1        → 一节（目录按标题 1 自动生成）
 *   项目符号列表   → 一条规则；编号列表 → 按顺序的步骤
 *   “规则说明”样式 → 灰色小字说明；第一个标题 1 前面的普通段落是开头的介绍
 *   加粗          → 加粗；Shift+回车的换行 → 换行
 *   写着“这里自动列出全部特性”的段落 → 特性列表（内容在卡片表的“特性”工作表里改）
 *   “文档提示”样式的段落（最上面那段提示）不进游戏
 * 其他格式（颜色、字号、表格、图片）不会进游戏。英文版不在文档里，另外改 index.html 的 lang-en 部分。
 */
'use strict';
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const ROOT = path.join(__dirname, '..', '..');
const DOC = path.join(ROOT, '规则说明.docx');
const HTML = path.join(__dirname, '..', 'index.html');
const TRAITS_MARK = '这里自动列出全部特性';
const TRAITS_TEXT = `〔${TRAITS_MARK}：每个特性的图标、名称、说明，内容在卡片表的“特性”工作表里改〕`;
const HELP_TEXT = '这份文档和游戏里的“规则说明”同步。改完保存，告诉 Claude 同步（或运行 node game/tools/rulesdoc.js import）。用“标题 1”分节，项目符号列表写一条规则，编号列表写按顺序的步骤，灰色小字用“规则说明”样式；颜色、字号、表格、图片不会进游戏。英文版由 Claude 照着改。这段提示不会进游戏。';

// ---------------- 小工具 ----------------
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const unesc = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
  .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(+d)).replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
  .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&');
/** 一段文字 = [{ text, b }]，text 里的 \n 是换行；合并相邻同格式的片段，去掉首尾空白 */
function tidy(runs) {
  const out = [];
  for (const r of runs) {
    const text = r.text.replace(/[ \t ]+/g, ' ');
    if (!text) continue;
    const last = out[out.length - 1];
    if (last && last.b === !!r.b) last.text += text; else out.push({ text, b: !!r.b });
  }
  if (out.length) { out[0].text = out[0].text.replace(/^[ \n]+/, ''); out[out.length - 1].text = out[out.length - 1].text.replace(/[ \n]+$/, ''); }
  return out.filter((r) => r.text);
}
const plain = (runs) => runs.map((r) => r.text).join('');

// ---------------- 模型 ----------------
// blocks: { t: 'intro' | 'h' | 'note' | 'ul' | 'ol' | 'traits', runs?, items? }

// ---------- HTML → 模型 ----------
function zhRange(html) {
  const m = html.indexOf('id="modal-rules"');
  const a = html.indexOf('<div class="lang-zh">', m);
  const b = html.indexOf('<div class="lang-en">', a);
  if (m < 0 || a < 0 || b < 0) throw new Error('index.html 里找不到规则说明的中文部分');
  return [a, b];
}
function inlineRuns(h) {
  const runs = [];
  let b = false;
  for (const m of h.matchAll(/<(\/?)(b|strong)>|<br\s*\/?>|<[^>]+>|[^<]+/g)) {
    const s = m[0];
    if (m[2]) { b = !m[1]; continue; }
    if (/^<br/.test(s)) { runs.push({ text: '\n', b }); continue; }
    if (s.startsWith('<')) continue;
    runs.push({ text: unesc(s.replace(/\s*\n\s*/g, ' ')), b });
  }
  return tidy(runs);
}
function htmlModel(html) {
  const [a, b] = zhRange(html);
  const part = html.slice(a, b);
  const blocks = [];
  const re = /<p class="rules-(intro|note)">([\s\S]*?)<\/p>|<h3[^>]*>([\s\S]*?)<\/h3>|<ul id="rules-traits-zh"[^>]*><\/ul>|<(ul|ol) class="rules">([\s\S]*?)<\/\4>/g;
  for (const m of part.matchAll(re)) {
    if (m[1]) blocks.push({ t: m[1], runs: inlineRuns(m[2]) });
    else if (m[3] !== undefined) blocks.push({ t: 'h', runs: inlineRuns(m[3]).map((r) => ({ text: r.text.replace(/\n/g, ' '), b: false })) });
    else if (m[4]) blocks.push({ t: m[4], items: [...m[5].matchAll(/<li>([\s\S]*?)<\/li>/g)].map((x) => inlineRuns(x[1])) });
    else blocks.push({ t: 'traits' });
  }
  return blocks;
}

// ---------- 模型 → HTML ----------
const runsHtml = (runs) => runs.map((r) => { const t = esc(r.text).replace(/\n/g, '<br>'); return r.b ? `<b>${t}</b>` : t; }).join('');
function modelHtml(blocks) {
  const I = '      ';
  const heads = blocks.filter((x) => x.t === 'h');
  const lines = [`${I}<div class="lang-zh">`];
  let k = 0;
  const toc = heads.map((x, i) => `<a href="#rz-s${i + 1}">${esc(plain(x.runs))}</a>`).join('');
  let tocDone = false;
  const putToc = () => { if (!tocDone && heads.length) lines.push(`${I}<nav class="rules-toc">`, `${I}  ${toc}`, `${I}</nav>`); tocDone = true; };
  for (const x of blocks) {
    if (x.t !== 'intro') putToc();
    if (x.t === 'intro') lines.push(`${I}<p class="rules-intro">${runsHtml(x.runs)}</p>`);
    else if (x.t === 'note') lines.push(`${I}<p class="rules-note">${runsHtml(x.runs)}</p>`);
    else if (x.t === 'h') { k++; lines.push('', `${I}<h3 id="rz-s${k}">${esc(plain(x.runs))}</h3>`); }
    else if (x.t === 'traits') lines.push(`${I}<ul id="rules-traits-zh" class="rules trait-rules"></ul>`);
    else lines.push(`${I}<${x.t} class="rules">`, ...x.items.map((it) => `${I}  <li>${runsHtml(it)}</li>`), `${I}</${x.t}>`);
  }
  putToc();
  lines.push(`${I}</div>`, '');
  return lines.join('\n') + I;
}

// ---------------- docx 读取 ----------------
function unzip(buf) {
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error('不是有效的 docx 文件');
  const n = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  const files = {};
  for (let k = 0; k < n; k++) {
    const method = buf.readUInt16LE(p + 10), csize = buf.readUInt32LE(p + 20);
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
const attr = (tag, name) => { const m = tag.match(new RegExp(`\\s${name}="([^"]*)"`)); return m ? unesc(m[1]) : null; };
const onOff = (xml, tag) => { const m = xml.match(new RegExp(`<w:${tag}(\\s[^>]*)?/>`)); return !!m && !/w:val="(0|false|none)"/.test(m[0]); };

function docModel(file) {
  const z = unzip(fs.readFileSync(file));
  const doc = z['word/document.xml']();
  const stylesXml = z['word/styles.xml'] ? z['word/styles.xml']() : '';
  const numXml = z['word/numbering.xml'] ? z['word/numbering.xml']() : '';
  // 样式：id → { name, outline, numId, basedOn }
  const styles = {};
  for (const m of stylesXml.matchAll(/<w:style\b([^>]*)>([\s\S]*?)<\/w:style>/g)) {
    const id = attr(m[1], 'w:styleId');
    const name = (m[2].match(/<w:name w:val="([^"]*)"/) || [])[1] || '';
    const outline = (m[2].match(/<w:outlineLvl w:val="(\d+)"/) || [])[1];
    const numId = (m[2].match(/<w:numId w:val="(\d+)"/) || [])[1];
    const basedOn = (m[2].match(/<w:basedOn w:val="([^"]*)"/) || [])[1];
    styles[id] = { name: name.toLowerCase(), outline: outline === undefined ? null : +outline, numId: numId || null, basedOn };
  }
  const styleOf = (id) => { for (let s = styles[id], i = 0; s && i < 10; s = styles[s.basedOn], i++) if (s.outline !== null || /heading|title|标题|规则说明|文档提示/.test(s.name)) return s; return styles[id] || { name: '' }; };
  // 编号：numId → 'ul' | 'ol'
  const abstractFmt = {};
  for (const m of numXml.matchAll(/<w:abstractNum\b[^>]*w:abstractNumId="(\d+)"[^>]*>([\s\S]*?)<\/w:abstractNum>/g)) {
    const lvl0 = m[2].match(/<w:lvl\b[^>]*w:ilvl="0"[^>]*>([\s\S]*?)<\/w:lvl>/);
    const fmt = lvl0 && (lvl0[1].match(/<w:numFmt w:val="([^"]*)"/) || [])[1];
    abstractFmt[m[1]] = fmt === 'bullet' || fmt === 'none' ? 'ul' : 'ol';
  }
  const numKind = {};
  for (const m of numXml.matchAll(/<w:num\b[^>]*w:numId="(\d+)"[^>]*>([\s\S]*?)<\/w:num>/g)) {
    const ab = (m[2].match(/<w:abstractNumId w:val="(\d+)"/) || [])[1];
    numKind[m[1]] = abstractFmt[ab] || 'ul';
  }
  const body = doc.slice(doc.indexOf('<w:body'));
  const blocks = [];
  let lastNum = null;
  for (const pm of body.matchAll(/<w:p\b[^>]*?(?:\/>|>([\s\S]*?)<\/w:p>)/g)) {
    const p = pm[1] || '';
    const pPr = (p.match(/<w:pPr>([\s\S]*?)<\/w:pPr>/) || [])[1] || '';
    const sid = (pPr.match(/<w:pStyle w:val="([^"]*)"/) || [])[1];
    const st = sid ? styleOf(sid) : { name: '' };
    let numId = (pPr.match(/<w:numId w:val="(\d+)"/) || [])[1] || (sid && styles[sid] && styles[sid].numId) || null;
    if (numId === '0') numId = null;
    // 文字：去掉删除的修订、域代码
    const clean = p.replace(/<w:pPr>[\s\S]*?<\/w:pPr>/, '').replace(/<w:del\b[\s\S]*?<\/w:del>/g, '').replace(/<w:instrText\b[\s\S]*?<\/w:instrText>/g, '');
    const runs = [];
    for (const rm of clean.matchAll(/<w:r\b[^>]*>([\s\S]*?)<\/w:r>/g)) {
      const rPr = (rm[1].match(/<w:rPr>([\s\S]*?)<\/w:rPr>/) || [])[1] || '';
      const b = onOff(rPr, 'b');
      for (const tm of rm[1].matchAll(/<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>|<w:t(?:\s[^>]*)?\/>|<w:(br|cr)\b[^>]*\/>|<w:tab\/>/g)) {
        if (tm[2]) runs.push({ text: '\n', b });
        else if (tm[0] === '<w:tab/>') runs.push({ text: ' ', b });
        else runs.push({ text: unesc(tm[1] || ''), b });
      }
    }
    const r = tidy(runs);
    const text = plain(r);
    if (/文档提示/.test(st.name) || st.name === 'title' || st.name === '标题') { lastNum = null; continue; }
    if (!text) { continue; }
    if (text.includes(TRAITS_MARK)) { blocks.push({ t: 'traits' }); lastNum = null; continue; }
    if (st.outline === 0 || /^heading 1$|^标题 1$/.test(st.name)) { blocks.push({ t: 'h', runs: [{ text: text.replace(/\n/g, ' '), b: false }] }); lastNum = null; continue; }
    if (numId) {
      const kind = numKind[numId] || 'ul';
      const last = blocks[blocks.length - 1];
      if (last && last.t === kind && lastNum === numId) last.items.push(r);
      else blocks.push({ t: kind, items: [r] });
      lastNum = numId;
      continue;
    }
    lastNum = null;
    const hasHead = blocks.some((x) => x.t === 'h');
    blocks.push({ t: /规则说明/.test(st.name) ? 'note' : hasHead ? 'note' : 'intro', runs: r });
  }
  return blocks;
}

// ---------------- docx 生成 ----------------
const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
const xt = (s) => esc(s).replace(/"/g, '&quot;');
function runXml(runs, extra = '') {
  const out = [];
  for (const r of runs) {
    const pr = (r.b ? '<w:b/><w:bCs/>' : '') + extra;
    r.text.split('\n').forEach((piece, i) => {
      if (i) out.push(`<w:r>${pr ? `<w:rPr>${pr}</w:rPr>` : ''}<w:br/></w:r>`);
      if (piece) out.push(`<w:r>${pr ? `<w:rPr>${pr}</w:rPr>` : ''}<w:t xml:space="preserve">${xt(piece)}</w:t></w:r>`);
    });
  }
  return out.join('');
}
const para = (style, runs, numId) => `<w:p><w:pPr>${style ? `<w:pStyle w:val="${style}"/>` : ''}${numId ? `<w:numPr><w:ilvl w:val="0"/><w:numId w:val="${numId}"/></w:numPr>` : ''}</w:pPr>${runXml(runs)}</w:p>`;

function buildDocx(blocks) {
  const ps = [para('Title', [{ text: '飞行棋 · 卡片版 规则说明', b: false }]), para('DocHelp', [{ text: HELP_TEXT, b: false }])];
  let nextNum = 2;   // 1 = 项目符号；编号列表每组单独一个 numId（从 1 重新数）
  const olNums = [];
  for (const x of blocks) {
    if (x.t === 'intro') ps.push(para(null, x.runs));
    else if (x.t === 'note') ps.push(para('RulesNote', x.runs));
    else if (x.t === 'h') ps.push(para('Heading1', x.runs));
    else if (x.t === 'traits') ps.push(para('RulesNote', [{ text: TRAITS_TEXT, b: false }]));
    else if (x.t === 'ul') x.items.forEach((it) => ps.push(para('ListParagraph', it, 1)));
    else { const id = nextNum++; olNums.push(id); x.items.forEach((it) => ps.push(para('ListParagraph', it, id))); }
  }
  const document = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document ${W}><w:body>${ps.join('')}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1247" w:right="1247" w:bottom="1247" w:left="1247" w:header="720" w:footer="720" w:gutter="0"/></w:sectPr></w:body></w:document>`;
  const font = '<w:rFonts w:ascii="Microsoft YaHei" w:eastAsia="Microsoft YaHei" w:hAnsi="Microsoft YaHei" w:cs="Microsoft YaHei"/>';
  const styles = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles ${W}>
<w:docDefaults><w:rPrDefault><w:rPr>${font}<w:sz w:val="22"/><w:szCs w:val="22"/><w:lang w:val="zh-CN" w:eastAsia="zh-CN"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="80" w:line="300" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>
<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>
<w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:before="0" w:after="200"/></w:pPr><w:rPr>${font}<w:b/><w:bCs/><w:sz w:val="40"/><w:szCs w:val="40"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:next w:val="ListParagraph"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:before="320" w:after="120"/><w:outlineLvl w:val="0"/></w:pPr><w:rPr>${font}<w:b/><w:bCs/><w:color w:val="1F3864"/><w:sz w:val="30"/><w:szCs w:val="30"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="ListParagraph"><w:name w:val="List Paragraph"/><w:basedOn w:val="Normal"/><w:qFormat/><w:pPr><w:ind w:left="420" w:hanging="300"/></w:pPr></w:style>
<w:style w:type="paragraph" w:customStyle="1" w:styleId="RulesNote"><w:name w:val="规则说明"/><w:basedOn w:val="Normal"/><w:qFormat/><w:rPr><w:color w:val="6A7385"/><w:sz w:val="20"/><w:szCs w:val="20"/></w:rPr></w:style>
<w:style w:type="paragraph" w:customStyle="1" w:styleId="DocHelp"><w:name w:val="文档提示"/><w:basedOn w:val="Normal"/><w:qFormat/><w:pPr><w:pBdr><w:top w:val="single" w:sz="4" w:space="4" w:color="C9A227"/><w:left w:val="single" w:sz="4" w:space="4" w:color="C9A227"/><w:bottom w:val="single" w:sz="4" w:space="4" w:color="C9A227"/><w:right w:val="single" w:sz="4" w:space="4" w:color="C9A227"/></w:pBdr><w:shd w:val="clear" w:color="auto" w:fill="FFF8E1"/><w:spacing w:after="240"/></w:pPr><w:rPr><w:color w:val="7A5C00"/><w:sz w:val="20"/><w:szCs w:val="20"/></w:rPr></w:style>
</w:styles>`;
  const lvl = (fmt, text) => `<w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="${fmt}"/><w:lvlText w:val="${text}"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="420" w:hanging="300"/></w:pPr>${fmt === 'bullet' ? '<w:rPr><w:rFonts w:ascii="Symbol" w:hAnsi="Symbol" w:hint="default"/></w:rPr>' : ''}</w:lvl>`;
  const numbering = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:numbering ${W}><w:abstractNum w:abstractNumId="0"><w:multiLevelType w:val="singleLevel"/>${lvl('bullet', '')}</w:abstractNum><w:abstractNum w:abstractNumId="1"><w:multiLevelType w:val="singleLevel"/>${lvl('decimal', '%1.')}</w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num>${olNums.map((id) => `<w:num w:numId="${id}"><w:abstractNumId w:val="1"/><w:lvlOverride w:ilvl="0"><w:startOverride w:val="1"/></w:lvlOverride></w:num>`).join('')}</w:numbering>`;
  const files = {
    '[Content_Types].xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/></Types>`,
    '_rels/.rels': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`,
    'word/_rels/document.xml.rels': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/numbering" Target="numbering.xml"/></Relationships>`,
    'word/document.xml': document,
    'word/styles.xml': styles,
    'word/numbering.xml': numbering,
  };
  return zip(files);
}
function zip(files) {
  const locals = [], centrals = [];
  let off = 0;
  for (const [name, text] of Object.entries(files)) {
    const data = Buffer.from(text, 'utf8');
    const comp = zlib.deflateRawSync(data, { level: 9 });
    const crc = zlib.crc32(data) >>> 0;
    const nb = Buffer.from(name, 'utf8');
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(0x0800, 6); lh.writeUInt16LE(8, 8);
    lh.writeUInt16LE(0, 10); lh.writeUInt16LE(0x21, 12); lh.writeUInt32LE(crc, 14); lh.writeUInt32LE(comp.length, 18); lh.writeUInt32LE(data.length, 22);
    lh.writeUInt16LE(nb.length, 26); lh.writeUInt16LE(0, 28);
    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(0x0800, 8); ch.writeUInt16LE(8, 10);
    ch.writeUInt16LE(0, 12); ch.writeUInt16LE(0x21, 14); ch.writeUInt32LE(crc, 16); ch.writeUInt32LE(comp.length, 20); ch.writeUInt32LE(data.length, 24);
    ch.writeUInt16LE(nb.length, 28); ch.writeUInt32LE(off, 42);
    locals.push(lh, nb, comp); centrals.push(ch, nb);
    off += 30 + nb.length + comp.length;
  }
  const cd = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(Object.keys(files).length, 8); end.writeUInt16LE(Object.keys(files).length, 10);
  end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(off, 16);
  return Buffer.concat([...locals, cd, end]);
}

// ---------------- 对照 ----------------
function lineList(blocks) {
  const out = [];
  for (const x of blocks) {
    if (x.t === 'ul' || x.t === 'ol') x.items.forEach((it) => out.push(`${x.t === 'ol' ? '编号' : '条目'}｜${runsHtml(it)}`));
    else if (x.t === 'traits') out.push('特性列表');
    else out.push(`${{ intro: '介绍', note: '说明', h: '标题' }[x.t]}｜${runsHtml(x.runs)}`);
  }
  return out;
}
function diff(a, b) {
  // 简单的最长公共子序列，列出删掉（−游戏）和新增（+文档）的行
  const n = a.length, m = b.length, L = Array.from({ length: n + 1 }, () => new Int32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i][j] = a[i] === b[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  const out = [];
  let i = 0, j = 0;
  while (i < n || j < m) {
    if (i < n && j < m && a[i] === b[j]) { i++; j++; }
    else if (j < m && (i === n || L[i][j + 1] >= L[i + 1][j])) out.push('+ 文档：' + b[j++]);
    else out.push('− 游戏：' + a[i++]);
  }
  return out;
}

// ---------------- 命令 ----------------
function main() {
const cmd = process.argv[2] || 'check';
const html = fs.readFileSync(HTML, 'utf8');
if (cmd === 'export') {
  if (fs.existsSync(DOC)) fs.copyFileSync(DOC, DOC.replace(/\.docx$/, '.bak.docx'));
  fs.writeFileSync(DOC, buildDocx(htmlModel(html)));
  console.log('已生成 ' + path.relative(process.cwd(), DOC));
} else if (cmd === 'import' || cmd === 'check') {
  if (!fs.existsSync(DOC)) { console.log('找不到 规则说明.docx，先运行 node game/tools/rulesdoc.js export'); process.exit(1); }
  const d = docModel(DOC);
  const lines = diff(lineList(htmlModel(html)), lineList(d));
  if (!d.some((x) => x.t === 'traits')) lines.push('（提示：文档里没有“' + TRAITS_MARK + '”那一段，导入后游戏里就不显示特性列表）');
  if (cmd === 'check') {
    console.log(lines.length ? lines.join('\n') : '文档和游戏一致。');
  } else {
    if (!lines.length) { console.log('文档和游戏一致，不用导入。'); process.exit(0); }
    const [a, b] = zhRange(html);
    fs.writeFileSync(HTML, html.slice(0, a) + modelHtml(d) + html.slice(b));
    console.log(lines.join('\n'));
    console.log(`\n已把文档写进 index.html 的中文规则说明（${lines.length} 处不同）。英文版（lang-en）要照着另外改。`);
  }
} else {
  console.log('用法：node game/tools/rulesdoc.js [check | import | export]');
  process.exit(1);
}
}
if (require.main === module) main();
module.exports = { htmlModel, docModel, modelHtml, buildDocx, zip };
