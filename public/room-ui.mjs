import { BOT_LEVELS, CHARACTERS, cardInfo, roleOf } from './model.mjs';
import { actorMarkup, avatarMarkup, escape, formatChips } from './ui.mjs';
import { seatLayout, boardLayout } from './room-layout.mjs';
import { drawCourt, hasCharacterAtlas } from './characters.mjs';
import { paintChips } from './chips.mjs';
import { careerHud, secondBoard } from './career-ui.mjs';
import { CELL, STAGE } from './actor-art.mjs';
import { coachHud } from './coach-ui.mjs';
import { handOutcome, isWinningCard } from './client-state.mjs';
import { BACKDROPS, backdropPreview } from './room-backdrops.mjs';

const ACTION_LABELS = {
  fold: '弃牌', check: '过牌', call: '跟注', raise: '加注', bet: '下注',
  allIn: '全下', smallBlind: '小盲', bigBlind: '大盲',
};
// Colour family of each action tag above a player's head, as in the table mockup.
const ACTION_TONES = { fold: 'fold', check: 'call', call: 'call', raise: 'raise', bet: 'raise', allIn: 'allin', smallBlind: 'blind', bigBlind: 'blind' };
const PHASE_LABELS = { lobby: '等待入座', preflop: '翻牌前', flop: '翻牌', turn: '转牌', river: '河牌', showdown: '本手结算' };
const placeAt = point => `left:${point.left}%;top:${point.top}%`;

function pips({ rank, suit }) {
  const outer = rank === 4 || rank === 5 ? [18, 82] : rank <= 8 ? [18, 50, 82] : [14, 38, 62, 86];
  const center = { 2: [20, 80], 3: [20, 50, 80], 5: [50], 7: [34], 8: [34, 66], 9: [50], 10: [26, 74] };
  const pip = (x, y) => `<i style="left:${x}%;top:${y}%;--flip:${y > 50 ? 180 : 0}deg">${suit}</i>`;
  return `<span class="card-pips">${rank < 4 ? '' : outer.map(y => pip(31, y) + pip(69, y)).join('')}${(center[rank] || []).map(y => pip(50, y)).join('')}</span>`;
}

