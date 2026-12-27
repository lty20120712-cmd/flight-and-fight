// 联机的房间（局域网、互联网都用它）：服务器只管“谁在房间里”和转发消息，对局本身在房主的浏览器里跑。
// 每个成员用一个随机 token 认人；用 SSE（/api/rooms/events）收消息，用 POST 发消息。
// 断线（手机锁屏、刷新页面）后拿同一个 token 重新连上，还是原来的成员。
// 开局后客人主动退出也留着座位（left），之后还能用同一个 token 回来；被房主踢掉的不行。
const crypto = require('crypto');

const MAX_MEMBERS = 4;
const MAX_BACKLOG = 8 * 1024 * 1024;   // 一个成员积压这么多没收走的消息就断开，让他重连后重新同步
const GRACE_MS = 30000;        // 房主断线这么久没回来，房间解散；开局前的客人断线这么久，移出房间

const cleanName = (v) => String(v || '').replace(/[<>&"'`]/g, '').trim().slice(0, 8);

/** digits 房间号位数；maxRooms 同时最多几个房间 */
function createRooms({ grace = GRACE_MS, digits = 4, maxRooms = Infinity } = {}) {
  const rooms = new Map();     // 房间号 -> room
  const byToken = new Map();   // token -> { room, m }
  let nextPid = 1;

  const pub = (m) => ({ pid: m.pid, name: m.name, host: m.host, online: m.online, left: m.left });
  const info = (room) => ({ t: 'room', id: room.id, started: room.started, members: room.members.map(pub) });

  function write(m, obj) {
    if (!m.res) return false;
    if (m.res.writableLength > MAX_BACKLOG) { m.res.destroy(); return false; }
    try { m.res.write(`data: ${JSON.stringify(obj)}\n\n`); return true; } catch (e) { return false; }
  }
  const tell = (room, obj) => room.members.forEach((m) => write(m, obj));
  const changed = (room) => tell(room, info(room));

  function newId() {
    for (;;) {
      const id = String(10 ** (digits - 1) + crypto.randomInt(9 * 10 ** (digits - 1)));
      if (!rooms.has(id)) return id;
    }
  }
  function newMember(room, name, host, dev) {
    // 重名的话在后面加个数字（小红 → 小红2），不然对局里分不清谁是谁
    const base = cleanName(name) || (host ? '房主' : '玩家');
    let nm = base;
    for (let k = 2; room.members.some((x) => x.name === nm); k++) nm = base + k;
    const m = { pid: 'p' + nextPid++, name: nm, host, token: crypto.randomBytes(16).toString('hex'), online: false, left: false, dev: String(dev || '').slice(0, 40), lastN: 0, res: null, offTimer: null };
    room.members.push(m);
    byToken.set(m.token, { room, m });
    return m;
  }
  function dropMember(room, m) {
    clearTimeout(m.offTimer);
    if (m.res) { try { m.res.end(); } catch (e) { /* 已经断了 */ } }
    m.res = null;
    byToken.delete(m.token);
    room.members = room.members.filter((x) => x !== m);
  }
  function close(room, why) {
    if (!rooms.has(room.id)) return;
    rooms.delete(room.id);
    tell(room, { t: 'closed', why });
    [...room.members].forEach((m) => dropMember(room, m));
  }
  const who = (token) => {
    const hit = byToken.get(String(token || ''));
    if (!hit || !rooms.has(hit.room.id)) throw new Error('不在房间里（房间可能已经解散）');
    return hit;
  };

  return {
    /** 房间列表（选择房间的界面用） */
    list() {
      return [...rooms.values()].map((r) => ({ id: r.id, host: (r.members.find((m) => m.host) || {}).name || '', n: r.members.length, max: MAX_MEMBERS, started: r.started }));
    },
    create(name, { v = '', dev = '' } = {}) {
      if (rooms.size >= maxRooms) throw new Error('房间太多了，过一会儿再试');
      const room = { id: newId(), started: false, members: [], v: String(v).slice(0, 30), kicked: new Set() };
      rooms.set(room.id, room);
      const m = newMember(room, name, true, dev);
      // 建了房却一直没连上来：过一会儿收掉
      m.offTimer = setTimeout(() => { if (!m.online) close(room, 'host'); }, grace);
      return { id: room.id, token: m.token, pid: m.pid };
    },
    join(id, name, { v = '', dev = '' } = {}) {
      const room = rooms.get(String(id || ''));
      if (!room) throw new Error('没有这个房间');
      if (room.v !== String(v).slice(0, 30)) throw new Error(`版本不同：房间是 ${room.v || '旧版'}，你是 ${String(v).slice(0, 30) || '旧版'}。请刷新网页或更新游戏`);
      if (dev && room.kicked.has(String(dev).slice(0, 40))) throw new Error('你被房主移出了这个房间');
      if (room.started) throw new Error('这个房间已经开始游戏了');
      if (room.members.length >= MAX_MEMBERS) throw new Error('房间满了（最多 4 人）');
      const m = newMember(room, name, false, dev);
      m.offTimer = setTimeout(() => { if (!m.online && rooms.has(room.id) && !room.started) { dropMember(room, m); changed(room); } }, grace);
      changed(room);
      return { id: room.id, token: m.token, pid: m.pid };
    },
    /** 刷新页面后用存下的 token 看看还在不在房间里 */
    check(token) {
      const { room, m } = who(token);
      return { id: room.id, pid: m.pid, host: m.host, started: room.started, name: m.name, left: m.left };
    },
    /** 收消息的长连接。同一个 token 再连一次，旧连接作废 */
    connect(token, res) {
      const { room, m } = who(token);
      if (m.res && m.res !== res) { try { m.res.end(); } catch (e) { /* 已经断了 */ } }
      m.res = res;
      m.online = true;
      m.left = false;
      clearTimeout(m.offTimer);
      write(m, { t: 'hello', pid: m.pid, host: m.host, n: m.lastN });
      changed(room);
      const ping = setInterval(() => { try { res.write(': ping\n\n'); } catch (e) { /* 断了会走 close */ } }, 15000);
      res.on('close', () => {
        clearInterval(ping);
        if (m.res !== res) return;    // 已经换成新连接了
        m.res = null;
        m.online = false;
        if (!rooms.has(room.id)) return;
        changed(room);
        m.offTimer = setTimeout(() => {
          if (m.online || !rooms.has(room.id)) return;
          if (m.host) close(room, 'host');
          else if (!room.started) { dropMember(room, m); changed(room); }
          // 开局后的客人：留着座位，由房主那边决定电脑代打；回来还能接着玩
        }, grace);
      });
    },
    /**
     * 转发：客人只能发给房主；房主发给某个成员（pid）或全部客人（'all'）。
     * n 是这个成员发消息的序号：网络不好时客户端会重发，已经转过的不再转
     */
    send(token, to, msgs, n) {
      const { room, m } = who(token);
      if (Number.isInteger(n)) { if (n <= m.lastN) return { sent: 0, dup: true }; m.lastN = n; }
      const list = Array.isArray(msgs) ? msgs : [msgs];
      let targets;
      if (!m.host) targets = room.members.filter((x) => x.host);
      else if (to === 'all') targets = room.members.filter((x) => !x.host);
      else targets = room.members.filter((x) => x.pid === to);
      for (const x of targets) for (const msg of list) write(x, { t: 'msg', from: m.pid, m: msg });
      return { sent: targets.length };
    },
    /** 房主点了开始：之后不能再加入 */
    start(token) {
      const { room, m } = who(token);
      if (!m.host) throw new Error('只有房主能开始游戏');
      room.started = true;
      changed(room);
      return { ok: true };
    },
    /** 房主踢人：座位和 token 都作废，同一个浏览器不能再加入这个房间 */
    kick(token, pid) {
      const { room, m } = who(token);
      if (!m.host) throw new Error('只有房主能踢人');
      const t = room.members.find((x) => x.pid === pid && !x.host);
      if (!t) throw new Error('这个人不在房间里');
      if (t.dev) room.kicked.add(t.dev);
      write(t, { t: 'kicked' });
      dropMember(room, t);
      tell(room, { t: 'left', pid: t.pid });
      changed(room);
      return { ok: true };
    },
    /** 退出房间：房主退出就解散；客人开局后退出留着座位，还能回来 */
    leave(token) {
      const hit = byToken.get(String(token || ''));
      if (!hit) return { ok: true };
      const { room, m } = hit;
      if (m.host) close(room, 'host');
      else if (room.started) {
        m.left = true;
        m.online = false;
        const res = m.res;
        m.res = null;
        if (res) { try { res.end(); } catch (e) { /* 已经断了 */ } }
        tell(room, { t: 'left', pid: m.pid });
        changed(room);
      } else { dropMember(room, m); tell(room, { t: 'left', pid: m.pid }); changed(room); }
      return { ok: true };
    },
    _rooms: rooms,
  };
}

module.exports = { createRooms, MAX_MEMBERS, GRACE_MS };
