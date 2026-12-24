// Browser entry point: connect the single client and scene clock to replaceable DOM views.
import { $, paintAvatars } from './ui.mjs';
import { createState, readStored, store, saveSeatToken, applyTableState, resetRoom } from './client-state.mjs';
import { createClient } from './client.mjs';
import { closeModal, copyInvite, leavePrompt, openSimpleModal, showHelp, toast } from './dialogs.mjs';
import { renderHome } from './home-ui.mjs';
import { openEditor } from './editor-ui.mjs';
import { renderRoom, paintRoomDetails, backdropPicker } from './room-ui.mjs';
import { bindTableControls, scrollSocial, tick } from './table-controls.mjs';
import { loadCharacterAtlas } from './characters.mjs';
import { roster } from './career-ui.mjs';
import { loadCareerArt } from './career-art.mjs';
import { bindActorScene } from './career-scene.mjs';
import { lessonPicker } from './coach-ui.mjs';
import { renderAvatar } from './pixel.mjs';
import { UnifiedScene } from './unified-scene.mjs';
import { RoomScene, placeForearms } from './room-scene.mjs';

const state = createState();
let audio;
let initialRoomCode = new URLSearchParams(location.search).get('room')?.trim().toUpperCase() || '';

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

function returnHome() {
  resetRoom(state);
  initialRoomCode = '';
  history.replaceState(null, '', location.pathname);
  closeModal(state);
  render();
}

function openCareerPreview() {
  if (location.hash !== '#careers' || !state.careerEnabled || state.room) return;
  state.roster = true;
  history.replaceState(null, '', location.pathname + location.search);
}

