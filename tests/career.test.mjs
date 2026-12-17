import test from 'node:test';
import assert from 'node:assert/strict';
import { CareerTable } from '../lib/career-table.mjs';
import { distributePots } from '../lib/poker.mjs';
import { CAREERS } from '../public/careers.mjs';

function game(roles, preview = 'power') {
  const t = new CareerTable({ preview });
  roles.forEach((role, seat) => t.addPlayer({ name: `seat${seat}`, id: String(seat), seat, role }));
  t.startHand(Array.from({ length: 52 }, (_, i) => i));
  return t;
}

function advance(t, phase) {
  while (t.active && t.phase !== phase && !t.question) {
    t.act(t.toAct, t.legalActions(t.toAct).canCheck ? 'check' : 'call');
  }
  assert.equal(t.phase, phase);
}

test('mirror gives only the caster their locked card, choices and actual result', () => {
  const t = game(['judge','mirror']);
  assert.throws(() => t.useSkill('0', { ultimate: true, index: 0 }));
  advance(t, 'flop');
  const locked = t.players[1].cards[0];
  t.useSkill('1', { ultimate: true, index: 0 });
  const privateQ = t.viewFor('1').career.question;
  const publicQ = t.viewFor('0').career.question;
  assert.match(privateQ.description, /锁定/);
  assert.doesNotMatch(publicQ.description, /锁定/);
  assert.equal(publicQ.choices, undefined);
  assert.equal(publicQ.previewCards, undefined);
  assert.throws(() => t.answer('0', privateQ.key, 1));
  assert.equal(t.legalActions('1'), null);
  t.answer('1', privateQ.key, 1);
  assert.deepEqual(t.players[1].cards, [locked, privateQ.previewCards[1]]);
  assert.deepEqual(t.viewFor('0').players[1].cards, [null,null]);
  assert.equal(t.viewFor('0').career.notes.length, 0);
  assert.equal(t.viewFor('1').career.energy, 0);
  assert.throws(() => t.answer('1', privateQ.key, 0));
  advance(t, 'showdown');
  assert.deepEqual(t.viewFor('0').players[1].cards, t.players[1].cards);
});

test('auction charges only the highest unique bidder, as dead money not a live bet', () => {
  const t = game(['judge','reader','dealer'], 'auction');
  advance(t, 'flop');
  const { key, cards } = t.question;
  t.answer('0', key, 5);
  t.answer('1', key, 5);
  assert.equal(t.viewFor('2').pot, 60);
  t.answer('2', key, 3);
  t.answer('2', t.question.key, 0);
  assert.equal(t.players[2].cards[0], cards[0]);
  assert.equal(t.pot, 120);
  assert.equal(t.currentBet, 0);
  assert.equal(t.players[2].chips, 920);
  advance(t, 'showdown');
  assert.equal(t.result.pot, 120);
  assert.equal(t.players.reduce((n,p) => n + p.chips,0), 3000);
});

test('a preflop all-in waits for the third-card decision before running out', () => {
  const t = game(['dealer','reader']);
  t.useSkill('0', { ultimate: true, index: 0 });
  assert.equal(t.legalActions('0').canRaise, false);
  t.act('0','call');
  t.act('1','raise',1000);
  t.act('0','call');
  assert.equal(t.phase, 'flop');
  assert.equal(t.viewFor('0').career.question.choices.length, 3);
  t.answer('0',t.question.key,2);
  assert.equal(t.phase,'showdown');
  assert.equal(t.result.pot,2000);
  assert.equal(t.board.length,5);
});

test('dual boards split actual main and side pots, preserving odd chips and fees', () => {
  const players = [[12,25],[11,24],[10,23]].map((cards,i) =>
    ({ id: String(i), seat: i, inHand: true, cards, totalBet: i ? 60 : 25 }));
  const result = distributePots(players, [38,1,16,5,32], 0, { second: [37,13,2,22,30], bonus: 20 });
  assert.deepEqual(result.pots.map(p => p.amount), [48,47,35,35]);
  assert.deepEqual(result.pots[0].winners, ['0']);
  assert.deepEqual(result.pots[1].winners, ['1']);
  assert.equal(Object.values(result.payouts).reduce((a,b) => a+b), 165);
});

test('the ghost river is never exposed in the board or hand label before showdown', () => {
  const t = game(['oracle','judge'],'ghost');
  advance(t,'river');
  assert.equal(t.viewFor('0').board.length,4);
  advance(t,'showdown');
  assert.equal(t.viewFor('0').board.length,5);
});

test('a full match locks roles, carries energy, resolves growth, and stops after twelve hands', () => {
  const t = game(['twin','judge'],null);
  assert.throws(() => t.addPlayer({ id: 'late' }));
  t.useSkill('0',{ ultimate: false, index: 0 });
  assert.equal(t.players[0].energy,0);
  advance(t,'showdown');
  t.startHand();
  assert.equal(t.players[0].energy,0);
  advance(t,'showdown');
  assert.equal(t.players[0].energy,1);
  const prompts = [];
  while (!t.complete) {
    if (t.question) {
      prompts.push(t.question.title);
      t.resolveQuestion();
    } else if (!t.active) t.startHand();
    else t.act(t.toAct, t.legalActions(t.toAct).canCheck ? 'check' : 'call');
  }
  assert.equal(t.handNo,12);
  assert.ok(prompts.includes('第二幕 · 职业进化'));
  assert.ok(prompts.includes('第三幕 · 最后点单'));
  assert.equal(new Set(t.history).size,t.history.length);
  assert.equal(t.history.length,3);
  assert.throws(() => t.startHand());
  assert.equal(t.players.reduce((sum,p) => sum+p.chips, t.bank),2120);
});

test('all professions can play a hand without exporting extra cards or private state', () => {
  for (const role of CAREERS) {
    const t = game([role.id,'reader']);
    if (t.question) t.resolveQuestion();
    const opponent = t.viewFor('1').players[0];
    assert.equal(opponent.role,role.id);
    assert.equal(opponent.energy,undefined);
    assert.equal(opponent.extras,undefined);
    assert.deepEqual(opponent.cards,[null,null]);
    advance(t,'showdown');
  }
});
