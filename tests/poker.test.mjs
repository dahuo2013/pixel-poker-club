import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateHand, compareScores, distributePots, shuffledDeck } from '../lib/poker.mjs';
import { PokerTable } from '../lib/table.mjs';

function cards(text) {
  return text.split(' ').map(value => {
    const rank = '23456789TJQKA'.indexOf(value[0]);
    const suit = 'cdhs'.indexOf(value[1]);
    assert.ok(rank >= 0 && suit >= 0, `Invalid fixture card: ${value}`);
    return suit * 13 + rank;
  });
}

function tableWith(count, stacks = {}) {
  const table = new PokerTable();
  for (let index = 0; index < count; index++) {
    // Rules tests seat players clockwise in join order; the server spreads real tables instead.
    const player = table.addPlayer({ id: `p${index}`, name: `Player ${index}`, seat: index });
    if (stacks[index] !== undefined) player.chips = stacks[index];
  }
  return table;
}

test('ranks royal flushes, ace-low straights, double-trip full houses, and kickers', () => {
  assert.equal(evaluateHand(cards('As Ks Qs Js Ts 2h 3d')).name, '皇家同花顺');
  assert.deepEqual(evaluateHand(cards('As 2d 3h 4c 5s Kc Qd')).score, [4, 5]);
  assert.deepEqual(evaluateHand(cards('As Ad Ah Ks Kd Kh 2c')).score, [6, 14, 13]);
  const better = evaluateHand(cards('As Ad Kh Qc 9s 4c 2d'));
  const worse = evaluateHand(cards('Ac Ah Kd Jc 9h 4d 2s'));
  assert.equal(compareScores(better.score, worse.score), 1);
});

test('uses the best five cards, including a shared-board tie', () => {
  const first = evaluateHand(cards('2h 3h Ac Kc Qc Jc Tc'));
  const second = evaluateHand(cards('4d 5d Ac Kc Qc Jc Tc'));
  assert.equal(compareScores(first.score, second.score), 0);
  assert.throws(() => evaluateHand(cards('As As Qs Js Ts')), /unique/);
  assert.equal(new Set(shuffledDeck()).size, 52);
});

test('settles main and side pots independently, including folded contributions', () => {
  const board = cards('2c 4d 7h 9s Jc');
  const players = [
    { id: 'a', seat: 0, inHand: true, folded: false, totalBet: 50, cards: cards('As Ad') },
    { id: 'b', seat: 1, inHand: true, folded: false, totalBet: 100, cards: cards('Ks Kd') },
    { id: 'c', seat: 2, inHand: true, folded: false, totalBet: 150, cards: cards('Qs Qd') },
    { id: 'd', seat: 3, inHand: true, folded: true, totalBet: 150, cards: cards('3s 5d') },
  ];
  const result = distributePots(players, board, 0);
  assert.deepEqual(result.payouts, { a: 200, b: 150, c: 100, d: 0 });
  assert.deepEqual(result.pots.map(pot => pot.amount), [200, 150, 100]);
});

test('awards an odd split chip clockwise after the dealer', () => {
  const players = [
    { id: 'dealer', seat: 0, inHand: true, folded: false, totalBet: 1, cards: cards('2h 3h') },
    { id: 'next', seat: 1, inHand: true, folded: false, totalBet: 1, cards: cards('4d 5d') },
    { id: 'fold', seat: 2, inHand: true, folded: true, totalBet: 1, cards: cards('6d 7d') },
  ];
  assert.deepEqual(distributePots(players, cards('Ac Kc Qc Jc Tc'), 0).payouts,
    { dealer: 1, next: 2, fold: 0 });
});

test('posts blinds, validates actions, preserves the big-blind option and resets each street', () => {
  const table = tableWith(3);
  table.startHand();
  assert.equal(table.toAct, 'p0');
  assert.equal(table.pot, 30);
  assert.throws(() => table.act('p1', 'call'), /轮到/);
  assert.throws(() => table.act('p0', 'check'), /不能过牌/);
  assert.throws(() => table.act('p0', 'raise', 21), /40/);
  table.act('p0', 'call');
  table.act('p1', 'call');
  assert.equal(table.toAct, 'p2');
  assert.equal(table.legalActions('p2').canCheck, true);
  table.act('p2', 'check');
  assert.equal(table.phase, 'flop');
  assert.equal(table.toAct, 'p1');
  assert.equal(table.board.length, 3);
  assert.equal(table.currentBet, 0);
  assert.equal(table.pot, 60);
  assert.ok(table.players.every(player => player.bet === 0));
});

test('heads-up dealer posts the small blind and acts first only before the flop', () => {
  const table = tableWith(2);
  table.startHand();
  assert.equal(table.dealerSeat, 0);
  assert.equal(table.players[0].bet, 10);
  assert.equal(table.toAct, 'p0');
  table.act('p0', 'call');
  table.act('p1', 'check');
  assert.equal(table.toAct, 'p1');
  while (table.active) {
    const legal = table.legalActions(table.toAct);
    table.act(table.toAct, legal.canCheck ? 'check' : 'call');
  }
  assert.equal(table.board.length, 5);
  table.startHand();
  assert.equal(table.dealerSeat, 1);
  assert.equal(table.toAct, 'p1');
});

