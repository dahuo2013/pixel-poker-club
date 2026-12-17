import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';
import { randomBytes, randomInt, randomUUID } from 'node:crypto';
import { networkInterfaces } from 'node:os';
import { WebSocketServer, WebSocket } from 'ws';
import { PokerTable } from './lib/table.mjs';
import { PartyTable } from './lib/party-table.mjs';
import { CareerTable } from './lib/career-table.mjs';
import { roleOf, EVENTS } from './public/careers.mjs';
import { botProfile, chooseBotAction, tryBotSkill, tryCareer } from './lib/bots.mjs';
import { sanitizeAvatar, sanitizeName } from './public/shared.mjs';

const PUBLIC = path.resolve(fileURLToPath(new URL('./public/', import.meta.url)));
const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon' };
const EMOTES = new Set(['👏', '😮', '😎', '❤️', '🤔', '☕']);

export function createApp({
  actionMs = 20_000,
  botDelayMs = 850,
  autoNextMs = 10_000,
  roomExpiryMs = 30 * 60_000,
} = {}) {
  const rooms = new Map();
  const sessions = new Map();
  const httpServer = http.createServer(async (request, response) => {
    const headers = {
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'same-origin',
      'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; font-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'",
      'Cache-Control': 'no-cache',
    };
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      response.writeHead(405, headers).end();
      return;
    }
    try {
      const pathname = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
      if (pathname === '/health') {
        response.writeHead(200, { ...headers, 'Content-Type': 'application/json' })
          .end(JSON.stringify({ ok: true, name: 'pixel-poker-club' }));
        return;
      }
      const relative = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
      const filename = path.resolve(PUBLIC, relative);
      if (!filename.startsWith(PUBLIC + path.sep) || relative.includes('\0')) {
        response.writeHead(403, headers).end('Forbidden');
        return;
      }
      const body = await readFile(filename);
      response.writeHead(200, { ...headers, 'Content-Type': MIME[path.extname(filename)] || 'application/octet-stream' });
      response.end(request.method === 'HEAD' ? undefined : body);
    } catch (error) {
      response.writeHead(error instanceof URIError ? 400 : 404, headers).end('Not found');
    }
  });
  const wss = new WebSocketServer({
    server: httpServer,
    maxPayload: 16 * 1024,
    verifyClient: ({ origin, req }) => {
      if (!origin) return true;
      try { return new URL(origin).host === req.headers.host; } catch { return false; }
    },
  });

  function send(socket, value) {
    if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(value));
  }

  function connectedHumans(room) {
    return room.table.players.filter(player => !player.isBot && player.connected && !player.departed);
  }

  function transferHost(room) {
    if (!connectedHumans(room).some(player => player.id === room.hostId)) {
      room.hostId = connectedHumans(room)[0]?.id || room.hostId;
    }
  }

  function clearRoomTimers(room) {
    clearTimeout(room.turnTimer);
    clearTimeout(room.nextTimer);
    room.turnTimer = null;
    room.nextTimer = null;
    room.turnKey = null;
    room.deadline = null;
    room.nextAt = null;
  }

  function startNext(room) {
    if (room.table.question || room.table.complete || room.table.active) throw new Error('本手尚未结束或本场已结算。');
    clearTimeout(room.nextTimer);
    room.nextTimer = null;
    room.nextAt = null;
    for (const player of room.table.players) {
      if (player.isBot && player.chips === 0) room.table.rebuy(player.id);
    }
    room.table.startHand();
  }

  function schedule(room) {
    const table = room.table;
    if (table instanceof CareerTable) {
      table.answerBots();
      if (table.complete) return clearRoomTimers(room);
      const q = table.question;
      if (q) {
        const key = `choice:${q.key}`;
        if (room.turnKey === key) return;
        clearRoomTimers(room);
        room.turnKey = key;
        room.deadline = Date.now() + q.seconds * 1000;
        room.turnTimer = setTimeout(() => {
          if (table.question !== q) return;
          table.resolveQuestion();
          broadcast(room);
        }, q.seconds * 1000);
        room.turnTimer.unref();
        return;
      }
    }
    if (table.active && table.toAct) {
      clearTimeout(room.nextTimer);
      room.nextTimer = null;
      room.nextAt = null;
      if (room.turnKey === table.turnId) return;
      clearTimeout(room.turnTimer);
      room.turnKey = table.turnId;
      const player = table.players.find(candidate => candidate.id === table.toAct);
      const delay = player.isBot ? botDelayMs + randomInt(Math.max(1, Math.floor(botDelayMs * 0.5))) : room.actionMs;
      room.deadline = Date.now() + delay;
      const expectedTurn = table.turnId;
      room.turnTimer = setTimeout(() => {
        if (table.turnId !== expectedTurn) return;
        try {
          if (player.isBot && table instanceof CareerTable) {
            tryCareer(table, player);
            if (table.turnId !== expectedTurn) return broadcast(room);
          }
          if (player.isBot && table instanceof PartyTable) {
            tryBotSkill(table, player);
            if (table.turnId !== expectedTurn) return broadcast(room);
          }
          const decision = player.isBot ? chooseBotAction(table)
            : { action: table.legalActions(player.id).canCheck ? 'check' : 'fold' };
          if (!player.isBot) table.record(`${player.name} 行动超时`, 'timeout');
          table.act(player.id, decision.action, decision.amount);
          broadcast(room);
        } catch (error) {
          console.error('Turn processing failed:', error);
          clearRoomTimers(room);
          for (const session of sessions.values()) {
            if (session.roomCode === room.code) send(session.ws, { type: 'error', message: '牌局处理遇到问题，请重新创建房间。' });
          }
        }
      }, delay);
      room.turnTimer.unref();
      return;
    }
    clearTimeout(room.turnTimer);
    room.turnTimer = null;
    room.turnKey = null;
    room.deadline = null;
    if (table.phase === 'showdown' && connectedHumans(room).length
      && table.players.filter(player => !player.departed && (player.connected || player.isBot) && (player.chips > 0 || player.isBot)).length >= 2) {
      if (!room.nextTimer) {
        room.nextAt = Date.now() + autoNextMs;
        room.nextTimer = setTimeout(() => {
          room.nextTimer = null;
          room.nextAt = null;
          try { startNext(room); } catch { /* Players may leave before the next deal. */ }
          broadcast(room);
        }, autoNextMs);
        room.nextTimer.unref();
      }
    } else {
      clearTimeout(room.nextTimer);
      room.nextTimer = null;
      room.nextAt = null;
    }
  }

  function sendState(session, room) {
    send(session.ws, {
      type: 'state', playerId: session.id,
      room: {
        code: room.code, hostId: room.hostId, practice: room.practice,
        messages: room.messages, actionMs: room.actionMs,
      },
      table: room.table.viewFor(session.id),
      actionDeadline: room.deadline,
      nextHandAt: room.nextAt,
      serverTime: Date.now(),
    });
  }

  function broadcast(room) {
    room.lastActivity = Date.now();
    transferHost(room);
    schedule(room);
    for (const session of sessions.values()) {
      if (session.roomCode === room.code) sendState(session, room);
    }
  }

  function leave(session) {
    const room = rooms.get(session.roomCode);
    session.roomCode = null;
    if (room) {
      room.table.leave(session.id);
      broadcast(room);
    }
  }

  function addBots(room, count) {
    for (let index = 0; index < count; index++) {
      const usedNames = new Set(room.table.players.map(player => player.name));
      const style = Array.from({ length: 9 }, (_, item) => botProfile(item))
        .find(profile => !usedNames.has(profile.name)) || botProfile(index);
      room.table.addPlayer({ id: `bot-${randomUUID()}`, ...style, isBot: true });
    }
  }

  function requireHost(session, room) {
    if (room.hostId !== session.id) throw new Error('只有房主可以执行这个操作。');
  }

  function onMessage(socket, message) {
    if (message.type === 'hello') {
      if (socket.session) throw new Error('连接已经就绪。');
      let session = typeof message.token === 'string' ? sessions.get(message.token) : null;
      if (!session) {
        const token = randomBytes(24).toString('base64url');
        session = {
          id: randomUUID(), token, roomCode: null, ws: null, lastSeen: Date.now(),
          name: sanitizeName(message.name), avatar: sanitizeAvatar(message.avatar),
        };
        sessions.set(token, session);
      }
      const previousSocket = session.ws;
      session.ws = socket;
      socket.session = session;
      clearTimeout(socket.helloTimer);
      previousSocket?.close(4001, 'Connected in another tab');
      let room = rooms.get(session.roomCode);
      let player = room?.table.players.find(candidate => candidate.id === session.id && !candidate.departed);
      if (!player) {
        session.roomCode = null;
        room = null;
      } else {
        player.connected = true;
      }
      send(socket, { type: 'welcome', token: session.token, playerId: session.id, partyEnabled: true, careerEnabled: true,
        profile: { name: session.name, avatar: session.avatar }, roomCode: session.roomCode });
      if (room) broadcast(room);
      return;
    }
    const session = socket.session;
    if (!session || session.ws !== socket) throw new Error('连接尚未就绪，请稍等。');
    session.lastSeen = Date.now();
    if (message.type === 'profile') {
      session.name = sanitizeName(message.name);
      session.avatar = sanitizeAvatar(message.avatar);
      const room = rooms.get(session.roomCode);
      const player = room?.table.players.find(candidate => candidate.id === session.id);
      if (player) {
        player.name = session.name;
        player.avatar = session.avatar;
        broadcast(room);
      }
      send(socket, { type: 'profile', profile: { name: session.name, avatar: session.avatar } });
      return;
    }
    if (message.type === 'create') {
      if (rooms.size >= 100) throw new Error('当前房间较多，请稍后再试。');
      if (session.roomCode) leave(session);
      const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
      let code;
      do { code = Array.from({ length: 6 }, () => alphabet[randomInt(alphabet.length)]).join(''); } while (rooms.has(code));
      const party = message.mode === 'party';
      const career = message.mode === 'career';
      const preview = message.practice && typeof message.preview === 'string'
        && (message.preview === 'power' || Object.hasOwn(EVENTS, message.preview)) ? message.preview : null;
      const room = {
        code, table: career ? new CareerTable({ preview }) : party ? new PartyTable() : new PokerTable(),
        hostId: session.id, practice: Boolean(message.practice), actionMs: party || career ? actionMs * 2 : actionMs,
        messages: [], lastActivity: Date.now(), turnTimer: null, nextTimer: null,
        turnKey: null, deadline: null, nextAt: null,
      };
      room.table.addPlayer({ id: session.id, name: session.name, avatar: session.avatar, role: message.role });
      rooms.set(code, room);
      session.roomCode = code;
      if (room.practice) {
        addBots(room, 4);
        room.table.startHand();
      }
      broadcast(room);
      return;
    }
    if (message.type === 'join') {
      const code = typeof message.code === 'string' ? message.code.trim().toUpperCase() : '';
      const room = rooms.get(code);
      if (!room) throw new Error('没有找到这个房间，请检查房间码。');
      if (session.roomCode === code) { sendState(session, room); return; }
      if (room.table instanceof CareerTable && (room.table.handNo || room.table.question)) throw new Error('职业局已锁定座位，请下一场再加入。');
      if (room.table.players.length >= 10) throw new Error('这张牌桌已经坐满 10 人了。');
      const existing = room.table.players.find(player => player.id === session.id);
      if (existing?.departed && room.table.active) throw new Error('你刚刚离席，请等这一手结束后再加入。');
      if (session.roomCode) leave(session);
      if (existing) room.table.players = room.table.players.filter(player => player.id !== session.id);
      room.table.addPlayer({ id: session.id, name: session.name, avatar: session.avatar });
      session.roomCode = code;
      broadcast(room);
      return;
    }
    if (message.type === 'leave') {
      leave(session);
      send(socket, { type: 'left' });
      return;
    }
    const room = rooms.get(session.roomCode);
    if (!room) throw new Error('请先创建或加入一个房间。');
    const player = room.table.players.find(candidate => candidate.id === session.id && !candidate.departed);
    if (!player) throw new Error('你已经不在这个房间里了。');
    if (message.type === 'start') {
      requireHost(session, room);
      startNext(room);
    } else if (message.type === 'addBots') {
      requireHost(session, room);
      const count = message.count === 'fill' ? 10 - room.table.players.length : 1;
      if (count < 1 || room.table.players.length + count > 10) throw new Error('最多可以坐 10 人。');
      addBots(room, count);
    } else if (message.type === 'career') {
      if (!(room.table instanceof CareerTable) || room.table.handNo || room.table.question || !roleOf(message.role)) throw new Error('当前不能更换职业。');
      player.role = message.role;
    } else if (message.type === 'choice') {
      if (!(room.table instanceof CareerTable)) throw new Error('不是职业局。');
      room.table.answer(session.id, message.key, message.index);
    } else if (message.type === 'skill') {
      if (!(room.table instanceof PartyTable || room.table instanceof CareerTable)) throw new Error('普通桌不能使用技能。');
      if (message.turnId !== room.table.turnId) throw new Error('牌局已更新，请重新选择技能。');
      room.table.useSkill(session.id, message);
    } else if (message.type === 'action') {
      if (message.turnId !== room.table.turnId) throw new Error('牌局已更新，请按当前提示操作。');
      room.table.act(session.id, message.action, message.amount);
    } else if (message.type === 'rebuy') {
      room.table.rebuy(session.id);
    } else if (message.type === 'emote') {
      if (!EMOTES.has(message.emoji)) throw new Error('暂不支持这个表情。');
      if (Date.now() - (player.lastEmoteAt || 0) < 1500) throw new Error('让表情飞一会儿。');
      player.lastEmoteAt = Date.now();
      player.reaction = { emoji: message.emoji, until: Date.now() + 4000 };
    } else if (message.type === 'chat') {
      if (Date.now() - (player.lastChatAt || 0) < 700) throw new Error('慢一点说，大家都看得到。');
      const text = typeof message.text === 'string'
        ? message.text.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 100) : '';
      if (!text) return;
      player.lastChatAt = Date.now();
      room.messages.push({ id: randomUUID(), playerId: session.id, name: player.name, text, at: Date.now() });
      room.messages = room.messages.slice(-30);
    } else {
      throw new Error('无法识别这个请求。');
    }
    broadcast(room);
  }

  wss.on('connection', socket => {
    socket.alive = true;
    socket.windowStart = Date.now();
    socket.messageCount = 0;
    socket.helloTimer = setTimeout(() => socket.close(4000, 'Handshake timeout'), 10_000);
    socket.helloTimer.unref();
    socket.on('pong', () => { socket.alive = true; });
    socket.on('error', () => {});
    socket.on('message', raw => {
      if (Date.now() - socket.windowStart > 10_000) {
        socket.windowStart = Date.now();
        socket.messageCount = 0;
      }
      if (++socket.messageCount > 70) {
        send(socket, { type: 'error', message: '操作太快啦，稍等几秒再试。' });
        return;
      }
      try {
        const message = JSON.parse(raw.toString());
        if (!message || typeof message !== 'object' || Array.isArray(message)) throw new Error('请求格式不正确。');
        onMessage(socket, message);
      } catch (error) {
        send(socket, { type: 'error', message: error instanceof SyntaxError ? '请求格式不正确。' : error.message });
      }
    });
    socket.on('close', () => {
      clearTimeout(socket.helloTimer);
      const session = socket.session;
      if (!session || session.ws !== socket) return;
      session.ws = null;
      session.lastSeen = Date.now();
      const room = rooms.get(session.roomCode);
      const player = room?.table.players.find(candidate => candidate.id === session.id);
      if (player) {
        player.connected = false;
        broadcast(room);
      }
    });
  });

  const housekeeping = setInterval(() => {
    for (const socket of wss.clients) {
      if (!socket.alive) { socket.terminate(); continue; }
      socket.alive = false;
      socket.ping();
    }
    for (const [code, room] of rooms) {
      if (!connectedHumans(room).length && Date.now() - room.lastActivity > roomExpiryMs) {
        clearRoomTimers(room);
        rooms.delete(code);
      }
    }
    for (const [token, session] of sessions) {
      if (!session.ws && Date.now() - session.lastSeen > 24 * 60 * 60_000) sessions.delete(token);
    }
  }, 30_000);
  housekeeping.unref();

  return {
    httpServer, rooms,
    async listen(port = 3100, host = '0.0.0.0') {
      await new Promise((resolve, reject) => {
        httpServer.once('error', reject);
        httpServer.listen(port, host, resolve);
      });
      return httpServer.address();
    },
    async close() {
      clearInterval(housekeeping);
      for (const room of rooms.values()) clearRoomTimers(room);
      for (const socket of wss.clients) {
        clearTimeout(socket.helloTimer);
        socket.terminate();
      }
      await new Promise(resolve => wss.close(resolve));
      await new Promise(resolve => httpServer.close(resolve));
    },
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const app = createApp({
    botDelayMs: Number(process.env.BOT_DELAY_MS) || 850,
    autoNextMs: Number(process.env.AUTO_NEXT_MS) || 10_000,
  });
  const port = Number(process.env.PORT) || 3100;
  try {
    await app.listen(port, process.env.HOST || '0.0.0.0');
    console.log(`\n  PIXEL POKER CLUB · demo 0.1\n  Local: http://localhost:${port}\n`);
    for (const addresses of Object.values(networkInterfaces())) {
      for (const address of addresses || []) {
        if (address.family === 'IPv4' && !address.internal) console.log(`  LAN:   http://${address.address}:${port}`);
      }
    }
    console.log('\n  Keep this process running. Press Ctrl+C to stop.\n');
    for (const signal of ['SIGINT', 'SIGTERM']) {
      process.once(signal, () => { app.close().then(() => process.exit(0)); });
    }
  } catch (error) {
    console.error(`Cannot start the demo: ${error.message}`);
    await app.close();
    process.exitCode = 1;
  }
}
