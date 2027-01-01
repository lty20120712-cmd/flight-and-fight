/*
 * 飞行棋规则引擎（纯逻辑，无界面）
 * - 所有行动都在 state 的副本上进行，原 state 不变；方便以后放到联机服务器上运行。
 * - 骰子点数由外部传入；卡池抽卡、宝箱位置、倍率这些随机数用 state.rng（带种子的随机数），可复现。
 * - 行动执行过程中可能需要玩家做决定（要不要用“无懈可击”、二选一、弃牌），
 *   所以行动写成生成器：遇到需要决定的地方 yield 一个“提问”，外部回答后继续。
 *   start() 用于界面逐步驱动；resolve() 用默认回答一次跑完（测试、电脑模拟用）。
 *
 * 飞机位置用“进度” p 表示（每种颜色各自从 0 数起）：
 *   -1        停机坪（机库）
 *    0        起飞点
 *    1 .. 49  公共外圈（1 = 本色第一格，49 = 本色终点跑道入口）
 *   50 .. 54  终点跑道 L1..L5
 *   55        终点格（完成）
 *  150 ..152  外圈相对第 50..52 格：已经过了本色入口（错过跑道、被传送、倒着走），顺时针再绕一圈
 *  200 + 10k + j  第 k 种颜色（ORDER）的跑道 L(j+1)：“入乡随俗”拐进了别家跑道
 * 错过跑道的飞机（“借过一下”从入口格跳走）回到进度 1，再绕一圈。
 *
 * 以上数字是经典地图的。自制地图（地图编辑器导出的）外圈格数、入口、虚线、抽卡格都可以不同：
 * 对局状态里带着 s.map，useMap() 把下面这些量换成那张地图的；没有 s.map 就是经典地图。
 * start / resolve / createGame 等入口会自己切换；直接用 ringNumber 这类不带状态的函数前，先保证切到了对的地图。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else (root.FXQ = root.FXQ || {}).Engine = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  let RING = 52;          // 外圈格数（随地图）
  const HANGAR = -1;
  const TAKEOFF = 0;
  let ENTRY = 49;         // 本色跑道入口（外圈上，随地图；四色相同）
  let LANE_START = 50;    // 跑道 L1
  /** 版本号：主版本.卡片批次.小改动（第二位要先和用户确认，最后一位小改动自己加） */
  const VERSION = '1.2.5';
  let LANE_LEN = 5;        // 终点跑道几格（自制地图 3~8，四家相同）
  let FINISH = 55;        // 终点格
  const LAP = 100;        // 150..152：外圈相对第 50..52 格
  const FOREIGN = 200;    // 别家跑道
  const JUMP = 4;         // 同色跳格距离
  let FLY = { red: [17, 29], blue: [17, 29], yellow: [17, 29], green: [17, 29] };   // 各色虚线的起点、终点（进度，随地图）
  const PLANES = 4;
  const HAND_MAX = 8;
  const START_HAND = 3;
  let CARD_CELLS = [10, 23, 36, 49];   // 停在这里抽 2 选 1
  const CHEST_EVERY = 10;                // 每 10 轮生成一个宝箱
  const SHOP_CELLS = 3;                  // 开局随机 3 个外圈格做卡片商店格：停上去 6 选 1
  const FORTS_OPEN = 2;                  // L3 据点格：每轮 4 个里随机开放 2 个，停上去得 1 张卡
  const L3 = 2;                          // 跑道第 3 格（j = 2）
  const LAP_PLANE = 3;                   // 可选规则“4号机跑两圈”：只对 4 号机（序号 3）生效
  const LAPS = 2;                        // 第 2 次经过自家跑道入口才拐进去
  const CRASH_POWER = 100;               // FAF：撞子时撞击者对被撞飞机的主人造成 100 点攻击
  const GONE = -2;                       // 我怎么飞起来了：飞机变成永久灵魂，本体不在棋盘上（不算在途，也不在机库）
  // ---- 金币 ----
  const START_COINS = 2;                 // 开局每人 2 金币
  const PITY_COINS = 5;                  // 补偿可以选 5 金币（或一张卡）
  const COINS_EVERY = 5;                 // 每 5 轮外圈随机出现一堆金币（2/3/4 枚）
  const STORE_SIZE = 8;                  // 商店格、便携商店：随机 8 张卡，按价值卖
  const SELL_PRICE = 1;                  // 在商店卖卡：每张 1 金币
  /** 交易所促销价：价值 2–3 → 1 金币，4–5 → 2 金币，6 及以上 → 3 金币 */
  const promoPrice = (card) => { const v = valueOf(card); return v >= 6 ? 3 : v >= 4 ? 2 : 1; };
  /** 商店随机折扣：60% 原价、20% −25%、12% −50%、6% −75%、2% −100% */
  const DISCOUNTS = [[0.6, 0], [0.2, 25], [0.12, 50], [0.06, 75], [0.02, 100]];
  /** 打折后的价格：四舍五入（0.5 进位），除 −100% 外至少 1 */
  const discounted = (value, off) => (off >= 100 ? 0 : Math.max(1, Math.round(value * (100 - off) / 100)));
  const DOLE_MAX = 5;                    // 低保：交易所开门前金币不多于 5 枚的玩家
  const DOLE_COINS = 2;                  // 得 2 金币
  const MUTE_SHORT = 5;                  // 有懈可击：弃掉了无懈可击 / 反弹时禁 5 轮（否则按卡上的 7 轮）
  const ROB_LIMIT = 5;                   // 欺软怕硬：只能选金币少于 5 枚的玩家

  // 顺时针顺序：红(右下) → 蓝(左下) → 黄(左上) → 绿(右上)
  const ORDER = ['red', 'blue', 'yellow', 'green'];
  const COLORS = {
    red:    { key: 'red',    letter: 'R', name: '红', first: 1 },
    blue:   { key: 'blue',   letter: 'B', name: '蓝', first: 14 },
    yellow: { key: 'yellow', letter: 'Y', name: '黄', first: 27 },
    green:  { key: 'green',  letter: 'G', name: '绿', first: 40 },
  };

  /*
   * 卡片数据都写在这里，游戏不读 卡片表.xlsx。
   * 卡片表只是设计用的：在表上写新卡或改卡，再按表上的设计在这里和下面的玩法代码里实现。
   * 键名 = 卡片表里的“代码ID”。
   * target：none 无需选择 / value 选点数 / player 选玩家 / cell 选外圈格 / cell2 两个相邻外圈格 / ownPiece 自家棋子 / enemyPiece 对方棋子
   *         fight 先选自家飞机再选对方飞机 / swap 外圈上的自家飞机 + 外圈上的对方飞机
   *         piece 场上任意飞机 / effect 生效中的卡 / handCard 自己的手牌 / user 卡片的使用者（反弹）。实际怎么选以 cardOptions 为准
   * dur：持续的“轮”数（没有则是一次性）；turnOnly：只在目标自己的回合有效
   * cat：dice 骰子 / move 移动 / attack 攻击 / guard 防御 / res 资源 / func 功能 / trap 陷阱（只影响卡面颜色）
   * brief：简略说明（出牌、选卡、商店等地方显示，不写轮数，由界面另外标）；desc：功能（卡片详情页、鼠标悬停）；note：补充说明（只在卡片详情页）
   */
  const CARDS = {
    remote: {
      no: 1, name: "遥控骰子", icon: "🎮", cat: "dice", count: 9, target: "value",
      brief: "自定义下一次骰子点数",
      desc: "下次掷骰的点数由自己定（1~6）",
      note: "定的是点数不是步数，照常吃步数加成；没有在途飞机时定 6 可以起飞。优先于“步步为营”“六六大顺”。",
    },
    half: {
      no: 2, name: "胜天半子", icon: "🌗", cat: "move", count: 6, target: "none", dur: 3,
      brief: "50%步数加成",
      desc: "3轮内，步数加成 +50%",
      note: "加算：与其他百分比加成相加。步数 = [点数 + 点数×加成合计 + 固定步数] × 乘算倍率，向上取整。能否起飞只看骰子点数。",
    },
    far: {
      no: 3, name: "远走高飞", icon: "🚀", cat: "move", count: 5, target: "none", dur: 3,
      brief: "有概率获得2倍或3倍步数加成",
      desc: "3轮内，每次掷骰后随机获得步数加成：+0%（1/4）、+100%（1/2）、+200%（1/4）",
      note: "每次掷骰单独抽。加算：与其他百分比加成相加。",
    },
    again: {
      no: 4, name: "再来一次！", icon: "🔁", cat: "dice", count: 10, target: "none",
      brief: "再掷一次骰子",
      desc: "本回合可以再掷一次骰子",
      note: "在跳格、飞行之后发生，再掷后仍可跳格、飞行。可与“再来三次”叠加。",
    },
    untouch: {
      no: 5, name: "无法选中", icon: "🫥", cat: "guard", count: 8, target: "none", dur: 3, react: true,
      brief: "免除碰撞",
      desc: "免除一次碰撞；或3轮内自家飞机不会被碰撞",
      note: "被撞时使用（不占回合开始的 2 张名额）免除这一次；回合开始使用则持续 3 轮。",
    },
    skip: {
      no: 6, name: "冰冰冰！", icon: "❄️", cat: "attack", count: 8, target: "player",
      brief: "跳过1回合",
      desc: "选一名玩家，跳过他本轮的回合",
      note: "可对自己使用：立即跳过本回合。",
    },
    detour: {
      no: 7, name: "借过一下", icon: "↪️", cat: "move", count: 5, target: "none", dur: 3,
      brief: "自家飞机落在任何外圈格都触发跳格",
      desc: "3轮内，自家飞机落在任何外圈格都触发跳格",
      note: "跳到前方下一个本色格；落在本色虚线起点照常飞行。各色跑道入口格（抽卡格）不跳格。",
    },
    block: {
      no: 8, name: "闲人止步", icon: "🚧", cat: "trap", count: 9, target: "cell",
      brief: "放置一个路障",
      desc: "在一个外圈格放路障（陷阱）：飞机经过或停在这里时必须停下，结束回合",
      note: "触发后消失。跳格、飞行越过不触发，落点是路障则触发。被拦下照常撞子、开宝箱，但不再跳格飞行，剩余掷骰作废。自家飞机也会被拦。",
    },
    ice: {
      no: 9, name: "冰冻三尺", icon: "🧊", cat: "trap", count: 6, target: "cell",
      brief: "放置一个冰障",
      desc: "在一个外圈格放冰障（陷阱）：效果同路障，被拦的飞机下回合还不能移动",
      note: "触发后消失。其余同“闲人止步”。",
    },
    promote: {
      no: 10, name: "飞黄腾达", icon: "⭐", cat: "move", count: 2, target: "ownPiece",
      brief: "直接传送到终点跑道",
      desc: "把一架在场的自家飞机移到自家终点跑道第一格",
      note: "只能选起飞点或外圈上的飞机；被冰住的不能选。",
    },
    strike: {
      no: 11, name: "降维打击", icon: "💥", cat: "attack", count: 2, target: "enemyPiece",
      brief: "对任意一架对方飞机施加一次碰撞",
      desc: "对任意一架对方飞机施加一次碰撞",
      note: "起飞点、外圈、跑道上的都能选，不能选自家飞机。可被“无法选中”防御。",
    },
    draw2: {
      no: 12, name: "多多益善", icon: "🃏", cat: "res", count: 7, target: "none",
      brief: "抽两张卡",
      desc: "抽两张卡",
      note: "",
    },
    ones: {
      no: 13, name: "步步为营", icon: "🐢", cat: "dice", count: 6, target: "player", dur: 3,
      brief: "目标每次掷骰都只会掷出 1",
      desc: "3轮内，目标每次掷骰都只会掷出 1",
      note: "可对自己或他人使用，对他人从其下一回合起算。与“六六大顺”作用于同一人时，后用的覆盖先用的。",
    },
    sixes: {
      no: 14, name: "六六大顺", icon: "🎲", cat: "dice", count: 6, target: "player", dur: 3,
      brief: "目标每次掷骰都只会掷出 6",
      desc: "3轮内，目标每次掷骰都只会掷出 6",
      note: "可对自己或他人使用，但不能对特性是“守旧者”的玩家使用。掷 6 不续掷。与“步步为营”作用于同一人时，后用的覆盖先用的。",
    },
    again3: {
      no: 15, name: "再来三次", icon: "🔂", cat: "dice", count: 5, target: "none", dur: 3,
      brief: "每回合可以再掷一次骰子",
      desc: "3轮内，每回合可以再掷一次骰子",
      note: "在跳格、飞行之后发生，再掷后仍可跳格、飞行。",
    },
    invest: {
      no: 16, name: "长远投资", icon: "💰", cat: "res", count: 4, target: "player", turnOnly: true,
      brief: "根据掷出点数获得卡片，但回合内不移动",
      desc: "目标在自己的回合掷骰后不移动，改为获得与点数相同张数的卡",
      note: "可对自己或他人使用。只在目标自己的一个回合内有效，掷几次就得几次卡；别人在目标回合里掷骰不触发。",
    },
    nullify: {
      no: 17, name: "无懈可击", icon: "🚫", cat: "guard", count: 9, target: "none", dur: 1, react: true,
      brief: "作废卡片效果",
      desc: "作废一张刚打出的卡或一次陷阱效果；或1轮内自己受到的卡片效果全部作废",
      note: "持续多轮的卡只能在打出时作废，生效期间不能。可以作废另一张“无懈可击”。基础卡不能被作废。被动使用不占 2 张名额。",
    },
    second: {
      no: 18, name: "第二条路", icon: "✈️", cat: "func", count: 5, target: "none",
      brief: "起飞第二架飞机",
      desc: "自家已有飞机在场时，再从机库起飞一架",
      note: "机库里要还有飞机。场上有多架自家飞机时，每回合仍只走一架。",
    },
    recycle: {
      no: 19, name: "循环利用", icon: "♻️", cat: "res", count: 4, target: "effect",
      brief: "消除一个效果并占为己有",
      desc: "复制场上一个效果对应的卡收入手牌，并去掉这个效果",
      note: "经济大萧条只去掉一名玩家身上的。复制的卡不占卡池数量。不能拿陷阱。",
    },
    boost: {
      no: 20, name: "一鼓作气", icon: "💪", cat: "move", count: 5, target: "none",
      brief: "根据机库飞机数提供步数加成",
      desc: "本回合步数 × 自家机库剩余飞机数",
      note: "乘算：先算完所有加算再乘。例：掷 6，远走高飞 +200%、胜天半子、快人一步、机库 3 架 → [6 + 6×250% + 3] × 3 = 72。",
    },
    sleep: {
      no: 21, name: "你睡着了？", icon: "💤", cat: "attack", count: 3, target: "player", dur: 3,
      brief: "让目标进入梦游状态",
      desc: "3轮内，目标只能掷骰：不能使用、获得卡片，身上其他持续卡也失效",
      note: "相当于只会掷骰的人机：走到宝箱、补给格得不到卡，但会触发陷阱；不能拐入自家终点跑道（可能因此错过）。",
    },
    hide: {
      no: 22, name: "隐形涂装", icon: "👻", cat: "guard", count: 6, target: "piece", dur: 5,
      brief: "让一架飞机进入隐身状态",
      desc: "5轮内，一架场上飞机不能被卡片选中，也不会被碰撞",
      note: "不会触发陷阱，照常开宝箱、领卡。",
    },
    mute: {
      no: 23, name: "有懈可击", icon: "🔇", cat: "guard", count: 5, target: "player", dur: 7,
      brief: "压制“无懈可击”和“反弹”",
      desc: "目标手里有“无懈可击”或“反弹”：弃掉一张，5轮内不能使用这两种卡；没有：7轮内不能使用",
      note: "两种都有时随机弃一张。主动、被动使用都禁止。这张卡不能被“无懈可击”和“反弹”作用。",
    },
    backfire: {
      no: 24, name: "适得其反", icon: "🙃", cat: "dice", count: 6, target: "player", dur: 3,
      brief: "目标算出的步数 ≥4 时改为走 0 步",
      desc: "3轮内，目标算出的步数 ≥4 时改为走 0 步",
      note: "只改步数，不改骰子点数。",
    },
    teleport: {
      no: 25, name: "传送机", icon: "🌀", cat: "move", count: 3, target: "piece",
      brief: "把一架场上飞机传送到任意外圈格",
      desc: "把一架场上飞机传送到任意外圈格",
      note: "落点可触发碰撞、宝箱、补给、陷阱，不触发跳格、飞行。",
    },
    nogo: {
      no: 26, name: "你不许走", icon: "✋", cat: "attack", count: 5, target: "player", react: true,
      brief: "作废一次机库起飞或终点到达",
      desc: "目标掷出的点数刚好能让飞机到终点，或场上无飞机时掷 6 准备起飞：让这次掷骰作废",
      note: "",
    },
    permit: {
      no: 27, name: "临时起飞许可", icon: "🛫", cat: "move", count: 5, target: "none", dur: 3, react: true,
      brief: "允许沿其他颜色飞行虚线起飞",
      desc: "自家飞机经过任意颜色的飞行虚线起点时，沿虚线飞行；或3轮内每次经过都飞行",
      note: "飞完若还有剩余步数，继续走。",
    },
    extend: {
      no: 28, name: "贪得无厌", icon: "⏳", cat: "func", count: 4, target: "effect",
      brief: "延长效果的持续时间",
      desc: "把场上一个效果再延长它原本的持续时间",
      note: "例如 3 轮的卡再延长 3 轮（现有卡为 1/3/5/7 轮）。",
    },
    steal: {
      no: 29, name: "拿来主义", icon: "🫳", cat: "res", count: 6, target: "player",
      brief: "随机抢走一名玩家的一张手牌",
      desc: "随机抢走一名玩家的一张手牌",
      note: "目标要有手牌。",
    },
    stealPro: {
      no: 30, name: "拿来主义·PRO版", icon: "🦅", cat: "res", count: 4, target: "player",
      brief: "抢走一名玩家的指定手牌",
      desc: "选一名玩家手里的一张卡，抢走它",
      note: "",
    },
    tired: {
      no: 31, name: "筋疲力尽", icon: "🥱", cat: "move", count: 5, target: "player", dur: 3,
      brief: "-50%步数加成",
      desc: "3轮内，目标步数加成 −50%",
      note: "加算：与其他百分比加成相加，合计最低 −100%。",
    },
    localize: {
      no: 32, name: "入乡随俗", icon: "🏠", cat: "func", count: 3, target: "ownPiece", react: true,
      brief: "将别家跑道视作自己的",
      desc: "自家飞机经过任意颜色的终点跑道路口时，拐入该跑道并视作自家跑道",
      note: "正着走、倒着走经过都能用，灵魂也能用。到达那条跑道的终点同样算完成；终点跑道上因此也可能发生碰撞。",
    },
    silence: {
      no: 33, name: "不敢高声语", icon: "🤐", cat: "attack", count: 4, target: "player", dur: 5,
      brief: "目标禁用卡片",
      desc: "5轮内，目标不能使用卡片",
      note: "已生效的持续卡照常生效。",
    },
    convert: {
      no: 34, name: "变废为宝", icon: "🪄", cat: "res", count: 5, target: "handCard",
      brief: "把一张手牌变成“遥控骰子”",
      desc: "把一张手牌变成“遥控骰子”",
      note: "不占卡池里“遥控骰子”的数量。",
    },
    whim: {
      no: 35, name: "随心所欲", icon: "🎯", cat: "dice", count: 2, target: "none", dur: 3,
      brief: "每次掷骰的点数都由自己定",
      desc: "3轮内，每次掷骰的点数都由自己定",
      note: "",
    },
    wrongway: {
      no: 36, name: "南辕北辙", icon: "🔙", cat: "move", count: 6, target: "piece", dur: 1,
      brief: "一架场上飞机临时反向移动",
      desc: "1轮内，一架场上飞机反向移动",
      note: "作用于飞机而非玩家。反向时仍可拐入自家终点跑道；不能选终点跑道上的飞机。",
    },
    uturn: {
      no: 37, name: "回头是岸", icon: "🔃", cat: "func", count: 4, target: "piece",
      brief: "一架场上飞机永久反向移动",
      desc: "一架场上飞机永久反向移动",
      note: "规则同“南辕北辙”。倒着走有时能抄近路。",
    },
    bomb: {
      no: 38, name: "要小心哦！", icon: "💣", cat: "trap", count: 7, target: "cell",
      brief: "放置一颗炸弹",
      desc: "在一个外圈格放炸弹（陷阱）：飞机停在这里时回到机库",
      note: "不算碰撞，“无法选中”挡不住。",
    },
    thin: {
      no: 39, name: "如履薄冰", icon: "⚠️", cat: "trap", count: 5, target: "cell2",
      brief: "放置一段险路",
      desc: "在两个相连的外圈格放险路（陷阱）：飞机停在上面时，下回合掷骰须大于 3，否则回到机库",
      note: "不算碰撞，“无法选中”挡不住。只看点数，与步数无关。",
    },
    bounce: {
      no: 40, name: "反弹", icon: "🪞", cat: "guard", count: 6, target: "user", react: true,
      brief: "反弹卡片给使用者",
      desc: "自己或自家飞机被卡片选中时，把效果转给出卡人（或其飞机）",
      note: "找不到合适对象时不能用（如出卡人场上没有飞机）。不能反弹陷阱。",
    },
    twoDice: {
      no: 41, name: "三心二意", icon: "🤔", cat: "dice", count: 5, target: "none", dur: 3,
      brief: "每次掷骰掷出两个点数，任选其一",
      desc: "3轮内，每次掷骰掷出两个点数，任选其一",
      note: "只能对自己用。与“随心所欲”“步步为营”“六六大顺”互相覆盖，后用的取代先用的；“遥控骰子”优先。选定的点数照常吃加成，选 6 可以起飞。",
    },
    swap: {
      no: 42, name: "乾坤大挪移", icon: "☯️", cat: "move", count: 3, target: "ownPiece",
      brief: "两家飞机交换位置",
      desc: "交换外圈上一架自家飞机和一架对方飞机的位置",
      note: "不能选隐形飞机。交换不算停下：不撞子、不跳格、不飞行、不开宝箱、不触发陷阱。不能被“反弹”。",
    },
    molt: {
      no: 43, name: "金蝉脱壳", icon: "🦋", cat: "guard", count: 5, target: "ownPiece", react: true,
      brief: "返回起点而非返回机库",
      desc: "自家飞机将回到机库时，改为回到自家起飞点",
      note: "只能在被询问时使用。撞子、降维打击、炸弹、险路等任何回机库的情况都适用；一张只救一架。起飞点上的飞机不会被普通撞子撞到。",
    },
    gift: {
      no: 44, name: "天上掉馅饼", icon: "🥧", cat: "res", count: 6, target: "cell",
      brief: "放置一个宝箱",
      desc: "在一个外圈格放宝箱，任何飞机停上去都能打开",
      note: "不能放在已有宝箱的格子和 10/23/36/49；可以和陷阱同格。放下时已在这一格的飞机不会打开它。",
    },
    rotate: {
      no: 45, name: "风水轮流转", icon: "🎡", cat: "func", count: 2, target: "none",
      brief: "所有玩家传递手牌",
      desc: "所有玩家把全部手牌交给顺时针下一位",
      note: "已排名和睡着（“你睡着了？”）的玩家不交也不收，传递时跳过。使用者其余手牌也要交出。超过 8 张须弃到 8 张。不能被“反弹”。",
    },
    fight: {
      no: 46, name: "你们为什么要打架", icon: "🥊", cat: "attack", count: 4, target: "fight",
      brief: "两架飞机进入拼点格斗",
      desc: "选一架对方飞机和一架自家飞机，双方进行拼点，胜利的一方撞击另一方",
      note: "撞击可被防御卡挡下。",
    },
    regret: {
      no: 47, name: "真是遗憾呢", icon: "😢", cat: "attack", count: 3, target: "player",
      brief: "失去一半手牌",
      desc: "目标失去一半手牌（向上取整）",
      note: "目标要有手牌。",
    },
    rampage: {
      no: 48, name: "所向披靡", icon: "🦏", cat: "attack", count: 3, target: "ownPiece", dur: 1,
      brief: "选中的自家飞机撞击经过的每一格",
      desc: "1轮内，选中的自家飞机撞击经过的每一格",
      note: "",
    },
    fake: {
      no: 49, name: "鱼目混珠", icon: "🐟", cat: "trap", count: 6, target: "cell",
      brief: "放置一个假宝箱",
      desc: "在一个外圈格放假宝箱（陷阱）：飞机停上去回到机库，其主人获得两张卡",
      note: "外观和普通宝箱一样，无法分辨。",
    },
    ascend: {
      no: 50, name: "一步登天", icon: "🪜", cat: "move", count: 6, target: "none",
      brief: "新进入终点跑道的自家飞机直接到达终点",
      desc: "本回合新进入终点跑道的自家飞机直接到达终点",
      note: "本来就在跑道上的不算；停在跑道入口（属于外圈）不算。灵魂拐进跑道也算，本体随之到终点。",
    },
    share: {
      no: 51, name: "有福同享", icon: "🍲", cat: "res", count: 7, target: "none",
      brief: "所有玩家抽一张卡",
      desc: "所有在场玩家各抽一张卡",
      note: "",
    },
    soul: {
      no: 52, name: "灵魂出窍", icon: "👤", cat: "func", count: 5, target: "ownPiece", dur: 3,
      brief: "原地复制一个临时灵魂",
      desc: "在一架自家飞机处生成灵魂；3轮内每回合多掷一次骰，必须用来移动灵魂；结束时可选择把本体传送到灵魂处",
      note: "灵魂相当于不能撞子、不能被卡片选中的隐形棋子：可开真宝箱、领补给、占据点，无视假宝箱；一步登天、入乡随俗对它照常生效。灵魂跟本体的朝向：本体回头是岸倒着走、用入乡随俗选了别家跑道，灵魂也一样；南辕北辙这类只管本回合的卡不影响灵魂。灵魂到达终点即视为本体到达。4号机的灵魂经过自家跑道入口，也算4号机经过一次。",
    },
    earlyBird: {
      no: 53, name: "笨鸟先飞", icon: "🐦", cat: "func", count: 5, target: "none", dur: 5,
      brief: "掷6可以起飞机库飞机",
      desc: "5轮内，掷出 6 时可以不走场上飞机，改为从机库起飞一架",
      note: "",
    },
    quick: {
      no: 54, name: "快人一步", icon: "⏩", cat: "move", count: 5, target: "none", dur: 3,
      brief: "每次步数 +3",
      desc: "3轮内，每次步数 +3",
      note: "加算：+3 与百分比加成一起先算，再乘乘算倍率（一鼓作气）。",
    },
    spirit: {
      no: 55, name: "我怎么飞起来了", icon: "🕊️", cat: "func", count: 2, target: "ownPiece",
      brief: "将飞机变为永久灵魂",
      desc: "把一架场上的自家飞机永久变成灵魂；每个灵魂每回合多掷一次骰，只能用来走它",
      note: "灵魂不能撞子、不会被撞、不能被任何卡选中，不触发陷阱和假宝箱；可开宝箱、领补给、进商店、占据点、捡金币。它到终点算这架飞机到达。它不算在途飞机：场上只剩灵魂、机库里还有飞机时，掷 6 照常起飞，补偿照常累计；其他飞机都到终点后，每回合只掷一次，直接走它，骰子类的卡也对它生效。4号机跑两圈对它照样有效。",
    },
    soulUp: {
      no: 56, name: "灵魂飞升", icon: "🌠", cat: "move", count: 4, target: "none", dur: 3,
      brief: "400%灵魂步数加成",
      desc: "3轮内，自家灵魂的步数 +400%",
      note: "加算：与其他百分比加成相加。灵魂出窍的灵魂和永久灵魂都算。",
    },
    store: {
      no: 57, name: "便携卡片商店", icon: "🏪", cat: "res", count: 5, target: "none",
      brief: "立即打开卡片商店",
      desc: "立即打开一个卡片商店，离开后消失",
      note: "规则同商店格：随机 8 张卡按价值买，也可以卖卡。经济大萧条期间不能用。",
    },
    slump: {
      no: 58, name: "经济大萧条", icon: "📉", cat: "func", count: 4, target: "none", dur: 5,
      brief: "资源获取将受到限制",
      desc: "5轮内，除自己以外的玩家不能使用商店、补给点、据点、便携商店、交易所",
      note: "补给点指 10/23/36/49 和 FAF 的基础卡补给点。宝箱、散落的金币、到终点得卡、补偿、低保照常。几个人各用一张时分开算，各自只影响别人；同一人再用一张只刷新时间。",
    },
    free: {
      no: 59, name: "免费主义", icon: "🆓", cat: "func", count: 5, target: "none", react: true,
      brief: "免除付款",
      desc: "要付金币时使用，免除这一次付款",
      note: "可用在：商店买一张卡、交易所促销、最后一舞；自由买卖成交后（得到卡但不付钱，卖家拿不到钱）；被“欺软怕硬”抢钱时（钱不被抢走）；飞机回机库损失金币时。0 金币的东西不能用。不免 FAF 扣的血。",
    },
    coin3: {
      no: 60, name: "小型补给", icon: "🪙", cat: "res", count: 9, target: "none",
      brief: "获得 3 金币",
      desc: "获得 3 金币",
      note: "",
    },
    coin5: {
      no: 61, name: "中型补给", icon: "💵", cat: "res", count: 8, target: "none",
      brief: "获得 5 金币",
      desc: "获得 5 金币",
      note: "",
    },
    coinDrip: {
      no: 62, name: "大型补给", icon: "🏦", cat: "res", count: 7, target: "none", dur: 7,
      brief: "持续多轮的金币补给",
      desc: "7轮内，每轮获得 1 金币",
      note: "打出时得 1 枚，之后每个自己的回合开始时得 1 枚，共 7 枚。",
    },
    emergency: {
      no: 63, name: "紧急补给", icon: "🆘", cat: "res", count: 6, target: "none", react: true,
      brief: "金币告急时补充大量金币",
      desc: "金币不多于 1 枚时使用，获得 6 金币",
      note: "回合开始可以主动用；金币降到 1 枚或更少的那一刻会弹窗问一次（不占名额）。",
    },
    bounty: {
      no: 64, name: "悬赏通缉令", icon: "📜", cat: "attack", count: 4, target: "piece", dur: 7,
      brief: "撞击飞机获得赏金，出卡人也获得金币",
      desc: "7轮内，这架飞机被撞回机库时，出卡人和撞它的人各得 5 金币",
      note: "撞它的就是出卡人时得 10 金币。卡片造成的撞子也算，炸弹、险路不算。兑现一次就结束。一个玩家的飞机上同时只能有一张悬赏。",
    },
    bully: {
      no: 65, name: "欺软怕硬", icon: "😈", cat: "attack", count: 4, target: "player",
      brief: "掠夺金币数量不多的玩家",
      desc: "选一名金币少于 5 枚的玩家，拿走对方全部金币",
      note: "目标至少要有 1 枚金币。目标可以用无懈可击、反弹或免费主义挡下。",
    },
    lastDance: {
      no: 66, name: "最后一舞", icon: "💃", cat: "func", count: 5, target: "lanePiece", dur: 3,
      brief: "飞机到达终点获得奖励，未到达也会提供捷径",
      desc: "3轮内，终点跑道上的这架飞机到达终点，出卡人得 3 金币；没到，主人可付 3 金币让它直接到终点",
      note: "任何颜色的飞机都能选。3 轮结束时才问主人；金币不够时，有“超前消费”（手里的卡或效果）才问，可以欠着付。飞机被撞回机库，效果结束。",
    },
    teamwork: {
      no: 67, name: "分工合作", icon: "🤝", cat: "func", count: 4, target: "none", dur: 3,
      brief: "若飞机未进入终点，起飞第二架飞机",
      desc: "3轮内自家没有飞机到达终点，就从机库起飞一架",
      note: "自家要有飞机在终点跑道上才能用。3 轮内有飞机到达终点，卡就失效；机库没飞机就算了。",
    },
    hub: {
      no: 68, name: "四通八达", icon: "🔀", cat: "func", count: 4, target: "allFinish", dur: 3,
      brief: "将终点贯通",
      desc: "3轮内，飞机走过终点不退回，穿到对面的终点格，沿那条跑道往外走",
      note: "红对黄、蓝对绿，作用于全场。例：红方飞机在 RL5 走 8 步：RF → YF → YL5 → … → YL1 → 23，之后正着走 24、25…；到 23 时可以用入乡随俗拐进黄方跑道。刚好停在自家终点照常算到达；停在别家终点格不算，下次接着往外走。",
    },
    despair: {
      no: 69, name: "绝望时刻", icon: "⛔", cat: "attack", count: 5, target: "finishCell", dur: 5,
      brief: "封闭终点",
      desc: "选一个终点格，5轮内不开放",
      note: "停在关闭的终点格上不算到达，飞机停在那里；关闭期间再走，就从终点往回走。重新开放时，停在上面的飞机立即算到达。四通八达生效时，走过关闭的终点照样穿过去。",
    },
    spite: {
      no: 70, name: "你气不气", icon: "😤", cat: "attack", count: 5, target: "player", dur: 3, react: true,
      brief: "若对方长期未出机库，你可获得奖励",
      desc: "别人拿到补偿时使用：此后3轮对方仍没掷出 6，你得 5 金币，对方的补偿进度清零",
      note: "不能对自己用。3 轮指对方自己的 3 个回合，期间掷出能起飞的点数卡就失效（一般是 6；有“差强人意”特性的玩家没有飞机在场时，掷出 1 也算）。",
    },
    sure: {
      no: 71, name: "胜券在握", icon: "🍀", cat: "func", count: 8, target: "none", react: true,
      brief: "拼点必胜",
      desc: "在需要拼点之前触发使用，本次拼点你不用参与，且必定最大",
      note: "",
    },
    bet: {
      no: 72, name: "不公平赌约", icon: "🎰", cat: "attack", count: 5, target: "player",
      brief: "拼点格斗，但使用者占便宜",
      desc: "选中一名玩家，与他进行拼点，失败者给胜利者8金币；若失败者是卡片使用者，则只用给3金币",
      note: "由此方法金币可能变成负值",
    },
    credit: {
      no: 73, name: "超前消费", icon: "💳", cat: "func", count: 6, target: "none", dur: 1, react: true,
      brief: "允许将金币变为负数",
      desc: "在卡片商店、卡片交易所（两个阶段）或其他要主动花金币的时候，金币不够时使用：这次可以让金币变成负数；在自己的回合主动打出：1回合内主动花金币都可以让金币变成负数",
      note: "持有这张卡时，买不起的卡也能选，选了会弹窗问要不要用。其他要主动花金币的时候指“呼风唤雨”和“最后一舞”。自由买卖中问价或加价超过自己的金币时问；卖家最后拒绝，这张卡还给你。有“超前消费”效果时，暂时不会有消费限制的规则。",
    },
    // ---- 第十一批 ----
    link: {
      no: 74, name: "我们联合", icon: "🔗", cat: "move", count: 5, target: "piece", dur: 3,
      brief: "两家飞机同时移动",
      desc: "选中场上的一架飞机，3回合内你每次掷骰走自家飞机时，它也跟着走相同的步数",
      note: "跟着走的是你这次实际走的步数。走灵魂、起飞不算；它被冻住时不跟。它按自己的方向一格格走，路障照常拦；落点按传送的规则处理（撞子、宝箱、抽卡格、金币、陷阱），不跳格、不飞行、不进商店。别人隐形的飞机不能选。一名玩家同时只能联合一架飞机，再用只能选同一架（重新计时）。",
    },
    equal: {
      no: 75, name: "均富卡", icon: "⚖️", cat: "res", count: 3, target: "none",
      brief: "所有玩家现金平分",
      desc: "所有还没完成的玩家的金币平分",
      note: "负数金币也算在内，总数是负数就平分负债。向下取整，除不尽余下的 N 枚金币由系统随机给 N 个人各 1 枚。",
    },
    wind: {
      no: 76, name: "呼风唤雨", icon: "🌪️", cat: "move", count: 5, target: "none",
      brief: "支付金币行走相应步数",
      desc: "下一次不掷骰子，自己定走1~20步，然后付与步数相同的金币",
      note: "需要场上有在途飞机，或自家只剩永久灵魂（这几步由它走）。步数不能超过自己的金币，除非手里有“超前消费”“免费主义”或身上有超前消费效果；钱不够又不用这两张卡时，只走付得起的步数。自己定的步数不吃任何加成，也不受“适得其反”影响。不算掷骰：不偿还负金币、不算补偿进度、不能起飞。刚好能到终点时别人可以用“你不许走”，作废后付的金币退回。",
    },
    reveal: {
      no: 77, name: "显而易见", icon: "🔍", cat: "func", count: 6, target: "player",
      brief: "显示一名玩家的手牌",
      desc: "一名玩家现在的手牌全部变为所有人可见",
      note: "之后新拿到的看不见的卡照旧看不见。不勾选卡片隐藏规则时不在卡池里。",
    },
    together: {
      no: 78, name: "有难同当", icon: "🫂", cat: "attack", count: 5, target: "player", react: true,
      brief: "拉一名玩家下水",
      desc: "自己被抢走或赌输金币、一次实际扣血不少于60（FAF）、飞机回到机库或起飞点时使用：拉一名玩家下水，他受到同样的损失",
      note: "少同样多的金币（可以变成负数，可以用免费主义）；受同样多的真实伤害；回机库或起飞点时选他场上的一架飞机：你是被撞的，他也按碰撞处理（扣血、丢金币、可以用无法选中和金蝉脱壳、拿第一次被撞的补偿），不是被撞的就直接回机库（丢金币）或起飞点。主动花钱、均富卡、交易所扣血、小刀不算。被拉下水受到的损失不能再接着用有难同当。",
    },
    sweep: {
      no: 79, name: "为民除害", icon: "🧹", cat: "func", count: 5, target: "board",
      brief: "删掉格子上的物品",
      desc: "去掉场上的一个陷阱、宝箱（真假都行）或一堆散落的金币",
      note: "去掉险路时两格一起去掉。假宝箱和普通宝箱看起来一样，去掉的是不是假的不公开。",
    },
    refresh: {
      no: 80, name: "焕然一新", icon: "🔄", cat: "res", count: 6, target: "handCards",
      brief: "换掉不用的卡",
      desc: "选1~3张其他手牌，换成卡池里的新卡",
      note: "先抽同样张数的新卡，再把选中的卡放回卡池；抽到的卡公开。手里没有别的卡时不能用。",
    },
    disarm: {
      no: 81, name: "除你武器", icon: "🫴", cat: "res", count: 5, target: "none", react: true,
      brief: "抢夺别人正在使用的卡",
      desc: "别人用卡时，把这张卡抢过来",
      note: "弹窗问你要不要用（10 秒）；同时还能用无懈可击、反弹等卡时，在同一个弹窗里选；几个人都有时从卡的主人下家开始依次问。可以被无懈可击作废。",
    },
    evict: {
      no: 82, name: "驱逐令", icon: "🚷", cat: "attack", count: 5, target: "piece",
      brief: "冰冻并驱逐在特殊格的飞机",
      desc: "选一架停在抽卡格、补给点或卡片商店格上的飞机，冰冻一回合；再过一回合它还没离开这一格，就受到一次碰撞",
      note: "冻住的那个回合结束时，所在格子不再触发（冰冻三尺冻住的会照常触发）。再下一个回合结束时它还在那一格，就算被出卡人撞了一次：回机库，照常丢金币，FAF 还要受碰撞的攻击；无法选中、金蝉脱壳能挡。期间被撞走、传送走就不再追究。",
    },
    calm: {
      no: 83, name: "无事发生", icon: "🍵", cat: "attack", count: 3, target: "none",
      brief: "清除全场效果",
      desc: "清除全场所有的效果，自己被禁用卡片时也可使用这张卡片",
      note: "“禁用”特指具有“不敢高声语”效果；清除的效果包括用在玩家、飞机和全场的效果",
    },
    // ---- 基础卡（编号 B 开头）：开局额外发 2 张；不能被“无懈可击”作废，打出时也不问 ----
    punch: {
      no: "B1", name: "普通攻击术", icon: "👊", cat: "basic", basic: true, count: 20, target: "player",
      brief: "60攻击",
      desc: "对一名玩家造成 60 点攻击",
      note: "",
    },
    guardB: {
      no: "B2", name: "普通防御术", icon: "🛡️", cat: "basic", basic: true, count: 12, target: "none", react: true,
      brief: "免疫基础攻击",
      desc: "被基础卡攻击时使用，免疫这一次攻击",
      note: "被攻击就能用，与伤害多少无关。挡不住“小刀”。",
    },
    heal: {
      no: "B3", name: "普通回复术", icon: "💊", cat: "basic", basic: true, count: 16, target: "none", react: true,
      brief: "回复100血",
      desc: "回复 100 血；或血量归 0 时使用，回复 60 血",
      note: "",
    },
    knife: {
      no: "B4", name: "小刀", icon: "🔪", cat: "basic", basic: true, count: 8, target: "player", forever: true,
      brief: "持续造成伤害",
      desc: "目标每轮受到 20 点攻击，直到被“坚守”抵消",
      note: "可对自己使用。",
    },
    hold: {
      no: "B5", name: "坚守", icon: "🏰", cat: "basic", basic: true, count: 10, target: "none", dur: 3,
      brief: "持续防卫基础攻击",
      desc: "3轮内，基础卡对自己的攻击全部作废；可抵消“小刀”",
      note: "身上有“小刀”时使用，两张卡及其效果一同消失。",
    },
    raid: {
      no: "B6", name: "劫掠", icon: "⚔️", cat: "basic", basic: true, count: 10, target: "player",
      brief: "120攻击",
      desc: "对一名玩家造成 120 点攻击",
      note: "",
    },
    halve: {
      no: "B7", name: "腰斩", icon: "🪓", cat: "basic", basic: true, count: 5, target: "player",
      brief: "扣除一半血量",
      desc: "造成目标当前血量一半的真实伤害",
      note: "真实伤害，无视防御。",
    },
    drain: {
      no: "B8", name: "窃取", icon: "🧛", cat: "basic", basic: true, count: 9, target: "player",
      brief: "60攻击，并抢夺血量",
      desc: "对一名玩家造成 60 点攻击，并回复实际造成的伤害值",
      note: "",
    },
    revive: {
      no: "B9", name: "复活术", icon: "✨", cat: "basic", basic: true, count: 6, target: "none", react: true,
      brief: "复活且回复75%血",
      desc: "血量归 0 时使用，回复到血量上限的 75%",
      note: "",
    },
    grow: {
      no: "B10", name: "生长术", icon: "🌱", cat: "basic", basic: true, count: 7, target: "none",
      brief: "增加血量上限",
      desc: "血量上限 +150",
      note: "",
    },
    growPro: {
      no: "B11", name: "高级生长术", icon: "🌳", cat: "basic", basic: true, count: 5, target: "none",
      brief: "增加血量上限且回血",
      desc: "血量上限 +150，血量 +100",
      note: "",
    },
    rage: {
      no: "B12", name: "野蛮", icon: "💢", cat: "basic", basic: true, count: 8, target: "none", turnOnly: true,
      brief: "100%攻击力加成",
      desc: "本回合攻击 +100%",
      note: "加算：攻击值 = 攻击力 ×（100% + 100%）。",
    },
    healPro: {
      no: "B13", name: "高级回复术", icon: "💖", cat: "basic", basic: true, count: 7, target: "none", dur: 3, react: true,
      brief: "持续回复血量",
      desc: "3轮内每轮回复 75 血；或血量归 0 时使用，回复 60 血",
      note: "",
    },
    armor: {
      no: "B14", name: "高级防御术", icon: "🪖", cat: "basic", basic: true, count: 10, target: "none", dur: 3,
      brief: "100%防御力加成",
      desc: "3轮内，自身防御 +100%",
      note: "加算：遇到对方“灵巧”时，防御 = 防御力 ×（100% + 100% − 50%）= 150%。",
    },
    nimble: {
      no: "B15", name: "灵巧", icon: "🤸", cat: "basic", basic: true, count: 6, target: "none", dur: 3,
      brief: "-50%防御力加成",
      desc: "3轮内，自己攻击时对手防御 −50%",
      note: "加算：对手防御 = 防御力 ×（100% − 50%）；对手有“高级防御术”时为 150%。",
    },
    desperate: {
      no: "F1", name: "无奈之举", icon: "😮‍💨", cat: "guard", count: 6, target: "none", react: true,
      brief: "丢弃卡片换血",
      desc: "弃 X 张手牌，回复 X×40 血；血量归 0 时也可使用",
      note: "没有其他手牌时不能使用。",
    },
  };
  const CARD_IDS = Object.keys(CARDS);

  /**
   * 特性卡（第十一批）：开局拼点排好顺序后，从这里随机摆出 TRAIT_SHOW 张，按回合顺序每人选一张，整局有效。
   * 特性不是卡片效果：不能被作废、循环利用、贪得无厌、反弹。hidden：只在开了“卡片隐藏”时才会抽到。
   */
  const TRAITS = {
    subsidy: { no: 'C1', name: '消费补贴', icon: '🧧', desc: '开局多得2金币；低保多得1金币；每次进入卡片商店得2金币', note: '卡片商店指商店格和便携卡片商店，不含交易所；整回合停在商店格再进一次也给。进不了商店（经济大萧条、睡着）就拿不到。' },
    lowbar: { no: 'C2', name: '差强人意', icon: '👌', desc: '没有飞机在场上时，掷出1或6都能让飞机起飞', note: '掷出 1 起飞也会触发“你不许走”、清零补偿进度、让“你气不气”失效。场上已有飞机时 1 就是普通的 1。' },
    collector: { no: 'C3', name: '卡牌爱好者', icon: '🗂️', desc: '开局多得1张看不见的卡；手牌上限+1', note: '手牌上限 9 张。' },
    odd: { no: 'C4', name: '与众不同', icon: '🦄', desc: '你掷出的骰子点数只能是2~7', note: '骰子类的卡照常控制点数：遥控骰子和随心所欲只能选 2~7；六六大顺、步步为营不受影响（步步为营生效时仍是 1）。起飞仍要掷出 6。' },
    boats: { no: 'C5', name: '破釜沉舟', icon: '⚓', desc: '开局只有4号机在机库，另外3架已经到终点，并多抽1张看不见的卡；场上有自家飞机时掷出的点数恒为1；不能对自家飞机用卡。该飞机不受陷阱影响；第一次被撞不会掉金币', note: '骰子类的卡照常控制点数，这个 1 也能被“胜天半子”等加成。4 号机到终点就完成了。这架飞机第一次被撞照样回机库，但不丢金币（第一次被撞的补偿照拿；用“无法选中”挡掉的不算）。它不受陷阱影响：宝箱、假宝箱照常领（假宝箱领了没有后果），路障、冰障、炸弹、险路直接无视。' },
    surprise: { no: 'C6', name: '小惊喜', icon: '🎁', desc: '每15轮得到1张看不见的卡', note: '第 15、30、45… 轮开始时得卡。睡着时拿不到。' },
    thatsit: { no: 'C7', name: '这就完了？', icon: '🤷', desc: '开局得到1张“随心所欲”', note: '这张随心所欲是凭空变出来的，不占卡池。这个特性开局之后就没用了，但仍然会一直显示。' },
    fortune: { no: 'C8', name: '气运之子', icon: '🌟', desc: '你拼点的结果不会小于50', note: '拼点时在 50~99 里平均随机。' },
    safekeep: { no: 'C9', name: '妥善保管', icon: '🔒', desc: '每15轮，自己的手牌全部变成看不见的', note: '第 15、30、45… 轮开始时生效。', limit: '不勾选卡片隐藏规则时不会摆出', hidden: true },
    pie: { no: 'C10', name: '分一杯羹', icon: '🍰', desc: '开局后你掷骰都不走棋，直到有对手的一架飞机到达终点，你机库里的一架飞机也直接到终点；之后正常游戏', note: '掷骰不走棋，但照常偿还负金币、“长远投资”照常拿卡；补偿照拿，掷出 6 也不起飞，不会触发“你不许走”、不清零补偿进度。' },
    clever: { no: 'C11', name: '小机灵鬼', icon: '🦊', desc: '进入卡片商店以后，你可以立即刷新一次卡片商店的所有卡片', note: '刷新：商店里摆着的卡全部放回卡池，再抽同样张数的新卡，折扣重新随机。免费；每次进商店最多一次，已经买卖过就不能刷新。商店格和便携卡片商店都算，交易所不算。' },
    ambition: { no: 'C12', name: '胸怀大志', icon: '🏆', desc: '如果自己的飞机是全场第一架到达终点的，奖励3张不可见的卡片和5金币；否则扣5金币', note: '破釜沉舟开局放在终点的、分一杯羹和忍耐者直接送到终点的飞机都不算；破釜沉舟的4号机、忍耐者的4号机自己走到终点算。别人的飞机先到时马上扣，可以变成负数，可以用“免费主义”免除。' },
    hoarder: { no: 'C13', name: '卡片收藏家', icon: '📚', desc: '你的回合开始时，若你的卡片数量不小于7，获得1金币；否则该回合不能主动使用卡片；你的手牌上限+1', note: '卡片数量指手牌张数，基础卡也算。被动使用（别人回合或自己回合里被问到时）不受影响。手牌上限 9 张。' },
    patient: { no: 'C14', name: '忍耐者', icon: '🧘', desc: '特性开局不会有任何作用；80回合后，若还未出现冠军，你的前三枚棋子全部视为到达终点、4号机移动到自家终点跑道第一格', note: '第 81 轮开始时生效。1~3 号机和破釜沉舟一样直接算到终点（不拿到终点的卡）。4 号机从机库或场上放到自家跑道 L1，不撞子；它是永久灵魂时灵魂放到 L1；“灵魂出窍”的灵魂不动。80 回合内出现冠军，特性就不会带来其他收益。' },
    finance: { no: 'C15', name: '理财大师', icon: '📈', desc: '你的金币每从不大于10的数量上升到10及以上，便可以获得1张所有人可见的卡片', note: '只认金币从少于 10 变成 10 或更多的瞬间：9 → 10 给，10 → 12 不给；掉到 10 以下再涨上来又给。卡从卡池抽。' },
    oldschool: { no: 'C17', name: '守旧者', icon: '📻', desc: '场上有自家飞机时，掷出6可以选择续掷一次，或从机库起飞一架飞机；没有飞机在场上时，掷出1或6都能让飞机起飞；你的飞机因故回到机库不会丢失金币；但是你不能主动使用卡片', note: '续掷和“再来一次！”一样：这个 6 照常走棋，走完再掷一次；续掷又掷出 6 可以再选。选了起飞、或场上没有飞机时用 6 起飞，都不续掷。不会成为“六六大顺”的目标。被动用卡、买卖、得卡、弃卡都照常，别人也能对你用其他卡。' },
    useless: { no: 'C16', name: '无用之物', icon: '🪨', desc: '你想挑战自己，没错，这个特性不会带来收益', note: '' },
  };
  const TRAIT_IDS = Object.keys(TRAITS);
  const TRAIT_SHOW = 6;        // 开局摆出几张特性
  const SURPRISE_EVERY = 15;   // 小惊喜：每 15 轮一张
  const SAFE_EVERY = 15;       // 妥善保管：每 15 轮藏起全部手牌
  const PATIENT_ROUND = 80;    // 忍耐者：80 轮打完还没有冠军就生效
  const FINANCE_AT = 10;       // 理财大师：金币从少于 10 涨到 10 或更多
  const AMBITION_CARDS = 3, AMBITION_COINS = 5;
  const BAN_N = 20, DOUBLE_N = 20;   // 卡片随机 Ban：Ban 20 种、翻倍 20 种
  const BOATS_PLANE = 3;       // 破釜沉舟：只有 4 号机
  const WIND_MAX = 20;         // 呼风唤雨：自己定 1~20 步
  /** 卡片价值（金币）：商店标价、交易所“原价”、自由买卖的起价。数值来自卡片表的“价值”列 */
  const VALUES = {
    sure: 2, bet: 4, credit: 2, link: 3, equal: 5, wind: 3, reveal: 2, together: 4, sweep: 3, refresh: 2, disarm: 4, evict: 3, calm: 5,
    remote: 3, half: 3, far: 3, again: 2, untouch: 2, skip: 2, detour: 3, block: 2, ice: 3, promote: 6, strike: 5, draw2: 3, ones: 3, sixes: 4,
    again3: 3, invest: 5, nullify: 3, second: 5, recycle: 4, boost: 3, sleep: 4, hide: 3, mute: 3, backfire: 3, teleport: 6, nogo: 3, permit: 2,
    extend: 3, steal: 2, stealPro: 3, tired: 3, localize: 4, silence: 4, convert: 2, whim: 6, wrongway: 2, uturn: 4, bomb: 3, thin: 4, bounce: 4,
    twoDice: 4, swap: 4, molt: 2, gift: 2, rotate: 6, fight: 4, regret: 4, rampage: 6, fake: 4, ascend: 3, share: 2, soul: 3, earlyBird: 5, quick: 3,
    spirit: 7, soulUp: 3, store: 3, slump: 3, free: 2, coin3: 2, coin5: 3, coinDrip: 4, emergency: 4, bounty: 4, bully: 4, lastDance: 2, teamwork: 5,
    hub: 4, despair: 3, spite: 3,
    punch: 2, guardB: 2, heal: 2, knife: 3, hold: 3, raid: 3, halve: 4, drain: 3, revive: 5, grow: 2, growPro: 3, rage: 2, healPro: 3, armor: 2,
    nimble: 2, desperate: 3,
  };
  CARD_IDS.forEach((id) => { CARDS[id].value = VALUES[id] || 1; });
  const valueOf = (card) => (CARDS[card] && CARDS[card].value) || 1;
  /** 持续多轮的卡：打出时可以被“无懈可击”，之后每回合生效时不能（护体仍能挡住别人对自己用的） */
  const isLasting = (card) => (CARDS[card].dur || 0) >= 1 || !!CARDS[card].forever;
  /** 基础卡：不能被“无懈可击”作废 */
  const isBasic = (card) => !!(CARDS[card] && CARDS[card].basic);
  const BASIC_IDS = CARD_IDS.filter(isBasic);
  /** 编号前面带字母的卡（B1、F1……）：经典飞行棋模式里没有 */
  const isLettered = (card) => typeof CARDS[card].no === 'string' && /^[A-Za-z]/.test(CARDS[card].no);
  /** “卡片隐藏”规则下，从这些地方得到的卡别人看不见；其余来源的卡公开 */
  const SECRET_SRC = new Set(['start', 'chest', 'fake', 'finish', 'pity', 'firstHit', 'fort', 'trait']);
  const FOREVER = 9999;   // 小刀这类“持续时间无限”的效果，left 记成这个数，不往下减

  // ---------------- 血量、防御 ----------------
  const HP_START = 200;
  const HP_CAP = 650;          // 血量上限最多 650
  const HP_PER_FINISH = 150;   // 每有一架飞机到终点，血量上限 +150
  const DEF_PER_PLANE = 15;    // 机库里每架飞机 15 点防御力（4 架 60）
  const START_BASIC = 2;       // 开局额外发 2 张基础卡（不能换）
  const SUPPLY_EVERY = 30;     // 每 30 轮新增一个基础卡补给点
  const SHOP_EVERY = 10;       // 每 10 轮开一次卡片商店
  const SHOP_SIZE = 6;
  const SHOP_COST = 60;
  /** 基础卡里的攻击：攻击力（腰斩是真实伤害，单独算） */
  const ATTACKS = { punch: 60, raid: 120, drain: 60, halve: 0 };
  /** 血量归 0 时可以用的救命卡 */
  const SAVE_CARDS = ['heal', 'healPro', 'revive', 'desperate'];

  /** 选玩家、选飞机的卡里，可以被“反弹”的 */
  const BOUNCE_CARDS = new Set(['bully', 'skip', 'ones', 'sixes', 'invest', 'sleep', 'backfire', 'tired', 'silence', 'steal', 'stealPro', 'strike', 'teleport', 'wrongway', 'uturn', 'regret',
    'punch', 'raid', 'halve', 'drain', 'knife', 'reveal', 'evict']);
  const PIECE_CARDS = new Set(['strike', 'teleport', 'wrongway', 'uturn']);
  /** 改方向的卡：不能选终点跑道里的飞机 */
  const REV_CARDS = new Set(['wrongway', 'uturn']);
  /** 点数类：随心所欲 / 步步为营 / 六六大顺 / 三心二意 互相覆盖，后用的取代先用的 */
  const DICE_FX = ['whim', 'ones', 'sixes', 'twoDice'];
  /** 只在自己这一回合有效的卡（回合结束失效，left = null） */
  const TURN_FX = ['invest', 'ascend', 'rage'];
  /** 陷阱：路障、冰障经过就触发；炸弹、险路停下才触发 */
  const TRAPS = { block: { pass: true }, ice: { pass: true }, bomb: { pass: false }, thin: { pass: false } };

  /** 外圈格编号 1..52 的颜色（按顺时针 红蓝黄绿 循环） */
  function ringColor(n) { return ORDER[(n - 1) % 4]; }

  // ---------------- 位置 ----------------
  /** 外圈上的相对位置 1..52（1 = 本色第一格，49 = 入口，50..52 = 过了入口还要再绕一圈）；不在外圈返回 null */
  const relOf = (p) => (p >= 1 && p <= ENTRY ? p : p >= LAP + ENTRY + 1 && p <= LAP + RING ? p - LAP : null);
  const encRel = (r) => (r <= ENTRY ? r : LAP + r);
  const isOnRing = (p) => relOf(p) !== null;
  /** 某色飞机在进度 p 时所在的外圈格编号 */
  function ringNumber(color, p) {
    const r = relOf(p);
    return ((COLORS[color].first - 1 + (r === null ? p : r) - 1) % RING) + 1;
  }
  /** 外圈格 n 对 color 来说是相对第几格 */
  const relFromCell = (color, n) => ((n - COLORS[color].first + RING) % RING) + 1;
  /** 跑道：{lane: 跑道颜色, j: 0..4}；不在跑道返回 null */
  function laneOf(color, p) {
    if (p >= LANE_START && p < FINISH) return { lane: color, j: p - LANE_START };
    if (p >= FOREIGN && p < FOREIGN + 40) return { lane: ORDER[Math.floor((p - FOREIGN) / 10)], j: (p - FOREIGN) % 10 };
    return null;
  }
  const lanePos = (color, lane, j) => (lane === color ? LANE_START + j : FOREIGN + 10 * ORDER.indexOf(lane) + j);
  /**
   * 跑道颜色 lane 的终点格上“没有到达”的位置（j = 跑道格数）：
   *   绝望时刻关闭了终点，停在上面的飞机；四通八达穿过对面终点格时停在别家终点格上的飞机。
   * 真正到达终点仍是 FINISH。
   */
  const fCell = (lane) => FOREIGN + 10 * ORDER.indexOf(lane) + LANE_LEN;
  const atFCell = (color, p) => { const ln = laneOf(color, p); return !!(ln && ln.j === LANE_LEN); };
  const oppositeLane = (lane) => ORDER[(ORDER.indexOf(lane) + 2) % 4];
  const isInFlight = (p) => p >= TAKEOFF && p !== FINISH;
  /** 落点是否为“普通同色格”（入口格不触发跳格） */
  const isOwnColorJumpCell = (p) => { const r = relOf(p); return r !== null && r + JUMP <= ENTRY && (r - 1) % JUMP === 0; };   // 再跳就越过自家入口的那格不跳
  /** 各色跑道入口格、虚线起止格（外圈编号） */
  const entryCell = (c) => ringNumber(c, ENTRY);
  let FLY_LINES = [];
  let CROSS = {};      // 颜色 -> 它的虚线从哪些格子上飞过：{ lane, j } 跑道格，或 { n } 外圈格

  // ---------------- 地图 ----------------
  /** 把地图数据换算成引擎用的量；map 为空就是经典地图 */
  function compileMap(map) {
    if (!map) {
      const first = { red: 1, blue: 14, yellow: 27, green: 40 }, fly = {}, cross = {};
      ORDER.forEach((c, k) => { fly[c] = [17, 29]; cross[c] = [{ lane: ORDER[(k + 2) % 4], j: 2 }]; });
      return { id: '', ring: 52, entry: 49, lane: 5, first, fly, cross, cards: [10, 23, 36, 49], fixed: [], shops: SHOP_CELLS, chests: 2 };
    }
    const ring = map.ring.length, fly = {};
    ORDER.forEach((c) => { fly[c] = map.fly[c].map((n) => ((n - map.first[c] + ring) % ring) + 1); });
    return { id: map.id, ring, entry: ring - map.gap, lane: map.lanes.red.length - 1, first: map.first, fly, cross: map.cross, cards: map.cards, fixed: map.shops, shops: map.count.shops, chests: map.count.chests };
  }
  let MAP = null;      // 现在用的地图（compileMap 的结果）
  /** 切换地图：传地图数据，或 null（经典地图） */
  function useMap(map) {
    if (!MAP || MAP.id !== (map ? map.id : '')) applyMap(compileMap(map));
    return MAP;
  }
  function applyMap(m) {
    MAP = m;
    RING = MAP.ring; ENTRY = MAP.entry; LANE_LEN = MAP.lane; LANE_START = ENTRY + 1; FINISH = LANE_START + LANE_LEN;
    FLY = MAP.fly; CROSS = MAP.cross; CARD_CELLS = MAP.cards;
    ORDER.forEach((c) => { COLORS[c].first = MAP.first[c]; });
    FLY_LINES = ORDER.map((c) => ({ color: c, from: ringNumber(c, FLY[c][0]), to: ringNumber(c, FLY[c][1]) }));
  }
  useMap(null);
  /** 卡片、规则文字里写的是经典地图的格子编号，用自制地图时换成这张地图的 */
  /** 四通八达的例子：红方从自家跑道最后一格走到黄方入口再出去 */
  const hubText = (t) => { const y = entryCell('yellow'), next = (k) => ((y - 1 + k) % RING) + 1; return t.replace(/([RY])L5/g, `$1L${LANE_LEN}`).replace(/走 8 步/, `走 ${LANE_LEN + 3} 步`).replace(/moves 8:/, `moves ${LANE_LEN + 3}:`).replace(/\b2([345])\b/g, (_, d) => next(d - 3)); };
  const mapText = (t) => (!MAP.id || !t ? t : (/RL5/.test(t) ? hubText(String(t)) : String(t)).replace(/10\/23\/36\/49/g, CARD_CELLS.length ? CARD_CELLS.join('/') : '—').replace(/1([~–])52/g, `1$1${RING}`));
  /** 不会跳格的格子：抽卡格、各色跑道入口格 */
  const noJump = (n) => CARD_CELLS.includes(n) || ORDER.some((c) => entryCell(c) === n);
  /** 自制地图里有人走不到的格子（自家入口和第一格之间） */
  const inGap = (n) => ORDER.some((c) => relFromCell(c, n) > ENTRY);
  /** 走完剩下多少步到终点（只算跑道里正向走的） */
  const toFinish = (color, p) => { const ln = laneOf(color, p); return ln && ln.j < LANE_LEN ? LANE_LEN - ln.j : null; };

  /** 地图数据整局不变，副本共用同一份 */
  function clone(state) {
    if (!state.map) return JSON.parse(JSON.stringify(state));
    const { map, ...rest } = state;
    const s = JSON.parse(JSON.stringify(rest));
    s.map = map;
    return s;
  }
  const currentColor = (state) => state.players[state.turn].color;
  const playerIndex = (s, color) => s.players.findIndex((p) => p.color === color);
  /** 已经全部到达终点、排好名次的玩家：不再有回合，也不参与用卡 */
  const isOut = (s, color) => !!((s.ranks && s.ranks.includes(color)) || (s.dead && s.dead.includes(color)));
  /** 血量归 0 失败的玩家 */
  const isDead = (s, color) => !!(s.dead && s.dead.includes(color));
  const activeColors = (s) => s.players.map((p) => p.color).filter((c) => !isOut(s, c));
  // ---------------- 特性 ----------------
  const traitOf = (s, c) => (s.traits && s.traits[c]) || null;
  const hasTrait = (s, c, id) => traitOf(s, c) === id;
  /** 手牌上限：卡牌爱好者 +1 */
  const handMax = (s, c) => HAND_MAX + (hasTrait(s, c, 'collector') || hasTrait(s, c, 'hoarder') ? 1 : 0);
  /** 分一杯羹：还在等对手的飞机到终点 */
  const pieWait = (s, c) => !!(s.pie && s.pie[c]);
  /** 这次掷出的点数算不算达成起飞条件：6；差强人意的 1；分一杯羹等待中都不算 */
  const takeoffRoll = (s, c, v) => !pieWait(s, c) && (v === 6 || (v === 1 && (hasTrait(s, c, 'lowbar') || hasTrait(s, c, 'oldschool'))));
  /** 这名玩家掷骰的点数范围（与众不同：2~7） */
  const dieRange = (s, c) => (hasTrait(s, c, 'odd') ? [2, 7] : [1, 6]);
  const dieValues = (s, c) => { const [a, b] = dieRange(s, c); const r = []; for (let v = a; v <= b; v++) r.push(v); return r; };
  /** 破釜沉舟的 4 号机 */
  const boatsPlane = (s, c, i) => hasTrait(s, c, 'boats') && i === BOATS_PLANE;

  // ---------------- 随机数（mulberry32，状态存在 s.rng 里） ----------------
  function rand(s) {
    let t = (s.rng = (s.rng + 0x6D2B79F5) >>> 0);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  // ---------------- 卡池 ----------------
  function drawFromPool(s) {
    const total = CARD_IDS.reduce((a, id) => a + s.pool[id], 0);
    if (total <= 0) return null;
    let r = Math.floor(rand(s) * total);
    for (const id of CARD_IDS) {
      if (r < s.pool[id]) { s.pool[id]--; return id; }
      r -= s.pool[id];
    }
    return null;
  }
  /** 从卡池里剩下的基础卡中随机抽一张 */
  function drawBasic(s) {
    const total = BASIC_IDS.reduce((a, id) => a + s.pool[id], 0);
    if (total <= 0) return null;
    let r = Math.floor(rand(s) * total);
    for (const id of BASIC_IDS) {
      if (r < s.pool[id]) { s.pool[id]--; return id; }
      r -= s.pool[id];
    }
    return null;
  }
  /** 卡回到卡池；“变废为宝”变出来的遥控骰子用掉后直接消失，不进卡池 */
  const toPool = (s, card) => {
    if (s.unpool && s.unpool[card] > 0) { s.unpool[card]--; return; }   // 除你武器抢走了：卡在抢的人手里
    if (s.extra && s.extra[card] > 0) { s.extra[card]--; return; }
    s.pool[card]++;
  };

  /** 能放宝箱（真假都算）的格子：不是 10/23/36/49，也没有别的宝箱 */
  const chestFree = (s, n) => !CARD_CELLS.includes(n) && !s.chests.includes(n) && !(s.fakes || []).some((x) => x.cell === n) && !(s.supplies || []).includes(n) && !(s.shops || []).includes(n);
  function spawnChest(s, out) {
    const free = [];
    for (let n = 1; n <= RING; n++) if (chestFree(s, n)) free.push(n);
    if (!free.length) return;
    const n = free[Math.floor(rand(s) * free.length)];
    s.chests.push(n);
    if (out) out.push({ type: 'chestSpawn', at: n });
  }
  /** 基础卡补给点：外圈上不和宝箱（真假）、10/23/36/49、别的补给点重叠 */
  function spawnSupply(s, out) {
    const free = [];
    for (let n = 1; n <= RING; n++) if (chestFree(s, n)) free.push(n);
    if (!free.length) return;
    const n = free[Math.floor(rand(s) * free.length)];
    s.supplies.push(n);
    if (out) out.push({ type: 'supplySpawn', at: n });
  }

  /** 散落的金币：外圈随机一格（可以和任何东西重合，只是不和别的金币堆重合） */
  function spawnCoins(s, out) {
    const free = [];
    for (let n = 1; n <= RING; n++) if (!s.coinPiles.includes(n)) free.push(n);
    if (!free.length) return;
    const n = free[Math.floor(rand(s) * free.length)];
    s.coinPiles.push(n);
    if (out) out.push({ type: 'coinSpawn', at: n });
  }

  /** 卡片商店格：开局随机放 SHOP_CELLS 个，避开 10/23/36/49、虚线起点、跑道入口、各色起飞后第一格，整局不变 */
  function spawnShops(s) {
    const bad = new Set([...CARD_CELLS, ...FLY_LINES.map((l) => l.from), ...ORDER.map(entryCell), ...ORDER.map((c) => COLORS[c].first)]);
    MAP.fixed.forEach((n) => bad.add(n));   // 固定商店格另外算，不占随机的个数
    const free = [];
    for (let n = 1; n <= RING; n++) if (!bad.has(n) && !(MAP.id && inGap(n))) free.push(n);
    s.shops = MAP.fixed.slice();
    for (let k = 0; k < MAP.shops && free.length; k++) s.shops.push(free.splice(Math.floor(rand(s) * free.length), 1)[0]);
    s.shops.sort((a, b) => a - b);
  }
  /** 据点格：每轮开始时从 4 条跑道的 L3 里随机开放 FORTS_OPEN 个 */
  function rollForts(s, out) {
    const all = ORDER.slice();
    s.forts = [];
    for (let k = 0; k < FORTS_OPEN; k++) s.forts.push(all.splice(Math.floor(rand(s) * all.length), 1)[0]);
    s.forts.sort((a, b) => ORDER.indexOf(a) - ORDER.indexOf(b));
    if (out) out.push({ type: 'forts', open: s.forts.slice(), round: s.round });
  }

  /** 开局时棋盘上的东西：商店格、开放的据点、宝箱、基础卡补给点 */
  function layField(s) {
    spawnShops(s); rollForts(s);
    for (let k = 0; k < MAP.chests; k++) spawnChest(s);
    if (s.rules.hp) { spawnSupply(s); spawnSupply(s); }
  }
  /** 准备阶段先摆好这一局的棋盘，开局时原样传给 createGame 的 field */
  function rollField(map, mode, seed = Math.floor(Math.random() * 4294967296)) {
    const was = MAP;
    const s = { rng: seed >>> 0, rules: { hp: mode !== 'classic' }, chests: [], fakes: [], supplies: [], shops: [], forts: [], round: 1 };
    applyMap(compileMap(map));
    try { layField(s); } finally { applyMap(was); }
    return { map: map ? map.id : '', mode: mode === 'classic' ? 'classic' : 'faf', shops: s.shops, forts: s.forts, chests: s.chests, supplies: s.supplies };
  }

  const newTurnInfo = () => ({
    cards: 0,        // 本回合开局已用卡数（最多 2）
    rolls: 0,        // 已掷次数
    bonus: 0,        // 额外掷骰次数
    bonusSrc: [],
    sixAgain: false,           // 守旧者：这次掷出的 6 带续掷（选起飞就作废）
    again3: false,   // 本回合“再来三次”是否已结算
    remote: null,    // 遥控骰子指定的点数
    boost: false,    // 一鼓作气
    fx: {},          // 持续卡本回合是否生效（每生效一次可被无懈可击，结果在本回合内缓存）
    ghosts: [],      // 本回合已经掷过的灵魂（灵魂出窍的效果 uid）
    ghostRoll: null, // 这次掷骰是给哪个灵魂的
    moved: [],       // 本回合动过的飞机
    stopped: false,  // 被路障拦下，强制结束回合
  });

  /**
   * 创建新对局
   * @param {{players: {color:string,type:'human'|'ai',name?:string}[], classicTakeoff?: boolean,
   *          firstColor?: string, cards?: boolean, seed?: number, mode?: 'faf'|'classic', hidden?: boolean}} cfg
   * mode：'faf'（默认，有血量系统）或 'classic'（经典飞行棋：没有血量，不用编号带字母的卡，商店免费领卡）
   * hidden：卡片隐藏规则
   * map：自制地图（不传就是经典地图）；field：rollField 事先摆好的宝箱、商店等
   */
  function createGame(cfg) {
    useMap(cfg.map || null);
    const players = ORDER
      .map((c) => cfg.players.find((p) => p.color === c))
      .filter(Boolean)
      .map((p) => ({ color: p.color, type: p.type || 'human', name: p.name || COLORS[p.color].name + '方' }));
    if (players.length < 2 || players.length > 4) throw new Error('需要 2 至 4 名玩家');
    const passes = {}, planes = {}, frozen = {}, hands = {}, skips = {}, miss = {}, lane = {}, rev = {}, prev = {}, hp = {}, maxHp = {}, coins = {}, cross = {};
    players.forEach((p) => {
      miss[p.color] = 0;   // 场上没有自家飞机时，连续没掷出 6 的次数
      planes[p.color] = new Array(PLANES).fill(HANGAR);
      passes[p.color] = new Array(PLANES).fill(0);   // 4号机跑两圈：经过自家跑道入口的次数
      frozen[p.color] = new Array(PLANES).fill(0);   // 0 正常 / 1 下回合被冻住 / 2 本回合冻住
      lane[p.color] = new Array(PLANES).fill(null);  // 入乡随俗：要拐进 / 正在走的别家跑道
      rev[p.color] = new Array(PLANES).fill(false);  // 回头是岸：永久倒着走
      prev[p.color] = new Array(PLANES).fill(null);  // 上一步的位置（倒着走经过入口格时用）
      cross[p.color] = new Array(PLANES).fill(false); // 四通八达：穿过终点后正沿别家跑道往外走
      coins[p.color] = START_COINS;
      hands[p.color] = [];
      skips[p.color] = 0;
      hp[p.color] = HP_START;
      maxHp[p.color] = HP_START;
    });
    let turn = 0;
    if (cfg.firstColor) turn = Math.max(0, players.findIndex((p) => p.color === cfg.firstColor));
    const mode = cfg.mode === 'classic' ? 'classic' : 'faf';
    const pool = {}, secret = {};
    CARD_IDS.forEach((id) => { pool[id] = mode === 'classic' && isLettered(id) ? 0 : CARDS[id].count; });
    if (!cfg.hidden) pool.reveal = 0;   // 显而易见：没开卡片隐藏时不放进卡池
    players.forEach((p) => { secret[p.color] = {}; });
    const s = {
      players, planes, passes, frozen, lane, rev, prev, cross, coins, turn, firstTurn: turn,
      phase: 'start',           // mulligan | start(可用卡) | roll | move | over
      dice: null, steps: null, legal: [],
      winner: null,             // 第一名（对局结束时才填）
      ranks: [],                // 已排出的名次，按到达顺序（对局结束时补上剩下的和失败的）
      dead: [],                 // 血量归 0 失败的玩家，按失败先后
      hp, maxHp,
      miss,
      hitOnce: [],              // 已经用掉“第一次被撞”的玩家（不管有没有拿到补偿）
      rules: { classicTakeoff: !!cfg.classicTakeoff, cards: cfg.cards !== false, mode, hp: mode === 'faf', hidden: !!cfg.hidden, twoLaps: !!cfg.twoLaps, traits: !!cfg.traits && cfg.cards !== false, ban: !!cfg.ban && cfg.cards !== false, sketch: !!cfg.sketch, fullText: !!cfg.fullText, debug: !!cfg.debug },
      ban: [], double: [],      // 卡片随机 Ban：本局卡池里没有的卡、数量翻倍的卡
      traitOffer: [],           // 本局摆出的特性（开局就定好，预览页能看到）
      preview: [],              // 开局预览页：还没点确认的玩家
      traits: {},               // 特性：颜色 -> 特性 id
      pie: {},                  // 分一杯羹：还在等的玩家
      moveNo: 0, round: 1, turnNo: 0,
      rng: (cfg.seed !== undefined ? cfg.seed : Math.floor(Math.random() * 4294967296)) >>> 0,
      pool, hands, secret, skips, effects: [], barriers: [], chests: [], fakes: [], supplies: [], shops: [], forts: [], coinPiles: [], danger: [], extra: { remote: 0 }, uid: 0,
      mulligan: [], ti: newTurnInfo(),
      rollStart: !cfg.firstColor,   // 没指定先手：换完牌后拼点决定整局的回合顺序
    };
    if (cfg.map) s.map = cfg.map;
    if (s.rules.cards) {
      if (s.rules.ban) rollBans(s);
      if (s.rules.traits) s.traitOffer = drawTraits(s);
      const fd = cfg.field;
      if (fd && fd.map === MAP.id && fd.mode === mode) ['shops', 'forts', 'chests', 'supplies'].forEach((k) => { s[k] = fd[k].slice(); });
      else layField(s);
      // 开局预览页（Ban 的卡、翻倍的卡、本局特性）：真人都点了确认才抽卡
      s.preview = cfg.preview && (s.rules.ban || s.rules.traits) ? players.filter((p) => p.type === 'human').map((p) => p.color) : [];
      if (s.preview.length) s.phase = 'preview';
      else dealStart(s);
    } else {
      runSync(s, beginTurn(s, []));
    }
    return s;
  }

  /** 卡片随机 Ban：本局卡池里有的数字编号卡里，随机 20 种不放进卡池，另外 20 种数量翻倍 */
  function rollBans(s) {
    const ok = CARD_IDS.filter((id) => typeof CARDS[id].no === 'number' && s.pool[id] > 0);
    const pick = (n) => { const got = []; while (got.length < n && ok.length) got.push(ok.splice(Math.floor(rand(s) * ok.length), 1)[0]); return got; };
    s.ban = pick(BAN_N).sort((a, b) => CARDS[a].no - CARDS[b].no);
    s.double = pick(DOUBLE_N).sort((a, b) => CARDS[a].no - CARDS[b].no);
    s.ban.forEach((id) => { s.pool[id] = 0; });
    s.double.forEach((id) => { s.pool[id] *= 2; });
  }
  /** 开局抽卡，进入换牌 */
  function dealStart(s) {
    for (let k = 0; k < START_HAND; k++) s.players.forEach((p) => { const c = drawFromPool(s); if (c) s.hands[p.color].push(c); });
    s.players.forEach((p) => hideAll(s, p.color));
    s.phase = 'mulligan';
    s.mulligan = [];
    for (let k = 0; k < s.players.length; k++) s.mulligan.push(s.players[(s.turn + k) % s.players.length].color);
  }
  /** 预览页点确认（热座一次确认多个座位）；都确认了就抽卡 */
  function* actReady(s, out, a) {
    if (s.phase !== 'preview') throw new Error('现在不是开局预览');
    const cs = (Array.isArray(a.colors) ? a.colors : [a.color]).filter((c) => s.preview.includes(c));
    s.preview = s.preview.filter((c) => !cs.includes(c));
    out.push({ type: 'ready', colors: cs, left: s.preview.slice() });
    if (!s.preview.length) { dealStart(s); out.push({ type: 'deal' }); }
  }

  /**
   * 计算掷出 roll 后的合法行动
   * 注意：基础规则下场上只会有一架在途飞机，但道具（如“第二条路”）会造成多架同色飞机同时在场，
   * 所以这里以及撞子、叠子的逻辑都按“多架在途飞机”来写，请勿简化。
   */
  function legalMoves(state, color, roll) {
    const ps = state.planes[color];
    const fr = state.frozen ? state.frozen[color] : null;
    const inFlight = [], inHangar = [];
    ps.forEach((p, i) => {
      if (p === HANGAR) inHangar.push(i);
      else if (isInFlight(p)) inFlight.push(i);
    });
    const moves = [];
    if (inFlight.length === 0) {
      if (takeoffRoll(state, color, roll)) inHangar.forEach((i) => moves.push({ plane: i, kind: 'takeoff' }));
    } else {
      inFlight.forEach((i) => { if (!fr || fr[i] !== 2) moves.push({ plane: i, kind: 'move' }); });
      if (roll === 6 && (state.rules.classicTakeoff || (state.effects && hasFx(state, 'earlyBird', color)) || hasTrait(state, color, 'oldschool'))) {   // 守旧者：场上有飞机掷 6 也能起飞
        inHangar.forEach((i) => moves.push({ plane: i, kind: 'takeoff' }));
      }
    }
    return moves;
  }

  // ---------------- 持续效果 ----------------
  const findEffect = (s, card, target, plane) => {
    for (let k = s.effects.length - 1; k >= 0; k--) {
      const e = s.effects[k];
      if (e.card === card && e.target === target && (plane === undefined || e.plane === plane)) return e;
    }
    return null;
  };
  /**
   * 持续生效的卡不叠加：同一张卡在同一个玩家身上（作用于飞机的卡：在这个玩家的任意一架飞机上）只能有一个效果，
   * 再用只刷新持续时间，飞机不变（选目标时也只让选已经有这个效果的那架）
   */
  const lastingOn = (s, card, target) => s.effects.find((x) => x.card === card && x.target === target) || null;
  function addEffect(s, out, card, by, target, left, plane, multi) {
    // 效果：卡打出后马上回卡池，留在场上的只是效果；同一个玩家（含自家飞机）同一种效果只能有一个，再用只刷新时间
    // late = 1：对别人用的卡内部多记 1 轮（从对方下一个回合起算），显示时减掉，到对方回合开始时清掉
    const late = left !== null && left < FOREVER && target !== by && s.players.some((p) => p.color === target) ? 1 : 0;
    if (!multi) toPool(s, card);
    const old = lastingOn(s, card, target);
    if (old) {
      if (left !== null && old.left !== null && left > old.left) { old.left = left; old.late = late; }
      old.by = by;
      out.push({ type: 'refresh', effect: { ...old } });
      return old;
    }
    const e = { uid: ++s.uid, card, by, target, left, tick: target, late };
    if (plane !== undefined) e.plane = plane;
    s.effects.push(e);
    out.push({ type: 'effect', effect: { ...e } });
    return e;
  }
  function expire(s, out, e, why = 'end') {
    const k = s.effects.indexOf(e);
    if (k < 0) return;
    s.effects.splice(k, 1);
    out.push({ type: 'expire', effect: { ...e }, why });
  }
  /** 场地效果：作用于整张地图或某个终点，画在棋盘上，不在玩家栏里 */
  const FIELD_FX = ['hub', 'despair'];
  /** 一名玩家（含他的飞机）身上的效果，按玩家栏从左到右的顺序：按轮数算的在前，只管一个回合的在后 */
  const effectsOf = (s, color) => {
    const mine = s.effects.filter((e) => e.target === color && !FIELD_FX.includes(e.card));
    return [...mine.filter((e) => e.left !== null), ...mine.filter((e) => e.left === null)];
  };
  const hasShield = (s, color) => s.effects.some((e) => e.card === 'nullify' && e.target === color);
  /** 护体挡住别人对自己用的持续卡 */
  const shieldBlocks = (s, e) => e.by !== e.target && !isBasic(e.card) && e.card !== 'mute' && hasShield(s, e.target);
  /** 你睡着了？ */
  const asleep = (s, c) => s.effects.some((e) => e.card === 'sleep' && e.target === c && !shieldBlocks(s, e));
  /**
   * 持续多轮的卡此刻是否起作用（同步判断）：护体挡住别人用的；睡着的人身上的持续卡都不起作用。
   * 这类卡生效期间不开“无懈可击”窗口，所以同步判断和 effectActive 的结果一致。
   */
  function fxOn(s, e) {
    if (!e || shieldBlocks(s, e)) return false;
    if (e.card !== 'sleep' && asleep(s, e.target)) return false;
    return true;
  }
  const hasFx = (s, card, c, plane) => s.effects.some((e) => e.card === card && e.target === c && (plane === undefined || e.plane === plane) && fxOn(s, e));
  const isHidden = (s, c, i) => hasFx(s, 'hide', c, i);
  /**
   * 只剩永久灵魂：自家别的飞机都到终点了（机库、场上都没有），普通的掷骰没有东西可走，直接拿来走灵魂。
   * 返回这次要走的灵魂（效果）；有好几个时先走最早的那个，其余的照旧各自再掷一次。没有就返回 null
   */
  function loneGhost(s, c) {
    if (!s.planes[c].includes(GONE) || !s.planes[c].every((p) => p === GONE || p === FINISH)) return null;
    return s.effects.find((e) => e.card === 'spirit' && e.target === c && e.pos != null && fxOn(s, e)) || null;
  }
  /** 接下来这次普通掷骰是不是直接走永久灵魂。负金币、长远投资时普通掷骰有别的用处（还债、拿卡），不合并 */
  const loneRoll = (s, c) => (s.ti.ghostRoll || s.coins[c] < 0 || hasFx(s, 'invest', c) ? null : loneGhost(s, c));
  /** 不能用卡（睡着了、不敢高声语）；“有懈可击”只禁无懈可击 */
  const canUseCards = (s, c) => s.rules.cards && !isOut(s, c) && !asleep(s, c) && !hasFx(s, 'silence', c);
  /** 只被“不敢高声语”禁着（没睡着）：除了无事发生，别的卡都不能用 */
  const silenced = (s, c) => s.rules.cards && !isOut(s, c) && !asleep(s, c) && hasFx(s, 'silence', c);
  const canReact = (s, c, card) => canUseCards(s, c) && s.hands[c].includes(card) && !((card === 'nullify' || card === 'bounce') && hasFx(s, 'mute', c))
    && !((card === 'molt' || card === 'localize') && hasTrait(s, c, 'boats'));   // 破釜沉舟：不能对自家飞机用卡
  /** 飞机此刻的方向：回头是岸（永久）、南辕北辙（本回合）各反一次；在终点跑道里总是正着走 */
  function dirOf(s, c, i) {
    if (laneOf(c, s.planes[c][i])) return s.cross[c][i] ? -1 : 1;   // 四通八达穿过来的：沿跑道往外走
    let d = s.rev[c][i] ? -1 : 1;
    if (hasFx(s, 'wrongway', c, i)) d = -d;
    return d;
  }
  /** 最新的点数类效果（随心所欲 / 步步为营 / 六六大顺） */
  function diceFx(s, c) {
    for (let k = s.effects.length - 1; k >= 0; k--) {
      const e = s.effects[k];
      if (DICE_FX.includes(e.card) && e.target === c) return e;
    }
    return null;
  }
  /** 这次掷骰要玩家做什么选择：'whim' 随心所欲自己定点数 / 'two' 三心二意掷两个选一个 / false 照常掷；遥控骰子另算 */
  function rollChoice(s) {
    if (s.phase !== 'start' && s.phase !== 'roll') return false;
    const c = currentColor(s);
    if (s.ti.wind && !s.ti.ghostRoll) return 'wind';   // 呼风唤雨：这次自己定步数
    if (s.ti.remote) return false;
    const e = diceFx(s, c);
    if (!e || !fxOn(s, e)) return false;
    return e.card === 'whim' ? 'whim' : e.card === 'twoDice' ? 'two' : false;
  }

  /** 卡片对谁有利、对谁有害（给“无懈可击”的提问和电脑判断用） */
  function impact(card, by, target) {
    const other = target && target !== by ? target : null;
    switch (card) {
      case 'skip': case 'ones': case 'strike': case 'sleep': case 'mute': case 'backfire': case 'tired': case 'silence':
      case 'steal': case 'stealPro': case 'nogo': case 'wrongway': case 'uturn': case 'teleport': case 'regret': case 'fight': case 'swap':
      case 'punch': case 'raid': case 'halve': case 'drain': case 'knife': case 'bully': case 'bounty': case 'spite': case 'despair': case 'bet':
      case 'reveal': case 'together': case 'evict':
        return { helps: other ? by : null, harms: other };
      case 'invest': return other ? { helps: null, harms: target } : { helps: by, harms: null };
      case 'sixes': case 'hide': return { helps: target || by, harms: null };
      case 'block': case 'ice': case 'bomb': case 'thin': case 'fake': case 'calm': return { helps: null, harms: null };
      default: return { helps: by, harms: null };
    }
  }

  /** “反弹”能改成作用在谁的哪架飞机上（返回飞机序号列表；选玩家的卡返回 [null]）；不能反弹返回空列表 */
  function bounceTargets(s, ctx) {
    const newT = ctx.src || ctx.by;
    if (!newT || isOut(s, newT)) return [];
    const base = ctx.base || ctx.card;
    if (PIECE_CARDS.has(base)) {
      return s.planes[newT].map((p, i) => i).filter((i) => isInFlight(s.planes[newT][i]) && !isHidden(s, newT, i)
        && !(REV_CARDS.has(base) && laneOf(newT, s.planes[newT][i])));
    }
    if (base === 'evict') return s.planes[newT].map((p, i) => i).filter((i) => evictable(s, newT, i) && !isHidden(s, newT, i));
    if (base === 'steal' || base === 'stealPro' || base === 'regret') return s.hands[newT].length ? [null] : [];
    if (base === 'bully') return s.coins[newT] >= 1 && s.coins[newT] < ROB_LIMIT ? [null] : [];
    return [null];
  }

  /**
   * “无懈可击”窗口：按顺序问持有者是否作废 ctx 描述的效果，可连锁。
   * 卡片的目标本人同时可以选“反弹”（ctx.bounceable），反弹成功时改写 ctx.target / ctx.plane / ctx.src。
   * ctx: {kind:'play'|'instance'|'barrier'|'nullify'|'bounce', card, by, src?, target, plane?, helps, harms, ...}
   * 返回 true 表示被作废。
   */
  function* contest(s, out, ctx) {
    if (!s.rules.cards) return false;
    const sender = ctx.src || ctx.by;
    const basic = isBasic(ctx.card);   // 基础卡不能被无懈可击作废（反弹照旧可以）
    const mute = ctx.kind === 'play' && ctx.card === 'mute';   // 有懈可击：不能被无懈可击、反弹作用（护体也挡不住）
    const shielded = () => !basic && ctx.target && sender && ctx.target !== sender && hasShield(s, ctx.target);
    const n = s.players.length;
    /** p 此刻能用来回应的卡（不含除你武器） */
    const optionsOf = (p) => {
      const opts = [];
      let redirect = [];
      if (p === sender || mute || ctx.lasting || shielded()) return { opts, redirect };
      if (!basic && canReact(s, p, 'nullify')) opts.push('nullify');
      if (ctx.bounceable && p === ctx.target && canReact(s, p, 'bounce')) {
        redirect = bounceTargets(s, ctx);
        if (redirect.length) opts.push('bounce');
      }
      if ((ctx.base || ctx.card) === 'bully' && p === ctx.target && canReact(s, p, 'free')) opts.push('free');
      return { opts, redirect };
    };
    // 除你武器：卡片一弹出就能抢（打出的卡已经离手：play 还没进卡池，nullify/bounce 已经进了），所以先问有这张卡的人。
    // 同时还能用无懈可击、反弹等的人只问一次，几张卡一起给他选；答过“不用”的后面不再问。
    const asked = new Set();
    const owner = ctx.by;
    if ((ctx.kind === 'play' || ctx.kind === 'nullify' || ctx.kind === 'bounce') && canSnatch(s, owner, ctx.card)) {
      const from = playerIndex(s, owner);
      for (let k = 1; k < n; k++) {
        const p = s.players[(from + k) % n].color;
        if (isOut(s, p) || isOut(s, owner) || !canReact(s, p, 'disarm')) continue;
        const { opts, redirect } = optionsOf(p);
        let pick;
        if (opts.length) {
          const options = ['disarm', ...opts];
          const ans = yield { kind: 'react', card: 'disarm', options, player: p, ctx: slim(ctx) };
          pick = ans === true ? 'disarm' : ans;
          asked.add(p);
        } else if (yield snatchAsk(p, owner, ctx.card, ctx.harms)) pick = 'disarm';
        if (pick === 'disarm') {
          if (yield* useDisarm(s, out, p, owner, ctx.card)) {
            yield* takePlayed(s, out, p, owner, ctx.card, ctx.kind !== 'play');
            return true;
          }
          asked.delete(p);   // 除你武器被作废：其余的卡还可以用
        } else if (pick) {
          const r = yield* useReact(s, out, ctx, p, pick, opts, redirect);
          if (r !== null) return r;
        }
      }
    }
    if (mute) return false;
    if (shielded()) {
      out.push({ type: 'shielded', color: ctx.target, ctx: slim(ctx) });
      return true;
    }
    if (ctx.lasting) return false;   // 持续多轮的卡生效期间不能被无懈可击（打出时可以）
    const start = sender ? playerIndex(s, sender) : s.turn;
    for (let k = 1; k <= n; k++) {
      const p = s.players[(start + k) % n].color;
      if (p === sender || isOut(s, p) || asked.has(p)) continue;
      const { opts, redirect } = optionsOf(p);
      if (!opts.length) continue;
      const ans = yield { kind: 'react', card: opts[0], options: opts, player: p, ctx: slim(ctx) };
      const r = yield* useReact(s, out, ctx, p, ans === true ? opts[0] : ans, opts, redirect);
      if (r !== null) return r;
    }
    return false;
  }
  /** p 用 pick 回应 ctx：true 作废了，false 反弹成功（不再问别人），null 没用成（继续问） */
  function* useReact(s, out, ctx, p, pick, opts, redirect) {
    const sender = ctx.src || ctx.by;
    if (pick === 'nullify' && opts.includes('nullify') && canReact(s, p, 'nullify')) {
      s.hands[p].splice(s.hands[p].indexOf('nullify'), 1);
      toPool(s, 'nullify');
      out.push({ type: 'card', color: p, card: 'nullify', react: true, vs: slim(ctx) });
      const countered = yield* contest(s, out, {
        kind: 'nullify', card: 'nullify', by: p, target: sender, helps: ctx.harms || null, harms: ctx.helps || sender || null, vs: slim(ctx),
      });
      if (!countered) {
        out.push({ type: 'negated', ctx: slim(ctx), by: p });
        return true;
      }
    } else if (pick === 'free' && opts.includes('free')) {
      // 免费主义：钱不被抢走
      takeCard(s, p, s.hands[p].indexOf('free'));
      out.push({ type: 'card', color: p, card: 'free', react: true, vs: slim(ctx) });
      const countered = yield* contest(s, out, { kind: 'play', card: 'free', by: p, target: p, helps: p, harms: sender || null });
      toPool(s, 'free');
      if (!countered) {
        out.push({ type: 'free', color: p, why: 'bully', by: sender });
        out.push({ type: 'negated', ctx: slim(ctx), by: p, free: true });
        return true;
      }
    } else if (pick === 'bounce' && opts.includes('bounce')) {
      s.hands[p].splice(s.hands[p].indexOf('bounce'), 1);
      toPool(s, 'bounce');
      let plane;
      if (redirect[0] !== null) {
        if (redirect.length === 1) plane = redirect[0];
        else {
          const q = yield { kind: 'bouncePlane', player: p, color: sender, choices: redirect, ctx: slim(ctx) };
          plane = redirect.includes(q) ? q : redirect[0];
        }
      }
      out.push({ type: 'card', color: p, card: 'bounce', react: true, vs: slim(ctx) });
      const bctx = {
        kind: 'bounce', card: 'bounce', base: ctx.base || ctx.card, by: p, src: p, target: sender, plane,
        bounceable: true, helps: p, harms: sender, vs: slim(ctx),
      };
      if (!(yield* contest(s, out, bctx))) {
        ctx.target = bctx.target; ctx.plane = bctx.plane; ctx.src = bctx.src;
        out.push({ type: 'bounced', by: p, card: ctx.base || ctx.card, target: ctx.target, plane: ctx.plane });
        return false;
      }
      // 反弹被作废：效果仍作用在原目标上，继续问后面的人
    }
    return null;
  }
  // 连锁时（作废“作废”）提问里要写清原来那张卡：目标、飞机、格子都带上
  const VS_KEYS = ['kind', 'card', 'base', 'by', 'target', 'plane', 'plane2', 'cell', 'taken'];
  const slimVs = (v) => { const o = {}; for (const k of VS_KEYS) if (v[k] !== undefined) o[k] = v[k]; if (v.vs) o.vs = slimVs(v.vs); return o; };
  const slim = (ctx) => { const o = { ...ctx }; if (o.vs) o.vs = slimVs(o.vs); return o; };
  /** 除你武器和别的卡放在一起问时，拆成两问（电脑用）：先看抢不抢，再看其余的卡 */
  function splitReact(ask) {
    if (ask.kind !== 'react' || ask.card !== 'disarm' || !ask.options || ask.options.length < 2) return null;
    const rest = ask.options.filter((c) => c !== 'disarm');
    return [snatchAsk(ask.player, ask.ctx.by, ask.ctx.card, ask.ctx.harms), { ...ask, card: rest[0], options: rest }];
  }
  /** 电脑回答合在一起的提问；answer 是平时回答单个提问的函数 */
  function answerSplit(ask, answer) {
    const two = splitReact(ask);
    if (!two) return undefined;
    if (answer(two[0])) return 'disarm';
    const v = answer(two[1]);
    return v === true ? two[1].card : v;
  }

  /** 持续卡在本回合是否生效（第一次用到时开“无懈可击”窗口，结果缓存到回合结束） */
  function* effectActive(s, out, e) {
    if (!e) return false;
    if (e.uid in s.ti.fx) return s.ti.fx[e.uid];
    let ok;
    if (e.card !== 'sleep' && asleep(s, e.target)) ok = false;
    else if (isLasting(e.card)) ok = fxOn(s, e);
    else ok = !(yield* contest(s, out, { kind: 'instance', card: e.card, by: e.by, target: e.target, uid: e.uid, ...impact(e.card, e.by, e.target) }));
    s.ti.fx[e.uid] = ok;
    return ok;
  }

  // ---------------- 卡片隐藏 ----------------
  // s.secret[color][card]：这名玩家手里这种卡有几张别人看不见。同种卡里排在最后的几张算看不见的，
  // 这样按 indexOf 拿走一张时，先拿走的是公开的那张，和计数的含义一致。
  function fixSecret(s, c) {
    const m = s.secret && s.secret[c];
    if (!m) return;
    for (const id of Object.keys(m)) {
      const n = s.hands[c].filter((x) => x === id).length;
      if (m[id] > n) m[id] = n;
      if (!(m[id] > 0)) delete m[id];
    }
  }
  /** 整手牌都设为看不见（开局发牌、换牌） */
  function hideAll(s, c) {
    if (!s.rules.hidden) return;
    const m = (s.secret[c] = {});
    s.hands[c].forEach((x) => { m[x] = (m[x] || 0) + 1; });
  }
  /** 每张手牌是否对别人隐藏 */
  function secretFlags(s, c) {
    const hand = s.hands[c];
    const flags = hand.map(() => false);
    const m = (s.rules.hidden && s.secret && s.secret[c]) || {};
    const left = {};
    for (const id of Object.keys(m)) left[id] = m[id];
    for (let i = hand.length - 1; i >= 0; i--) if (left[hand[i]] > 0) { flags[i] = true; left[hand[i]]--; }
    return flags;
  }
  /** 按位置从手牌里拿走一张（拿走的是看不见的那张，隐藏数就减一） */
  function takeCard(s, c, idx) {
    const hidden = s.rules.hidden && secretFlags(s, c)[idx];
    const [card] = s.hands[c].splice(idx, 1);
    if (hidden) s.secret[c][card]--;
    fixSecret(s, c);
    return card;
  }
  /** viewer 眼里 owner 的手牌：看不见的那几张是 null。viewer 为空（旁观）时全看得见 */
  function visibleHand(s, viewer, owner) {
    const hand = s.hands[owner];
    if (!s.rules.hidden || viewer == null || viewer === owner) return hand.slice();
    const f = secretFlags(s, owner);
    return hand.map((c, i) => (f[i] ? null : c));
  }

  // ---------------- 得卡 ----------------
  function* gain(s, out, color, card, src) {
    fixSecret(s, color);
    s.hands[color].push(card);
    const hidden = !!(s.rules.hidden && SECRET_SRC.has(src));
    if (hidden) s.secret[color][card] = (s.secret[color][card] || 0) + 1;
    out.push({ type: 'gain', color, card, src, hidden });
    yield* trimHand(s, out, color);
  }
  /**
   * 除你武器：有人用卡（主动、被动）时，从 owner 下家开始依次问持有者要不要抢。
   * 抢到（没被作废）返回抢的人；救命卡抢不了。
   */
  function* snatch(s, out, owner, card, harms) {
    if (!canSnatch(s, owner, card)) return null;
    const n = s.players.length, start = playerIndex(s, owner);
    for (let k = 1; k < n; k++) {
      const p = s.players[(start + k) % n].color;
      if (isOut(s, p) || isOut(s, owner) || !canReact(s, p, 'disarm')) continue;
      const use = yield snatchAsk(p, owner, card, harms);
      if (use && (yield* useDisarm(s, out, p, owner, card))) return p;
    }
    return null;
  }
  const canSnatch = (s, owner, card) => !!(s.rules.cards && card && !SAVE_CARDS.includes(card) && !isOut(s, owner));
  const snatchAsk = (p, owner, card, harms) => ({ kind: 'react', card: 'disarm', player: p, ctx: { kind: 'disarm', by: p, target: owner, card, harms: harms || null } });
  /** p 用除你武器抢 owner 的卡；返回有没有抢成（没被作废） */
  function* useDisarm(s, out, p, owner, card) {
    if (!s.hands[p].includes('disarm')) return false;
    takeReact(s, p, 'disarm');
    out.push({ type: 'card', color: p, card: 'disarm', react: true, vs: { card, by: owner } });
    const neg = yield* contest(s, out, { kind: 'play', card: 'disarm', by: p, target: owner, helps: p, harms: owner });
    toPool(s, 'disarm');
    return !neg;
  }
  /** 打出的卡被抢（不经过 contest 的，如防御） */
  function* snatchPlayed(s, out, owner, card, pooled, harms) {
    const th = yield* snatch(s, out, owner, card, harms);
    if (!th) return false;
    yield* takePlayed(s, out, th, owner, card, pooled);
    return true;
  }
  /** pooled 表示这张卡已经放回卡池了（要拿回来），否则记一笔，之后那次放回卡池跳过 */
  function* takePlayed(s, out, th, owner, card, pooled) {
    if (pooled) s.pool[card]--;
    else (s.unpool = s.unpool || {})[card] = (s.unpool[card] || 0) + 1;
    yield* giveSnatched(s, out, th, owner, card);
  }
  /** 抢到的卡进 thief 手里（所有人可见），手牌超了照常弃 */
  function* giveSnatched(s, out, thief, from, card) {
    fixSecret(s, thief);
    s.hands[thief].push(card);
    out.push({ type: 'disarmed', color: thief, from, card });
    yield* trimHand(s, out, thief);
  }
  /** 手牌超过 8 张：一张张弃到 8 张 */
  function* trimHand(s, out, color) {
    while (s.hands[color].length > handMax(s, color)) {
      let idx = yield { kind: 'discard', player: color };
      if (!(idx >= 0 && idx < s.hands[color].length)) idx = 0;
      const c = takeCard(s, color, idx);
      toPool(s, c);
      out.push({ type: 'discard', color, card: c });
    }
  }
  /** 睡着的人拿不到卡 */
  function sleepyNoGain(s, out, color, src) {
    if (!asleep(s, color)) return false;
    out.push({ type: 'noGain', color, src });
    return true;
  }
  function* gainDraw(s, out, color, src) {
    if (!s.rules.cards || sleepyNoGain(s, out, color, src)) return;
    const c = drawFromPool(s);
    if (!c) { out.push({ type: 'poolEmpty', color }); return; }
    yield* gain(s, out, color, c, src);
  }
  /** 抽两张选一张，另一张放回卡池 */
  function* pickTwo(s, out, color, src) {
    if (!s.rules.cards || sleepyNoGain(s, out, color, src)) return;
    const a = drawFromPool(s), b = drawFromPool(s);
    const opts = [a, b].filter(Boolean);
    if (!opts.length) { out.push({ type: 'poolEmpty', color }); return; }
    let k = 0;
    if (opts.length === 2) {
      k = yield { kind: 'pick', player: color, options: opts };
      if (k !== 1) k = 0;
      toPool(s, opts[1 - k]);
    }
    out.push({ type: 'pick', color, card: opts[k], other: opts.length === 2 ? opts[1 - k] : null, src });
    yield* gain(s, out, color, opts[k], src);
  }

  // ---------------- 金币 ----------------
  /** 理财大师：金币从少于 10 涨到 10 或更多，记一张待发的卡（这个行动结束时发） */
  function coinRise(s, c, before, after) {
    if (before < FINANCE_AT && after >= FINANCE_AT && hasTrait(s, c, 'finance')) {
      if (!s.financeDue) s.financeDue = {};
      s.financeDue[c] = (s.financeDue[c] || 0) + 1;
    }
  }
  function* financeFlush(s, out) {
    for (let guard = 0; s.financeDue && guard < 50; guard++) {
      const c = Object.keys(s.financeDue).find((k) => s.financeDue[k] > 0);
      if (!c) break;
      s.financeDue[c]--;
      if (isOut(s, c) || s.phase === 'over') continue;
      out.push({ type: 'finance', color: c });
      yield* gainDraw(s, out, c, 'finance');
    }
    s.financeDue = null;
  }
  function addCoins(s, out, c, n, src, from) {
    if (!(n > 0) || isOut(s, c)) return 0;
    coinRise(s, c, s.coins[c], s.coins[c] + n);
    s.coins[c] += n;
    out.push({ type: 'coins', color: c, delta: n, coins: s.coins[c], src, from });
    return n;
  }
  /** 被动用一张手牌（从手里拿走，隐藏计数一起改） */
  const takeReact = (s, c, card) => takeCard(s, c, s.hands[c].indexOf(card));
  /** 紧急补给：金币降到 1 枚或更少的那一刻问一次 */
  function* askEmergency(s, out, c) {
    if (!canReact(s, c, 'emergency')) return;
    const use = yield { kind: 'react', card: 'emergency', player: c, ctx: { kind: 'emergency', by: c, target: c, coins: s.coins[c] } };
    if (!use || !s.hands[c].includes('emergency')) return;
    takeReact(s, c, 'emergency');
    out.push({ type: 'card', color: c, card: 'emergency', react: true });
    const neg = yield* contest(s, out, { kind: 'play', card: 'emergency', by: c, target: c, helps: c, harms: null });
    toPool(s, 'emergency');
    if (!neg) addCoins(s, out, c, 6, 'emergency');
  }
  /** 金币减少（付钱、被抢）。返回实际少了多少 */
  function* loseCoins(s, out, c, n, src, to, neg) {
    const before = s.coins[c];
    const lost = neg ? Math.max(0, n) : Math.max(0, Math.min(before, n));   // neg：可以付到负数（不公平赌约、超前消费）
    if (!lost) return 0;
    s.coins[c] -= lost;
    out.push({ type: 'coins', color: c, delta: -lost, coins: s.coins[c], src, to });
    if (before > 1 && s.coins[c] <= 1) yield* askEmergency(s, out, c);
    if (TG_COINS.has(src)) yield* askTogether(s, out, c, { what: 'coins', amount: lost, src });
    return lost;
  }
  /**
   * 付 n 金币（给游戏；to 有值时付给那名玩家）。持有“免费主义”时先问要不要免掉这一次。
   * 返回 true 表示用免费主义免掉了（收钱的人拿不到钱）
   */
  /** 要付 n 金币时问要不要用免费主义；用了（没被作废）返回 true */
  function* askFree(s, out, c, n, why, to) {
    if (!canReact(s, c, 'free')) return false;
    const use = yield { kind: 'react', card: 'free', player: c, ctx: { kind: 'pay', by: c, target: c, amount: n, why, to } };
    if (!use || !s.hands[c].includes('free')) return false;
    takeReact(s, c, 'free');
    out.push({ type: 'card', color: c, card: 'free', react: true });
    const neg = yield* contest(s, out, { kind: 'play', card: 'free', by: c, target: c, helps: c, harms: to || null });
    toPool(s, 'free');
    if (!neg) { out.push({ type: 'free', color: c, amount: n, why, to }); return true; }
    return false;
  }
  function* pay(s, out, c, n, why, to, opt = {}) {
    if (!(n > 0)) return false;
    if (!opt.noFree && (yield* askFree(s, out, c, n, why, to))) return true;
    yield* loseCoins(s, out, c, n, why, to, opt.neg);
    if (to) addCoins(s, out, to, n, why, c);
    return false;
  }
  /** 能用来买东西的金币：负数的购买能力和 0 一样 */
  const spendable = (s, c) => Math.max(0, s.coins[c]);
  /** 超前消费的效果：这期间商店、交易所买东西可以把金币花成负数，不问、不用卡 */
  const owes = (s, c) => hasFx(s, 'credit', c);
  /** 钱不够时能不能买：有效果，或手里有超前消费可以被动用 */
  const canOwe = (s, c) => owes(s, c) || canReact(s, c, 'credit');
  /**
   * 超前消费：钱不够买 card 时问要不要用；用了（没被作废）这次购买可以让金币变成负数。
   * 返回 true 时卡已经从手里拿走，调用的人负责放回卡池（自由买卖没成交时还给玩家）
   */
  function* askCredit(s, out, c, card, price, where) {
    if (owes(s, c)) return 'fx';   // 有效果：直接可以欠
    if (!canReact(s, c, 'credit')) return false;
    const use = yield { kind: 'react', card: 'credit', player: c, ctx: { kind: 'credit', by: c, target: c, card, price, coins: s.coins[c], where } };
    if (!use || !s.hands[c].includes('credit')) return false;
    takeReact(s, c, 'credit');
    out.push({ type: 'card', color: c, card: 'credit', react: true });
    const neg = yield* contest(s, out, { kind: 'play', card: 'credit', by: c, target: c, helps: c, harms: null });
    if (neg) { toPool(s, 'credit'); return false; }
    out.push({ type: 'credit', color: c, card, price, where });
    return true;
  }
  /**
   * 拼点：每人转一次轮盘得 0~99，从大到小排顺序；同点数的人重新转，直到分出大小。
   * 转之前按顺序问手里有“胜券在握”的人：用了（没被作废）就不用转、直接排最前；几个人都用了，他们之间再拼一次。
   * 返回排好的颜色列表。轮盘动画只是把这里定好的点数转出来。
   */
  function* rolloff(s, out, list, why) {
    list = list.slice();
    if (list.length < 2) return list;
    const sure = [];
    for (const c of list) {
      if (!canReact(s, c, 'sure')) continue;
      const use = yield { kind: 'react', card: 'sure', player: c, ctx: { kind: 'rolloff', by: c, target: c, why, players: list } };
      if (!use || !s.hands[c].includes('sure')) continue;
      takeReact(s, c, 'sure');
      out.push({ type: 'card', color: c, card: 'sure', react: true });
      const neg = yield* contest(s, out, { kind: 'play', card: 'sure', by: c, target: c, helps: c, harms: null });
      toPool(s, 'sure');
      if (!neg) sure.push(c);
    }
    const rounds = [];
    const spin = (group) => {
      if (group.length < 2) return group.slice();
      const values = {};
      group.forEach((c) => { values[c] = hasTrait(s, c, 'fortune') ? 50 + Math.floor(rand(s) * 50) : Math.floor(rand(s) * 100); });   // 气运之子：50~99
      rounds.push({ players: group.slice(), values });
      const byV = {};
      group.forEach((c) => { (byV[values[c]] = byV[values[c]] || []).push(c); });
      return Object.keys(byV).map(Number).sort((a, b) => b - a).flatMap((v) => spin(byV[v]));
    };
    const rest = list.filter((c) => !sure.includes(c));
    const order = [...spin(sure), ...spin(rest)];
    out.push({ type: 'rolloff', why, players: list, sure, rounds, order });
    return order;
  }
  /** 经济大萧条：color 不能用商店、补给点、据点、便携商店、交易所（出卡人自己不受影响）；不给 color 时看全场有没有 */
  const slumped = (s, color) => s.effects.some((e) => e.card === 'slump' && (color === undefined || (e.target === color && fxOn(s, e))));
  /** 四通八达：走过终点不退回，穿到对面的终点格 */
  const hubOn = (s) => s.effects.some((e) => e.card === 'hub');
  /** 绝望时刻：这条跑道的终点格关闭 */
  const closedF = (s, lane) => s.effects.some((e) => e.card === 'despair' && e.target === lane);

  // ---------------- 血量 ----------------
  const hangarCount = (s, c) => s.planes[c].filter((p) => p === HANGAR).length;
  /**
   * 防御：防御力 = 机库里的飞机数 × 15（60/45/30/15/0）；防御值 = 防御力 × 倍率，四舍五入。
   * 先加算后乘算（现在只有加算）：100% + 高级防御术 100% − 对方灵巧 50%，最低 0%。
   */
  function defense(s, c, attacker) {
    const base = DEF_PER_PLANE * hangarCount(s, c);
    let pct = 0;
    if (hasFx(s, 'armor', c)) pct += 1;
    if (attacker && attacker !== c && hasFx(s, 'nimble', attacker)) pct -= 0.5;
    const m = Math.max(0, 1 + pct);
    return { base, value: Math.round(base * m), m };
  }
  /** 攻击值 = 攻击力 × 倍率（先加算后乘算；现在只有加算：100% + 野蛮 100%），四舍五入 */
  function attackValue(s, by, power) {
    let pct = 0;
    if (by && hasFx(s, 'rage', by)) pct += 1;
    return Math.round(power * Math.max(0, 1 + pct));
  }
  function heal(s, out, c, amount, src) {
    const g = Math.max(0, Math.min(s.maxHp[c] - s.hp[c], Math.round(amount)));
    s.hp[c] += g;
    out.push({ type: 'hp', color: c, delta: g, hp: s.hp[c], max: s.maxHp[c], src });
    return g;
  }
  /** 提升血量上限（最多 650），不回血 */
  function raiseMax(s, out, c, amount, src) {
    if (!s.rules.hp) return;
    const before = s.maxHp[c];
    s.maxHp[c] = Math.min(HP_CAP, before + amount);
    out.push({ type: 'maxHp', color: c, delta: s.maxHp[c] - before, max: s.maxHp[c], hp: s.hp[c], src });
  }
  /** 扣血（最多扣到 0）；归 0 时问救命卡，没有就失败。返回实际掉的血 */
  function* hurt(s, out, c, amount, src, by) {
    if (isOut(s, c)) return 0;
    const lost = Math.max(0, Math.min(s.hp[c], Math.round(amount)));
    s.hp[c] -= lost;
    out.push({ type: 'hp', color: c, delta: -lost, hp: s.hp[c], max: s.maxHp[c], src, by });
    if (s.hp[c] <= 0) yield* nearDeath(s, out, c, by, src);
    if (lost >= 60 && !TG_NO_HP.has(src)) yield* askTogether(s, out, c, { what: 'hp', amount: lost, src });
    return lost;
  }
  /**
   * 基础卡的攻击：“坚守”挡住；伤害 = 攻击值 − 防御值（不小于 0）。腰斩是真实伤害：当前生命值的一半，无视防御。
   * 返回实际掉的血。
   */
  function* attack(s, out, by, target, card, power) {
    if (isOut(s, target)) return 0;
    if (hasFx(s, 'hold', target)) { out.push({ type: 'holdBlock', color: target, by, card }); return 0; }
    let atk, def, dmg;
    if (card === 'halve') { dmg = Math.round(s.hp[target] / 2); atk = dmg; def = 0; }
    else {
      atk = attackValue(s, by, power);
      def = defense(s, target, by).value;
      dmg = Math.max(0, atk - def);
    }
    out.push({ type: 'attack', color: by, target, card, atk, def, dmg, pierce: card === 'halve' });
    return yield* hurt(s, out, target, dmg, card, by);
  }
  /** 普通防御术：被普通攻击术、劫掠、腰斩、窃取攻击时问目标（挡不住小刀；坚守生效时不用问） */
  function* guardAsk(s, out, target, by, card) {
    if (hasFx(s, 'hold', target) || !canReact(s, target, 'guardB')) return false;
    const use = yield { kind: 'react', card: 'guardB', player: target, ctx: { kind: 'attack', card, by, target, harms: target } };
    if (!use || !s.hands[target].includes('guardB')) return false;
    s.hands[target].splice(s.hands[target].indexOf('guardB'), 1);
    toPool(s, 'guardB');
    out.push({ type: 'card', color: target, card: 'guardB', react: true });
    if (yield* snatchPlayed(s, out, target, 'guardB', true)) return false;
    out.push({ type: 'guarded', color: target, by, card });
    return true;
  }
  /** 救命卡：血量归 0 时任何时候都能用（睡着、被禁止出卡也行），不能被作废 */
  const saveOptions = (s, c) => SAVE_CARDS.filter((k) => s.hands[c].includes(k) && (k !== 'desperate' || s.hands[c].length >= 2));
  function* nearDeath(s, out, c, by, src) {
    while (s.hp[c] <= 0 && s.rules.cards) {
      const opts = saveOptions(s, c);
      if (!opts.length) break;
      const ans = yield { kind: 'save', player: c, options: opts, by, src };
      const card = typeof ans === 'number' ? opts[ans] : opts.includes(ans) ? ans : null;
      if (!card) break;
      s.hands[c].splice(s.hands[c].indexOf(card), 1);
      toPool(s, card);
      out.push({ type: 'card', color: c, card, react: true, save: true });
      if (card === 'revive') heal(s, out, c, s.maxHp[c] * 0.75, card);
      else if (card === 'desperate') yield* desperateDiscard(s, out, c);
      else heal(s, out, c, 60, card);
    }
    if (s.hp[c] <= 0) yield* killPlayer(s, out, c, by, src);
  }
  /** 无奈之举：自己选丢哪几张（至少 1 张），每张回复 40 */
  function* desperateDiscard(s, out, c) {
    const hand = s.hands[c];
    if (!hand.length) return;
    const ans = yield { kind: 'discardMany', player: c, options: hand.slice(), min: 1, per: 40 };
    let idx = Array.isArray(ans) ? [...new Set(ans)].filter((k) => Number.isInteger(k) && k >= 0 && k < hand.length) : [];
    if (!idx.length) idx = [0];
    idx.sort((a, b) => b - a);
    const cards = idx.map((k) => takeCard(s, c, k));
    cards.forEach((x) => toPool(s, x));
    out.push({ type: 'discardMany', color: c, cards });
    heal(s, out, c, 40 * cards.length, 'desperate');
  }
  /** 血量归 0 失败：飞机从棋盘上消失，手牌回卡池，别人对他用的持续卡结束；他放的陷阱、对别人用的卡留着 */
  function* killPlayer(s, out, c, by, src) {
    s.dead.push(c);
    out.push({ type: 'dead', color: c, by, src, place: s.players.length - s.dead.length + 1 });
    s.planes[c].forEach((p, i) => { if (p !== HANGAR && p !== FINISH) sendHangar(s, out, c, i); });
    s.hands[c].splice(0).forEach((x) => toPool(s, x));
    s.effects.filter((e) => e.target === c || e.tick === c).forEach((e) => expire(s, out, e));
    s.danger = s.danger.filter((d) => d.color !== c);
    s.skips[c] = 0;
    if (activeColors(s).length <= 1) finalize(s, out);
  }
  /** 对局结束：到终点的按先后，然后是还活着的，最后是失败的（越晚失败越靠前） */
  function finalize(s, out) {
    activeColors(s).forEach((c) => { s.ranks.push(c); out.push({ type: 'rank', color: c, place: s.ranks.length, last: true }); });
    s.dead.slice().reverse().forEach((c) => s.ranks.push(c));
    s.winner = s.ranks[0];
    s.phase = 'over';
    s.dice = null; s.legal = []; s.steps = null;
    out.push({ type: 'win', color: s.winner, ranks: s.ranks.slice() });
  }
  /** 回合开始：高级回复术回血，小刀攻击 */
  function* turnStartHp(s, out, c) {
    if (!s.rules.cards || !s.rules.hp) return;
    for (const e of s.effects.filter((x) => x.target === c && x.card === 'healPro')) if (fxOn(s, e)) heal(s, out, c, 75, 'healPro');
    for (const e of s.effects.filter((x) => x.target === c && x.card === 'knife')) {
      if (isOut(s, c) || !s.effects.includes(e) || !fxOn(s, e)) continue;
      out.push({ type: 'knifeTick', color: c, by: e.by });
      yield* attack(s, out, e.by, c, 'knife', 20);
    }
  }

  // ---------------- 卡片交易所（每 10 轮）、商店 ----------------
  /**
   * 卡片交易所，每 10 轮开张一次，两个阶段：
   * 零、低保：金币不多于 5 枚的玩家（没排名、没失败、没睡着）各得 2 金币。经济大萧条期间照发。
   * 一、促销：随机 6 张卡，每人至多买 1 张，按价值分档定价（promoPrice：价值 2–3 → 1，4–5 → 2，6+ → 3 金币）。
   *    FAF 模式按血量从低到高（相同随机）买，同时扣 60 血（血量不高于 60 不能买）；经典模式随机顺序。
   * 二、自由买卖：随机顺序，每人可以向一名对手问价一张自己看得见的卡（见 runTrade）。
   * 被经济大萧条关住的玩家不参加促销和自由买卖，手里的卡也不能被问价；所有人都被关住时交易所不开。睡着的人不参加。
   */
  function* runShop(s, out) {
    for (const c of activeColors(s)) {
      if (asleep(s, c) || s.coins[c] > DOLE_MAX) continue;
      const amount = DOLE_COINS + (hasTrait(s, c, 'subsidy') ? 1 : 0);   // 消费补贴：低保多 1 枚
      out.push({ type: 'dole', color: c, amount });
      addCoins(s, out, c, amount, 'dole');
    }
    if (activeColors(s).every((c) => slumped(s, c))) { out.push({ type: 'exchangeClosed', round: s.round - 1 }); return; }
    const order = yield* rolloff(s, out, activeColors(s).filter((c) => !asleep(s, c) && !slumped(s, c)), 'shop');
    if (s.phase === 'over') return;
    const offers = [];
    for (let k = 0; k < SHOP_SIZE; k++) { const c = drawFromPool(s); if (c) offers.push(c); }
    const paid = s.rules.hp;
    const hpCost = paid ? SHOP_COST : 0;
    if (offers.length) {
      const list = order.concat(activeColors(s).filter((c) => !order.includes(c)));   // 不能参加的排在后面，只记一句跳过
      out.push({ type: 'shopOpen', offers: offers.slice(), costs: offers.map(promoPrice), order: list, round: s.round - 1, hpCost });
      for (const c of list) {
        if (!offers.length) break;
        if (isOut(s, c)) continue;
        if (asleep(s, c)) { out.push({ type: 'shopSkip', color: c, why: 'sleep' }); continue; }
        if (slumped(s, c)) { out.push({ type: 'shopSkip', color: c, why: 'slump' }); continue; }
        if (paid && s.hp[c] <= SHOP_COST) { out.push({ type: 'shopSkip', color: c, why: 'hp' }); continue; }
        const costs = offers.map(promoPrice);
        const credit = canOwe(s, c);
        if (spendable(s, c) < Math.min(...costs) && !credit) { out.push({ type: 'shopSkip', color: c, why: 'coins' }); continue; }
        const ans = yield { kind: 'shop', player: c, options: offers.slice(), prices: offers.map(valueOf), costs, cost: Math.min(...costs), hpCost, hp: s.hp[c], coins: s.coins[c], order: list, credit };
        if (!(Number.isInteger(ans) && ans >= 0 && ans < offers.length)) { out.push({ type: 'shopSkip', color: c, why: 'pass' }); continue; }
        let owe = false;
        if (costs[ans] > spendable(s, c)) {
          owe = yield* askCredit(s, out, c, offers[ans], costs[ans], 'promo');
          if (!owe) { out.push({ type: 'shopSkip', color: c, why: 'coins' }); continue; }
          if (owe === true) toPool(s, 'credit');
        }
        const [card] = offers.splice(ans, 1);
        const cost = costs[ans];
        const free = yield* pay(s, out, c, cost, 'promo', undefined, { neg: owe });
        out.push({ type: 'buy', color: c, card, cost, value: valueOf(card), hpCost, free, promo: true });
        if (paid) yield* hurt(s, out, c, SHOP_COST, 'shop');
        if (!isOut(s, c)) yield* gain(s, out, c, card, 'promo');
      }
    }
    offers.forEach((c) => toPool(s, c));
    out.push({ type: 'shopClose', left: offers.slice() });
    if (s.phase !== 'over') yield* runTrade(s, out, order);
  }

  /** 自由买卖：buyer 能问价的卡（对手手里自己看得见、价值不超过自己金币的卡；睡着的、被经济大萧条关住的人的卡不能问） */
  function tradeOptions(s, buyer, fresh = {}) {
    const res = [];
    activeColors(s).forEach((o) => {
      if (o === buyer || asleep(s, o) || slumped(s, o)) return;
      const skip = { ...(fresh[o] || {}) };   // 这次自由买卖里 o 刚买来的卡：同名的少列几张
      visibleHand(s, buyer, o).forEach((card, index) => {
        if (card && skip[card] > 0) { skip[card]--; return; }
        if (card && (valueOf(card) <= spendable(s, buyer) || canOwe(s, buyer))) res.push({ owner: o, index, card, value: valueOf(card) });
      });
    });
    return res;
  }
  /**
   * 交易所第二阶段：自由买卖。随机顺序，每人一次问价机会（可以跳过）：
   * 选一名对手的一张自己看得见的卡，按卡片价值问价；主人同意就成交，拒绝后可以加价（每次至少 1，最多到价值的 2 倍，
   * 也不能超过自己的金币），直到主人同意，或加到 2 倍仍被拒绝（失败）。
   */
  function* runTrade(s, out, order) {
    const list = (order || activeColors(s)).filter((c) => !isOut(s, c) && !asleep(s, c) && !slumped(s, c));
    out.push({ type: 'tradeOpen', order: list });
    const fresh = {};   // 禁止倒卖：这次自由买卖里买来的卡 {颜色: {卡: 张数}}
    for (const b of list) {
      if (s.phase === 'over') return;
      if (isOut(s, b) || asleep(s, b)) continue;
      const options = tradeOptions(s, b, fresh);
      if (!options.length) { out.push({ type: 'tradeSkip', color: b, why: 'none' }); continue; }
      const ans = yield { kind: 'trade', player: b, options, coins: s.coins[b] };
      const pick = Number.isInteger(ans) && ans >= 0 && ans < options.length ? options[ans] : null;
      if (!pick) { out.push({ type: 'tradeSkip', color: b, why: 'pass' }); continue; }
      const got = yield* haggle(s, out, b, pick);
      if (got) { fresh[b] = fresh[b] || {}; fresh[b][got] = (fresh[b][got] || 0) + 1; }
    }
    out.push({ type: 'tradeClose' });
  }
  function* haggle(s, out, b, pick) {
    const { owner, card, value } = pick;
    // 超前消费：问价或加价超过自己的金币时问；用了就管这一整次讨价还价（最多出到价值的 2 倍），没成交就还给玩家
    let owe = false;
    const back = () => { if (owe === true) { s.hands[b].push('credit'); out.push({ type: 'creditBack', color: b }); } };
    const cap = () => (owe || canOwe(s, b) ? 2 * value : Math.min(2 * value, spendable(s, b)));
    let price = value;
    if (price > spendable(s, b)) {
      owe = yield* askCredit(s, out, b, card, price, 'trade');
      if (!owe) { out.push({ type: 'tradeFail', color: b, owner, card, price, why: 'coins' }); return; }
    }
    out.push({ type: 'tradeAsk', color: b, owner, card, price, value });
    for (;;) {
      const ans = yield { kind: 'tradeOffer', player: owner, buyer: b, card, price, value, max: cap(), askMax: 2 * value };
      const want = ans && typeof ans === 'object' && Number.isInteger(ans.ask) && ans.ask > price && ans.ask <= 2 * value ? ans.ask : null;
      const yes = ans === true;
      out.push({ type: 'tradeReply', color: owner, buyer: b, card, price, yes, firm: ans === 'firm', counter: want || undefined });
      if (yes) break;
      if (ans === 'firm') { out.push({ type: 'tradeFail', color: b, owner, card, price, why: 'firm' }); back(); return; }
      if (want) {
        // 卖家要价：买家决定买不买，不再讨价还价
        const buy = yield { kind: 'tradeCounter', player: b, owner, card, price: want, value, coins: s.coins[b] };
        if (buy !== true) { out.push({ type: 'tradeFail', color: b, owner, card, price: want, why: 'counterNo' }); back(); return; }
        if (want > spendable(s, b) && !owe) {
          owe = yield* askCredit(s, out, b, card, want, 'trade');
          if (!owe) { out.push({ type: 'tradeFail', color: b, owner, card, price: want, why: 'coins' }); return; }
        }
        price = want;
        out.push({ type: 'tradeCounterYes', color: b, owner, card, price });
        break;
      }
      if (price >= cap()) { out.push({ type: 'tradeFail', color: b, owner, card, price, why: 'max' }); back(); return; }
      const next = yield { kind: 'tradeRaise', player: b, owner, card, price, value, max: cap(), coins: s.coins[b] };
      if (!(Number.isInteger(next) && next > price && next <= cap())) { out.push({ type: 'tradeFail', color: b, owner, card, price, why: 'quit' }); back(); return; }
      if (next > spendable(s, b) && !owe) {
        owe = yield* askCredit(s, out, b, card, next, 'trade');
        if (!owe) { out.push({ type: 'tradeFail', color: b, owner, card, price, why: 'quit' }); return; }
      }
      price = next;
      out.push({ type: 'tradeAsk', color: b, owner, card, price, value, raise: true });
    }
    const k = s.hands[owner][pick.index] === card ? pick.index : s.hands[owner].indexOf(card);
    if (k < 0) { back(); return null; }
    if (owe === true) toPool(s, 'credit');
    const got = takeCard(s, owner, k);
    const free = yield* pay(s, out, b, price, 'trade', owner, { neg: owe });
    out.push({ type: 'tradeDeal', color: b, owner, card: got, price, free });
    yield* gain(s, out, b, got, 'trade');
    return got;
  }

  /**
   * 进商店（商店格、便携卡片商店）：随机 8 张卡，每张单独抽折扣（DISCOUNTS），按折后价卖；
   * 可以买任意张、卖任意张（每张 1 金币），直到离开。0 金币的卡金币为 0 也能拿，不问免费主义。
   * 没买走的放回卡池。买到的卡公开。被经济大萧条关住、睡着的人进不了。
   * 每次回答：{buy: 货架序号} / {sell: 手牌序号} / 其他 = 离开
   */
  function* shopVisit(s, out, color, src, info) {
    if (slumped(s, color)) { out.push({ type: 'closed', color, what: 'store', src, ...info }); return; }
    if (sleepyNoGain(s, out, color, 'shop')) return;
    if (hasTrait(s, color, 'subsidy')) { out.push({ type: 'subsidy', color, amount: 2 }); addCoins(s, out, color, 2, 'subsidy'); }   // 消费补贴：进商店得 2 金币
    const offers = [], offs = [];
    const noOff = !!(info && info.stay);   // 停在商店格整回合没动、再逛一次：没有折扣
    const rollOff = () => { if (noOff) return 0; let r = rand(s), off = 0; for (const [p, d] of DISCOUNTS) { if (r < p) { off = d; break; } r -= p; } return off; };
    for (let k = 0; k < STORE_SIZE; k++) {
      const c = drawFromPool(s);
      if (!c) continue;
      offers.push(c);
      offs.push(rollOff());
    }
    const priceOf = (k) => discounted(valueOf(offers[k]), offs[k]);
    out.push({ type: 'storeOpen', color, src, offers: offers.slice(), offs: offs.slice(), ...info });
    let pend = null;   // 刚买的那张：下一次提问时可以用免费主义退回这次的金币
    let canRefresh = hasTrait(s, color, 'clever');   // 小机灵鬼：还没买卖过可以刷新一次
    for (let guard = 0; guard < 100 && !isOut(s, color); guard++) {
      const freeOk = !!pend && canReact(s, color, 'free');
      const ans = yield { kind: 'store', player: color, src, offers: offers.slice(), offs: offs.slice(), values: offers.map(valueOf), prices: offers.map((c, k) => priceOf(k)), coins: s.coins[color], sell: SELL_PRICE, credit: canOwe(s, color), free: freeOk ? { card: pend.card, cost: pend.cost } : null, refresh: canRefresh, ...info };
      if (ans && ans.refresh && canRefresh) {
        canRefresh = false;
        const n = offers.length;
        offers.splice(0).forEach((c) => toPool(s, c));
        offs.length = 0;
        for (let k = 0; k < n; k++) {
          const c = drawFromPool(s);
          if (!c) continue;
          offers.push(c);
          offs.push(rollOff());
        }
        out.push({ type: 'storeRefresh', color, src, offers: offers.slice(), offs: offs.slice(), ...info });
        continue;
      }
      if (ans && ans.free && freeOk) {
        const { card, cost } = pend;
        pend = null;
        takeReact(s, color, 'free');
        out.push({ type: 'card', color, card: 'free', react: true });
        const neg = yield* contest(s, out, { kind: 'play', card: 'free', by: color, target: color, helps: color, harms: null });
        toPool(s, 'free');
        if (!neg) {
          out.push({ type: 'free', color, amount: cost, why: 'shop', card });
          coinRise(s, color, s.coins[color], s.coins[color] + cost);
          s.coins[color] += cost;
          out.push({ type: 'coins', color, delta: cost, coins: s.coins[color], src: 'free' });
        }
        continue;
      }
      pend = null;   // 继续买卖或离开：上一张算不用免费主义
      if (ans && (Number.isInteger(ans.buy) || Number.isInteger(ans.sell))) canRefresh = false;
      const want = ans && Number.isInteger(ans.buy) && ans.buy >= 0 && ans.buy < offers.length ? ans.buy : -1;
      let owe = false;
      if (want >= 0 && priceOf(want) > spendable(s, color)) {
        owe = yield* askCredit(s, out, color, offers[want], priceOf(want), 'store');
        if (!owe) continue;   // 买不起：回到商店
        if (owe === true) toPool(s, 'credit');
      }
      if (want >= 0) {
        const cost = priceOf(want), off = offs[want];
        const [card] = offers.splice(want, 1);
        offs.splice(want, 1);
        yield* pay(s, out, color, cost, 'shop', undefined, { neg: owe, noFree: true });
        out.push({ type: 'buy', color, card, cost, off, free: false, owe, src, ...info });
        yield* gain(s, out, color, card, 'shop');
        if (cost > 0) pend = { card, cost };
      } else if (ans && Number.isInteger(ans.sell) && ans.sell >= 0 && ans.sell < s.hands[color].length) {
        const card = takeCard(s, color, ans.sell);
        toPool(s, card);
        out.push({ type: 'sell', color, card, price: SELL_PRICE, src, ...info });
        addCoins(s, out, color, SELL_PRICE, 'sell');
      } else break;
    }
    offers.forEach((c) => toPool(s, c));
    out.push({ type: 'storeClose', color, src, left: offers.slice(), ...info });
  }

  // ---------------- 持续卡到期的结算 ----------------
  function* onExpire(s, out, e) {
    switch (e.card) {
      case 'spite': {
        // 你气不气：3 轮里对方都没掷出 6（掷出 6 时已经失效）
        if (isOut(s, e.target)) break;
        out.push({ type: 'spiteWin', color: e.by, target: e.target });
        addCoins(s, out, e.by, 5, 'spite');
        s.miss[e.target] = 0;
        break;
      }
      case 'lastDance': {
        // 最后一舞：3 轮结束飞机还没到终点，主人可付 3 金币让它直接到终点
        const c = e.target, i = e.plane, p = s.planes[c][i];
        // 金币不够时可以用超前消费（有超前消费效果，或手里有这张卡）
        if (!laneOf(c, p) || isOut(s, c) || (s.coins[c] < 3 && !canOwe(s, c))) break;
        const yes = yield { kind: 'lastDance', player: c, plane: i, price: 3, coins: s.coins[c], credit: s.coins[c] < 3 };
        if (!yes) { out.push({ type: 'lastDanceNo', color: c, plane: i }); break; }
        let owe = false;
        if (s.coins[c] < 3) {
          owe = yield* askCredit(s, out, c, 'lastDance', 3, 'lastDance');
          if (owe === true) toPool(s, 'credit');
          if (!owe) { out.push({ type: 'lastDanceNo', color: c, plane: i }); break; }
        }
        yield* pay(s, out, c, 3, 'lastDance', undefined, { neg: !!owe });
        out.push({ type: 'teleport', color: c, plane: i, from: p, to: FINISH, card: 'lastDance' });
        yield* finishPlane(s, out, c, i, 'lastDance');
        break;
      }
      case 'teamwork': {
        // 分工合作：3 轮内自家没有飞机到达终点，从机库起飞一架
        const c = e.target, k = s.planes[c].indexOf(HANGAR);
        if (k < 0 || isOut(s, c)) break;
        s.planes[c][k] = TAKEOFF;
        s.prev[c][k] = null;
        out.push({ type: 'takeoff', color: c, plane: k, from: HANGAR, to: TAKEOFF, card: 'teamwork' });
        break;
      }
      default:
    }
  }
  /** 停在终点格上没算到达（绝望时刻关着）的飞机和灵魂：终点重新开放就立即到达 */
  function* settleHeld(s, out) {
    for (const { color: c } of s.players) {
      if (isOut(s, c)) continue;
      for (let i = 0; i < PLANES; i++) {
        const p = s.planes[c][i], ln = laneOf(c, p);
        if (ln && ln.j === LANE_LEN && !s.cross[c][i] && !closedF(s, ln.lane)) {
          out.push({ type: 'reopen', color: c, plane: i, lane: ln.lane });
          yield* finishPlane(s, out, c, i, 'reopen');
        }
      }
    }
    for (const e of s.effects.filter((x) => (x.card === 'soul' || x.card === 'spirit') && x.pos != null)) {
      const ln = laneOf(e.target, e.pos);
      if (ln && ln.j === LANE_LEN && !e.cross && !closedF(s, ln.lane) && s.effects.includes(e)) {
        e.pos = FINISH;
        yield* ghostFinish(s, out, e.target, e);
      }
    }
  }
  /** 飞机全部到达终点、还没排名的玩家：排名（不结束当前回合） */
  function rankDone(s, out) {
    for (const c of activeColors(s)) {
      if (s.phase === 'over') return;
      if (s.planes[c].every((p) => p === FINISH)) rankOnly(s, out, c);
    }
  }

  // ---------------- 回合 ----------------
  function* beginTurn(s, out) {
    const color = currentColor(s);
    s.turnNo++;
    s.ti = newTurnInfo();
    s.phase = 'start';
    s.dice = null; s.steps = null; s.legal = [];
    out.push({ type: 'turn', color });
    if (hasTrait(s, color, 'hoarder')) {
      // 卡片收藏家：手牌不少于 7 张得 1 金币，否则这回合不能主动用卡
      const n = s.hands[color].length;
      out.push({ type: 'hoarder', color, n, ok: n >= 7 });
      if (n >= 7) addCoins(s, out, color, 1, 'hoarder');
      else s.ti.hoardBlock = true;
    }
    for (const e of s.effects.slice()) {
      if (!s.effects.includes(e)) continue;
      if (e.tick === color && e.left !== null && e.left < FOREVER && (e.late = 0, --e.left <= 0)) {
        if (e.card === 'soul') yield* ghostEnd(s, out, e);   // 正常在最后一回合结束时就传送了，这里是兜底
        else { expire(s, out, e); yield* onExpire(s, out, e); }
        if (s.phase === 'over') return;
      }
    }
    yield* settleHeld(s, out);
    rankDone(s, out);
    if (s.phase === 'over') return;
    // 大型补给：每个自己的回合开始得 1 金币
    for (const e of s.effects.filter((x) => x.card === 'coinDrip' && x.target === color)) if (fxOn(s, e)) addCoins(s, out, color, 1, 'coinDrip');
    yield* turnStartHp(s, out, color);
    if (s.phase === 'over') return;
    if (isOut(s, color)) return yield* endTurn(s, out);
    if (s.ti.stopped) { out.push({ type: 'forcedEnd', color }); return yield* endTurn(s, out); }
    s.frozen[color] = s.frozen[color].map((f) => (f === 1 ? 2 : f));
    if (s.skips[color] > 0) {
      s.skips[color]--;
      out.push({ type: 'skip', color });
      yield* endTurn(s, out);
    }
  }

  // 只记录公开的驻格事件，不改变奖励、合法行动或随机数。
  function markStay(s, color, plane, at) {
    const list = s.stays ||= [];
    const old = list.find(x => x.color === color && x.plane === plane && x.at === at);
    if (old) old.count++;
    else list.push({color, plane, at, count:1});
  }

  function* endTurn(s, out) {
    const color = currentColor(s);
    if (s.rules.cards) {
      // 整回合待在 10/23/36/49 或商店格没动，再触发一次（削弱驻守）：抽卡格直接给 1 张、不二选一；商店不打折
      const ps = s.planes[color];
      // 驱逐令：冻住的那回合结束时格子不触发；再下一个回合结束时还在原地，就当作被出卡人撞了一次
      const held = new Set();
      for (const ev of (s.evicts || []).filter((x) => x.color === color && !x.pend)) {
        if (!s.evicts.includes(ev)) continue;
        if (ps[ev.plane] !== ev.at) { s.evicts.splice(s.evicts.indexOf(ev), 1); continue; }
        if (ev.stage === 0) {
          if (s.frozen[color][ev.plane] !== 2) continue;
          ev.stage = 1; held.add(ev.plane);
          out.push({ type: 'evictHold', color, plane: ev.plane, at: ringNumber(color, ev.at) });
          continue;
        }
        s.evicts.splice(s.evicts.indexOf(ev), 1);
        out.push({ type: 'evictHit', color, plane: ev.plane, by: ev.by, at: ringNumber(color, ev.at) });
        yield* hit(s, out, isOut(s, ev.by) ? null : ev.by, [{ color, plane: ev.plane }], 'evict');
        if (s.phase === 'over') return;
      }
      for (let i = 0; i < ps.length; i++) {
        if (!isOnRing(ps[i]) || s.ti.moved.includes(i) || held.has(i)) continue;
        const n = ringNumber(color, ps[i]);
        if (CARD_CELLS.includes(n) && !slumped(s, color)) {
          markStay(s, color, i, n);
          out.push({ type: 'stay', color, plane: i, at: n });
          yield* gainDraw(s, out, color, 'stay');
        }
        if ((s.shops || []).includes(n)) {
          if (!slumped(s, color)) markStay(s, color, i, n);
          out.push({ type: 'stay', color, plane: i, at: n, shop: true });
          yield* cellShop(s, out, color, i, n, false, true);
        }
      }
    }
    // 灵魂出窍的最后一个回合结束：飞机传送到灵魂的位置
    for (const e of s.effects.filter((x) => x.card === 'soul' && x.target === color && x.left !== null && x.left <= 1)) {
      yield* ghostEnd(s, out, e);
    }
    // 只在目标自己回合有效的卡（长远投资、所向披靡、一步登天）：目标的回合结束就失效
    s.effects.filter((e) => e.left === null && e.target === color).forEach((e) => expire(s, out, e));
    s.frozen[color] = s.frozen[color].map((f) => (f === 2 ? 0 : f));
    for (const ev of (s.evicts || []).filter((x) => x.color === color && x.pend)) { ev.pend = false; s.frozen[color][ev.plane] = 1; }
    s.dice = null; s.legal = []; s.steps = null;
    // 轮到下一个还没排出名次的玩家；经过先手玩家的座位就算新的一轮（先手排完名次也照常计轮）
    // 回合内的连锁结算可能已经排完全部名次，此时不能继续轮转。
    if (s.phase === 'over') return;
    if (!activeColors(s).length) return finalize(s, out);
    let shop = false, fresh = false;
    do {
      s.turn = (s.turn + 1) % s.players.length;
      if (s.turn === s.firstTurn) {
        s.round++;
        fresh = true;
        if (s.rules.cards && (s.round - 1) % CHEST_EVERY === 0) spawnChest(s, out);
        if (s.rules.cards && s.rules.hp && (s.round - 1) % SUPPLY_EVERY === 0) spawnSupply(s, out);
        if (s.rules.cards && (s.round - 1) % SHOP_EVERY === 0) shop = true;
        if (s.rules.cards && (s.round - 1) % COINS_EVERY === 0) spawnCoins(s, out);
        if (s.rules.cards) rollForts(s, out);
      }
    } while (isOut(s, currentColor(s)));
    if (fresh) yield* traitRound(s, out);
    if (s.phase === 'over') return;
    if (shop) yield* runShop(s, out);
    yield* beginTurn(s, out);
  }

  /** 一次掷骰（含走棋）结束后：还有额外掷骰就继续，否则结束回合 */
  function* afterRoll(s, out, ghost) {
    const color = currentColor(s);
    if (!ghost) s.ti.rolls++;
    s.dice = null; s.legal = []; s.steps = null;
    if (s.phase === 'over') return;
    if (s.ti.stopped) { out.push({ type: 'forcedEnd', color }); return yield* endTurn(s, out); }
    if (!ghost && s.ti.rolls < 1 + s.ti.bonus) {
      s.phase = 'roll';
      out.push({ type: 'extra', color, card: s.ti.bonusSrc[s.ti.rolls - 1] || 'again' });
      return;
    }
    if (!ghost && !s.ti.again3) {
      s.ti.again3 = true;
      const e = findEffect(s, 'again3', color);
      if (e && (yield* effectActive(s, out, e))) {
        s.ti.bonus++;
        s.ti.bonusSrc.push('again3');
        s.phase = 'roll';
        out.push({ type: 'extra', color, card: 'again3' });
        return;
      }
    }
    // 灵魂出窍：其他掷骰都结束后，每个灵魂再掷一次（睡着时不掷）
    const g = s.effects.find((e) => (e.card === 'soul' || e.card === 'spirit') && e.target === color && !s.ti.ghosts.includes(e.uid) && fxOn(s, e));
    if (g) {
      s.ti.ghosts.push(g.uid);
      s.ti.ghostRoll = g.uid;
      s.phase = 'roll';
      out.push({ type: 'extra', color, card: g.card, plane: g.plane });   // soul 灵魂出窍 / spirit 我怎么飞起来了
      return;
    }
    yield* endTurn(s, out);
  }

  // ---------------- 离场、撞子 ----------------
  /** 飞机回机库或到终点：方向、跑道、险路标记、作用在这架飞机上的卡都清掉 */
  function leaveField(s, out, c, i) {
    s.rev[c][i] = false;
    s.cross[c][i] = false;
    s.lane[c][i] = null;
    s.prev[c][i] = null;
    s.frozen[c][i] = 0;
    if (s.evicts) s.evicts = s.evicts.filter((x) => !(x.color === c && x.plane === i));
    s.danger = s.danger.filter((d) => !(d.color === c && d.plane === i));
    s.effects.filter((e) => e.target === c && e.plane === i).forEach((e) => expire(s, out, e));
  }
  function sendHangar(s, out, c, i) {
    s.planes[c][i] = HANGAR;
    if (s.passes) s.passes[c][i] = 0;   // 回机库：圈数重新算
    leaveField(s, out, c, i);
  }
  /**
   * 金蝉脱壳：飞机回到自家起飞点。没有回机库，所以身上的效果照样有效，回头是岸调过的方向也保留。
   * （真回了机库的飞机在 leaveField 里去掉身上的效果、方向回正）
   */
  function toTakeoff(s, c, i) {
    s.planes[c][i] = TAKEOFF;
    s.cross[c][i] = false;
    s.lane[c][i] = null;
    s.prev[c][i] = null;
    s.danger = s.danger.filter((d) => !(d.color === c && d.plane === i));
  }
  /**
   * 飞机要回机库（被撞、降维打击、炸弹、险路、假宝箱……）：主人可以用“金蝉脱壳”改为回起飞点。
   * 返回最后去了哪里：HANGAR 或 TAKEOFF
   */
  function* goHome(s, out, c, i, cause, noLoss) {
    if (canReact(s, c, 'molt')) {
      const use = yield { kind: 'react', card: 'molt', player: c, ctx: { kind: 'molt', by: c, target: c, plane: i, cause } };
      if (use && s.hands[c].includes('molt')) {
        s.hands[c].splice(s.hands[c].indexOf('molt'), 1);
        out.push({ type: 'card', color: c, card: 'molt', react: true, plane: i });
        const neg = yield* contest(s, out, { kind: 'play', card: 'molt', by: c, target: c, plane: i, helps: c, harms: null });
        toPool(s, 'molt');
        if (!neg) {
          toTakeoff(s, c, i); out.push({ type: 'molt', color: c, plane: i });
          yield* askTogether(s, out, c, { what: 'takeoff', collision: COLLIDE.has(cause), cause });
          return TAKEOFF;
        }
      }
    }
    const loss = noLoss ? 0 : lossOf(s, c);   // 按回机库之前的飞机数算
    sendHangar(s, out, c, i);
    if (loss > 0) {
      out.push({ type: 'coinLoss', color: c, plane: i, amount: loss, cause });
      yield* pay(s, out, c, loss, 'loss');
    }
    yield* askTogether(s, out, c, { what: 'hangar', collision: COLLIDE.has(cause), cause });
    return HANGAR;
  }
  /** 回机库的原因里算“碰撞”的（撞子、降维打击、打架、有难同当拉下水的碰撞） */
  const COLLIDE = new Set(['capture', 'strike']);
  /** 有难同当：这些来源的扣血不问（撞子在回机库时一起问；交易所主动扣血；小刀；有难同当自己） */
  const TG_NO_HP = new Set(['crash', 'shop', 'knife', 'together']);
  /** 有难同当：这些来源的少金币要问（被抢、赌约输了）；回机库丢的金币在回机库时一起问 */
  const TG_COINS = new Set(['bully', 'bet']);
  /**
   * 有难同当：c 刚受到损失（info.what：'coins' 少了金币 / 'hp' 扣血 / 'hangar' 飞机回机库 / 'takeoff' 被金蝉脱壳救回起飞点）。
   * 手里有这张卡就问要不要拉一名玩家下水，他受到同样的作用：
   *   金币少同样多（可以变负数，可以用免费主义）；扣血是同样多的真实伤害；
   *   回机库/起飞点：c 选他场上的一架飞机。c 是被碰撞的，他也按碰撞算（扣血、丢金币、无法选中、金蝉脱壳、第一次被撞的补偿）；
   *   不是碰撞：直接回机库（丢金币、金蝉脱壳照常）或回起飞点。
   * 被拉下水受到的损失不能再接着用有难同当。
   */
  function* askTogether(s, out, c, info) {
    if (s.tgBusy || isOut(s, c) || !canReact(s, c, 'together')) return;
    const home = info.what === 'hangar' || info.what === 'takeoff';
    const choices = activeColors(s).filter((x) => x !== c && (!home || s.planes[x].some(isInFlight)));
    if (!choices.length) return;
    const ans = yield { kind: 'react', card: 'together', player: c, ctx: { kind: 'together', by: c, target: c, what: info.what, amount: info.amount, collision: !!info.collision, choices } };
    const target = choices.includes(ans) ? ans : ans === true || ans === 'together' ? choices[0] : null;
    if (!target || !s.hands[c].includes('together')) return;
    let plane;
    if (home) {
      const planes = s.planes[target].map((p, k) => k).filter((k) => isInFlight(s.planes[target][k]));
      plane = planes[0];
      if (planes.length > 1) {
        const q = yield { kind: 'togetherPlane', player: c, color: target, choices: planes, what: info.what };
        if (planes.includes(q)) plane = q;
      }
    }
    takeReact(s, c, 'together');
    out.push({ type: 'card', color: c, card: 'together', react: true, target, plane });
    const neg = yield* contest(s, out, { kind: 'play', card: 'together', by: c, target, plane, helps: c, harms: target, what: info.what });
    toPool(s, 'together');
    if (neg) return;
    out.push({ type: 'together', color: c, target, plane, what: info.what, amount: info.amount, collision: !!info.collision });
    s.tgBusy = true;
    if (info.what === 'coins') yield* pay(s, out, target, info.amount, 'together', undefined, { neg: true });
    else if (info.what === 'hp') yield* hurt(s, out, target, info.amount, 'together', c);
    else if (plane !== undefined && isInFlight(s.planes[target][plane]) && !isOut(s, target)) {
      if (info.collision) yield* hit(s, out, c, [{ color: target, plane }], 'together');
      else if (info.what === 'hangar') yield* goHome(s, out, target, plane, 'together');
      else {
        const from = s.planes[target][plane];
        toTakeoff(s, target, plane);
        out.push({ type: 'teleport', color: target, plane, from, to: TAKEOFF, card: 'together' });
      }
    }
    delete s.tgBusy;
  }
  /**
   * 飞机回机库时损失的金币：金币平均分在自家还没到终点的飞机上（场上 + 机库，含正要回去的这架；
   * 永久灵魂、灵魂出窍的灵魂不算，只剩永久灵魂时按 1 架算），损失 金币 ÷ 飞机数，四舍五入
   */
  function lossOf(s, c) {
    if (!(s.coins[c] > 0)) return 0;   // 金币不是正数：不再丢
    if (hasTrait(s, c, 'oldschool')) return 0;   // 守旧者：回机库不丢金币
    const n = s.planes[c].filter((p) => p !== FINISH && p !== GONE).length || 1;
    return Math.round(s.coins[c] / n);
  }
  /** 飞机到达终点 */
  function* finishPlane(s, out, c, i, src) {
    // 最后一舞：出卡人得 3 金币；分工合作：有飞机到终点就失效
    for (const e of s.effects.filter((x) => x.card === 'lastDance' && x.target === c && x.plane === i)) {
      out.push({ type: 'lastDanceWin', color: e.by, target: c, plane: i });
      addCoins(s, out, e.by, 3, 'lastDance');
    }
    s.effects.filter((x) => x.card === 'teamwork' && x.target === c).forEach((x) => expire(s, out, x, 'done'));
    s.planes[c][i] = FINISH;
    leaveField(s, out, c, i);
    out.push({ type: 'finish', color: c, plane: i, src });
    raiseMax(s, out, c, HP_PER_FINISH, 'finish');
    if (!s.planes[c].every((q) => q === FINISH)) yield* gainDraw(s, out, c, 'finish');   // 最后一架到终点（完成比赛）不再给卡
    // 胸怀大志：全场第一架到达终点的飞机（分一杯羹直接送到的不算）
    if (!s.firstArrive && src !== 'pie') {
      s.firstArrive = c;
      for (const p of activeColors(s).filter((x) => hasTrait(s, x, 'ambition'))) {
        out.push({ type: 'ambition', color: p, by: c, win: p === c });
        if (p === c) {
          for (let k = 0; k < AMBITION_CARDS; k++) yield* gainDraw(s, out, p, 'trait');
          addCoins(s, out, p, AMBITION_COINS, 'ambition');
        } else yield* pay(s, out, p, AMBITION_COINS, 'ambition', undefined, { neg: true });
      }
    }
    // 分一杯羹：第一次有对手的飞机到终点，等着的玩家机库里的一架飞机也直接到终点
    for (const p of Object.keys(s.pie || {})) {
      if (!s.pie[p] || p === c || isOut(s, p)) continue;
      s.pie[p] = false;
      let k = s.planes[p].indexOf(HANGAR);
      if (k < 0) k = s.planes[p].findIndex((q) => q !== FINISH && q !== GONE);
      out.push({ type: 'pie', color: p, by: c, plane: k });
      if (k >= 0) yield* finishPlane(s, out, p, k, 'pie');
    }
  }

  /** 把 victims（[{color, plane}]）撞回机库，逐色检查“无法选中” */
  function* hit(s, out, attacker, victims, viaCard, at, extra) {
    const groups = {};
    victims.forEach((v) => { (groups[v.color] = groups[v.color] || []).push(v); });
    const captured = [];
    // 一局里第一次被撞：飞机因此回机库就补偿；用对策（无法选中、金蝉脱壳）没回机库也算用掉这一次
    if (!s.hitOnce) s.hitOnce = [];
    const firsts = Object.keys(groups).filter((vc) => !s.hitOnce.includes(vc));
    s.hitOnce.push(...firsts);
    for (const vc of Object.keys(groups)) {
      const list = groups[vc];
      const imm = findEffect(s, 'untouch', vc);
      if (imm && (yield* effectActive(s, out, imm))) {
        out.push({ type: 'immune', color: vc, by: attacker, planes: list.map((v) => v.plane) });
        continue;
      }
      if (canReact(s, vc, 'untouch')) {
        const use = yield { kind: 'react', card: 'untouch', player: vc, ctx: { kind: 'hit', by: attacker, target: vc, planes: list.map((v) => v.plane), viaCard: viaCard || false } };
        if (use && s.hands[vc].includes('untouch')) {
          s.hands[vc].splice(s.hands[vc].indexOf('untouch'), 1);
          out.push({ type: 'card', color: vc, card: 'untouch', react: true });
          const neg = yield* contest(s, out, { kind: 'play', card: 'untouch', by: vc, target: vc, helps: vc, harms: attacker });
          toPool(s, 'untouch');
          if (!neg) {
            out.push({ type: 'immune', color: vc, by: attacker, planes: list.map((v) => v.plane) });
            continue;
          }
        }
      }
      list.forEach((v) => {
        v.from = s.planes[vc][v.plane];
        // 破釜沉舟：4 号机第一次被撞回机库不丢金币（用无法选中挡掉的不算）
        if (boatsPlane(s, vc, v.plane) && !(s.boatsHit || []).includes(vc)) {
          (s.boatsHit = s.boatsHit || []).push(vc);
          v.free = true;
          out.push({ type: 'boatsFree', color: vc, by: attacker, plane: v.plane });
        }
        captured.push(v);
      });
    }
    // FAF：每撞回一架，撞击者对它的主人造成 100 点攻击（防御按飞机回机库之前算；坚守、普通防御术挡不住）
    if (s.rules.hp && attacker) {
      for (const v of captured) {
        if (v.free || isOut(s, v.color) || isOut(s, attacker)) continue;
        const atk = attackValue(s, attacker, CRASH_POWER), def = defense(s, v.color, attacker).value, dmg = Math.max(0, atk - def);
        out.push({ type: 'attack', color: attacker, target: v.color, card: 'crash', atk, def, dmg, plane: v.plane });
        yield* hurt(s, out, v.color, dmg, 'crash', attacker);
      }
    }
    for (const v of captured) {
      // 悬赏通缉令：被悬赏的飞机真的被撞回机库，出卡人和撞击者各得 5 金币（同一人得 10）；金蝉脱壳回起飞点不算
      const bt = attacker ? s.effects.find((e) => e.card === 'bounty' && e.target === v.color && e.plane === v.plane) : null;
      if (isDead(s, v.color)) v.to = HANGAR;   // 主人被撞死了，飞机已经回机库
      else v.to = yield* goHome(s, out, v.color, v.plane, viaCard ? 'strike' : 'capture', v.free);
      if (bt && v.to === HANGAR) {
        out.push({ type: 'bountyClaim', color: attacker, by: bt.by, target: v.color, plane: v.plane });
        if (bt.by === attacker) addCoins(s, out, attacker, 10, 'bounty');
        else { addCoins(s, out, bt.by, 5, 'bounty'); addCoins(s, out, attacker, 5, 'bounty'); }
        expire(s, out, bt, 'claimed');   // 回机库时 leaveField 已经去掉了，这里是兜底
      }
    }
    if (captured.length) out.push({ type: viaCard ? 'strike' : 'capture', color: attacker, at, victims: captured, card: viaCard || undefined, ...(extra || {}) });
    for (const vc of firsts) {
      if (isOut(s, vc) || !captured.some((v) => v.color === vc && v.to === HANGAR)) continue;
      yield* firstHitPay(s, out, vc);
    }
  }
  /** 第一次被撞回机库的补偿：随机一张卡（隐藏模式别人看不见）或 5 金币；睡着拿不到 */
  function* firstHitPay(s, out, color) {
    out.push({ type: 'firstHit', color });
    if (sleepyNoGain(s, out, color, 'firstHit')) return;
    const ans = yield { kind: 'pity', why: 'hit', player: color, options: ['card', 'coins'], coins: s.coins[color], amount: PITY_COINS };
    if (ans === 1) { out.push({ type: 'pityCoins', color, amount: PITY_COINS, why: 'hit' }); addCoins(s, out, color, PITY_COINS, 'firstHit'); }
    else yield* gainDraw(s, out, color, 'firstHit');
  }

  /** 和 (color, p) 在同一格的别家飞机（隐形的除外）；外圈和跑道都算，终点格不算 */
  function sameCell(s, color, p) {
    const victims = [];
    const n = isOnRing(p) ? ringNumber(color, p) : null;
    const ln = laneOf(color, p);
    if (n === null && (!ln || ln.j === LANE_LEN)) return victims;   // 终点格（包括没算到达的）不撞
    s.players.forEach(({ color: oc }) => {
      if (oc === color) return;
      s.planes[oc].forEach((q, j) => {
        if (isHidden(s, oc, j)) return;
        if (n !== null ? isOnRing(q) && ringNumber(oc, q) === n : (() => { const l2 = laneOf(oc, q); return l2 && l2.lane === ln.lane && l2.j === ln.j; })()) {
          victims.push({ color: oc, plane: j });
        }
      });
    });
    return victims;
  }

  /** 飞机停在某格的效果：撞子（外圈、跑道）、宝箱、10/23/36/49 抽卡 */
  function* landOn(s, out, color, i, p, noShop) {
    // 鱼目混珠：停在假宝箱上（隐形的飞机不触发）
    if (s.rules.cards && isOnRing(p) && !isHidden(s, color, i)) {
      const n = ringNumber(color, p);
      const fk = (s.fakes || []).find((x) => x.cell === n);
      if (fk && boatsPlane(s, color, i)) {
        // 破釜沉舟：假宝箱照常领两张卡，不回机库
        s.fakes.splice(s.fakes.indexOf(fk), 1);
        out.push({ type: 'fakeFree', color, plane: i, at: n, by: fk.by });
        yield* gainDraw(s, out, color, 'fake');
        yield* gainDraw(s, out, color, 'fake');
      } else if (fk) {
        s.fakes.splice(s.fakes.indexOf(fk), 1);
        out.push({ type: 'fakeHit', color, plane: i, at: n, by: fk.by });
        const neg = yield* contest(s, out, { kind: 'barrier', card: 'fake', by: fk.by === color ? null : fk.by, target: color, helps: null, harms: color, cell: n });
        if (!neg) {
          const to = yield* goHome(s, out, color, i, 'fake');
          out.push({ type: 'faked', color, plane: i, at: n, to });
          yield* gainDraw(s, out, color, 'fake');
          yield* gainDraw(s, out, color, 'fake');
          return 'gone';
        }
      }
    }
    const victims = sameCell(s, color, p);
    if (victims.length) yield* hit(s, out, color, victims, false, isOnRing(p) ? ringNumber(color, p) : null);
    if (s.planes[color][i] !== p) return;   // 撞子时自己被打败了
    yield* fortCell(s, out, color, i, p);
    if (!s.rules.cards || !isOnRing(p)) return;
    yield* openCell(s, out, color, i, ringNumber(color, p), false, noShop);
  }
  /** 据点：停在本轮开放的 L3 上得 1 张卡（灵魂也算） */
  function* fortCell(s, out, color, i, p, ghost) {
    const ln = laneOf(color, p);
    if (!s.rules.cards || !ln || ln.j !== L3 || !(s.forts || []).includes(ln.lane)) return;
    if (slumped(s, color)) { out.push({ type: 'closed', color, what: 'fort', lane: ln.lane, plane: i, ghost: !!ghost }); return; }
    out.push({ type: 'fort', color, plane: i, lane: ln.lane, ghost: !!ghost });
    yield* gainDraw(s, out, color, 'fort');
  }
  /** 停下的格子上的宝箱、10/23/36/49 抽卡格（灵魂也能开） */
  function* openCell(s, out, color, i, n, ghost, noShop) {
    // 散落的金币：2/3/4 枚（睡着了捡不到，金币留着）
    const pk = (s.coinPiles || []).indexOf(n);
    if (pk >= 0) {
      if (asleep(s, color)) out.push({ type: 'noGain', color, src: 'pile' });
      else {
        s.coinPiles.splice(pk, 1);
        const amount = 2 + Math.floor(rand(s) * 3);
        out.push({ type: 'coinPick', color, plane: i, at: n, ghost, amount });
        addCoins(s, out, color, amount, 'pile');
      }
    }
    const ci = s.chests.indexOf(n);
    if (ci >= 0) {
      if (asleep(s, color)) out.push({ type: 'noGain', color, src: 'chest' });   // 睡着了不开宝箱，宝箱留着
      else {
        s.chests.splice(ci, 1);
        // 真宝箱：25% 5 金币，5% 10 金币，70% 一张卡
        const r = rand(s);
        const coins = r < 0.25 ? 5 : r < 0.3 ? 10 : 0;
        out.push({ type: 'chest', color, plane: i, at: n, ghost, coins });
        if (coins) addCoins(s, out, color, coins, 'chest');
        else yield* gainDraw(s, out, color, 'chest');
      }
    }
    const shut = slumped(s, color);
    if (shut && ((s.supplies || []).includes(n) || CARD_CELLS.includes(n))) out.push({ type: 'closed', color, what: 'supply', at: n, plane: i, ghost });
    if (!shut && (s.supplies || []).includes(n)) {
      out.push({ type: 'supply', color, plane: i, at: n, ghost });
      if (!sleepyNoGain(s, out, color, 'supply')) {
        for (let k = 0; k < 2; k++) {
          const c = drawBasic(s);
          if (!c) { out.push({ type: 'poolEmpty', color }); break; }
          yield* gain(s, out, color, c, 'supply');
        }
      }
    }
    if (CARD_CELLS.includes(n) && !shut) {
      out.push({ type: 'cardCell', color, plane: i, at: n, ghost });
      yield* pickTwo(s, out, color, 'cell');
    }
    if ((s.shops || []).includes(n) && !noShop) yield* cellShop(s, out, color, i, n, ghost);
  }
  /** 卡片商店格：进商店（见 shopVisit） */
  function* cellShop(s, out, color, i, n, ghost, stay) {
    if (!stay) out.push({ type: 'shopCell', color, plane: i, at: n, ghost });
    yield* shopVisit(s, out, color, 'cell', stay ? { at: n, plane: i, ghost: !!ghost, stay: true } : { at: n, plane: i, ghost: !!ghost });
  }

  // ---------------- 陷阱 ----------------
  const trapAt = (s, n) => s.barriers.find((b) => b.cell === n) || null;
  const trapFree = (s, n) => !trapAt(s, n);

  /**
   * 陷阱被触发（隐形的飞机不会触发）。返回：
   *   'stop' 当前玩家的飞机被路障/冰障拦下（回合结束）
   *   'gone' 飞机被炸回机库
   *   null   没事（被作废、不在自己回合、险路只是做标记）
   */
  function* springTrap(s, out, color, i, b) {
    if (isHidden(s, color, i)) return null;
    if (boatsPlane(s, color, i)) { out.push({ type: 'trapIgnore', color, plane: i, cell: b.cell, kind: b.kind }); return null; }   // 破釜沉舟：无视陷阱，陷阱留着
    s.barriers = s.barriers.filter((x) => (b.gid ? x.gid !== b.gid : x !== b));
    out.push({ type: 'barrierHit', color, plane: i, cell: b.cell, kind: b.kind, by: b.by, cells: b.gid ? [b.cell, b.other] : [b.cell] });
    const neg = yield* contest(s, out, { kind: 'barrier', card: b.kind, by: b.by === color ? null : b.by, target: color, helps: null, harms: color, cell: b.cell });
    if (neg) return null;
    const mine = color === currentColor(s);
    switch (b.kind) {
      case 'bomb': {
        const to = yield* goHome(s, out, color, i, 'bomb');
        out.push({ type: 'bombed', color, plane: i, cell: b.cell, to });
        return 'gone';
      }
      case 'thin':
        s.danger.push({ color, plane: i, pos: s.planes[color][i], turnNo: s.turnNo });
        out.push({ type: 'thin', color, plane: i, cell: b.cell });
        return null;
      case 'ice':
        s.frozen[color][i] = 1;
        out.push({ type: 'frozen', color, plane: i });
      // 冰障也会拦下，接着往下
      // falls through
      default:
        if (!mine) return null;
        s.ti.stopped = true;
        out.push({ type: 'stopped', color, plane: i, cell: b.cell, kind: b.kind });
        return 'stop';
    }
  }

  /** 飞机落在某格（停下）：先看陷阱，再撞子、开宝箱、抽卡。返回 springTrap 的结果 */
  function* settle(s, out, color, i) {
    const p = s.planes[color][i];
    if (isOnRing(p)) {
      const b = trapAt(s, ringNumber(color, p));
      if (b) {
        const r = yield* springTrap(s, out, color, i, b);
        if (r === 'gone') return r;
        const r2 = yield* landOn(s, out, color, i, p);
        return r2 || r;
      }
    }
    return (yield* landOn(s, out, color, i, p)) || null;
  }

  // ---------------- 走棋 ----------------
  // ---------------- 4号机跑两圈 ----------------
  const lapRule = (s, c, i) => !!(s.rules.twoLaps && i === LAP_PLANE);
  /** 还没跑够圈：经过自家跑道入口不拐进去 */
  const lapsLeft = (s, c, i) => lapRule(s, c, i) && ((s.passes && s.passes[c][i]) || 0) < LAPS;
  /** 飞机到了 pos：是自家跑道入口就记一次“经过”（走到、倒着走到、跳到、飞到、传送到都算）。返回要记的事件 */
  function arrive(s, c, i, pos, ghost) {
    if (!lapRule(s, c, i) || !isOnRing(pos) || ringNumber(c, pos) !== entryCell(c)) return null;
    const n = ++s.passes[c][i];
    return { type: 'lap', color: c, plane: i, n, ghost: !!ghost };
  }
  function pushArrive(s, out, c, i, pos) { const ev = arrive(s, c, i, pos); if (ev) out.push(ev); }

  /** 往 dir 方向走一步，返回 {pos, dir?}（dir 有值表示方向改变：倒着拐进跑道后朝终点走） */
  function stepPos(s, color, i, pos, dir, noTurn) {
    if (pos === TAKEOFF) return { pos: dir > 0 ? 1 : encRel(RING) };
    const L = s.lane[color][i] || color;
    if (pos === FINISH) return { pos: lanePos(color, L, LANE_LEN - 1) };   // 到终点后沿原跑道退回
    const ln = laneOf(color, pos);
    if (ln) {
      if (dir > 0) {
        if (ln.j === LANE_LEN) return { pos: lanePos(color, ln.lane, LANE_LEN - 1), dir: -1 };   // 停在没算到达的终点格上：往回走
        if (ln.j < LANE_LEN - 1) return { pos: lanePos(color, ln.lane, ln.j + 1) };
        return { pos: closedF(s, ln.lane) ? fCell(ln.lane) : FINISH };        // 绝望时刻：终点关着，停在上面不算到达
      }
      if (ln.j > 0) return { pos: lanePos(color, ln.lane, ln.j - 1) };
      // 超出终点退回时退过了 L1（步数很多才会这样）：回到那条跑道的入口格，算错过了终点，接着顺时针往前走
      // （四通八达沿别家跑道走出来也一样）。紧接着那一步不会又拐回这条跑道，见下面入口格的判断
      s.lane[color][i] = null;
      s.cross[color][i] = false;
      return { pos: encRel(relFromCell(color, entryCell(ln.lane))), dir: 1 };
    }
    const r = relOf(pos);
    const n = ringNumber(color, pos);
    if (n === entryCell(L) && !(L === color && (asleep(s, color) || lapsLeft(s, color, i)))) {
      // 倒着走：刚从这条跑道里退出来的不拐回去，接着倒着走。
      // 正着走：回弹退出自家跑道（错过了终点）的，这一次移动里经过入口格不拐回去（noTurn）；停在入口格的，下回合照样能拐进去
      const pv = s.prev[color][i];
      const back = dir < 0 ? pv !== null && laneOf(color, pv) && laneOf(color, pv).lane === L : !!noTurn;
      // 正着走直接拐进跑道；倒着走经过入口格也拐进去，拐进去后朝终点走。自家跑道，或入乡随俗选中的别家跑道
      if (!back) return dir > 0 ? { pos: lanePos(color, L, 0) } : { pos: lanePos(color, L, 0), dir: 1 };
    }
    const nr = dir > 0 ? (r % RING) + 1 : ((r + RING - 2) % RING) + 1;
    return { pos: encRel(nr) };
  }

  /**
   * 飞机（或灵魂，借用 s.lane / s.cross）停在终点格上，还要接着走：
   *   四通八达生效时穿到对面的终点格，沿那条跑道往外走（对面就是自家跑道时直接算到达）；
   *   否则按原规则从终点往回退。
   * 返回 {pos, dir, bounced, finish}；pos 为 null 表示照常退回（由调用方走下一步）
   */
  function passFinish(s, color, i, pos) {
    if (!hubOn(s)) return { pos: null, dir: -1, bounced: true };
    const L = pos === FINISH ? (s.lane[color][i] || color) : laneOf(color, pos).lane;
    const opp = oppositeLane(L);
    if (opp === color) return { pos: FINISH, finish: true };
    s.cross[color][i] = true;
    s.lane[color][i] = null;
    return { pos: fCell(opp), dir: -1 };
  }
  const isFCell = (color, p) => p === FINISH || atFCell(color, p);

  /** 经典地图里虚线 lineColor 穿过的别家跑道（红线穿黄方、蓝线穿绿方、黄线穿红方、绿线穿蓝方） */
  const crossedLane = (lineColor) => ORDER[(ORDER.indexOf(lineColor) + 2) % 4];
  /** 沿 lineColor 色虚线飞过的格子（经典地图是对面跑道的 L3，自制地图可能有外圈格）：撞掉上面别的颜色的飞机（隐形的除外） */
  function* crossL3(s, out, color, lineColor) {
    for (const x of CROSS[lineColor]) {
      const victims = [];
      s.players.forEach(({ color: oc }) => {
        if (oc === color) return;
        s.planes[oc].forEach((q, j) => {
          const l = laneOf(oc, q);
          const on = x.n ? isOnRing(q) && ringNumber(oc, q) === x.n : l && l.lane === x.lane && l.j === x.j;
          if (on && !isHidden(s, oc, j)) victims.push({ color: oc, plane: j });
        });
      });
      if (victims.length) yield* hit(s, out, color, victims, false, x.n || null, x.n ? { line: true } : { lane: x.lane, l3: true, j: x.j });
    }
  }
  /** 所向披靡：飞机走到的格子上别的颜色的飞机都被撞（终点格不算） */
  function* trample(s, out, color, i, pos) {
    if (pos === FINISH || atFCell(color, pos) || !hasFx(s, 'rampage', color, i)) return;
    const victims = sameCell(s, color, pos);
    if (victims.length) yield* hit(s, out, color, victims, false, isOnRing(pos) ? ringNumber(color, pos) : null, { rampage: true });
  }

  /** 沿某条虚线飞（临时起飞许可）：返回落点进度 */
  const flyAlong = (color, line, dir) => encRel(relFromCell(color, dir > 0 ? line.to : line.from));

  /** 从外圈相对第 r 格往 dir 方向跳到下一个本色格 */
  function jumpTarget(r, dir) {
    if (dir > 0) {
      let t = r + (JUMP - ((r - 1) % JUMP)), lapped = false;
      if (r < ENTRY && t > ENTRY) t = ENTRY;              // 自制地图：不会跳过自家入口，停在入口格
      if (t > RING) { lapped = r <= ENTRY; t -= RING; }   // 从入口格跳走，错过跑道，再绕一圈
      return { to: encRel(t), lapped };
    }
    let t = r - ((r - 1) % JUMP || JUMP);
    if (t < 1) t += RING;
    return { to: encRel(t), lapped: false };
  }

  /** 走 steps 步，然后处理跳格、飞行 */
  function* walkPlane(s, out, color, i, steps, follow) {
    const ps = s.planes[color];
    let dir = dirOf(s, color, i);
    let left = steps, pos = ps[i], from = pos, path = [], bounced = false, stopped = false, laps = [], noTurnAt = null;
    const flush = () => {
      if (path.length) out.push({ type: 'walk', color, plane: i, from, to: pos, path, bounced, back: dir < 0 });
      laps.forEach((ev) => out.push(ev));
      path = []; from = pos; laps = [];
    };
    while (left > 0) {
      if (isFCell(color, pos) && !s.cross[color][i]) {
        const pf = passFinish(s, color, i, pos);
        if (pf.pos !== null) {
          s.prev[color][i] = pos; pos = pf.pos; left--; path.push(pos); ps[i] = pos;
          if (pf.finish) break;
          dir = pf.dir;
          continue;
        }
        dir = -1; bounced = true;
      }
      const was = pos, wasCross = s.cross[color][i];
      const nt = noTurnAt !== null && pos === noTurnAt && dir > 0;   // 刚退出自家跑道，从入口格往前走的这一步不拐回去
      if (nt) noTurnAt = null;
      const nx = stepPos(s, color, i, pos, dir, nt);
      s.prev[color][i] = pos;
      pos = nx.pos;
      // 倒着退出了跑道：算错过终点，从入口格起顺时针接着走（记录在这里分段）
      const out2 = dir < 0 && nx.dir > 0 && !!laneOf(color, was) && isOnRing(pos);
      if (nx.dir && !out2) dir = nx.dir;
      left--;
      path.push(pos);
      ps[i] = pos;
      { const ev = arrive(s, color, i, pos); if (ev) laps.push(ev); }
      if (out2) {
        flush();
        dir = 1; bounced = false;
        if (laneOf(color, was).lane === color) noTurnAt = pos;
        out.push({ type: 'laneOut', color, plane: i, at: pos, cross: wasCross });   // cross：四通八达沿别家跑道走出来，不算错过终点
      }
      if (laneOf(color, pos) && (!bounced || dir > 0)) s.rev[color][i] = false;   // 拐进终点跑道：方向自动回正（错过终点绕一圈再拐进来也一样）
      // 一步登天：本回合新拐进终点跑道的飞机直接到终点，剩下的步数作废
      if (laneOf(color, pos) && !laneOf(color, was) && was !== FINISH && hasFx(s, 'ascend', color)) {
        flush();
        out.push({ type: 'ascend', color, plane: i, from: pos, to: FINISH });
        pos = FINISH; ps[i] = FINISH; from = FINISH;
        break;
      }
      if (left > 0 && hasFx(s, 'rampage', color, i)) {
        flush();
        yield* trample(s, out, color, i, pos);
        if (ps[i] !== pos) return;
      }
      if (!isOnRing(pos)) continue;
      const n = ringNumber(color, pos);
      // 路障、冰障：经过就触发
      const b = trapAt(s, n);
      if (b && TRAPS[b.kind].pass && !isHidden(s, color, i)) {
        flush();
        const res = yield* springTrap(s, out, color, i, b);
        if (res === 'stop') { stopped = true; break; }
      }
      // 临时起飞许可：经过（或停在）任意颜色的虚线起点（倒着走时是虚线终点）
      const line = follow ? null : FLY_LINES.find((l) => (dir > 0 ? l.from : l.to) === n);   // 我们联合跟着走的飞机：不问临时起飞许可、入乡随俗
      const normalFly = left === 0 && line && line.color === color;
      if (line && !normalFly) {
        let fly = hasFx(s, 'permit', color);
        if (!fly && canReact(s, color, 'permit')) {
          const use = yield { kind: 'react', card: 'permit', player: color, ctx: { kind: 'permit', by: color, target: color, plane: i, line: line.color, cell: n, left } };
          if (use && s.hands[color].includes('permit')) {
            s.hands[color].splice(s.hands[color].indexOf('permit'), 1);
            out.push({ type: 'card', color, card: 'permit', react: true });
            fly = !(yield* contest(s, out, { kind: 'play', card: 'permit', by: color, target: color, helps: color, harms: null }));
            toPool(s, 'permit');
          }
        }
        if (fly) {
          flush();
          const to = flyAlong(color, line, dir);
          out.push({ type: 'fly', color, plane: i, from: pos, to, via: line.color, card: 'permit' });
          pos = to; ps[i] = to; from = to; s.prev[color][i] = null;
          pushArrive(s, out, color, i, to);
          yield* crossL3(s, out, color, line.color);
          const b2 = trapAt(s, ringNumber(color, to));
          if (b2 && (TRAPS[b2.kind].pass || left === 0)) {
            const res = yield* springTrap(s, out, color, i, b2);
            if (res === 'gone') return;
            if (res === 'stop') { stopped = true; break; }
          }
          if (left > 0) yield* trample(s, out, color, i, pos);
          continue;
        }
      }
      // 入乡随俗：经过（或停在）别的颜色的跑道入口格，正着走、倒着走都问
      if (!follow) yield* askLocalize(s, out, color, i, n, pos, left, false, flush);
    }
    flush();
    if (ps[i] === HANGAR) return;
    if (pos === FINISH) { yield* finishPlane(s, out, color, i); return; }
    if (stopped) { yield* landOn(s, out, color, i, pos, follow); return; }
    // 停下：炸弹、险路在这里触发（路障、冰障走到时已经触发过）
    const b = isOnRing(pos) ? trapAt(s, ringNumber(color, pos)) : null;
    if (b && !TRAPS[b.kind].pass) {
      if ((yield* springTrap(s, out, color, i, b)) === 'gone') return;
    }
    if ((yield* landOn(s, out, color, i, pos, follow)) === 'gone' || ps[i] === HANGAR) return;
    if (follow) return;   // 我们联合：落点按传送机的规则，不跳格、不飞行

    // 跳格、飞行（倒着走时往回跳、从虚线终点飞回起点）
    let canJump = true, canFly = true;
    for (;;) {
      pos = ps[i];
      const r = relOf(pos);
      if (r === null) return;
      let kind = null, to = null, lapped = false;
      if (canFly && r === FLY[color][dir > 0 ? 0 : 1]) {
        // 图 2 / 图 3：落在本色虚线起点 → 沿虚线飞
        canFly = false; kind = 'fly'; to = FLY[color][dir > 0 ? 1 : 0];
      } else if (canJump && !noJump(ringNumber(color, pos)) && (isOwnColorJumpCell(pos) || (yield* effectActive(s, out, findEffect(s, 'detour', color))))) {
        // 图 1：落在同色格跳到下一个本色格（“借过一下”：任何格都跳）。各色跑道入口格（也就是抽卡格）永远不跳格
        canJump = false; kind = 'jump';
        ({ to, lapped } = jumpTarget(r, dir));
      } else break;
      out.push({ type: kind, color, plane: i, from: pos, to, lapped });
      ps[i] = to;
      s.prev[color][i] = null;
      pushArrive(s, out, color, i, to);
      if (kind === 'fly') {
        yield* crossL3(s, out, color, color);
        if (ps[i] !== to) return;
      }
      const st = yield* settle(s, out, color, i);
      if (st) return;
    }
  }

  /** 入乡随俗的提问（飞机和灵魂共用）。用了就把这架飞机（灵魂借用的 s.lane）要拐进的跑道定为那一条 */
  function* askLocalize(s, out, color, i, n, pos, left, ghost, flush) {
    const other = ORDER.find((c) => c !== color && entryCell(c) === n);
    if (!other || s.lane[color][i] === other || !canReact(s, color, 'localize')) return;
    const use = yield { kind: 'react', card: 'localize', player: color, ctx: { kind: 'localize', by: color, target: color, plane: i, lane: other, cell: n, left, pos, ghost } };
    if (!use || !s.hands[color].includes('localize')) return;
    s.hands[color].splice(s.hands[color].indexOf('localize'), 1);
    if (flush) flush();
    out.push({ type: 'card', color, card: 'localize', react: true });
    const neg = yield* contest(s, out, { kind: 'play', card: 'localize', by: color, target: color, helps: color, harms: null });
    toPool(s, 'localize');
    if (!neg) { s.lane[color][i] = other; out.push({ type: 'localize', color, plane: i, lane: other, ghost }); }
  }

  // ---------------- 灵魂出窍 ----------------
  /**
   * 灵魂走 steps 步：按普通规则走、跳格、飞行、进跑道、超出终点退回。
   * 灵魂像隐形一样：不撞别人、不被撞、不触发陷阱和假宝箱；停下的格子上的宝箱和抽卡格照样有效。
   * 灵魂的位置、方向、跑道存在效果 e 上（pos / rev / lane / prev）。
   */
  function* moveGhost(s, out, color, e, steps) {
    const i = e.plane;
    // 4号机跑两圈：灵魂和本体共用一个圈数（s.passes），谁经过入口都算这架飞机经过一次
    const keep = { lane: s.lane[color][i], prev: s.prev[color][i], cross: s.cross[color][i] };
    s.lane[color][i] = e.lane || keep.lane; s.prev[color][i] = e.prev;   // stepPos 读写的是飞机的跑道和上一步，先借给灵魂（灵魂没自己选跑道时跟本体的）
    s.cross[color][i] = !!e.cross;
    let laps = [];
    let pos = e.pos, dir = laneOf(color, pos) ? (e.cross ? -1 : 1) : !s.rev[color][i] ? 1 : -1, left = steps, bounced = false, ascended = false, noTurnAt = null;   // 本体回头是岸，灵魂也倒着走
    let from = pos, path = [];
    const flushG = () => {
      if (path.length) out.push({ type: 'ghostWalk', color, plane: i, uid: e.uid, from, to: pos, path, back: dir < 0 });
      laps.forEach((ev) => out.push(ev));
      path = []; laps = []; from = pos;
    };
    while (left > 0) {
      if (isFCell(color, pos) && !s.cross[color][i]) {
        const pf = passFinish(s, color, i, pos);
        if (pf.pos !== null) {
          s.prev[color][i] = pos; pos = pf.pos; left--; path.push(pos);
          if (pf.finish) break;
          dir = pf.dir;
          continue;
        }
        dir = -1; bounced = true;
      }
      const was = pos, wasCross = s.cross[color][i];
      const nt = noTurnAt !== null && pos === noTurnAt && dir > 0;
      if (nt) noTurnAt = null;
      const nx = stepPos(s, color, i, pos, dir, nt);
      s.prev[color][i] = pos;
      pos = nx.pos;
      const out2 = dir < 0 && nx.dir > 0 && !!laneOf(color, was) && isOnRing(pos);   // 倒着退出跑道：顺时针接着走
      if (nx.dir && !out2) dir = nx.dir;
      left--;
      path.push(pos);
      { const ev = arrive(s, color, i, pos, true); if (ev) laps.push(ev); }
      if (out2) {
        flushG();
        dir = 1; bounced = false;
        if (laneOf(color, was).lane === color) noTurnAt = pos;
        out.push({ type: 'laneOut', color, plane: i, at: pos, cross: wasCross, ghost: true });
      }
      // 一步登天：灵魂新拐进终点跑道也直接到终点
      if (laneOf(color, pos) && !laneOf(color, was) && was !== FINISH && hasFx(s, 'ascend', color)) {
        flushG();
        out.push({ type: 'ascend', color, plane: i, from: pos, to: FINISH, ghost: true });
        pos = FINISH; from = FINISH; ascended = true;
        break;
      }
      if (isOnRing(pos)) {
        e.pos = pos;   // 提问时让电脑、界面看到灵魂现在的位置
        yield* askLocalize(s, out, color, i, ringNumber(color, pos), pos, left, true, flushG);
      }
    }
    if (s.lane[color][i] !== keep.lane || laneOf(color, pos)) e.lane = s.lane[color][i];
    e.prev = s.prev[color][i]; e.cross = s.cross[color][i];
    s.lane[color][i] = keep.lane; s.prev[color][i] = keep.prev; s.cross[color][i] = keep.cross;
    e.pos = pos;
    if (!ascended) flushG();
    if (pos === FINISH) return yield* ghostFinish(s, out, color, e);
    yield* ghostLand(s, out, color, e);
    let canJump = true, canFly = true;
    for (;;) {
      const r = relOf(e.pos);
      if (r === null) return;
      let kind, to;
      if (canFly && r === FLY[color][dir > 0 ? 0 : 1]) { canFly = false; kind = 'fly'; to = FLY[color][dir > 0 ? 1 : 0]; }
      else if (canJump && isOwnColorJumpCell(e.pos) && !noJump(ringNumber(color, e.pos))) { canJump = false; kind = 'jump'; to = jumpTarget(r, dir).to; }
      else return;
      out.push({ type: 'ghostJump', kind, color, plane: i, uid: e.uid, from: e.pos, to });
      e.pos = to; e.prev = null;
      if (lapRule(s, color, i) && isOnRing(to) && ringNumber(color, to) === entryCell(color)) out.push({ type: 'lap', color, plane: i, n: ++s.passes[color][i], ghost: true });
      yield* ghostLand(s, out, color, e);
    }
  }
  function* ghostLand(s, out, color, e) {
    if (s.rules.cards && isOnRing(e.pos)) yield* openCell(s, out, color, e.plane, ringNumber(color, e.pos), true);
    yield* fortCell(s, out, color, e.plane, e.pos, true);
  }
  /** 灵魂先到终点：飞机直接送到终点，效果提前结束（飞机离场时效果一起清掉） */
  function* ghostFinish(s, out, color, e) {
    const i = e.plane;
    out.push({ type: 'teleport', color, plane: i, from: s.planes[color][i], to: FINISH, soul: true });
    yield* finishPlane(s, out, color, i, 'soul');
  }
  /** 效果结束：飞机传送到灵魂的位置，落点规则同“传送机”（撞子、宝箱、抽卡、陷阱，不跳格不飞行） */
  function* ghostEnd(s, out, e) {
    const c = e.target, i = e.plane;
    expire(s, out, e);
    if (!isInFlight(s.planes[c][i])) return;
    const from = s.planes[c][i];
    // 结束时玩家选择要不要把本体传送到灵魂处（0 传送 / 1 不传送）
    const ans = yield { kind: 'soulEnd', player: c, plane: i, from, to: e.pos };
    if (ans === 1 || ans === false) { out.push({ type: 'soulStay', color: c, plane: i, at: e.pos }); return; }
    s.planes[c][i] = e.pos;
    s.cross[c][i] = !!e.cross;
    const inLane = !!laneOf(c, e.pos);
    s.lane[c][i] = inLane || e.lane ? e.lane : s.lane[c][i];   // 灵魂自己用入乡随俗选的跑道带回本体；没选就保留本体的
    s.prev[c][i] = null;
    if (inLane) s.rev[c][i] = false;                          // 本体自己的方向（回头是岸）保留，进了跑道才回正
    out.push({ type: 'teleport', color: c, plane: i, from, to: e.pos, soul: true });
    if (e.pos === FINISH) { yield* finishPlane(s, out, c, i, 'soul'); return; }
    yield* settle(s, out, c, i);
  }

  /** 我怎么飞起来了的效果被去掉：灵魂在原地变回普通飞机（只是现形，不撞别人） */
  function unSpirit(s, out, e) {
    const c = e.target, i = e.plane;
    if (s.planes[c][i] !== GONE || e.pos == null || e.pos === FINISH) return;
    s.planes[c][i] = e.pos;
    s.cross[c][i] = !!e.cross;
    s.lane[c][i] = e.lane || null;
    s.prev[c][i] = null;
    if (laneOf(c, e.pos)) s.rev[c][i] = false;
    out.push({ type: 'unspirit', color: c, plane: i, at: e.pos });
  }

  // ---------------- 行动 ----------------
  function* actMulligan(s, out, a) {
    if (s.phase !== 'mulligan' || s.mulligan[0] !== a.color) throw new Error('现在不是该玩家换牌');
    const hand = s.hands[a.color];
    const idx = [...new Set(a.indices || [])].filter((k) => k >= 0 && k < hand.length);
    const fresh = [];
    idx.forEach(() => { const c = drawFromPool(s); if (c) fresh.push(c); });
    const back = idx.slice(0, fresh.length);
    back.forEach((k) => toPool(s, hand[k]));
    s.hands[a.color] = hand.filter((_, k) => !back.includes(k)).concat(fresh);
    hideAll(s, a.color);
    out.push({ type: 'mulligan', color: a.color, n: back.length });
    s.mulligan.shift();
    if (!s.mulligan.length) {
      if (s.rules.hp) {
        s.players.forEach(({ color: c }) => {
          for (let k = 0; k < START_BASIC; k++) { const b = drawBasic(s); if (b) s.hands[c].push(b); }
          hideAll(s, c);
        });
        out.push({ type: 'basicDeal', n: START_BASIC });
      }
      if (s.rollStart) {
        // 拼点决定整局的回合顺序（换完牌之后，手牌已经能用，可以用胜券在握）
        const order = yield* rolloff(s, out, s.players.map((p) => p.color), 'start');
        s.players = order.map((c) => s.players.find((p) => p.color === c));
        s.turn = 0; s.firstTurn = 0;
        out.push({ type: 'turnOrder', order });
      }
      if (s.rules.traits) yield* pickTraits(s, out);
      yield* beginTurn(s, out);
    }
  }

  /**
   * 选特性：从能抽到的特性里随机摆出 TRAIT_SHOW 张，按回合顺序每人选一张（选过的别人不能再选），选好马上生效。
   * 回答：特性 id（或在 options 里的序号）
   */
  /** 从能摆出的特性里随机挑 TRAIT_SHOW 张（开局预览之前就定好） */
  function drawTraits(s) {
    const pool = TRAIT_IDS.filter((id) => !TRAITS[id].hidden || s.rules.hidden);
    const shown = [];
    while (shown.length < TRAIT_SHOW && pool.length) shown.push(pool.splice(Math.floor(rand(s) * pool.length), 1)[0]);
    return shown;
  }
  function* pickTraits(s, out) {
    const shown = s.traitOffer && s.traitOffer.length ? s.traitOffer.slice() : drawTraits(s);
    const order = s.players.map((p, k) => s.players[(s.turn + k) % s.players.length].color).filter((c) => !isOut(s, c));
    out.push({ type: 'traitOffer', options: shown.slice(), order });
    const left = shown.slice();
    for (const c of order) {
      if (!left.length) break;
      const ans = yield { kind: 'trait', player: c, options: left.slice(), shown: shown.slice(), order };
      const id = left.includes(ans) ? ans : Number.isInteger(ans) && left[ans] ? left[ans] : left[0];
      left.splice(left.indexOf(id), 1);
      s.traits[c] = id;
      out.push({ type: 'trait', color: c, trait: id, left: left.slice() });
      yield* traitStart(s, out, c, id);
    }
  }
  /** 忍耐者：1~3 号机直接算到终点（不拿到终点的卡），4 号机放到自家跑道 L1；永久灵魂放灵魂，灵魂出窍的灵魂不动 */
  function patientGo(s, out, c) {
    const moved = [];
    for (let i = 0; i < PLANES; i++) {
      if (i === BOATS_PLANE) continue;
      if (s.planes[c][i] === FINISH) continue;
      if (s.planes[c][i] === GONE) {   // 永久灵魂：灵魂直接到终点
        const e = s.effects.find((x) => x.card === 'spirit' && x.target === c && x.plane === i);
        if (e) expire(s, out, e);
      }
      s.planes[c][i] = FINISH;
      leaveField(s, out, c, i);
      moved.push(i);
    }
    const k = BOATS_PLANE, p = s.planes[c][k];
    let four = null;
    if (p === GONE) {
      const e = s.effects.find((x) => x.card === 'spirit' && x.target === c && x.plane === k);
      if (e && e.pos !== FINISH) { four = { from: e.pos, soul: true }; e.pos = LANE_START; e.lane = null; e.prev = null; e.cross = false; }
    } else if (p !== FINISH) {
      four = { from: p };
      if (p === HANGAR) s.passes[c][k] = 0;
      s.planes[c][k] = LANE_START;
      s.lane[c][k] = null; s.cross[c][k] = false; s.rev[c][k] = false; s.prev[c][k] = null;
      s.danger = s.danger.filter((d) => !(d.color === c && d.plane === k));
    }
    out.push({ type: 'patient', color: c, planes: moved, four: four ? { plane: k, from: four.from, to: LANE_START, soul: !!four.soul } : null });
    if (s.planes[c].every((q) => q === FINISH)) rankOnly(s, out, c);
  }
  /** 特性选好时马上生效的部分 */
  function* traitStart(s, out, c, id) {
    switch (id) {
      case 'subsidy': addCoins(s, out, c, 2, 'subsidy'); break;
      case 'collector': yield* gainDraw(s, out, c, 'trait'); break;
      case 'boats': {
        // 1~3 号机直接算到达终点（不拿到终点的卡），只剩 4 号机在机库
        for (let i = 0; i < PLANES; i++) if (i !== BOATS_PLANE) s.planes[c][i] = FINISH;
        out.push({ type: 'boatsStart', color: c, plane: BOATS_PLANE });
        yield* gainDraw(s, out, c, 'trait');
        break;
      }
      case 'thatsit':
        // 凭空变出一张随心所欲，不占卡池（用掉后消失）
        s.extra.whim = (s.extra.whim || 0) + 1;
        yield* gain(s, out, c, 'whim', 'traitGift');
        break;
      case 'pie': s.pie[c] = true; break;
      default:
    }
  }
  /** 新一轮开始：小惊喜（每 15 轮一张看不见的卡）、妥善保管（每 20 轮藏起全部手牌） */
  function* traitRound(s, out) {
    for (const { color: c } of s.players) {
      if (isOut(s, c)) continue;
      if (hasTrait(s, c, 'surprise') && s.round % SURPRISE_EVERY === 0 && !asleep(s, c)) {   // 睡着时拿不到
        out.push({ type: 'surprise', color: c, round: s.round });
        yield* gainDraw(s, out, c, 'trait');
      }
      if (hasTrait(s, c, 'safekeep') && s.round % SAFE_EVERY === 0 && s.rules.hidden) {
        hideAll(s, c);
        out.push({ type: 'safekeep', color: c, round: s.round, n: s.hands[c].length });
      }
      if (hasTrait(s, c, 'patient') && s.round === PATIENT_ROUND + 1 && !s.ranks.length) patientGo(s, out, c);
    }
  }

  /** 当前玩家能否在此刻打出卡片（回合开始、第一次掷骰前、最多两张） */
  function canPlayCards(s, color) {
    return s.rules.cards && s.phase === 'start' && currentColor(s) === color && s.ti.cards < 2 && !s.ti.hoardBlock && !hasTrait(s, color, 'oldschool')
      && (canUseCards(s, color) || (silenced(s, color) && s.hands[color].includes('calm')));   // 守旧者：不能主动用卡
  }

  /** 场上（起飞点、外圈、跑道）的飞机；别人隐形的飞机选不到，自己的可以 */
  function fieldPieces(s, chooser, { others = false, own = true } = {}) {
    const list = [];
    s.players.forEach(({ color: oc }) => {
      if (isOut(s, oc) || (oc === chooser ? !own : others === 'none')) return;
      s.planes[oc].forEach((q, j) => {
        if (isInFlight(q) && (oc === chooser || !isHidden(s, oc, j))) list.push({ color: oc, plane: j });
      });
    });
    return list;
  }

  /** 某张卡此刻能否使用，以及可选目标 */
  function cardOptions(s, color, card) {
    const def = CARDS[card];
    const ps = s.planes[color];
    const res = { ok: true, target: def.target, choices: null, reason: '' };
    const no = (reason) => { res.ok = false; res.reason = reason; };
    const others = activeColors(s).filter((c) => c !== color);
    switch (card) {
      case 'remote': res.choices = dieValues(s, color); break;   // 与众不同：2~7
      case 'skip': case 'ones': case 'invest': case 'tired':
        res.choices = activeColors(s); break;
      case 'sixes':   // 守旧者每个 6 都能续掷，点数恒为 6 会没完没了
        res.choices = activeColors(s).filter((c) => !hasTrait(s, c, 'oldschool')); break;
      case 'sleep': case 'mute': case 'backfire': case 'silence':
        res.choices = others; break;
      case 'bet':
        res.choices = others.filter((c) => !asleep(s, c));   // 睡着的人拿不到金币，不能选
        if (!res.choices.length) no('没有能对赌的玩家');
        break;
      case 'sure': no('要拼点之前才能用（会弹窗问你）'); break;
      case 'credit': if (owes(s, color)) no('已经有“超前消费”效果了'); break;
      case 'steal': case 'stealPro': case 'regret':
        res.choices = others.filter((c) => s.hands[c].length);
        if (!res.choices.length) no('其他玩家都没有手牌');
        break;
      case 'gift': case 'fake':
        res.target = 'cell';
        res.choices = [];
        for (let n = 1; n <= RING; n++) if (chestFree(s, n)) res.choices.push(n);
        if (!res.choices.length) no('没有能放宝箱的格子');
        break;
      case 'swap': {
        res.target = 'swap';
        res.choices = ps.map((p, i) => i).filter((i) => isOnRing(ps[i]));
        res.enemies = fieldPieces(s, color, { own: false }).filter((v) => isOnRing(s.planes[v.color][v.plane]));
        if (!res.choices.length || !res.enemies.length) no('需要外圈上有自家飞机和（没有隐形的）对方飞机');
        break;
      }
      case 'fight':
        res.choices = ps.map((p, i) => i).filter((i) => isInFlight(ps[i]));
        res.enemies = fieldPieces(s, color, { own: false });
        if (!res.choices.length || !res.enemies.length) no('需要场上有自家飞机和（没有隐形的）对方飞机');
        break;
      case 'rampage': case 'soul': {
        // 不叠加：已经有这个效果时只能选那架飞机（刷新持续时间）
        const old = lastingOn(s, card, color);
        res.choices = ps.map((p, i) => i).filter((i) => isInFlight(ps[i]) && (!old || old.plane === i));
        if (!res.choices.length) no('场上没有自家飞机');
        break;
      }
      case 'molt': no('自家飞机要回机库时才能用（会弹窗问你）'); break;
      case 'free': no('要付金币时才能用（会弹窗问你）'); break;
      case 'spite': no('别人拿到补偿时才能用（会弹窗问你）'); break;
      case 'emergency': if (s.coins[color] > 1) no('金币不多于 1 枚时才能用'); break;
      case 'store': if (slumped(s, color)) no('经济大萧条期间商店关闭'); break;
      case 'spirit':
        res.choices = ps.map((p, i) => i).filter((i) => isInFlight(ps[i]) && !s.effects.some((e) => e.card === 'soul' && e.target === color && e.plane === i));
        if (!res.choices.length) no('场上没有能变成灵魂的自家飞机');
        break;
      case 'bully':
        res.choices = others.filter((c) => s.coins[c] >= 1 && s.coins[c] < ROB_LIMIT);
        if (!res.choices.length) no('没有金币是 1~4 枚的对手');
        break;
      case 'bounty': case 'lastDance': {
        res.target = 'piece';
        res.choices = fieldPieces(s, color).filter((v) => { const old = lastingOn(s, card, v.color); return !old || old.plane === v.plane; });
        if (card === 'lastDance') res.choices = res.choices.filter((v) => { const ln = laneOf(v.color, s.planes[v.color][v.plane]); return ln && ln.j < LANE_LEN && !s.cross[v.color][v.plane]; });
        if (!res.choices.length) no(card === 'lastDance' ? '终点跑道上没有能选的飞机' : '场上没有能选的飞机');
        break;
      }
      case 'teamwork':
        if (!ps.some((p) => laneOf(color, p))) no('自家要有飞机在终点跑道上');
        break;
      case 'hub': res.target = 'none'; break;
      case 'despair': res.target = 'lane'; res.choices = ORDER.slice(); break;
      case 'punch': case 'raid': case 'halve': case 'drain':
        res.choices = others;
        if (!res.choices.length) no('没有能攻击的玩家');
        break;
      case 'knife': res.choices = activeColors(s); break;
      case 'guardB': no('别人用基础卡攻击你时才能用（会弹窗问你）'); break;
      case 'revive': no('血量归 0 时才能用（会弹窗问你）'); break;
      case 'desperate': if (s.hands[color].length < 2) no('手里没有别的卡可以丢'); break;
      case 'block': case 'ice': case 'bomb': {
        res.choices = [];
        for (let n = 1; n <= RING; n++) if (trapFree(s, n)) res.choices.push(n);
        break;
      }
      case 'thin': {
        res.target = 'cell2';
        res.choices = [];
        for (let n = 1; n <= RING; n++) if (trapFree(s, n) && trapFree(s, (n % RING) + 1)) res.choices.push(n);
        if (!res.choices.length) no('没有两个相邻的空格子');
        break;
      }
      case 'promote':
        res.choices = ps.map((p, i) => i).filter((i) => (ps[i] === TAKEOFF || isOnRing(ps[i])) && !s.frozen[color][i]);
        if (!res.choices.length) no('没有在起飞点或外圈上、未被冰住的自家飞机');
        break;
      case 'strike':
        res.choices = fieldPieces(s, color, { own: false });
        if (!res.choices.length) no('场上没有能选的对方飞机');
        break;
      case 'hide': case 'wrongway': case 'uturn':
        res.target = 'piece';
        res.choices = fieldPieces(s, color);
        if (card !== 'uturn') res.choices = res.choices.filter((v) => { const old = lastingOn(s, card, v.color); return !old || old.plane === v.plane; });   // 不叠加：一个玩家只能有一架带这个效果，再用只能刷新那架
        if (REV_CARDS.has(card)) {
          res.choices = res.choices.filter((v) => !laneOf(v.color, s.planes[v.color][v.plane]));
          if (!res.choices.length) no('场上没有能选的飞机（终点跑道里的飞机不能选）');
        }
        if (!res.choices.length) no('场上没有能选的飞机');
        break;
      case 'teleport':
        res.target = 'pieceCell';
        res.choices = fieldPieces(s, color);
        res.cells = Array.from({ length: RING }, (_, k) => k + 1);
        if (!res.choices.length) no('场上没有能选的飞机');
        break;
      case 'second':
        if (!ps.some(isInFlight) || !ps.includes(HANGAR)) no('需要已有飞机在场、机库里还有飞机');
        break;
      case 'boost':
        if (!ps.includes(HANGAR)) no('机库里没有飞机');
        break;
      case 'recycle':
        res.choices = s.effects.filter((e) => e.left !== null).map((e) => e.uid);   // 只管一个回合的卡不是效果
        if (!res.choices.length) no('场上没有效果');
        break;
      case 'extend':
        res.choices = s.effects.filter((e) => e.left !== null && e.left < FOREVER && CARDS[e.card].dur).map((e) => e.uid);
        if (!res.choices.length) no('场上没有按轮数计的效果');
        break;
      case 'convert': {
        res.target = 'handCard';
        res.choices = s.hands[color].map((c, k) => k).filter((k) => s.hands[color][k] !== 'remote');
        // 自己这张也在里面，至少还要有一张别的
        if (res.choices.filter((k) => s.hands[color][k] !== 'convert').length + Math.max(0, s.hands[color].filter((c) => c === 'convert').length - 1) < 1) no('手里没有可以变的卡');
        break;
      }
      case 'link': {
        // 我们联合：场上任意一架飞机（别人隐形的不行）；一个玩家同时只能有一个，再用只能选同一架（刷新时间）
        res.target = 'piece';
        const old = s.effects.find((e) => e.card === 'link' && e.by === color);
        res.choices = fieldPieces(s, color).filter((v) => !old || (old.target === v.color && old.plane === v.plane));
        if (!res.choices.length) no('场上没有能选的飞机');
        break;
      }
      case 'wind':
        if (!ps.some(isInFlight) && !loneGhost(s, color)) no('需要场上有在途飞机');
        else if (s.ti.wind) no('这回合已经用过了');
        else if (windMax(s, color) < 1) no('金币不够（手里没有超前消费或免费主义）');
        break;
      case 'reveal':
        res.choices = others.filter((c) => s.hands[c].length);
        if (!res.choices.length) no('其他玩家都没有手牌');
        break;
      case 'together': no('自己受到损失时才能用（会弹窗问你）'); break;
      case 'sweep':
        res.target = 'board';
        res.choices = boardItems(s);
        if (!res.choices.length) no('场上没有陷阱、宝箱或散落的金币');
        break;
      case 'refresh':
        res.target = 'handCards';
        res.choices = s.hands[color].map((c, k) => k);
        res.max = 3;
        if (s.hands[color].length < 2) no('手里没有别的卡');
        break;
      case 'nogo': no('别人掷出能到终点或起飞的点数时才能用（会弹窗问你）'); break;
      case 'disarm': no('别人用卡时才能用（会弹窗问你）'); break;
      case 'evict':
        res.target = 'piece';
        res.choices = fieldPieces(s, color).filter((v) => evictable(s, v.color, v.plane));
        if (!res.choices.length) no('场上没有停在抽卡格、补给点或卡片商店格上的飞机');
        break;
      case 'bounce': no('别人对你或你的飞机用卡时才能用（会弹窗问你）'); break;
      case 'localize': no('自家飞机经过别的颜色的跑道入口时才能用（会弹窗问你）'); break;
      default:
    }
    if (card === 'calm' && !s.effects.length) no('场上没有生效中的效果');
    if (card !== 'calm' && silenced(s, color)) no('被“不敢高声语”禁用卡片，只能用“无事发生”');
    // 破釜沉舟：不能对自家飞机用卡
    if (res.ok && hasTrait(s, color, 'boats')) {
      if (BOATS_NO.has(card)) no('破釜沉舟：不能对自家飞机用卡');
      else if (Array.isArray(res.choices) && (res.target === 'piece' || res.target === 'pieceCell')) {
        res.choices = res.choices.filter((v) => v.color !== color);
        if (!res.choices.length) no('破釜沉舟：不能对自家飞机用卡');
      }
    }
    return res;
  }
  /** 破釜沉舟不能用的卡（只能选自家飞机的） */
  const BOATS_NO = new Set(['promote', 'rampage', 'soul', 'spirit', 'swap', 'fight', 'molt', 'localize']);
  /** 驱逐令能选的飞机：停在外圈的抽卡格、补给点或卡片商店格上 */
  function evictable(s, c, i) {
    const p = s.planes[c][i];
    if (!isOnRing(p)) return false;
    const n = ringNumber(c, p);
    return CARD_CELLS.includes(n) || (s.shops || []).includes(n) || (s.supplies || []).includes(n);
  }
  /** 为民除害能去掉的东西：陷阱（险路两格算一个）、宝箱（真假看起来一样）、散落的金币。[{cell, what, cells?}] */
  function boardItems(s) {
    const list = [];
    const seen = new Set();
    for (const b of s.barriers) {
      if (b.gid) { if (seen.has(b.gid)) continue; seen.add(b.gid); }
      list.push({ cell: b.cell, what: 'trap', kind: b.kind, cells: b.gid ? [b.cell, b.other] : [b.cell] });
    }
    s.chests.forEach((n) => list.push({ cell: n, what: 'chest' }));
    (s.fakes || []).forEach((x) => list.push({ cell: x.cell, what: 'chest' }));
    (s.coinPiles || []).forEach((n) => list.push({ cell: n, what: 'coins' }));
    return list;
  }

  function* actPlay(s, out, a) {
    const color = currentColor(s);
    if (!canPlayCards(s, color)) throw new Error('现在不能用卡（回合开始、掷骰前，每回合最多两张）');
    const card = s.hands[color][a.index];
    if (!card) throw new Error('没有这张卡');
    const opt = cardOptions(s, color, card);
    if (!opt.ok) throw new Error(opt.reason);
    let target = color, plane = a.plane;
    const t = opt.target;
    const pieceOk = () => opt.choices.some((v) => v.color === a.target && v.plane === a.plane);
    if (t === 'value' && !opt.choices.includes(a.value)) throw new Error('请选择 1-6');
    if (t === 'player') { if (!opt.choices.includes(a.target)) throw new Error('请选择玩家'); target = a.target; }
    if ((t === 'cell' || t === 'cell2') && !opt.choices.includes(a.cell)) throw new Error('请选择外圈上没有陷阱的格子');
    if ((t === 'ownPiece' || t === 'swap' || t === 'fight') && !opt.choices.includes(a.plane)) throw new Error('请选择自家飞机');
    if (t === 'swap' || t === 'fight') {
      if (!opt.enemies.some((v) => v.color === a.target && v.plane === a.plane2)) throw new Error('请选择对方的飞机');
      target = a.target;
    }
    if (t === 'enemyPiece' || t === 'piece' || t === 'pieceCell') {
      if (!pieceOk()) throw new Error('请选择场上的飞机');
      target = a.target;
    }
    if (t === 'pieceCell' && !opt.cells.includes(a.cell)) throw new Error('请选择外圈上的一格');
    if (t === 'effect' && !opt.choices.includes(a.effect)) throw new Error('请选择生效中的卡');
    if (t === 'lane') { if (!opt.choices.includes(a.target)) throw new Error('请选择一个终点格'); target = a.target; }
    if (t === 'board') {
      const hit2 = opt.choices.find((x) => x.what === a.what && (x.cell === a.cell || (x.cells || []).includes(a.cell)));
      if (!hit2) throw new Error('请选择场上的陷阱、宝箱或散落的金币');
    }
    let picks = null;
    if (t === 'handCards') {
      const p = [...new Set(a.picks || [])];
      if (!(p.length >= 1 && p.length <= opt.max && p.every((k) => Number.isInteger(k) && k >= 0 && k < s.hands[color].length && k !== a.index))) throw new Error('请选择 1~3 张其他手牌');
      picks = p.map((k) => (k > a.index ? k - 1 : k));   // 打出这张卡之后的位置
    }
    let picked = null;
    if (t === 'handCard') {
      if (a.pick === a.index || !opt.choices.includes(a.pick)) throw new Error('请选择另一张手牌（不能是遥控骰子）');
      picked = s.hands[color][a.pick];
    }

    takeCard(s, color, a.index);
    s.ti.cards++;
    const secret = card === 'fake';   // 鱼目混珠：放在哪一格不公开
    const info = { type: 'card', color, card, target, value: a.value, cell: secret ? undefined : a.cell, what: a.what, plane, plane2: a.plane2, effect: a.effect, pick: picked, picks: picks ? picks.length : undefined };
    if (card === 'recycle' || card === 'extend') { const e = s.effects.find((x) => x.uid === a.effect); info.taken = { ...e }; }
    out.push(info);
    const ctx = { kind: 'play', card, by: color, target, plane, plane2: a.plane2, ...impact(card, color, target), cell: secret ? undefined : a.cell, what: a.what };
    if (card === 'recycle') { const e = s.effects.find((x) => x.uid === a.effect); ctx.taken = e.card; ctx.harms = e.target !== color ? e.target : null; }
    if (card === 'extend') { const e = s.effects.find((x) => x.uid === a.effect); ctx.taken = e.card; }
    if (BOUNCE_CARDS.has(card) && target !== color) ctx.bounceable = true;
    if (yield* contest(s, out, ctx)) { toPool(s, card); return; }
    target = ctx.target; plane = ctx.plane;   // 可能被反弹

    const dur = def(card);
    const later = (tg) => (tg === color ? 0 : 1);   // 对别人用，从对方下一个回合起算
    switch (card) {
      case 'remote': s.ti.remote = a.value; toPool(s, card); break;
      case 'half': case 'far': case 'detour': case 'again3': case 'untouch': case 'nullify': case 'permit': case 'earlyBird': case 'credit':
        addEffect(s, out, card, color, color, dur); break;
      case 'again': s.ti.bonus++; s.ti.bonusSrc.push('again'); toPool(s, card); break;
      case 'evict': {
        toPool(s, card);
        if (!evictable(s, target, plane)) break;
        const at = s.planes[target][plane];
        s.evicts = (s.evicts || []).filter((x) => !(x.color === target && x.plane === plane));
        const ev = { color: target, plane, at, by: color, stage: 0 };
        // 冻住目标下一个自己的回合；对自己正冻着的飞机用，下回合再冻一次
        if (s.frozen[target][plane] === 2 && target === currentColor(s)) ev.pend = true;
        else s.frozen[target][plane] = 1;
        s.evicts.push(ev);
        out.push({ type: 'evict', color: target, plane, by: color, at: ringNumber(target, at) });
        break;
      }
      case 'skip':
        toPool(s, card);
        if (target === currentColor(s)) { out.push({ type: 'skipSelf', color: target }); yield* endTurn(s, out); return; }
        s.skips[target]++;
        break;
      case 'ones': case 'sixes': case 'whim': case 'twoDice':
        s.effects.filter((e) => DICE_FX.includes(e.card) && e.target === target).forEach((e) => expire(s, out, e, 'override'));
        addEffect(s, out, card, color, target, dur + later(target));
        break;
      case 'mute': {
        // 有懈可击：目标手里有无懈可击或反弹 → 随机弃一张，禁 5 轮；没有 → 禁 7 轮
        const ks = s.hands[target].map((c, k) => k).filter((k) => s.hands[target][k] === 'nullify' || s.hands[target][k] === 'bounce');
        let len = dur;
        if (ks.length) {
          const lost = takeCard(s, target, ks[Math.floor(rand(s) * ks.length)]);
          toPool(s, lost);
          out.push({ type: 'muteDiscard', color: target, by: color, card: lost });
          len = MUTE_SHORT;
        }
        const e = addEffect(s, out, card, color, target, len + later(target));
        e.dur = len;   // 贪得无厌按这次的轮数延长
        break;
      }
      case 'sleep': case 'backfire': case 'tired': case 'silence':
        addEffect(s, out, card, color, target, dur + later(target));
        break;
      case 'hide': case 'wrongway':
        addEffect(s, out, card, color, target, dur + later(target), plane);
        break;
      case 'uturn':
        s.rev[target][plane] = !s.rev[target][plane];
        out.push({ type: 'uturn', color: target, plane, back: s.rev[target][plane] });
        toPool(s, card);
        break;
      case 'invest':
        // 不按轮数算：只在目标自己的回合有效，回合结束失效（left = null）
        addEffect(s, out, card, color, target, null);
        break;
      case 'block': case 'ice': case 'bomb':
        s.barriers.push({ cell: a.cell, kind: card, by: color });
        toPool(s, card);
        break;
      case 'thin': {
        const gid = ++s.uid, other = (a.cell % RING) + 1;
        s.barriers.push({ cell: a.cell, kind: card, by: color, gid, other }, { cell: other, kind: card, by: color, gid, other: a.cell });
        toPool(s, card);
        break;
      }
      case 'promote': {
        const from = s.planes[color][a.plane];
        s.planes[color][a.plane] = LANE_START;
        s.lane[color][a.plane] = null;
        s.cross[color][a.plane] = false;
        s.rev[color][a.plane] = false;
        out.push({ type: 'promote', color, plane: a.plane, from, to: LANE_START });
        toPool(s, card);
        if (hasFx(s, 'ascend', color)) {
          out.push({ type: 'ascend', color, plane: a.plane, from: LANE_START, to: FINISH });
          yield* finishPlane(s, out, color, a.plane);
          if (s.planes[color].every((p) => p === FINISH)) return yield* finishPlayer(s, out, color);
        }
        break;
      }
      case 'swap': {
        const mine = a.plane, foe = a.plane2;
        const n1 = ringNumber(color, s.planes[color][mine]), n2 = ringNumber(target, s.planes[target][foe]);
        s.planes[color][mine] = encRel(relFromCell(color, n2));
        s.planes[target][foe] = encRel(relFromCell(target, n1));
        [[color, mine], [target, foe]].forEach(([c, i]) => { s.lane[c][i] = null; s.prev[c][i] = null; s.cross[c][i] = false; });
        out.push({ type: 'swap', color, plane: mine, target, plane2: foe, from: n1, to: n2 });
        pushArrive(s, out, color, mine, s.planes[color][mine]);
        pushArrive(s, out, target, foe, s.planes[target][foe]);
        toPool(s, card);
        break;
      }
      case 'gift':
        s.chests.push(a.cell);
        out.push({ type: 'gift', color, at: a.cell });
        toPool(s, card);
        break;
      case 'fake':
        s.fakes.push({ cell: a.cell, by: color });
        out.push({ type: 'fakeSet', color });
        toPool(s, card);
        break;
      case 'rotate': {
        // 顺时针传给下一位；排出名次的、睡着的不交也不收
        const ring = ORDER.filter((c) => activeColors(s).includes(c) && !asleep(s, c));   // 按颜色顺时针，不按回合顺序
        toPool(s, card);
        if (ring.length >= 2) {
          const old = ring.map((c) => s.hands[c]);
          ring.forEach((c, k) => { s.hands[ring[(k + 1) % ring.length]] = old[k]; });
          // 卡片隐藏：靠用卡得到的卡都公开，传过来的整手牌变成公开的
          ring.forEach((c) => { if (s.secret) s.secret[c] = {}; });
        }
        out.push({ type: 'rotate', color, order: ring });
        for (const c of ring) yield* trimHand(s, out, c);
        break;
      }
      case 'fight': {
        const foe = { color: target, plane: a.plane2 }, mine = { color, plane: a.plane };
        const order = yield* rolloff(s, out, [color, target], 'fight');
        const win = order[0] === color;
        out.push({ type: 'fight', color, plane: a.plane, target, plane2: a.plane2, winner: win ? color : target });
        toPool(s, card);
        if (isInFlight(s.planes[foe.color][foe.plane]) && isInFlight(s.planes[color][a.plane])) {
          yield* hit(s, out, win ? color : target, [win ? foe : mine], 'fight');
        }
        break;
      }
      case 'regret': {
        const hand = s.hands[target];
        const lost = [];
        for (let k = Math.ceil(hand.length / 2); k > 0 && hand.length; k--) lost.push(takeCard(s, target, Math.floor(rand(s) * hand.length)));
        lost.forEach((c) => toPool(s, c));
        out.push({ type: 'regret', color: target, by: ctx.src || color, cards: lost });
        toPool(s, card);
        break;
      }
      case 'rampage':
        addEffect(s, out, card, color, color, dur, a.plane);
        break;
      case 'ascend':
        addEffect(s, out, card, color, color, null);
        break;
      case 'share': {
        const list = activeColors(s);
        const k0 = list.indexOf(color);
        toPool(s, card);
        for (let k = 0; k < list.length; k++) yield* gainDraw(s, out, list[(k0 + k) % list.length], 'share');
        break;
      }
      case 'soul': {
        const fresh = !lastingOn(s, card, color);
        const e = addEffect(s, out, card, color, color, dur, a.plane);
        if (!fresh) break;   // 已经灵魂出窍：只刷新持续时间，灵魂留在原地
        // 灵魂跟着本体的朝向走：回头是岸（永久倒着走）、入乡随俗选的跑道随本体实时生效（走的时候读本体的）；
        // 南辕北辙这类只管本回合的卡不影响灵魂。灵魂自己用入乡随俗选的跑道记在 e.lane 上
        e.pos = s.planes[color][a.plane];
        e.lane = null;
        e.prev = null;
        out.push({ type: 'ghost', color, plane: a.plane, pos: e.pos });
        break;
      }
      case 'punch': case 'raid': case 'halve': case 'drain': {
        const by = ctx.src || color;   // 被反弹时，攻击的是反弹的人
        toPool(s, card);
        if (yield* guardAsk(s, out, target, by, card)) break;
        const lost = yield* attack(s, out, by, target, card, ATTACKS[card]);
        if (card === 'drain' && lost > 0 && !isDead(s, by)) heal(s, out, by, lost, 'drain');
        break;
      }
      case 'knife': {
        const by = ctx.src || color;
        if (hasFx(s, 'hold', target)) { out.push({ type: 'holdBlock', color: target, by, card }); toPool(s, card); break; }
        addEffect(s, out, card, by, target, FOREVER);
        break;
      }
      case 'hold': {
        const knives = s.effects.filter((e) => e.card === 'knife' && e.target === color);
        if (knives.length) {
          knives.forEach((e) => expire(s, out, e, 'hold'));
          toPool(s, card);
          out.push({ type: 'holdCancel', color, n: knives.length });
        } else addEffect(s, out, card, color, color, dur);
        break;
      }
      case 'heal': heal(s, out, color, 100, card); toPool(s, card); break;
      case 'healPro': heal(s, out, color, 75, card); addEffect(s, out, card, color, color, dur); break;
      case 'grow': raiseMax(s, out, color, 150, card); toPool(s, card); break;
      case 'growPro': raiseMax(s, out, color, 150, card); heal(s, out, color, 100, card); toPool(s, card); break;
      case 'rage': addEffect(s, out, card, color, color, null); break;
      case 'armor': case 'nimble': case 'quick': addEffect(s, out, card, color, color, dur); break;
      case 'desperate': toPool(s, card); yield* desperateDiscard(s, out, color); break;
      case 'strike':
        yield* hit(s, out, color, [{ color: target, plane }], 'strike');
        toPool(s, card);
        break;
      case 'spirit': {
        // 我怎么飞起来了：飞机永久变成灵魂（效果 left = FOREVER，到终点或主人出局时结束）
        const i = a.plane, pos = s.planes[color][i];
        s.effects.filter((e) => e.target === color && e.plane === i).forEach((e) => expire(s, out, e));
        s.danger = s.danger.filter((d) => !(d.color === color && d.plane === i));
        s.frozen[color][i] = 0;
        s.planes[color][i] = GONE;
        toPool(s, card);
        const e = { uid: ++s.uid, card, by: color, target: color, left: FOREVER, tick: color, plane: i, pos, lane: null, prev: null, cross: s.cross[color][i], late: 0 };
        s.effects.push(e);
        out.push({ type: 'effect', effect: { ...e } });
        out.push({ type: 'spirit', color, plane: i, pos });
        break;
      }
      case 'soulUp': case 'coinDrip': case 'teamwork': {
        const fresh = !lastingOn(s, card, color);
        addEffect(s, out, card, color, color, dur);
        if (card === 'coinDrip' && fresh) addCoins(s, out, color, 1, 'coinDrip');
        break;
      }
      case 'slump': {
        // 经济大萧条：给除自己以外的每个玩家各挂一个效果，各自从自己下一个回合起算
        toPool(s, card);
        activeColors(s).filter((c) => c !== color).forEach((c) => addEffect(s, out, card, color, c, dur + 1, undefined, true));
        break;
      }
      case 'hub': case 'despair': {
        // 场地效果：作用于全场（四通八达）或一个终点格（绝望时刻），按出卡人的回合计时
        const e = addEffect(s, out, card, color, card === 'despair' ? target : 'all', dur);
        e.tick = color; e.late = 0;
        break;
      }
      case 'store': yield* shopVisit(s, out, color, 'portable', {}); toPool(s, card); break;
      case 'coin3': addCoins(s, out, color, 3, card); toPool(s, card); break;
      case 'coin5': addCoins(s, out, color, 5, card); toPool(s, card); break;
      case 'emergency': addCoins(s, out, color, 6, card); toPool(s, card); break;
      case 'bounty': case 'lastDance':
        addEffect(s, out, card, color, target, dur + later(target), plane);
        break;
      case 'bet': {
        // 不公平赌约：和目标拼点，输的给赢的 8 金币；输的是出卡人只给 3。金币可以变成负数，可以用免费主义免掉
        toPool(s, card);
        const [win, lose] = yield* rolloff(s, out, [color, target], 'bet');
        const amount = lose === color ? 3 : 8;
        out.push({ type: 'bet', color, target, winner: win, loser: lose, amount });
        if (!isOut(s, lose) && !isOut(s, win)) yield* pay(s, out, lose, amount, 'bet', win, { neg: true });
        break;
      }
      case 'bully': {
        const taker = ctx.src || color;   // 被反弹时，拿钱的是反弹的人
        toPool(s, card);
        const amount = s.coins[target];
        if (taker === target || amount < 1) { out.push({ type: 'bully', color: taker, from: target, amount: 0 }); break; }
        out.push({ type: 'bully', color: taker, from: target, amount });
        yield* loseCoins(s, out, target, amount, 'bully', taker);
        addCoins(s, out, taker, amount, 'bully', target);
        break;
      }
      case 'teleport': {
        const from = s.planes[target][plane];
        const to = encRel(relFromCell(target, a.cell));
        s.planes[target][plane] = to;
        s.lane[target][plane] = null;
        s.prev[target][plane] = null;
        s.cross[target][plane] = false;
        out.push({ type: 'teleport', color: target, plane, from, to, cell: a.cell, by: color });
        pushArrive(s, out, target, plane, to);
        toPool(s, card);
        yield* settle(s, out, target, plane);
        if (s.ti.stopped) { out.push({ type: 'forcedEnd', color }); yield* endTurn(s, out); return; }
        break;
      }
      case 'draw2':
        yield* gainDraw(s, out, color, 'draw2');
        yield* gainDraw(s, out, color, 'draw2');
        toPool(s, card);
        break;
      case 'second': {
        const i = s.planes[color].indexOf(HANGAR);
        s.planes[color][i] = TAKEOFF;
        out.push({ type: 'takeoff', color, plane: i, from: HANGAR, to: TAKEOFF, card });
        toPool(s, card);
        break;
      }
      case 'boost': s.ti.boost = true; out.push({ type: 'boost', color }); toPool(s, card); break;
      case 'recycle': {
        const e = s.effects.find((x) => x.uid === a.effect);
        if (e) {
          // 复制效果对应的卡收入手牌（复制的卡不占卡池数量，用掉后消失），再去掉这个效果
          expire(s, out, e, 'recycle');
          if (e.card === 'spirit') unSpirit(s, out, e);
          s.extra[e.card] = (s.extra[e.card] || 0) + 1;
          yield* gain(s, out, color, e.card, 'recycle');
        }
        toPool(s, card);
        if (e && e.card === 'despair') { yield* settleHeld(s, out); rankDone(s, out); }
        break;
      }
      case 'calm': {
        // 无事发生：全场的效果（玩家、飞机、全场的，也包括自己的）一起去掉，不结算到期的收益；永久灵魂在原地变回普通飞机
        toPool(s, card);
        const gone = s.effects.slice();
        out.push({ type: 'calm', color, n: gone.length });
        for (const e of gone) { expire(s, out, e, 'calm'); if (e.card === 'spirit') unSpirit(s, out, e); }
        yield* settleHeld(s, out);
        rankDone(s, out);
        break;
      }
      case 'extend': {
        const e = s.effects.find((x) => x.uid === a.effect);
        if (e) { const add = e.dur || CARDS[e.card].dur; e.left += add; out.push({ type: 'extend', color, effect: { ...e }, add }); }
        toPool(s, card);
        break;
      }
      case 'steal': case 'stealPro': {
        const taker = ctx.src || color;   // 被反弹时，拿牌的是反弹的人
        const hand = s.hands[target];
        toPool(s, card);
        if (!hand.length || taker === target) { out.push({ type: 'stealNone', color: taker, from: target }); break; }
        let k = Math.floor(rand(s) * hand.length);
        if (card === 'stealPro' && hand.length > 1) {
          // 卡片隐藏时，看不见的卡在选项里是 null（只能盲拿）
          const q = yield { kind: 'steal', player: taker, from: target, options: visibleHand(s, taker, target) };
          if (q >= 0 && q < hand.length) k = q;
        }
        const got = takeCard(s, target, k);
        out.push({ type: 'steal', color: taker, from: target, card: got, pro: card === 'stealPro' });
        yield* gain(s, out, taker, got, 'steal');
        break;
      }
      case 'link': {
        // 我们联合：效果挂在被选中的飞机上，按出卡人的回合计时；一个玩家同时只能有一个，再用只刷新时间
        toPool(s, card);
        const old = s.effects.find((e) => e.card === 'link' && e.by === color);
        if (old) { if (dur > old.left) old.left = dur; out.push({ type: 'refresh', effect: { ...old } }); break; }
        const e = { uid: ++s.uid, card, by: color, target, plane, left: dur, tick: color, late: 0 };
        s.effects.push(e);
        out.push({ type: 'effect', effect: { ...e } });
        break;
      }
      case 'equal': {
        // 均富卡：没完成的玩家金币平分，向下取整；余下的 N 枚随机给 N 个人各 1 枚（总数是负数也一样）
        toPool(s, card);
        const list = activeColors(s);
        const total = list.reduce((x, c) => x + s.coins[c], 0);
        const base = Math.floor(total / list.length);
        let rem = total - base * list.length;
        const bag = list.slice(), lucky = [];
        while (rem-- > 0 && bag.length) lucky.push(bag.splice(Math.floor(rand(s) * bag.length), 1)[0]);
        out.push({ type: 'equal', color, total, base, lucky });
        for (const c of list) {
          const to = base + (lucky.includes(c) ? 1 : 0), d = to - s.coins[c];
          if (!d) continue;
          coinRise(s, c, s.coins[c], to);
          s.coins[c] = to;
          out.push({ type: 'coins', color: c, delta: d, coins: to, src: 'equal' });
        }
        break;
      }
      case 'wind': s.ti.wind = true; toPool(s, card); break;
      case 'reveal':
        // 显而易见：目标此刻的手牌全部公开（之后新拿到的看不见的卡照旧）
        if (s.secret && s.secret[target]) s.secret[target] = {};
        out.push({ type: 'reveal', color: ctx.src || color, target, cards: s.hands[target].slice() });
        toPool(s, card);
        break;
      case 'sweep': {
        toPool(s, card);
        if (a.what === 'trap') {
          const b = s.barriers.find((x) => x.cell === a.cell);
          if (b) {
            s.barriers = s.barriers.filter((x) => (b.gid ? x.gid !== b.gid : x !== b));
            out.push({ type: 'sweep', color, what: 'trap', kind: b.kind, cells: b.gid ? [b.cell, b.other] : [b.cell], by: b.by });
          }
        } else if (a.what === 'chest') {
          const k = s.chests.indexOf(a.cell);
          if (k >= 0) s.chests.splice(k, 1);
          else s.fakes = s.fakes.filter((x) => x.cell !== a.cell);
          out.push({ type: 'sweep', color, what: 'chest', cells: [a.cell] });   // 真假宝箱不公开
        } else if (a.what === 'coins') {
          s.coinPiles = s.coinPiles.filter((n) => n !== a.cell);
          out.push({ type: 'sweep', color, what: 'coins', cells: [a.cell] });
        }
        break;
      }
      case 'refresh': {
        // 焕然一新：先抽同样张数，再把选中的放回卡池；抽到的卡公开（用卡得到的卡）
        toPool(s, card);
        const fresh = [];
        picks.forEach(() => { const c = drawFromPool(s); if (c) fresh.push(c); });
        const back = picks.slice(0, fresh.length).sort((x, y) => y - x).map((k) => takeCard(s, color, k));
        back.forEach((c) => toPool(s, c));
        out.push({ type: 'refreshHand', color, n: back.length });
        for (const c of fresh) yield* gain(s, out, color, c, 'refresh');
        break;
      }
      case 'convert': {
        const k = s.hands[color].indexOf(picked);
        if (k >= 0) {
          takeCard(s, color, k);
          s.hands[color].splice(k, 0, 'remote');   // 变出来的遥控骰子是公开的
          s.extra.remote++;
          toPool(s, picked);
          out.push({ type: 'convert', color, from: picked, to: 'remote' });
        }
        toPool(s, card);
        break;
      }
      default:
    }
    // 出卡人自己可能被反弹的攻击打死
    if (s.phase !== 'over' && isOut(s, color) && currentColor(s) === color) yield* endTurn(s, out);
  }
  const def = (card) => CARDS[card].dur || 0;

  /** 你气不气：victim 刚拿到补偿，其他持卡人可以对他用 */
  function* askSpite(s, out, victim) {
    const n = s.players.length, start = playerIndex(s, victim);
    for (let k = 1; k < n; k++) {
      const p = s.players[(start + k) % n].color;
      if (!canReact(s, p, 'spite') || isOut(s, victim)) continue;
      const use = yield { kind: 'react', card: 'spite', player: p, ctx: { kind: 'spite', by: p, target: victim } };
      if (!use || !s.hands[p].includes('spite')) continue;
      takeReact(s, p, 'spite');
      out.push({ type: 'card', color: p, card: 'spite', react: true, target: victim });
      const neg = yield* contest(s, out, { kind: 'play', card: 'spite', by: p, target: victim, ...impact('spite', p, victim) });
      if (neg) { toPool(s, 'spite'); continue; }
      addEffect(s, out, 'spite', p, victim, def('spite') + 1);
      return;
    }
  }

  /** 你不许走：别人掷出能让一架跑道里的飞机正好到终点、或场上没飞机掷 6 要起飞时，其他玩家可以让这次掷骰作废 */
  function* askNoGo(s, out, color, v, wind) {
    const ps = s.planes[color];
    const finishing = s.legal.some((m) => m.kind === 'move' && s.steps > 0 && toFinish(color, ps[m.plane]) === s.steps && dirOf(s, color, m.plane) > 0);
    const takeoff = takeoffRoll(s, color, v) && !ps.some(isInFlight) && s.legal.some((m) => m.kind === 'takeoff');
    if (!finishing && !takeoff) return false;
    const n = s.players.length, start = playerIndex(s, color);
    for (let k = 1; k < n; k++) {
      const p = s.players[(start + k) % n].color;
      if (!canReact(s, p, 'nogo')) continue;
      const use = yield { kind: 'react', card: 'nogo', player: p, ctx: { kind: 'nogo', by: p, target: color, value: v, wind, why: finishing ? 'finish' : 'takeoff' } };
      if (!use || !s.hands[p].includes('nogo')) continue;
      s.hands[p].splice(s.hands[p].indexOf('nogo'), 1);
      out.push({ type: 'card', color: p, card: 'nogo', react: true, target: color });
      const neg = yield* contest(s, out, { kind: 'play', card: 'nogo', by: p, target: color, helps: p, harms: color, value: v });
      toPool(s, 'nogo');
      if (!neg) { out.push({ type: 'nogo', color, by: p, value: v, wind }); return true; }
    }
    return false;
  }

  /** 呼风唤雨能定的最多步数：手里有超前消费、免费主义或有超前消费效果时 20，否则不超过自己的金币 */
  const windMax = (s, c) => (owes(s, c) || canReact(s, c, 'credit') || canReact(s, c, 'free') ? WIND_MAX : Math.min(WIND_MAX, spendable(s, c)));
  /**
   * 呼风唤雨：这次不掷骰，直接走 n 步（不吃任何加成，也不受适得其反影响），付 n 金币。
   * 不算掷骰：不偿还负金币、不算补偿进度、不能起飞。刚好能到终点时别人可以用“你不许走”，作废后付的钱退回。
   */
  function* windMove(s, out, color, n) {
    s.ti.wind = false;
    s.phase = 'roll';
    s.dice = null;
    out.push({ type: 'wind', color, steps: n });
    let owe = owes(s, color) ? 'fx' : false, freed = false, asked = false;
    if (n > spendable(s, color) && !owe && canReact(s, color, 'credit')) {
      owe = yield* askCredit(s, out, color, 'wind', n, 'wind');
      if (owe === true) toPool(s, 'credit');
    }
    if (n > spendable(s, color) && !owe) {
      asked = true;
      freed = yield* askFree(s, out, color, n, 'wind');
      if (!freed) { n = spendable(s, color); out.push({ type: 'windCut', color, steps: n }); }
    }
    let paid = 0;
    if (!freed && n > 0) {
      const before = s.coins[color];
      freed = yield* pay(s, out, color, n, 'wind', undefined, { neg: !!owe, noFree: asked });
      paid = before - s.coins[color];
    }
    s.steps = n;
    const lone = n > 0 ? loneGhost(s, color) : null;   // 只剩永久灵魂：这几步由它走
    if (lone) {
      if (!s.ti.ghosts.includes(lone.uid)) s.ti.ghosts.push(lone.uid);
      yield* moveGhost(s, out, color, lone, n);
      if (s.planes[color].every((p) => p === FINISH) && !isOut(s, color)) return yield* finishPlayer(s, out, color);
      return yield* afterRoll(s, out);
    }
    s.legal = n > 0 ? legalMoves(s, color, 0).filter((m) => m.kind === 'move') : [];
    if (s.legal.length && (yield* askNoGo(s, out, color, 0, n))) {
      if (paid > 0) { coinRise(s, color, s.coins[color], s.coins[color] + paid); s.coins[color] += paid; out.push({ type: 'coins', color, delta: paid, coins: s.coins[color], src: 'windBack' }); }
      s.legal = [];
      return yield* afterRoll(s, out);
    }
    if (!s.legal.length) { out.push({ type: 'noMove', color, value: 0, wind: true }); return yield* afterRoll(s, out); }
    s.phase = 'move';
  }

  function* actRoll(s, out, a) {
    if (s.phase !== 'start' && s.phase !== 'roll') throw new Error('现在不是掷骰阶段');
    const color = currentColor(s);
    if (s.ti.wind && !s.ti.ghostRoll) {
      // 打出后金币又没了（付不起 1 步）：只能走 0 步
      if (windMax(s, color) < 1) return yield* windMove(s, out, color, 0);
      if (!(Number.isInteger(a.steps) && a.steps >= 1 && a.steps <= windMax(s, color))) throw new Error('呼风唤雨：步数必须是 1~' + windMax(s, color));
      return yield* windMove(s, out, color, a.steps);
    }
    const [lo, hi] = dieRange(s, color);
    if (!(a.value >= lo && a.value <= hi)) throw new Error(`点数必须是 ${lo}-${hi}`);
    if (a.pair && !(Array.isArray(a.pair) && a.pair.length === 2 && a.pair.includes(a.value) && a.pair.every((x) => x >= lo && x <= hi))) throw new Error('三心二意：只能从掷出的两个点数里选');
    const extra = s.ti.ghostRoll;   // 灵魂额外的那次掷骰
    const lone = extra ? null : loneRoll(s, color);   // 只剩永久灵魂：普通掷骰直接走它，这个灵魂不再另外掷
    if (lone && !s.ti.ghosts.includes(lone.uid)) s.ti.ghosts.push(lone.uid);
    const ghost = extra || (lone && lone.uid);   // 这一次只走灵魂
    s.ti.ghostRoll = null;
    const first = !ghost && s.ti.rolls === 0;
    s.phase = 'roll';
    let v = a.value, forced = null;
    if (s.ti.remote) { v = s.ti.remote; forced = 'remote'; s.ti.remote = null; }
    else {
      const e = diceFx(s, color);
      if (e && (yield* effectActive(s, out, e))) {
        forced = e.card;
        if (e.card === 'ones') v = 1;
        else if (e.card === 'sixes') v = 6;
        // 随心所欲：点数就是玩家选的 a.value；三心二意：从掷出的两个（a.pair）里选的 a.value
      }
    }
    // 破釜沉舟：场上有自家飞机时，没被点数类的卡控制的掷骰恒为 1
    if (!forced && hasTrait(s, color, 'boats') && s.planes[color].some(isInFlight)) { v = 1; forced = 'boats'; }
    s.dice = v;
    const ge = ghost ? s.effects.find((x) => x.uid === ghost) : null;
    out.push({ type: 'roll', color, value: v, raw: a.value, forced, pair: forced === 'twoDice' ? a.pair : undefined, ghost: ge ? ge.plane : undefined });
    // 守旧者：场上有自家飞机时掷出 6，走完再掷一次；改选起飞就不续掷（actMove 里收回）。被六六大顺固定成 6 的不算（正常用不到，防止无限续掷）
    s.ti.sixAgain = !ghost && v === 6 && forced !== 'sixes' && hasTrait(s, color, 'oldschool') && s.planes[color].some(isInFlight);
    if (s.ti.sixAgain) { s.ti.bonus++; s.ti.bonusSrc.push('oldschool'); }

    // 如履薄冰：停在险路上的飞机，主人下一个回合第一次掷骰必须大于 3
    if (first) {
      for (const d of s.danger.filter((x) => x.color === color && x.turnNo < s.turnNo)) {
        s.danger.splice(s.danger.indexOf(d), 1);
        if (s.planes[color][d.plane] !== d.pos) continue;
        if (v <= 3) { const to = yield* goHome(s, out, color, d.plane, 'thin'); out.push({ type: 'thinFail', color, plane: d.plane, value: v, to }); }
        else out.push({ type: 'thinPass', color, plane: d.plane, value: v });
      }
    }

    // 你气不气：对方掷出 6，卡就失效
    if (!extra && takeoffRoll(s, color, v)) s.effects.filter((e) => e.card === 'spite' && e.target === color).forEach((e) => expire(s, out, e, 'six'));
    // 金币是负数：这次掷骰不走棋、不起飞，偿还 1 金币；不计入久未起飞的补偿。长远投资照样按点数拿卡。灵魂的掷骰照常走
    if (!ghost && s.coins[color] < 0) {
      s.coins[color] += 1;
      out.push({ type: 'repay', color, value: v, coins: s.coins[color] });
      out.push({ type: 'coins', color, delta: 1, coins: s.coins[color], src: 'repay' });
      const inv0 = findEffect(s, 'invest', color);
      if (inv0 && (yield* effectActive(s, out, inv0))) {
        out.push({ type: 'invest', color, value: v });
        for (let k = 0; k < v; k++) yield* gainDraw(s, out, color, 'invest');
      }
      return yield* afterRoll(s, out);
    }
    // 场上没有自家飞机时（永久灵魂不算），每连续 6 次掷骰没掷出 6，补偿：一张卡或 5 金币（按掷骰次数算，不按回合）
    if (!ghost && !s.planes[color].some(isInFlight)) {
      if (takeoffRoll(s, color, v)) s.miss[color] = 0;   // 差强人意的 1 也算；分一杯羹等待时 6 也不清零
      else if (++s.miss[color] >= 6) {
        s.miss[color] = 0;
        out.push({ type: 'pity', color });
        if (sleepyNoGain(s, out, color, 'pity')) { /* 睡着了：卡和金币都拿不到 */ }
        else {
          const ans = yield { kind: 'pity', player: color, options: ['card', 'coins'], coins: s.coins[color], amount: PITY_COINS };
          if (ans === 1) { out.push({ type: 'pityCoins', color, amount: PITY_COINS }); addCoins(s, out, color, PITY_COINS, 'pity'); }
          else yield* gainDraw(s, out, color, 'pity');
        }
        yield* askSpite(s, out, color);
      }
    }

    // 长远投资只作用于目标在自己回合里自己掷的骰子（以后若有“让别人在我的回合掷骰”的卡，不会触发）
    const roller = color;
    const inv = roller === currentColor(s) && !ghost ? findEffect(s, 'invest', roller) : null;
    if (inv && (yield* effectActive(s, out, inv))) {
      out.push({ type: 'invest', color, value: v });
      for (let k = 0; k < v; k++) yield* gainDraw(s, out, color, 'invest');
      return yield* afterRoll(s, out);
    }
    // 分一杯羹：对手还没有飞机到终点，掷骰不走棋、不起飞
    if (!ghost && pieWait(s, color)) {
      out.push({ type: 'pieWait', color, value: v });
      return yield* afterRoll(s, out);
    }

    // 先加算，后乘算，最后向上取整：
    //   加算：点数的百分比加成（远走高飞 +0/+100/+200%，胜天半子 +50%，筋疲力尽 −50%；合计最低 −100%）、固定步数（快人一步 +3）
    //   乘算：一鼓作气 × 机库里的飞机数
    //   步数 = [点数 + 点数 × 加成合计 + 固定步数] × 乘算倍率
    // 例：掷 6，远走高飞 +200%、胜天半子、快人一步、一鼓作气（机库 3 架）→ [6 + 6×250% + 3] × 3 = 72
    let pct = 0;
    const factors = [];
    const far = findEffect(s, 'far', color);
    if (far && (yield* effectActive(s, out, far))) {
      const r = rand(s);
      const m = r < 0.25 ? 1 : r < 0.75 ? 2 : 3;
      pct += m - 1; factors.push({ card: 'far', m, pct: m - 1 });
    }
    const up = ghost ? findEffect(s, 'soulUp', color) : null;   // 灵魂飞升：只加在灵魂的掷骰上
    if (up && (yield* effectActive(s, out, up))) { pct += 4; factors.push({ card: 'soulUp', m: 5, pct: 4 }); }
    const half = findEffect(s, 'half', color);
    if (half && (yield* effectActive(s, out, half))) { pct += 0.5; factors.push({ card: 'half', m: 1.5, pct: 0.5 }); }
    const tired = findEffect(s, 'tired', color);
    if (tired && (yield* effectActive(s, out, tired))) { pct -= 0.5; factors.push({ card: 'tired', m: 0.5, pct: -0.5 }); }
    let mul = 1;
    const muls = [];
    if (s.ti.boost) {
      const m = s.planes[color].filter((p) => p === HANGAR).length;
      mul *= m; muls.push({ card: 'boost', m });
    }
    let add = 0;
    const qk = findEffect(s, 'quick', color);
    if (qk && (yield* effectActive(s, out, qk))) add += 3;
    const rate = Math.max(0, 1 + pct);
    let steps = Math.ceil((v * rate + add) * mul - 1e-9);
    if (factors.length || add || muls.length) out.push({ type: 'mult', color, value: v, factors, rate, add, muls, mul, steps });
    const bf = findEffect(s, 'backfire', color);
    if (steps >= 4 && bf && (yield* effectActive(s, out, bf))) {
      out.push({ type: 'backfire', color, steps });
      steps = 0;
    }
    s.steps = steps;
    if (ghost) {
      if (ge && steps > 0) yield* moveGhost(s, out, color, ge, steps);
      if (s.planes[color].every((p) => p === FINISH) && !isOut(s, color)) return yield* finishPlayer(s, out, color);
      return yield* afterRoll(s, out, !!extra);
    }
    s.legal = legalMoves(s, color, v).filter((m) => m.kind === 'takeoff' || steps > 0);
    if (s.legal.length && (yield* askNoGo(s, out, color, v))) {
      s.legal = [];
      return yield* afterRoll(s, out);
    }
    if (!s.legal.length) {
      out.push({ type: 'noMove', color, value: v });
      return yield* afterRoll(s, out);
    }
    s.phase = 'move';
  }

  function* actMove(s, out, a) {
    if (s.phase !== 'move') throw new Error('现在不是走棋阶段');
    const mv = s.legal.find((m) => m.plane === a.plane);
    if (!mv) throw new Error('这架飞机现在不能走');
    const color = currentColor(s);
    const ps = s.planes[color];
    s.moveNo++;
    if (!s.ti.moved.includes(a.plane)) s.ti.moved.push(a.plane);
    s.legal = [];
    if (mv.kind === 'takeoff') {
      if (s.ti.sixAgain) { s.ti.bonus--; s.ti.bonusSrc.splice(s.ti.bonusSrc.lastIndexOf('oldschool'), 1); }   // 守旧者：续掷和起飞二选一
      ps[a.plane] = TAKEOFF;
      s.prev[color][a.plane] = null;
      out.push({ type: 'takeoff', color, plane: a.plane, from: HANGAR, to: TAKEOFF });
    } else {
      const steps = s.steps;
      yield* walkPlane(s, out, color, a.plane, steps);
      if (steps > 0 && s.phase !== 'over') yield* followLinks(s, out, color, a.plane, steps);
      if (s.phase === 'over') return;
    }
    if (ps.every((p) => p === FINISH) && !isOut(s, color)) return yield* finishPlayer(s, out, color);
    rankDone(s, out);   // 我们联合跟着走的别家飞机可能让他全部到终点
    if (s.phase === 'over') return;
    yield* afterRoll(s, out);
  }
  /**
   * 我们联合：color 用掷骰走了一架飞机（不算灵魂、起飞），被他联合的飞机跟着走同样的最终步数。
   * 按自己的方向一格格走，路障照常拦；落点按传送机的规则（撞子、宝箱、10/23/36/49、金币、陷阱，不跳格不飞行，不进商店）。
   * 走的就是那架飞机、它被冰住时不跟。
   */
  function* followLinks(s, out, color, moved, steps) {
    for (const e of s.effects.filter((x) => x.card === 'link' && x.by === color)) {
      if (s.phase === 'over' || !s.effects.includes(e) || !fxOn(s, e)) continue;
      const c = e.target, i = e.plane;
      if ((c === color && i === moved) || !isInFlight(s.planes[c][i]) || isOut(s, c)) continue;
      if (s.frozen[c][i]) { out.push({ type: 'linkStay', color, target: c, plane: i, why: 'frozen' }); continue; }
      out.push({ type: 'linkFollow', color, target: c, plane: i, steps });
      yield* walkPlane(s, out, c, i, steps, true);
    }
  }

  /**
   * 某玩家的飞机全部到达终点：排出名次，其余玩家继续。
   * 排名的玩家手牌放回卡池、作用在他身上的持续效果结束，本回合剩下的掷骰作废。
   * 只剩一名玩家没排名时，他就是最后一名，对局结束。
   */
  function rankOnly(s, out, color) {
    s.ranks.push(color);
    out.push({ type: 'rank', color, place: s.ranks.length });
    s.hands[color].splice(0).forEach((c) => toPool(s, c));
    s.effects.filter((e) => e.target === color || e.tick === color).forEach((e) => expire(s, out, e));   // 包括他打出的全场效果
    s.danger = s.danger.filter((d) => d.color !== color);
    s.skips[color] = 0;
    if (activeColors(s).length <= 1) finalize(s, out);
  }
  function* finishPlayer(s, out, color) {
    rankOnly(s, out, color);
    if (s.phase === 'over') return;
    yield* endTurn(s, out);
  }

  /** 房主用 /ban 踢出电脑：和血量归 0 一样算淘汰；正轮到它就直接结束它的回合 */
  function* actBan(s, out, a) {
    const c = a.color;
    if (!['start', 'roll', 'move'].includes(s.phase)) throw new Error('现在不能淘汰玩家');
    if (playerIndex(s, c) < 0 || isOut(s, c)) throw new Error('这名玩家不在对局里');
    const mine = currentColor(s) === c;
    if (s.rules.hp) s.hp[c] = 0;
    yield* killPlayer(s, out, c, null, 'ban');
    if (s.phase !== 'over' && mine) yield* endTurn(s, out);
  }

  /** 调试命令清掉绝望时刻以后：停在终点格上的飞机马上到达终点 */
  function* actSettle(s, out) {
    if (!['start', 'roll', 'move'].includes(s.phase)) return;
    yield* settleHeld(s, out);
    rankDone(s, out);
    if (s.phase === 'over') return;
    const color = currentColor(s);
    if (isOut(s, color)) return yield* endTurn(s, out);
    if (s.phase === 'move') {
      s.legal = s.legal.filter((m) => m.kind !== 'move' || isInFlight(s.planes[color][m.plane]));
      if (!s.legal.length) yield* afterRoll(s, out);
    }
  }

  function* dispatch(s, out, a) {
    if (s.phase === 'over') throw new Error('对局已结束');
    switch (a.type) {
      case 'ready': yield* actReady(s, out, a); break;
      case 'mulligan': yield* actMulligan(s, out, a); break;
      case 'play': yield* actPlay(s, out, a); break;
      case 'roll': yield* actRoll(s, out, a); break;
      case 'move': yield* actMove(s, out, a); break;
      case 'ban': yield* actBan(s, out, a); break;
      case 'settle': yield* actSettle(s, out); break;
      default: throw new Error('未知行动 ' + a.type);
    }
    if (s.financeDue && s.phase !== 'over') yield* financeFlush(s, out);
    if (s.stays) s.stays = s.stays.filter(({color,plane,at}) => {
      const p = s.planes[color][plane];
      return !isOut(s,color) && isOnRing(p) && ringNumber(color,p) === at;
    });
  }

  // ---------------- 驱动 ----------------
  const defaultAnswer = (ask) => (ask.kind === 'react' ? false : 0);

  function runSync(s, g, answer = defaultAnswer) {
    let r = g.next();
    while (!r.done) r = g.next(answer(r.value, s));
  }

  /**
   * 逐步执行一个行动：
   *   const job = start(state, action); let r = job.step();
   *   while (!r.done) { play(job.take()); r = job.step(await answer(r.value)); }
   * job.state 是执行中的新状态。
   */
  // ---------------- 调试模式：斜杠命令 ----------------
  // 只在勾了“调试模式”时由界面调用（单机，或联机的房主）。命令直接改对局状态，不走出牌流程：不开无懈窗口、不占卡池、不触发落点。
  // 出错时抛出 DebugError，带中英文说明，指出哪一项不对。
  class DebugError extends Error {
    constructor(zh, en) { super(zh); this.zh = zh; this.en = en; this.debug = true; }
  }
  const DBG_COLORS = { r: 'red', red: 'red', '红': 'red', b: 'blue', blue: 'blue', '蓝': 'blue', y: 'yellow', yellow: 'yellow', '黄': 'yellow', g: 'green', green: 'green', '绿': 'green' };
  const DBG_COLOR_ZH = { red: '红方', blue: '蓝方', yellow: '黄方', green: '绿方' };
  const DBG_COLOR_EN = { red: 'Red', blue: 'Blue', yellow: 'Yellow', green: 'Green' };
  /** 卡片：编号（7、B5、F1）、代码 id（detour）、中文名都认，不分大小写 */
  function dbgCard(tok) {
    const t = String(tok).toLowerCase();
    return CARD_IDS.find((id) => String(CARDS[id].no).toLowerCase() === t)
      || CARD_IDS.find((id) => id.toLowerCase() === t)
      || CARD_IDS.find((id) => CARDS[id].name === tok) || null;
  }
  /** 飞机编码：r1~g4（大小写都行），灵魂出窍的灵魂后面加 s：g1s */
  function dbgPlane(tok) {
    const m = /^([rbyg])([1-4])(s?)$/i.exec(String(tok));
    return m ? { color: DBG_COLORS[m[1].toLowerCase()], i: Number(m[2]) - 1, soul: !!m[3], code: m[1].toLowerCase() + m[2] + (m[3] ? 's' : '') } : null;
  }
  const DBG_PLANE_KINDS = ['piece', 'ownPiece', 'lanePiece'];
  const dbgInt = (tok) => (/^\d+$/.test(String(tok)) ? Number(tok) : null);
  /** 可以用 /effect 加的卡：打出后会留下效果的卡 */
  const DBG_FX = new Set(['half', 'far', 'detour', 'again3', 'untouch', 'nullify', 'permit', 'earlyBird', 'credit', 'ones', 'sixes', 'whim', 'twoDice',
    'mute', 'sleep', 'backfire', 'tired', 'silence', 'hide', 'wrongway', 'invest', 'rampage', 'ascend', 'soul', 'knife', 'hold', 'healPro', 'rage',
    'armor', 'nimble', 'quick', 'spirit', 'soulUp', 'coinDrip', 'teamwork', 'slump', 'hub', 'despair', 'bounty', 'lastDance', 'spite', 'link']);
  /** 不按轮数计时的效果（回合内有效 / 一直有效） */
  const DBG_UNTIMED = new Set(['invest', 'ascend', 'rage', 'spirit']);
  const DBG_HELP_ZH = '可用命令：/back、/effect、/clear、/clearall、/card、/discard、/tp、/ban、/save、/read';
  const DBG_HELP_EN = 'Commands: /back, /effect, /clear, /clearall, /card, /discard, /tp, /ban, /save, /read';

  /**
   * 解析并执行一条调试命令。me 是输入命令的玩家（“自己”）。
   * 返回 { state, res }；/back 不改状态，只返回 { res: { cmd: 'back', n } }，由界面回溯。
   */
  function debugCmd(state, text, me) {
    const toks = String(text).trim().split(/\s+/).filter(Boolean);
    const head = (toks.shift() || '').toLowerCase();
    const cmd = head.replace(/^[/／]/, '');
    const zhNames = (c) => DBG_COLOR_ZH[c], enNames = (c) => DBG_COLOR_EN[c];
    const inGame = (c) => state.players.some((p) => p.color === c);
    // 可省略的颜色：第一项是颜色就拿走
    const takeColor = () => {
      const c = toks.length ? DBG_COLORS[toks[0].toLowerCase()] : undefined;
      if (!c) return me;
      toks.shift();
      if (!inGame(c)) throw new DebugError(`这局没有${zhNames(c)}`, `${enNames(c)} isn't in this game`);
      return c;
    };
    if (cmd === 'back') {
      if (toks.length > 1) throw new DebugError(`多了「${toks[1]}」：/back 后面只能写一个回合数`, `Unexpected "${toks[1]}": /back takes one number of turns`);
      const n = toks.length ? dbgInt(toks[0]) : 1;
      if (!n) throw new DebugError(`回合数「${toks[0]}」不对：要写正整数`, `Turns "${toks[0]}" is invalid: use a positive whole number`);
      return { res: { cmd: 'back', n } };
    }
    if (!['card', 'discard', 'effect', 'clear', 'clearall', 'tp'].includes(cmd)) throw new DebugError(`没有「${head}」这个命令。${DBG_HELP_ZH}`, `There's no "${head}" command. ${DBG_HELP_EN}`);
    if (state.phase === 'over') throw new DebugError('对局已经结束', 'The game is over');
    const s = clone(state);
    const needColor = (c) => { if (!inGame(c)) throw new DebugError(`这局没有${zhNames(c)}`, `${enNames(c)} isn't in this game`); return c; };
    let color = cmd === 'card' || cmd === 'discard' ? takeColor() : me;
    if (cmd !== 'tp' && !s.rules.cards) throw new DebugError('这局没有卡片', 'This game has no cards');

    if (cmd === 'card') {
      if (!toks.length) throw new DebugError('缺少卡片：/card (颜色) [卡片] (张数)', 'Missing the card: /card (color) [card] (count)');
      // 用 and 分成几组：卡片 (张数)
      const groups = [[]];
      toks.forEach((t) => { if (/^(and|&|和)$/i.test(t)) groups.push([]); else groups[groups.length - 1].push(t); });
      const items = groups.map((g, k) => {
        const where = groups.length > 1 ? `第 ${k + 1} 组：` : '', whereEn = groups.length > 1 ? `Group ${k + 1}: ` : '';
        if (!g.length) throw new DebugError(`${where}「and」前后少了卡片`, `${whereEn}missing a card around "and"`);
        const card = dbgCard(g[0]);
        if (!card) throw new DebugError(`${where}「${g[0]}」不是卡片编号`, `${whereEn}"${g[0]}" isn't a card id`);
        if (g.length > 2) throw new DebugError(`${where}多了「${g[2]}」：每组只写卡片和张数，几种卡之间用 and 隔开`, `${whereEn}unexpected "${g[2]}": each group is a card and a count; separate cards with "and"`);
        const n = g.length > 1 ? dbgInt(g[1]) : 1;
        if (!n || n > 20) throw new DebugError(`${where}张数「${g[1]}」不对：要写 1~20`, `${whereEn}count "${g[1]}" is invalid: use 1–20`);
        return { card, n };
      });
      items.forEach(({ card, n }) => {
        for (let k = 0; k < n; k++) {
          fixSecret(s, color);
          s.hands[color].push(card);
          s.extra[card] = (s.extra[card] || 0) + 1;   // 变出来的卡不占卡池数量，用掉后消失
        }
      });
      return { state: s, res: { cmd, color, items, over: s.hands[color].length > handMax(s, color) } };
    }

    if (cmd === 'discard') {
      const hand = s.hands[color];
      if (!toks.length) throw new DebugError('缺少要弃的牌：写第几张（1,3）或 all', 'Missing the cards: give positions (1,3) or all');
      let idx;
      if (toks.length === 1 && toks[0].toLowerCase() === 'all') idx = hand.map((x, k) => k);
      else {
        const parts = toks.join(',').split(/[,，、]+/).filter(Boolean);
        idx = parts.map((p) => {
          const n = dbgInt(p);
          if (!n) throw new DebugError(`「${p}」不对：要写第几张牌（从 1 数）或 all`, `"${p}" is invalid: give a card position (from 1) or all`);
          if (n > hand.length) throw new DebugError(`没有第 ${n} 张：${zhNames(color)}只有 ${hand.length} 张手牌`, `There's no card ${n}: ${enNames(color)} has ${hand.length} card${hand.length === 1 ? '' : 's'}`);
          return n - 1;
        });
        const dup = idx.find((k, j) => idx.indexOf(k) !== j);
        if (dup !== undefined) throw new DebugError(`第 ${dup + 1} 张写了两次`, `Card ${dup + 1} is listed twice`);
      }
      if (!idx.length) throw new DebugError(`${zhNames(color)}没有手牌`, `${enNames(color)} has no cards`);
      const cards = idx.slice().sort((a, b) => b - a).map((k) => takeCard(s, color, k));
      cards.forEach((c) => toPool(s, c));
      return { state: s, res: { cmd, color, cards: cards.reverse() } };
    }

    if (cmd === 'effect') {
      if (!toks.length) throw new DebugError('缺少效果：/effect (颜色或飞机) [卡片] (轮数)', 'Missing the effect: /effect (color or plane) [card] (rounds)');
      // 第一项可以是颜色，也可以是飞机编码（作用于飞机的效果）。b1~b4 也是基础卡编号：后面跟着作用于飞机的卡时才算飞机
      let plane, pc = toks.length >= 2 ? dbgPlane(toks[0]) : null;
      if (pc && dbgCard(toks[0])) { const nx = dbgCard(toks[1]); if (!(nx && DBG_PLANE_KINDS.includes(CARDS[nx].target))) pc = null; }
      if (pc) {
        toks.shift();
        color = needColor(pc.color);
        if (pc.soul) throw new DebugError(`灵魂（${pc.code}）不能挂效果`, `A ghost (${pc.code}) can't take effects`);
        plane = pc.i;
      } else color = takeColor();
      if (!toks.length) throw new DebugError('缺少卡片：/effect (颜色或飞机) [卡片] (轮数)', 'Missing the card: /effect (color or plane) [card] (rounds)');
      const card = dbgCard(toks[0]);
      if (!card) throw new DebugError(`「${toks[0]}」不是卡片编号`, `"${toks[0]}" isn't a card id`);
      if (!DBG_FX.has(card)) throw new DebugError(`「${CARDS[card].name}」（${CARDS[card].no}）打出后不留下效果，不能用 /effect`, `Card ${CARDS[card].no} leaves no lasting effect, so /effect can't add it`);
      toks.shift();
      let left;
      for (const t of toks) {
        if (/^p\d$/i.test(t) || dbgPlane(t)) throw new DebugError(`「${t}」放错了位置：飞机编码写在卡片前面，比如 /effect r2 22`, `"${t}" is in the wrong place: the plane code goes before the card, e.g. /effect r2 22`);
        if (left !== undefined) throw new DebugError(`多了「${t}」`, `Unexpected "${t}"`);
        const n = /^([~～]|infinite)$/i.test(t) ? FOREVER : dbgInt(t);   // ~ 或 infinite：一直有效
        if (!n || (n > 999 && n !== FOREVER) || t === String(FOREVER)) throw new DebugError(`持续轮数「${t}」不对：要写 1~999，或 ~（一直有效）`, `Rounds "${t}" is invalid: use 1–999, or ~ for no limit`);
        if (DBG_UNTIMED.has(card)) throw new DebugError(`「${CARDS[card].name}」不按轮数计时，不能写轮数「${t}」`, `"${t}": this effect isn't timed in rounds`);
        left = n;
      }
      const tgtKind = CARDS[card].target;
      const own = ['none', 'ownPiece', 'allFinish'].includes(tgtKind);   // 自己给自己用的卡：效果算目标自己的
      const by = own ? color : me;
      if (left === undefined) left = CARDS[card].forever ? FOREVER : DBG_UNTIMED.has(card) ? null : CARDS[card].dur;
      if (isOut(s, color) && card !== 'despair') throw new DebugError(`${zhNames(color)}已经出局了`, `${enNames(color)} is out`);
      // 作用于飞机的效果：没写 p 就用第一架在场上的（最后一舞要在跑道里）
      const needsPlane = DBG_PLANE_KINDS.includes(tgtKind);
      if (needsPlane) {
        const okPlane = (i) => (tgtKind === 'lanePiece' ? !!laneOf(color, s.planes[color][i]) : isInFlight(s.planes[color][i]));
        if (plane !== undefined && s.planes[color][plane] === GONE) throw new DebugError(`${zhNames(color)} ${plane + 1} 号机是永久灵魂，不能挂效果`, `${enNames(color)}'s plane ${plane + 1} is a permanent ghost and can't take effects`);
        if (plane === undefined) {
          plane = s.planes[color].findIndex((p, i) => okPlane(i));
          if (plane < 0) throw new DebugError(`${zhNames(color)}没有${tgtKind === 'lanePiece' ? '在跑道里' : '在场上'}的飞机，先用 /tp 放一架上去`, `${enNames(color)} has no plane ${tgtKind === 'lanePiece' ? 'in its lane' : 'on the board'}; /tp one there first`);
        } else if (!okPlane(plane)) throw new DebugError(`${zhNames(color)} ${plane + 1} 号机不${tgtKind === 'lanePiece' ? '在跑道里' : '在场上'}`, `${enNames(color)}'s plane ${plane + 1} isn't ${tgtKind === 'lanePiece' ? 'in its lane' : 'on the board'}`);
      } else if (plane !== undefined) throw new DebugError(`「${CARDS[card].name}」不作用于飞机：写颜色（${pc.code[0]}），不写飞机编码（${pc.code}）`, `This effect isn't on a plane: give the color (${pc.code[0]}), not a plane code (${pc.code})`);
      const out = [];
      const late = left !== null && left < FOREVER && by !== color ? 1 : 0;   // 别人挂上的：从目标下一个回合起算
      const timed = left === null ? null : left >= FOREVER ? FOREVER : left + late;
      let e;
      if (card === 'spirit') {
        const pos = s.planes[color][plane];
        s.effects.filter((x) => x.target === color && x.plane === plane).forEach((x) => expire(s, out, x));
        s.danger = s.danger.filter((d) => !(d.color === color && d.plane === plane));
        s.frozen[color][plane] = 0;
        s.planes[color][plane] = GONE;
        e = { uid: ++s.uid, card, by: color, target: color, left: FOREVER, tick: color, plane, pos, lane: null, prev: null, cross: s.cross[color][plane], late: 0 };
        s.effects.push(e);
      } else if (card === 'link') {
        const old = s.effects.find((x) => x.card === 'link' && x.by === by);
        if (old) expire(s, out, old);
        e = { uid: ++s.uid, card, by, target: color, plane, left, tick: by, late: 0 };
        s.effects.push(e);
      } else if (card === 'hub' || card === 'despair') {
        e = addEffect(s, out, card, by, card === 'hub' ? 'all' : color, left, undefined, true);
        e.tick = by; e.late = 0; e.left = left;
      } else {
        if (DICE_FX.includes(card)) s.effects.filter((x) => DICE_FX.includes(x.card) && x.card !== card && x.target === color).forEach((x) => expire(s, out, x, 'override'));
        const fresh = !lastingOn(s, card, color);
        e = addEffect(s, out, card, by, color, timed, needsPlane ? plane : undefined, true);
        if (!fresh && timed !== null) { e.left = timed; e.late = late; }   // 调试：直接设成写的轮数
        if (card === 'mute') e.dur = left;
        if (card === 'soul' && fresh) { e.pos = s.planes[color][plane]; e.lane = null; e.prev = null; }
      }
      return { state: s, res: { cmd, color, card, left, plane: needsPlane ? plane : undefined, uid: e.uid } };
    }

    if (cmd === 'clear' || cmd === 'clearall') {
      // 清除效果：和“无事发生”一样只去掉效果，不结算到期的收益；永久灵魂在原地变回普通飞机。特性不在 effects 里，不受影响
      const isMap = cmd === 'clear' && toks.length > 0 && /^(map|地图)$/i.test(toks[0]);
      let list, who;
      if (cmd === 'clearall') {
        if (toks.length) throw new DebugError(`多了「${toks[0]}」：/clearall 后面什么都不写`, `Unexpected "${toks[0]}": /clearall takes nothing after it`);
        list = s.effects.slice();
        if (!list.length) throw new DebugError('场上没有效果', 'There are no effects in play');
      } else {
        if (isMap) { toks.shift(); list = s.effects.filter((e) => FIELD_FX.includes(e.card)); } else { who = takeColor(); list = effectsOf(s, who); }
        const nm = isMap ? '地图上' : zhNames(who) + '身上', nmEn = isMap ? 'The map' : enNames(who);
        if (!list.length) throw new DebugError(`${nm}没有${isMap ? '场地' : ''}效果`, `${nmEn} has no effects`);
        const parts = toks.join(',').split(/[,，、]+/).filter(Boolean);
        if (toks.length && !parts.length) throw new DebugError(`「${toks.join(' ')}」不对：要写第几个效果，或卡片编号、代码名`, `"${toks.join(' ')}" is invalid: give an effect position, or a card id or code name`);
        if (parts.length && !(parts.length === 1 && parts[0].toLowerCase() === 'all')) {
          const all = list, picked = new Set();
          parts.forEach((p) => {
            const n = dbgInt(p);
            let hit;
            // 纯数字先当“第几个”；没有这么多效果时当卡片编号。场地效果没有左右顺序，只认卡片
            if (!isMap && n && n <= all.length) hit = [all[n - 1]];
            else {
              const card = dbgCard(p);
              if (!card) throw new DebugError(n !== null ? `没有第 ${p} 个效果：${nm}只有 ${all.length} 个，也没有编号是 ${p} 的卡片` : `「${p}」不对：要写${isMap ? '' : '第几个效果，或'}卡片编号、代码名`, `"${p}" is invalid: ${isMap ? '' : `give a position (1–${all.length}) or `}a card id or code name`);
              hit = all.filter((e) => e.card === card);
              if (!hit.length) {
                if (!isMap && FIELD_FX.includes(card)) throw new DebugError(`「${CARDS[card].name}」是场地效果：用 /clear map ${p}`, `That's a map effect: use /clear map ${p}`);
                if (isMap && !FIELD_FX.includes(card)) throw new DebugError(`「${CARDS[card].name}」不是场地效果：用 /clear (颜色) ${p}`, `Card ${CARDS[card].no} isn't a map effect: use /clear (color) ${p}`);
                throw new DebugError(`${nm}没有「${CARDS[card].name}」（${CARDS[card].no}）的效果${n !== null && !isMap ? `；写第几个的话只有 1~${all.length}` : ''}`, `${nmEn} has no effect from card ${CARDS[card].no}${n !== null && !isMap ? `; as a position, only 1–${all.length} exist` : ''}`);
              }
            }
            hit.forEach((e) => picked.add(e));
          });
          list = all.filter((e) => picked.has(e));
        }
      }
      const cards = list.map((e) => e.card);
      for (const e of list) { expire(s, [], e, 'calm'); if (e.card === 'spirit') unSpirit(s, [], e); }
      // 绝望时刻没了：停在终点格上的飞机到达终点，由界面接着执行 settle 行动（要发卡、可能要选卡）
      return { state: s, res: { cmd, color: who, map: isMap, cards, settle: cards.includes('despair') } };
    }

    // /tp [飞机编码] [格子]：飞机、永久灵魂写飞机编码（r1），灵魂出窍的灵魂加 s（r1s）
    if (toks.length < 2) throw new DebugError('格式：/tp [飞机] [格子]，比如 /tp r1 23', 'Usage: /tp [plane] [cell], e.g. /tp r1 23');
    if (toks.length > 2) throw new DebugError(`多了「${toks[2]}」`, `Unexpected "${toks[2]}"`);
    const pc = dbgPlane(toks[0]);
    if (!pc) throw new DebugError(`飞机「${toks[0]}」不对：写飞机编码，比如 r1、G2；灵魂出窍的灵魂加 s，比如 g1s`, `Plane "${toks[0]}" is invalid: use a plane code like r1 or G2; add s for a Soul Projection ghost, like g1s`);
    color = needColor(pc.color);
    const i = pc.i, nm = `${zhNames(color)} ${i + 1} 号机`, nmEn = `${enNames(color)}'s plane ${i + 1}`;
    let ghost = null;
    if (pc.soul) {
      ghost = s.effects.find((e) => e.card === 'soul' && e.target === color && e.plane === i);
      if (!ghost) throw new DebugError(`${nm}没有灵魂出窍的灵魂（${pc.code}）`, `${nmEn} has no Soul Projection ghost (${pc.code})`);
    } else if (s.planes[color][i] === GONE) {
      ghost = s.effects.find((e) => e.card === 'spirit' && e.target === color && e.plane === i);
      if (!ghost) throw new DebugError(`${nm}不在棋盘上`, `${nmEn} isn't on the board`);
    }
    const from = ghost ? ghost.pos : s.planes[color][i];
    if (from === FINISH) throw new DebugError(`${nm}已经到终点了`, `${nmEn} has already finished`);
    if (!ghost && s.phase === 'move' && color === currentColor(s)) throw new DebugError('已经掷完骰子在选飞机，现在不能传送自家飞机；走完这步再传，或者用 /back', "You've rolled and are picking a plane; teleport after this move, or use /back");
    const cellTok = toks[1].toUpperCase();
    const letter = { red: 'R', blue: 'B', yellow: 'Y', green: 'G' }[color];
    const m = /^([RBYG])?(L[1-9]|T|H\d?|F)$/.exec(cellTok);
    let to;
    const n = dbgInt(toks[1]);
    if (n !== null) {
      if (n < 1 || n > RING) throw new DebugError(`格子「${toks[1]}」不对：外圈是 1~${RING}`, `Cell "${toks[1]}" is invalid: the outer ring is 1–${RING}`);
      to = encRel(relFromCell(color, n));
    } else if (m && !(m[2][0] === 'L' && Number(m[2][1]) > LANE_LEN)) {
      if (m[1] && m[1] !== letter) throw new DebugError(`「${toks[1]}」是别家的格子：${zhNames(color)}只能去自家的跑道、起飞点、机库`, `"${toks[1]}" belongs to another color: ${enNames(color)} can only go to its own lane, launch pad or hangar`);
      if (m[2] === 'F') throw new DebugError('不能直接传送到终点（会跳过到达终点的结算）', "Can't teleport straight to the finish (it would skip the finishing steps)");
      if (ghost && (m[2] === 'T' || m[2][0] === 'H')) throw new DebugError('灵魂只能传送到外圈或自家跑道', 'A ghost can only go to the outer ring or its own lane');
      to = m[2] === 'T' ? TAKEOFF : m[2][0] === 'H' ? HANGAR : LANE_START + Number(m[2][1]) - 1;
    } else throw new DebugError(`格子「${toks[1]}」不对：写外圈 1~${RING}，或 L1~L${LANE_LEN}、T（起飞点）、H（机库）`, `Cell "${toks[1]}" is invalid: use outer ring 1–${RING}, or L1–L${LANE_LEN}, T (launch pad), H (hangar)`);
    const out = [];
    if (ghost) {
      ghost.pos = to;
      ghost.lane = null;
      ghost.prev = null;
      if (ghost.card === 'spirit') ghost.cross = false;
      const ev = arrive(s, color, i, to, true);
      if (ev) out.push(ev);
    } else if (to === HANGAR) {
      // 和真回机库一样：身上的效果（含灵魂出窍）、方向、险路标记、冰冻都清掉，圈数清零
      sendHangar(s, out, color, i);
    } else {
      s.planes[color][i] = to;
      s.lane[color][i] = null;
      s.prev[color][i] = null;
      s.cross[color][i] = false;
      if (laneOf(color, to)) s.rev[color][i] = false;
      pushArrive(s, out, color, i, to);
    }
    return { state: s, res: { cmd, color, plane: i, from, to, ghost: ghost ? ghost.card : undefined } };
  }

  function start(state, action) {
    useMap(state.map);
    const s = clone(state);
    const out = [];
    const g = dispatch(s, out, action);
    return { state: s, take: () => out.splice(0), step: (ans) => { useMap(s.map); return g.next(ans); } };
  }

  /** 一次跑完一个行动；answer(ask, state) 回答提问，默认都不用卡、选第一个 */
  function resolve(state, action, answer = defaultAnswer) {
    const job = start(state, action);
    const events = [];
    let r = job.step();
    for (;;) {
      events.push(...job.take());
      if (r.done) break;
      r = job.step(answer(r.value, job.state));
    }
    return { state: job.state, events };
  }

  /** 第一个参数是对局状态的函数：先切到这局的地图 */
  const synced = (fn) => (state, ...rest) => { useMap(state.map); return fn(state, ...rest); };
  const applyRoll = (state, value, answer) => resolve(state, { type: 'roll', value }, answer);
  const applyMove = (state, plane, answer) => resolve(state, { type: 'move', plane }, answer);

  return {
    // 随地图变化的量：每次读都是现在这张地图的
    get RING() { return RING; }, get ENTRY() { return ENTRY; }, get LANE_START() { return LANE_START; }, get LANE_LEN() { return LANE_LEN; }, get FINISH() { return FINISH; },
    get CARD_CELLS() { return CARD_CELLS; }, get FLY_LINES() { return FLY_LINES; }, get CROSS() { return CROSS; }, get mapId() { return MAP.id; },
    get FLY_FROM() { return FLY.red[0]; }, get FLY_TO() { return FLY.red[1]; }, flyOf: (c) => FLY[c],
    compileMap, useMap, rollField, mapText, inGap,
    VERSION, HANGAR, TAKEOFF, JUMP, PLANES, LAP, FOREIGN,
    HAND_MAX, LAP_PLANE, LAPS, lapRule, lapsLeft, SHOP_CELLS, FORTS_OPEN, CRASH_POWER, L3, ORDER, COLORS, CARDS, CARD_IDS, TRAPS,
    isLasting, ringColor, ringNumber, relOf, encRel, relFromCell, laneOf, lanePos, entryCell, toFinish,
    isOnRing, isInFlight, isOwnColorJumpCell, isOut, isDead, activeColors,
    isBasic, BASIC_IDS, SAVE_CARDS, ATTACKS, HP_START, HP_CAP, HP_PER_FINISH, DEF_PER_PLANE, SHOP_EVERY, SHOP_COST, SUPPLY_EVERY, FOREVER,
    GONE, START_COINS, PITY_COINS, COINS_EVERY, STORE_SIZE, SELL_PRICE, promoPrice, DISCOUNTS, discounted, DOLE_MAX, DOLE_COINS, lossOf, ROB_LIMIT, VALUES, valueOf, slumped, hubOn, closedF, fCell, atFCell, oppositeLane, tradeOptions,
    defense, attackValue, saveOptions, isLettered, SECRET_SRC, secretFlags, visibleHand,
    asleep, isHidden, hasFx, fxOn, canUseCards, canReact, dirOf, rollChoice, diceFx, trapAt, crossedLane, DICE_FX,
    clone, createGame, currentColor, impact,
    legalMoves: synced(legalMoves), canPlayCards: synced(canPlayCards), cardOptions: synced(cardOptions),
    loneGhost, loneRoll, FIELD_FX, effectsOf,
    TRAITS, TRAIT_IDS, TRAIT_SHOW, SURPRISE_EVERY, SAFE_EVERY, PATIENT_ROUND, FINANCE_AT, BAN_N, DOUBLE_N, BOATS_PLANE, WIND_MAX, traitOf, hasTrait, handMax, pieWait, takeoffRoll, dieRange, dieValues, boatsPlane, boardItems, windMax,
    start, resolve, answerSplit, applyRoll, applyMove, debugCmd: synced(debugCmd), DBG_FX, colorOf: (t) => DBG_COLORS[String(t || '').toLowerCase()] || null,
  };
});