test('a short all-in does not reopen a previous raiser', () => {
  const table = tableWith(3, { 1: 150 });
  table.startHand();
  table.act('p0', 'raise', 100);
  table.act('p1', 'raise', 150);
  table.act('p2', 'call');
  assert.equal(table.toAct, 'p0');
  assert.equal(table.legalActions('p0').canRaise, false);
  assert.throws(() => table.act('p0', 'raise', 300), /不能加注/);
  table.act('p0', 'call');
  assert.equal(table.phase, 'flop');
});

test('cumulative short all-ins can reopen betting when they reach a full raise', () => {
  const table = tableWith(4, { 0: 150, 1: 180 });
  table.startHand();
  table.act('p3', 'raise', 100);
  table.act('p0', 'raise', 150);
  table.act('p1', 'raise', 180);
  table.act('p2', 'call');
  assert.equal(table.toAct, 'p3');
  assert.equal(table.legalActions('p3').canRaise, true);
  assert.equal(table.legalActions('p3').minRaiseTo, 260);
});

test('a short heads-up big blind runs out without asking for an uncontested call', () => {
  const table = tableWith(2, { 1: 5 });
  table.startHand();
  assert.equal(table.phase, 'showdown');
  assert.equal(table.result.pot, 10);
  assert.equal(table.players.reduce((sum, player) => sum + player.chips, 0), 1005);
});

test('returns uncalled chips and never reveals folded or uncontested opponents', () => {
  const table = tableWith(3);
  table.startHand();
  const before = table.viewFor('p0');
  assert.ok(before.players[0].cards.every(Number.isInteger));
  assert.deepEqual(before.players[1].cards, [null, null]);
  assert.equal('deck' in before, false);
  table.act('p0', 'raise', 100);
  table.act('p1', 'fold');
  table.act('p2', 'fold');
  assert.equal(table.phase, 'showdown');
  assert.equal(table.pot, 50);
  assert.equal(table.players[0].chips, 1030);
  assert.deepEqual(table.viewFor('p1').players[0].cards, [null, null]);
});

test('mid-hand entrants wait and leaving out of turn preserves the acting player', () => {
  const table = tableWith(3);
  table.startHand();
  const newcomer = table.addPlayer({ id: 'new', name: 'New' });
  assert.equal(newcomer.inHand, false);
  table.leave('p1');
  assert.equal(table.toAct, 'p0');
  table.act('p0', 'call');
  table.act('p2', 'check');
  assert.equal(table.toAct, 'p2');
  while (table.active) table.act(table.toAct, table.legalActions(table.toAct).canCheck ? 'check' : 'call');
  table.startHand();
  assert.equal(table.players.some(player => player.id === 'p1'), false);
  assert.equal(table.players.find(player => player.id === 'new').inHand, true);
});

test('ten-seat random legal games terminate, preserve chips, and never duplicate cards', () => {
  let seed = 937;
  const random = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  const table = tableWith(10);
  for (let hand = 0; hand < 70; hand++) {
    for (const player of table.players) if (player.chips === 0) player.chips = 1000;
    const total = table.players.reduce((sum, player) => sum + player.chips, 0);
    table.startHand();
    let turns = 0;
    while (table.active) {
      assert.ok(++turns < 500, 'The betting round must terminate.');
      const legal = table.legalActions(table.toAct);
      assert.ok(legal);
      const roll = random();
      if (legal.canRaise && roll > 0.83) {
        const amount = Math.floor(legal.minRaiseTo + random() * (legal.maxRaiseTo - legal.minRaiseTo + 1));
        table.act(table.toAct, 'raise', amount);
      } else if (legal.canCall && roll < 0.15) table.act(table.toAct, 'fold');
      else table.act(table.toAct, legal.canCheck ? 'check' : 'call');
      assert.equal(table.players.reduce((sum, player) => sum + player.chips + player.totalBet, 0), total);
      const visibleCards = [...table.board, ...table.players.flatMap(player => player.cards)];
      assert.equal(new Set(visibleCards).size, visibleCards.length);
    }
    assert.equal(table.players.reduce((sum, player) => sum + player.chips, 0), total);
  }
  assert.throws(() => table.addPlayer({ id: 'eleventh', name: 'Eleventh' }), /最多/);
});

test('real tables spread players around the felt and leave the dealer seat for last', () => {
  const table = new PokerTable();
  const seats = Array.from({ length: 10 }, (_, index) => table.addPlayer({ id: `s${index}`, name: `S${index}` }).seat);
  assert.deepEqual(seats.slice(0, 3), [0, 4, 6], 'the first opponents flank the dealer across the table');
  assert.equal(seats.at(-1), 5, 'the seat in front of the dealer fills last');
  assert.deepEqual([...seats].sort((a, b) => a - b), [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
});
