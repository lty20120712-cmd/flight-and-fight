// 卡片表.xlsx 打开报错时用：把内容（值、公式、样式、列宽、行高、冻结、筛选、合并）搬进一份结构干净的新 xlsx
//   node game/tools/cleansheet.js 卡片表.xlsx 新文件.xlsx
'use strict';
const fs = require('fs'), zlib = require('zlib');
const { zip } = require('./rulesdoc.js');

function unzip(buf) {
  let e = -1;
  for (let i = buf.length - 22; i >= 0; i--) if (buf.readUInt32LE(i) === 0x06054b50) { e = i; break; }
  const n = buf.readUInt16LE(e + 10); let p = buf.readUInt32LE(e + 16); const f = {};
  for (let k = 0; k < n; k++) {
    const m = buf.readUInt16LE(p + 10), cs = buf.readUInt32LE(p + 20), nl = buf.readUInt16LE(p + 28), xl = buf.readUInt16LE(p + 30), cl = buf.readUInt16LE(p + 32), off = buf.readUInt32LE(p + 42);
    const name = buf.slice(p + 46, p + 46 + nl).toString(); p += 46 + nl + xl + cl;
    const d = buf.slice(off + 30 + buf.readUInt16LE(off + 26) + buf.readUInt16LE(off + 28)).slice(0, cs);
    f[name] = (m === 0 ? d : zlib.inflateRawSync(d)).toString('utf8');
  }
  return f;
}
const dec = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
  .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(+d)).replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16))).replace(/&amp;/g, '&');
const enc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const at = (tag, n) => { const m = tag.match(new RegExp(`\\s${n}="([^"]*)"`)); return m ? m[1] : null; };


