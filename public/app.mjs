import { DEFAULT_AVATAR, AVATAR_LIMITS, CHARACTERS, COLORS, sanitizeAvatar, sanitizeName, cardInfo, formatChips, drawHint } from './shared.mjs';
import { renderAvatar, drawSkyline } from './pixel.mjs';
import { UnifiedScene } from './unified-scene.mjs';
import { RoomScene, placeForearms, shadeSeatedFigure } from './room-scene.mjs';
import { seatLayout, boardLayout, CHARACTER_PIXEL } from './room-layout.mjs';
import { loadCharacterAtlas, characterFrame, characterPose, drawCourt } from './characters.mjs';
import { paintChips } from './chips.mjs';
import { ENERGY, SKILLS, EFFECTS, STREETS } from './skills.mjs';
import { roleOf } from './careers.mjs';
import { roster, careerHud } from './career-ui.mjs';

const $ = selector => document.querySelector(selector);
const escape = value => String(value ?? '').replace(/[&<>"']/g, character => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[character]);
const readStored = (key, fallback) => {
  try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; }
};
const store = (key, value) => {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* The game also works without persistent browser storage. */ }
};
const storedProfile = readStored('ppc-profile', {});
const state = {
  profile: { name: sanitizeName(storedProfile.name), avatar: sanitizeAvatar(storedProfile.avatar) },
  token: readStored('ppc-token', null),
  looks: readStored('ppc-looks', [null, null, null]),
  connected: false, welcomed: false, room: null, table: null, playerId: null,
  actionDeadline: null, nextHandAt: null, clockOffset: 0,
  chatDraft: '', raiseTo: 0, pendingAction: false, draft: null, tab: 'face',
  sound: readStored('ppc-sound', false), reconnectAttempt: 0,
  joinOpen: false, sceneOnly: false, socialTab: 'chat', socialOpen: false,
  mode: 'classic', picking: null, partyEnabled: false,
  careerPick: 'mirror', preview: 'power', roster: false, careerOpen: false, careerEnabled: false,
};
if (!Array.isArray(state.looks)) state.looks = [null, null, null];
let socket;
let toastTimer;
let audio;
let stopped = false;
let initialRoomCode = new URLSearchParams(location.search).get('room')?.toUpperCase() || '';

function toast(message) {
  $('#toast').textContent = message;
  $('#toast').classList.add('visible');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $('#toast').classList.remove('visible'), 3600);
}

function sound(kind = 'tick') {
  if (!state.sound) return;
  try {
    audio ||= new (window.AudioContext || window.webkitAudioContext)();
    if (audio.state === 'suspended') audio.resume();
    const oscillator = audio.createOscillator();
    const gain = audio.createGain();
    oscillator.type = 'sine';
    oscillator.frequency.setValueAtTime(kind === 'win' ? 660 : 440, audio.currentTime);
    oscillator.frequency.exponentialRampToValueAtTime(kind === 'win' ? 990 : 330, audio.currentTime + 0.12);
    gain.gain.setValueAtTime(0.035, audio.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + 0.18);
    oscillator.connect(gain).connect(audio.destination);
    oscillator.start();
    oscillator.stop(audio.currentTime + 0.18);
  } catch { /* Audio is optional. */ }
}

function send(type, payload = {}) {
  if (!state.welcomed || socket?.readyState !== WebSocket.OPEN) {
    toast('还在连接天台，请稍等一下。');
    return false;
  }
  socket.send(JSON.stringify({ type, ...payload }));
  return true;
}

function updateConnection() {
  const element = $('#connection');
  element.classList.toggle('online', state.connected && state.welcomed);
  element.classList.toggle('offline', !state.connected);
  element.lastElementChild.textContent = state.connected && state.welcomed ? '已连接' : stopped ? '连接已暂停' : '正在重连';
  document.body.classList.toggle('disconnected', !state.connected);
  const banner = $('#reconnect-banner');
  if (banner) banner.hidden = state.connected;
}

function connect() {
  socket = new WebSocket(`${location.protocol === 'https:' ? 'wss:' : 'ws:'}//${location.host}`);
  socket.addEventListener('open', () => {
    state.connected = true;
    state.welcomed = false;
    socket.send(JSON.stringify({ type: 'hello', token: state.token, ...state.profile }));
    updateConnection();
  });
  socket.addEventListener('message', event => {
    const message = JSON.parse(event.data);
    if (message.type === 'welcome') {
      state.partyEnabled = Boolean(message.partyEnabled);
      state.careerEnabled = Boolean(message.careerEnabled);
      state.token = message.token;
      state.playerId = message.playerId;
      state.profile = message.profile;
      state.welcomed = true;
      state.reconnectAttempt = 0;
      store('ppc-token', state.token);
      store('ppc-profile', state.profile);
      updateHeader();
      updateConnection();
      if (initialRoomCode && initialRoomCode !== message.roomCode) {
        send('join', { code: initialRoomCode });
        initialRoomCode = '';
      } else if (!message.roomCode) {
        state.room = null;
        state.table = null;
        render();
      }
    } else if (message.type === 'state') {
      const oldTurn = state.table?.turnId;
      const oldPhase = state.table?.phase;
      if (state.room?.code !== message.room.code || state.table?.handNo !== message.table.handNo) {
        state.inspect = null;
        state.picking = null;
      }
      if (oldTurn !== message.table.turnId && state.table?.legal) state.picking = null;
      if (oldTurn !== message.table.turnId) state.careerOpen = false;
      if (message.table.handNo || message.table.career?.question) state.roster = false;
      if (message.table.career && state.room?.code !== message.room.code) state.careerPick = message.table.career.role;
      state.room = message.room;
      state.table = message.table;
      state.playerId = message.playerId;
      state.actionDeadline = message.actionDeadline;
      state.nextHandAt = message.nextHandAt;
      state.clockOffset = message.serverTime - Date.now();
      state.pendingAction = false;
      if (oldTurn !== state.table.turnId) state.raiseTo = state.table.legal?.minRaiseTo || 0;
      history.replaceState(null, '', `?room=${encodeURIComponent(state.room.code)}`);
      if (oldPhase && oldPhase !== state.table.phase) sound(state.table.phase === 'showdown' ? 'win' : 'tick');
      else if (oldTurn !== state.table.turnId && state.table.toAct === state.playerId) sound();
      render();
    } else if (message.type === 'profile') {
      state.profile = message.profile;
      store('ppc-profile', state.profile);
      updateHeader();
    } else if (message.type === 'left') {
      state.roster = state.careerOpen = false;
      state.picking = null;
      state.room = null;
      state.table = null;
      state.chatDraft = '';
      initialRoomCode = '';
      history.replaceState(null, '', location.pathname);
      closeModal();
      render();
    } else if (message.type === 'error') {
      state.pendingAction = false;
      toast(message.message);
      if (state.room) render();
    }
  });
  socket.addEventListener('close', event => {
    state.connected = false;
    state.welcomed = false;
    state.pendingAction = false;
    if (event.code === 4001) {
      stopped = true;
      toast('你已在另一个标签页连接。刷新当前页面可以切换回来。');
    } else if (!stopped) {
      setTimeout(connect, Math.min(8000, 1000 * 1.6 ** state.reconnectAttempt++));
    }
    updateConnection();
  });
  socket.addEventListener('error', () => {});
}

function avatarMarkup(avatar, className = '', { full = false, face = false, seated = false } = {}) {
  const cell = seated && avatar?.character > 0 && characterFrame();
  const [width, height] = cell || [face ? 228 : 144, full ? 228 : face ? 228 : seated ? 186 : 144];
  return `<canvas class="avatar-canvas ${avatar?.character > 0 ? 'is-character' : ''} ${className}" width="${width}" height="${height}"
    data-avatar="${encodeURIComponent(JSON.stringify(avatar))}" ${full ? 'data-full' : ''} ${face ? 'data-face' : ''} ${seated ? 'data-seated' : ''} aria-hidden="true"></canvas>`;
}

function paintAvatars(root = document) {
  root.querySelectorAll('canvas[data-avatar]').forEach(canvas => {
    renderAvatar(canvas, JSON.parse(decodeURIComponent(canvas.dataset.avatar)), {
      full: canvas.hasAttribute('data-full'), face: canvas.hasAttribute('data-face'),
    });
  });
}

function updateHeader() {
  $('#header-name').textContent = state.profile.name;
  renderAvatar($('#header-avatar'), state.profile.avatar);
}