function onMessage(message) {
  if (message.type === 'welcome') {
    state.lanHosts = message.lanHosts ?? [];
    state.coachEnabled = Boolean(message.coachEnabled);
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
      openCareerPreview();
      if (state.room) returnHome();
      else render();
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
    returnHome();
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

function saveProfile(profile) {
  state.profile = profile;
  store('ppc-profile', profile);
  send('profile', profile);
  closeModal(state);
  updateHeader();
  render();
  toast('新造型已保存，今晚就这样上桌。');
}

function updateSceneControls() {
  for (const control of document.querySelectorAll('[data-action="toggle-scene-motion"]')) {
    control.setAttribute('aria-pressed', String(!cafe.paused));
    control.querySelector('[data-motion-label]').textContent = cafe.paused ? '播放动效' : '暂停动效';
    control.querySelector('[data-motion-icon]').textContent = cafe.paused ? '▷' : 'Ⅱ';
  }
}

const rotatePhone = matchMedia('(orientation: portrait) and (pointer: coarse), (orientation: portrait) and (max-width: 760px)');
let pendingPractice = false;
let roomScene = null;

async function prepareCareerArt() {
  state.careerArt = 'loading';
  try {
    await loadCareerArt();
    state.careerArt = 'ready';
  } catch (error) {
    state.careerArt = 'error';
    console.error('Career art could not load:', error);
  }
  if (state.roster || state.table?.career) render();
}

function retryCareerArt() {
  if (state.careerArt !== 'error') return;
  state.careerArt = 'idle';
  if (state.roster || state.table?.career) render();
}

function mountRoomScene() {
  const stage = $('.room-stage');
  if (!stage) { roomScene?.setActive(false); return; }
  roomScene ||= new RoomScene(cafe, readStored('ppc-room-backdrop', null));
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
  cafe.overlay = null;
  if ((state.roster || state.table?.career) && state.careerArt === 'idle') prepareCareerArt();
  const active = document.activeElement;
  const focusId = active?.id;
  const selection = active instanceof HTMLInputElement && active.type === 'text'
    ? [active.selectionStart, active.selectionEnd] : null;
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
  placeForearms($('#app'));
  if (state.roster || state.table) {
    cafe.overlay = bindActorScene($('#app'), state, cafe.elapsed);
    cafe.overlay?.(cafe.elapsed, cafe.paused);
  }
  if (!state.room || state.roster) updateSceneControls();
  if (state.socialOpen) scrollSocial();
  if (focusId && document.getElementById(focusId)) {
    const element = document.getElementById(focusId);
    element.focus({ preventScroll: true });
    if (selection) element.setSelectionRange(...selection);
  }
  tick(state);
}

function launch(config) {
  if (config.mode === 'classic') config.botLevel = state.botLevel;
  if (config.practice && rotatePhone.matches) {
    pendingPractice = config;
    render();
  } else send('create', config);
}

document.addEventListener('click', event => {
  const target = event.target.closest('button');
  if (!target || target.disabled) return;
  if (target.dataset.backdropChoice) {
    const id = target.dataset.backdropChoice;
    const preview = target.querySelector('img');
    closeModal(state);
    roomScene.setBackdrop(id, preview).then(applied => {
      if (applied) {
        store('ppc-room-backdrop', roomScene.selected.id);
        if (!roomScene.paint) toast('已显示静态场景，重新选择可重试动效。');
      } else if (applied === false) toast('场景加载失败，请稍后重试。');
    });
    return;
  }
  if (target.dataset.role) {
    state.careerPick = target.dataset.role;
    render();
    $(`[data-role="${state.careerPick}"]`)?.focus({ preventScroll: true });
    return;
  }
  if (target.dataset.demo && state.roster) {
    state.careerDemo = target.dataset.demo;
    render();
    $(`[data-demo="${state.careerDemo}"]`)?.focus({ preventScroll: true });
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
  const action = target.dataset.action;
  switch (action) {
    case 'coach-select':
      openSimpleModal('GTO 教学 · 六人桌', lessonPicker(), '<span>不限时 · 逐手复盘 · 仅用虚拟筹码</span>');
      break;
    case 'coach-play': {
      const position = $('#coach-position').value;
      closeModal(state);
      launch({ practice: true, mode: 'gto', position });
      break;
    }
    case 'coach-hint': state.coachHint = !state.coachHint; render(); break;
    case 'coach-review':
      state.reviewOpen = !state.reviewOpen;
      state.reviewIndex = state.decisionIndex = 0;
      render();
      break;
    case 'coach-step': state.decisionIndex = Number(target.dataset.index); render(); break;
    case 'toggle-ranking': state.viewFinalHand = !state.viewFinalHand; render(); break;
    case 'career-select': state.careerDemo = 'idle'; state.roster = true; render(); break;
    case 'retry-career-art': retryCareerArt(); break;
    case 'career-close': state.roster = false; render(); break;
    case 'career-confirm':
      state.roster = false; send('career', { role: state.careerPick }); break;
    case 'career-play':
    case 'career-friends': {
      const practice = action === 'career-play';
      const config = { practice, mode: 'career', role: state.careerPick, preview: practice ? state.preview : null };
      state.roster = false;
      launch(config);
      break;
    }
    case 'career-skill': state.careerOpen = !state.careerOpen; state.inspect = null; render(); break;
    case 'home': if (state.room) leavePrompt(state); else render(); break;
    case 'practice': launch({ practice: true, mode: 'classic' }); break;
    case 'cancel-practice': pendingPractice = false; render(); break;
    case 'create': launch({ practice: false, mode: 'classic' }); break;
    case 'toggle-join':
      state.joinOpen = !state.joinOpen;
      render();
      if (state.joinOpen) $('#room-code').focus();
      break;
    case 'backdrops':
      openSimpleModal('牌桌背景', backdropPicker(roomScene.selected?.id),
        `<span>仅自己可见 · 不影响牌局</span>
         <button class="button compact secondary" data-action="toggle-scene-motion"><i data-motion-icon></i><span data-motion-label></span></button>`);
      updateSceneControls();
      break;
    case 'toggle-scene-motion':
      cafe.setPaused(!cafe.paused);
      store('ppc-scene-paused', cafe.paused);
      break;
    case 'scene-view':
      state.sceneOnly = !state.sceneOnly;
      render();
      break;
    case 'copy-link': copyInvite(state); break;
    case 'leave-prompt': leavePrompt(state); break;
    case 'leave': send('leave'); break;
    case 'edit-avatar': openEditor(state, saveProfile); break;
    case 'close-modal': closeModal(state); break;
    case 'help': showHelp(state); break;
    case 'toggle-sound': state.sound = !state.sound; store('ppc-sound', state.sound); sound(); render(); break;
  }
});

document.addEventListener('submit', event => {
  if (event.target.id === 'join-form') {
    event.preventDefault();
    const code = $('#room-code').value.trim().toUpperCase();
    if (code.length !== 6) { toast('房间码是 6 位字母或数字。'); return; }
    send('join', { code });
  }
});

document.addEventListener('input', event => {
  if (event.target.id === 'room-code') event.target.value = event.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '');
});
document.addEventListener('change', event => {
  if (event.target.name === 'bot-level') {
    state.botLevel = event.target.value;
    store('ppc-bot-level', state.botLevel);
  }
  if (event.target.id === 'coach-history') {
    state.reviewIndex = Number(event.target.value);
    state.decisionIndex = 0;
    render();
  }
  if (event.target.id === 'preview-event') state.preview = event.target.value;
});
$('#modal-root').addEventListener('close', () => {
  $('#modal-root').innerHTML = '';
  state.draft = null;
  document.body.classList.remove('modal-open');
}, true);

const cafe = new UnifiedScene($('#cafe-stage'), {
  paused: readStored('ppc-scene-paused', null),
  onChange() { updateSceneControls(); roomScene?.sync(); },
});
window.addEventListener('hashchange', () => {
  openCareerPreview();
  if (state.roster) render();
});
window.addEventListener('online', retryCareerArt);
window.addEventListener('pagehide', () => { cafe.setActive(false); roomScene?.setActive(false); });
window.addEventListener('pageshow', () => { cafe.setActive(!state.room); roomScene?.setActive(Boolean(state.room)); });
rotatePhone.addEventListener('change', () => {
  if (state.room) render();
  else if (pendingPractice && !rotatePhone.matches) {
    const config = pendingPractice;
    pendingPractice = false;
    if (!send('create', config)) render();
  }
});
bindTableControls(state, { send, render, rotatePhone });
setInterval(tick, 200, state);
// Without the regular atlas avatars fall back to the custom pixel painter.
await loadCharacterAtlas().catch(error => console.error('Character art could not load:', error));
updateHeader();
render();
client.connect();
