import { DEFAULT_AVATAR, AVATAR_LIMITS, sanitizeAvatar, sanitizeName, ENERGY, SKILLS } from './model.mjs';
import { $, escape, formatChips, paintAvatars } from './ui.mjs';
import { createState, readStored, store, saveSeatToken, applyTableState, actionPayload, skillPayload, clampRaise, raisePreset, inviteLinks } from './client-state.mjs';
import { createClient } from './client.mjs';
import { renderHome } from './home-ui.mjs';
import { openEditor, refreshEditor, savedLooksMarkup } from './editor-ui.mjs';
import { renderRoom, inspectMarkup, paintRoomDetails } from './room-ui.mjs';
import { loadCharacterAtlas } from './characters.mjs';
import { roster } from './career-ui.mjs';
import { renderAvatar, drawSkyline } from './pixel.mjs';
import { UnifiedScene } from './unified-scene.mjs';
import { RoomScene, placeForearms, shadeSeatedFigure } from './room-scene.mjs';

const state = createState();
let toastTimer;
let audio;
let initialRoomCode = new URLSearchParams(location.search).get('room')?.trim().toUpperCase() || '';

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
  if (!state.welcomed || !client.send({ type, ...payload })) {
    toast('还在连接天台，请稍等一下。');
    return false;
  }
  return true;
}

function updateConnection() {
  const element = $('#connection');
  element.classList.toggle('online', state.connected && state.welcomed);
  element.classList.toggle('offline', !state.connected);
  element.lastElementChild.textContent = state.connected && state.welcomed ? '已连接' : state.stopped ? '连接已暂停' : '正在重连';
  document.body.classList.toggle('disconnected', !state.connected);
  const banner = $('#reconnect-banner');
  if (banner) banner.hidden = state.connected;
}

function onMessage(message) {
  if (message.type === 'welcome') {
    state.lanHosts = message.lanHosts ?? [];
    state.partyEnabled = Boolean(message.partyEnabled);
    state.careerEnabled = Boolean(message.careerEnabled);
    state.token = message.token;
    state.playerId = message.playerId;
    state.profile = message.profile;
    state.welcomed = true;
    saveSeatToken(state.token);
    store('ppc-profile', state.profile);
    updateHeader();
    updateConnection();
    const requested = initialRoomCode;
    initialRoomCode = '';
    if (requested && requested !== message.roomCode) {
      send('join', { code: requested });
    } else if (!message.roomCode) {
      state.room = null;
      state.table = null;
      render();
    }
  } else if (message.type === 'state') {
    const cue = applyTableState(state, message, Date.now());
    history.replaceState(null, '', `?room=${encodeURIComponent(state.room.code)}`);
    if (cue) sound(cue);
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
    if (!state.room && new URLSearchParams(location.search).has('room')) {
      history.replaceState(null, '', location.pathname);
      state.joinOpen = true;
      render();
      $('#room-code')?.focus();
    }
    toast(message.message);
    if (state.room) render();
  }
}

const client = createClient({
  hello: () => ({ type: 'hello', token: state.token, ...state.profile }),
  onMessage,
  onConnection(connected, stopped) {
    state.connected = connected;
    state.welcomed = false;
    state.stopped = stopped;
    if (!connected) state.pendingAction = false;
    if (stopped) toast('你已在另一个标签页连接。刷新当前页面可以切换回来。');
    updateConnection();
  },
});

function updateHeader() {
  $('#header-name').textContent = state.profile.name;
  renderAvatar($('#header-avatar'), state.profile.avatar);
}

function updateSceneControls() {
  const control = $('[data-action="toggle-scene-motion"]');
  if (!control) return;
  control.setAttribute('aria-pressed', String(!cafe.paused));
  control.querySelector('[data-motion-label]').textContent = cafe.paused ? '播放动效' : '暂停动效';
  control.querySelector('[data-motion-icon]').textContent = cafe.paused ? '▷' : 'Ⅱ';
}

const rotatePhone = matchMedia('(orientation: portrait) and (pointer: coarse), (orientation: portrait) and (max-width: 760px)');
let pendingPractice = false;
let roomScene = null;

function mountRoomScene() {
  const stage = $('.room-stage');
  if (!stage) { roomScene?.setActive(false); return; }
  roomScene ||= new RoomScene(cafe);
  roomScene.mount(stage);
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
  $('#app').innerHTML = rotate ? rotationNotice() : state.room ? renderRoom(state) : renderHome(state, initialRoomCode);
  if (state.roster && !rotate) $('#app').insertAdjacentHTML('beforeend', roster(state));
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
  const payload = actionPayload(state, action);
  if (payload && send('action', payload)) {
    state.pendingAction = true;
    document.querySelectorAll('.action-grid button').forEach(button => { button.disabled = true; });
  }
}