/** 读 src；transform(model) 可以先改内容；给了 out 就写成新文件。返回 model */
function build(src, out, transform) {
  const F = unzip(fs.readFileSync(src));
  const sst = [...F['xl/sharedStrings.xml'].matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => [...m[1].matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map((t) => dec(t[1])).join(''));
  const rels = Object.fromEntries([...F['xl/_rels/workbook.xml.rels'].matchAll(/<Relationship [^>]*>/g)].map((m) => [at(m[0], 'Id'), at(m[0], 'Target')]));
  const sheets = [...F['xl/workbook.xml'].matchAll(/<sheet [^>]*>/g)].map((m) => ({ name: dec(at(m[0], 'name')), file: 'xl/' + rels[at(m[0], 'r:id')].replace(/^\/?xl\//, '') }));

  // 读出每张表
  const model = sheets.map((s) => {
    const x = F[s.file];
    const cols = [...x.matchAll(/<col [^>]*>/g)].map((m) => ({ min: at(m[0], 'min'), max: at(m[0], 'max'), width: at(m[0], 'width') }));
    const rows = [...x.matchAll(/<row ([^>]*[^\/>])\s*(?:\/>|>([\s\S]*?)<\/row>)/g)].map((m) => ({
      r: at(' ' + m[1], 'r'), ht: /customHeight="1"/.test(m[1]) ? at(' ' + m[1], 'ht') : null,
      cells: [...(m[2] || '').matchAll(/<c ([^>]*[^\/>])\s*(?:\/>|>([\s\S]*?)<\/c>)/g)].map((c) => {
        const a = ' ' + c[1], body = c[2] || '', t = at(a, 't');
        const f = body.match(/<f(?:\s[^>]*)?>([\s\S]*?)<\/f>/), v = body.match(/<v>([\s\S]*?)<\/v>/), is = body.match(/<is>([\s\S]*?)<\/is>/);
        let val = null, kind = 'n';
        if (f) { kind = 'f'; val = dec(f[1]); }
        else if (t === 's') { kind = 's'; val = sst[+v[1]]; }
        else if (t === 'inlineStr') { kind = 's'; val = [...is[1].matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map((q) => dec(q[1])).join(''); }
        else if (t === 'str') { kind = 's'; val = v ? dec(v[1]) : ''; }
        else if (t === 'b') { kind = 'b'; val = v[1]; }
        else if (v) val = v[1];
        return { ref: at(a, 'r'), s: at(a, 's') || '0', kind, val };
      }),
    }));
    const pane = x.match(/<pane [^>]*>/), filter = x.match(/<autoFilter ref="([^"]+)"/);
    return { name: s.name, cols, rows, ySplit: pane && at(pane[0], 'ySplit'), filter: filter && filter[1],
      merges: [...x.matchAll(/<mergeCell ref="([^"]+)"/g)].map((m) => m[1]), dim: (x.match(/<dimension ref="([^"]+)"/) || [])[1] };
  });
  if (transform) transform(model);

  // 写新文件
  const strings = [], sidx = new Map();
  const si = (s) => { if (!sidx.has(s)) { sidx.set(s, strings.length); strings.push(s); } return sidx.get(s); };
  let total = 0;
  const NS = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
  const sheetXml = model.map((m, i) => {
    const cells = m.rows.map((r) => {
      const cs = r.cells.filter((c) => c.val !== null || c.s !== '0').map((c) => {
        const s = c.s !== '0' ? ` s="${c.s}"` : '';
        if (c.val === null) return `<c r="${c.ref}"${s}/>`;
        if (c.kind === 's') { total++; return `<c r="${c.ref}"${s} t="s"><v>${si(c.val)}</v></c>`; }
        if (c.kind === 'f') return `<c r="${c.ref}"${s}><f>${enc(c.val)}</f></c>`;
        if (c.kind === 'b') return `<c r="${c.ref}"${s} t="b"><v>${c.val}</v></c>`;
        return `<c r="${c.ref}"${s}><v>${c.val}</v></c>`;
      }).join('');
      return `<row r="${r.r}"${r.ht ? ` ht="${r.ht}" customHeight="1"` : ''}>${cs}</row>`;
    }).join('');
    const view = `<sheetViews><sheetView${i === 0 ? ' tabSelected="1"' : ''} workbookViewId="0">` +
      (m.ySplit ? `<pane ySplit="${m.ySplit}" topLeftCell="A${+m.ySplit + 1}" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft" activeCell="A${+m.ySplit + 1}" sqref="A${+m.ySplit + 1}"/>` : '') + '</sheetView></sheetViews>';
    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<worksheet ${NS}>` +
      (m.dim ? `<dimension ref="${m.dim}"/>` : '') + view + '<sheetFormatPr defaultRowHeight="15"/>' +
      (m.cols.length ? '<cols>' + m.cols.map((c) => `<col min="${c.min}" max="${c.max}" width="${c.width}" customWidth="1"/>`).join('') + '</cols>' : '') +
      `<sheetData>${cells}</sheetData>` + (m.filter ? `<autoFilter ref="${m.filter}"/>` : '') +
      (m.merges.length ? `<mergeCells count="${m.merges.length}">` + m.merges.map((r) => `<mergeCell ref="${r}"/>`).join('') + '</mergeCells>' : '') +
      '<pageMargins left="0.5" right="0.5" top="0.75" bottom="0.75" header="0.3" footer="0.3"/></worksheet>';
  });

  // 样式：保留字体、填充、边框、单元格格式，去掉扩展部分
  const st = F['xl/styles.xml'];
  const part = (tag) => st.match(new RegExp(`<${tag}[ >][\\s\\S]*?</${tag}>`))[0];
  const styles = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
    part('fonts').replace(/ x14ac:knownFonts="1"/, '') + part('fills') + part('borders') + part('cellStyleXfs') + part('cellXfs') +
    '<cellStyles count="1"><cellStyle name="常规" xfId="0" builtinId="0"/></cellStyles><dxfs count="0"/><tableStyles count="0" defaultTableStyle="TableStyleMedium2" defaultPivotStyle="PivotStyleLight16"/></styleSheet>';

  const abs = (ref) => ref.replace(/([A-Z]+)(\d+)/g, (_, c, r) => `$${c}$${r}`);
  const filters = model.map((m, i) => (m.filter ? `<definedName name="_xlnm._FilterDatabase" localSheetId="${i}" hidden="1">${enc(m.name)}!${abs(m.filter)}</definedName>` : '')).join('');
  const workbook = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<workbook ${NS}><workbookPr/><bookViews><workbookView activeTab="0"/></bookViews><sheets>` +
    model.map((m, i) => `<sheet name="${enc(m.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('') + '</sheets>' +
    (filters ? `<definedNames>${filters}</definedNames>` : '') +
    '<calcPr calcId="191029" fullCalcOnLoad="1"/></workbook>';

  const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const files = {
    '[Content_Types].xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>` +
      model.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('') +
      `<Override PartName="/xl/theme/theme1.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/><Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/><Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/></Types>`,
    '_rels/.rels': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${R}/officeDocument" Target="xl/workbook.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/><Relationship Id="rId3" Type="${R}/extended-properties" Target="docProps/app.xml"/></Relationships>`,
    'docProps/core.xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>飞行棋卡片表</dc:title><dcterms:created xsi:type="dcterms:W3CDTF">${new Date().toISOString().replace(/\.\d+Z/, 'Z')}</dcterms:created></cp:coreProperties>`,
    'docProps/app.xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Application>Microsoft Excel</Application></Properties>`,
    'xl/workbook.xml': workbook,
    'xl/_rels/workbook.xml.rels': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
      model.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${R}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('') +
      `<Relationship Id="rId${model.length + 1}" Type="${R}/theme" Target="theme/theme1.xml"/><Relationship Id="rId${model.length + 2}" Type="${R}/styles" Target="styles.xml"/><Relationship Id="rId${model.length + 3}" Type="${R}/sharedStrings" Target="sharedStrings.xml"/></Relationships>`,
    'xl/theme/theme1.xml': F['xl/theme/theme1.xml'],
    'xl/styles.xml': styles,
    'xl/sharedStrings.xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="${total}" uniqueCount="${strings.length}">` +
      strings.map((s) => `<si><t${/^\s|\s$|\n/.test(s) ? ' xml:space="preserve"' : ''}>${enc(s)}</t></si>`).join('') + '</sst>',
  };
  model.forEach((_, i) => { files[`xl/worksheets/sheet${i + 1}.xml`] = sheetXml[i]; });
  if (out) fs.writeFileSync(out, zip(files));
  return model;
}

module.exports = { build };

if (require.main === module) {
  const [src, out] = process.argv.slice(2);
  if (!src || !out) { console.log('用法：node game/tools/cleansheet.js 原文件.xlsx 新文件.xlsx'); process.exit(1); }
  const model = build(src, out);
  console.log('写好', out, model.map((m) => `${m.name}:${m.rows.length}行`).join(' '));
}