function renderHome() {
  return `<section class="home-view">
    <p class="sr-only">西雅图雨夜咖啡馆：窗外城市灯火轻轻闪烁，游轮在海湾航行，咖啡冒着热气。橘猫和黑白长毛猫睡在窗户左下的猫爬架上，浅米色粉鼻 Labradoodle 在地毯上休息，赤柴会起身甩毛，沙发上的棕色约克夏偶尔起身叫几声。</p>
    <div class="scene-menu">
      <div class="scene-overline"><i></i> A LITTLE POKER, A LITTLE PEACE.</div>
      <h1>雨还在下，<br><span>先坐一会儿。</span></h1>
      <p class="scene-description">一杯热咖啡，一局慢慢来的牌。<br>窗外是西雅图的雨夜，窗内有等你的座位。</p>
      ${state.partyEnabled ? `<div class="mode-switch" aria-label="牌局模式">
        <button data-mode-choice="classic" aria-pressed="${state.mode === 'classic'}">♠ 普通德扑</button>
        <button data-mode-choice="party" aria-pressed="${state.mode === 'party'}" data-testid="party-mode">✦ 自由技能</button>
      </div>` : ''}
      ${state.careerEnabled ? '<button class="career-enter" data-action="career-select" data-testid="career-mode"><b>✦ 职业娱乐局</b><span>12 职业 ›</span></button>' : ''}
      <button class="button cafe-enter" data-action="practice" data-testid="practice"><span>♠</span><span>${state.mode === 'party' ? '技能练习 · 12 角色' : '单人练习，先玩一手'}</span><span>→</span></button>
      <div class="scene-secondary-actions">
        <button data-action="create" data-testid="create-room">${state.mode === 'party' ? '创建娱乐房' : '创建好友房'} <span>↗</span></button><i></i>
        <button data-action="toggle-join" data-testid="open-join" aria-expanded="${state.joinOpen}" aria-controls="cafe-join">输入房间码 <span>⌄</span></button>
      </div>
      <div class="cafe-join" id="cafe-join" ${state.joinOpen ? '' : 'hidden'}>
        <label for="room-code">朋友已经在等你？输入 6 位房间码。</label>
        <form id="join-form" class="join-form">
          <input id="room-code" name="room" placeholder="6 位房间码" maxlength="6" autocomplete="off" spellcheck="false" value="${escape(initialRoomCode)}">
          <button class="button compact" type="submit" data-testid="join-room">加入 <span>→</span></button>
        </form>
      </div>
      <button class="scene-player" data-action="edit-avatar" aria-label="修改角色外观">
        ${avatarMarkup(state.profile.avatar, 'scene-player-avatar')}
        <span class="scene-player-copy"><span>今晚的我<strong>${escape(state.profile.name)}</strong></span><span>换个喜欢的造型，再入座。</span></span><span class="scene-player-arrow">↗</span>
      </button>
      <div class="scene-fineprint"><span>2–10 人同桌 · 虚拟筹码</span><button class="text-button" data-action="help">第一次来？玩法小抄 ↗</button></div>
    </div>
    <div class="scene-footer">
      <div class="scene-location"><span class="scene-number">01</span><div><strong>雨夜咖啡馆</strong><span>SEATTLE · AFTER MIDNIGHT</span></div></div>
      <div class="scene-controls">
        <button class="scene-control" data-action="toggle-scene-motion" data-testid="scene-motion" aria-pressed="true"><i data-motion-icon>Ⅱ</i><span data-motion-label>暂停动效</span></button>
        <button class="scene-control" data-action="scene-view" data-testid="scene-view"><i>⛶</i><span>${state.sceneOnly ? '返回菜单' : '沉浸欣赏'}</span>${state.sceneOnly ? '<kbd>ESC</kbd>' : ''}</button>
      </div>
    </div>
  </section>`;
}

function updateSceneControls() {
  const control = $('[data-action="toggle-scene-motion"]');
  if (!control) return;
  control.setAttribute('aria-pressed', String(!cafe.paused));
  control.querySelector('[data-motion-label]').textContent = cafe.paused ? '播放动效' : '暂停动效';
  control.querySelector('[data-motion-icon]').textContent = cafe.paused ? '▷' : 'Ⅱ';
}

const ACTION_LABELS = {
  magic: '暗加注', blindCall: '盲跟',
  fold: '弃牌', check: '过牌', call: '跟注', raise: '加注', bet: '下注',
  allIn: '全下', smallBlind: '小盲', bigBlind: '大盲',
};
// Colour family of each action tag above a player's head, as in the table mockup.
const ACTION_TONES = { fold: 'fold', check: 'call', call: 'call', raise: 'raise', bet: 'raise', allIn: 'allin', smallBlind: 'blind', bigBlind: 'blind' };
const PHASE_LABELS = { lobby: '等待入座', preflop: '翻牌前', flop: '翻牌', turn: '转牌', river: '河牌', showdown: '本手结算' };
const rotatePhone = matchMedia('(orientation: portrait) and (pointer: coarse), (orientation: portrait) and (max-width: 760px)');
let pendingPractice = false;
const placeAt = point => `left:${point.left}%;top:${point.top}%`;
let roomScene = null;

function pips({ rank, suit }) {
  const outer = rank === 4 || rank === 5 ? [18, 82] : rank <= 8 ? [18, 50, 82] : [14, 38, 62, 86];
  const center = { 2: [20, 80], 3: [20, 50, 80], 5: [50], 7: [34], 8: [34, 66], 9: [50], 10: [26, 74] };
  const pip = (x, y) => `<i style="left:${x}%;top:${y}%;--flip:${y > 50 ? 180 : 0}deg">${suit}</i>`;
  return `<span class="card-pips">${rank < 4 ? '' : outer.map(y => pip(31, y) + pip(69, y)).join('')}${(center[rank] || []).map(y => pip(50, y)).join('')}</span>`;
}

function cardMarkup(card, extra = '') {
  if (card === undefined) return `<div class="playing-card placeholder ${extra}"><span>♠</span></div>`;
  if (card === null) return `<div class="playing-card card-back ${extra}"><span>◆</span></div>`;
  const info = cardInfo(card);
  const court = ['J', 'Q', 'K'].includes(info.label);
  return `<div class="playing-card ${info.red ? 'red' : ''} ${court ? 'court' : ''} ${info.label === 'A' ? 'ace' : ''} ${extra}" aria-label="${info.label}${info.suit}">`
    + `<span class="card-rank">${info.label}<small>${info.suit}</small></span>`
    + (court ? `<canvas class="card-court" data-court="${info.label}" width="59" height="75" aria-hidden="true"></canvas>`
      : info.rank === 14 ? `<span class="card-suit">${info.suit}</span>` : pips(info))
    + `<span class="card-corner">${info.label}<small>${info.suit}</small></span></div>`;
}

// Pixel chip stacks are painted on small canvases after render(); see paintChips().
function chipsMarkup(amount, className = '') {
  return `<canvas class="pixel-chips ${className}" data-chips="${amount}" aria-hidden="true"></canvas>`;
}

const CHAT_BUBBLE_MS = 7000;

// The newest chat line from a player floats over their seat for a few seconds; tick() hides it afterwards.
function chatBubbleMarkup(player, layout) {
  const now = Date.now() + state.clockOffset;
  const message = state.room.messages.findLast(item => item.playerId === player.id);
  if (!message?.at || now - message.at > CHAT_BUBBLE_MS) return '';
  return `<span class="chat-bubble" style="${placeAt(layout.head)}" data-until="${message.at + CHAT_BUBBLE_MS}">${escape(message.text)}</span>`;
}

// A sprite canvas sized for its seat: `art` is its height in room-art pixels; the canvas holds one pixel
// per CHARACTER_PIXEL art pixels, so near and far seats share the room's chunky pixel grid.
function spriteMarkup(avatar, mirror, art) {
  const frame = characterPose(avatar.character, 'seated');
  if (!frame) return null;
  const artWidth = art * frame.width / frame.height;
  const canvas = `<canvas class="avatar-canvas figure-avatar" width="${Math.max(8, Math.round(artWidth / CHARACTER_PIXEL))}" height="${Math.max(8, Math.round(art / CHARACTER_PIXEL))}"`
    + ` data-avatar="${encodeURIComponent(JSON.stringify(avatar))}" data-guest="${CHARACTERS[avatar.character - 1].id}" data-pose="seated" data-mirror="${mirror ? 1 : 0}" aria-hidden="true"></canvas>`;
  return { canvas, width: artWidth };
}

function figureMarkup({ classes, seat, side, point, art, sprite, breathe, depth = '' }) {
  return `<div class="room-figure is-pose ${classes}" data-seat="${seat}" data-side="${side}" style="${placeAt(point)};${depth};--w:${sprite.width};--h:${art};--d:-${breathe}s;z-index:${Math.round(point.top * 10)}">${sprite.canvas}</div>`;
}

