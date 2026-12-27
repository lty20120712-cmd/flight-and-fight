// 局域网联机：和 serve.js 的房间接口打交道（建房、加入、收发消息）。对局逻辑在 ui.js。
// 收消息用 EventSource（断线会自动重连），发消息用 POST；发出去的消息排队、按顺序一批批发，不会乱序。
(function () {
  const HEAD = { 'Content-Type': 'application/json', 'x-fxq': '1' };
  const SESSION_KEY = 'fxq.net';

  async function post(url, body) {
    const r = await fetch(url, { method: 'POST', headers: HEAD, body: JSON.stringify(body || {}) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || `HTTP ${r.status}`);
    return j;
  }

  let token = null;
  let es = null;
  let handlers = {};
  const queue = [];
  let sending = false;

  async function pump() {
    if (sending) return;
    sending = true;
    while (queue.length && token) {
      const to = queue[0].to;
      const msgs = [];
      while (queue.length && queue[0].to === to && msgs.length < 40) msgs.push(queue.shift().msg);
      try { await post('api/rooms/send', { token, to, msgs }); } catch (e) { if (handlers.error) handlers.error(e); }
    }
    sending = false;
  }

  const NET = {
    /** 能不能联机：页面是 serve.js 提供的才行（直接双击 index.html、静态网站上都不行） */
    async info() {
      try {
        const r = await fetch('api/net/info', { cache: 'no-store' });
        return r.ok ? await r.json() : null;
      } catch (e) { return null; }
    },
    async rooms() { const r = await fetch('api/rooms', { cache: 'no-store' }); const j = await r.json(); if (!r.ok) throw new Error(j.error); return j.rooms; },
    create: (name) => post('api/rooms/create', { name }),
    join: (id, name) => post('api/rooms/join', { id, name }),
    check: (t) => post('api/rooms/check', { token: t }),
    start: () => post('api/rooms/start', { token }),

    /** 连上房间：h = { hello, room, msg(from, m), closed(why), left(pid), status(online), error(e) } */
    connect(t, h) {
      NET.disconnect();
      token = t;
      handlers = h || {};
      es = new EventSource('api/rooms/events?token=' + encodeURIComponent(t));
      es.onopen = () => handlers.status && handlers.status(true);
      es.onerror = () => {
        if (handlers.status) handlers.status(false);
        // 房间已经没了（服务器回 400）：EventSource 会停止重连，这里核对一次
        if (es && es.readyState === EventSource.CLOSED && token === t) {
          NET.check(t).catch(() => { if (token === t && handlers.closed) handlers.closed('gone'); });
        }
      };
      es.onmessage = (e) => {
        let d;
        try { d = JSON.parse(e.data); } catch (err) { return; }
        if (d.t === 'msg') handlers.msg && handlers.msg(d.from, d.m);
        else if (d.t === 'room') handlers.room && handlers.room(d);
        else if (d.t === 'hello') handlers.hello && handlers.hello(d);
        else if (d.t === 'left') handlers.left && handlers.left(d.pid);
        else if (d.t === 'closed') { const h2 = handlers; NET.disconnect(); NET.forget(); if (h2.closed) h2.closed(d.why); }
      };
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
    /** 退出房间（房主退出就解散） */
    async leave() {
      const t = token;
      NET.disconnect();
      NET.forget();
      if (t) { try { await post('api/rooms/leave', { token: t }); } catch (e) { /* 服务器已经关了也没关系 */ } }
    },
    leaveToken: (t) => post('api/rooms/leave', { token: t }).catch(() => {}),
    /** 记住这个标签页在哪个房间：刷新页面后能接着玩 */
    remember(s) { try { sessionStorage.setItem(SESSION_KEY, JSON.stringify(s)); } catch (e) { /* 不能存就算了 */ } },
    recall() { try { return JSON.parse(sessionStorage.getItem(SESSION_KEY) || 'null'); } catch (e) { return null; } },
    forget() { try { sessionStorage.removeItem(SESSION_KEY); } catch (e) { /* 同上 */ } },
    get connected() { return !!token; },
  };
  window.FXQ = window.FXQ || {};
  window.FXQ.NET = NET;
})();