function cardMarkup(state, card, playerId) {
  const extra = isWinningCard(state, card, 'main', playerId) ? 'winning-card' : '';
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
const PAYMENT_MS = 1500;

function paymentMarkup(state, player, layout) {
  const now = Date.now() + state.clockOffset;
  const recent = (player.payments || []).filter(payment => now - payment.at < PAYMENT_MS);
  const position = player.id === state.playerId ? { left: 5, top: 89 } : layout.head;
  return recent.map(({ amount, at }, index) => {
    const age = Math.max(0, now - at);
    return `<b class="payment-pop" data-until="${at + PAYMENT_MS}" style="${placeAt(position)};--row:${recent.length - index - 1};animation-duration:${PAYMENT_MS}ms;animation-delay:-${age}ms">−${formatChips(amount)}</b>`;
  }).join('');
}

function contributionMarkup(player) {
  if (!player.inHand) return '';
  const amount = formatChips(player.totalBet);
  return `<span class="hand-total" aria-label="本手投入 ${amount}">投入 ${amount}</span>`;
}

// The newest chat line from a player floats over their seat for a few seconds; tick() hides it afterwards.
function chatBubbleMarkup(state, player, layout) {
  const now = Date.now() + state.clockOffset;
  const message = state.room.messages.findLast(item => item.playerId === player.id);
  if (!message?.at || now - message.at > CHAT_BUBBLE_MS) return '';
  return `<span class="chat-bubble" style="${placeAt(layout.head)}" data-until="${message.at + CHAT_BUBBLE_MS}">${escape(message.text)}</span>`;
}

function regularId(player) {
  const id = CHARACTERS[player.avatar.character - 1]?.id;
  return hasCharacterAtlas() || id === 'gto' ? id : null;
}

function figureMarkup(table, player, seat, layout, flags) {
  const { figure, side, mirror, layer, height, scale } = layout;
  const career = table.career && table.handNo && roleOf(player.role);
  const guest = career ? null : regularId(player) || 'custom';
  const posed = guest !== 'custom';
  const staged = posed || handOutcome(table, player);
  const canvas = staged ? actorMarkup(player, 'figure-avatar', { guest, mirror })
    : avatarMarkup(player.avatar, 'figure-avatar', { seated: true });
  const width = height * (posed ? CELL.width / CELL.height : 144 / 186);
  const breathe = ((performance.now() / 1000 + seat * .83) % 3.6).toFixed(2);
  const stage = staged ? `--sw:${height * STAGE.width / CELL.height};--sh:${height * STAGE.height / CELL.height};` : '';
  return `<div class="room-figure ${posed ? 'is-pose' : 'is-custom'} side-${side} ${flags}" data-seat="${seat}" data-side="${side}" data-layer="${layer}"
    style="${placeAt(figure)};--s:${scale};--w:${width};--h:${height};${stage}--d:-${breathe}s;z-index:${6 - layer}">${canvas}</div>`;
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

function seatMarkup(state, relative, player) {
  const layout = seatLayout(relative, state.table.players.length - 1);
  const table = state.table;
  const self = player.id === state.playerId;
  const acting = table.toAct === player.id;
  const winner = table.phase === 'showdown' && table.result.winners.some(item => item.id === player.id);
  const flags = `${acting ? 'acting' : ''} ${player.folded ? 'folded' : ''} ${winner ? 'winner' : ''} ${player.departed ? 'departed' : ''}`;
  const figure = self ? '' : figureMarkup(table, player, relative, layout, flags);
  const status = seatStatus(player, table, acting);
  const dealer = player.seat === table.dealerSeat && table.handNo;
  const role = player.role && roleOf(player.role);
  const tag = self ? '' : `<button class="seat-tag" type="button" aria-label="放大查看${escape(player.name)}的手牌和筹码" style="${placeAt(layout.label)}">
      <span class="tag-name">${player.position ? `<b class="seat-position">${escape(player.position)}</b> ` : ''}[${escape(player.name)}]${player.isBot ? '' : '<i class="player-dot"></i>'}</span>
      ${role ? `<span class="career-tag">${player.isBot ? '' : `<span>${role.characterName} · </span>`}${role.name}</span>` : ''}
      <span class="tag-chips">${formatChips(player.chips)}</span>
      ${contributionMarkup(player)}
      ${status.text ? `<span class="tag-action tone-${status.tone}">[${escape(status.text)}]</span>` : ''}
      ${acting ? '<span class="turn-bubble"><span data-turn-seconds>20</span></span>' : ''}
    </button>`;
  const hand = `<div class="hole-cards ${self ? 'my-cards' : ''}" ${self ? 'data-testid="my-cards"' : ''} style="${placeAt(layout.cards)}">${player.cards.map(card => cardMarkup(state, card, player.id)).join('')}</div>`;
  const wager = player.bet > 0 && table.phase !== 'showdown';
  const props = `<div class="seat-props side-${layout.side} ${flags}" data-seat="${relative}" data-player-id="${player.id}">
    ${self ? '' : hand}
    ${!self || wager ? `<div class="seat-stack" style="${placeAt(layout.bet)}">
      ${self ? '' : chipsMarkup(player.chips, 'reserve-stack')}
      ${wager ? `<span class="wager" aria-label="本轮投入 ${player.bet}">${formatChips(player.bet)}</span>` : ''}
    </div>` : ''}
    ${dealer ? `<span class="dealer-button" style="${placeAt(layout.dealer)}" title="庄家">D</span>` : ''}
  </div>`;
  const hud = `<div class="room-seat side-${layout.side} ${self ? 'hero self' : ''} ${flags}" data-seat="${relative}" data-player-id="${player.id}" data-testid="player-seat">
    ${!self && player.display ? `<span class="skill-effect" style="${placeAt(layout.head)}">${escape(player.display)}</span>` :
      !self && !table.result && player.effect ? `<span class="skill-effect" style="${placeAt(layout.head)}" data-until="${player.effect.until}">✦ ${escape(player.effect.text)}</span>` : ''}
    ${player.reaction ? `<span class="reaction" style="${placeAt(layout.head)}" data-until="${player.reaction.until}">${escape(player.reaction.emoji)}</span>` : ''}
    ${chatBubbleMarkup(state, player, layout)}
    ${paymentMarkup(state, player, layout)}
    ${self ? hand : tag}
  </div>`;
  return { figure, props, hud };
}

export function inspectMarkup(state) {
  if (!state.inspect) return '';
  const player = state.table.players.find(p => p.id === state.inspect);
  if (!player && state.inspect !== 'pot') return '';
  const amount = player ? player.chips : state.table.pot;
  const cards = player ? player.cards : state.table.board;
  const role = player?.role && roleOf(player.role);
  const character = role && !player.isBot ? ` · ${role.characterName}` : '';
  const caption = player ? `${escape(player.name)}${character} · 剩余 ${formatChips(amount)}` : `底池 ${formatChips(amount)}`;
  return `<button type="button" class="table-detail" aria-label="关闭放大视图">
    <span>${caption}${player?.inHand ? ` · 本手投入 ${formatChips(player.totalBet)}` : ''}${player?.bet && state.table.phase !== 'showdown' ? ` · 本轮投入 ${formatChips(player.bet)}` : ''}</span>
    <span class="detail-cards">${cards.map(card => cardMarkup(state, card, player?.id)).join('')}${chipsMarkup(amount)}</span>
    <span class="detail-close">×</span></button>`;
}

function boardMarkup(state) {
  const table = state.table;
  const layout = boardLayout();
  if (table.phase === 'lobby') return '';
  return `<div class="pot-display" style="${placeAt(layout.pot)}">${table.pot ? chipsMarkup(table.pot, 'pot-chips') : ''}<strong>${table.phase === 'showdown' ? '本手底池' : '底池'}: ${formatChips(table.pot)}</strong></div>
    <div class="room-board" style="${placeAt(layout.board)}"><div class="community-cards ${table.board.length === 6 ? 'six-board' : ''}" data-testid="board">${Array.from({ length: Math.max(5,table.board.length) }, (_, index) => cardMarkup(state, table.hiddenRiver && index === 4 ? null : table.board[index])).join('')}</div></div>`;
}

function tableNotice(state, me) {
  const table = state.table;
  const layout = boardLayout();
  if (table.phase === 'lobby') {
    const canStart = table.canStart;
    return `<div class="table-lobby" style="${placeAt(layout.board)}"><span class="felt-spade">♠</span><h2>牌桌已经准备好了</h2><p>${table.career ? '2 人即可开局，发牌后显示对手的职业造型。' : '邀请朋友，或添加机器人。2 人即可开局。'}</p>
      ${state.room.hostId === state.playerId ? `<button class="button primary" data-action="start" data-testid="start-hand" ${canStart ? '' : 'disabled'}>开始发牌 <span>→</span></button>` : '<span class="waiting-label">等房主开始发牌</span>'}
      <span class="felt-brand">PIXEL POKER CLUB</span></div>`;
  }
  const result = table.result;
  if (!result) return '';
  const focused = state.winningHands[state.focusHand];
  const names = result.winners.map(winner => `${escape(winner.name)} +${formatChips(winner.amount)}`).join(' / ');
  const hands = focused ? `${escape(focused.playerName)} · ${escape(focused.name)}`
    : [...new Set(result.winners.map(winner => winner.handName))].map(escape).join(' · ');
  const outcome = !table.career && !table.coach && handOutcome(table, me);
  const reaction = outcome ? `<div class="hero-reaction ${outcome}">${actorMarkup(me, 'hero-actor', { guest: regularId(me) || 'custom' })}
    <span>你 · ${outcome === 'win' ? '赢牌' : '输牌'}</span></div>` : '';
  return `${reaction}<div class="result-banner" style="${placeAt(layout.result)}" data-testid="hand-result"><span class="result-star">✦</span>
    <div><strong>${names}</strong><span>${hands}${result.pots.length > 1 ? ` · ${result.pots.length} 个底池分别结算` : ''}</span>${secondBoard(state)}</div>
    ${state.winningHands.length > 1 ? `<button data-action="focus-hand">${focused ? `${state.focusHand + 1}/${state.winningHands.length} ›` : '逐手看 ›'}</button>` : ''}
  </div>`;
}

// Bottom-left: the player's own stack, name and what their hand is doing.
function heroPanelMarkup(table, me) {
  const hint = table.myDrawHint;
  const hand = me.folded ? '已弃牌' : [table.myHandName, hint].filter(Boolean).join(' · ') || (me.cards.length ? '等公共牌' : '等待发牌');
  return `<section class="hero-panel" aria-label="我的筹码与牌型">
    ${chipsMarkup(me.chips, 'hero-chips')}
    <div class="hero-lines"><span class="hero-name">${escape(me.name)} <small>你</small>${me.seat === table.dealerSeat && table.handNo ? '<i class="dealer-mini">D</i>' : ''}</span>
      <span>我的筹码：<b class="gold">${formatChips(me.chips)}</b></span>
      ${contributionMarkup(me)}
      <span>牌型：<b>${escape(hand)}</b></span></div>
  </section>`;
}

export function raiseLabel({ table, raiseTo }) {
  const label = raiseTo === table.legal.maxRaiseTo ? '全下' : table.currentBet ? '加注至' : '下注';
  return `${label} <span id="raise-button-amount">${formatChips(raiseTo)}</span> <kbd>R</kbd>`;
}

function dockMarkup(state, me) {
  const table = state.table;
  if (table.career?.question || table.career?.complete) return '';
  const legal = table.legal;
  if (table.coach && table.result) {
    return `<div class="action-dock idle-dock">
      <button class="pixel-button compact tone-dark" data-action="coach-review">本手复盘</button>
      <button class="pixel-button compact tone-call" data-action="start">下一手 →</button></div>`;
  }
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
  const disabled = state.pendingAction || !state.connected ? 'disabled' : '';
  const raiseOff = !legal.canRaise ? 'disabled' : disabled;
  const limits = `min="${legal.minRaiseTo}" max="${legal.maxRaiseTo}" ${raiseOff}`;
  return `<div class="action-dock active-dock" data-testid="action-dock">
    <div class="your-turn-label"><span class="live-dot"></span><strong>轮到你</strong><span>${legal.canCheck ? '可以过牌' : `跟注 ${formatChips(legal.callAmount)}`} · 底池 ${formatChips(table.pot)}</span>${table.coach ? '' : '<div class="turn-time-track"><i id="turn-time-fill"></i></div>'}</div>
    <div class="action-grid">
      <button class="pixel-button tone-fold" data-action="poker-fold" data-testid="fold" ${disabled}>弃牌<kbd>F</kbd></button>
      <button class="pixel-button tone-call" data-action="${legal.canCheck ? 'poker-check' : 'poker-call'}" data-testid="check-call" ${disabled}>${legal.canCheck ? '过牌' : '跟注'}<small>${legal.canCheck ? 'CHECK' : formatChips(legal.callAmount)}</small><kbd>C</kbd></button>
      <div class="raise-box ${!legal.canRaise ? 'unavailable' : ''}">
        <button class="pixel-button tone-raise" data-action="poker-raise" data-testid="raise" ${raiseOff}>${raiseLabel(state)}</button>
        <button class="adjust-raise" data-action="adjust-raise" aria-controls="raise-tools" aria-expanded="${state.raiseOpen}" ${raiseOff}>调额</button>
        <div id="raise-tools">
          <div class="bet-input-row">
            <span>${formatChips(legal.minRaiseTo)}</span>
            <input id="raise-range" aria-label="加注总额" type="range" ${limits} value="${state.raiseTo}">
            <span>${formatChips(legal.maxRaiseTo)}</span>
            <label class="sr-only" for="raise-number">本轮总额</label>
            <input id="raise-number" type="number" ${limits} value="${escape(state.raiseDraft ?? state.raiseTo)}">
          </div>
          <div class="bet-presets"><button data-preset="min" ${raiseOff}>最小</button><button data-preset="half" ${raiseOff}>½池</button><button data-preset="pot" ${raiseOff}>底池</button></div>
        </div>
      </div>
      <button class="pixel-button tone-allin" data-action="poker-allin" data-testid="all-in" ${raiseOff}>全下<small>ALL-IN</small><kbd>A</kbd></button>
    </div>
  </div>`;
}

export function backdropPicker(selected) {
  return `<div class="backdrop-picker">${BACKDROPS.map(({ id, name, detail }) =>
    `<button data-backdrop-choice="${id}" aria-pressed="${id === selected}">
      <img src="${backdropPreview(id)}" alt="" width="320" height="135">
      <strong>${name}</strong><small>${detail}</small>
    </button>`).join('')}</div>`;
}

export function renderRoom(state) {
  const { table } = state;
  const me = table.players.find(player => player.id === state.playerId);
  const clockwise = player => (player.seat - me.seat + 10) % 10;
  const seats = [...table.players].sort((a, b) => clockwise(a) - clockwise(b))
    .map((player, index) => seatMarkup(state, index, player));
  return `<section class="room-view immersive ${seats.length > 5 ? 'compact-table' : 'classic-table'} ${seats.length % 2 === 0 ? 'center-seat' : ''}" data-mode="wide">
    <div class="room-viewport">
      <div class="table-scene room-stage" data-mode="wide" data-turn-id="${escape(table.turnId)}" data-hand="${table.handNo}" data-phase="${table.phase}">
        <div class="room-background" aria-hidden="true"></div>
        <div class="room-figures" aria-hidden="true">${seats.map(seat => seat.figure).join('')}</div>
        <div class="room-table" aria-hidden="true"><div class="arm-layer"></div></div>
        <div class="room-props">${boardMarkup(state)}${seats.map(seat => seat.props).join('')}</div>
        <div class="room-overlay">
          <div class="seat-hud">${seats.map(seat => seat.hud).join('')}${tableNotice(state, me)}</div>
          ${inspectMarkup(state)}
          ${heroPanelMarkup(table, me)}
          ${dockMarkup(state, me)}
        </div>
      </div>
    </div>
    ${roomToolbar(state)}
    ${table.coach ? coachHud(state) : ''}
    ${table.career ? careerHud(state, me) : ''}
    <div class="reconnect-banner" id="reconnect-banner" ${state.connected ? 'hidden' : ''}>正在重新连接，座位和牌局会为你保留。${state.stopped ? '请刷新页面切换到此窗口。' : ''}</div>
    ${roomSocial(state)}
  </section>`;
}

function roomToolbar({ table, room, playerId, sound }) {
  const host = room.hostId === playerId;
  const soundLabel = sound ? '关闭声音' : '开启声音';
  return `<div class="room-toolbar">
      <div class="room-title"><span class="room-backdrop-icon">♠</span><div><span class="eyebrow small">${room.practice ? 'PRACTICE' : 'FRIENDS'}</span><h1>${room.practice ? '单人练习桌' : '今晚的好友局'} <span class="room-code" data-testid="room-code">${table.coach ? 'GTO 教学' : escape(room.code)}</span></h1>
        <div class="room-hud"><span>盲注 ${table.smallBlind}/${table.bigBlind}</span><span>第 ${String(table.handNo).padStart(2, '0')} 手</span><span class="table-street">${PHASE_LABELS[table.phase]}${table.phase === 'lobby' ? '' : ` · ${table.board.length}/5`}</span>${host ? '<span class="host-chip">✦ 房主</span>' : ''}</div>
        <button class="backdrop-toggle" data-action="backdrops" aria-haspopup="dialog" aria-label="切换牌桌背景">场景<span></span> ▾</button>
      </div></div>
      <div class="room-toolbar-actions">
        ${table.coach ? `<span class="room-count"><b data-testid="player-count">${table.players.length}/6</b> 人 · 不限时</span>` : `<span class="room-count"><i class="live-dot"></i><b data-testid="player-count">${table.players.length}/10</b> 人${room.botLevel ? ` · <span data-testid="bot-level">AI ${BOT_LEVELS[room.botLevel]}</span>` : ''}</span>
          <button class="pixel-button compact tone-dark" data-action="copy-link" data-testid="copy-link">邀请朋友</button>
          ${host && table.players.length < 10 ? '<button class="pixel-button compact tone-dark" data-action="add-bot" data-testid="add-bot">＋ 机器人</button><button class="icon-button fill-bots" data-action="fill-bots" data-testid="fill-bots" title="补满到 10 人" aria-label="补满到十人">10</button>' : ''}`}
        <button class="icon-button" data-action="toggle-sound" title="${soundLabel}" aria-label="${soundLabel}">${sound ? '♪' : '♪̸'}</button>
        <button class="icon-button" data-action="help" title="玩法小抄" aria-label="玩法小抄">?</button>
        <button class="icon-button" data-action="fullscreen" data-testid="fullscreen" title="全屏" aria-label="切换全屏">⛶</button>
        <button class="icon-button" data-action="leave-prompt" title="离开牌桌" aria-label="离开牌桌">↗</button>
      </div>
    </div>`;
}

function roomSocial(state) {
  const { room, table } = state;
  return `<aside class="room-social ${state.socialOpen ? 'open' : ''}" data-tab="${state.socialTab}" aria-label="聊天与牌局动态">
      <div class="social-log">
        <div class="social-tabs" role="tablist">${[['chat', '聊天'], ['log', '动态']].map(([key, text]) => `<button role="tab" data-social-tab="${key}" aria-selected="${state.socialTab === key}">${text}</button>`).join('')}</div>
        <div class="chat-messages" id="chat-messages">${room.messages.length ? room.messages.slice(-12).map(message => `<div class="chat-message"><strong>${escape(message.name)}</strong><span>${escape(message.text)}</span></div>`).join('') : '<p class="chat-empty">好牌不一定常有，好朋友一直都在。</p>'}</div>
        <div class="history-list" id="history-list">${table.log.slice(-12).map(entry => `<div class="history-entry ${entry.kind}"><i></i><span>${escape(entry.text)}</span></div>`).join('')}</div>
      </div>
      <div class="social-head"><button class="social-toggle" data-action="toggle-social" aria-expanded="${state.socialOpen}">${state.socialOpen ? '收起 ▴' : '聊天 · 动态 ▾'}</button><div class="emote-tray" aria-label="快捷表情">${['👏', '😮', '😎', '❤️', '🤔', '☕'].map(emoji => `<button data-emote="${emoji}" aria-label="发送${emoji}" title="发送表情">${emoji}</button>`).join('')}</div></div>
      <form id="chat-form"><label class="sr-only" for="chat-input">聊天消息</label><input id="chat-input" maxlength="100" placeholder="说点什么… ↵ 会冒在你的座位上" autocomplete="off" value="${escape(state.chatDraft)}"><button type="submit" aria-label="发送聊天消息">↑</button></form>
    </aside>`;
}

export function paintRoomDetails(root) {
  root.querySelectorAll('canvas[data-court]').forEach(canvas => drawCourt(canvas.getContext('2d'), canvas.dataset.court, canvas.width, canvas.height));
  root.querySelectorAll('canvas[data-chips]').forEach(canvas => paintChips(canvas, Number(canvas.dataset.chips)));
}
