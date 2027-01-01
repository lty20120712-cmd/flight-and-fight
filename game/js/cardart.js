/*
 * 卡面简笔画（卡通贴纸风格）
 * 每张卡一幅 100×80 的 SVG 画；外面自动描一圈白边，像贴纸。
 * 用法：FXQ.Art.svg(cardId) 返回 <svg> 字符串；没有画的卡返回 null（卡面改用大图标）。
 */
(function (root) {
  'use strict';
  const K = '#1d2433';
  const C = {
    red: '#e53935', orange: '#ff7043', yellow: '#ffca28', gold: '#ffb300', green: '#2e9d4f', lime: '#8bc34a',
    blue: '#1e88e5', sky: '#81d4fa', ice: '#b3e5fc', purple: '#8e44ad', pink: '#ff8a80', white: '#fff',
    gray: '#b0bec5', brown: '#a1887f', wood: '#d7a86e', paper: '#fff8e1', dark: '#455a64',
  };

  // ---------- 小工具 ----------
  const S = (c, w = 1.6) => `fill="${c}" stroke="${K}" stroke-width="${w}"`;
  const L = (c = K, w = 2) => `fill="none" stroke="${c}" stroke-width="${w}"`;
  const T = (x, y, s, txt, c = K, anchor = 'middle') =>
    `<text x="${x}" y="${y}" text-anchor="${anchor}" font-size="${s}" font-weight="900" font-family="system-ui, 'Microsoft YaHei', sans-serif" fill="${c}">${txt}</text>`;

  const PIPS = {
    1: [[0.5, 0.5]], 2: [[0.28, 0.28], [0.72, 0.72]], 3: [[0.28, 0.28], [0.5, 0.5], [0.72, 0.72]],
    4: [[0.28, 0.28], [0.72, 0.28], [0.28, 0.72], [0.72, 0.72]],
    5: [[0.28, 0.28], [0.72, 0.28], [0.5, 0.5], [0.28, 0.72], [0.72, 0.72]],
    6: [[0.28, 0.25], [0.72, 0.25], [0.28, 0.5], [0.72, 0.5], [0.28, 0.75], [0.72, 0.75]],
  };
  /** 骰子：左上角 (x,y)，边长 s，n 点（n 可以是文字，如 '?'） */
  function die(x, y, s, n, rot = 0, col = C.white, pip = K) {
    const inner = PIPS[n]
      ? PIPS[n].map(([a, b]) => `<circle cx="${x + a * s}" cy="${y + b * s}" r="${(s * 0.09).toFixed(2)}" fill="${pip}"/>`).join('')
      : T(x + s / 2, y + s * 0.72, s * 0.62, n, pip);
    return `<g transform="rotate(${rot} ${x + s / 2} ${y + s / 2})"><rect x="${x}" y="${y}" width="${s}" height="${s}" rx="${s * 0.2}" ${S(col)}/>${inner}</g>`;
  }
  const PLANE = `<ellipse cx="0" cy="0" rx="15" ry="3.8"/><path d="M-2 -3 L4 -3 L-4 -16 L-9 -16 Z"/><path d="M-2 3 L4 3 L-4 16 L-9 16 Z"/><path d="M-11 -2.5 L-8 -2.5 L-13 -8 L-16 -8 Z"/><path d="M-11 2.5 L-8 2.5 L-13 8 L-16 8 Z"/>`;
  /** 飞机：中心 (x,y)，机头朝右，rot 度 */
  const plane = (x, y, rot = 0, sc = 1, col = C.blue, extra = '') => `<g transform="translate(${x} ${y}) rotate(${rot}) scale(${sc})" ${S(col, 1.6 / sc)} ${extra}>${PLANE}</g>`;
  /** 小卡片 */
  const card = (x, y, w, h, rot, col, inner = '') => `<g transform="rotate(${rot} ${x + w / 2} ${y + h / 2})"><rect x="${x}" y="${y}" width="${w}" height="${h}" rx="3" ${S(C.white)}/><rect x="${x + 3}" y="${y + 3}" width="${w - 6}" height="${h - 6}" rx="2" fill="${col}" opacity=".85"/>${inner}</g>`;
  /** 四角闪光 */
  const spark = (x, y, r = 5, col = C.yellow) => `<path d="M${x} ${y - r} L${x + r * 0.3} ${y - r * 0.3} L${x + r} ${y} L${x + r * 0.3} ${y + r * 0.3} L${x} ${y + r} L${x - r * 0.3} ${y + r * 0.3} L${x - r} ${y} L${x - r * 0.3} ${y - r * 0.3} Z" ${S(col, 1.2)}/>`;
  /** 五角星 */
  function star(x, y, r, col = C.yellow) {
    const pts = [];
    for (let k = 0; k < 10; k++) { const a = -Math.PI / 2 + (k * Math.PI) / 5, rr = k % 2 ? r * 0.45 : r; pts.push(`${(x + rr * Math.cos(a)).toFixed(1)},${(y + rr * Math.sin(a)).toFixed(1)}`); }
    return `<polygon points="${pts.join(' ')}" ${S(col)}/>`;
  }
  /** 圆形徽章 + 文字 */
  const badge = (x, y, r, txt, col = C.yellow, fs = r * 0.9) => `<circle cx="${x}" cy="${y}" r="${r}" ${S(col)}/>${T(x, y + fs * 0.36, fs, txt)}`;
  /** 箭头头部：在 (x,y)，朝向角度 a（度） */
  const head = (x, y, a, c = K, s = 5) => `<path d="M${-s} ${-s * 0.8} L0 0 L${-s} ${s * 0.8}" ${L(c, 2)} transform="translate(${x} ${y}) rotate(${a})"/>`;
  /** 两只眼睛 */
  const eyes = (x, y, gap = 6, r = 1.6) => `<circle cx="${x - gap / 2}" cy="${y}" r="${r}" fill="${K}"/><circle cx="${x + gap / 2}" cy="${y}" r="${r}" fill="${K}"/>`;
  const smile = (x, y, w = 6) => `<path d="M${x - w / 2} ${y} q${w / 2} ${w * 0.55} ${w} 0" ${L(K, 1.4)}/>`;
  const frown = (x, y, w = 6) => `<path d="M${x - w / 2} ${y + 2} q${w / 2} ${-w * 0.5} ${w} 0" ${L(K, 1.4)}/>`;
  const cheeks = (x, y, gap = 12) => `<ellipse cx="${x - gap / 2}" cy="${y}" rx="2.2" ry="1.4" fill="${C.pink}" opacity=".8"/><ellipse cx="${x + gap / 2}" cy="${y}" rx="2.2" ry="1.4" fill="${C.pink}" opacity=".8"/>`;
  const sweat = (x, y, s = 1) => `<path d="M${x} ${y} q${-3 * s} ${5 * s} 0 ${6 * s} q${3 * s} ${-1 * s} 0 ${-6 * s} z" ${S(C.sky, 1.1)}/>`;
  const snow = (x, y, r = 4, c = C.blue) => [0, 60, 120].map((a) => `<line x1="${x}" y1="${y - r}" x2="${x}" y2="${y + r}" ${L(c, 1.6)} transform="rotate(${a} ${x} ${y})"/>`).join('');
  const zzz = (x, y, s = 1) => T(x, y, 9 * s, 'z', C.blue) + T(x + 7 * s, y - 7 * s, 11 * s, 'z', C.blue) + T(x + 15 * s, y - 16 * s, 13 * s, 'Z', C.blue);
  const speed = (x, y, n = 3, len = 10, gap = 6, c = K) => Array.from({ length: n }, (_, k) => `<line x1="${x}" y1="${y + k * gap}" x2="${x + len - (k % 2) * 3}" y2="${y + k * gap}" ${L(c, 1.8)}/>`).join('');
  /** 心形：中心 (x,y)，大小 s */
  const heart = (x, y, s, col = C.red) => `<path d="M${x} ${y + s * 0.85} C${x - s * 1.3} ${y - s * 0.05} ${x - s * 0.6} ${y - s * 0.95} ${x} ${y - s * 0.3} C${x + s * 0.6} ${y - s * 0.95} ${x + s * 1.3} ${y - s * 0.05} ${x} ${y + s * 0.85} Z" ${S(col)}/>`;
  /** 盾牌：中心 (x,y)，半高 s */
  const shield = (x, y, s, col = C.blue) => `<path d="M${x} ${y - s} L${x + s * 0.85} ${y - s * 0.65} Q${x + s * 0.85} ${y + s * 0.5} ${x} ${y + s} Q${x - s * 0.85} ${y + s * 0.5} ${x - s * 0.85} ${y - s * 0.65} Z" ${S(col)}/>`;
  const SKIN = "#ffcc99";
  /** 金币：中心 (x,y)，半径 r */
  const coin = (x, y, r, col = C.gold) => `<circle cx="${x}" cy="${y}" r="${r}" ${S(col)}/><circle cx="${x}" cy="${y}" r="${(r * 0.62).toFixed(1)}" fill="none" stroke="#fff3b0" stroke-width="1.4"/>`;
  const noSign = (x, y, r) => `<circle cx="${x}" cy="${y}" r="${r}" fill="none" stroke="${K}" stroke-width="${r * 0.32 + 1.6}"/><circle cx="${x}" cy="${y}" r="${r}" fill="none" stroke="${C.red}" stroke-width="${r * 0.32}"/><line x1="${x - r * 0.7}" y1="${y - r * 0.7}" x2="${x + r * 0.7}" y2="${y + r * 0.7}" stroke="${K}" stroke-width="${r * 0.32 + 1.6}"/><line x1="${x - r * 0.7}" y1="${y - r * 0.7}" x2="${x + r * 0.7}" y2="${y + r * 0.7}" stroke="${C.red}" stroke-width="${r * 0.32}"/>`;

  // ---------- 每张卡的画 ----------
  const ART = {
    // 遥控器发出信号，骰子乖乖翻到 6，还长了小腿跟着走
    remote: () => `
      <line x1="21" y1="30" x2="26" y2="15" ${L()}/><circle cx="26.5" cy="13" r="3.2" ${S(C.red)}/>
      <rect x="10" y="29" width="22" height="42" rx="6" ${S(C.orange)}/>
      <circle cx="21" cy="40" r="4.6" ${S(C.red)}/>
      <circle cx="15.5" cy="52" r="2.6" ${S(C.white)}/><circle cx="26.5" cy="52" r="2.6" ${S(C.white)}/>
      <circle cx="15.5" cy="61" r="2.6" ${S(C.white)}/><circle cx="26.5" cy="61" r="2.6" ${S(C.white)}/>
      <path d="M33 9 q5 4 0 9" ${L(C.blue)}/><path d="M38 5 q8 8 0 17" ${L(C.blue)}/>
      <g transform="rotate(12 66 40)">
        <line x1="59" y1="58" x2="56" y2="68" ${L()}/><line x1="73" y1="58" x2="76" y2="68" ${L()}/>
        <ellipse cx="54.5" cy="69" rx="3.5" ry="1.8" ${S(K)}/><ellipse cx="77.5" cy="69" rx="3.5" ry="1.8" ${S(K)}/>
        ${die(48, 22, 36, 6)}${cheeks(66, 45, 29)}
      </g>${spark(90, 12)}`,

    // 掷出 4，飞机系着围巾冲出：倍率 +50%
    half: () => `
      ${die(6, 50, 22, 4)}
      <path d="M24 46 Q30 22 48 30" ${L()} stroke-dasharray="3 4"/>${head(48, 30, 20)}
      ${speed(42, 40, 3, 11, 7, C.blue)}
      <path d="M66 44 q-10 -2 -14 4 q6 -1 9 2 q-6 1 -9 6 q8 -3 14 -8 z" ${S(C.red)}/>
      ${plane(73, 46, -12, 1, C.green)}
      ${badge(64, 13, 12, '+50%', C.yellow, 7.5)}`,

    // 火箭飞机，倍率加成 +0% / +100% / +200% 抽一个
    far: () => `
      <path d="M30 60 q-14 6 -22 16 q12 -2 18 -8 q-2 6 -8 12 q14 -6 20 -14 z" ${S(C.orange)}/>
      <path d="M30 60 q-8 4 -12 10 q8 -2 12 -6 z" ${S(C.yellow)}/>
      ${plane(52, 40, -38, 1.45, C.blue)}
      ${badge(14, 16, 9, '+0%', C.white, 6.5)}${badge(84, 46, 11, '+100%', C.yellow, 6.2)}${badge(82, 14, 12, '+200%', C.orange, 6.8)}
      ${spark(62, 8, 4)}`,

    // 骰子转一圈再来一次
    again: () => `
      <path d="M22 40 A28 26 0 1 1 50 66" ${L(C.green, 4)}/><path d="M22 40 A28 26 0 1 1 50 66" fill="none" stroke="${K}" stroke-width="1" opacity=".0"/>
      ${head(50, 66, 170, C.green, 7)}
      ${die(35, 25, 30, 5, -10)}
      ${badge(80, 64, 10, '+1', C.yellow, 10)}
      ${spark(14, 18, 5)}`,

    // 飞机躲在泡泡罩里，红球“啵”地弹开
    untouch: () => `
      <circle cx="44" cy="44" r="29" fill="${C.sky}" fill-opacity=".45" stroke="${K}" stroke-width="1.6"/>
      <path d="M26 30 q6 -10 18 -11" ${L(C.white, 3)}/>
      ${plane(44, 46, -8, 1.15, C.purple)}
      <circle cx="88" cy="16" r="6" ${S(C.red)}/>
      <path d="M76 22 l-5 3 M78 28 l-6 1 M80 12 l-6 -2" ${L()}/>
      ${T(86, 36, 9, '啵!', C.red)}`,

    // 飞机被冻在冰块里，瑟瑟发抖
    skip: () => `
      ${plane(48, 42, 0, 1.1, C.orange)}
      <rect x="22" y="17" width="54" height="48" rx="7" fill="${C.ice}" fill-opacity=".7" stroke="${K}" stroke-width="1.6"/>
      <path d="M28 24 l8 0 M28 30 l4 0" ${L(C.white, 2.4)}/>
      ${eyes(48, 36, 8)}<path d="M43 44 l2.5 -2 2.5 2 2.5 -2 2.5 2" ${L(K, 1.4)}/>
      ${snow(12, 18, 6)}${snow(88, 60, 6)}${snow(86, 16, 4)}
      <path d="M18 58 l-4 4 M80 30 l5 -2" ${L(C.blue, 1.6)}/>`,

    // 飞机跳过一排彩色格子：“借过一下～”
    detour: () => `
      ${['#ff4d4d', '#4d6bff', '#ffd84d', '#4dbb5f', '#ff4d4d'].map((c, k) => `<rect x="${4 + k * 19}" y="58" width="18" height="14" rx="2" ${S(c, 1.3)}/>`).join('')}
      <path d="M13 54 Q32 6 70 50" ${L()} stroke-dasharray="3 4"/>${head(70, 50, 52)}
      ${plane(42, 22, 8, 0.95, C.green)}
      <g transform="translate(51 58)">${eyes(0, -6, 6, 1.4)}${sweat(8, -14, 0.9)}</g>
      ${T(84, 30, 10, '借过~', K)}`,

    // 路障：飞机急刹车冒烟
    block: () => `
      <line x1="56" y1="40" x2="52" y2="72" ${L(K, 3)}/><line x1="88" y1="40" x2="92" y2="72" ${L(K, 3)}/>
      <rect x="48" y="28" width="48" height="14" rx="3" ${S(C.white)}/>
      ${[0, 1, 2, 3].map((k) => `<path d="M${52 + k * 12} 28 l8 0 -6 14 -8 0 z" fill="${C.orange}"/>`).join('')}
      <rect x="48" y="28" width="48" height="14" rx="3" fill="none" stroke="${K}" stroke-width="1.6"/>
      <circle cx="72" cy="16" r="9" ${S(C.red)}/>${T(72, 19.5, 8, '停', C.white)}
      ${plane(26, 56, 0, 0.95, C.blue)}
      <path d="M6 66 q4 -4 8 0 q4 -4 8 0" ${L(C.gray, 2)}/>${speed(2, 46, 2, 8, 8)}`,

    // 冰障：一块挂着冰溜子的冰墙，温度计到底
    ice: () => `
      <path d="M14 30 L74 30 L80 66 L8 66 Z" ${S(C.ice)}/>
      <path d="M18 36 L34 36 M22 44 L30 44 M58 40 L70 40" ${L(C.white, 2.6)}/>
      <path d="M20 66 l3 9 3 -9 M40 66 l2.5 7 2.5 -7 M60 66 l3 10 3 -10" ${S(C.ice, 1.3)}/>
      <rect x="84" y="14" width="8" height="44" rx="4" ${S(C.white)}/><circle cx="88" cy="62" r="6" ${S(C.blue)}/>
      <rect x="86.5" y="46" width="3" height="12" fill="${C.blue}"/>
      ${snow(30, 16, 6)}${snow(56, 12, 5)}${eyes(44, 50, 9, 1.8)}${frown(44, 53, 7)}`,

    // 飞机踩着金色祥云冲向终点旗
    promote: () => `
      <line x1="84" y1="8" x2="84" y2="40" ${L(K, 2.4)}/>
      <path d="M84 8 h14 v12 h-14 z" ${S(C.white)}/>
      <path d="M84 8 h7 v6 h-7 z M91 14 h7 v6 h-7 z" fill="${K}"/>
      <path d="M10 66 q2 -10 12 -8 q4 -8 14 -4 q10 -4 12 6 q8 2 4 8 z" ${S(C.yellow)}/>
      ${plane(40, 44, -32, 1.15, C.gold)}
      <path d="M58 30 q8 -8 18 -12" ${L(C.gold, 2.4)} stroke-dasharray="2 4"/>
      ${star(70, 50, 6)}${spark(20, 20, 5)}`,

    // 天上一锤子，飞机被拍成了二维的纸片
    strike: () => `
      <rect x="30" y="4" width="40" height="20" rx="4" ${S(C.dark)}/>
      <rect x="66" y="10" width="30" height="8" rx="3" ${S(C.wood)}/>
      ${speed(28, 28, 3, 0, 0)}<path d="M36 28 v8 M50 28 v10 M64 28 v8" ${L()}/>
      <g transform="translate(50 62) scale(1.5 0.35)" ${S(C.red, 2)}>${PLANE}</g>
      <ellipse cx="50" cy="66" rx="34" ry="4" fill="${K}" opacity=".12"/>
      ${star(18, 48, 6)}${star(84, 46, 5)}${spark(30, 40, 4, C.orange)}${spark(72, 38, 4, C.orange)}`,

    // 两张卡哗地展开
    draw2: () => `
      ${card(22, 18, 30, 44, -16, C.blue, T(37, 46, 16, '?', C.white))}
      ${card(46, 16, 30, 44, 14, C.green, T(61, 44, 16, '?', C.white))}
      ${badge(84, 64, 11, '+2', C.yellow, 11)}${spark(14, 14, 5)}${spark(86, 14, 4)}`,

    // 背着一点骰子的小乌龟，一步一步慢慢爬
    ones: () => `
      <ellipse cx="78" cy="58" rx="9" ry="7" ${S(C.lime)}/>${eyes(80, 56, 5, 1.3)}${smile(80, 59, 4)}
      <ellipse cx="30" cy="68" rx="6" ry="4" ${S(C.lime)}/><ellipse cx="62" cy="68" rx="6" ry="4" ${S(C.lime)}/>
      <path d="M20 64 Q22 34 46 32 Q70 34 72 64 Z" ${S(C.green)}/>
      <path d="M34 50 l12 -8 12 8 -4 12 h-16 z" ${L('#1b5e20', 1.6)}/>
      <path d="M18 64 l-8 2" ${L(K, 2)}/>
      ${die(34, 8, 24, 1, -8)}`,

    // 两颗 6 点骰子撒彩带
    sixes: () => `
      ${die(12, 26, 34, 6, -12)}${die(52, 24, 34, 6, 10)}
      <path d="M10 14 l6 4 M86 10 l-4 6 M50 8 l0 7 M24 70 l-6 4 M82 70 l6 4" ${L(C.red, 2.4)}/>
      <circle cx="30" cy="10" r="2.4" fill="${C.blue}"/><circle cx="70" cy="12" r="2.4" fill="${C.green}"/><circle cx="92" cy="40" r="2.4" fill="${C.purple}"/>
      ${T(50, 76, 11, '六六六!', C.red)}`,

    // 绕三圈的箭头
    again3: () => `
      <path d="M50 12 A28 28 0 1 1 22 40" ${L(C.green, 4)}/>${head(22, 40, 95, C.green, 7)}
      <path d="M50 22 A18 18 0 1 1 32 40" ${L(C.blue, 3)}/>${head(32, 40, 95, C.blue, 5)}
      ${badge(50, 40, 10, '3', C.yellow, 12)}
      ${die(76, 56, 18, 3, 12)}${spark(14, 16, 5)}`,

    // 种下骰子，长出一棵卡片树
    invest: () => `
      <path d="M32 62 h36 l-4 16 h-28 z" ${S(C.brown)}/>
      <path d="M50 62 C50 44 48 32 50 22" ${L('#1b5e20', 2.6)}/>
      <path d="M50 46 q-10 -2 -14 -10" ${L('#1b5e20', 2)}/><path d="M50 38 q10 -2 14 -10" ${L('#1b5e20', 2)}/>
      ${card(24, 22, 14, 18, -24, C.yellow)}${card(60, 14, 14, 18, 22, C.yellow)}${card(43, 4, 14, 18, 0, C.yellow)}
      <circle cx="18" cy="70" r="6" ${S(C.gold)}/>${T(18, 73, 7, '$')}<circle cx="82" cy="70" r="6" ${S(C.gold)}/>${T(82, 73, 7, '$')}`,

    // 一张卡被盖上大大的禁止符号
    nullify: () => `
      ${card(30, 12, 40, 56, -6, C.orange, T(50, 46, 18, '!', C.white))}
      ${noSign(50, 40, 24)}
      ${spark(14, 14, 5)}${spark(88, 64, 4)}`,

    // 一条路分成两条，两架飞机一起出发
    second: () => `
      <path d="M44 80 L44 52 Q44 40 26 28 L18 8" ${L(C.gray, 12)}/><path d="M56 80 L56 52 Q56 40 74 28 L82 8" ${L(C.gray, 12)}/>
      <path d="M44 80 L44 52 Q44 40 26 28 L18 8 M56 80 L56 52 Q56 40 74 28 L82 8" ${L(C.white, 1.6)} stroke-dasharray="4 4"/>
      ${plane(26, 30, -115, 0.95, C.blue)}${plane(74, 30, -65, 0.95, C.blue)}
      ${badge(50, 22, 8, '2', C.yellow, 10)}`,

    // 循环箭头里转着一张卡
    recycle: () => `
      ${card(38, 24, 24, 32, 0, C.purple)}
      <path d="M26 30 A26 26 0 0 1 70 22" ${L(C.green, 5)}/>${head(70, 22, 30, C.green, 7)}
      <path d="M78 42 A26 26 0 0 1 50 70" ${L(C.green, 5)}/>${head(50, 70, 150, C.green, 7)}
      <path d="M30 64 A26 26 0 0 1 22 40" ${L(C.green, 5)}/>${head(22, 40, 270, C.green, 7)}`,

    // 一鼓作气：敲鼓！机库里的飞机越多越响
    boost: () => `
      <ellipse cx="44" cy="58" rx="28" ry="8" ${S(C.red)}/>
      <path d="M16 40 v18 a28 8 0 0 0 56 0 v-18" ${S(C.red)}/>
      <path d="M16 46 l7 10 7 -10 7 10 7 -10 7 10 7 -10 7 10 7 -10" ${L(C.yellow, 2)}/>
      <ellipse cx="44" cy="40" rx="28" ry="8" ${S(C.paper)}/>
      <line x1="30" y1="38" x2="14" y2="12" ${L(K, 4)}/><circle cx="13" cy="10" r="4" ${S(C.wood)}/>
      <line x1="56" y1="38" x2="72" y2="12" ${L(K, 4)}/><circle cx="73" cy="10" r="4" ${S(C.wood)}/>
      <path d="M36 26 l-3 -6 M44 24 v-7 M52 26 l3 -6" ${L(C.orange, 2)}/>
      ${badge(86, 50, 10, '×N', C.yellow, 9)}`,

    // 戴睡帽趴在枕头上：zzz
    sleep: () => `
      <path d="M8 62 q0 -12 14 -12 h50 q14 0 14 12 q0 10 -14 10 h-50 q-14 0 -14 -10 z" ${S(C.white)}/>
      <circle cx="44" cy="46" r="17" ${S(C.yellow)}/>
      <path d="M30 38 q10 -26 34 -16 l10 -2 -4 8 q-14 -6 -40 10 z" ${S(C.blue)}/><circle cx="76" cy="20" r="4" ${S(C.white)}/>
      <path d="M35 48 q3 2 6 0 M47 48 q3 2 6 0" ${L(K, 1.6)}/><ellipse cx="44" cy="55" rx="2.4" ry="1.6" fill="${K}"/>
      ${cheeks(44, 52, 20)}${zzz(70, 44, 0.9)}`,

    // 喷漆罐一喷，飞机只剩虚线轮廓
    hide: () => `
      <rect x="8" y="32" width="18" height="38" rx="4" ${S(C.purple)}/><rect x="12" y="24" width="10" height="9" rx="2" ${S(C.gray)}/>
      <rect x="14" y="20" width="6" height="5" ${S(K)}/>
      <path d="M24 20 l14 -6 M24 22 l16 0 M24 24 l14 6" ${L(C.sky, 2)} stroke-dasharray="1 3"/>
      <g opacity=".45">${plane(66, 40, -10, 1.3, C.green)}</g>
      <g transform="translate(66 40) rotate(-10) scale(1.3)" fill="none" stroke="${K}" stroke-width="1.2" stroke-dasharray="2 2">${PLANE}</g>
      ${spark(82, 14, 4, C.white)}${spark(52, 66, 4, C.white)}${T(84, 72, 9, '嘘~', C.purple)}`,

    // 禁止符号裂开了，还贴了个创可贴
    mute: () => `
      ${noSign(46, 40, 26)}
      <path d="M58 10 l-6 14 8 4 -10 14 6 4 -8 12" ${L(C.white, 4)}/><path d="M58 10 l-6 14 8 4 -10 14 6 4 -8 12" ${L(K, 1.4)}/>
      <g transform="rotate(-30 74 62)"><rect x="60" y="56" width="28" height="11" rx="5" ${S('#ffcc80')}/><rect x="70" y="57" width="8" height="9" fill="#ffe0b2"/></g>
      ${T(14, 74, 10, '咔!', C.red)}`,

    // 回旋镖飞出去又砸回自己头上
    backfire: () => `
      <path d="M30 56 C40 2 98 4 88 34 C80 56 50 50 34 40" ${L()} stroke-dasharray="3 4"/>${head(36, 41, 205)}
      <path d="M70 10 q10 -2 14 8 q-8 -4 -12 0 q-2 -4 -2 -8 z" ${S(C.wood)}/>
      <circle cx="26" cy="54" r="15" ${S(C.yellow)}/>
      <path d="M18 50 l5 3 -5 3 M34 50 l-5 3 5 3" ${L(K, 1.5)}/><ellipse cx="26" cy="62" rx="3" ry="2.4" fill="${K}"/>
      ${star(14, 34, 5)}${star(40, 32, 4)}${badge(80, 64, 10, '≥4', C.orange, 8.5)}`,

    // 两个传送门，飞机钻进去又冒出来
    teleport: () => `
      ${plane(12, 56, -10, 0.6, C.green)}
      <ellipse cx="22" cy="54" rx="10" ry="20" ${S(C.blue)}/><ellipse cx="22" cy="54" rx="5" ry="13" fill="#0d47a1"/>
      <ellipse cx="78" cy="30" rx="10" ry="20" ${S(C.orange)}/><ellipse cx="78" cy="30" rx="5" ry="13" fill="#bf360c"/>
      <path d="M34 50 Q50 40 62 34" ${L()} stroke-dasharray="3 4"/>
      ${plane(84, 30, 0, 0.75, C.green)}
      ${spark(50, 14, 5, C.purple)}${spark(54, 66, 4, C.sky)}`,

    // 一只大手掌拦住骰子：不许走！
    nogo: () => `
      <path d="M44 74 v-26 q0 -4 4 -4 h2 v-24 q0 -4 4 -4 t4 4 v20 v-26 q0 -4 4 -4 t4 4 v26 v-22 q0 -4 4 -4 t4 4 v24 v-16 q0 -4 4 -4 t4 4 v30 q0 14 -14 18 z" ${S('#ffcc80')}/>
      ${die(8, 30, 28, 6, -14)}
      <g transform="translate(22 44)">${sweat(16, -20, 1)}</g>
      ${T(28, 14, 11, '不许!', C.red)}`,

    // 盖了“准”字章的许可证，飞机沿虚线起飞
    permit: () => `
      <g transform="rotate(-8 30 50)"><rect x="10" y="30" width="40" height="44" rx="3" ${S(C.paper)}/>
      <path d="M16 40 h28 M16 48 h22 M16 56 h26" ${L(C.gray, 2)}/>
      <circle cx="38" cy="62" r="9" fill="none" stroke="${C.red}" stroke-width="2.4"/>${T(38, 66, 10, '准', C.red)}</g>
      <path d="M52 66 Q66 30 92 20" ${L(C.blue, 2.2)} stroke-dasharray="4 4"/>
      ${plane(78, 24, -24, 1, C.orange)}${spark(60, 12, 4)}`,

    // 沙漏被拉长，贪心地流口水
    extend: () => `
      <rect x="30" y="6" width="36" height="6" rx="2" ${S(C.wood)}/><rect x="30" y="68" width="36" height="6" rx="2" ${S(C.wood)}/>
      <path d="M34 12 Q34 32 48 40 Q34 48 34 68 L62 68 Q62 48 48 40 Q62 32 62 12 Z" ${S(C.ice)}/>
      <path d="M38 18 Q40 30 48 36 Q56 30 58 18 Z" fill="${C.gold}"/><path d="M38 66 Q48 54 58 66 Z" fill="${C.gold}"/>
      <line x1="48" y1="38" x2="48" y2="60" stroke="${C.gold}" stroke-width="1.6"/>
      <path d="M14 40 h-8" ${L()}/>${head(6, 40, 180)}<path d="M82 40 h10" ${L()}/>${head(92, 40, 0)}
      ${eyes(48, 26, 7, 1.4)}<path d="M44 30 q4 3 8 0" ${L(K, 1.3)}/>${sweat(53, 31, 0.6)}`,

    // 抓娃娃机的爪子抓走一张卡
    steal: () => `
      <line x1="50" y1="0" x2="50" y2="18" ${L(K, 2.4)}/>
      <rect x="42" y="16" width="16" height="8" rx="2" ${S(C.gray)}/>
      <path d="M44 24 L32 40 L38 48" ${L(K, 3)}/><path d="M56 24 L68 40 L62 48" ${L(K, 3)}/>
      ${card(38, 34, 24, 32, 6, C.blue, T(50, 55, 13, '?', C.white))}
      <path d="M20 70 q-8 -4 -10 -12" ${L()}/><path d="M80 70 q8 -4 10 -12" ${L()}/>
      ${T(16, 22, 10, '嘿嘿', C.purple)}`,

    // 戴皇冠的爪子，先拿放大镜挑一挑
    stealPro: () => `
      ${card(8, 30, 20, 28, -18, C.blue)}${card(24, 26, 20, 28, -4, C.green)}${card(40, 28, 20, 28, 12, C.red)}
      <circle cx="68" cy="34" r="14" fill="${C.sky}" fill-opacity=".45" stroke="${K}" stroke-width="2.4"/>
      <line x1="78" y1="44" x2="92" y2="60" ${L(K, 5)}/><line x1="78" y1="44" x2="92" y2="60" ${L(C.wood, 3)}/>
      <path d="M58 14 l4 -10 5 6 4 -8 4 8 5 -6 2 10 z" ${S(C.gold)}/>
      ${T(28, 76, 11, 'PRO', C.purple)}`,

    // 电量见底，满头大汗
    tired: () => `
      <rect x="10" y="22" width="44" height="26" rx="4" ${S(C.white)}/><rect x="54" y="30" width="5" height="10" rx="1" ${S(K)}/>
      <rect x="14" y="26" width="9" height="18" rx="2" fill="${C.red}"/>
      <circle cx="74" cy="52" r="16" ${S(C.yellow)}/>
      <path d="M66 50 h5 M77 50 h5" ${L(K, 1.8)}/>${frown(74, 58, 8)}
      ${sweat(88, 36, 1)}${sweat(60, 34, 0.8)}${badge(24, 66, 12, '−50%', C.orange, 7.5)}`,

    // 戴上当地的帽子，拐进别人家的跑道
    localize: () => `
      ${[0, 1, 2, 3].map((k) => `<rect x="66" y="${8 + k * 15}" width="18" height="14" rx="2" ${S('#ffd84d', 1.3)}/>`).join('')}
      <path d="M10 70 H52 Q74 70 74 50 V20" ${L()} stroke-dasharray="3 4"/>${head(74, 22, -90)}
      ${plane(36, 58, 0, 1, C.red)}
      <path d="M26 46 q10 -10 20 0 z" ${S(C.yellow)}/><ellipse cx="36" cy="46" rx="14" ry="3" ${S(C.yellow)}/>
      ${T(26, 22, 10, '入乡~', K)}`,

    // 拉上拉链的嘴，月亮星星都不敢吵
    silence: () => `
      <circle cx="40" cy="44" r="24" ${S(C.yellow)}/>
      ${eyes(40, 38, 14, 2)}
      <line x1="26" y1="54" x2="54" y2="54" ${L(K, 2)}/>
      ${[30, 35, 40, 45, 50].map((x) => `<line x1="${x}" y1="51" x2="${x}" y2="57" ${L(K, 1.4)}/>`).join('')}
      <rect x="52" y="51" width="6" height="8" rx="1" ${S(C.gray, 1.2)}/>
      <path d="M88 10 a12 12 0 1 0 6 20 a10 10 0 0 1 -6 -20 z" ${S(C.yellow)}/>${star(74, 66, 5)}${spark(86, 48, 4)}`,

    // 魔法棒一点，废纸团变成遥控器
    convert: () => `
      <path d="M8 58 q-2 -10 8 -12 q4 -8 12 -2 q8 2 4 12 q-2 8 -12 8 q-10 0 -12 -6 z" ${S(C.paper)}/>
      <path d="M14 52 l6 4 M22 48 l2 8" ${L(C.gray, 1.4)}/>
      <path d="M34 50 h18" ${L()}/>${head(52, 50, 0)}
      <rect x="62" y="38" width="16" height="30" rx="4" ${S(C.orange)}/><circle cx="70" cy="46" r="3.2" ${S(C.red)}/>
      <circle cx="66" cy="56" r="1.8" fill="${C.white}"/><circle cx="74" cy="56" r="1.8" fill="${C.white}"/>
      <line x1="30" y1="34" x2="50" y2="10" ${L(K, 4)}/>${star(52, 8, 7)}
      ${spark(84, 24, 5)}${spark(88, 64, 4, C.purple)}${spark(40, 70, 4, C.sky)}`,

    // 骰子上的旋钮，想要几点拧到几点
    whim: () => `
      ${[1, 2, 3, 4, 5, 6].map((n, k) => { const a = (-90 + k * 60) * Math.PI / 180; return T(50 + 32 * Math.cos(a), 44 + 30 * Math.sin(a), 10, n, k === 5 ? C.red : K); }).join('')}
      <circle cx="50" cy="40" r="19" ${S(C.purple)}/><circle cx="50" cy="40" r="12" ${S(C.white)}/>
      <line x1="50" y1="40" x2="${50 + 18 * Math.cos(-150 * Math.PI / 180)}" y2="${40 + 18 * Math.sin(-150 * Math.PI / 180)}" ${L(C.red, 3)}/>
      <circle cx="50" cy="40" r="3" fill="${K}"/>${spark(88, 70, 4)}`,

    // 路牌说往右，飞机偏偏往左
    wrongway: () => `
      <line x1="72" y1="24" x2="72" y2="76" ${L(K, 3)}/>
      <path d="M56 12 h28 l8 8 -8 8 h-28 z" ${S(C.green)}/>${T(70, 24, 9, '北', C.white)}
      ${plane(30, 50, 180, 1.15, C.red)}${speed(48, 44, 3, 10, 6)}
      ${T(20, 22, 14, '?', C.purple)}${T(34, 16, 10, '?', C.purple)}`,

    // 掉头箭头指向小岛：回头是岸
    uturn: () => `
      <path d="M82 66 V34 A18 18 0 0 0 46 34 V54" ${L(C.blue, 5)}/>${head(46, 56, 90, C.blue, 8)}
      <path d="M2 74 q12 -14 30 -10 q14 2 24 10 z" ${S('#ffe082')}/>
      <path d="M22 66 q2 -20 -2 -34" ${L('#6d4c41', 3)}/>
      <path d="M20 32 q-10 -4 -16 4 q8 -2 16 -4 q-4 -10 4 -16 q0 8 -4 16 q10 -4 16 2 q-8 0 -16 -2 z" ${S(C.green, 1.3)}/>
      <path d="M50 76 q6 -4 12 0 q6 -4 12 0 q6 -4 12 0" ${L(C.sky, 2)}/>`,

    // 引线滋滋响的小炸弹，自己都吓得冒汗
    bomb: () => `
      <circle cx="44" cy="48" r="24" ${S(C.dark)}/>
      <rect x="54" y="20" width="12" height="10" rx="2" transform="rotate(35 60 25)" ${S(C.gray)}/>
      <path d="M64 20 q8 -10 16 -6" ${L(K, 2)}/>
      ${spark(82, 12, 7, C.orange)}${spark(82, 12, 3.5, C.yellow)}
      <ellipse cx="34" cy="38" rx="5" ry="3" fill="${C.white}" opacity=".35" transform="rotate(-30 34 38)"/>
      <circle cx="37" cy="48" r="3" fill="${C.white}"/><circle cx="51" cy="48" r="3" fill="${C.white}"/>
      <circle cx="37.5" cy="49" r="1.5" fill="${K}"/><circle cx="51.5" cy="49" r="1.5" fill="${K}"/>
      <ellipse cx="44" cy="58" rx="3" ry="2" fill="${C.white}"/>${sweat(24, 40, 1)}`,

    // 薄冰裂开，飞机踮着脚尖走
    thin: () => `
      <path d="M4 60 Q50 44 96 60 Q50 76 4 60 Z" ${S(C.ice)}/>
      <path d="M30 60 l8 -4 6 6 8 -6 M56 58 l6 6 8 -2" ${L(K, 1.4)}/>
      ${plane(50, 34, -6, 1.1, C.orange)}${eyes(50, 32, 7, 1.3)}
      ${sweat(66, 18, 1)}${sweat(34, 18, 0.8)}
      <path d="M14 72 q4 4 8 0 M78 72 q4 4 8 0" ${L(C.blue, 1.6)}/>${T(84, 14, 9, '咔…', C.blue)}`,

    // 镜子把箭头原路弹回去
    bounce: () => `
      <ellipse cx="76" cy="40" rx="14" ry="30" ${S(C.wood)}/><ellipse cx="76" cy="40" rx="10" ry="25" ${S(C.sky)}/>
      <path d="M70 22 q-4 10 0 22" ${L(C.white, 2.4)}/>
      <path d="M8 22 L58 38" ${L(C.red, 3)}/><path d="M58 42 L12 62" ${L(C.blue, 3)} stroke-dasharray="4 3"/>
      ${head(58, 38, 18, C.red, 6)}${head(12, 62, 157, C.blue, 6)}
      ${spark(60, 40, 5)}${T(28, 14, 10, '弹!', C.purple)}`,

    // ---------- 第三批 ----------
    // 两颗骰子摆在面前，小脑袋左看右看拿不定主意
    twoDice: () => `
      ${die(4, 44, 28, 3, -10)}${die(68, 44, 28, 5, 10)}
      <circle cx="50" cy="30" r="17" ${S(C.yellow)}/>
      <circle cx="43" cy="28" r="3.4" fill="${C.white}" stroke="${K}" stroke-width="1.2"/><circle cx="41.4" cy="28" r="1.6" fill="${K}"/>
      <circle cx="57" cy="28" r="3.4" fill="${C.white}" stroke="${K}" stroke-width="1.2"/><circle cx="58.6" cy="28" r="1.6" fill="${K}"/>
      <path d="M44 38 q3 -2 6 0 q3 2 6 0" ${L(K, 1.4)}/>${sweat(66, 16, 0.8)}
      ${T(22, 20, 12, '?', C.purple)}${T(80, 20, 12, '?', C.purple)}`,

    // 太极图转起来，两架飞机对调位置
    swap: () => `
      <circle cx="50" cy="40" r="20" ${S(C.white)}/>
      <path d="M50 20 A20 20 0 0 1 50 60 A10 10 0 0 1 50 40 A10 10 0 0 0 50 20 Z" fill="${K}"/>
      <circle cx="50" cy="30" r="3" fill="${C.white}"/><circle cx="50" cy="50" r="3" fill="${K}"/>
      <circle cx="50" cy="40" r="20" fill="none" stroke="${K}" stroke-width="1.6"/>
      <path d="M22 22 Q50 -2 80 18" ${L(C.green, 2.4)}/>${head(80, 18, 30, C.green, 6)}
      <path d="M78 60 Q50 84 20 62" ${L(C.red, 2.4)}/>${head(20, 62, 210, C.red, 6)}
      ${plane(14, 34, 60, 0.6, C.red)}${plane(86, 46, -120, 0.6, C.green)}`,

    // 飞机留下一个空壳，蝴蝶从里面飞走了
    molt: () => `
      <g transform="translate(30 50) rotate(-10) scale(1.2)" fill="${C.paper}" stroke="${K}" stroke-width="1.2" stroke-dasharray="2.5 2">${PLANE}</g>
      <path d="M40 40 q8 -10 16 -14" ${L(K, 1.4)} stroke-dasharray="2 3"/>
      <g transform="translate(70 24) rotate(15)">
        <path d="M0 0 q-14 -18 -20 -4 q-2 10 20 4 z" ${S(C.orange)}/><path d="M0 0 q14 -18 20 -4 q2 10 -20 4 z" ${S(C.orange)}/>
        <path d="M0 2 q-12 4 -12 12 q8 2 12 -10 z" ${S(C.yellow)}/><path d="M0 2 q12 4 12 12 q-8 2 -12 -10 z" ${S(C.yellow)}/>
        <ellipse cx="0" cy="2" rx="2.4" ry="8" ${S(K, 1)}/><path d="M-1 -5 q-4 -6 -6 -6 M1 -5 q4 -6 6 -6" ${L(K, 1.2)}/>
      </g>
      ${spark(88, 54, 4)}${spark(54, 10, 3.5, C.sky)}`,

    // 云朵里掉下一块热乎乎的馅饼
    gift: () => `
      <path d="M14 22 q0 -10 12 -10 q6 -10 18 -4 q12 -6 18 4 q12 0 10 10 z" ${S(C.white)}/>
      ${speed(36, 28, 3, 0, 0)}<path d="M38 26 v10 M50 26 v14 M62 26 v10" ${L(C.gray, 1.8)}/>
      <ellipse cx="50" cy="62" rx="30" ry="10" ${S(C.wood)}/>
      <path d="M20 60 q30 -18 60 0 q-30 8 -60 0 z" ${S(C.gold)}/>
      <path d="M32 56 l6 4 M46 52 l2 6 M60 54 l-4 5 M70 58 l-6 2" ${L('#8d6e63', 1.8)}/>
      <path d="M40 44 q-3 -5 0 -8 M52 42 q-3 -5 0 -8 M64 44 q-3 -5 0 -8" ${L(C.gray, 1.6)}/>
      ${spark(88, 40, 4)}${spark(10, 46, 4)}`,

    // 摩天轮上挂着四张卡，一格一格往下转
    rotate: () => `
      <line x1="50" y1="40" x2="34" y2="76" ${L(K, 2.4)}/><line x1="50" y1="40" x2="66" y2="76" ${L(K, 2.4)}/>
      <circle cx="50" cy="40" r="28" ${L(C.pink, 3)}/>
      <path d="M50 12 V68 M22 40 H78" ${L(C.gray, 1.6)}/>
      ${card(44, 4, 12, 16, 0, C.red)}${card(72, 32, 12, 16, 0, C.blue)}${card(44, 60, 12, 16, 0, C.yellow)}${card(16, 32, 12, 16, 0, C.green)}
      <circle cx="50" cy="40" r="5" ${S(C.purple)}/>
      <path d="M84 14 A40 40 0 0 1 92 36" ${L(C.purple, 2.4)}/>${head(92, 36, 75, C.purple, 5)}`,

    // 两只拳击手套撞在一起，下面两颗骰子比大小
    fight: () => `
      <path d="M8 26 q0 -14 16 -14 h8 q12 0 12 14 q0 12 -12 14 h-14 q-10 0 -10 -14 z" ${S(C.red)}/>
      <rect x="6" y="38" width="16" height="10" rx="2" ${S(C.white)}/>
      <path d="M92 26 q0 -14 -16 -14 h-8 q-12 0 -12 14 q0 12 12 14 h14 q10 0 10 -14 z" ${S(C.blue)}/>
      <rect x="78" y="38" width="16" height="10" rx="2" ${S(C.white)}/>
      ${star(50, 22, 9, C.yellow)}
      ${die(14, 54, 20, 5, -8)}${T(50, 70, 12, 'VS', C.purple)}${die(66, 54, 20, 2, 8)}`,

    // 卡片一张张飞走，小人哭成了泪人
    regret: () => `
      <circle cx="30" cy="48" r="20" ${S(C.yellow)}/>
      <path d="M20 42 q4 -3 8 0 M32 42 q4 -3 8 0" ${L(K, 1.6)}/>${frown(30, 54, 10)}
      <path d="M22 46 q-2 8 0 16" ${L(C.sky, 3)}/><path d="M38 46 q2 8 0 16" ${L(C.sky, 3)}/>
      ${card(56, 40, 16, 22, 18, C.blue)}${card(70, 18, 16, 22, 34, C.green)}${card(80, 54, 14, 18, 60, C.orange)}
      <path d="M52 30 q8 -10 14 -10 M62 70 q10 -2 14 -8" ${L(K, 1.4)} stroke-dasharray="2 3"/>
      ${T(30, 18, 9, '呜呜', C.blue)}`,

    // 犀牛低头猛冲，挡路的飞机全被顶飞
    rampage: () => `
      <ellipse cx="38" cy="50" rx="28" ry="17" ${S(C.gray)}/>
      <rect x="18" y="60" width="8" height="14" rx="3" ${S(C.gray)}/><rect x="46" y="60" width="8" height="14" rx="3" ${S(C.gray)}/>
      <ellipse cx="66" cy="50" rx="14" ry="11" ${S(C.gray)}/>
      <path d="M74 44 l12 -12 -4 16 z" ${S(C.white)}/><path d="M68 40 l4 -8 2 9 z" ${S(C.white)}/>
      <path d="M58 40 l-3 -7 6 4 z" ${S(C.gray)}/>
      <circle cx="64" cy="47" r="1.8" fill="${K}"/><path d="M60 44 l6 1" ${L(K, 1.6)}/>
      ${speed(2, 38, 3, 10, 7)}
      ${plane(88, 12, -60, 0.55, C.blue)}${plane(92, 64, 40, 0.5, C.yellow)}${star(80, 26, 4)}${star(86, 52, 3.5)}`,

    // 宝箱里露出一条鱼尾巴，还吐着泡泡
    fake: () => `
      <rect x="14" y="38" width="56" height="34" rx="4" ${S(C.wood)}/>
      <path d="M14 38 q0 -18 28 -18 q28 0 28 18 z" ${S('#c08a5a')}/>
      <rect x="14" y="36" width="56" height="5" ${S(C.gold, 1.2)}/>
      <rect x="37" y="40" width="10" height="12" rx="2" ${S(C.gold, 1.2)}/>
      <path d="M68 50 q12 -2 16 -10 l6 -8 -2 12 8 6 -12 -2 q-6 6 -16 6 z" ${S(C.sky)}/>
      <circle cx="84" cy="20" r="3" ${S(C.white, 1.1)}/><circle cx="90" cy="12" r="2" ${S(C.white, 1)}/><circle cx="78" cy="10" r="1.6" ${S(C.white, 1)}/>
      ${T(26, 16, 11, '?', C.purple)}`,

    // 一架梯子直通云端的终点旗
    ascend: () => `
      <path d="M58 6 q4 -6 12 -2 q8 -4 14 2 q8 2 4 8 h-30 q-6 -2 0 -8 z" ${S(C.white)}/>
      <line x1="74" y1="-2" x2="74" y2="10" ${L(K, 2)}/><path d="M74 -2 h12 v8 h-12 z" ${S(C.red, 1.2)}/>
      <path d="M14 78 L58 14 M30 80 L72 16" ${L(C.wood, 4)}/><path d="M14 78 L58 14 M30 80 L72 16" ${L(K, 1)}/>
      ${[0, 1, 2, 3, 4].map((k) => { const t = 0.12 + k * 0.18; return `<line x1="${14 + 44 * t}" y1="${78 - 64 * t}" x2="${30 + 42 * t}" y2="${80 - 64 * t}" ${L(C.wood, 3)}/>`; }).join('')}
      ${plane(44, 44, -55, 0.9, C.green)}${spark(90, 34, 4)}${spark(12, 30, 4)}`,

    // 一锅火锅，四双不同颜色的筷子一起夹
    share: () => `
      <path d="M10 44 h80 q-4 30 -40 30 q-36 0 -40 -30 z" ${S(C.red)}/>
      <ellipse cx="50" cy="44" rx="40" ry="8" ${S(C.orange)}/>
      <circle cx="36" cy="44" r="3" fill="${C.green}"/><circle cx="58" cy="42" r="3.4" fill="${C.yellow}"/><circle cx="48" cy="46" r="2.6" fill="${C.white}"/>
      <line x1="20" y1="10" x2="34" y2="42" ${L('#e53935', 2.4)}/><line x1="40" y1="6" x2="44" y2="42" ${L('#1e88e5', 2.4)}/>
      <line x1="62" y1="6" x2="56" y2="42" ${L('#ffb300', 2.4)}/><line x1="82" y1="12" x2="66" y2="42" ${L('#2e9d4f', 2.4)}/>
      <path d="M28 30 q-3 -5 0 -9 M50 28 q-3 -5 0 -9 M72 30 q-3 -5 0 -9" ${L(C.gray, 1.6)}/>`,

    // 飞机打着瞌睡，半透明的灵魂从它身上飘出去探路
    soul: () => `
      ${plane(24, 60, 0, 1, C.blue)}
      <path d="M26 50 q6 -18 28 -22" ${L(K, 1.4)} stroke-dasharray="2 3"/>
      <g opacity=".55">${plane(66, 26, -18, 1.2, C.sky)}</g>
      <g transform="translate(66 26) rotate(-18) scale(1.2)" fill="none" stroke="${K}" stroke-width="1.2" stroke-dasharray="2 2">${PLANE}</g>
      ${eyes(66, 24, 6, 1.4)}<path d="M63 29 q3 2 6 0" ${L(K, 1.2)}/>
      ${zzz(6, 46, 0.7)}${spark(90, 50, 4, C.purple)}`,

    // 圆滚滚的小鸟拼命扑腾，抢在大家前面起飞
    earlyBird: () => `
      ${die(64, 46, 26, 6, 12)}
      <circle cx="38" cy="44" r="20" ${S(C.yellow)}/>
      <path d="M22 40 q-16 -14 -18 4 q8 6 18 2 z" ${S(C.orange)}/>
      <path d="M48 32 q14 -16 20 -2 q-6 8 -18 6 z" ${S(C.orange)}/>
      <circle cx="44" cy="38" r="2.2" fill="${K}"/><path d="M56 42 l10 3 -10 3 z" ${S(C.orange, 1.2)}/>
      ${cheeks(42, 46, 12)}${sweat(26, 22, 0.9)}
      <path d="M32 64 v8 M42 64 v8" ${L(C.orange, 2)}/>${speed(4, 56, 3, 10, 6)}`,
    // ---------- 第四批：血量系统 ----------
    quick: () => `
      ${speed(4, 30, 4, 18, 7)}
      ${plane(50, 42, 0, 1.35, C.sky)}
      ${badge(80, 22, 13, '+3', C.yellow, 12)}
      ${spark(84, 58, 5)}`,
    punch: () => `
      <rect x="6" y="34" width="16" height="20" rx="3" ${S(C.red)}/>
      <rect x="20" y="24" width="38" height="36" rx="10" ${S(SKIN)}/>
      <path d="M30 25 v13 M39 25 v13 M48 25 v13" ${L(K, 1.6)}/>
      <path d="M21 46 q12 -6 22 2" ${L(K, 1.6)}/>
      <path d="M62 30 l6 -6 M64 42 h8 M62 54 l6 6" ${L(K, 2)}/>
      ${star(84, 42, 14, C.yellow)}${T(84, 46, 10, '60')}`,
    guardB: () => `
      ${shield(42, 40, 30, C.blue)}
      ${shield(42, 40, 20, C.sky)}
      ${T(42, 48, 22, 'B', C.white)}
      <rect x="74" y="30" width="18" height="18" rx="6" ${S(SKIN)}/>
      <path d="M76 26 l-6 -6 M70 38 h-6 M76 52 l-6 6" ${L(K, 2)}/>
      ${star(84, 64, 6, C.yellow)}`,
    heal: () => `
      <g transform="rotate(-30 40 42)"><rect x="14" y="30" width="26" height="22" rx="11" ${S(C.red)}/><rect x="36" y="30" width="26" height="22" rx="11" ${S(C.white)}/><rect x="36" y="31" width="4" height="20" fill="${C.red}"/></g>
      ${heart(76, 34, 14, C.pink)}
      ${T(76, 66, 13, '+100', C.green)}`,
    knife: () => `
      <path d="M12 52 L62 30 Q70 28 70 34 L22 60 Z" ${S(C.gray)}/>
      <rect x="64" y="22" width="26" height="12" rx="4" transform="rotate(-24 77 28)" ${S(C.wood)}/>
      <path d="M30 64 q-3 5 0 7 q3 -2 0 -7 z M44 60 q-3 5 0 7 q3 -2 0 -7 z" ${S(C.red, 1.1)}/>
      ${badge(22, 22, 12, '∞', C.yellow, 16)}
      ${T(72, 66, 13, '−20', C.red)}`,
    hold: () => `
      <rect x="22" y="30" width="40" height="42" ${S(C.gray)}/>
      <path d="M22 30 v-8 h8 v8 M34 30 v-8 h8 v8 M46 30 v-8 h8 v8 M54 30 v-8 h8 v8" ${S(C.gray)}/>
      <path d="M36 72 v-14 q6 -8 12 0 v14 z" ${S(C.brown)}/>
      <path d="M42 22 v-16" ${L(K, 2)}/><path d="M42 6 l14 4 -14 5 z" ${S(C.red, 1.2)}/>
      <path d="M70 60 l14 -14" ${L(C.dark, 4)}/><path d="M84 46 l6 -6" ${L(C.wood, 5)}/>
      <path d="M74 44 l12 16" ${L(C.red, 3)}/>`,
    raid: () => `
      <g transform="rotate(40 50 40)"><rect x="46" y="4" width="8" height="52" rx="2" ${S(C.gray)}/><rect x="38" y="54" width="24" height="6" rx="2" ${S(C.gold)}/><rect x="47" y="60" width="6" height="14" rx="2" ${S(C.brown)}/></g>
      <g transform="rotate(-40 50 40)"><rect x="46" y="4" width="8" height="52" rx="2" ${S(C.gray)}/><rect x="38" y="54" width="24" height="6" rx="2" ${S(C.gold)}/><rect x="47" y="60" width="6" height="14" rx="2" ${S(C.brown)}/></g>
      ${badge(50, 66, 12, '120', C.yellow, 9)}`,
    halve: () => `
      <g transform="translate(-4 0)">${heart(34, 44, 18, C.red)}</g>
      <path d="M34 22 L36 70" ${L(C.white, 4)}/><path d="M34 22 L36 70" ${L(K, 1.4)}/>
      <rect x="62" y="6" width="7" height="56" rx="2" transform="rotate(20 65 34)" ${S(C.wood)}/>
      <path d="M58 10 q-18 4 -16 20 q12 2 22 -6 z" transform="rotate(20 60 20)" ${S(C.gray)}/>
      ${T(78, 70, 13, '½', C.red)}`,
    drain: () => `
      ${heart(24, 44, 15, C.red)}
      ${heart(78, 40, 11, C.pink)}
      <path d="M38 40 q14 -14 28 -6" ${L(C.red, 3)}/>${head(66, 34, 20, C.red, 5)}
      <path d="M70 52 l3 6 3 -6" ${S(C.white, 1.2)}/><path d="M80 52 l3 6 3 -6" ${S(C.white, 1.2)}/>
      ${T(50, 72, 12, '−60 → +', C.dark)}`,
    revive: () => `
      <path d="M50 22 q-26 -16 -40 4 q14 2 22 10 z" ${S(C.white)}/>
      <path d="M50 22 q26 -16 40 4 q-14 2 -22 10 z" ${S(C.white)}/>
      ${heart(50, 46, 20, C.red)}
      <ellipse cx="50" cy="10" rx="14" ry="4" ${L(C.gold, 3)}/>
      ${spark(16, 58, 6)}${spark(84, 60, 6)}${spark(70, 74, 4, C.white)}`,
    grow: () => `
      <path d="M30 62 h40 l-5 16 h-30 z" ${S(C.brown)}/>
      <path d="M50 62 v-22" ${L(C.green, 3)}/>
      <path d="M50 46 q-18 -2 -20 -16 q16 0 20 14 z" ${S(C.lime)}/>
      <path d="M50 40 q16 -4 18 -18 q-14 2 -18 16 z" ${S(C.lime)}/>
      ${heart(82, 22, 9, C.pink)}<path d="M82 46 v-10" ${L(C.green, 3)}/>${head(82, 34, -90, C.green, 5)}
      ${T(20, 22, 12, '+150', C.green)}`,
    growPro: () => `
      <rect x="44" y="50" width="12" height="26" rx="2" ${S(C.brown)}/>
      <circle cx="50" cy="32" r="24" ${S(C.green)}/>
      <circle cx="30" cy="40" r="12" ${S(C.green)}/><circle cx="70" cy="40" r="12" ${S(C.green)}/>
      ${heart(40, 28, 6, C.red)}${heart(60, 24, 6, C.red)}${heart(52, 42, 6, C.red)}
      ${T(84, 74, 11, '+100', C.red)}${T(16, 74, 11, '+150', C.green)}`,
    rage: () => `
      <circle cx="42" cy="44" r="26" ${S(C.red)}/>
      <path d="M28 34 l10 5 M56 34 l-10 5" ${L(K, 2.4)}/>
      ${eyes(42, 44, 16, 2.4)}
      <path d="M32 58 q10 -7 20 0" ${L(K, 2)}/>
      <path d="M62 10 l6 6 M74 10 l-6 6 M62 22 l6 -6 M74 22 l-6 -6" ${L(C.red, 3)}/>
      ${badge(82, 52, 13, '+100%', C.yellow, 7.8)}`,
    healPro: () => `
      ${heart(42, 42, 24, C.pink)}
      ${spark(42, 40, 8, C.white)}
      ${heart(82, 16, 7, C.red)}${heart(86, 38, 7, C.red)}${heart(82, 60, 7, C.red)}
      ${T(42, 76, 12, '+75 ×3', C.red)}`,
    armor: () => `
      <path d="M16 52 q0 -38 34 -38 q34 0 34 38 z" ${S(C.gray)}/>
      <rect x="12" y="50" width="76" height="10" rx="4" ${S(C.dark)}/>
      <path d="M50 14 v38" ${L(K, 1.6)}/>
      <path d="M28 30 q6 -8 14 -10" ${L(C.white, 3)}/>
      ${badge(80, 22, 13, '+100%', C.yellow, 7.8)}`,
    nimble: () => `
      <path d="M20 14 L40 20 Q40 50 20 70 Q4 54 4 20 Z" ${S(C.blue)}/>
      <path d="M48 22 L66 16 L66 20 Q66 48 52 64 Z" ${S(C.sky)} opacity=".55"/>
      <path d="M40 20 L48 22 M40 58 L52 64" ${L(K, 1.2)}/>
      <circle cx="80" cy="18" r="6" ${S(SKIN)}/>
      <path d="M80 24 L74 40 M78 30 l12 -6 M78 30 l-10 2 M74 40 l10 10 M74 40 l-8 12" ${L(K, 2.6)}/>
      ${T(26, 48, 11, '½', C.white)}`,
    desperate: () => `
      ${card(10, 18, 18, 26, -24, C.blue)}${card(28, 10, 18, 26, -8, C.green)}${card(46, 14, 18, 26, 14, C.orange)}
      <path d="M22 56 q8 -6 14 2 M52 52 q8 -4 12 4" ${L(K, 1.2)}/>
      ${heart(78, 52, 13, C.red)}
      <path d="M62 34 q8 2 10 10" ${L(C.red, 2)}/>${head(72, 44, 70, C.red, 4)}
      ${T(34, 72, 12, '×40', C.red)}`,
    // ---------- 第七批：金币系统 ----------
    // 飞机变成半透明灵魂，一脸懵，头上冒问号
    spirit: () => `
      <g opacity=".55">${plane(48, 46, -10, 1.5, C.sky)}</g>
      <g transform="translate(48 46) rotate(-10) scale(1.5)" fill="none" stroke="${K}" stroke-width="1" stroke-dasharray="2 2">${PLANE}</g>
      ${eyes(50, 44, 7, 1.6)}<circle cx="50" cy="51" r="2.2" ${S(C.white, 1.2)}/>
      ${T(80, 26, 20, '?', C.purple)}${T(18, 22, 14, '?', C.purple)}
      <path d="M14 70 q8 -6 16 0 q8 6 16 0" ${L(C.gray, 1.6)} stroke-dasharray="2 3"/>`,
    // 灵魂拖着流星尾巴冲天
    soulUp: () => `
      <path d="M8 76 L40 44" ${L(C.yellow, 6)}/><path d="M14 78 L42 50" ${L(C.orange, 3)}/>
      <g opacity=".6">${plane(56, 30, -45, 1.3, C.sky)}</g>
      <g transform="translate(56 30) rotate(-45) scale(1.3)" fill="none" stroke="${K}" stroke-width="1.1" stroke-dasharray="2 2">${PLANE}</g>
      ${star(84, 14, 7)}${spark(88, 46, 5)}${badge(22, 22, 12, '×5', C.purple, 11)}`,
    // 折叠小摊位，摆满卡片
    store: () => `
      <path d="M10 30 L18 12 H82 L90 30 Z" ${S(C.red)}/>
      <path d="M26 12 L22 30 M42 12 L40 30 M58 12 L60 30 M74 12 L78 30" ${L(C.white, 3)}/>
      <rect x="14" y="30" width="72" height="40" rx="2" ${S(C.wood)}/>
      ${card(20, 36, 14, 20, -8, C.blue)}${card(38, 34, 14, 20, 0, C.green)}${card(56, 36, 14, 20, 8, C.orange)}
      ${coin(78, 62, 7)}<path d="M14 70 v8 M86 70 v8" ${L(K, 2)}/>`,
    // 折线一路下跌，乌云下雨
    slump: () => `
      <rect x="8" y="10" width="64" height="52" rx="3" ${S(C.dark)}/>
      <path d="M14 20 L28 30 L38 26 L52 44 L64 54" ${L(C.red, 3)}/>${head(64, 54, 40, C.red, 6)}
      <ellipse cx="80" cy="20" rx="14" ry="8" ${S(C.gray)}/>
      <path d="M74 32 l-2 6 M82 32 l-2 6 M90 30 l-2 6" ${L(C.blue, 2)}/>
      ${coin(84, 66, 8)}<path d="M76 58 l16 16" ${L(K, 2.4)}/>${sweat(12, 66, 1)}`,
    // 账单被一刀两断，变成蝴蝶飞走
    free: () => `
      <rect x="12" y="20" width="36" height="46" rx="2" ${S(C.paper)}/>
      <path d="M18 30 h22 M18 38 h18 M18 46 h22" ${L(C.gray, 2)}/>
      <path d="M8 70 L52 16" ${L(C.red, 4)}/>
      <path d="M70 30 q-10 -12 -2 -16 q6 2 2 16 q8 -12 14 -8 q2 8 -14 8 z" ${S(C.pink)}/>
      <path d="M80 56 q-8 -10 -2 -13 q5 2 2 13 q6 -10 11 -7 q2 6 -11 7 z" ${S(C.sky)}/>
      ${T(66, 74, 14, 'FREE', C.green)}`,
    // 三枚金币
    coin3: () => `
      ${coin(30, 52, 14)}${coin(52, 40, 14)}${coin(72, 56, 14)}
      ${spark(20, 22, 5)}${spark(84, 26, 4)}${T(52, 18, 14, '+3', C.gold)}`,
    // 一扇纸币加金币
    coin5: () => `
      <rect x="14" y="26" width="40" height="22" rx="2" ${S(C.lime)} transform="rotate(-18 34 37)"/>
      <rect x="22" y="28" width="40" height="22" rx="2" ${S(C.lime)} transform="rotate(-4 42 39)"/>
      <circle cx="42" cy="39" r="5" ${S(C.green, 1.2)}/>
      ${coin(68, 54, 13)}${coin(82, 34, 10)}${T(30, 72, 15, '+5', C.gold)}`,
    // 屋檐滴金币进存钱罐
    coinDrip: () => `
      <path d="M8 18 L50 6 L92 18 Z" ${S(C.gray)}/><rect x="14" y="18" width="72" height="6" ${S(C.white)}/>
      ${coin(36, 34, 6)}${coin(50, 44, 6)}
      <ellipse cx="54" cy="64" rx="24" ry="14" ${S(C.pink)}/><rect x="48" y="50" width="12" height="3" rx="1" fill="${K}"/>
      <circle cx="74" cy="60" r="5" ${S(C.pink)}/>${eyes(66, 58, 5, 1.3)}
      <path d="M38 76 v4 M68 76 v4" ${L(K, 3)}/>${T(18, 72, 13, '×7', C.gold)}`,
    // 空钱袋 + 降落伞补给箱
    emergency: () => `
      <path d="M50 10 q-22 0 -26 16 h52 q-4 -16 -26 -16 z" ${S(C.red)}/>
      <path d="M24 26 L44 44 M76 26 L56 44 M50 26 V44" ${L(K, 1.4)}/>
      <rect x="40" y="42" width="20" height="16" rx="2" ${S(C.wood)}/>${T(50, 55, 10, '+6', C.white)}
      <path d="M12 74 q-4 -16 8 -18 h6 q12 2 8 18 z" ${S(C.brown)}/><path d="M16 56 l12 0" ${L(K, 2)}/>
      ${sweat(38, 62, 1)}${T(84, 70, 16, '!', C.red)}`,
    // 悬赏海报
    bounty: () => `
      <rect x="18" y="8" width="54" height="66" rx="2" ${S(C.paper)}/>
      <circle cx="45" cy="12" r="3" ${S(C.red, 1.2)}/>
      ${T(45, 25, 9, 'WANTED', C.brown)}
      ${plane(45, 44, 0, 0.9, C.blue)}
      <rect x="26" y="56" width="38" height="12" rx="2" ${S(C.white, 1.2)}/>${T(45, 66, 10, '+5', C.gold)}
      ${coin(84, 60, 9)}`,
    // 恶魔从小钱袋里拎金币，对大金库发抖
    bully: () => `
      <circle cx="30" cy="38" r="15" ${S(C.purple)}/><path d="M18 26 l-4 -10 l9 6 M42 26 l4 -10 l-9 6" ${S(C.purple, 1.4)}/>
      <path d="M23 34 l5 2 M37 34 l-5 2" ${L(K, 1.8)}/><path d="M24 44 q6 4 12 0" ${L(K, 1.6)}/>
      <path d="M44 48 q8 2 10 10" ${L(K, 2)}/>
      <path d="M48 74 q-6 -12 6 -14 h6 q10 2 6 14 z" ${S(C.wood)}/>${coin(60, 52, 6)}
      <rect x="74" y="30" width="22" height="44" rx="3" ${S(C.gray)}/><circle cx="85" cy="52" r="5" ${S(C.dark)}/>
      ${sweat(70, 20, 1)}`,
    // 聚光灯下和小飞机跳舞，终点旗在前
    lastDance: () => `
      <path d="M38 0 L18 76 H62 Z" fill="${C.yellow}" opacity=".35"/>
      ${plane(40, 46, -20, 1.1, C.pink)}
      <path d="M22 60 q6 -8 12 0 M48 66 q6 -8 12 0" ${L(C.purple, 1.6)}/>
      <line x1="78" y1="20" x2="78" y2="72" ${L(K, 2)}/>
      <path d="M78 20 h16 v12 h-16 z" ${S(C.white)}/><rect x="78" y="20" width="8" height="6" fill="${K}"/><rect x="86" y="26" width="8" height="6" fill="${K}"/>
      ${coin(66, 70, 6)}${spark(12, 18, 4)}`,
    // 两架飞机接力：一架进终点，一架起飞
    teamwork: () => `
      <rect x="6" y="56" width="30" height="20" rx="3" ${S(C.gray)}/>
      ${plane(24, 46, -35, 0.9, C.green)}
      ${plane(72, 22, 0, 0.9, C.green)}
      <path d="M30 40 q20 -24 34 -18" ${L(C.yellow, 2)} stroke-dasharray="3 3"/>
      <path d="M86 10 v22" ${L(K, 2)}/><path d="M86 10 h10 v8 h-10 z" ${S(C.red, 1.2)}/>
      ${T(60, 72, 13, '+1', C.green)}`,
    // 四色十字路口，飞机穿到对面
    hub: () => `
      <rect x="40" y="4" width="20" height="36" ${S(C.green)}/><rect x="40" y="44" width="20" height="36" ${S(C.blue)}/>
      <rect x="4" y="32" width="36" height="20" ${S(C.yellow)}/><rect x="60" y="32" width="36" height="20" ${S(C.red)}/>
      <circle cx="50" cy="42" r="10" ${S(C.white)}/>
      <path d="M20 42 H80" ${L(K, 2)} stroke-dasharray="3 3"/>${head(82, 42, 0)}
      ${plane(72, 42, 0, 0.6, C.purple)}${spark(50, 42, 5, C.yellow)}`,
    // 终点被大铁门锁上
    despair: () => `
      <path d="M50 8 L90 44 H10 Z" ${S(C.yellow)}/>
      <rect x="22" y="40" width="56" height="36" rx="2" ${S(C.gray)}/>
      <path d="M32 40 v36 M44 40 v36 M56 40 v36 M68 40 v36" ${L(C.dark, 2)}/>
      <path d="M44 52 v-6 a6 6 0 0 1 12 0 v6" ${L(K, 2.4)}/><rect x="41" y="52" width="18" height="14" rx="2" ${S(C.gold)}/>
      ${plane(92, 68, 180, 0.55, C.blue)}${sweat(84, 54, 0.8)}`,
    // 叉腰做鬼脸，骰子全不是 6
    spite: () => `
      <circle cx="34" cy="32" r="17" ${S(C.yellow)}/>
      <path d="M25 28 l5 2 M43 28 l-5 2" ${L(K, 1.8)}/>
      <path d="M28 40 q6 -4 12 0" ${L(K, 1.6)}/><path d="M32 41 q2 6 4 0" ${S(C.red, 1.2)}/>
      <path d="M50 22 l8 -6 M52 30 l10 -2" ${L(C.red, 2)}/>
      ${die(56, 46, 16, 1, -12)}${die(74, 50, 16, 3, 10)}${die(64, 64, 14, 2, 4)}
      ${coin(14, 66, 8)}`,
    // 四叶草插在转盘正中，指针停在最大的一格
    sure: () => `
      <circle cx="46" cy="44" r="30" ${S(C.paper)}/>
      <path d="M46 44 L46 14 A30 30 0 0 1 72 29 Z" ${S(C.gold)}/>
      <path d="M46 44 L72 29 A30 30 0 0 1 72 59 Z" ${S(C.sky)}/>
      <path d="M46 44 L72 59 A30 30 0 0 1 46 74 Z" ${S(C.pink)}/>
      <path d="M46 44 L46 74 A30 30 0 0 1 20 59 Z" ${S(C.lime)}/>
      <path d="M46 44 L20 59 A30 30 0 0 1 20 29 Z" ${S(C.gray)}/>
      <path d="M46 44 L20 29 A30 30 0 0 1 46 14 Z" ${S(C.yellow)}/>
      <path d="M46 6 l-5 -6 h10 z" ${S(C.red)}/>
      <circle cx="40" cy="38" r="6" ${S(C.green)}/><circle cx="52" cy="38" r="6" ${S(C.green)}/>
      <circle cx="40" cy="50" r="6" ${S(C.green)}/><circle cx="52" cy="50" r="6" ${S(C.green)}/>
      <path d="M46 44 q6 14 2 24" ${L(C.green, 2.4)}/>${spark(84, 18, 6)}${spark(88, 64, 4)}`,
    // 跷跷板一头堆 8 枚金币，另一头只有 3 枚，骰子在中间
    bet: () => `
      <path d="M8 58 L92 34" ${L(C.dark, 4)}/><path d="M50 46 l-8 26 h16 z" ${S(C.gray)}/>
      ${coin(16, 48, 8)}${coin(16, 36, 8)}${coin(28, 44, 8)}
      ${coin(82, 26, 8)}${T(18, 18, 14, '8', C.gold)}${T(82, 12, 14, '3', C.gold)}
      ${die(50, 26, 16, 5, -14)}${sweat(66, 54, 0.8)}`,
    // 信用卡刷出去，金币后面拖着红色的负号
    credit: () => `
      <rect x="10" y="18" width="58" height="38" rx="5" ${S(C.sky)} transform="rotate(-10 39 37)"/>
      <path d="M12 30 L68 20" ${L(C.dark, 6)}/>
      <rect x="20" y="38" width="12" height="9" rx="1.5" ${S(C.gold)} transform="rotate(-10 26 42)"/>
      ${coin(74, 62, 11)}${coin(56, 70, 8)}
      <path d="M80 30 h14" ${L(C.red, 4)}/>${spark(88, 46, 4)}`,

    // ---- 第十一批 ----
    // 两架飞机用一条链子拴在一起，并排往前飞
    link: () => `
      ${speed(2, 20, 3, 10, 6)}${speed(2, 52, 3, 10, 6)}
      ${plane(34, 26, 0, 1, C.blue)}${plane(34, 58, 0, 1, C.red)}
      <path d="M44 28 q12 14 0 28" ${L(C.dark, 2.2)} stroke-dasharray="4 3"/>
      <g transform="rotate(-35 72 42)"><rect x="58" y="36" width="17" height="11" rx="5.5" ${L(C.dark, 4)}/><rect x="69" y="36" width="17" height="11" rx="5.5" ${L(C.dark, 4)}/></g>
      ${spark(88, 12, 5)}`,
    // 天平两边堆着一样多的金币
    equal: () => `
      <path d="M50 16 v50" ${L(C.dark, 3)}/><path d="M34 70 h32" ${L(C.dark, 4)}/>
      <path d="M14 22 h72" ${L(C.dark, 3)}/><circle cx="50" cy="16" r="4" ${S(C.gold)}/>
      <path d="M14 22 l-9 22 M14 22 l9 22 M86 22 l-9 22 M86 22 l9 22" ${L(C.gray, 1.4)}/>
      <path d="M2 44 q12 9 24 0 z" ${S(C.wood)}/><path d="M74 44 q12 9 24 0 z" ${S(C.wood)}/>
      ${coin(14, 38, 6)}${coin(14, 30, 6)}${coin(86, 38, 6)}${coin(86, 30, 6)}
      ${badge(50, 52, 9, '=', C.lime, 14)}`,
    // 云里下雨刮风，飞机被风吹着走，牌子上写 1~20
    wind: () => `
      <path d="M16 30 q-10 0 -10 -8 q0 -9 10 -8 q2 -9 13 -8 q9 -8 19 1 q12 -2 13 8 q8 2 6 9 z" ${S(C.white)}/>
      <line x1="18" y1="36" x2="14" y2="46" ${L(C.blue, 2)}/><line x1="30" y1="36" x2="26" y2="50" ${L(C.blue, 2)}/><line x1="42" y1="36" x2="38" y2="46" ${L(C.blue, 2)}/><line x1="54" y1="36" x2="50" y2="50" ${L(C.blue, 2)}/>
      <path d="M50 70 q14 -12 30 -4 q-12 -2 -16 6 q10 -2 12 6" ${L(C.sky, 3)}/>
      ${plane(28, 64, -8, 0.9, C.green)}
      ${badge(82, 24, 12, '1~20', C.yellow, 6.2)}`,
    // 放大镜照着摊开的手牌，问号变成了看得见的卡
    reveal: () => `
      ${card(8, 20, 26, 36, -14, C.gray, T(21, 44, 16, '?', C.white))}
      ${card(26, 24, 26, 36, 4, C.orange, die(32, 34, 14, 5))}
      <circle cx="66" cy="38" r="17" ${S(C.ice)} fill-opacity=".55"/>
      <line x1="78" y1="51" x2="92" y2="68" ${L(C.dark, 7)}/>
      ${eyes(66, 36, 9, 2.2)}${spark(90, 12, 5)}`,
    // 一朵乌云下两个人手拉手一起淋雨
    together: () => `
      <path d="M28 20 q-9 0 -9 -6 q0 -7 9 -6 q3 -7 13 -5 q8 -5 14 3 q9 0 9 7 q0 7 -9 7 z" ${S(C.gray)}/>
      <line x1="32" y1="26" x2="29" y2="34" ${L(C.blue, 2)}/><line x1="44" y1="26" x2="41" y2="34" ${L(C.blue, 2)}/><line x1="56" y1="26" x2="53" y2="34" ${L(C.blue, 2)}/>
      <circle cx="30" cy="44" r="8" ${S(SKIN)}/>${eyes(30, 43, 5, 1.3)}${frown(30, 47, 5)}
      <circle cx="62" cy="44" r="8" ${S(SKIN)}/>${eyes(62, 43, 5, 1.3)}${frown(62, 47, 5)}${sweat(73, 38, 0.8)}
      <path d="M30 52 v14 M30 66 l-6 10 M30 66 l6 10 M62 52 v14 M62 66 l-6 10 M62 66 l6 10" ${L()}/>
      <path d="M30 57 l-8 7 M30 57 Q46 68 62 57 M62 57 l8 7" ${L()}/>
      ${heart(46, 68, 5)}`,
    // 扫帚把炸弹和金币一起扫出去
    sweep: () => `
      <line x1="18" y1="6" x2="46" y2="50" ${L(C.wood, 5)}/>
      <path d="M40 46 l16 -10 l14 22 q-8 10 -22 12 z" ${S(C.yellow)}/>
      <path d="M48 54 l10 -6 M52 60 l12 -7 M56 66 l10 -6" ${L(C.wood, 1.4)}/>
      ${speed(70, 34, 3, 10, 6)}
      <circle cx="86" cy="62" r="8" ${S(C.dark)}/><path d="M90 55 q4 -6 8 -4" ${L(C.orange, 2)}/>
      ${coin(14, 66, 6)}${spark(88, 14, 5)}`,
    // 一手牌，绕着两个箭头转一圈换成新的
    refresh: () => `
      ${card(24, 24, 22, 32, -14, C.gray)}${card(39, 22, 22, 32, 0, C.lime)}${card(54, 24, 22, 32, 14, C.sky)}
      <path d="M14 48 A36 32 0 0 1 72 12" ${L(C.green, 3.5)}/>${head(72, 12, -15, C.green, 6)}
      <path d="M88 36 A36 32 0 0 1 30 74" ${L(C.blue, 3.5)}/>${head(30, 74, 165, C.blue, 6)}
      ${spark(90, 12, 5)}${spark(10, 70, 4)}`,
    // 一只手从旁边伸过来，把半空中弹出的卡一把抓走
    disarm: () => `
      <circle cx="20" cy="40" r="9" ${S(SKIN)}/>${eyes(20, 39, 5, 1.4)}${frown(20, 44, 5)}${sweat(30, 32, 0.8)}
      <path d="M20 49 v14 M20 63 l-6 12 M20 63 l6 12 M20 54 l12 -8" ${L()}/>
      ${card(50, 20, 22, 32, 12, C.orange, T(61, 40, 14, "?", C.white))}
      <path d="M32 46 Q44 30 50 30" ${L(C.gray, 1.6)} stroke-dasharray="3 3"/>
      <path d="M96 30 h-18 l-10 -6 l-4 4 l8 6 l-8 2 l0 5 l12 -1 l2 8 h18" ${S(SKIN)}/>
      ${speed(82, 52, 3, 10, 6)}${spark(70, 8, 5)}`,
    // 抽卡格上的飞机被冻住，地上贴着一张“请离开”的告示
    evict: () => `
      <rect x="10" y="50" width="44" height="26" rx="4" ${S(C.yellow)}/>${card(32, 63, 12, 16, 0, C.white)}
      <rect x="18" y="22" width="28" height="28" rx="6" ${S(C.ice)} fill-opacity=".6"/>
      ${plane(32, 36, -90, 0.55, C.red)}
      <rect x="60" y="14" width="32" height="40" rx="3" ${S(C.white)}/>
      <circle cx="76" cy="30" r="10" ${S(C.red)}/><line x1="69" y1="37" x2="83" y2="23" ${L(C.white, 3)}/>
      <path d="M66 46 h20" ${L(C.dark, 2)}/><line x1="76" y1="54" x2="76" y2="78" ${L(C.wood, 4)}/>
      ${spark(14, 12, 4)}`,
    // 小人闭着眼喝茶；身边的冰冻、炸弹、禁言等效果都“噗”地化成虚线，什么事也没有
    calm: () => `
      <g opacity=".75">
        <circle cx="14" cy="18" r="10" ${L(C.gray, 1.8)} stroke-dasharray="3 3"/>${snow(14, 18, 5, C.sky)}
        <circle cx="86" cy="18" r="10" ${L(C.gray, 1.8)} stroke-dasharray="3 3"/><circle cx="85" cy="20" r="4.5" ${S(C.gray, 1.2)}/><path d="M88 16 q2 -4 5 -2" ${L(C.gray, 1.5)}/>
        <circle cx="89" cy="50" r="9" ${L(C.gray, 1.8)} stroke-dasharray="3 3"/>${T(89, 54, 11, '?', C.gray)}
        <circle cx="11" cy="50" r="9" ${L(C.gray, 1.8)} stroke-dasharray="3 3"/><path d="M7.5 46.5 l7 7 M14.5 46.5 l-7 7" ${L(C.gray, 2)}/>
      </g>
      <ellipse cx="50" cy="73" rx="27" ry="5" ${S(C.purple)}/>
      <path d="M33 71 Q34 48 50 48 Q66 48 67 71 Q50 76 33 71 Z" ${S(C.lime)}/>
      <circle cx="50" cy="33" r="16" ${S(SKIN)}/>
      <path d="M34 31 Q35 15 50 15 Q65 15 66 31 Q58 27 52 22 Q45 28 34 31 Z" ${S(C.dark)}/>
      <path d="M40 34 q3 3 6 0 M54 34 q3 3 6 0" ${L(K, 1.8)}/>${cheeks(50, 39, 21)}${smile(50, 41, 6)}
      <path d="M43 56 h14 l-2 10 h-10 z" ${S(C.white)}/><path d="M43.8 59.5 h12.4" ${L(C.green, 2)}/>
      <circle cx="42" cy="62" r="3.4" ${S(SKIN)}/><circle cx="58" cy="62" r="3.4" ${S(SKIN)}/>
      <path d="M47 53 q-2 -2 0 -4 M53 53 q2 -2 0 -4" ${L(C.white, 1.6)}/>
      ${spark(28, 8, 4)}${spark(73, 7, 4)}`,
  };

  /** 外圈白边：同一幅画先用白色粗线描一遍 */
  function sticker(inner) {
    const outline = inner
      .replace(/stroke="[^"]*"/g, '')
      .replace(/stroke-width="[^"]*"/g, '')
      .replace(/stroke-dasharray="[^"]*"/g, '')
      .replace(/fill="(?!none)[^"]*"/g, '')
      .replace(/fill-opacity="[^"]*"/g, '')
      .replace(/opacity="[^"]*"/g, '');
    return `<g stroke="#fff" stroke-width="7" fill="#fff" stroke-linejoin="round" stroke-linecap="round">${outline}</g>${inner}`;
  }

  const cache = {};
  function svg(id) {
    if (!ART[id]) return null;
    if (!cache[id]) cache[id] = `<svg class="art" viewBox="-4 -4 108 88" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${sticker(ART[id]())}</svg>`;
    return cache[id];
  }

  const api = { svg, ids: Object.keys(ART) };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else { root.FXQ = root.FXQ || {}; root.FXQ.Art = api; }
})(typeof window !== 'undefined' ? window : globalThis);
