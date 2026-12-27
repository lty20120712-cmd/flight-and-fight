// 局域网联机的房间：服务器只管“谁在房间里”和转发消息，对局本身在房主的浏览器里跑。
// 每个成员用一个随机 token 认人；用 SSE（/api/rooms/events）收消息，用 POST 发消息。
// 断线（手机锁屏、刷新页面）后拿同一个 token 重新连上，还是原来的成员。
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

  const pub = (m) => ({ pid: m.pid, name: m.name, host: m.host, online: m.online });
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
  function newMember(room, name, host) {
    // 重名的话在后面加个数字（小红 → 小红2），不然对局里分不清谁是谁
    const base = cleanName(name) || (host ? '房主' : '玩家');
    let nm = base;
    for (let k = 2; room.members.some((x) => x.name === nm); k++) nm = base + k;
    const m = { pid: 'p' + nextPid++, name: nm, host, token: crypto.randomBytes(16).toString('hex'), online: false, res: null, offTimer: null };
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
    create(name) {
      if (rooms.size >= maxRooms) throw new Error('房间太多了，过一会儿再试');
      const room = { id: newId(), started: false, members: [] };
      rooms.set(room.id, room);
      const m = newMember(room, name, true);
      // 建了房却一直没连上来：过一会儿收掉
      m.offTimer = setTimeout(() => { if (!m.online) close(room, 'host'); }, grace);
      return { id: room.id, token: m.token, pid: m.pid };
    },
    join(id, name) {
      const room = rooms.get(String(id || ''));
      if (!room) throw new Error('没有这个房间');
      if (room.started) throw new Error('这个房间已经开始游戏了');
      if (room.members.length >= MAX_MEMBERS) throw new Error('房间满了（最多 4 人）');
      const m = newMember(room, name, false);
      m.offTimer = setTimeout(() => { if (!m.online && rooms.has(room.id) && !room.started) { dropMember(room, m); changed(room); } }, grace);
      changed(room);
      return { id: room.id, token: m.token, pid: m.pid };
    },
    /** 刷新页面后用存下的 token 看看还在不在房间里 */
    check(token) {
      const { room, m } = who(token);
      return { id: room.id, pid: m.pid, host: m.host, started: room.started, name: m.name };
    },
    /** 收消息的长连接。同一个 token 再连一次，旧连接作废 */
    connect(token, res) {
      const { room, m } = who(token);
      if (m.res && m.res !== res) { try { m.res.end(); } catch (e) { /* 已经断了 */ } }
      m.res = res;
      m.online = true;
      clearTimeout(m.offTimer);
      write(m, { t: 'hello', pid: m.pid, host: m.host });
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
    /** 转发：客人只能发给房主；房主发给某个成员（pid）或全部客人（'all'） */
    send(token, to, msgs) {
      const { room, m } = who(token);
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
    /** 退出房间：房主退出就解散 */
    leave(token) {
      const hit = byToken.get(String(token || ''));
      if (!hit) return { ok: true };
      const { room, m } = hit;
      if (m.host) close(room, 'host');
      else { dropMember(room, m); tell(room, { t: 'left', pid: m.pid }); changed(room); }
      return { ok: true };
    },
    _rooms: rooms,
  };
}

module.exports = { createRooms, MAX_MEMBERS, GRACE_MS };
