/*
 * 把 game/card-art/ 里的卡面原图做成游戏用的小图：game/img/cards/<编号>.jpg（7:9，560×720）。
 * 原图每张 2～3 MB，卡片一览一次要几十张，直接用太慢；小图每张约 100 KB。
 *
 *   node game/tools/cardart.js          只处理新加或换过的图
 *   node game/tools/cardart.js all      全部重做
 *
 * 选图规则和服务器一样：文件名以卡片编号开头（4.png、B1-xxx.webp），以 _ 开头的不用，
 * 同一个编号有几张时用最新改过的那张。原图删掉了，小图默认留着；加 --prune 才删。
 * 做好的小图记在 img/cards/index.json（编号 → 原图文件名和大小），服务器靠它判断小图是不是最新的。
 * 缩图用 Windows 自带的 System.Drawing（PowerShell），别的系统上跑不了，服务器会直接用原图。
 */
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const GAME = path.join(__dirname, '..');
const SRC_DIR = path.join(GAME, 'card-art');
const OUT_DIR = path.join(GAME, 'img', 'cards');
const MANIFEST = path.join(OUT_DIR, 'index.json');
const ART_RE = /^([A-Za-z]?\d+)(?:[ _\-－—（(].*)?\.(png|jpe?g|webp)$/i;
const W = 560, H = 720, QUALITY = 88;

/** 每个编号选用的原图：{ 编号: { file, size, t } } */
function pickSources() {
  const out = {};
  for (const name of fs.readdirSync(SRC_DIR)) {
    const m = name.match(ART_RE);
    if (!m || name.startsWith('_')) continue;
    const st = fs.statSync(path.join(SRC_DIR, name));
    const no = m[1].toUpperCase();
    if (!out[no] || out[no].t < st.mtimeMs) out[no] = { file: name, size: st.size, t: st.mtimeMs };
  }
  return out;
}

function readManifest() {
  try { return JSON.parse(fs.readFileSync(MANIFEST, 'utf8')); } catch (e) { return {}; }
}

/** 用 PowerShell 一次缩好一批：居中裁成 7:9，再缩到 W×H，存成 JPEG */
function resize(jobs) {
  const list = path.join(OUT_DIR, '_jobs.txt');
  fs.writeFileSync(list, jobs.map((j) => `${j.src}\t${j.dst}`).join('\n'), 'utf8');
  const ps = `
Add-Type -AssemblyName System.Drawing
$codec = [System.Drawing.Imaging.ImageCodecInfo]::GetImageEncoders() | Where-Object { $_.MimeType -eq 'image/jpeg' }
$ep = New-Object System.Drawing.Imaging.EncoderParameters 1
$ep.Param[0] = New-Object System.Drawing.Imaging.EncoderParameter ([System.Drawing.Imaging.Encoder]::Quality), ([long]${QUALITY})
foreach ($line in [System.IO.File]::ReadAllLines('${list.replace(/'/g, "''")}', [System.Text.Encoding]::UTF8)) {
  if (-not $line) { continue }
  $src, $dst = $line -split "\`t"
  $img = [System.Drawing.Image]::FromFile($src)
  $r = ${W} / ${H}
  if ($img.Width / $img.Height -gt $r) { $ch = $img.Height; $cw = [int][Math]::Round($ch * $r) } else { $cw = $img.Width; $ch = [int][Math]::Round($cw / $r) }
  $cx = [int](($img.Width - $cw) / 2); $cy = [int](($img.Height - $ch) / 2)
  $bmp = New-Object System.Drawing.Bitmap ${W}, ${H}
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.InterpolationMode = 'HighQualityBicubic'; $g.SmoothingMode = 'HighQuality'; $g.PixelOffsetMode = 'HighQuality'; $g.CompositingQuality = 'HighQuality'
  $g.Clear([System.Drawing.Color]::White)
  $g.DrawImage($img, (New-Object System.Drawing.Rectangle 0, 0, ${W}, ${H}), (New-Object System.Drawing.Rectangle $cx, $cy, $cw, $ch), 'Pixel')
  $bmp.Save($dst, $codec, $ep)
  $g.Dispose(); $bmp.Dispose(); $img.Dispose()
}`;
  try {
    execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], { stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true });
  } finally {
    fs.rmSync(list, { force: true });
  }
}

function build(all) {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const src = pickSources();
  const old = readManifest();
  const man = {};
  const jobs = [];
  for (const [no, v] of Object.entries(src)) {
    const dst = path.join(OUT_DIR, `${no}.jpg`);
    const same = old[no] && old[no].src === v.file && old[no].size === v.size && fs.existsSync(dst);
    man[no] = { src: v.file, size: v.size };
    if (all || !same) jobs.push({ no, src: path.join(SRC_DIR, v.file), dst });
  }
  // 找不到原图的小图默认留着：从 GitHub 下载的版本只有小图，没有原图。确实不要了，用 --prune 删
  const lost = Object.keys(old).filter((no) => !src[no]);
  const gone = process.argv.includes('--prune') ? lost : [];
  if (!gone.length) lost.forEach((no) => { man[no] = old[no]; });
  for (const no of gone) fs.rmSync(path.join(OUT_DIR, `${no}.jpg`), { force: true });
  if (jobs.length) resize(jobs);
  const sorted = Object.fromEntries(Object.keys(man).sort((a, b) => a.localeCompare(b, 'en', { numeric: true })).map((k) => [k, man[k]]));
  fs.writeFileSync(MANIFEST, JSON.stringify(sorted, null, 1) + '\n');
  return { made: jobs.map((j) => j.no), gone, total: Object.keys(man).length };
}

module.exports = { build, pickSources, readManifest, OUT_DIR };

if (require.main === module) {
  const r = build(process.argv[2] === 'all');
  console.log(`卡面小图：共 ${r.total} 张；这次做了 ${r.made.length} 张${r.made.length ? '（' + r.made.join('、') + '）' : ''}${r.gone.length ? `；删掉 ${r.gone.join('、')}` : ''}。`);
}