function seatStatus(player, table, acting) {
  if (acting) return { text: '思考中…', tone: 'acting' };
  if (player.departed) return { text: '已离席', tone: 'muted' };
  if (!player.connected && !player.isBot) return { text: '重连中', tone: 'muted' };
  if (!player.inHand && table.phase !== 'lobby') return { text: '下手加入', tone: 'muted' };
  if (player.allIn) return { text: '全下', tone: 'allin' };
  const action = player.lastAction;
  if (!action) return { text: '', tone: '' };
  return { text: `${ACTION_LABELS[action.type] || ''}${action.amount ? ` ${formatChips(action.amount)}` : ''}`, tone: ACTION_TONES[action.type] || '' };
}

function seatMarkup(relative, player) {
  const layout = seatLayout(relative, state.table.players.length - 1);
  const depth = `--s:${layout.scale};--light:${layout.near ? (layout.mirror ? 0.68 : 0.86) : 1}`;
  const breathe = ((performance.now() / 1000 + relative * 0.83) % 3.6).toFixed(2);
  const art = layout.height;
  const table = state.table;
  const self = player.id === state.playerId;
  const acting = table.toAct === player.id;
  const winner = table.phase === 'showdown' && table.result.winners.some(item => item.id === player.id);
  const flags = `${acting ? 'acting' : ''} ${player.folded ? 'folded' : ''} ${winner ? 'winner' : ''} ${player.departed ? 'departed' : ''}`;
  let figure = '';
  if (!self) {
    const posed = player.avatar.character > 0 && spriteMarkup(player.avatar, layout.mirror, art);
    if (posed) figure = figureMarkup({ classes: `side-${layout.side} ${flags}`, seat: relative, side: layout.side, point: layout.figure, art, sprite: posed, breathe, depth });
    else {
      figure = `<div class="room-figure is-custom side-${layout.side} ${flags}" data-seat="${relative}" data-side="${layout.side}" style="${placeAt(layout.figure)};${depth};--w:${art * 144 / 186};--h:${art};--d:-${breathe}s;z-index:${Math.round(layout.figure.top * 10)}">`
        + `${avatarMarkup(player.avatar, 'figure-avatar', { seated: true })}</div>`;
    }
  }
  const status = seatStatus(player, table, acting);
  const dealer = player.seat === table.dealerSeat && table.handNo;
  const tag = self ? '' : `<button class="seat-tag" type="button" aria-label="放大查看${escape(player.name)}的手牌和筹码" style="${placeAt(layout.label)}">
      <span class="tag-name">${player.wanted ? '<b class="wanted">通缉</b>' : ''}[${escape(player.name)}]${player.isBot ? '' : '<i class="player-dot"></i>'}</span>
      ${player.role ? `<span class="career-tag">${roleOf(player.role).name}</span>` : ''}
      <span class="tag-chips">${formatChips(player.chips)}</span>
      ${status.text ? `<span class="tag-action tone-${status.tone}">[${escape(status.text)}]</span>` : ''}
      ${acting ? '<span class="turn-bubble"><span data-turn-seconds>20</span></span>' : ''}
    </button>`;
  const hand = `<div class="hole-cards ${self ? 'my-cards' : ''}" ${self ? 'data-testid="my-cards"' : ''} style="${placeAt(layout.cards)}">${player.cards.map(card => cardMarkup(card)).join('')}</div>`;
  const wager = player.bet > 0 && table.phase !== 'showdown';
  const props = `<div class="seat-props side-${layout.side} ${flags}" data-seat="${relative}" data-player-id="${player.id}" style="${depth}">
    ${self ? '' : hand}
    ${!self || wager ? `<div class="seat-stack" style="${placeAt(layout.bet)}">
      ${self ? '' : chipsMarkup(player.chips, 'reserve-stack')}
      ${wager ? `<span class="wager" aria-label="本轮投入 ${player.bet}">${formatChips(player.bet)}</span>` : ''}
    </div>` : ''}
    ${dealer ? `<span class="dealer-button" style="${placeAt(layout.dealer)}" title="庄家">D</span>` : ''}
  </div>`;
  const hud = `<div class="room-seat side-${layout.side} ${self ? 'hero self' : ''} ${flags}" data-seat="${relative}" data-player-id="${player.id}" data-testid="player-seat" style="${depth}">
    ${!self && player.display ? `<span class="skill-effect" style="${placeAt(layout.head)}">${escape(player.display)}</span>` :
      !self && player.effect ? `<span class="skill-effect" style="${placeAt(layout.head)}" data-until="${player.effect.until}">✦ ${escape(player.effect.text)}</span>` : ''}
    ${player.reaction ? `<span class="reaction" style="${placeAt(layout.head)}" data-until="${player.reaction.until}">${escape(player.reaction.emoji)}</span>` : ''}
    ${chatBubbleMarkup(player, layout)}
    ${self ? hand : tag}
  </div>`;
  return { figure, props, hud };
}

function inspectMarkup() {
  if (!state.inspect) return '';
  const player = state.table.players.find(p => p.id === state.inspect);
  if (!player && state.inspect !== 'pot') return '';
  const amount = player ? player.chips : state.table.pot;
  const cards = player ? player.cards : state.table.board;
  const caption = player ? `${escape(player.name)} · 剩余 ${formatChips(amount)}` : `底池 ${formatChips(amount)}`;
  const masked = state.table.party?.blind && (!player || ['magic', 'blindCall'].includes(player.lastAction?.type));
  return `<button type="button" class="table-detail" aria-label="关闭放大视图">
    <span>${caption}${masked ? '（暗注前）' : player?.bet && state.table.phase !== 'showdown' ? ` · 本轮投入 ${formatChips(player.bet)}` : ''}</span>
    <span class="detail-cards">${cards.map(card => cardMarkup(card)).join('')}${chipsMarkup(amount)}</span>
    <span class="detail-close">×</span></button>`;
}

function boardMarkup() {
  const table = state.table;
  const layout = boardLayout();
  if (table.phase === 'lobby') return '';
  return `<div class="pot-display" style="${placeAt(layout.pot)}">${table.pot ? chipsMarkup(table.pot, 'pot-chips') : ''}<strong>${table.party?.blind ? '暗注前' : table.phase === 'showdown' ? '本手底池' : '底池'}: ${formatChips(table.pot)}</strong></div>
    <div class="room-board" style="${placeAt(layout.board)}"><div class="community-cards ${table.board.length === 6 ? 'six-board' : ''}" data-testid="board">${Array.from({ length: Math.max(5,table.board.length) }, (_, index) => cardMarkup(table.career?.event === 'ghost' && table.phase === 'river' && index === 4 ? null : table.board[index])).join('')}</div></div>`;
}

function tableNotice() {
  const table = state.table;
  const layout = boardLayout();
  if (table.phase === 'lobby') {
    const canStart = table.players.filter(player => player.chips > 0 && player.connected).length >= 2;
    return `<div class="table-lobby" style="${placeAt(layout.board)}"><span class="felt-spade">♠</span><h2>牌桌已经准备好了</h2><p>邀请朋友，或添加机器人。2 人即可开局。</p>
      ${state.room.hostId === state.playerId ? `<button class="button primary" data-action="start" data-testid="start-hand" ${canStart ? '' : 'disabled'}>开始发牌 <span>→</span></button>` : '<span class="waiting-label">等房主开始发牌</span>'}
      <span class="felt-brand">PIXEL POKER CLUB</span></div>`;
  }
  const result = table.result;
  return result ? `<div class="result-banner" style="${placeAt(layout.result)}" data-testid="hand-result"><span class="result-star">✦</span><div><strong>${result.winners.map(winner => `${escape(winner.name)} +${formatChips(winner.amount)}`).join(' / ')}</strong><span>${[...new Set(result.winners.map(winner => winner.handName))].map(escape).join(' · ')}${result.pots.length > 1 ? ` · ${result.pots.length} 个底池分别结算` : ''}</span></div></div>` : '';
}

// Bottom-left: the player's own stack, name and what their hand is doing.
function heroPanelMarkup() {
  const table = state.table;
  const me = table.players.find(player => player.id === state.playerId);
  const hint = me.folded ? '' : drawHint(me.cards, table.board);
  const hand = me.folded ? '已弃牌' : [table.myHandName, hint].filter(Boolean).join(' · ') || (me.cards.length ? '等公共牌' : '等待发牌');
  return `<section class="hero-panel" aria-label="我的筹码与牌型">
    ${chipsMarkup(me.chips, 'hero-chips')}
    <div class="hero-lines"><span class="hero-name">${escape(me.name)} <small>你</small>${me.seat === table.dealerSeat && table.handNo ? '<i class="dealer-mini">D</i>' : ''}</span>
      <span>我的筹码：<b class="gold">${formatChips(me.chips)}</b></span>
      <span>牌型：<b>${escape(hand)}</b></span></div>
  </section>`;
}

