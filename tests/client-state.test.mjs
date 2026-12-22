import test from 'node:test';
import assert from 'node:assert/strict';
import { applyTableState } from '../public/client-state.mjs';

function snapshot(code) {
  return {
    playerId: 'me', serverTime: 10, room: { code },
    table: {
      handNo: 1, phase: 'preflop', toAct: 'me', turnId: '1:preflop:0:me',
      legal: { canRaise: true, minRaiseTo: 40, maxRaiseTo: 1000 },
    },
  };
}

test('same-turn updates keep edits, but turn IDs are local to the room', () => {
  const state = { botLevel: 'hard' };
  applyTableState(state, snapshot('ROOM01'), 10);
  Object.assign(state, { chatDraft: 'not sent', socialOpen: true, raiseTo: 500, coachHint: true });
  applyTableState(state, snapshot('ROOM01'), 11);
  assert.equal(state.chatDraft, 'not sent');
  assert.equal(state.raiseTo, 500);

  applyTableState(state, snapshot('ROOM02'), 12);
  assert.equal(state.chatDraft, '');
  assert.equal(state.socialOpen, false);
  assert.equal(state.coachHint, false);
  assert.equal(state.raiseTo, 40);
  assert.equal(state.botLevel, 'hard');
});
