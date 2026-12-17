import test from 'node:test';
import assert from 'node:assert/strict';
import { WebSocket } from 'ws';
import { createApp } from '../server.mjs';

class Client {
  constructor(socket) {
    this.socket = socket;
    this.messages = [];
    this.waiters = [];
    socket.on('message', raw => {
      const message = JSON.parse(raw.toString());
      const index = this.waiters.findIndex(waiter => waiter.predicate(message));
      if (index >= 0) {
        const [waiter] = this.waiters.splice(index, 1);
        clearTimeout(waiter.timer);
        waiter.resolve(message);
      } else this.messages.push(message);
    });
  }
  send(type, value = {}) { this.socket.send(JSON.stringify({ type, ...value })); }
  wait(predicate, timeout = 4000) {
    const index = this.messages.findIndex(predicate);
    if (index >= 0) return Promise.resolve(this.messages.splice(index, 1)[0]);
    return new Promise((resolve, reject) => {
      const waiter = { predicate, resolve, timer: null };
      waiter.timer = setTimeout(() => {
        this.waiters = this.waiters.filter(candidate => candidate !== waiter);
        reject(new Error('Timed out waiting for a socket message.'));
      }, timeout);
      this.waiters.push(waiter);
    });
  }
  async close() {
    if (this.socket.readyState === WebSocket.CLOSED) return;
    await new Promise(resolve => { this.socket.once('close', resolve); this.socket.close(); });
  }
}

async function connect(url, name, token) {
  const socket = new WebSocket(url);
  const client = new Client(socket);
  await new Promise((resolve, reject) => { socket.once('open', resolve); socket.once('error', reject); });
  client.send('hello', { name, token });
  client.welcome = await client.wait(message => message.type === 'welcome');
  return client;
}

test('serves the real app and enforces multiplayer capacity, authority, privacy and reconnection', async t => {
  const app = createApp({ botDelayMs: 10_000, autoNextMs: 120_000 });
  const address = await app.listen(0, '127.0.0.1');
  const base = `http://127.0.0.1:${address.port}`;
  const url = `ws://127.0.0.1:${address.port}`;
  const clients = [];
  t.after(async () => { for (const client of clients) await client.close(); await app.close(); });
  const response = await fetch(base);
  assert.equal(response.status, 200);
  assert.match(await response.text(), /Pixel Poker Club/);
  assert.equal((await fetch(`${base}/app.mjs`)).status, 200);
  assert.equal((await fetch(`${base}/health`)).status, 200);
  assert.equal((await fetch(`${base}/server.mjs`)).status, 404);
  const host = await connect(url, 'Host');
  const friend = await connect(url, 'Friend');
  const extra = await connect(url, 'Extra');
  clients.push(host, friend, extra);
  host.send('create');
  const created = await host.wait(message => message.type === 'state');
  const code = created.room.code;
  assert.match(code, /^[A-Z0-9]{6}$/);
  friend.send('join', { code });
  await friend.wait(message => message.type === 'state' && message.table.players.length === 2);
  friend.send('start');
  assert.match((await friend.wait(message => message.type === 'error')).message, /房主/);
  host.send('addBots', { count: 'fill' });
  const full = await host.wait(message => message.type === 'state' && message.table.players.length === 10);
  assert.equal(full.table.players.filter(player => player.isBot).length, 8);
  extra.send('join', { code });
  assert.match((await extra.wait(message => message.type === 'error')).message, /10 人/);
  host.send('start');
  const playing = await host.wait(message => message.type === 'state' && message.table.phase === 'preflop');
  assert.equal(playing.table.party, undefined);
  host.send('skill', { turnId: playing.table.turnId, skill: 'wild' });
  assert.match((await host.wait(message => message.type === 'error')).message, /普通桌/);
  const self = playing.table.players.find(player => player.id === host.welcome.playerId);
  assert.equal(self.cards.length, 2);
  assert.ok(self.cards.every(Number.isInteger));
  assert.ok(playing.table.players.filter(player => player.id !== self.id).every(player => player.cards.every(card => card === null)));
  assert.equal('deck' in playing.table, false);
  friend.send('action', { action: 'call', turnId: 'stale' });
  assert.match((await friend.wait(message => message.type === 'error')).message, /已更新/);
  await friend.close();
  await host.wait(message => message.type === 'state'
    && !message.table.players.find(player => player.id === friend.welcome.playerId).connected);
  const resumed = await connect(url, 'Ignored overwrite', friend.welcome.token);
  clients.push(resumed);
  assert.equal(resumed.welcome.playerId, friend.welcome.playerId);
  assert.equal(resumed.welcome.profile.name, 'Friend');
  const restored = await resumed.wait(message => message.type === 'state');
  assert.equal(restored.room.code, code);
  assert.equal(restored.table.players.length, 10);
  assert.equal(restored.table.players.find(player => player.id === friend.welcome.playerId).connected, true);
  resumed.send('chat', { text: '<img src=x onerror=alert(1)>' });
  const chat = await host.wait(message => message.type === 'state' && message.room.messages.length === 1);
  assert.equal(chat.room.messages[0].text, '<img src=x onerror=alert(1)>');
  extra.send('create', { practice: true });
  const practice = await extra.wait(message => message.type === 'state' && message.room.practice);
  assert.equal(practice.table.players.length, 5);
  assert.notEqual(practice.room.code, code);
});

test('ten independent human connections see only their own cards and complete the same hand', async t => {
  const app = createApp({ autoNextMs: 120_000 });
  const address = await app.listen(0, '127.0.0.1');
  const clients = [];
  t.after(async () => { for (const client of clients) await client.close(); await app.close(); });
  const url = `ws://127.0.0.1:${address.port}`;
  const host = await connect(url, 'Human 0');
  clients.push(host);
  host.send('create');
  const created = await host.wait(message => message.type === 'state');
  for (let index = 1; index < 10; index++) {
    const client = await connect(url, `Human ${index}`);
    clients.push(client);
    client.send('join', { code: created.room.code });
    await client.wait(message => message.type === 'state' && message.table.players.length === index + 1);
  }
  host.send('start');
  const snapshots = await Promise.all(clients.map(client => client.wait(message =>
    message.type === 'state' && message.table.handNo === 1)));
  const ownCards = [];
  for (let index = 0; index < clients.length; index++) {
    const snapshot = snapshots[index];
    assert.equal(snapshot.table.players.length, 10);
    assert.equal(snapshot.table.players.some(player => player.isBot), false);
    const self = snapshot.table.players.find(player => player.id === clients[index].welcome.playerId);
    ownCards.push(...self.cards);
    assert.ok(self.cards.every(Number.isInteger));
    assert.ok(snapshot.table.players.filter(player => player.id !== self.id)
      .every(player => player.cards.length === 2 && player.cards.every(card => card === null)));
  }
  assert.equal(new Set(ownCards).size, 20);
  let latest = snapshots[0];
  for (let index = 0; index < 9; index++) {
    const turn = latest.table.turnId;
    const actor = clients.find(client => client.welcome.playerId === latest.table.toAct);
    actor.send('action', { action: 'fold', turnId: turn });
    latest = await host.wait(message => message.type === 'state' && message.table.handNo === 1 && message.table.turnId !== turn);
  }
  assert.equal(latest.table.phase, 'showdown');
  assert.equal(latest.table.result.winners.length, 1);
  assert.equal(latest.table.players.reduce((sum, player) => sum + player.chips, 0), 10_000);
});