function dockMarkup() {
  const table = state.table;
  if (table.career?.question || table.career?.complete) return '';
  const me = table.players.find(player => player.id === state.playerId);
  const legal = table.legal;
  if (!legal) {
    const isHost = state.room.hostId === state.playerId;
    let message = '等朋友入座，就可以开始了。';
    if (table.phase === 'showdown') message = state.nextHandAt ? '下一手即将开始，先喝口水。' : '等朋友就绪后继续。';
    else if (table.phase !== 'lobby') message = !me.inHand ? '你将在下一手加入牌局。' : me.folded ? '这手先休息，看看朋友怎么打。' : me.allIn ? '你已全下，等公共牌揭晓。' : `轮到 ${escape(table.players.find(player => player.id === table.toAct)?.name || '其他玩家')} 行动`;
    return `<div class="action-dock idle-dock"><div class="dock-message"><strong>${message}</strong><span>快捷键：F 弃牌 · C 过牌/跟注 · R 加注 · A 全下</span></div>
      ${table.phase === 'showdown' && state.nextHandAt ? '<span class="next-countdown"><b data-next-seconds>10</b>s 后发牌</span>' : ''}
      ${me.chips === 0 && ['showdown', 'lobby'].includes(table.phase) ? '<button class="button primary" data-action="rebuy">免费补满筹码</button>'
        : table.phase === 'showdown' && isHost ? '<button class="pixel-button tone-call compact" data-action="start">立即下一手 →</button>' : ''}
    </div>`;
  }
  if (table.party?.blind) return `<div class="action-dock active-dock blind-dock" data-testid="action-dock">
    <div class="your-turn-label"><strong>暗加注</strong> 跟注即扣款，最多 ${formatChips(table.party.risk)} <span data-turn-seconds></span>s</div>
    <div class="action-grid"><button class="pixel-button tone-fold" data-action="poker-fold" data-testid="fold">弃牌</button>
    <button class="pixel-button tone-call" data-action="poker-call" data-testid="check-call">盲跟 · 揭晓并扣款</button></div></div>`;
  state.raiseTo = Math.max(legal.minRaiseTo, Math.min(legal.maxRaiseTo, state.raiseTo || legal.minRaiseTo));
  const disabled = state.pendingAction || !state.connected ? 'disabled' : '';
  const raiseOff = !legal.canRaise ? 'disabled' : disabled;
  return `<div class="action-dock active-dock" data-testid="action-dock">
    <div class="your-turn-label"><span class="live-dot"></span><strong>轮到你</strong><span>${legal.canCheck ? '可以过牌' : `跟注 ${formatChips(legal.callAmount)}`} · 底池 ${formatChips(table.pot)}</span><div class="turn-time-track"><i id="turn-time-fill"></i></div></div>
    <div class="action-grid">
      <button class="pixel-button tone-fold" data-action="poker-fold" data-testid="fold" ${disabled}>弃牌<kbd>F</kbd></button>
      <button class="pixel-button tone-call" data-action="${legal.canCheck ? 'poker-check' : 'poker-call'}" data-testid="check-call" ${disabled}>${legal.canCheck ? '过牌' : '跟注'}<small>${legal.canCheck ? 'CHECK' : formatChips(legal.callAmount)}</small><kbd>C</kbd></button>
      <div class="raise-box ${!legal.canRaise ? 'unavailable' : ''}">
        <button class="pixel-button tone-raise" data-action="poker-raise" data-testid="raise" ${raiseOff}>${state.raiseTo === legal.maxRaiseTo ? '全下' : table.currentBet ? '加注至' : '下注'} <span id="raise-button-amount">${formatChips(state.raiseTo)}</span><kbd>R</kbd></button>
        <button class="adjust-raise" data-action="adjust-raise" aria-controls="raise-tools" aria-expanded="false" ${raiseOff}>调额</button>
        <div id="raise-tools">
        <div class="bet-input-row"><span>${formatChips(legal.minRaiseTo)}</span><input id="raise-range" aria-label="加注总额" type="range" min="${legal.minRaiseTo}" max="${legal.maxRaiseTo}" value="${state.raiseTo}" ${!legal.canRaise ? 'disabled' : ''}><span>${formatChips(legal.maxRaiseTo)}</span><label class="sr-only" for="raise-number">本轮总额</label><input id="raise-number" type="number" min="${legal.minRaiseTo}" max="${legal.maxRaiseTo}" value="${state.raiseTo}" ${!legal.canRaise ? 'disabled' : ''}></div>
        <div class="bet-presets"><button data-preset="min" ${!legal.canRaise ? 'disabled' : ''}>最小</button><button data-preset="half" ${!legal.canRaise ? 'disabled' : ''}>½池</button><button data-preset="pot" ${!legal.canRaise ? 'disabled' : ''}>底池</button></div>
        </div>
      </div>
      <button class="pixel-button tone-allin" data-action="poker-allin" data-testid="all-in" ${raiseOff}>全下<small>ALL-IN</small><kbd>A</kbd></button>
    </div>
  </div>`;
}

function skillControls(rule, option, me, seats) {
  const table = state.table;
  if (!option) {
    const reason = table.party.used.includes(rule.id) ? '本手已用过' : !table.legal ? '轮到你时可以发动'
      : !rule.phases.includes(table.phase) ? '当前轮次不可用' : rule.cost > table.party.energy ? '剩余能量不足'
      : rule.id === 'insurance' ? '需能全下或跟注全下' : rule.id === 'tax' ? '本街已封注' : '没有可用的暗加注额度';
    return `<strong class="skill-unavailable">${reason}</strong>`;
  }
  const choice = (value, name) => `<button type="submit" value="${value}">${name}</button>`;
  switch (rule.input) {
    case 'target':
      return '从左到右，点选发动：' + seats.map((p, index) => index && p.inHand && !p.folded
        ? choice(escape(p.id), `${index} · ${escape(p.name)}`) : '').join('');
    case 'card':
      return (rule.id === 'bluff' ? '亮出' : '弃掉并重抽') + me.cards.map((card, i) => {
        const info = cardInfo(card);
        return choice(i, `${info.label}${info.suit}`);
      }).join('');
    case 'effect':
      return Object.entries(EFFECTS).map(([key, value]) => choice(key, `假装 · ${value}`)).join('');
    case 'amount':
      return `<label>加注至 ${option.min}–${option.max} <input type="number" name="amount" min="${option.min}" max="${option.max}" value="${option.min}" required></label>${choice('', '暗加注')}`;
    case 'insurance':
      return option.actions.map(key => choice(key, key === 'raise' ? `投保并全下 ${me.chips}` : `投保并跟注 ${table.legal.callAmount}`)).join('');
    default: return choice('', `发动 · ${rule.cost} 能量`);
  }
}

function partyMarkup(me, seats) {
  const { party, phase, legal } = state.table;
  const selected = SKILLS.find(skill => skill.id === state.picking);
  const groups = ['情报', '诈唬', '控池', '混沌'];
  const privateInfo = [party.warned && '你被查牌了', me.wanted && '你被通缉了', ...party.notes].filter(Boolean);
  const banner = [party.tax && (party.tax === state.table.toAct ? '行动后封注' : '本街禁止加注'), party.events.at(-1)].filter(Boolean);
  return `<section class="party-hud" aria-label="娱乐模式">
    <button class="skill-toggle" data-action="skills" data-testid="skills" aria-expanded="${Boolean(selected)}">
      ✦ 娱乐技能 <b>${party.energy}/${ENERGY}</b>${legal ? ` · <span data-turn-seconds></span>s` : ''}</button>
    ${banner.length ? `<div class="skill-feed" role="status">${escape(banner.join(' · '))}</div>` : ''}
    ${privateInfo.length ? `<div class="skill-private" role="status"><b>仅你可见</b> ${privateInfo.map(text =>
      `<span class="${text.startsWith('你被') ? 'warning' : ''}">${escape(text)}</span>`).join(' · ')}</div>` : ''}
    ${selected ? `<div class="skill-shade" data-action="skills"></div><div class="skill-panel" role="dialog" aria-label="娱乐技能">
      <header><strong>✦ ${PHASE_LABELS[phase]} · ${party.energy}/${ENERGY} 能量</strong>
        <span>每手回满 · 每招限一次${legal ? ' · 剩 <b data-turn-seconds></b> 秒' : ''}</span>
        <button type="button" data-action="skills" aria-label="关闭技能">×</button></header>
      <div class="skill-grid">${groups.map((name, i) => `<section><h3>${name}</h3>${SKILLS.slice(i * 3, i * 3 + 3).map(rule =>
        `<button data-skill="${rule.id}" class="${party.options[rule.id] ? 'ready' : ''}" aria-pressed="${selected === rule}">${rule.name} <b>${rule.cost}</b></button>`).join('')}</section>`).join('')}</div>
      <p><b>${selected.name} · ${selected.cost} 能量</b>　${selected.phases.map(key => STREETS[key]).join(' / ')}<br>${selected.text}</p>
      <form id="cast-skill">${skillControls(selected, party.options[selected.id], me, seats)}</form>
    </div>` : ''}
  </section>`;
}