function updateRaise(value) {
  const legal = state.table?.legal;
  if (!legal?.canRaise) return;
  const number = Number(value);
  if (!Number.isFinite(number)) return;
  state.raiseTo = clampRaise(legal, number);
  $('#raise-number').value = state.raiseTo;
  $('#raise-range').value = state.raiseTo;
  const button = $('[data-action="poker-raise"]');
  button.innerHTML = `${state.raiseTo === legal.maxRaiseTo ? '全下' : state.table.currentBet ? '加注至' : '下注'} <span id="raise-button-amount">${formatChips(state.raiseTo)}</span> <kbd>R</kbd>`;
}

async function copyInvite() {
  if (!state.welcomed) return toast('连接恢复后再邀请朋友。');
  const room = state.room;
  if (room.inviteError) return toast(room.inviteError);
  const links = inviteLinks(location.origin, room.code, state.lanHosts);
  const code = `<p>房间码：<b>${escape(room.code)}</b></p>`;
  const done = '<button class="button primary" data-action="close-modal">完成</button>';
  if (!links.length) {
    const link = escape(`${location.origin}/?room=${encodeURIComponent(room.code)}`);
    openSimpleModal('本机邀请', `${code}
      <p>用新标签页作为另一位玩家入座，或复制下方链接到新的浏览器窗口。</p>
      <input class="invite-link-input" aria-label="本机邀请链接" readonly value="${link}">
      <p class="muted">仅限这台电脑。其他设备加入请参考 README 的「局域网邀请」。</p>`,
      `<a class="button primary" href="${link}" target="_blank" rel="noopener">在新标签页加入 ↗</a>`);
    $('.invite-link-input').addEventListener('click', event => event.target.select());
    $('.simple-footer a').addEventListener('click', event => event.currentTarget.closest('dialog').close());
    return;
  }
  const localNetwork = /^(?:10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.)/.test(new URL(links[0]).hostname);
  const hint = localNetwork ? '只适用于能访问这台电脑的同一局域网。' : '好友打开链接即可加入当前房间。';
  if (links.length === 1 && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(links[0]);
      toast(`邀请链接已复制，房间码 ${room.code}。${hint}`);
      return;
    } catch (error) {
      if (error.name !== 'NotAllowedError') console.warn('复制邀请链接失败：', error);
    }
  }
  const instruction = links.length > 1 ? '检测到多个网络，请选择与好友同一网络的地址。' : '浏览器无法自动复制，请手动复制链接。';
  openSimpleModal('邀请朋友', `${code}<p>${instruction}</p>
    ${links.map(link => `<input class="invite-link-input" aria-label="邀请链接" readonly value="${escape(link)}">`).join('')}
    <p class="muted">${hint}</p>`, done);
  const inputs = document.querySelectorAll('.invite-link-input');
  inputs.forEach(input => input.addEventListener('click', () => input.select()));
  if (inputs.length === 1) inputs[0].select();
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
    $('.room-overlay').insertAdjacentHTML('beforeend', inspectMarkup(state));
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
    refreshEditor(state);
    return;
  }
  if (target.dataset.tab && state.draft) {
    state.tab = target.dataset.tab;
    document.querySelectorAll('[data-tab]').forEach(button => {
      button.classList.toggle('selected', button.dataset.tab === state.tab);
      button.setAttribute('aria-selected', String(button.dataset.tab === state.tab));
    });
    refreshEditor(state);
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
    updateRaise(raisePreset(state.table, target.dataset.preset));
    return;
  }
  const action = target.dataset.action;
  if (action?.startsWith('poker-')) { submitAction(action.slice(6)); return; }
  switch (action) {
    case 'toggle-ranking': state.viewFinalHand = !state.viewFinalHand; render(); break;
    case 'focus-hand':
      state.focusHand = state.focusHand + 1 === state.winningHands.length ? -1 : state.focusHand + 1;
      render();
      break;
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
    case 'edit-avatar': openEditor(state); break;
    case 'close-modal': closeModal(); break;
    case 'help': showHelp(); break;
    case 'toggle-sound': state.sound = !state.sound; store('ppc-sound', state.sound); sound(); render(); break;
    case 'random-avatar':
      for (const [key, count] of Object.entries(AVATAR_LIMITS)) state.draft.avatar[key] = Math.floor(Math.random() * count);
      refreshEditor(state);
      break;
    case 'reset-avatar': state.draft.avatar = { ...DEFAULT_AVATAR }; refreshEditor(state); break;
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
      if (look) { state.draft.avatar = sanitizeAvatar(look); refreshEditor(state); }
      else toast('这个位置还是空的，先存入一个造型吧。');
      break;
    }
    case 'store-look':
      state.looks[Number(target.dataset.index)] = { ...state.draft.avatar };
      store('ppc-looks', state.looks);
      $('#saved-looks').innerHTML = savedLooksMarkup(state);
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
    const value = rule.input === 'amount' ? event.target.elements.amount.valueAsNumber : event.submitter?.value;
    const payload = skillPayload(state.table.turnId, rule, value);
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
  onChange() { updateSceneControls(); roomScene?.sync(); },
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
client.connect();
