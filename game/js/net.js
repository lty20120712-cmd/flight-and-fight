// 联机：和 serve.js 的房间接口打交道（建房、加入、收发消息）。对局逻辑在 ui.js。
// 两种联机：局域网（lan，房间在这台服务器上）和互联网（net，房间在网站上；电脑版由本机的 serve.js 转过去）。
// 收消息用 EventSource，发消息用 POST；发出去的消息排队、按顺序一批批发，网络断了会重发，不会乱序也不会重复。
(function () {
  const HEAD = { 'Content-Type': 'application/json', 'x-fxq': '1' };
  const SESSION_KEY = 'fxq.net', ROOMS_KEY = 'fxq.rooms', DEV_KEY = 'fxq.device';
  let base = 'api/';
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  /** 服务器明确说这个座位没有了（和网络不好区分开） */
  const isGone = (e) => /不在房间里/.test(e && e.message);

  async function req(url, opt) {
    const r = await fetch(url, opt);
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { const e = new Error(j.error || `HTTP ${r.status}`); e.status = r.status; throw e; }
    return j;
  }
  const post = (path, body) => req(base + path, { method: 'POST', headers: HEAD, body: JSON.stringify(body || {}) });
  /** 这个浏览器的随机编号：只用来让被踢的人不能马上再进同一个房间 */
  function device() {
    try {
      let d = localStorage.getItem(DEV_KEY);
      if (!d) { d = [...crypto.getRandomValues(new Uint8Array(12))].map((x) => x.toString(16).padStart(2, '0')).join(''); localStorage.setItem(DEV_KEY, d); }
      return d;
    } catch (e) { return ''; }
  }
  /** 对方发来的内容会显示在页面上：去掉能拼出网页标签的符号（互联网上的房间，对方不一定是熟人） */
  function scrub(v, k) {
    if (typeof v === 'string') return k === 'text' ? v : v.replace(/[<>"`]/g, '');   // text 是聊天，显示时会转义
    if (Array.isArray(v)) return v.map((x) => scrub(x));
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).filter(([key]) => key !== '__proto__').map(([key, x]) => [key.replace(/[<>"`]/g, ''), scrub(x, key)]));
    return v;
  }
  const me = () => ({ v: window.FXQ.Engine.VERSION, dev: device() });

  let token = null;
  let es = null;
  let handlers = {};
  const queue = [];
  let sending = false;
  let sendNo = 0;

  async function pump() {
    if (sending) return;
    sending = true;
    while (queue.length && token) {
      const t = token, to = queue[0].to;
      const msgs = [];
      while (queue.length && queue[0].to === to && msgs.length < 40) msgs.push(queue.shift().msg);
      const n = ++sendNo;
      for (let k = 0; token === t; k++) {
        try { await post('rooms/send', { token: t, to, msgs, n }); break; } catch (e) {
          if (handlers.error) handlers.error(e);
          if (e.status && e.status < 500 && e.status !== 429) break;   // 服务器不收：重发也没用
          await wait(Math.min(500 * 2 ** k, 4000));
        }
      }
    }
    sending = false;
  }
  /** 开消息流。浏览器只在连接中途断开时自动重连，服务器报错时要自己重开 */
  function open(t) {
    if (es) { es.onmessage = es.onerror = es.onopen = null; es.close(); }
    es = new EventSource(base + 'rooms/events?token=' + encodeURIComponent(t));
    es.onopen = () => handlers.status && handlers.status(true);
    es.onerror = async () => {
      if (handlers.status) handlers.status(false);
      if (!es || es.readyState !== EventSource.CLOSED || token !== t) return;
      try { await NET.check(t); } catch (e) {
        if (isGone(e)) { if (token === t) end('gone'); return; }
      }
      await wait(2000);
      if (token === t && es && es.readyState === EventSource.CLOSED) open(t);
    };
    es.onmessage = (e) => {
      let d;
      try { d = JSON.parse(e.data); } catch (err) { return; }
      if (d.t === 'msg') handlers.msg && handlers.msg(d.from, scrub(d.m));
      else if (d.t === 'room') handlers.room && handlers.room(d);
      else if (d.t === 'hello') { sendNo = Math.max(sendNo, d.n || 0); if (handlers.hello) handlers.hello(d); }
      else if (d.t === 'left') handlers.left && handlers.left(d.pid);
      else if (d.t === 'closed') end(d.why);
      else if (d.t === 'kicked') end('kicked');
    };
  }
  /** 房间没了，或者被踢了 */
  function end(why) {
    const h = handlers, t = token;
    NET.disconnect();
    NET.forget();
    NET.dropSaved(t);
    if (h.closed) h.closed(why);
  }

  const NET = {
    isGone,
    /** 接下来用哪种联机：'lan' / 'net'；site：页面本身就在网站上，不用转 */
    use(kind, site) { base = kind === 'net' && !site ? 'api/online/' : 'api/'; },
    /** 提供这个页面的服务器：null 表示不能联机（直接双击 index.html、静态网站） */
    async info() { try { return await req('api/net/info', { cache: 'no-store' }); } catch (e) { return null; } },
    /** 当前这种联机的房间服务器（互联网联机时是网站） */
    server: () => req(base + 'net/info', { cache: 'no-store' }),
    async rooms() { return (await req(base + 'rooms', { cache: 'no-store' })).rooms; },
    create: (name) => post('rooms/create', { name, ...me() }),
    join: (id, name) => post('rooms/join', { id, name, ...me() }),
    check: (t) => post('rooms/check', { token: t }),
    start: () => post('rooms/start', { token }),
    kick: (pid) => post('rooms/kick', { token, pid }),

    /** 连上房间：h = { hello, room, msg(from, m), closed(why), left(pid), status(online), error(e) } */
    connect(t, h) {
      NET.disconnect();
      token = t;
      handlers = h || {};
      sendNo = Date.now();   // 刷新页面后序号也要比以前大
      open(t);
    },
    /** 发消息：客人只能发给房主（to 填 'host'）；房主发给某个 pid 或 'all' */
    send(to, msg) {
      if (!token) return;
      // 马上拍一份快照：对局状态之后还会变，不能等真正发出去时再读
      queue.push({ to, msg: JSON.parse(JSON.stringify(msg)) });
      pump();
    },
    disconnect() {
      if (es) { es.onmessage = es.onerror = es.onopen = null; es.close(); }
      es = null;
      token = null;
      handlers = {};
      queue.length = 0;
    },
    /** 退出房间（房主退出就解散；客人开局后退出还能回来） */
    async leave() {
      const t = token;
      NET.disconnect();
      NET.forget();
      if (t) { try { await post('rooms/leave', { token: t }); } catch (e) { /* 服务器已经关了也没关系 */ } }
    },
    leaveToken: (t) => post('rooms/leave', { token: t }).catch(() => {}),
    /** 记住这个标签页在哪个房间：刷新页面后能接着玩 */
    remember(s) { try { sessionStorage.setItem(SESSION_KEY, JSON.stringify(s)); } catch (e) { /* 不能存就算了 */ } },
    recall() { try { return JSON.parse(sessionStorage.getItem(SESSION_KEY) || 'null'); } catch (e) { return null; } },
    forget() { try { sessionStorage.removeItem(SESSION_KEY); } catch (e) { /* 同上 */ } },
    /** 做客人时进过的房间（最近 5 个）：退出、关掉网页后还能回去 */
    saved() { try { const l = JSON.parse(localStorage.getItem(ROOMS_KEY) || '[]'); return Array.isArray(l) ? l : []; } catch (e) { return []; } },
    save(r) { try { localStorage.setItem(ROOMS_KEY, JSON.stringify([r, ...NET.saved().filter((x) => x.token !== r.token)].slice(0, 5))); } catch (e) { /* 存不了 */ } },
    dropSaved(t) { try { localStorage.setItem(ROOMS_KEY, JSON.stringify(NET.saved().filter((x) => x.token !== t))); } catch (e) { /* 存不了 */ } },
    get connected() { return !!token; },
  };
  window.FXQ = window.FXQ || {};
  window.FXQ.NET = NET;
})();