function renderRoom() {
  const table = state.table;
  const room = state.room;
  const host = room.hostId === state.playerId;
  const me = table.players.find(player => player.id === state.playerId);
  const clockwise = player => (player.seat - me.seat + 10) % 10;
  const playerByRelative = [...table.players].sort((a, b) => clockwise(a) - clockwise(b));
  const seats = playerByRelative.map((player, index) => seatMarkup(index, player));
  // The stage keeps the art's 16:9 grid; CSS scales it to cover the window and the panels float above it.
  return `<section class="room-view immersive ${seats.length > 5 ? 'compact-table' : 'classic-table'} ${seats.length % 2 === 0 ? 'center-seat' : ''}" data-mode="wide">
    <div class="room-viewport">
      <div class="table-scene room-stage" data-mode="wide" data-turn-id="${escape(table.turnId)}" data-hand="${table.handNo}" data-phase="${table.phase}">
        <div class="room-background" aria-hidden="true"><span class="club-neon">♠ RAIN<br>CLUB</span></div>
        <div class="room-figures" aria-hidden="true">${seats.map(seat => seat.figure).join('')}</div>
        <div class="room-table" aria-hidden="true"><div class="arm-layer"></div></div>
        <div class="room-props">${boardMarkup()}${seats.map(seat => seat.props).join('')}</div>
        <div class="room-overlay">
          <div class="seat-hud">${seats.map(seat => seat.hud).join('')}${tableNotice()}</div>
          ${inspectMarkup()}
          ${heroPanelMarkup()}
          ${dockMarkup()}
        </div>
      </div>
    </div>
    <div class="room-toolbar">
      <div class="room-title"><span class="room-backdrop-icon">♠</span><div><span class="eyebrow small">${room.practice ? 'PRACTICE' : 'FRIENDS'} · 雨夜后厅</span><h1>${room.practice ? '雨夜练习桌' : '今晚的好友局'} <span class="room-code" data-testid="room-code">${escape(room.code)}</span></h1>
        <div class="room-hud"><span>盲注 ${table.smallBlind}/${table.bigBlind}</span><span>第 ${String(table.handNo).padStart(2, '0')} 手</span><span class="table-street">${PHASE_LABELS[table.phase]}${table.phase === 'lobby' ? '' : ` · ${table.board.length}/5`}</span>${host ? '<span class="host-chip">✦ 房主</span>' : ''}</div></div></div>
      <div class="room-toolbar-actions"><span class="room-count"><i class="live-dot"></i><b data-testid="player-count">${table.players.length}/10</b> 人</span><button class="pixel-button compact tone-dark" data-action="copy-link" data-testid="copy-link">邀请朋友</button>${host && table.players.length < 10 ? '<button class="pixel-button compact tone-dark" data-action="add-bot" data-testid="add-bot">＋ 机器人</button><button class="icon-button fill-bots" data-action="fill-bots" data-testid="fill-bots" title="补满到 10 人" aria-label="补满到十人">10</button>' : ''}<button class="icon-button" data-action="toggle-sound" title="${state.sound ? '关闭声音' : '开启声音'}" aria-label="${state.sound ? '关闭声音' : '开启声音'}">${state.sound ? '♪' : '♪̸'}</button><button class="icon-button" data-action="help" title="玩法小抄" aria-label="玩法小抄">?</button><button class="icon-button" data-action="fullscreen" data-testid="fullscreen" title="全屏" aria-label="切换全屏">⛶</button><button class="icon-button" data-action="leave-prompt" title="离开牌桌" aria-label="离开牌桌">↗</button></div>
    </div>
    ${table.party ? partyMarkup(me, playerByRelative) : ''}
    ${table.career ? careerHud(state, escape) : ''}
    <div class="reconnect-banner" id="reconnect-banner" ${state.connected ? 'hidden' : ''}>正在重新连接，座位和牌局会为你保留。${stopped ? '请刷新页面切换到此窗口。' : ''}</div>
    <aside class="room-social ${state.socialOpen ? 'open' : ''}" data-tab="${state.socialTab}" aria-label="聊天与牌局动态">
      <div class="social-log">
        <div class="social-tabs" role="tablist">${[['chat', '聊天'], ['log', '动态']].map(([key, text]) => `<button role="tab" data-social-tab="${key}" aria-selected="${state.socialTab === key}">${text}</button>`).join('')}</div>
        <div class="chat-messages" id="chat-messages">${room.messages.length ? room.messages.slice(-12).map(message => `<div class="chat-message"><strong>${escape(message.name)}</strong><span>${escape(message.text)}</span></div>`).join('') : '<p class="chat-empty">好牌不一定常有，好朋友一直都在。</p>'}</div>
        <div class="history-list" id="history-list">${table.log.slice(-12).map(entry => `<div class="history-entry ${entry.kind}"><i></i><span>${escape(entry.text)}</span></div>`).join('')}</div>
      </div>
      <div class="social-head"><button class="social-toggle" data-action="toggle-social" aria-expanded="${state.socialOpen}">${state.socialOpen ? '收起 ▴' : '聊天 · 动态 ▾'}</button><div class="emote-tray" aria-label="快捷表情">${['👏', '😮', '😎', '❤️', '🤔', '☕'].map(emoji => `<button data-emote="${emoji}" aria-label="发送${emoji}" title="发送表情">${emoji}</button>`).join('')}</div></div>
      <form id="chat-form"><label class="sr-only" for="chat-input">聊天消息</label><input id="chat-input" maxlength="100" placeholder="说点什么… ↵ 会冒在你的座位上" autocomplete="off" value="${escape(state.chatDraft)}"><button type="submit" aria-label="发送聊天消息">↑</button></form>
    </aside>
  </section>`;
}

function paintRoomDetails(root) {
  root.querySelectorAll('canvas[data-court]').forEach(canvas => drawCourt(canvas.getContext('2d'), canvas.dataset.court, canvas.width, canvas.height));
  root.querySelectorAll('canvas[data-chips]').forEach(canvas => paintChips(canvas, Number(canvas.dataset.chips)));
}

function mountRoomScene() {
  const stage = $('.room-stage');
  if (!stage) { roomScene?.setActive(false); return; }
  roomScene ||= new RoomScene();
  roomScene.mount(stage, readStored('ppc-scene-paused', null));
}

function rotationNotice() {
  return `<section class="rotate-phone" role="status">
    <span aria-hidden="true">↻</span><strong>请横过手机玩牌</strong>
    <p>${state.room ? '座位已保留，牌局计时继续。' : '横屏后自动开始练习。'}</p>
    <button class="button compact" data-action="${state.room ? 'leave-prompt' : 'cancel-practice'}">${state.room ? '离开牌桌' : '返回首页'}</button>
  </section>`;
}

function render() {
  const active = document.activeElement;
  const focusId = active?.id;
  const selection = active instanceof HTMLInputElement && active.type === 'text' ? active.selectionStart : null;
  document.body.classList.toggle('in-room', Boolean(state.room));
  document.body.classList.toggle('at-home', !state.room);
  const rotate = rotatePhone.matches && Boolean(state.room || pendingPractice);
  document.body.classList.toggle('room-immersive', Boolean(state.room) && !rotate);
  if (state.room) state.sceneOnly = false;
  document.body.classList.toggle('scene-only', state.sceneOnly);
  $('#app').innerHTML = rotate ? rotationNotice() : state.room ? renderRoom() : renderHome();
  if (state.roster && !rotate) $('#app').insertAdjacentHTML('beforeend', roster(state, avatarMarkup));
  cafe.setActive(!state.room);
  cafe.setContain(state.sceneOnly);
  mountRoomScene();
  paintAvatars($('#app'));
  paintRoomDetails($('#app'));
  // Posed characters are painted already lit by the lamp; only custom avatars get the extra shading pass.
  document.querySelectorAll('.room-figure.is-custom').forEach(figure => shadeSeatedFigure(figure.firstElementChild, figure.dataset.side, 3));
  placeForearms($('#app'));
  if (!state.room) updateSceneControls();
  for (const list of [$('#chat-messages'), $('#history-list')]) if (list) list.scrollTop = list.scrollHeight;
  if (focusId && document.getElementById(focusId)) {
    const element = document.getElementById(focusId);
    element.focus({ preventScroll: true });
    if (selection !== null) element.setSelectionRange(selection, selection);
  }
  tick();
}

