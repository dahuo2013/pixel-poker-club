import { $ } from './ui.mjs';
import { toast } from './dialogs.mjs';
import { actionPayload, clampRaise, raisePreset } from './client-state.mjs';
import { inspectMarkup, paintRoomDetails, raiseLabel } from './room-ui.mjs';

export function scrollSocial() {
  for (const list of document.querySelectorAll('#chat-messages, #history-list')) list.scrollTop = list.scrollHeight;
}

// Bind once to the persistent root, not once per incoming snapshot.
export function bindTableControls(state, { send, render, rotatePhone }) {
  const root = $('#app');

  function submitAction(action) {
    if (rotatePhone.matches || !state.table?.legal || state.pendingAction || !state.connected) return;
    const payload = actionPayload(state, action);
    if (payload && send('action', payload)) {
      state.pendingAction = true;
      document.querySelectorAll('.action-grid button').forEach(button => { button.disabled = true; });
    }
  }

  function updateRaise(value, editing = false) {
    const legal = state.table?.legal;
    if (!legal?.canRaise) return;
    const number = Number(value);
    if (!Number.isFinite(number)) return;
    // Preserve partial input (e.g. the 2 in 275), but only submit a legal total.
    state.raiseDraft = editing ? value : null;
    state.raiseTo = clampRaise(legal, number);
    if (!editing) $('#raise-number').value = state.raiseTo;
    $('#raise-range').value = state.raiseTo;
    $('[data-action="poker-raise"]').innerHTML = raiseLabel(state);
  }

  root.addEventListener('click', event => {
    if (!state.room) return;
    const detail = event.target.closest('.seat-tag, .hole-cards, .seat-stack, .hero-panel, .pot-display, .room-board, .room-figure, .table-detail');
    if (detail) {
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
    if (target.dataset.socialTab) {
      state.socialTab = target.dataset.socialTab;
      $('.room-social')?.setAttribute('data-tab', state.socialTab);
      document.querySelectorAll('[data-social-tab]').forEach(button => button.setAttribute('aria-selected', String(button.dataset.socialTab === state.socialTab)));
      scrollSocial();
      return;
    }
    if (target.dataset.emote) { send('emote', { emoji: target.dataset.emote }); return; }
    if (target.dataset.preset) {
      updateRaise(raisePreset(state.table, target.dataset.preset));
      return;
    }
    const action = target.dataset.action;
    if (action?.startsWith('poker-')) { submitAction(action.slice(6)); return; }
    switch (action) {
      case 'focus-hand':
        state.focusHand = state.focusHand + 1 === state.winningHands.length ? -1 : state.focusHand + 1;
        render();
        break;
      case 'start': send('start'); break;
      case 'adjust-raise':
        state.raiseOpen = !state.raiseOpen;
        target.setAttribute('aria-expanded', state.raiseOpen);
        break;
      case 'add-bot': send('addBots'); break;
      case 'fill-bots': send('addBots', { count: 'fill' }); break;
      case 'rebuy': send('rebuy'); break;
      case 'toggle-social':
        state.socialOpen = !state.socialOpen;
        $('.room-social')?.classList.toggle('open', state.socialOpen);
        target.setAttribute('aria-expanded', String(state.socialOpen));
        target.textContent = state.socialOpen ? '收起 ▴' : '聊天 · 动态 ▾';
        scrollSocial();
        break;
      case 'fullscreen':
        if (document.fullscreenElement) document.exitFullscreen?.();
        else document.documentElement.requestFullscreen?.().catch(() => toast('浏览器没有允许全屏，可以按 F11。'));
        break;
    }
  });

  root.addEventListener('submit', event => {
    if (event.target.id === 'chat-form') {
      event.preventDefault();
      if (send('chat', { text: state.chatDraft })) {
        state.chatDraft = '';
        $('#chat-input').value = '';
      }
    }
  });
  root.addEventListener('input', event => {
    if (event.target.id === 'chat-input') state.chatDraft = event.target.value;
    if (event.target.id === 'raise-range') updateRaise(event.target.value);
    if (event.target.id === 'raise-number') updateRaise(event.target.value, true);
  });
  root.addEventListener('change', event => {
    if (event.target.id === 'raise-number') updateRaise(event.target.value);
  });
  document.addEventListener('keydown', event => {
    if (state.roster || state.careerOpen || state.table?.career?.question) {
      if (event.key === 'Escape') { state.roster = state.careerOpen = false; render(); }
      return;
    }
    if (state.reviewOpen) {
      if (event.key === 'Escape') { state.reviewOpen = false; render(); }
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
    if (action && state.table?.legal && (!['raise', 'allin'].includes(action) || state.table.legal.canRaise)
        && !(action === 'fold' && !state.table.legal.canFold)) {
      event.preventDefault();
      submitAction(action);
    }
  });
}

export function tick(state) {
  if (!state.room) return;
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
