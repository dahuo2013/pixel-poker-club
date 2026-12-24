import { BOT_LEVELS, roleOf, sanitizeAvatar, sanitizeName } from './model.mjs';

export const readStored = (key, fallback) => {
  try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; }
};
export const store = (key, value) => {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* The game also works without persistent browser storage. */ }
};

const seatKey = 'ppc-token';

function readSeatToken() {
  try {
    const navigation = performance.getEntriesByType('navigation')[0]?.type;
    // A popup with an opener starts with a copy of the original tab's sessionStorage.
    if (window.opener && navigation === 'navigate') return null;
    const token = sessionStorage.getItem(seatKey);
    if (token) return token;
    // Only an existing room tab being refreshed may claim a pre-upgrade seat.
    if (navigation === 'reload' && new URLSearchParams(location.search).has('room')) {
      const previous = readStored(seatKey, null);
      if (previous) {
        sessionStorage.setItem(seatKey, previous);
        localStorage.removeItem(seatKey);
        return previous;
      }
    }
  } catch (error) {
    console.warn('无法读取本标签页的座位，刷新后需要重新入座。', error);
  }
  return null;
}

export function saveSeatToken(token) {
  try {
    sessionStorage.setItem(seatKey, token);
  } catch (error) {
    console.warn('无法保存本标签页的座位，刷新后需要重新入座。', error);
  }
}

// These fields belong to one room, unlike the tab's identity and browser preferences.
function roomState() {
  return {
    room: null, table: null, inspect: null, winningHands: [], focusHand: -1,
    actionDeadline: null, nextHandAt: null, clockOffset: 0, pendingAction: false,
    raiseTo: 0, raiseOpen: false, raiseDraft: null,
    chatDraft: '', socialTab: 'chat', socialOpen: false,
    coachHint: false, reviewOpen: false, reviewIndex: 0, decisionIndex: 0,
    roster: false, careerOpen: false, viewFinalHand: false, careerDemo: 'idle',
    casts: new Map(), resultAt: null,
  };
}

export function resetRoom(state) {
  Object.assign(state, roomState());
}

export function createState() {
  const profile = readStored('ppc-profile', {});
  const looks = readStored('ppc-looks', null);
  const level = readStored('ppc-bot-level', 'medium');
  return {
    ...roomState(),
    profile: { name: sanitizeName(profile.name), avatar: sanitizeAvatar(profile.avatar) },
    token: readSeatToken(),
    looks: Array.isArray(looks) ? looks : [null, null, null],
    botLevel: typeof level === 'string' && Object.hasOwn(BOT_LEVELS, level) ? level : 'medium',
    connected: false, welcomed: false, playerId: null, lanHosts: [],
    draft: null, tab: 'face',
    sound: readStored('ppc-sound', false), stopped: false,
    joinOpen: false, sceneOnly: false, coachEnabled: false, careerEnabled: false,
    careerPick: 'mirror', careerArt: 'idle', preview: '',
  };
}

export function inviteLinks(origin, code, lanHosts) {
  const url = new URL('/', origin);
  url.searchParams.set('room', code);
  const local = /^(?:localhost\.?|127(?:\.\d+){3}|0\.0\.0\.0|\[::1\]|\[::\])$/.test(url.hostname);
  if (!local) return [url.href];
  return lanHosts.map(host => {
    const link = new URL(url);
    link.hostname = host;
    return link.href;
  });
}

export function applyTableState(state, message, now) {
  // A turnId identifies a turn within a room, not across tables.
  const changedRoom = state.room?.code !== message.room.code;
  if (changedRoom) resetRoom(state);
  const oldTurn = state.table?.turnId;
  const oldPhase = state.table?.phase;
  const newHand = state.table?.handNo !== message.table.handNo;
  if (newHand) {
    state.inspect = null;
    state.reviewOpen = false;
    state.focusHand = -1;
    state.viewFinalHand = false;
    state.casts = new Map();
    state.resultAt = null;
  } else {
    // Only animate transitions seen in this tab. An initial/reconnected snapshot is not a new cast.
    if (message.table.result && !state.table.result) state.resultAt = now;
    if (message.table.career) {
      for (const p of message.table.players) {
        if (!p.role || !p.effect || p.effect.until <= message.serverTime || state.casts.has(p.id)) continue;
        const previous = state.table.players.find(old => old.id === p.id);
        if (!previous || previous.effect?.until === p.effect.until) continue;
        // Both names come from the same public catalog; never infer a cast from a private menu.
        const mode = p.effect.text === roleOf(p.role)?.ultimate ? 'ultimate' : 'basic';
        state.casts.set(p.id, { mode, at: now, questionKey: message.table.career.question?.key });
      }
    }
  }
  const sameTurn = !newHand && oldTurn === message.table.turnId;
  const { legal } = message.table;
  if (!sameTurn) {
    state.careerOpen = false;
    state.coachHint = false;
  }
  if (!sameTurn || !legal?.canRaise) {
    state.raiseOpen = false;
    state.raiseDraft = null;
  }
  if (message.table.coach && message.table.result && oldPhase !== 'showdown') {
    state.reviewOpen = true;
    state.reviewIndex = 0;
    state.decisionIndex = 0;
  }
  if (message.table.handNo || message.table.career?.question) state.roster = false;
  if (message.table.career && changedRoom) state.careerPick = message.table.career.role;
  state.room = message.room;
  state.table = message.table;
  state.winningHands = winningHands(state.table.result);
  state.playerId = message.playerId;
  state.actionDeadline = message.actionDeadline;
  state.nextHandAt = message.nextHandAt;
  state.clockOffset = message.serverTime - now;
  state.pendingAction = false;
  state.raiseTo = legal?.canRaise
    ? clampRaise(legal, sameTurn ? state.raiseTo : legal.minRaiseTo)
    : legal?.minRaiseTo || 0;
  if (oldPhase && oldPhase !== state.table.phase) return state.table.phase === 'showdown' ? 'win' : 'tick';
  if (!sameTurn && state.table.toAct === state.playerId) return 'tick';
}

export function handOutcome(table, player) {
  if (!table.result || !player.inHand || player.departed) return null;
  return table.result.winners.some(winner => winner.id === player.id) ? 'win' : 'loss';
}

function winningHands(result) {
  if (!result || result.reason === 'fold') return [];
  return result.winners.flatMap(winner => {
    const hands = winner.hands ?? [{ board: 'main', name: winner.handName, cards: winner.cards }];
    return hands.filter(hand => hand.cards?.length === 5)
      .map(hand => ({ ...hand, playerId: winner.id, playerName: winner.name }));
  });
}

export function isWinningCard(state, card, board, playerId) {
  return state.winningHands.some((hand, index) =>
    (state.focusHand === -1 || index === state.focusHand)
    && (playerId ? hand.playerId === playerId : hand.board === board)
    && hand.cards.includes(card));
}

export function clampRaise(legal, amount) {
  return Math.min(legal.maxRaiseTo, Math.max(legal.minRaiseTo, Math.round(amount)));
}

export function raisePreset(table, preset) {
  const { legal, currentBet, pot } = table;
  return { min: legal.minRaiseTo, half: currentBet + Math.ceil(pot / 2), pot: currentBet + pot, all: legal.maxRaiseTo }[preset];
}

export function actionPayload({ table, raiseTo }, action) {
  const { legal, turnId } = table;
  if (action === 'allin') return legal.canRaise ? { action: 'raise', turnId, amount: legal.maxRaiseTo } : null;
  return action === 'raise' ? { action, turnId, amount: raiseTo } : { action, turnId };
}