function optionRow(label, key, labels) {
  return `<section class="option-group"><div class="option-heading"><h3>${label}</h3><span>${String(state.draft.avatar[key] + 1).padStart(2, '0')} / ${String(AVATAR_LIMITS[key]).padStart(2, '0')}</span></div><div class="option-grid">${labels.map((text, index) => `<button class="option-button ${state.draft.avatar[key] === index ? 'selected' : ''}" data-option="${key}" data-value="${index}" aria-label="${label}：${text}" aria-pressed="${state.draft.avatar[key] === index}">${avatarMarkup({ ...state.draft.avatar, character: 0, [key]: index }, 'option-avatar', { face: true })}<span>${text}</span></button>`).join('')}</div></section>`;
}

function colorRow(label, key, colors) {
  return `<section class="option-group"><div class="option-heading"><h3>${label}</h3><span>COLOR PALETTE</span></div><div class="color-options">${colors.map((color, index) => `<button class="color-swatch ${state.draft.avatar[key] === index ? 'selected' : ''}" style="--swatch:${color}" data-option="${key}" data-value="${index}" aria-label="${label} ${index + 1}" aria-pressed="${state.draft.avatar[key] === index}"></button>`).join('')}</div></section>`;
}

function roleOptions() {
  const current = state.draft.avatar.character;
  const card = (value, name, title, blurb) => `<button class="role-card ${current === value ? 'selected' : ''}" data-option="character" data-value="${value}" aria-pressed="${current === value}" aria-label="角色：${name}">`
    + `<span class="role-portrait">${avatarMarkup({ ...state.draft.avatar, character: value }, '', { seated: true })}</span><strong>${name}</strong><em>${title}</em><span class="role-blurb">${blurb}</span></button>`;
  return `<section class="option-group"><div class="option-heading"><h3>选择角色</h3><span>${current ? 'ORIGINAL CAST' : 'PIXEL CUSTOM'}</span></div><div class="role-grid">`
    + CHARACTERS.map((character, index) => card(index + 1, character.name, character.title, character.blurb)).join('')
    + card(0, '像素自定义', '自己捏', '五官、发型、配饰和穿搭都由你决定。')
    + '</div></section>';
}

// Shown on the custom tabs while a pre-drawn character is selected.
function customNote() {
  const character = CHARACTERS[state.draft.avatar.character - 1];
  return character ? `<p class="role-note">当前角色是「${character.name}」。调整下面任意一项，就会换成像素自定义形象。</p>` : '';
}

function editorOptions() {
  if (state.tab === 'role') return roleOptions();
  if (state.tab === 'face') return customNote() + colorRow('肤色', 'skin', COLORS.skin)
    + optionRow('脸型', 'face', ['标准', '纤长', '圆润', '方正'])
    + optionRow('眼睛', 'eyes', ['明亮', '淡定', '灵动', '笑眼', '圆眼'])
    + optionRow('眉毛', 'brows', ['自然', '挑眉', '认真', '平眉'])
    + optionRow('嘴型', 'mouth', ['微笑', '开怀', '冷静', '惊讶']);
  if (state.tab === 'hair') return customNote() + optionRow('发型', 'hair', ['短碎发', '侧分', '长发', '寸头', '双束', '卷发'])
    + colorRow('发色', 'hairColor', COLORS.hair)
    + optionRow('帽子', 'hat', ['不戴', '棒球帽', '宽檐帽'])
    + optionRow('眼镜', 'glasses', ['不戴', '圆框', '方框', '墨镜']);
  return customNote() + optionRow('上装', 'outfit', ['飞行夹克', '连帽衫', '休闲西装', '条纹衫'])
    + colorRow('服装配色', 'outfitColor', COLORS.outfit)
    + '<div class="cosmetic-note"><span>✦</span><strong>风格由你决定，牌力一视同仁。</strong><p>所有外观免费使用，不影响任何游戏数值。</p></div>';
}

function editorMarkup() {
  return `<dialog class="wardrobe-dialog" id="wardrobe-dialog" aria-labelledby="editor-title">
    <div class="modal-heading"><div><span class="eyebrow small">MAKE IT YOURS</span><h2 id="editor-title">捏一个，独一无二的你<span>✦</span></h2></div><button class="icon-button" data-action="close-modal" aria-label="关闭捏脸工坊">×</button></div>
    <div class="wardrobe-layout">
      <section class="character-preview"><div class="preview-face-grid">${avatarMarkup(state.draft.avatar, 'editor-face', { face: true })}<span class="preview-pixel-label">48 × 48 / PIXEL FACE</span></div><div class="full-body-preview">${avatarMarkup(state.draft.avatar, 'editor-full', { full: true })}<span class="sprite-shadow"></span><span>100% 你的风格</span></div></section>
      <section class="customization-panel"><label class="name-field" for="player-name"><span>玩家昵称</span><input id="player-name" value="${escape(state.draft.name)}" maxlength="16" placeholder="朋友会怎么叫你？"></label><div class="editor-tabs" role="tablist">${[['role', '角色'], ['face', '五官'], ['hair', '发型与配饰'], ['outfit', '穿搭']].map(([key, text]) => `<button role="tab" aria-selected="${state.tab === key}" class="${state.tab === key ? 'selected' : ''}" data-tab="${key}">${text}</button>`).join('')}</div><div class="option-panel" id="editor-options">${editorOptions()}</div></section>
      <aside class="looks-panel"><h3>坐上牌桌的样子</h3><div class="seat-preview"><span class="seat-preview-city"></span>${avatarMarkup(state.draft.avatar, 'editor-seat-avatar')}<span class="seat-preview-table"></span><strong id="preview-name">${escape(state.draft.name)}</strong><span class="seat-preview-chips"><i class="chip-icon gold"></i>1,000</span></div><div class="saved-looks-heading"><h3>我的造型</h3><span>仅存于此浏览器</span></div><div class="saved-looks" id="saved-looks">${savedLooksMarkup()}</div><p class="looks-hint">点击造型切换；点击「存入」保存当前搭配。</p></aside>
    </div>
    <div class="editor-footer"><div><button class="button secondary compact" data-action="random-avatar" data-testid="random-avatar">⤨ 随机灵感</button><button class="text-button" data-action="reset-avatar">恢复默认</button></div><button class="button primary" data-action="save-avatar" data-testid="save-avatar">保存造型 <span>→</span></button></div>
  </dialog>`;
}

function savedLooksMarkup() {
  return [0, 1, 2].map(index => `<div class="saved-look"><button data-action="load-look" data-index="${index}" aria-label="加载造型 ${index + 1}">${state.looks[index] ? avatarMarkup(sanitizeAvatar(state.looks[index]), '', { full: true }) : '<span class="empty-look">＋</span>'}<span>LOOK 0${index + 1}</span></button><button class="save-look-button" data-action="store-look" data-index="${index}">存入</button></div>`).join('');
}

function refreshEditor() {
  const scroll = $('#editor-options').scrollTop;
  $('#editor-options').innerHTML = editorOptions();
  $('#editor-options').scrollTop = scroll;
  document.querySelectorAll('.character-preview canvas, .seat-preview canvas').forEach(canvas => {
    renderAvatar(canvas, state.draft.avatar, { full: canvas.hasAttribute('data-full'), face: canvas.hasAttribute('data-face') });
  });
  paintAvatars($('#editor-options'));
}

function openEditor() {
  if ($('#modal-root').children.length) return;
  state.draft = { name: state.profile.name, avatar: { ...state.profile.avatar } };
  state.tab = 'role';
  $('#modal-root').innerHTML = editorMarkup();
  paintAvatars($('#modal-root'));
  $('#wardrobe-dialog').showModal();
  document.body.classList.add('modal-open');
}

function closeModal() {
  const dialog = $('#modal-root dialog');
  dialog?.close();
  $('#modal-root').innerHTML = '';
  state.draft = null;
  document.body.classList.remove('modal-open');
}

function openSimpleModal(title, content, footer) {
  if ($('#modal-root').children.length) return;
  $('#modal-root').innerHTML = `<dialog class="simple-dialog" aria-labelledby="simple-title"><div class="modal-heading"><h2 id="simple-title">${title}</h2><button class="icon-button" data-action="close-modal" aria-label="关闭">×</button></div><div class="simple-content">${content}</div><div class="simple-footer">${footer || '<button class="button primary" data-action="close-modal">知道了，去玩一手</button>'}</div></dialog>`;
  $('#modal-root dialog').showModal();
  document.body.classList.add('modal-open');
}

