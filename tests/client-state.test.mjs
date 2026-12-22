import test from 'node:test';
import assert from 'node:assert/strict';
import { applyTableState, handOutcome } from '../public/client-state.mjs';
import { roleOf } from '../public/model.mjs';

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

test('career casts and settlements start once, not on redraw, rejoin or the next deal', () => {
  const state = {};
  const before = snapshot('CAREER');
  before.table.career = { role: 'dealer' };
  before.table.players = [{ id: 'me', role: 'dealer', inHand: true }];
  applyTableState(state, before, 1000);
  const active = structuredClone(before);
  active.table.players[0].effect = { text: roleOf('dealer').ultimate, until: 4510 };
  applyTableState(state, active, 1200);
  applyTableState(state, structuredClone(active), 1450);
  assert.equal(state.casts.get('me').mode, 'ultimate');
  assert.equal(state.casts.get('me').at, 1200);

  const settled = structuredClone(active);
  settled.table.result = { reason: 'fold', winners: [{ id: 'me' }] };
  applyTableState(state, settled, 2000);
  applyTableState(state, structuredClone(settled), 2300);
  assert.equal(state.resultAt, 2000);
  const rejoined = {};
  applyTableState(rejoined, settled, 2600);
  assert.equal(rejoined.casts.size, 0);
  assert.equal(rejoined.resultAt, null);
  before.table.handNo++;
  applyTableState(state, before, 3000);
  assert.equal(state.casts.size, 0);
  assert.equal(state.resultAt, null);
});

test('every paid seat celebrates, including side pots; only participants can lose', () => {
  const table = { result: { winners: [{ id: 'main' }, { id: 'side' }] } };
  for (const id of ['main', 'side']) assert.equal(handOutcome(table, { id, inHand: true }), 'win');
  assert.equal(handOutcome(table, { id: 'other', inHand: true }), 'loss');
  assert.equal(handOutcome(table, { id: 'fold', inHand: true, folded: true }), 'loss');
  assert.equal(handOutcome(table, { id: 'waiting', inHand: false }), null);
  assert.equal(handOutcome(table, { id: 'left', inHand: true, departed: true }), null);
});