function showHelp() {
  if (state.table?.career) {
    openSimpleModal('职业娱乐局 · 12 手', '<p>点击左侧职业牌查看招式和事件规则。起始 2 灵感，练习抢先体验为 4。每两手回 1 点，每手限一招，绝活隔手冷却，大招每场一次。第 4 手后进化，第 8 手后点单。</p><p>骚动满 4 触发投票，全下、河牌反加或多人摊牌可加快进度。补充筹码计入成本，最后按净赢排名。</p>');
    return;
  }
  if (state.table?.party || (!state.room && state.mode === 'party')) {
    openSimpleModal('娱乐模式 · 12 个角色', `<p>按普通德扑发牌。每手有 <b>${ENERGY} 点能量</b>，可以自由选招，每招每手限一次。轮到你时点「娱乐技能」，亮起的技能可以发动。技能不会重置 40 秒计时。</p>
      <p>除了暗加注、投保并下注或被迫全下，发动后还要正常行动。面对暗加注只能弃牌或盲跟，盲跟会立即扣款，最多一倍暗注前底池。</p>
      <p>查牌结果仅自己可见，广播可能是表演。点「聊天 · 动态」查看技能与结算记录。仅使用本桌虚拟筹码。</p>`);
    return;
  }
  openSimpleModal('一手德州，如何开始？', `<p>每人拿到 <b>2 张底牌</b>，桌上依次发出 <b>5 张公共牌</b>。从这 7 张牌中，选出最好的 5 张比大小，也可以让其他玩家全部弃牌来赢得底池。</p><div class="help-flow"><span>底牌</span>→<span>翻牌 3 张</span>→<span>转牌 1 张</span>→<span>河牌 1 张</span></div><p>每一轮可以 <b>过牌、跟注、加注或弃牌</b>。没有人下注时才能过牌；全下后无需继续操作，服务器会处理主池和边池。</p><div class="hand-rank-guide"><strong>牌型由大到小</strong><p>同花顺 › 四条 › 葫芦 › 同花 › 顺子 › 三条 › 两对 › 一对 › 高牌</p></div><p class="muted">20 秒不行动：能过牌则过牌，否则弃牌。筹码用完后，可以在局间免费补满。所有筹码仅用于本次娱乐牌局。</p>`);
}

function leavePrompt() {
  openSimpleModal('先离开一会儿？', `<p>${state.table?.legal || state.table?.players.find(player => player.id === state.playerId)?.inHand && !state.table?.result ? '离开会放弃当前这一手牌。' : ''}你保存的角色造型不会丢失。</p>`, '<button class="button secondary" data-action="close-modal">继续坐着</button><button class="button primary" data-action="leave">确认离开</button>');
}

function submitAction(action) {
  if (rotatePhone.matches || !state.table?.legal || state.pendingAction || !state.connected) return;
  // All-in is a raise to the whole stack.
  if (action === 'allin') {
    if (!state.table.legal.canRaise) return;
    state.raiseTo = state.table.legal.maxRaiseTo;
    action = 'raise';
  }
  const payload = { action, turnId: state.table.turnId };
  if (action === 'raise') payload.amount = state.raiseTo;
  if (send('action', payload)) {
    state.pendingAction = true;
    document.querySelectorAll('.action-grid button').forEach(button => { button.disabled = true; });
  }
}

function updateRaise(value) {
  const legal = state.table?.legal;
  if (!legal?.canRaise) return;
  const number = Number(value);
  if (!Number.isFinite(number)) return;
  state.raiseTo = Math.min(legal.maxRaiseTo, Math.max(legal.minRaiseTo, Math.round(number)));
  $('#raise-number').value = state.raiseTo;
  $('#raise-range').value = state.raiseTo;
  const button = $('[data-action="poker-raise"]');
  button.innerHTML = `${state.raiseTo === legal.maxRaiseTo ? '全下' : state.table.currentBet ? '加注至' : '下注'} <span id="raise-button-amount">${formatChips(state.raiseTo)}</span> <kbd>R</kbd>`;
}

async function copyInvite() {
  const link = `${location.origin}/?room=${state.room.code}`;
  try {
    await navigator.clipboard.writeText(link);
    toast('邀请链接已复制，发给朋友就能入座。');
  } catch {
    openSimpleModal('把链接发给朋友', `<p>复制以下链接，对方打开即可加入：</p><input class="invite-link-input" readonly value="${escape(link)}"><p class="muted">同一局域网的朋友需要用这台电脑的局域网地址访问，而不是 localhost。</p>`);
    $('.invite-link-input')?.select();
  }
}

document.addEventListener('click', event => {
  if (event.target.matches('.skill-shade')) { state.picking = null; render(); return; }
  const detail = event.target.closest('.seat-tag, .hole-cards, .seat-stack, .hero-panel, .pot-display, .room-board, .room-figure, .table-detail');
  if (detail && state.room) {
    const seat = detail.closest('[data-seat]')?.dataset.seat;
    const id = seat !== undefined ? $(`.room-seat[data-seat="${seat}"]`).dataset.playerId
      : detail.matches('.hero-panel') ? state.playerId : 'pot';
    state.inspect = detail.matches('.table-detail') || state.inspect === id ? null : id;
    $('.table-detail')?.remove();
    $('.room-overlay').insertAdjacentHTML('beforeend', inspectMarkup());
    if ($('.table-detail')) paintRoomDetails($('.table-detail'));
    return;
  }
  const target = event.target.closest('button');
  if (!target || target.disabled) return;
  if (target.dataset.role) {
    state.careerPick = target.dataset.role;
    render();
    return;
  }
  if (target.hasAttribute('data-answer')) {
    if (send('choice', { key: Number(target.dataset.key), index: Number(target.dataset.answer) })) {
      target.closest('.night-actions').querySelectorAll('button').forEach(b => b.disabled = true);
    }
    return;
  }
  if (target.hasAttribute('data-power')) {
    if (!state.pendingAction && send('skill', { turnId: state.table.turnId, ultimate: target.dataset.power === '1', index: Number(target.dataset.index) })) {
      state.careerOpen = false;
      state.pendingAction = true;
      render();
    }
    return;
  }
  if (target.dataset.modeChoice) {
    state.mode = target.dataset.modeChoice;
    render();
    return;
  }
  if (target.dataset.skill) {
    state.picking = target.dataset.skill;
    render();
    return;
  }
  if (target.dataset.option && state.draft) {
    state.draft.avatar[target.dataset.option] = Number(target.dataset.value);
    if (target.dataset.option !== 'character') state.draft.avatar.character = 0;
    refreshEditor();
    return;
  }
  if (target.dataset.tab && state.draft) {
    state.tab = target.dataset.tab;
    document.querySelectorAll('[data-tab]').forEach(button => {
      button.classList.toggle('selected', button.dataset.tab === state.tab);
      button.setAttribute('aria-selected', String(button.dataset.tab === state.tab));
    });
    refreshEditor();
    $('#editor-options').scrollTop = 0;
    return;
  }
  if (target.dataset.socialTab) {
    state.socialTab = target.dataset.socialTab;
    $('.room-social')?.setAttribute('data-tab', state.socialTab);
    document.querySelectorAll('[data-social-tab]').forEach(button => button.setAttribute('aria-selected', String(button.dataset.socialTab === state.socialTab)));
    for (const list of [$('#chat-messages'), $('#history-list')]) if (list) list.scrollTop = list.scrollHeight;
    return;
  }
  if (target.dataset.emote) { send('emote', { emoji: target.dataset.emote }); return; }
  if (target.dataset.preset) {
    const legal = state.table?.legal;
    if (!legal) return;
    updateRaise(({ min: legal.minRaiseTo, half: state.table.currentBet + Math.ceil(state.table.pot / 2),
      pot: state.table.currentBet + state.table.pot, all: legal.maxRaiseTo })[target.dataset.preset]);
    return;
  }
  const action = target.dataset.action;
  if (action?.startsWith('poker-')) { submitAction(action.slice(6)); return; }
  switch (action) {
    case 'career-select': state.roster = true; render(); break;
    case 'career-close': state.roster = false; render(); break;
    case 'career-confirm':
      state.roster = false; send('career', { role: state.careerPick }); break;
    case 'career-play':
    case 'career-friends': {
      const practice = action === 'career-play';
      const config = { practice, mode: 'career', role: state.careerPick, preview: practice ? state.preview : null };
      state.roster = false;
      if (practice && rotatePhone.matches) { pendingPractice = config; render(); }
      else send('create', config);
      break;
    }
    case 'career-skill': state.careerOpen = !state.careerOpen; state.inspect = null; render(); break;
    case 'home': if (state.room) leavePrompt(); else render(); break;
    case 'practice':
      if (!rotatePhone.matches) send('create', { practice: true, mode: state.mode });
      else { pendingPractice = true; render(); }
      break;
    case 'cancel-practice': pendingPractice = false; render(); break;
    case 'create': send('create', { practice: false, mode: state.mode }); break;
    case 'skills':
      state.picking = state.picking ? null : Object.keys(state.table.party.options)[0] || SKILLS[0].id;
      state.inspect = null;
      render();
      break;
    case 'toggle-join':
      state.joinOpen = !state.joinOpen;
      render();
      if (state.joinOpen) $('#room-code').focus();
      break;
    case 'toggle-scene-motion':
      cafe.setPaused(!cafe.paused);
      store('ppc-scene-paused', cafe.paused);
      break;
    case 'scene-view':
      state.sceneOnly = !state.sceneOnly;
      render();
      break;
    case 'start': send('start'); break;
    case 'adjust-raise':
      target.setAttribute('aria-expanded', String(target.getAttribute('aria-expanded') !== 'true'));
      break;
    case 'add-bot': send('addBots'); break;
    case 'fill-bots': send('addBots', { count: 'fill' }); break;
    case 'rebuy': send('rebuy'); break;
    case 'copy-link': copyInvite(); break;
    case 'leave-prompt': leavePrompt(); break;
    case 'toggle-social':
      state.socialOpen = !state.socialOpen;
      $('.room-social')?.classList.toggle('open', state.socialOpen);
      target.setAttribute('aria-expanded', String(state.socialOpen));
      target.textContent = state.socialOpen ? '收起 ▴' : '聊天 · 动态 ▾';
      for (const list of [$('#chat-messages'), $('#history-list')]) if (list) list.scrollTop = list.scrollHeight;
      break;
    case 'fullscreen':
      if (document.fullscreenElement) document.exitFullscreen?.();
      else document.documentElement.requestFullscreen?.().catch(() => toast('浏览器没有允许全屏，可以按 F11。'));
      break;
    case 'leave': send('leave'); break;
    case 'edit-avatar': openEditor(); break;
    case 'close-modal': closeModal(); break;
    case 'help': showHelp(); break;
    case 'toggle-sound': state.sound = !state.sound; store('ppc-sound', state.sound); sound(); render(); break;
    case 'random-avatar':
      for (const [key, count] of Object.entries(AVATAR_LIMITS)) state.draft.avatar[key] = Math.floor(Math.random() * count);
      refreshEditor();
      break;
    case 'reset-avatar': state.draft.avatar = { ...DEFAULT_AVATAR }; refreshEditor(); break;
    case 'save-avatar':
      state.profile = { name: sanitizeName($('#player-name').value), avatar: sanitizeAvatar(state.draft.avatar) };
      store('ppc-profile', state.profile);
      send('profile', state.profile);
      closeModal();
      updateHeader();
      render();
      toast('新造型已保存，今晚就这样上桌。');
      break;
    case 'load-look': {
      const look = state.looks[Number(target.dataset.index)];
      if (look) { state.draft.avatar = sanitizeAvatar(look); refreshEditor(); }
      else toast('这个位置还是空的，先存入一个造型吧。');
      break;
    }
    case 'store-look':
      state.looks[Number(target.dataset.index)] = { ...state.draft.avatar };
      store('ppc-looks', state.looks);
      $('#saved-looks').innerHTML = savedLooksMarkup();
      paintAvatars($('#saved-looks'));
      toast('这套造型，替你收好了。');
      break;
  }
});

document.addEventListener('submit', event => {
  if (event.target.id === 'cast-skill') {
    event.preventDefault();
    const rule = SKILLS.find(item => item.id === state.picking);
    if (!rule || rotatePhone.matches || state.pendingAction || !state.table.party?.options[rule.id]) return;
    const payload = { skill: rule.id, turnId: state.table.turnId };
    const value = event.submitter?.value;
    if (rule.input === 'amount') payload.amount = event.target.elements.amount.valueAsNumber;
    else if (rule.input === 'card') payload.card = Number(value);
    else if (rule.input === 'insurance') payload.action = value;
    else if (rule.input) payload[rule.input] = value;
    if (send('skill', payload)) {
      state.pendingAction = true;
      state.picking = null;
      render();
    }
  } else if (event.target.id === 'join-form') {
    event.preventDefault();
    const code = $('#room-code').value.trim().toUpperCase();
    if (code.length !== 6) { toast('房间码是 6 位字母或数字。'); return; }
    send('join', { code });
  } else if (event.target.id === 'chat-form') {
    event.preventDefault();
    if (send('chat', { text: state.chatDraft })) {
      state.chatDraft = '';
      $('#chat-input').value = '';
    }
  }
});

document.addEventListener('input', event => {
  if (event.target.id === 'chat-input') state.chatDraft = event.target.value;
  if (event.target.id === 'player-name' && state.draft) {
    state.draft.name = event.target.value;
    $('#preview-name').textContent = sanitizeName(state.draft.name);
  }
  if (event.target.id === 'raise-range') updateRaise(event.target.value);
  if (event.target.id === 'room-code') event.target.value = event.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '');
});
document.addEventListener('change', event => {
  if (event.target.id === 'preview-event') state.preview = event.target.value;
  if (event.target.id === 'raise-number') updateRaise(event.target.value);
});
document.addEventListener('keydown', event => {
  if (state.roster || state.careerOpen || state.table?.career?.question) {
    if (event.key === 'Escape') { state.roster = state.careerOpen = false; render(); }
    return;
  }
  if (state.picking) {
    if (event.key === 'Escape') { state.picking = null; render(); }
    return;
  }
  if (event.key === 'Escape' && state.inspect && !$('#modal-root').children.length) {
    state.inspect = null;
    $('.table-detail')?.remove();
    return;
  }
  if (event.key === 'Escape' && state.sceneOnly) {
    state.sceneOnly = false;
    render();
    return;
  }
  if (event.repeat || event.ctrlKey || event.metaKey || event.altKey || $('#modal-root').children.length
    || /INPUT|TEXTAREA|SELECT/.test(event.target.tagName) || event.target.isContentEditable) return;
  const action = ({ f: 'fold', c: state.table?.legal?.canCheck ? 'check' : 'call', r: 'raise', a: 'allin' })[event.key.toLowerCase()];
  if (action && state.table?.legal && (!['raise', 'allin'].includes(action) || state.table.legal.canRaise)) {
    event.preventDefault();
    submitAction(action);
  }
});
$('#modal-root').addEventListener('close', () => {
  $('#modal-root').innerHTML = '';
  state.draft = null;
  document.body.classList.remove('modal-open');
}, true);

function tick() {
  const now = Date.now() + state.clockOffset;
  const turnSeconds = Math.max(0, Math.ceil(((state.actionDeadline || now) - now) / 1000));
  document.querySelectorAll('[data-turn-seconds]').forEach(element => { element.textContent = turnSeconds; });
  document.querySelectorAll('[data-next-seconds]').forEach(element => {
    element.textContent = Math.max(0, Math.ceil(((state.nextHandAt || now) - now) / 1000));
  });
  const track = $('#turn-time-fill');
  if (track) track.style.width = `${Math.max(0, Math.min(100, (state.actionDeadline - now) / state.room.actionMs * 100))}%`;
  document.querySelectorAll('[data-until]').forEach(element => { element.hidden = Number(element.dataset.until) < now; });
}

const cafe = new UnifiedScene($('#cafe-stage'), {
  paused: readStored('ppc-scene-paused', null),
  onChange: updateSceneControls,
});
window.addEventListener('pagehide', () => { cafe.setActive(false); roomScene?.setActive(false); });
window.addEventListener('pageshow', () => { cafe.setActive(!state.room); roomScene?.setActive(Boolean(state.room)); });
rotatePhone.addEventListener('change', () => {
  if (state.room) render();
  else if (pendingPractice && !rotatePhone.matches) {
    const config = pendingPractice === true ? { practice: true, mode: state.mode } : pendingPractice;
    pendingPractice = false;
    if (!send('create', config)) render();
  }
});
drawSkyline($('#skyline'));
window.addEventListener('resize', () => drawSkyline($('#skyline')));
setInterval(tick, 200);
// Characters are drawn from one small atlas; without it avatars fall back to the custom pixel painter.
await loadCharacterAtlas().catch(error => console.error('Character art could not load:', error));
updateHeader();
render();
connect();
